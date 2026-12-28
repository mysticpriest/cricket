'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),{DatabaseSync}=require('node:sqlite'),{randomUUID}=require('node:crypto');
const crm=require('../server/clover-crm'),archive=require('../server/crm-cleanup'),queue=require('../server/crm-phone-queue'),shifts=require('../server/crm-staff-shifts'),insights=require('../server/analytics-insights');
function fixture(t){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());db.exec("PRAGMA foreign_keys=ON;CREATE TABLE offices(id INTEGER PRIMARY KEY,slug TEXT,active INTEGER);CREATE TABLE users(id INTEGER PRIMARY KEY,office_id INTEGER,display_name TEXT,role TEXT);INSERT INTO offices VALUES(1,'clover-official',1),(2,'other',1);INSERT INTO users VALUES(1,1,'Admin','admin'),(2,2,'Other','admin'),(3,1,'Agent','agent');CREATE TABLE audits(name TEXT);");crm.setup(db);
 const today=new Date();const d=new Date(Date.now()-12*86400000).toISOString().slice(0,10),old=d+'T14:21:00.000Z',old2=d+'T14:45:00.000Z',fresh=today.toISOString(),end=d+'T16:00:00.000Z';
 const c=randomUUID(),k=randomUUID(),list=randomUUID(),shift=randomUUID();
 db.prepare('INSERT INTO clover_crm_clients(id,office_id,name,created_at) VALUES(?,1,?,?)').run(c,'Client',old);db.prepare('INSERT INTO clover_crm_campaigns(id,office_id,client_id,name,monthly_target,active,created_at) VALUES(?,1,?,?,10,1,?)').run(k,c,'Campaign',old);db.prepare('INSERT INTO crm_sales_lists(id,office_id,campaign_id,owner_id,name,source_name,expected_rows,created_at) VALUES(?,1,?,1,?,?,1,?)').run(list,k,'Active List','import.csv',old);
 const make=(office=1,at=old,follow='',dnc=0)=>{const id=randomUUID();db.prepare("INSERT INTO clover_crm_leads(id,office_id,company,contact,email,phone,campaign,stage,notes,created_by,created_at,updated_at,campaign_id,follow_up,do_not_contact) VALUES(?,?,?,?,?,?,?,'Contacted',?,?,?,?,?,?,?)").run(id,office,'PERSONAL COMPANY','PERSONAL CONTACT','private@example.test','+12025550123','Campaign','PERSONAL NOTES',office,at,at,office===1?k:null,follow,dnc);return id;};
 const ids={purge:make(1,old,'',1),shared:make(),recent:make(1,fresh),follow:make(1,old,'2030-01-01'),appointment:make(),pending:make(),other:make(2)};
 db.prepare("INSERT INTO crm_sales_list_rows VALUES(1,?,1,?,'','added')").run(list,ids.shared);
 db.prepare("INSERT INTO crm_sales_list_rows VALUES(1,?,2,?,'','finished')").run(list,ids.purge);
 db.prepare("INSERT INTO clover_crm_appointments(id,office_id,campaign_id,lead_id,created_by,scheduled_at,status,company,contact,created_at,updated_at) VALUES(?,1,?,?,1,?,'Booked','Company','Contact',?,?)").run(randomUUID(),k,ids.appointment,end,old,old);
 db.prepare("INSERT INTO crm_staff_shifts(id,office_id,actor_id,worker,started_at,ended_at) VALUES(?,1,1,'Leon',?,?)").run(shift,d+'T10:00:00.000Z',end);
 function activity(lead,source,outcome,duration,time){const id=randomUUID();db.prepare("INSERT INTO clover_crm_activity(id,office_id,lead_id,actor_id,outcome,notes,created_at,campaign_id,channel,direction,duration_seconds,source) VALUES(?,1,?,1,?,'PERSONAL CALL NOTES',?,?,'call','outbound',?,?)").run(id,lead,outcome,time,k,duration,source);return id;}
 const a=activity(ids.purge,'quo','Meeting booked',70,old),a2=activity(ids.purge,'manual','Meeting booked',3,old2),a3=activity(ids.purge,'manual','Meeting booked',0,old2);
 activity(ids.shared,'manual','Conversation',20,old);
 db.prepare("INSERT INTO crm_quo_calls VALUES('AC1',1,?,?,1,'PN1','answered',1,?)").run(ids.purge,a,old2);
 db.prepare("INSERT INTO crm_staff_shift_calls VALUES('AC1',?)").run(shift);
 for(const id of [a2,a3])db.prepare('INSERT INTO crm_staff_shift_activity VALUES(?,?)').run(id,shift);
 const attempt=(id,lead,state,provider)=>db.prepare("INSERT INTO crm_quo_attempts(id,office_id,lead_id,actor_id,line_id,provider_user_id,phone_hash,key_hash,created_at,provider_id,state,event_at,duration_seconds,provider_status) VALUES(?,1,?,1,'PN1','US1',?,'key',?,?,?,?,20,'answered')").run(id,lead,queue.hash('+12025550123'),old,provider,state,old2);
 attempt('attempt1',ids.purge,'completed','AC1');attempt('attempt2',ids.pending,'ringing','AC2');attempt('attempt3',ids.purge,'completed','AC3');
 for(const id of ['attempt1','attempt3'])db.prepare('INSERT INTO crm_staff_shift_attempts VALUES(?,?)').run(id,shift);
 db.prepare('INSERT INTO crm_quo_reconciled VALUES(?,?)').run('attempt1',old);
 const admin={id:1,role:'admin',office:{id:1}};const call=async(path,method='GET',body={},user=admin,audit=()=>db.prepare("INSERT INTO audits VALUES('cleanup')").run())=>{const url=new URL('http://local/api/crm/'+path);return crm.route({p:url.pathname,url,req:{method},res:{},user,db,send:(_,status,data)=>data,readBody:async()=>body,audit});};
 const count=table=>Number(db.prepare('SELECT COUNT(*) AS n FROM '+table).get().n);
 return {db,ids,call,count,d,k,admin,shift};
}
test('cleanup permanently removes unused old contacts and details, preserves all additive report metrics, phone safety, shift and insight totals',async t=>{
 const {db,ids,call,count,d,k,admin}=fixture(t),query='report?from='+d+'&to='+d;
 const before=await call(query),workerBefore=await call(query+'&worker=Leon'),campaignBefore=await call(query+'&campaign='+k),shiftBefore=shifts.report(db,1,1,true).workers;
 const params=new URLSearchParams({from:d,to:d}),access=m=>m==='clover_crm',insBefore=insights.report(db,admin,params,access);
 const p=await call('cleanup?days=7');assert.equal(p.eligible,1);assert.equal(p.activity,3);assert.equal(p.verified_calls,1);
 const result=await call('cleanup','POST',{days:7,token:p.token,confirmation:'CLEAR'});assert.equal(result.removed,1);assert.equal(count('clover_crm_leads'),6);assert.equal(count('clover_crm_activity'),1);assert.equal(count('crm_quo_calls'),0);assert.equal(count('crm_quo_attempts'),1);assert.equal(count('crm_quo_reconciled'),0);assert.equal(count('crm_sales_list_rows'),1);assert.equal(count('audits'),1);
 for(const id of Object.values(ids).filter(x=>x!==ids.purge))assert.ok(db.prepare('SELECT id FROM clover_crm_leads WHERE id=?').get(id));
 assert.ok(!db.prepare('SELECT id FROM clover_crm_leads WHERE id=?').get(ids.purge));assert.equal(archive.alreadyArchived(db,'AC1'),true);
 const ledger=queue.snapshot(db,1);assert.equal(ledger.suppressed.has(queue.hash('+12025550123')),true);assert.equal(ledger.history.get(queue.hash('+12025550123')).length,6);// two archived Quo + one pending + two archived manual + one retained manual
 const check=(a,b)=>{const clean=x=>JSON.parse(JSON.stringify(x,(key,value)=>key==='unique_meeting_leads'?undefined:value));assert.deepEqual(clean(a),clean(b));};
 const after=await call(query);check(before,after);assert.equal(after.totals.unique_meeting_leads,null);check(workerBefore,await call(query+'&worker=Leon'));check(campaignBefore,await call(query+'&campaign='+k));assert.deepEqual(shifts.report(db,1,1,true).workers,shiftBefore);
 assert.deepEqual(insights.report(db,admin,params,access).current,insBefore.current);
 assert.equal((await call('outreach?from='+d+'&to='+d)).events.length,1);
 const summaries=JSON.stringify(db.prepare('SELECT * FROM crm_archive_activity').all());for(const secret of [ids.purge,'PERSONAL','private@example.test','12025550123'])assert.ok(!summaries.includes(secret));
 assert.equal(count('crm_archive_activity'),2);assert.equal((await call('cleanup?days=7')).contacts,0);
 await assert.rejects(()=>call('cleanup','POST',{days:7,token:p.token,confirmation:'CLEAR'}),{status:409});
});
test('admin scope, preview confirmation, and atomic rollback protect contacts and metrics',async t=>{
 const {db,call,count,ids,admin}=fixture(t),p=await call('cleanup?days=7'),body={days:7,token:p.token,confirmation:'CLEAR'};
 const agent={id:3,role:'agent',office:{id:1}},other={id:2,role:'admin',office:{id:2}};
 await assert.rejects(()=>call('cleanup?days=7','GET',{},agent),{status:403});await assert.rejects(()=>call('cleanup','POST',body,agent),{status:403});
 await assert.rejects(()=>call('cleanup','POST',body,other),{status:409});await assert.rejects(()=>call('cleanup','POST',{...body,confirmation:'DELETE'}),{status:400});
 await assert.rejects(()=>call('cleanup','POST',body,admin,()=>{throw Error('audit unavailable')}),/audit unavailable/);
 assert.equal(count('clover_crm_leads'),7);assert.equal(count('crm_archive_activity'),0);assert.equal(count('crm_archive_provider_keys'),0);
 db.prepare("UPDATE clover_crm_leads SET follow_up='2030-01-01' WHERE id=?").run(ids.purge);
 await assert.rejects(()=>call('cleanup','POST',body),{status:409});assert.equal(count('clover_crm_leads'),7);
});
