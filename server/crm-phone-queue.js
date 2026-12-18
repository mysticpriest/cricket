'use strict';
const {createHash}=require('node:crypto');
const settings=require('./crm-flow-settings');
const DAY=86400000,RESERVATION=15*60000,ACTIVE=48*3600000,RESET_HOLD=60000,SAME_DAY_GAP=3*3600000,MAX_ATTEMPTS=3;
const hash=s=>createHash('sha256').update(String(s)).digest('hex');
function normalize(v){const s=String(v||'').trim();if(!/^[+\d().\s-]+$/.test(s))return '';const d=s.replace(/\D/g,'');if(s.startsWith('+'))return /^[1-9]\d{6,14}$/.test(d)?'+'+d:'';return d.length===10?'+1'+d:d.length===11&&d.startsWith('1')?'+'+d:'';}
function setup(db){settings.setup(db);finishedSetup(db);db.exec("CREATE TABLE IF NOT EXISTS crm_quo_queue_cooldowns(office_id INTEGER NOT NULL REFERENCES offices(id),phone_hash TEXT NOT NULL,completed_at TEXT NOT NULL,PRIMARY KEY(office_id,phone_hash)); CREATE TABLE IF NOT EXISTS crm_phone_dials(office_id INTEGER NOT NULL,call_key TEXT NOT NULL,phone_hash TEXT NOT NULL,dial_at TEXT NOT NULL,PRIMARY KEY(office_id,call_key)); CREATE INDEX IF NOT EXISTS idx_crm_phone_dials ON crm_phone_dials(office_id,phone_hash,dial_at); CREATE INDEX IF NOT EXISTS idx_quo_queue_attempts ON crm_quo_attempts(office_id,state,phone_hash,created_at); CREATE TABLE IF NOT EXISTS crm_phone_suppressions(office_id INTEGER NOT NULL REFERENCES offices(id),phone_hash TEXT NOT NULL,created_at TEXT NOT NULL,PRIMARY KEY(office_id,phone_hash));");}
// Finished is a system-owned archive, independent of campaign membership.
function finishedSetup(db){db.exec("CREATE TABLE IF NOT EXISTS crm_finished_phones(office_id INTEGER NOT NULL REFERENCES offices(id),phone_hash TEXT NOT NULL,finished_at TEXT NOT NULL,PRIMARY KEY(office_id,phone_hash)); CREATE INDEX IF NOT EXISTS idx_crm_finished_at ON crm_finished_phones(office_id,finished_at);");}
function syncFinished(db,office,snap,now=Date.now()){
 const cutoff=stamp(now-14*DAY),insert=db.prepare('INSERT INTO crm_finished_phones(office_id,phone_hash,finished_at) VALUES(?,?,?) ON CONFLICT(office_id,phone_hash) DO NOTHING');
 const remove=db.prepare('PRAGMA table_info(crm_sales_list_rows)').all().length?db.prepare("UPDATE crm_sales_list_rows SET result='finished' WHERE office_id=? AND lead_id=? AND result IN ('added','linked')"):null;
 const exhausted=new Set();
 for(const [k,times] of snap.history){if(times.length<3||snap.active.has(k))continue;exhausted.add(k);const third=[...times].sort((a,b)=>a-b)[2];if(third>now-14*DAY)insert.run(office,k,stamp(third));}
 // Do not transfer every office lead on each read when no exhausted destinations exist.
 // Only linked/added rows can change, so already-finished and unlisted leads need not be sent.
 if(remove&&exhausted.size)for(const l of db.prepare("SELECT l.id,l.phone FROM clover_crm_leads l WHERE l.office_id=? AND EXISTS (SELECT 1 FROM crm_sales_list_rows r WHERE r.office_id=l.office_id AND r.lead_id=l.id AND r.result IN ('added','linked'))").all(office)){const n=normalize(l.phone);if(n&&exhausted.has(hash(n)))remove.run(office,l.id);}
 db.prepare('DELETE FROM crm_finished_phones WHERE office_id=? AND finished_at<=?').run(office,cutoff);
 // Preserve call history and suppression records.
 return cutoff;
}
// Finished-list housekeeping is derived from a fresh snapshot. Skip redundant
// writes and whole-lead scans between reads; any call-affecting write invalidates it.
const finishedSync=new WeakMap(), finishedDeps=['clover_crm_leads','clover_crm_activity','crm_sales_list_rows','crm_quo_attempts','crm_quo_calls','crm_phone_dials','crm_phone_suppressions'];
function syncFinishedIfDue(db,office,snap,now=Date.now()){
 const revision=db.readRevision?.(finishedDeps);
 if(revision==null)return syncFinished(db,office,snap||snapshot(db,office,now),now);
 let state=finishedSync.get(db);if(!state){state=new Map();finishedSync.set(db,state);}
 const prev=state.get(office);if(prev&&prev.revision===revision&&now-prev.at<60000)return;
 syncFinished(db,office,snap||snapshot(db,office,now),now);
 if(state.size>=256&&!state.has(office))state.delete(state.keys().next().value);
 state.set(office,{revision:db.readRevision(finishedDeps),at:now});
}
function finishedRows(db,office,now=Date.now()){const cutoff=stamp(now-14*DAY),entries=db.prepare('SELECT phone_hash,finished_at FROM crm_finished_phones WHERE office_id=? AND finished_at>? ORDER BY finished_at DESC').all(office,cutoff);if(!entries.length)return [];const leads=db.prepare('SELECT id,company,contact,phone,campaign,stage FROM clover_crm_leads WHERE office_id=? ORDER BY updated_at DESC,id').all(office),by=new Map();for(const l of leads){const n=normalize(l.phone);if(n&&!by.has(hash(n)))by.set(hash(n),l);}return entries.map(e=>({...by.get(e.phone_hash),finished_at:e.finished_at,expires_at:stamp(Date.parse(e.finished_at)+14*DAY),attempts:3})).filter(r=>r.id);}
function stamp(n){return new Date(n).toISOString();}
function record(db,office,phoneHash,at){if(!Number.isFinite(Date.parse(at)))return;db.prepare("INSERT INTO crm_quo_queue_cooldowns(office_id,phone_hash,completed_at) VALUES(?,?,?) ON CONFLICT(office_id,phone_hash) DO UPDATE SET completed_at=CASE WHEN excluded.completed_at>crm_quo_queue_cooldowns.completed_at THEN excluded.completed_at ELSE crm_quo_queue_cooldowns.completed_at END").run(office,phoneHash,at);}
function recordDial(db,office,key,phoneHash,at){const time=Date.parse(at);if(typeof key!=='string'||!key||!phoneHash||!Number.isFinite(time)||time>Date.now()+60000)return;db.prepare("INSERT INTO crm_phone_dials(office_id,call_key,phone_hash,dial_at) VALUES(?,?,?,?) ON CONFLICT(office_id,call_key) DO NOTHING").run(office,key,phoneHash,stamp(time));}
function suppress(db,office,phone,at=new Date().toISOString()){const n=normalize(phone);if(!n)return false;db.prepare('INSERT INTO crm_phone_suppressions(office_id,phone_hash,created_at) VALUES(?,?,?) ON CONFLICT(office_id,phone_hash) DO NOTHING').run(office,hash(n),at);return true;}
function preserveOptOuts(db){for(const r of db.prepare('SELECT office_id,phone FROM clover_crm_leads WHERE do_not_contact=1').all())suppress(db,r.office_id,r.phone);}
function snapshot(db,office,now=Date.now(),targetPhone=null){
 const target=targetPhone?normalize(targetPhone):null, targetHash=target?hash(target):null;
 const targetClause=targetHash?' AND phone_hash=?':'', targetArgs=targetHash?[targetHash]:[];
 const active=new Set(),last=new Map(),history=new Map(),seen=new Set(),safety=new Map(),suppressed=new Set();
 const attempts=db.prepare("SELECT phone_hash,state,created_at,event_at FROM crm_quo_attempts WHERE office_id=? AND ((state='prepared' AND created_at>=?) OR (state IN ('ringing','connected') AND event_at>=?) OR (state='completed' AND event_at>=?) OR (state='uncertain' AND provider_id='' AND event_at>=?))"+targetClause).all(office,stamp(now-RESERVATION),stamp(now-ACTIVE),stamp(now-30*DAY),stamp(now-RESET_HOLD),...targetArgs);
 for(const a of attempts){if(a.state==='completed'){const at=Date.parse(a.event_at);if(Number.isFinite(at))last.set(a.phone_hash,Math.max(last.get(a.phone_hash)||0,at));}else active.add(a.phone_hash);}
 for(const a of db.prepare('SELECT phone_hash,completed_at FROM crm_quo_queue_cooldowns WHERE office_id=? AND completed_at>=?'+targetClause).all(office,stamp(now-30*DAY),...targetArgs)){const at=Date.parse(a.completed_at);if(Number.isFinite(at))last.set(a.phone_hash,Math.max(last.get(a.phone_hash)||0,at));}
 const add=(id,k,at)=>{if(!id||seen.has(id)||!k||(targetHash&&k!==targetHash)||!Number.isFinite(Date.parse(at)))return;seen.add(id);if(!history.has(k))history.set(k,[]);history.get(k).push(Date.parse(at));};
 for(const a of db.prepare('SELECT call_key,phone_hash,dial_at FROM crm_phone_dials WHERE office_id=?'+targetClause).all(office,...targetArgs))add(a.call_key,a.phone_hash,a.dial_at);
 // Historical preparations linked to a provider call are retained as a start-time proxy.
 for(const a of db.prepare("SELECT provider_id,phone_hash,created_at,event_at,state FROM crm_quo_attempts WHERE office_id=? AND provider_id IS NOT NULL AND provider_id<>''"+targetClause+' ORDER BY created_at').all(office,...targetArgs)){add('quo:'+a.provider_id,a.phone_hash,a.created_at);if(a.state==='uncertain')safety.set(a.phone_hash,Math.max(safety.get(a.phone_hash)||0,Date.parse(a.event_at)+DAY));}
 const columns=table=>new Set(db.prepare('PRAGMA table_info('+table+')').all().map(x=>x.name));
 const qc=columns('crm_quo_calls'),lc=columns('clover_crm_leads'),ac=columns('clover_crm_activity');
 if(qc.has('activity_id')&&lc.has('phone')&&ac.has('created_at'))for(const a of db.prepare('SELECT c.provider_id,l.phone,a.created_at FROM crm_quo_calls c JOIN clover_crm_leads l ON l.id=c.lead_id AND l.office_id=c.office_id JOIN clover_crm_activity a ON a.id=c.activity_id AND a.office_id=c.office_id WHERE c.office_id=?').all(office)){const n=normalize(a.phone);if(n)add('quo:'+a.provider_id,hash(n),a.created_at);}
 if(lc.has('phone')&&ac.has('source')&&ac.has('channel')&&ac.has('direction'))for(const a of db.prepare("SELECT a.id,l.phone,a.created_at FROM clover_crm_activity a JOIN clover_crm_leads l ON l.id=a.lead_id AND l.office_id=a.office_id WHERE a.office_id=? AND a.channel='call' AND a.direction='outbound' AND a.source<>'quo'").all(office)){const n=normalize(a.phone);if(n)add('manual:'+a.id,hash(n),a.created_at);}
 // An opt-out on any imported duplicate applies to the destination, not only its list row.
 if(lc.has('phone')&&lc.has('do_not_contact'))for(const row of db.prepare('SELECT phone FROM clover_crm_leads WHERE office_id=? AND do_not_contact=1').all(office)){const n=normalize(row.phone);if(n&&(!targetHash||hash(n)===targetHash))suppressed.add(hash(n));}
 for(const row of db.prepare('SELECT phone_hash FROM crm_phone_suppressions WHERE office_id=?'+targetClause).all(office,...targetArgs))suppressed.add(row.phone_hash);
 const policy={...settings.read(db,office),maxAttempts:3,perDay:1,retryDays:1,gapHours:24};return {active,last,history,safety,suppressed,now,policy,windowOpen:settings.windowOpen(policy,now)};
}
function classify(s,phone){
 const n=normalize(phone),policy={...(s.policy||settings.DEFAULT),maxAttempts:3,perDay:1,retryDays:1,gapHours:24};const result=(priority,rank,at,count=0,today=0,last=0)=>({queue_priority:priority,queue_available_at:at?stamp(at):null,queue_attempts:count,queue_today:today,queue_max_attempts:3,queue_per_day:1,rank,last});
 if(!n)return result('invalid',6,0);const k=hash(n),times=[...(s.history?.get(k)||[])].sort((a,b)=>a-b),count=times.length,last=times[count-1]||s.last.get(k)||0,day=Math.floor(s.now/DAY),today=times.filter(t=>Math.floor(t/DAY)===day).length;
 if(s.suppressed?.has(k))return result('suppressed',6,0,count,today,last);
 if(s.active.has(k))return result('reserved',7,0,count,today,last);
 if(count>=policy.maxAttempts)return result('exhausted',5,0,count,today,last);
 if(s.windowOpen===false)return result('cooldown',4,0,count,today,last);
 const safe=s.safety?.get(k)||0;if(safe>s.now)return result('cooldown',4,safe,count,today,last);
 if(!count){if(last&&last+DAY>s.now)return result('cooldown',4,last+DAY,0,0,last);return result('high',0,0,0,0,last);}
 const next=last+DAY;
 if(next>s.now)return result('cooldown',4,next,count,today,last);
 return result('retry',1,next,count,today,last);
}
// Priority bands remain absolute: fresh > eligible retry > same-day retry.
 // Within a band, fewer attempts win first, then longer waiting time.
 function compare(a,b){const at=r=>Date.parse(r.queue_available_at)||0;return a.rank-b.rank||(a.rank===1||a.rank===2?a.queue_attempts-b.queue_attempts||at(a)-at(b)||a.last-b.last:a.rank===4?at(a)-at(b)||a.queue_attempts-b.queue_attempts:0);}

module.exports={DAY,RESERVATION,ACTIVE,RESET_HOLD,SAME_DAY_GAP,MAX_ATTEMPTS,hash,normalize,setup,record,recordDial,suppress,preserveOptOuts,snapshot,classify,compare,syncFinished,syncFinishedIfDue,finishedRows};

