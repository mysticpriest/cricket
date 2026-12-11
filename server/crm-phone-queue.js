'use strict';
const {createHash}=require('node:crypto');
const settings=require('./crm-flow-settings');
const DAY=86400000,RESERVATION=15*60000,ACTIVE=48*3600000,RESET_HOLD=60000,SAME_DAY_GAP=3*3600000,MAX_ATTEMPTS=6;
const hash=s=>createHash('sha256').update(String(s)).digest('hex');
function normalize(v){const s=String(v||'').trim();if(!/^[+\d().\s-]+$/.test(s))return '';const d=s.replace(/\D/g,'');if(s.startsWith('+'))return /^[1-9]\d{6,14}$/.test(d)?'+'+d:'';return d.length===10?'+1'+d:d.length===11&&d.startsWith('1')?'+'+d:'';}
function setup(db){settings.setup(db);db.exec("CREATE TABLE IF NOT EXISTS crm_quo_queue_cooldowns(office_id INTEGER NOT NULL REFERENCES offices(id),phone_hash TEXT NOT NULL,completed_at TEXT NOT NULL,PRIMARY KEY(office_id,phone_hash)); CREATE TABLE IF NOT EXISTS crm_phone_dials(office_id INTEGER NOT NULL,call_key TEXT NOT NULL,phone_hash TEXT NOT NULL,dial_at TEXT NOT NULL,PRIMARY KEY(office_id,call_key)); CREATE INDEX IF NOT EXISTS idx_crm_phone_dials ON crm_phone_dials(office_id,phone_hash,dial_at); CREATE INDEX IF NOT EXISTS idx_quo_queue_attempts ON crm_quo_attempts(office_id,state,phone_hash,created_at); CREATE TABLE IF NOT EXISTS crm_phone_suppressions(office_id INTEGER NOT NULL REFERENCES offices(id),phone_hash TEXT NOT NULL,created_at TEXT NOT NULL,PRIMARY KEY(office_id,phone_hash));");}
function stamp(n){return new Date(n).toISOString();}
function record(db,office,phoneHash,at){if(!Number.isFinite(Date.parse(at)))return;db.prepare("INSERT INTO crm_quo_queue_cooldowns(office_id,phone_hash,completed_at) VALUES(?,?,?) ON CONFLICT(office_id,phone_hash) DO UPDATE SET completed_at=CASE WHEN excluded.completed_at>crm_quo_queue_cooldowns.completed_at THEN excluded.completed_at ELSE crm_quo_queue_cooldowns.completed_at END").run(office,phoneHash,at);}
function recordDial(db,office,key,phoneHash,at){const time=Date.parse(at);if(typeof key!=='string'||!key||!phoneHash||!Number.isFinite(time)||time>Date.now()+60000)return;db.prepare("INSERT INTO crm_phone_dials(office_id,call_key,phone_hash,dial_at) VALUES(?,?,?,?) ON CONFLICT(office_id,call_key) DO NOTHING").run(office,key,phoneHash,stamp(time));}
function suppress(db,office,phone,at=new Date().toISOString()){const n=normalize(phone);if(!n)return false;db.prepare('INSERT INTO crm_phone_suppressions(office_id,phone_hash,created_at) VALUES(?,?,?) ON CONFLICT(office_id,phone_hash) DO NOTHING').run(office,hash(n),at);return true;}
function preserveOptOuts(db){for(const r of db.prepare('SELECT office_id,phone FROM clover_crm_leads WHERE do_not_contact=1').all())suppress(db,r.office_id,r.phone);}
function flaggedLabel(v){return /\b(?:potentially\s+flagged|flagged|spam\s*(?:risk|likely|suspected)|suspected\s+spam)\b/i.test(String(v||''));}
function snapshot(db,office,now=Date.now()){
 const active=new Set(),last=new Map(),history=new Map(),seen=new Set(),safety=new Map(),suppressed=new Set();
 const attempts=db.prepare("SELECT phone_hash,state,created_at,event_at FROM crm_quo_attempts WHERE office_id=? AND ((state='prepared' AND created_at>=?) OR (state IN ('ringing','connected') AND event_at>=?) OR (state='completed' AND event_at>=?) OR (state='uncertain' AND provider_id='' AND event_at>=?))").all(office,stamp(now-RESERVATION),stamp(now-ACTIVE),stamp(now-30*DAY),stamp(now-RESET_HOLD));
 for(const a of attempts){if(a.state==='completed'){const at=Date.parse(a.event_at);if(Number.isFinite(at))last.set(a.phone_hash,Math.max(last.get(a.phone_hash)||0,at));}else active.add(a.phone_hash);}
 for(const a of db.prepare('SELECT phone_hash,completed_at FROM crm_quo_queue_cooldowns WHERE office_id=? AND completed_at>=?').all(office,stamp(now-30*DAY))){const at=Date.parse(a.completed_at);if(Number.isFinite(at))last.set(a.phone_hash,Math.max(last.get(a.phone_hash)||0,at));}
 const add=(id,k,at)=>{if(!id||seen.has(id)||!k||!Number.isFinite(Date.parse(at)))return;seen.add(id);if(!history.has(k))history.set(k,[]);history.get(k).push(Date.parse(at));};
 for(const a of db.prepare('SELECT call_key,phone_hash,dial_at FROM crm_phone_dials WHERE office_id=?').all(office))add(a.call_key,a.phone_hash,a.dial_at);
 // Historical preparations linked to a provider call are retained as a start-time proxy.
 for(const a of db.prepare("SELECT provider_id,phone_hash,created_at,event_at,state FROM crm_quo_attempts WHERE office_id=? AND provider_id IS NOT NULL AND provider_id<>'' ORDER BY created_at").all(office)){add('quo:'+a.provider_id,a.phone_hash,a.created_at);if(a.state==='uncertain')safety.set(a.phone_hash,Math.max(safety.get(a.phone_hash)||0,Date.parse(a.event_at)+DAY));}
 const columns=table=>new Set(db.prepare('PRAGMA table_info('+table+')').all().map(x=>x.name));
 const qc=columns('crm_quo_calls'),lc=columns('clover_crm_leads'),ac=columns('clover_crm_activity');
 if(qc.has('activity_id')&&lc.has('phone')&&ac.has('created_at'))for(const a of db.prepare('SELECT c.provider_id,l.phone,a.created_at FROM crm_quo_calls c JOIN clover_crm_leads l ON l.id=c.lead_id AND l.office_id=c.office_id JOIN clover_crm_activity a ON a.id=c.activity_id AND a.office_id=c.office_id WHERE c.office_id=?').all(office)){const n=normalize(a.phone);if(n)add('quo:'+a.provider_id,hash(n),a.created_at);}
 if(lc.has('phone')&&ac.has('source')&&ac.has('channel')&&ac.has('direction'))for(const a of db.prepare("SELECT a.id,l.phone,a.created_at FROM clover_crm_activity a JOIN clover_crm_leads l ON l.id=a.lead_id AND l.office_id=a.office_id WHERE a.office_id=? AND a.channel='call' AND a.direction='outbound' AND a.source<>'quo'").all(office)){const n=normalize(a.phone);if(n)add('manual:'+a.id,hash(n),a.created_at);}
 // An opt-out on any imported duplicate applies to the destination, not only its list row.
 if(lc.has('phone')&&lc.has('do_not_contact'))for(const row of db.prepare('SELECT phone FROM clover_crm_leads WHERE office_id=? AND do_not_contact=1').all(office)){const n=normalize(row.phone);if(n)suppressed.add(hash(n));}
 for(const row of db.prepare('SELECT phone_hash FROM crm_phone_suppressions WHERE office_id=?').all(office))suppressed.add(row.phone_hash);
 const flagged=new Set();
 const mark=(phone,label)=>{const n=normalize(phone);if(n&&flaggedLabel(label))flagged.add(hash(n));};
 if(lc.has('tags'))for(const r of db.prepare('SELECT phone,tags FROM clover_crm_leads WHERE office_id=?').all(office))mark(r.phone,r.tags);
 if(columns('crm_sales_list_rows').has('source_disposition'))for(const r of db.prepare("SELECT l.phone,r.source_disposition FROM crm_sales_list_rows r JOIN clover_crm_leads l ON l.id=r.lead_id AND l.office_id=r.office_id WHERE r.office_id=? AND r.result IN ('added','linked','removed')").all(office))mark(r.phone,r.source_disposition);
 const policy=settings.read(db,office);return {active,last,history,safety,suppressed,flagged,now,policy,windowOpen:settings.windowOpen(policy,now)};
}
function classify(s,phone){
 const n=normalize(phone),flagged=Boolean(n&&s.flagged?.has(hash(n))),base=s.policy||settings.DEFAULT,policy=flagged?{...base,maxAttempts:Math.min(base.maxAttempts,3),perDay:1,retryDays:1}:base;const result=(priority,rank,at,count=0,today=0,last=0)=>({queue_priority:priority,queue_available_at:at?stamp(at):null,queue_attempts:count,queue_today:today,queue_flagged:flagged,queue_max_attempts:policy.maxAttempts,queue_per_day:policy.perDay,rank,last});
 if(!n)return result('invalid',6,0);const k=hash(n),times=[...(s.history?.get(k)||[])].sort((a,b)=>a-b),count=times.length,last=times[count-1]||s.last.get(k)||0,day=Math.floor(s.now/DAY),today=times.filter(t=>Math.floor(t/DAY)===day).length;
 if(s.suppressed?.has(k))return result('suppressed',6,0,count,today,last);
 if(s.active.has(k))return result('reserved',7,0,count,today,last);
 if(count>=policy.maxAttempts)return result('exhausted',5,0,count,today,last);
 if(s.windowOpen===false)return result('cooldown',4,0,count,today,last);
 const safe=s.safety?.get(k)||0;if(safe>s.now)return result('cooldown',4,safe,count,today,last);
 if(!count){if(last&&last+(policy.retryDays-1)*DAY>s.now)return result('cooldown',4,last+(policy.retryDays-1)*DAY,0,0,last);return result('high',0,0,0,0,last);}
 if(flagged){const next=Math.max((Math.floor(last/DAY)+1)*DAY,last+DAY);return next>s.now?result('cooldown',4,next,count,today,last):result('retry',1,next,count,today,last);}
 const lastDay=Math.floor(last/DAY);let next;
 if(lastDay===day&&today<policy.perDay&&last+policy.gapHours*3600000<(day+1)*DAY){next=last+policy.gapHours*3600000;if(next<=s.now)return result('same_day',2,next,count,today,last);}
 else next=(lastDay+policy.retryDays)*DAY;
 if(next>s.now)return result('cooldown',4,next,count,today,last);
 return result('retry',1,next,count,today,last);
}
// Priority bands remain absolute: fresh > eligible retry > same-day retry.
 // Within a band, fewer attempts win first, then longer waiting time.
 function compare(a,b){const at=r=>Date.parse(r.queue_available_at)||0;return a.rank-b.rank||(a.rank===1||a.rank===2?a.queue_attempts-b.queue_attempts||at(a)-at(b)||a.last-b.last:a.rank===4?at(a)-at(b)||a.queue_attempts-b.queue_attempts:0);}

module.exports={DAY,RESERVATION,ACTIVE,RESET_HOLD,SAME_DAY_GAP,MAX_ATTEMPTS,hash,normalize,setup,record,recordDial,suppress,preserveOptOuts,snapshot,classify,compare,flaggedLabel};
