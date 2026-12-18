'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),{DatabaseSync}=require('node:sqlite');
const retention=require('../server/resource-retention');
const now=Date.parse('2026-12-18T12:00:00Z');
function fixture(){
 const db=new DatabaseSync(':memory:');db.exec(`PRAGMA foreign_keys=ON;
 CREATE TABLE users(id INTEGER PRIMARY KEY);
 CREATE TABLE sessions(token_hash TEXT PRIMARY KEY,user_id INTEGER REFERENCES users(id),expires_at INTEGER);
 CREATE TABLE platform_sessions(token_hash TEXT PRIMARY KEY,expires_at INTEGER);
 CREATE TABLE office_selections(token_hash TEXT PRIMARY KEY,expires_at INTEGER);
 CREATE TABLE live_presence(token_hash TEXT PRIMARY KEY REFERENCES sessions(token_hash) ON DELETE CASCADE);
 CREATE TABLE crm_staff_shifts(id TEXT PRIMARY KEY,ended_at TEXT);
 CREATE TABLE crm_staff_session_shifts(session_key TEXT PRIMARY KEY,shift_id TEXT REFERENCES crm_staff_shifts(id));
 CREATE TABLE cloud_items(kind TEXT,trashed_at TEXT,size_bytes INTEGER);
 CREATE TABLE clover_crm_activity(channel TEXT,direction TEXT,created_at TEXT);
 INSERT INTO users VALUES(1),(2);
 INSERT INTO crm_staff_shifts VALUES('old',NULL),('active',NULL);
 INSERT INTO crm_staff_session_shifts VALUES('old','old'),('active','active');
 INSERT INTO cloud_items VALUES('file','2026-01-01',123),('file',NULL,456);
 INSERT INTO clover_crm_activity VALUES('call','outbound','2026-01-01'),('call','inbound','2026-01-01');`);
 retention.setup(db);let put=db.prepare('INSERT INTO sessions VALUES(?,1,?)');put.run('old',now-8*retention.DAY);put.run('active',now+retention.DAY);put.run('recent',now-retention.DAY);db.prepare('INSERT INTO live_presence VALUES(?)').run('old');
 db.prepare('INSERT INTO platform_sessions VALUES(?,?)').run('old',now-8*retention.DAY);db.prepare('INSERT INTO office_selections VALUES(?,?)').run('old',now-8*retention.DAY);
 return db;
}
test('daily cleanup is bounded, retains employee accounts, active/recent sessions and all business records',()=>{
 const db=fixture();try{
 const put=db.prepare('INSERT INTO sessions VALUES(?,1,?)');for(let i=0;i<120;i++)put.run('z'+i,now-8*retention.DAY);
 const p=retention.preview(db,now);assert.equal(p.preview.eligibleEmployeeSessions,121);assert.equal(p.preview.cloudTrashBytesForReview,123);assert.equal(p.preview.historicalOutboundCallsForReview,1);
 assert.deepEqual(retention.maybeRun(db,now),{employee:100,platform:1,officeSelections:1});
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM users').get().n,2);
 assert.deepEqual(db.prepare('SELECT token_hash FROM sessions WHERE token_hash IN (\'active\',\'recent\') ORDER BY token_hash').all().map(r=>r.token_hash),['active','recent']);
 assert.ok(db.prepare("SELECT ended_at FROM crm_staff_shifts WHERE id='old'").get().ended_at);assert.equal(db.prepare("SELECT ended_at FROM crm_staff_shifts WHERE id='active'").get().ended_at,null);
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM cloud_items').get().n,2);assert.equal(db.prepare('SELECT COUNT(*) AS n FROM clover_crm_activity').get().n,2);
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM live_presence').get().n,0);
 assert.equal(retention.maybeRun(db,now+2*3600000),null);assert.equal(retention.get(db).lastRunAt,now);
 assert.equal(retention.maybeRun(db,now+retention.DAY).employee,21);
 }finally{db.close();}
});
test('retention settings validate ranges, use optimistic revision and disable cleanup',()=>{
 const db=fixture();try{
 const initial=retention.get(db);assert.throws(()=>retention.save(db,{...initial,sessionGraceDays:0}),{status:400});
 const saved=retention.save(db,{...initial,enabled:false});assert.equal(saved.revision,2);assert.equal(retention.maybeRun(db,now),null);
 assert.throws(()=>retention.save(db,initial),{status:409});assert.equal(db.prepare('SELECT COUNT(*) AS n FROM sessions').get().n,3);
 }finally{db.close();}
});
test('failed cleanup rolls back shift changes and preserves sessions',()=>{
 const db=fixture();try{
 db.exec("CREATE TRIGGER prevent_cleanup BEFORE DELETE ON sessions BEGIN SELECT RAISE(ABORT,'failure'); END;");
 assert.throws(()=>retention.maybeRun(db,now));
 assert.equal(db.prepare("SELECT ended_at FROM crm_staff_shifts WHERE id='old'").get().ended_at,null);
 assert.ok(db.prepare("SELECT token_hash FROM sessions WHERE token_hash='old'").get());assert.equal(retention.get(db).lastRunAt,null);
 }finally{db.close();}
});
