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

test('five distinct authorized Quo users share one number with isolated calls and destination locks',async()=>{
 const {db,admin}=fixture(),hooks=require('../server/crm-quo-webhooks'),queue=require('../server/crm-phone-queue'),{randomUUID}=require('node:crypto');
 db.exec("INSERT INTO users VALUES(6,1,'Agent D','agent'),(7,1,'Agent E','agent'),(8,1,'Agent F','agent');");
 const numbers=[{id:'PNshared',name:'Shared sales',number:'+13125550100',users:Array.from({length:5},(_,i)=>({id:'USslot'+i,email:'slot'+i+'@example.test'}))}];
 const pairs=numbers[0].users.map(u=>({id:'PNshared',userId:u.id})),body={enabled:true,mode:'shared',provider_authorized:true,pairs};
 assert.throws(()=>pool.set(db,1,admin,key,numbers,{...body,mode:'exclusive'}),e=>e.status===400);
 assert.throws(()=>pool.set(db,1,admin,key,numbers,{...body,pairs:[pairs[0],pairs[0]]}),e=>e.status===400);
 pool.set(db,1,admin,key,numbers,body);
 const workers=['Leon','Stefan','Lazar','Gemo','Sead'],ids=[2,3,4,6,7],agents=ids.map(id=>({id,role:'agent'})),slots=[],attempts=[];
 const req=async(path,method='GET',body={})=>{const url=new URL('http://localhost/api/crm/'+path);return crm.route({p:url.pathname,url,req:{method},res:{},user:{...admin,office:{id:1}},db,send:(_,status,data)=>data,readBody:async()=>body,audit:()=>{}});};
 for(let i=0;i<5;i++){
  shifts.start(db,1,ids[i],workers[i]);const line=pool.claim(db,1,agents[i],key,numbers);slots.push(line);
  const lead=(await req('leads','POST',{company:'Test '+i,stage:'New',phone:'+1312555020'+i})).lead;
  const phone='+1312555020'+i;
  const a=hooks.prepare(db,1,lead.id,ids[i],line,phone,key,true,false,'',()=>pool.assertCurrent(db,1,agents[i],key,line,numbers));attempts.push({lead:lead.id,phone,...a});
 }
 assert.equal(new Set(slots.map(x=>x.id)).size,1);assert.equal(new Set(slots.map(x=>x.userId)).size,5);
 assert.equal(pool.status(db,1).leases.length,5);
 assert.throws(()=>hooks.prepare(db,1,attempts[0].lead,ids[1],slots[1],attempts[0].phone,key,true),e=>e.status===409);
 const webhook={office_id:1,org_id:'ORreal',key_hash:queue.hash(key)},stamp=new Date().toISOString();
 for(let i=0;i<5;i++){const a=attempts[i];hooks.applyEvent(db,webhook,{apiVersion:'2026-03-30',type:'call.answered',createdAt:stamp,data:{resource:{id:'ACslot'+i,direction:'outgoing',createdAt:stamp,updatedAt:stamp},context:{orgId:'ORreal',phoneNumberId:'PNshared',userId:slots[i].userId,participants:{resolution:'available',external:[a.phone]}}}});}
 for(let i=0;i<5;i++)assert.equal(hooks.signal(db,1,attempts[i].lead,ids[i],attempts[i].attempt_id,key).state,'connected');
 for(let i=0;i<5;i++){const a=attempts[i];hooks.applyEvent(db,webhook,{apiVersion:'2026-03-30',type:'call.completed',createdAt:stamp,data:{resource:{id:'ACslot'+i,direction:'outgoing',createdAt:stamp,updatedAt:stamp,duration:20+i,status:'answered'},context:{orgId:'ORreal',phoneNumberId:'PNshared',userId:slots[i].userId,participants:{resolution:'available',external:[a.phone]}}}});assert.equal(hooks.completed(db,1,a.lead,ids[i],slots[i],a.phone,key)[0].id,'ACslot'+i);}
 // Ending one shift must not remove the other four leases on that same line.
 shifts.end(db,1,ids[0]);const replacement={id:8,role:'agent'};shifts.start(db,1,8,'Leon');assert.equal(pool.claim(db,1,replacement,key,numbers).userId,slots[0].userId);assert.equal(pool.status(db,1).leases.length,5);
 assert.equal(pool.current(db,1,agents[1],key,numbers).userId,slots[1].userId);
 db.close();
});
