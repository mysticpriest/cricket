'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),{DatabaseSync}=require('node:sqlite'),crm=require('../server/clover-crm'),s=require('../server/crm-staff-shifts');
test('CRM Analytics groups documented calls by Work as names instead of login and preserves historical unassigned counts',async()=>{
 const db=new DatabaseSync(':memory:');db.exec("CREATE TABLE offices(id INTEGER PRIMARY KEY,slug TEXT,active INTEGER);CREATE TABLE users(id INTEGER PRIMARY KEY,office_id INTEGER,display_name TEXT,role TEXT);INSERT INTO offices VALUES(1,'clover-official',1),(2,'other',1);INSERT INTO users VALUES(1,1,'Unrelated login name','admin'),(2,2,'Other login','admin');");crm.setup(db);
 const req=async(path,method='GET',body={},office=1)=>{const url=new URL('http://localhost/api/crm/'+path);return crm.route({p:url.pathname,url,req:{method},res:{},user:{id:office,role:'admin',office:{id:office}},db,send:(_,status,data)=>data,readBody:async()=>body,audit:()=>{}});};
 const lead=(await req('leads','POST',{company:'Sample',stage:'New'})).lead,path='leads/'+lead.id+'/activity';await req(path,'POST',{channel:'call',outcome:'No answer'});
 s.start(db,1,1,'Leon');await req(path,'POST',{channel:'call',outcome:'Conversation'});await req(path,'POST',{channel:'call',outcome:'Meeting booked'});s.end(db,1,1);s.start(db,1,1,'Stefan');await req(path,'POST',{channel:'call',outcome:'Voicemail'});
 const r=await req('report');assert.deepEqual(r.worker_roster,['Stefan','Lazar','Leon','Gemo','Sead']);assert.deepEqual(r.workers.map(x=>[x.key,x.outbound_calls]),[['Stefan',1],['Lazar',0],['Leon',2],['Gemo',0],['Sead',0],['Unassigned',1]]);assert.equal(r.totals.outbound_calls,4);assert.equal(r.hourly.length,24);assert.equal(r.hourly.reduce((n,x)=>n+x.calls,0),4);assert.equal(r.hourly.reduce((n,x)=>n+x.meetings,0),1);assert.equal(r.hourly.reduce((n,x)=>n+x.quo_calls,0),0);const filtered=await req('report?worker=Leon');assert.equal(filtered.hourly.reduce((n,x)=>n+x.calls,0),2);assert.equal((await req('report','GET',{},2)).hourly.reduce((n,x)=>n+x.calls,0),0);assert.equal(r.workers.find(x=>x.key==='Leon').call_meetings,1);assert.equal((await req('report?worker=Leon')).totals.outbound_calls,2);assert.equal((await req('outreach?worker=Leon')).events.length,2);assert.equal((await req('report','GET',{},2)).workers,undefined);db.close();
});

test('admin-managed roster adds names to clock-in and Analytics without changing existing identities',async()=>{
 const db=new DatabaseSync(':memory:');db.exec("CREATE TABLE offices(id INTEGER PRIMARY KEY,slug TEXT,active INTEGER);CREATE TABLE users(id INTEGER PRIMARY KEY,office_id INTEGER,display_name TEXT,role TEXT);INSERT INTO offices VALUES(1,'clover-official',1),(2,'other',1);INSERT INTO users VALUES(1,1,'Admin login','admin'),(2,1,'Agent login','agent'),(3,2,'Other admin','admin');");crm.setup(db);
 const req=async(path,method='GET',body={},user={id:1,role:'admin',office:{id:1}})=>{const url=new URL('http://localhost/api/crm/'+path);return crm.route({p:url.pathname,url,req:{method},res:{},user,db,send:(_,status,data)=>data,readBody:async()=>body,audit:()=>{}});};
 const agent={id:2,role:'agent',office:{id:1}},other={id:3,role:'admin',office:{id:2}};
 await assert.rejects(()=>req('shifts','POST',{action:'add_worker',name:'Alex'},agent),e=>e.status===403);
 await assert.rejects(()=>req('shifts','POST',{action:'add_worker',name:'Alex'},other),e=>e.status===404);
 const r=await req('shifts','POST',{action:'add_worker',name:'Alex'});assert.equal(r.name,'Alex');assert.equal(r.roster.length,6);
 await assert.rejects(()=>req('shifts','POST',{action:'add_worker',name:' alex '}),e=>e.status===409);
 await assert.rejects(()=>req('shifts','POST',{action:'add_worker',name:'LEON'}),e=>e.status===409);
 assert.equal((await req('shifts','GET',{},agent)).can_manage,false);
 assert.equal((await req('shifts','POST',{action:'clock_in',worker:'Alex'},agent)).active.worker,'Alex');
 const l=(await req('leads','POST',{company:'Test',stage:'New'},agent)).lead;await req('leads/'+l.id+'/activity','POST',{channel:'call',outcome:'Conversation'},agent);
 const report=await req('report');assert.equal(report.workers.find(x=>x.key==='Alex').outbound_calls,1);assert.equal(report.workers.find(x=>x.key==='Leon').outbound_calls,0);assert.equal((await req('report?worker=Alex')).totals.outbound_calls,1);assert.equal((await req('report','GET',{},other)).workers,undefined);db.close();
});
