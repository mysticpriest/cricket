'use strict';
// Only expired authentication records are automatically removed. Business data,
// call/suppression history and cloud files are deliberately preview-only.
const DAY=86400000,BATCH=100,checks=new WeakMap();
const defaults={enabled:true,sessionGraceDays:7,cloudTrashReviewDays:30,callHistoryReviewDays:90};
function setup(db){
 db.exec(`CREATE TABLE IF NOT EXISTS resource_retention(id INTEGER PRIMARY KEY,enabled INTEGER NOT NULL,session_grace_days INTEGER NOT NULL,cloud_trash_review_days INTEGER NOT NULL,call_history_review_days INTEGER NOT NULL,revision INTEGER NOT NULL,last_run_at INTEGER NOT NULL,employee_removed INTEGER NOT NULL,platform_removed INTEGER NOT NULL,selection_removed INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS idx_retention_sessions ON sessions(expires_at);
 CREATE INDEX IF NOT EXISTS idx_retention_platform_sessions ON platform_sessions(expires_at);
 CREATE INDEX IF NOT EXISTS idx_retention_office_selections ON office_selections(expires_at);`);
 db.prepare('INSERT INTO resource_retention VALUES(1,1,7,30,90,1,0,0,0,0) ON CONFLICT(id) DO NOTHING').run();
}
function get(db){const r=db.prepare('SELECT * FROM resource_retention WHERE id=1').get();return {enabled:!!Number(r.enabled),sessionGraceDays:Number(r.session_grace_days),cloudTrashReviewDays:Number(r.cloud_trash_review_days),callHistoryReviewDays:Number(r.call_history_review_days),revision:Number(r.revision),lastRunAt:Number(r.last_run_at)||null,lastRemoved:{employee:Number(r.employee_removed),platform:Number(r.platform_removed),officeSelections:Number(r.selection_removed)}};}
function preview(db,now=Date.now()){
 const config=get(db),cut=now-config.sessionGraceDays*DAY,trash=new Date(now-config.cloudTrashReviewDays*DAY).toISOString(),calls=new Date(now-config.callHistoryReviewDays*DAY).toISOString(),count=(q,...a)=>Number(db.prepare(q).get(...a).n);
 return {config,batchLimitPerCategory:BATCH,mode:'expired_authentication_only',preview:{
  eligibleEmployeeSessions:count('SELECT COUNT(*) AS n FROM sessions WHERE expires_at<=?',cut),
  eligiblePlatformSessions:count('SELECT COUNT(*) AS n FROM platform_sessions WHERE expires_at<=?',cut),
  eligibleOfficeSelections:count('SELECT COUNT(*) AS n FROM office_selections WHERE expires_at<=?',cut),
  cloudTrashFilesForReview:count("SELECT COUNT(*) AS n FROM cloud_items WHERE kind='file' AND trashed_at<=?",trash),
  cloudTrashBytesForReview:count("SELECT COALESCE(SUM(size_bytes),0) AS n FROM cloud_items WHERE kind='file' AND trashed_at<=?",trash),
  historicalOutboundCallsForReview:count("SELECT COUNT(*) AS n FROM clover_crm_activity WHERE channel='call' AND direction='outbound' AND created_at<=?",calls)
 }};
}
function save(db,b){
 const good=(x,lo,hi)=>Number.isSafeInteger(x)&&x>=lo&&x<=hi;
 if(!b||typeof b.enabled!=='boolean'||!good(b.revision,1,Number.MAX_SAFE_INTEGER-1)||!good(b.sessionGraceDays,1,90)||!good(b.cloudTrashReviewDays,7,365)||!good(b.callHistoryReviewDays,30,730))throw Object.assign(Error('Invalid retention settings'),{status:400});
 const changed=db.prepare('UPDATE resource_retention SET enabled=?,session_grace_days=?,cloud_trash_review_days=?,call_history_review_days=?,revision=revision+1 WHERE id=1 AND revision=?').run(Number(b.enabled),b.sessionGraceDays,b.cloudTrashReviewDays,b.callHistoryReviewDays,b.revision);
 if(!Number(changed.changes))throw Object.assign(Error('Settings changed. Refresh and try again.'),{status:409});
 checks.delete(db);
 return get(db);
}
function maybeRun(db,now=Date.now()){
 if((checks.get(db)||0)>now)return null;
 // A persisted daily checkpoint plus a process-local throttle avoids waking the
 // database from an idle background timer, including after a server restart.
 checks.set(db,now+3600000);
 const first=get(db);if(!first.enabled||first.lastRunAt&&now-first.lastRunAt<DAY)return null;
 db.exec('BEGIN IMMEDIATE');try{
  const c=get(db);if(!c.enabled||c.lastRunAt&&now-c.lastRunAt<DAY){db.exec('COMMIT');return null;}
  const cutoff=now-c.sessionGraceDays*DAY;
  const eligible='SELECT token_hash FROM sessions WHERE expires_at<=? ORDER BY expires_at,token_hash LIMIT ?';
  // Close only shifts attached to the exact authentication records being removed.
  // Retain shift records and attached call/activity records.
  db.prepare('UPDATE crm_staff_shifts SET ended_at=? WHERE ended_at IS NULL AND id IN (SELECT shift_id FROM crm_staff_session_shifts WHERE session_key IN ('+eligible+'))').run(new Date(now).toISOString(),cutoff,BATCH);
  db.prepare('DELETE FROM crm_staff_session_shifts WHERE session_key IN ('+eligible+')').run(cutoff,BATCH);
  const remove=table=>Number(db.prepare('DELETE FROM '+table+' WHERE token_hash IN (SELECT token_hash FROM '+table+' WHERE expires_at<=? ORDER BY expires_at,token_hash LIMIT ?)').run(cutoff,BATCH).changes);
  const result={employee:remove('sessions'),platform:remove('platform_sessions'),officeSelections:remove('office_selections')};
  db.prepare('UPDATE resource_retention SET last_run_at=?,employee_removed=?,platform_removed=?,selection_removed=? WHERE id=1').run(now,result.employee,result.platform,result.officeSelections);
  db.exec('COMMIT');return result;
 }catch(e){db.exec('ROLLBACK');throw e;}
}
module.exports={setup,get,save,preview,maybeRun,defaults,DAY,BATCH};
