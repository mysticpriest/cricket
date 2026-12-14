'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),{DatabaseSync}=require('node:sqlite'),crm=require('../server/clover-crm'),pool=require('../server/crm-quo-pool'),shifts=require('../server/crm-staff-shifts'),{createHash}=require('node:crypto');
const key='test-provider-key',hash=createHash('sha256').update(key).digest('hex');
function fixture(){
 const db=new DatabaseSync(':memory:');
 db.exec("CREATE TABLE offices(id INTEGER PRIMARY KEY,slug TEXT,active INTEGER);CREATE TABLE users(id INTEGER PRIMARY KEY,office_id INTEGER,display_name TEXT,role TEXT);INSERT INTO offices VALUES(1,'clover-official',1),(2,'other',1);INSERT INTO users VALUES(1,1,'Admin','admin'),(2,1,'Agent A','agent'),(3,1,'Agent B','agent'),(4,1,'Agent C','agent'),(5,2,'Other','admin');");
 crm.setup(db);
 db.prepare("INSERT INTO crm_quo_webhooks(office_id,callback_id,provider_id,org_id,secret,key_hash,state,last_received,last_test,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)").run(1,'callback','WHtest','ORtest','encrypted-test',hash,'registered','',new Date().toISOString(),new Date().toISOString());
 const numbers=[{id:'PNline1',name:'One',number:'+13125550101',users:[{id:'USuser1',email:'one@example.test'}]},{id:'PNline2',name:'Two',number:'+13125550102',users:[{id:'USuser2',email:'two@example.test'}]}];
 const admin={id:1,role:'admin'},a={id:2,role:'agent'},b={id:3,role:'agent'},c={id:4,role:'agent'};
 const body={enabled:true,provider_authorized:true,pairs:numbers.map(n=>({id:n.id,userId:n.users[0].id}))};
 return {db,numbers,admin,a,b,c,body};
}
test('pool requires explicit authorization and signed webhook; only admin configures distinct provider lines',()=>{
 const {db,numbers,admin,a,body}=fixture();
 assert.throws(()=>pool.set(db,1,a,key,numbers,body),e=>e.status===403);
 assert.throws(()=>pool.set(db,1,admin,key,numbers,{...body,provider_authorized:false}),e=>e.status===400);
 assert.throws(()=>pool.set(db,1,admin,key,numbers,{...body,pairs:[body.pairs[0],body.pairs[0]]}),e=>e.status===400);
 assert.equal(pool.set(db,1,admin,key,numbers,body).enabled,true);
 assert.throws(()=>pool.claim(db,1,a,key,numbers),e=>e.status===409);
 assert.equal(pool.current(db,2,{id:5,role:'admin'},key,numbers),null);
 db.close();
});
test('pool assigns one line per shift, excludes other workers, and reassigns after clock-out',()=>{
 const {db,numbers,admin,a,b,c,body}=fixture();
 pool.set(db,1,admin,key,numbers,body);
 shifts.start(db,1,a.id,'Leon');shifts.start(db,1,b.id,'Stefan');shifts.start(db,1,c.id,'Lazar');
 const first=pool.claim(db,1,a,key,numbers),second=pool.claim(db,1,b,key,numbers);
 assert.notEqual(first.id,second.id);
 assert.equal(pool.claim(db,1,a,key,numbers).id,first.id);
 assert.throws(()=>pool.assertCurrent(db,1,a,key,second,numbers),e=>e.status===409);
 assert.throws(()=>pool.claim(db,1,c,key,numbers),e=>e.status===409);
 assert.throws(()=>pool.set(db,1,admin,key,numbers,{enabled:false}),e=>e.status===409);
 shifts.end(db,1,a.id);
 assert.equal(pool.current(db,1,a,key,numbers),null);
 assert.equal(pool.claim(db,1,c,key,numbers).id,first.id);
 assert.equal(pool.current(db,1,b,'different-key',numbers),null);
 shifts.end(db,1,b.id);shifts.end(db,1,c.id);
 assert.equal(pool.set(db,1,admin,key,numbers,{enabled:false}).enabled,false);
 db.close();
});
