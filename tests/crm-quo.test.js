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

test('Phone opt-outs survive edits, remain tenant scoped and are enforced at final call reservation',async()=>{
 const db=new DatabaseSync(':memory:');db.exec("PRAGMA foreign_keys=ON;CREATE TABLE offices(id INTEGER PRIMARY KEY,slug TEXT,active INTEGER);CREATE TABLE users(id INTEGER PRIMARY KEY,office_id INTEGER,display_name TEXT);INSERT INTO offices VALUES(1,'test',1),(2,'other',1);INSERT INTO users VALUES(1,1,'Rep'),(2,2,'Other');");crm.setup(db);
 const queue=require('../server/crm-phone-queue'),a={id:1,email:'rep@example.test',role:'admin',office:{id:1}},b={id:2,email:'other@example.test',role:'admin',office:{id:2}};
 let mutate=null;
 const q=quo.integration({env:{CRICKET_QUO_API_KEY:'mock-secret',CRICKET_QUO_OFFICE_SLUG:'test'},fetchImpl:async()=>{if(mutate){mutate();mutate=null;}return {ok:true,json:async()=>({data:[{id:'PNtest',number:'+13125550199',users:[{email:a.email,id:'UStest'}]}]})};}});
 const req=async(user,path,method='GET',body={})=>{const url=new URL('https://test.local/api/crm/'+path),args={p:url.pathname,url,req:{method},res:{},user,office:user.office.id,db,send:(_,status,data)=>({status,...data}),readBody:async()=>body,audit:()=>{}};return path.startsWith('quo/')?q.route(args):crm.route(args);};
 try{
 const original={company:'Test prospect',phone:'3125550100',stage:'New'},l=(await req(a,'leads','POST',original)).lead;
 await req(a,'leads/'+l.id+'/activity','POST',{outcome:'Do not contact'});
 await req(a,'leads/'+l.id,'PATCH',{...original,phone:'3125550101'});
 assert.equal(queue.classify(queue.snapshot(db,1),'+13125550100').queue_priority,'suppressed');
 assert.equal(queue.classify(queue.snapshot(db,1),'+13125550101').queue_priority,'suppressed');
 assert.equal(queue.classify(queue.snapshot(db,2),'+13125550100').queue_priority,'high');
 const dup=(await req(a,'leads','POST',{...original,company:'Duplicate'})).lead;
 // A phone number on another row remains suppressed even when that row is not individually marked.
 await assert.rejects(()=>req(a,'quo/leads/'+dup.id+'/dial','POST',{line_id:'PNtest'}),e=>e.status===409);
 const fresh=(await req(a,'leads','POST',{...original,phone:'3125550102'})).lead;
 // Trigger a stale lead between reading the request and reserving it.
 const race=quo.integration({env:{CRICKET_QUO_API_KEY:'mock-secret',CRICKET_QUO_OFFICE_SLUG:'test'},fetchImpl:async()=>{db.prepare('UPDATE clover_crm_leads SET phone=? WHERE id=?').run('3125550103',fresh.id);return {ok:true,json:async()=>({data:[{id:'PNtest',number:'+13125550199',users:[{email:a.email,id:'UStest'}]}]})};}});
 const url=new URL('https://test.local/api/crm/quo/leads/'+fresh.id+'/dial');
 await assert.rejects(()=>race.route({p:url.pathname,url,req:{method:'POST'},res:{},user:a,office:1,db,send:(_,status,data)=>({status,...data}),readBody:async()=>({line_id:'PNtest'}),audit:()=>{}}),e=>e.status===409&&/number changed/.test(e.message));
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM crm_quo_attempts WHERE office_id=1').get().n,0);
 const reserved=await req(a,'quo/leads/'+fresh.id+'/dial','POST',{line_id:'PNtest'});assert.equal(reserved.phone,'+13125550103');
 assert.ok(reserved.attempt_id);
 crm.setup(db);assert.equal(queue.classify(queue.snapshot(db,1),'+13125550100').queue_priority,'suppressed');
 }finally{db.close();}
});

