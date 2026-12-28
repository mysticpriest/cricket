'use strict';
// Manual office-scoped retention. Numeric rollups and deletion share one transaction.
const {createHash}=require('node:crypto');
const queue=require('./crm-phone-queue');
const DAY=86400000,BATCH=200,AGES=[7,30,60,90,180];
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const hash=s=>createHash('sha256').update(String(s)).digest('hex');
const hour=s=>"substr("+s+",1,13)||':00:00.000Z'";
function setup(db){db.exec(`
CREATE TABLE IF NOT EXISTS crm_archive_activity(office_id INTEGER NOT NULL REFERENCES offices(id),created_at TEXT NOT NULL,actor_id INTEGER NOT NULL,campaign_key TEXT NOT NULL,worker TEXT NOT NULL,channel TEXT NOT NULL,direction TEXT NOT NULL,outcome TEXT NOT NULL,source TEXT NOT NULL,event_count INTEGER NOT NULL,duration_seconds INTEGER NOT NULL,timed_count INTEGER NOT NULL,PRIMARY KEY(office_id,created_at,actor_id,campaign_key,worker,channel,direction,outcome,source));
CREATE TABLE IF NOT EXISTS crm_archive_verified(office_id INTEGER NOT NULL REFERENCES offices(id),completed_at TEXT NOT NULL,actor_id INTEGER NOT NULL,calls INTEGER NOT NULL,answered INTEGER NOT NULL,PRIMARY KEY(office_id,completed_at,actor_id));
CREATE TABLE IF NOT EXISTS crm_archive_shifts(office_id INTEGER NOT NULL REFERENCES offices(id),shift_id TEXT NOT NULL REFERENCES crm_staff_shifts(id),calls INTEGER NOT NULL,documented INTEGER NOT NULL,talk_seconds INTEGER NOT NULL,meetings INTEGER NOT NULL,answered INTEGER NOT NULL,PRIMARY KEY(office_id,shift_id));
CREATE TABLE IF NOT EXISTS crm_archive_provider_keys(provider_hash TEXT PRIMARY KEY,office_id INTEGER NOT NULL REFERENCES offices(id));
CREATE INDEX IF NOT EXISTS idx_cleanup_attempt_lead ON crm_quo_attempts(office_id,lead_id,event_at);
`);if(db.prepare('PRAGMA table_info(clover_crm_appointments)').all().length)db.exec('CREATE INDEX IF NOT EXISTS idx_cleanup_appointment_lead ON clover_crm_appointments(office_id,lead_id)');}
const ELIGIBLE=`l.office_id=? AND l.updated_at<? AND l.created_at<? AND COALESCE(l.follow_up,'')=''
 AND NOT EXISTS(SELECT 1 FROM crm_sales_list_rows r WHERE r.office_id=l.office_id AND r.lead_id=l.id AND r.result IN ('added','linked'))
 AND NOT EXISTS(SELECT 1 FROM clover_crm_appointments p WHERE p.office_id=l.office_id AND p.lead_id=l.id)
 AND NOT EXISTS(SELECT 1 FROM clover_crm_activity a WHERE a.office_id=l.office_id AND a.lead_id=l.id AND a.created_at>=?)
 AND NOT EXISTS(SELECT 1 FROM crm_quo_calls q WHERE q.office_id=l.office_id AND q.lead_id=l.id AND q.completed_at>=?)
 AND NOT EXISTS(SELECT 1 FROM crm_quo_attempts t WHERE t.office_id=l.office_id AND t.lead_id=l.id AND (t.state NOT IN ('completed','released') OR t.event_at>=? OR t.created_at>=?))
 AND NOT EXISTS(SELECT 1 FROM crm_quo_attempts t JOIN crm_quo_calls q ON q.provider_id=t.provider_id WHERE t.office_id=l.office_id AND t.lead_id=l.id AND q.lead_id<>l.id)
 AND NOT EXISTS(SELECT 1 FROM crm_quo_calls q JOIN crm_quo_attempts t ON t.provider_id=q.provider_id WHERE q.office_id=l.office_id AND q.lead_id=l.id AND t.lead_id<>l.id)
 AND NOT EXISTS(SELECT 1 FROM crm_staff_shift_activity k JOIN crm_staff_shifts s ON s.id=k.shift_id JOIN clover_crm_activity a ON a.id=k.activity_id WHERE a.office_id=l.office_id AND a.lead_id=l.id AND s.office_id=l.office_id AND s.ended_at IS NULL)
 AND NOT EXISTS(SELECT 1 FROM crm_staff_shift_calls k JOIN crm_staff_shifts s ON s.id=k.shift_id JOIN crm_quo_calls q ON q.provider_id=k.provider_id WHERE q.office_id=l.office_id AND q.lead_id=l.id AND s.office_id=l.office_id AND s.ended_at IS NULL)
 AND NOT EXISTS(SELECT 1 FROM crm_staff_shift_attempts k JOIN crm_staff_shifts s ON s.id=k.shift_id JOIN crm_quo_attempts t ON t.id=k.attempt_id WHERE t.office_id=l.office_id AND t.lead_id=l.id AND s.office_id=l.office_id AND s.ended_at IS NULL)`;
