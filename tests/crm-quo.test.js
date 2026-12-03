'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),{DatabaseSync}=require('node:sqlite'),crm=require('../server/clover-crm'),quo=require('../server/crm-quo');
test('Quo logs only verified own completed calls, preserves tenant boundaries, and deduplicates',async()=>{
 const db=new DatabaseSync(':memory:');db.exec("PRAGMA foreign_keys=ON; CREATE TABLE offices(id INTEGER PRIMARY KEY,slug TEXT,active INTEGER); CREATE TABLE users(id INTEGER PRIMARY KEY,office_id INTEGER,display_name TEXT); INSERT INTO offices VALUES(1,'clover',1),(2,'other',1); INSERT INTO users VALUES(1,1,'Rep'),(2,2,'Other');");crm.setup(db);crm.setup(db);
 const a={id:1,email:'rep@example.test',role:'admin',office:{id:1}},b={id:2,email:'other@example.test',role:'admin',office:{id:2}},send=(_,status,data)=>({status,...data}),audit=()=>{};
 const call={id:'ACtest123',phoneNumberId:'PNtest123',initiatedBy:'UStest123',direction:'outgoing',participants:['+13125550100'],createdAt:new Date(Date.now()-300000).toISOString(),completedAt:new Date(Date.now()-200000).toISOString(),answeredAt:new Date(Date.now()-290000).toISOString(),duration:90,status:'completed'};
 const mock=async(url,options)=>{assert.equal(url.origin,'https://api.quo.com');assert.equal(options.headers.Authorization,'mock-secret');assert.equal(options.method,'GET');if(url.pathname.endsWith('/phone-numbers'))return {ok:true,json:async()=>({data:[{id:'PNtest123',name:'Test line',number:'+13125550199',users:[{email:a.email,id:'UStest123'}]}]})};if(url.pathname.endsWith('/calls')){assert.equal(url.searchParams.get('participants'),'+13125550100');return {ok:true,json:async()=>({data:[call,{...call,id:'ACother',initiatedBy:'USother'},{...call,id:'ACincoming',direction:'incoming'}]})};}return {ok:true,json:async()=>({data:url.pathname.endsWith('ACother')?{...call,id:'ACother',initiatedBy:'USother'}:call})};};
 const q=quo.integration({env:{CRICKET_QUO_API_KEY:'mock-secret',CRICKET_QUO_OFFICE_SLUG:'clover'},fetchImpl:mock});
 const req=async(user,path,method='GET',body={})=>{const url=new URL('https://test.local/api/crm/'+path),args={p:url.pathname,url,req:{method},res:{},user,office:user.office.id,db,send,readBody:async()=>body,audit};return path.startsWith('quo/')?q.route(args):crm.route(args);};
 const l=(await req(a,'leads','POST',{company:'Test prospect',phone:'312-555-0100',stage:'New'})).lead;
 assert.equal((await req(b,'quo/status')).enabled,false);assert.equal((await req(a,'quo/status')).lines.length,1);
 assert.equal((await req(a,'quo/leads/'+l.id+'/dial')).phone,'+13125550100');
 await assert.rejects(()=>req(b,'quo/leads/'+l.id+'/dial'),e=>e.status===403);
 const list=await req(a,'quo/leads/'+l.id+'/calls?line=PNtest123');assert.deepEqual(list.calls.map(c=>c.id),['ACtest123']);
 const payload={call_id:call.id,line_id:'PNtest123',outcome:'Qualified',notes:'Test'};
 await assert.rejects(()=>req(a,'quo/leads/'+l.id+'/log','POST',{...payload,call_id:'ACother'}),e=>e.status===403);
 const r=await req(a,'quo/leads/'+l.id+'/log','POST',payload);assert.equal(r.lead.stage,'Qualified');
 assert.equal((await req(a,'quo/leads/'+l.id+'/log','POST',payload)).replay,true);
 const history=await req(a,'leads/'+l.id+'/activity');assert.equal(history.activity.length,1);assert.equal(history.activity[0].duration_seconds,90);assert.equal(history.activity[0].source,'quo');
 db.prepare('UPDATE clover_crm_leads SET do_not_contact=1 WHERE id=?').run(l.id);
 await assert.rejects(()=>req(a,'quo/leads/'+l.id+'/dial'),e=>e.status===409);
 assert.equal(quo.normalizePhone('+442079460123'),'+442079460123');assert.equal(quo.normalizePhone('02079460123'),'');
 db.close();
});