test('five employees on the same authorized Quo login recover missing webhooks independently',async()=>{
 const db=new DatabaseSync(':memory:');db.exec("PRAGMA foreign_keys=ON;CREATE TABLE offices(id INTEGER PRIMARY KEY,slug TEXT,active INTEGER);CREATE TABLE users(id INTEGER PRIMARY KEY,office_id INTEGER,display_name TEXT);INSERT INTO offices VALUES(1,'clover',1);INSERT INTO users VALUES(1,1,'A'),(2,1,'B'),(3,1,'C'),(4,1,'D'),(5,1,'E');");crm.setup(db);
 const users=Array.from({length:5},(_,i)=>({id:i+1,email:'rep'+i+'@example.test',role:'admin',office:{id:1}})),key='test-shared-key',email='shared@example.test',calls=[];
 const mapping=Object.fromEntries(users.map(u=>[u.email,email]));
 const mock=async(url)=>{if(url.pathname.endsWith('/phone-numbers'))return {ok:true,json:async()=>({data:[{id:'PNshared',number:'+13125550199',users:[{id:'USshared',email}]}]})};if(url.pathname.endsWith('/calls'))return {ok:true,json:async()=>({data:calls.filter(c=>c.participants[0]===url.searchParams.get('participants'))})};return {ok:false,status:404};};
 const q=quo.integration({env:{CRICKET_QUO_API_KEY:key,CRICKET_QUO_OFFICE_SLUG:'clover',CRICKET_QUO_EMAIL_MAP:JSON.stringify(mapping),CRICKET_QUO_SHARED_CONCURRENT:'1',CRICKET_QUO_SIGNED_ONLY:'1'},fetchImpl:mock});
 const req=async(user,path,method='GET',body={})=>{const url=new URL('https://test.local/api/crm/'+path);const args={p:url.pathname,url,req:{method},res:{},user,office:1,db,send:(_,status,data)=>({status,...data}),readBody:async()=>body,audit:()=>{}};return path.startsWith('quo/')?q.route(args):crm.route(args);};
 const leads=await Promise.all(users.map((u,i)=>req(u,'leads','POST',{company:'Prospect '+i,phone:'+1312555030'+i,stage:'New'}).then(r=>r.lead)));
 const reservations=await Promise.all(users.map((u,i)=>req(u,'quo/leads/'+leads[i].id+'/dial','POST',{line_id:'PNshared'})));
 assert.equal(new Set(reservations.map(r=>r.attempt_id)).size,5);
 await assert.rejects(()=>req(users[1],'quo/leads/'+leads[0].id+'/dial','POST',{line_id:'PNshared'}),e=>e.status===409);
 const old=new Date(Date.now()-60000).toISOString(),created=new Date(Date.now()-50000).toISOString(),completed=new Date(Date.now()-10000).toISOString();
 for(let i=0;i<5;i++){db.prepare('UPDATE crm_quo_attempts SET created_at=?,event_at=? WHERE id=?').run(old,old,reservations[i].attempt_id);calls.push({id:'ACshared'+i,phoneNumberId:'PNshared',initiatedBy:'USshared',direction:'outgoing',participants:['+1312555030'+i],createdAt:created,completedAt:completed,answeredAt:created,duration:40,status:'completed'});}
 // All five devices request status simultaneously. Some may wait for a bounded recovery slot.
 const first=await Promise.all(users.map((u,i)=>req(u,'quo/leads/'+leads[i].id+'/signal?attempt='+reservations[i].attempt_id)));for(let i=0;i<5;i++){assert.ok(['prepared','completed'].includes(first[i].state));if(first[i].provider_id)assert.equal(first[i].provider_id,'ACshared'+i);}
 const hooks=require('../server/crm-quo-webhooks');const ambiguous=users.findIndex((u,i)=>first[i].state==='prepared');if(ambiguous>=0){const i=ambiguous;assert.equal(hooks.recoverUnbound(db,1,users[i].id,reservations[i].attempt_id,key,[calls[i],{...calls[i],id:'ACambiguous',completedAt:null}]),false);}
 // Verify exact caller isolation and independent completion even without any webhook.
 for(let i=0;i<5;i++){const u=users[i],l=leads[i],r=reservations[i];const sig=await req(u,'quo/leads/'+l.id+'/signal?attempt='+r.attempt_id);assert.equal(sig.state,'completed');assert.equal(sig.provider_id,'ACshared'+i);const list=await req(u,'quo/leads/'+l.id+'/calls?line=PNshared');assert.equal(list.calls[0].verification,'provider_reconciled');assert.equal(list.calls[0].id,'ACshared'+i);await assert.rejects(()=>req(users[(i+1)%5],'quo/leads/'+l.id+'/log','POST',{line_id:'PNshared',call_id:'ACshared'+i,outcome:'Conversation',notes:''}));await req(u,'quo/leads/'+l.id+'/log','POST',{line_id:'PNshared',call_id:'ACshared'+i,outcome:'Conversation',notes:''});}
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM crm_quo_calls').get().n,5);db.close();
});


