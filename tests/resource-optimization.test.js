'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const cache=require('../server/resource-cache'),queue=require('../server/crm-phone-queue'),usage=require('../server/resource-usage');
const {PostgresDatabase}=require('../server/database');
test('advisory cache is tenant-keyed, bounded, expires, and bypasses transactions',()=>{
 let now=1000,rev=0,tx=false,loads=0;
 const db={readRevision:()=>tx?null:String(rev)};
 const get=(id)=>cache.read(db,'office:'+id,['leads'],100,()=>({id,loads:++loads}),()=>now);
 assert.deepEqual(get(1),{id:1,loads:1});assert.deepEqual(get(1),{id:1,loads:1});
 assert.deepEqual(get(2),{id:2,loads:2});
 rev++;assert.equal(get(1).loads,3);
 now+=101;assert.equal(get(1).loads,4);
 tx=true;assert.equal(get(1).loads,5);assert.equal(get(1).loads,6);
 tx=false;assert.equal(get(1).loads,4);
 for(let i=10;i<200;i++)get(i);
 assert.ok(cache.stats(db).cachedReadEntries<=80);
});
test('adapter invalidates only affected advisory dependencies and never caches a transaction schema read',()=>{
 const db=Object.create(PostgresDatabase.prototype);let calls=0;
 Object.assign(db,{revisions:new Map(),schemaRevision:0,schemaCache:new Map(),inTransaction:false,stats:{schemaHits:0},
  call(q){calls++;return q.mode==='all'?[{name:'id'}]:q.mode==='run'?{changes:1}:null;}});
 const before=db.readRevision(['clover_crm_leads']);
 db.prepare('UPDATE sessions SET last_active_at=? WHERE token_hash=?').run(1,'a');
 assert.equal(db.readRevision(['clover_crm_leads']),before);
 db.prepare('UPDATE clover_crm_leads SET company=? WHERE id=?').run('x','id');
 assert.notEqual(db.readRevision(['clover_crm_leads']),before);
 const c=calls;db.prepare('PRAGMA table_info(clover_crm_leads)').all();db.prepare('PRAGMA table_info(clover_crm_leads)').all();assert.equal(calls,c+1);
 db.exec('BEGIN IMMEDIATE');assert.equal(db.readRevision(['clover_crm_leads']),null);
 db.prepare('PRAGMA table_info(clover_crm_leads)').all();assert.equal(calls,c+3);
 db.exec('COMMIT');db.exec('ALTER TABLE clover_crm_leads ADD COLUMN other TEXT');
 db.prepare('PRAGMA table_info(clover_crm_leads)').all();assert.equal(calls,c+6);
});
test('focused reservation checks agree with the full queue including duplicate numbers, old calls and opt-outs',()=>{
 const db=new DatabaseSync(':memory:');
 try{
 db.exec(`CREATE TABLE offices(id INTEGER PRIMARY KEY);
 CREATE TABLE crm_quo_attempts(office_id INTEGER,phone_hash TEXT,state TEXT,created_at TEXT,event_at TEXT,provider_id TEXT);
 CREATE TABLE clover_crm_leads(id TEXT,office_id INTEGER,phone TEXT,do_not_contact INTEGER);
 CREATE TABLE clover_crm_activity(id TEXT,office_id INTEGER,lead_id TEXT,created_at TEXT,source TEXT,channel TEXT,direction TEXT);
 CREATE TABLE crm_quo_calls(office_id INTEGER,provider_id TEXT,lead_id TEXT,activity_id TEXT);
 INSERT INTO offices VALUES(1),(2);
 INSERT INTO clover_crm_leads VALUES('a',1,'+15551234567',0),('b',1,'5551234567',1),('c',1,'+15551234568',0),('d',2,'+15551234567',0);`);
 queue.setup(db);
 const now=Date.parse('2026-12-18T12:00:00Z'),at=new Date(now-2*queue.DAY).toISOString(),a=queue.hash('+15551234567'),b=queue.hash('+15551234568');
 db.prepare('INSERT INTO crm_phone_dials VALUES(?,?,?,?)').run(1,'quo:a',a,at);
 db.prepare('INSERT INTO crm_phone_dials VALUES(?,?,?,?)').run(1,'quo:b',b,at);
 db.prepare('INSERT INTO crm_phone_dials VALUES(?,?,?,?)').run(2,'quo:c',a,new Date(now).toISOString());
 db.prepare('INSERT INTO crm_quo_attempts VALUES(?,?,?,?,?,?)').run(1,b,'prepared',new Date(now-1000).toISOString(),new Date(now-1000).toISOString(),'');
 db.prepare('INSERT INTO clover_crm_activity VALUES(?,?,?,?,?,?,?)').run('legacy',1,'a',at,'manual','call','outbound');
 const all=queue.snapshot(db,1,now);
 for(const phone of ['+15551234567','+15551234568','+15551234569'])assert.deepEqual(queue.classify(queue.snapshot(db,1,now,phone),phone),queue.classify(all,phone));
 assert.equal(queue.classify(all,'+15551234567').queue_priority,'suppressed');
 assert.equal(queue.classify(all,'+15551234568').queue_priority,'reserved');
 }finally{db.close();}
});
test('storage report provides read-only cleanup counts and distinguishes estimates',()=>{
 const db=new DatabaseSync(':memory:');
 try{
 const now=Date.parse('2026-12-18T12:00:00Z');
 db.exec(`CREATE TABLE sessions(expires_at INTEGER);
 CREATE TABLE platform_sessions(expires_at INTEGER);
 CREATE TABLE crm_finished_phones(finished_at TEXT);
 CREATE TABLE cloud_items(kind TEXT,trashed_at TEXT,size_bytes INTEGER);
 INSERT INTO sessions VALUES(1),(9999999999999);
 INSERT INTO platform_sessions VALUES(1);
 INSERT INTO crm_finished_phones VALUES('2026-11-01T00:00:00.000Z');
 INSERT INTO cloud_items VALUES('file','2026-12-01',123),('file',NULL,1000);`);
 const r=usage.read(db,now,{CRICKET_STORAGE_BUDGET_BYTES:'1'});
 assert.equal(r.preview.expiredEmployeeSessions,1);assert.equal(r.preview.expiredFinishedEntries,1);assert.equal(r.preview.trashedCloudBytes,123);
 assert.equal(r.warningThreshold,90);assert.ok(r.databaseBytes>0);assert.equal(r.scope,'database_estimate_not_provider_quota');
 assert.equal(db.prepare('SELECT count(*) AS n FROM sessions').get().n,2);
 }finally{db.close();}
});
test('worker queue omits large notes and tags while keeping ordering and legacy API fields',()=>{
 const db=new DatabaseSync(':memory:');
 try{
 db.exec(`CREATE TABLE offices(id INTEGER PRIMARY KEY); INSERT INTO offices VALUES(1),(2);
 CREATE TABLE crm_quo_attempts(office_id INTEGER,phone_hash TEXT,state TEXT,created_at TEXT,event_at TEXT,provider_id TEXT);
 CREATE TABLE clover_crm_leads(id TEXT,office_id INTEGER,company TEXT,contact TEXT,email TEXT,phone TEXT,campaign TEXT,campaign_id TEXT,stage TEXT,do_not_contact INTEGER,industry TEXT,job_title TEXT,website TEXT,region TEXT,follow_up TEXT,notes TEXT,tags TEXT,updated_at TEXT);
 CREATE TABLE clover_crm_activity(id TEXT,office_id INTEGER,lead_id TEXT,outcome TEXT,created_at TEXT);
 INSERT INTO clover_crm_leads VALUES('a',1,'Company','Person','','+15551234567','Campaign',NULL,'New',0,'Industry','Owner','example.com','Region','','Long notes','tag','2026-12-18'),('b',2,'Other','Other','','+15551234568','Other',NULL,'New',0,'','','','','','Other notes','','2026-12-18');`);
 db.exec('ALTER TABLE clover_crm_leads ADD COLUMN flow_removed_at TEXT');
 queue.setup(db);const flow=require('../server/crm-flow'), run=(q)=>flow.route({db,office:1,url:new URL('http://localhost/?'+q),send:(_,status,data)=>data,res:{}});
 const legacy=run(''),worker=run('view=worker');assert.equal(legacy.rows[0].notes,'Long notes');assert.ok(!Object.hasOwn(worker.rows[0],'notes'));assert.ok(!Object.hasOwn(worker.rows[0],'tags'));assert.equal(worker.rows[0].updated_at,'2026-12-18');assert.equal(worker.rows[0].queue_priority,legacy.rows[0].queue_priority);assert.deepEqual(worker.rows.map(r=>r.id),['a']);
 // 15 simulated workers sharing one office view, without contacting any dialer.
 let revision=0,queries=0;
 const adapter={readRevision:()=>String(revision),prepare(sql){queries++;return db.prepare(sql);}};
 const view=(office)=>flow.route({db:adapter,office,url:new URL('http://localhost/?view=worker'),send:(_,status,data)=>data,res:{}});
 const first=view(1),coldQueries=queries;assert.ok(coldQueries>0);
 for(let worker=1;worker<15;worker++)assert.deepEqual(view(1),first);
 assert.equal(queries,coldQueries);assert.equal(cache.stats(adapter).cachedReadHits,14);
 assert.deepEqual(view(2).rows.map(r=>r.id),['b']);
 const stamp=new Date().toISOString();db.prepare('INSERT INTO crm_quo_attempts VALUES(?,?,?,?,?,?)').run(1,queue.hash('+15551234567'),'prepared',stamp,stamp,'');revision++;
 assert.equal(view(1).rows.length,0);assert.equal(view(2).rows.length,1);
 console.log('15-worker advisory workload:',coldQueries,'DB read preparations for one cold view; 14 cache hits; reservation invalidation and office isolation verified.');
 }finally{db.close();}
});