test('signed completion remains loggable when Quo call lookup is unavailable, only for its own prospect and employee',async()=>{
 const db=new DatabaseSync(':memory:');db.exec("PRAGMA foreign_keys=ON;CREATE TABLE offices(id INTEGER PRIMARY KEY,slug TEXT,active INTEGER);CREATE TABLE users(id INTEGER PRIMARY KEY,office_id INTEGER,display_name TEXT);INSERT INTO offices VALUES(1,'clover',1),(2,'other',1);INSERT INTO users VALUES(1,1,'Rep'),(2,1,'Other'),(3,2,'Outside');");crm.setup(db);
 const hooks=require('../server/crm-quo-webhooks'),crypto=require('node:crypto'),key='mock-secret',a={id:1,email:'rep@example.test',role:'admin',office:{id:1}},b={id:2,email:'other@example.test',role:'admin',office:{id:1}},outside={id:3,email:'rep@example.test',role:'admin',office:{id:2}};
 const mock=async(url)=>url.pathname.endsWith('/phone-numbers')?{ok:true,json:async()=>({data:[{id:'PNtest',name:'Line',number:'+13125550199',users:[{id:'USrep',email:a.email},{id:'USother',email:b.email}]}]})}:{ok:false,status:503};
 const q=quo.integration({env:{CRICKET_QUO_API_KEY:key,CRICKET_QUO_OFFICE_SLUG:'clover'},fetchImpl:mock}),send=(_,status,data)=>({status,...data}),audit=()=>{};
 const req=async(user,path,method='GET',body={})=>{const url=new URL('https://test.local/api/crm/'+path),args={p:url.pathname,url,req:{method},res:{},user,office:user.office.id,db,send,readBody:async()=>body,audit};return path.startsWith('quo/')?q.route(args):crm.route(args);};
 const l=(await req(a,'leads','POST',{company:'Test',phone:'3125550100',stage:'New'})).lead,other=(await req(a,'leads','POST',{company:'Other',phone:'3125550100',stage:'New'})).lead;
 const p=await req(a,'quo/leads/'+l.id+'/dial','POST',{line_id:'PNtest'}),stamp=new Date().toISOString();
 hooks.applyEvent(db,{office_id:1,org_id:'ORtest',key_hash:crypto.createHash('sha256').update(key).digest('hex')},{apiVersion:'2026-03-30',type:'call.completed',createdAt:stamp,data:{resource:{id:'ACsigned',direction:'outgoing',createdAt:stamp,updatedAt:stamp,duration:21,status:'answered'},context:{orgId:'ORtest',phoneNumberId:'PNtest',userId:'USrep',participants:{resolution:'available',external:['+13125550100']}}}});
 const d=await req(a,'quo/leads/'+l.id+'/calls?line=PNtest');assert.equal(d.calls[0].verification,'signed_webhook');assert.equal(d.calls[0].attempt_id,p.attempt_id);assert.equal(d.calls[0].duration_seconds,21);assert.equal((await req(a,'quo/pending')).calls[0].id,'ACsigned');assert.equal((await req(b,'quo/pending')).calls.length,0);await assert.rejects(()=>req(outside,'quo/pending'));
 const payload={call_id:'ACsigned',line_id:'PNtest',outcome:'Conversation',notes:'test'};
 await assert.rejects(()=>req(b,'quo/leads/'+l.id+'/log','POST',payload));await assert.rejects(()=>req(a,'quo/leads/'+other.id+'/log','POST',payload));await assert.rejects(()=>req(outside,'quo/leads/'+l.id+'/log','POST',payload));
 await req(a,'quo/leads/'+l.id+'/log','POST',payload);assert.equal((await req(a,'quo/leads/'+l.id+'/log','POST',payload)).replay,true);assert.equal((await req(a,'quo/pending')).calls.length,0);assert.equal((await req(a,'leads/'+l.id+'/activity')).activity[0].duration_seconds,21);db.close();
});