function selection(db,office,days,now=Date.now()){
 if(!AGES.includes(days))fail(400,'Choose a supported retention period');
 const cutoff=new Date(Math.floor((now-days*DAY)/DAY)*DAY).toISOString(),args=[office,...Array(6).fill(cutoff)];
 const total=Number(db.prepare('SELECT COUNT(*) AS n FROM clover_crm_leads l WHERE '+ELIGIBLE).get(...args).n);
 const rows=db.prepare('SELECT l.id,l.updated_at FROM clover_crm_leads l WHERE '+ELIGIBLE+' ORDER BY l.updated_at,l.id LIMIT ?').all(...args,BATCH);
 const ids=rows.map(r=>r.id),marks=ids.map(()=>'?').join(',');
 const count=t=>ids.length?Number(db.prepare('SELECT COUNT(*) AS n FROM '+t+' WHERE office_id=? AND lead_id IN ('+marks+')').get(office,...ids).n):0;
 const activity=count('clover_crm_activity'),calls=count('crm_quo_calls'),attempts=count('crm_quo_attempts');
 const token=hash(JSON.stringify([office,days,cutoff,rows,total,activity,calls,attempts]));
 return {ids,preview:{days,cutoff,eligible:total,contacts:ids.length,activity,verified_calls:calls,attempts,more:total>ids.length,token}};
}
const WORKER="COALESCE(s.worker,'Unassigned')";
const joins=" LEFT JOIN crm_quo_calls q ON q.activity_id=a.id AND q.office_id=a.office_id AND q.actor_id=a.actor_id LEFT JOIN crm_staff_shift_calls sc ON sc.provider_id=q.provider_id LEFT JOIN crm_staff_shift_activity sa ON sa.activity_id=a.id LEFT JOIN crm_staff_shifts s ON s.id=COALESCE(sc.shift_id,sa.shift_id) AND s.office_id=a.office_id AND s.actor_id=a.actor_id ";
function purge(db,office,actor,b,audit,now=Date.now()){
 if(b?.confirmation!=='CLEAR'||typeof b?.token!=='string')fail(400,'Preview cleanup and type CLEAR to confirm');
 db.exec('BEGIN IMMEDIATE');try{
  const {ids,preview}=selection(db,office,b.days,now);
  if(b.token!==preview.token)fail(409,'Cleanup eligibility changed. Preview again before clearing.');
  if(!ids.length){db.exec('COMMIT');return {removed:0,activity:0,more:false};}
  const inIds=' IN ('+ids.map(()=>'?').join(',')+')',args=[office,...ids];
  const activityWhere='a.office_id=? AND a.lead_id'+inIds,callWhere='q.office_id=? AND q.lead_id'+inIds,attemptWhere='t.office_id=? AND t.lead_id'+inIds;
  // All dimensions are categories, employee/campaign keys, UTC hour, and numeric counts; no lead key, phone, company, notes or activity ID.
  const dimensions=[hour('a.created_at'),'a.actor_id',"COALESCE(a.campaign_id,'')",WORKER,'a.channel','a.direction','a.outcome','a.source'];
  db.prepare('INSERT INTO crm_archive_activity(office_id,created_at,actor_id,campaign_key,worker,channel,direction,outcome,source,event_count,duration_seconds,timed_count) SELECT a.office_id,'+dimensions.join(',')+',COUNT(*),SUM(a.duration_seconds),SUM(CASE WHEN a.duration_seconds>0 THEN 1 ELSE 0 END) FROM clover_crm_activity a '+joins+' WHERE '+activityWhere+' GROUP BY a.office_id,'+dimensions.join(',')+' ON CONFLICT(office_id,created_at,actor_id,campaign_key,worker,channel,direction,outcome,source) DO UPDATE SET event_count=crm_archive_activity.event_count+excluded.event_count,duration_seconds=crm_archive_activity.duration_seconds+excluded.duration_seconds,timed_count=crm_archive_activity.timed_count+excluded.timed_count').run(...args);
  db.prepare("INSERT INTO crm_archive_verified(office_id,completed_at,actor_id,calls,answered) SELECT q.office_id,"+hour('q.completed_at')+",q.actor_id,COUNT(*),SUM(CASE WHEN q.answered=1 THEN 1 ELSE 0 END) FROM crm_quo_calls q JOIN clover_crm_activity a ON a.id=q.activity_id AND a.office_id=q.office_id AND a.actor_id=q.actor_id WHERE "+callWhere+" AND a.channel='call' AND a.direction='outbound' GROUP BY q.office_id,"+hour('q.completed_at')+",q.actor_id ON CONFLICT(office_id,completed_at,actor_id) DO UPDATE SET calls=crm_archive_verified.calls+excluded.calls,answered=crm_archive_verified.answered+excluded.answered").run(...args);
  // Match the existing shift report: completed unlogged provider attempts plus logged calls (logged wins).
  const shiftSQL="SELECT s.office_id,s.id AS shift_id,1 AS documented,a.duration_seconds AS talk_seconds,CASE WHEN a.outcome='Meeting booked' THEN 1 ELSE 0 END AS meetings,q.answered AS answered FROM crm_staff_shift_calls k JOIN crm_staff_shifts s ON s.id=k.shift_id JOIN crm_quo_calls q ON q.provider_id=k.provider_id AND q.office_id=s.office_id AND q.actor_id=s.actor_id JOIN clover_crm_activity a ON a.id=q.activity_id AND a.office_id=q.office_id WHERE "+callWhere+
   " UNION ALL SELECT s.office_id,s.id AS shift_id,0,t.duration_seconds,0,CASE WHEN t.provider_status IN ('answered','completed_answered') THEN 1 ELSE 0 END FROM crm_staff_shift_attempts k JOIN crm_staff_shifts s ON s.id=k.shift_id JOIN crm_quo_attempts t ON t.id=k.attempt_id AND t.office_id=s.office_id AND t.actor_id=s.actor_id WHERE "+attemptWhere+" AND t.state='completed' AND t.provider_id<>'' AND (SELECT COUNT(*) FROM crm_quo_attempts x WHERE x.provider_id=t.provider_id AND x.state='completed')=1 AND NOT EXISTS(SELECT 1 FROM crm_staff_shift_calls sc JOIN crm_quo_calls q ON q.provider_id=sc.provider_id WHERE q.provider_id=t.provider_id)";
  db.prepare('INSERT INTO crm_archive_shifts(office_id,shift_id,calls,documented,talk_seconds,meetings,answered) SELECT office_id,shift_id,COUNT(*),SUM(documented),SUM(talk_seconds),SUM(meetings),SUM(answered) FROM ('+shiftSQL+') x GROUP BY office_id,shift_id ON CONFLICT(office_id,shift_id) DO UPDATE SET calls=crm_archive_shifts.calls+excluded.calls,documented=crm_archive_shifts.documented+excluded.documented,talk_seconds=crm_archive_shifts.talk_seconds+excluded.talk_seconds,meetings=crm_archive_shifts.meetings+excluded.meetings,answered=crm_archive_shifts.answered+excluded.answered').run(...args,...args);
  // Keep the minimum phone-safety ledger: opt-out hashes and historical dial keys,
  // never raw phones in archive tables. Bound the database round trips to chunks.
  function insertRows(table,columns,rows){
   const width=columns.length;
   for(let offset=0;offset<rows.length;offset+=100){const batch=rows.slice(offset,offset+100);db.prepare('INSERT INTO '+table+'('+columns.join(',')+') VALUES '+batch.map(()=> '('+Array(width).fill('?').join(',')+')').join(',')+' ON CONFLICT DO NOTHING').run(...batch.flat());}
  }
  const suppressed=db.prepare('SELECT phone FROM clover_crm_leads WHERE office_id=? AND do_not_contact=1 AND id'+inIds).all(...args).map(l=>queue.normalize(l.phone)).filter(Boolean);
  insertRows('crm_phone_suppressions',['office_id','phone_hash','created_at'],[...new Set(suppressed)].map(p=>[office,queue.hash(p),new Date(now).toISOString()]));
  const dialRows=[],addDial=(key,phoneHash,time)=>{const at=Date.parse(time);if(phoneHash&&Number.isFinite(at)&&at<=now+60000)dialRows.push([office,key,phoneHash,new Date(at).toISOString()]);};
  for(const d of db.prepare("SELECT t.provider_id,t.phone_hash,t.created_at FROM crm_quo_attempts t WHERE "+attemptWhere+" AND t.provider_id<>''").all(...args))addDial('quo:'+d.provider_id,d.phone_hash,d.created_at);
  const provider=db.prepare('SELECT q.provider_id,l.phone,a.created_at FROM crm_quo_calls q JOIN clover_crm_leads l ON l.id=q.lead_id AND l.office_id=q.office_id JOIN clover_crm_activity a ON a.id=q.activity_id AND a.office_id=q.office_id WHERE '+callWhere).all(...args);
  for(const d of provider){const p=queue.normalize(d.phone);if(p)addDial('quo:'+d.provider_id,queue.hash(p),d.created_at);}
  const dials=db.prepare("SELECT a.id,l.phone,a.created_at FROM clover_crm_activity a JOIN clover_crm_leads l ON l.id=a.lead_id AND l.office_id=a.office_id WHERE "+activityWhere+" AND a.channel='call' AND a.direction='outbound' AND a.source<>'quo'").all(...args);
  for(const d of dials){const p=queue.normalize(d.phone);if(p)addDial('manual:'+d.id,queue.hash(p),d.created_at);}
  insertRows('crm_phone_dials',['office_id','call_key','phone_hash','dial_at'],dialRows);
  insertRows('crm_archive_provider_keys',['provider_hash','office_id'],provider.map(d=>[hash(d.provider_id),office]));
  const child=(table,column,source)=>db.prepare('DELETE FROM '+table+' WHERE '+column+' IN (SELECT id FROM '+source+' WHERE office_id=? AND lead_id'+inIds+')').run(...args);
  child('crm_staff_shift_activity','activity_id','clover_crm_activity');
  db.prepare('DELETE FROM crm_staff_shift_calls WHERE provider_id IN (SELECT provider_id FROM crm_quo_calls WHERE office_id=? AND lead_id'+inIds+')').run(...args);
  child('crm_staff_shift_attempts','attempt_id','crm_quo_attempts');child('crm_quo_reconciled','attempt_id','crm_quo_attempts');
  for(const t of ['crm_quo_calls','crm_quo_attempts','clover_crm_activity','crm_sales_list_rows'])db.prepare('DELETE FROM '+t+' WHERE office_id=? AND lead_id'+inIds).run(...args);
  const removed=Number(db.prepare('DELETE FROM clover_crm_leads WHERE office_id=? AND id'+inIds).run(...args).changes);
  if(removed!==ids.length)fail(409,'Cleanup scope changed. No contacts were deleted.');
  audit(null,actor,'crm_contact_cleanup',JSON.stringify({contacts:removed,activity:preview.activity,days:b.days,cutoff:preview.cutoff}));
  db.exec('COMMIT');return {removed,activity:preview.activity,verified_calls:preview.verified_calls,more:preview.more};
 }catch(e){db.exec('ROLLBACK');throw e;}
}
async function route({req,res,url,user,office,db,send,readBody,audit}){
 if(user.role!=='admin')fail(403,'Only office administrators can clear contact data');
 if(req.method==='GET')return send(res,200,selection(db,office,Number(url.searchParams.get('days')||30)).preview);
 if(req.method==='POST'){const result=purge(db,office,user.id,await readBody(req),audit);return send(res,200,{...result,cache_entries_cleared:require('./resource-cache').pruneInvalid(db)});}
 fail(405,'Method unavailable');
}
function alreadyArchived(db,provider){return !!db.prepare('SELECT provider_hash FROM crm_archive_provider_keys WHERE provider_hash=?').get(hash(provider));}
module.exports={setup,selection,purge,route,alreadyArchived,AGES,BATCH};
