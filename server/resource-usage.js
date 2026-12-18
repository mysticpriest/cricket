'use strict';
// Read-only platform diagnostics; no provider key, no customer record contents.
// Database size is a local estimate, not the provider's billed branch size.
const cache=require('./resource-cache');
function read(db,now=Date.now(),env=process.env){
 return cache.read(db,'platform:resource-usage',[],60000,()=>{
  const postgres=typeof db.readRevision==='function';
  const result=postgres?db.prepare('SELECT pg_database_size(current_database()) AS bytes').get():null;
  const bytes=postgres?Number(result?.bytes):Number(db.prepare('PRAGMA page_count').get().page_count)*Number(db.prepare('PRAGMA page_size').get().page_size);
  const limit=Number(env.CRICKET_STORAGE_BUDGET_BYTES||1073741824);
  const budget=Number.isSafeInteger(limit)&&limit>0?limit:1073741824;
  const percent=Number.isFinite(bytes)?bytes/budget*100:null;
  const threshold=percent>=90?90:percent>=75?75:percent>=50?50:0;
  const tables=postgres?db.prepare("SELECT c.relname AS name,pg_total_relation_size(c.oid) AS bytes FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=current_schema() AND c.relkind='r' ORDER BY bytes DESC,c.relname LIMIT 10").all():[];
  const count=(sql,...args)=>Number(db.prepare(sql).get(...args).n);
  return {asOf:new Date(now).toISOString(),databaseBytes:bytes,storageBudgetBytes:budget,storagePercent:percent,warningThreshold:threshold,tables,
   preview:{expiredEmployeeSessions:count('SELECT COUNT(*) AS n FROM sessions WHERE expires_at<=?',now),expiredPlatformSessions:count('SELECT COUNT(*) AS n FROM platform_sessions WHERE expires_at<=?',now),expiredFinishedEntries:count('SELECT COUNT(*) AS n FROM crm_finished_phones WHERE finished_at<=?',new Date(now-14*86400000).toISOString()),trashedCloudFiles:count("SELECT COUNT(*) AS n FROM cloud_items WHERE kind='file' AND trashed_at IS NOT NULL"),trashedCloudBytes:count("SELECT COALESCE(SUM(size_bytes),0) AS n FROM cloud_items WHERE kind='file' AND trashed_at IS NOT NULL")},
   scope:'database_estimate_not_provider_quota'};
 });
}
module.exports={read};
