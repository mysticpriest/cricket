'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),{DatabaseSync}=require('node:sqlite'),{randomUUID}=require('node:crypto');
const crm=require('../server/clover-crm'),queue=require('../server/crm-phone-queue');
function fixture(t){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 db.exec("PRAGMA foreign_keys=ON;CREATE TABLE offices(id INTEGER PRIMARY KEY,slug TEXT,active INTEGER);CREATE TABLE users(id INTEGER PRIMARY KEY,office_id INTEGER,display_name TEXT,role TEXT);INSERT INTO offices VALUES(1,'one',1),(2,'two',1);INSERT INTO users VALUES(1,1,'Worker','agent'),(2,1,'Manager','admin'),(3,2,'Other','agent');");
 crm.setup(db);crm.setup(db);
 const agent={id:1,role:'agent',office:{id:1}},admin={id:2,role:'admin',office:{id:1}},other={id:3,role:'agent',office:{id:2}},audit=[];
 const req=async(path,method='GET',body={},user=agent)=>{const url=new URL('http://localhost/api/crm/'+path);return crm.route({p:url.pathname,url,req:{method},res:{},user,db,send:(_,status,data)=>({status,...data}),readBody:async()=>body,audit:(...a)=>audit.push(a)});};
 const create=async(phone,user=agent,stage='New')=>(await req('leads','POST',{company:'Example',contact:'Contact',phone,stage},user)).lead;
 const del=(lead,user=agent,body={})=>req('flow/leads/'+lead.id,'DELETE',{confirmation:'DELETE',expected_updated_at:lead.updated_at,...body},user);
 return {db,agent,admin,other,audit,req,create,del};
}
test('worker deletes a never-called prospect across linked lists without touching another office or resetting an import row',async t=>{
 const {db,agent,admin,other,req,create,del,audit}=fixture(t);
 const client=(await req('clients','POST',{name:'Client'},admin)).client;
 const campaign=(await req('campaigns','POST',{client_id:client.id,name:'Campaign',monthly_target:1},admin)).campaign;
 const list=randomUUID(),list2=randomUUID();
 for(const id of [list,list2]){await req('lists','POST',{id,name:'Import',source_name:'source.xlsx',campaign_id:campaign.id,expected_rows:1},admin);await req('lists/'+id+'/rows','POST',{rows:[{row_number:1,company:'Example',phone:'1234567'}]},admin);}
 const bad=(await req('flow?list=global&view=worker')).rows[0],foreign=await create('1234567',other);
 assert.ok(bad.updated_at);assert.equal(db.prepare('SELECT COUNT(*) AS n FROM crm_sales_list_rows WHERE lead_id=?').get(bad.id).n,2);
 assert.equal((await del(bad)).history_retained,false);
 assert.equal(db.prepare('SELECT id FROM clover_crm_leads WHERE id=?').get(bad.id),undefined);
 assert.equal((await req('flow?list=global')).total,0);
 assert.equal((await req('leads')).leads.length,0);
 assert.equal((await req('leads','GET',{},other)).leads[0].id,foreign.id);
 assert.equal(db.prepare("SELECT COUNT(*) AS n FROM crm_sales_list_rows WHERE result='removed' AND lead_id IS NULL").get().n,2);
 await req('lists/'+list+'/rows','POST',{rows:[{row_number:1,company:'Example',phone:'1234567'}]},admin);
 assert.equal((await req('flow?list=global')).total,0);
 assert.ok(audit.some(a=>a[2]==='crm_flow_prospect_deleted'));
 await assert.rejects(del(bad),e=>e.status===404);
});
test('stale/cross-office/unauthorized or booked prospects cannot be deleted',async t=>{
 const {db,agent,other,create,del}=fixture(t),p=await create('3125550100'),booking=await create('3125550101',agent,'Meeting booked');
 await assert.rejects(del(p,other),e=>e.status===404);
 await assert.rejects(del(p,{...agent,role:'viewer'}),e=>e.status===403);
 await assert.rejects(del(p,agent,{confirmation:'no'}),e=>e.status===400);
 await assert.rejects(del(p,agent,{expected_updated_at:'old'}),e=>e.status===409);
 await assert.rejects(del(booking),e=>e.status===409);
 assert.ok(db.prepare('SELECT id FROM clover_crm_leads WHERE id=?').get(p.id));
});
test('active calls cannot be deleted; after reset history remains recoverable but prospect is removed from all live queues',async t=>{
 const {db,agent,req,create,del}=fixture(t),p=await create('3125550100');
 const stamp=new Date().toISOString(),attempt=randomUUID();
 db.prepare("INSERT INTO crm_quo_attempts(id,office_id,lead_id,actor_id,line_id,provider_user_id,phone_hash,key_hash,created_at,provider_id,state,event_at,duration_seconds,provider_status,session_key) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)").run(attempt,1,p.id,1,'PNline','USuser',queue.hash('+13125550100'),queue.hash('key'),stamp,'','prepared',stamp,0,'','');
 await assert.rejects(del(p),e=>e.status===409&&/active/.test(e.message));
 db.prepare("UPDATE crm_quo_attempts SET state='uncertain' WHERE id=?").run(attempt);
 const removed=await del(p);assert.equal(removed.history_retained,true);
 const row=db.prepare('SELECT flow_removed_at,phone FROM clover_crm_leads WHERE id=?').get(p.id);assert.ok(row.flow_removed_at);assert.equal(row.phone,p.phone);
 assert.ok(db.prepare('SELECT id FROM crm_quo_attempts WHERE id=?').get(attempt));
 assert.equal((await req('flow')).total,0);
 assert.equal((await req('flow?queue=smart&view=worker')).total,0);
 assert.equal((await req('leads')).leads.length,0);
 assert.equal((await req('directory')).total,0);
 assert.equal((await del(p)).already_deleted,true);
 await assert.rejects(req('leads/'+p.id,'PATCH',{company:'Should fail',stage:'New'}),e=>e.status===409);
});
test('logged call totals and DNC safety ledger survive deletion',async t=>{
 const {db,req,create,del}=fixture(t),p=await create('3125550100');
 const updated=(await req('leads/'+p.id+'/activity','POST',{outcome:'Do not contact',notes:'Test history',channel:'call',direction:'outbound',duration_seconds:30})).lead;
 const before=db.prepare('SELECT COUNT(*) AS n,SUM(duration_seconds) AS d FROM clover_crm_activity WHERE office_id=1').get();
 assert.equal((await del(updated)).history_retained,true);
 assert.deepEqual(db.prepare('SELECT COUNT(*) AS n,SUM(duration_seconds) AS d FROM clover_crm_activity WHERE office_id=1').get(),before);
 assert.equal(queue.classify(queue.snapshot(db,1),p.phone).queue_priority,'suppressed');
 assert.equal((await req('flow')).total,0);
});
test('frontend provides row removal, current prospect removal and active-call safeguard',()=>{
 const fs=require('node:fs'),path=require('node:path'),html=fs.readFileSync(path.join(__dirname,'../flow.html'),'utf8'),js=fs.readFileSync(path.join(__dirname,'../flow.js'),'utf8');
 assert.match(html,/id="delete-prospect"/);assert.match(js,/del\.onclick=.*deleteProspect\(r,false\)/);
 assert.match(js,/session\.launched\|\|session\.verified\|\|session\.recovery/);
 assert.match(js,/await releaseUnused\(\)/);assert.match(js,/expected_updated_at:r\.updated_at/);
});