test('invalid destinations never reserve a call, and a changed invalid contact cannot strand its original attempt',async()=>{
 const db=new DatabaseSync(':memory:');db.exec("PRAGMA foreign_keys=ON; CREATE TABLE offices(id INTEGER PRIMARY KEY,slug TEXT,active INTEGER);CREATE TABLE users(id INTEGER PRIMARY KEY,office_id INTEGER,display_name TEXT);INSERT INTO offices VALUES(1,'test',1),(2,'other',1);INSERT INTO users VALUES(1,1,'Agent'),(2,1,'Other');");crm.setup(db);
 const a={id:1,email:'rep@example.test',role:'admin',office:{id:1}},b={...a,id:2};let providerReads=0;
 const q=quo.integration({env:{CRICKET_QUO_API_KEY:'test-key',CRICKET_QUO_OFFICE_SLUG:'test'},fetchImpl:async(_url,options)=>{providerReads++;assert.equal(options.method,'GET');return {ok:true,json:async()=>({data:[{id:'PNtest',number:'+13125550199',users:[{email:a.email,id:'UStest'}]}]})};}});
 const req=async(user,path,method='GET',body={})=>{const url=new URL('https://test.local/api/crm/'+path),args={p:url.pathname,url,req:{method},res:{},user,office:user.office.id,db,send:(_,status,data)=>({status,...data}),readBody:async()=>body,audit:()=>{}};return path.startsWith('quo/')?q.route(args):crm.route(args);};
 try{
 const bad=(await req(a,'leads','POST',{company:'Bad format',phone:'+13121550100',stage:'New'})).lead;
 await assert.rejects(()=>req(a,'quo/leads/'+bad.id+'/dial','POST',{line_id:'PNtest'}),e=>e.dialCode==='INVALID_DESTINATION');
 assert.equal(providerReads,0);assert.equal(db.prepare('SELECT COUNT(*) AS n FROM crm_quo_attempts').get().n,0);
 const good=(await req(a,'leads','POST',{company:'Good format',phone:'+13125550100',stage:'New'})).lead;
 const prepared=await req(a,'quo/leads/'+good.id+'/dial','POST',{line_id:'PNtest'});
 db.prepare('UPDATE clover_crm_leads SET phone=? WHERE id=?').run('123',good.id);
 const signal=await req(a,'quo/leads/'+good.id+'/signal?attempt='+prepared.attempt_id);assert.equal(signal.state,'prepared');assert.ok(signal.event_at);
 await assert.rejects(()=>req(b,'quo/leads/'+good.id+'/force-stop','POST',{attempt_id:prepared.attempt_id,confirm_ended:true}),e=>e.status===404);
 await assert.rejects(()=>req(a,'quo/leads/'+good.id+'/force-stop','POST',{attempt_id:prepared.attempt_id,confirm_ended:false}),e=>e.status===400);
 const stopped=await req(a,'quo/leads/'+good.id+'/force-stop','POST',{attempt_id:prepared.attempt_id,confirm_ended:true});assert.equal(stopped.reset,true);assert.equal(stopped.provider_confirmed,false);
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM crm_quo_calls').get().n,0);assert.equal(db.prepare('SELECT COUNT(*) AS n FROM clover_crm_activity').get().n,0);
 }finally{db.close();}
});
