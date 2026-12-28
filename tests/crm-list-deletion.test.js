'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {randomUUID}=require('node:crypto');
const {setup,route}=require('../server/crm-sales-lists');

function fixture(t){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 db.exec(`PRAGMA foreign_keys=ON;
 CREATE TABLE offices(id INTEGER PRIMARY KEY);
 CREATE TABLE users(id INTEGER PRIMARY KEY, office_id INTEGER NOT NULL REFERENCES offices(id), display_name TEXT NOT NULL);
 CREATE TABLE clover_crm_campaigns(id TEXT PRIMARY KEY, office_id INTEGER NOT NULL REFERENCES offices(id), name TEXT NOT NULL,active INTEGER NOT NULL,UNIQUE(office_id,id));
 CREATE TABLE clover_crm_leads(id TEXT PRIMARY KEY,office_id INTEGER NOT NULL REFERENCES offices(id));
 CREATE TABLE clover_crm_activity(id TEXT PRIMARY KEY,office_id INTEGER NOT NULL,lead_id TEXT REFERENCES clover_crm_leads(id));
 CREATE TABLE crm_phone_suppressions(office_id INTEGER NOT NULL,phone TEXT NOT NULL);
 CREATE TABLE audit_events(action TEXT,details TEXT,actor INTEGER);
 INSERT INTO offices VALUES(1),(2);INSERT INTO users VALUES(1,1,'Admin 1'),(2,2,'Admin 2');`);
 setup(db);
 const ids={campaign:randomUUID(),otherCampaign:randomUUID(),target:randomUUID(),shared:randomUUID(),otherOffice:randomUUID(),lead:randomUUID(),otherLead:randomUUID(),otherOfficeLead:randomUUID()};
 const campaign=db.prepare('INSERT INTO clover_crm_campaigns VALUES(?,?,?,1)');campaign.run(ids.campaign,1,'Campaign');campaign.run(ids.otherCampaign,2,'Other office');
 const addList=db.prepare('INSERT INTO crm_sales_lists(id,office_id,campaign_id,owner_id,name,source_name,expected_rows,created_at) VALUES(?,?,?,?,?,?,?,?)');
 addList.run(ids.target,1,ids.campaign,1,'Delete me','example.csv',4,'2026-12-28');addList.run(ids.shared,1,ids.campaign,1,'Keep me','example.csv',1,'2026-12-28');addList.run(ids.otherOffice,2,ids.otherCampaign,2,'Other office','example.csv',1,'2026-12-28');
 const lead=db.prepare('INSERT INTO clover_crm_leads VALUES(?,?)');lead.run(ids.lead,1);lead.run(ids.otherLead,1);lead.run(ids.otherOfficeLead,2);
 const row=db.prepare('INSERT INTO crm_sales_list_rows VALUES(?,?,?,?,?,?)');row.run(1,ids.target,1,ids.lead,'','added');row.run(1,ids.target,2,ids.otherLead,'','finished');row.run(1,ids.target,3,null,'','invalid');row.run(1,ids.target,4,null,'','duplicate');row.run(1,ids.shared,1,ids.lead,'','linked');row.run(2,ids.otherOffice,1,ids.otherOfficeLead,'','added');
 db.prepare('INSERT INTO clover_crm_activity VALUES(?,?,?)').run(randomUUID(),1,ids.lead);db.prepare('INSERT INTO crm_phone_suppressions VALUES(?,?)').run(1,'2025550100');
 const body={confirmation:'DELETE',list_id:ids.target,name:'Delete me'};
 const call=async (opts={})=>route({p:'/api/crm/lists/'+(opts.key??ids.target),req:{method:'DELETE'},res:{},user:{id:opts.actor??1,role:opts.role??'admin'},office:opts.office??1,db,send:(_,status,data)=>({status,data}),readBody:async()=>opts.body??body,audit:opts.audit??((_,actor,action,details)=>db.prepare('INSERT INTO audit_events VALUES(?,?,?)').run(action,details,actor))});
 const count=(table)=>Number(db.prepare('SELECT count(*) AS n FROM '+table).get().n);
 return {db,ids,body,call,count};
}
test('permanent deletion removes every list row but preserves shared contacts and all CRM history',async t=>{
 const {db,ids,call,count}=fixture(t);
 assert.deepEqual(await call(),{status:200,data:{ok:true,deleted_list_id:ids.target,deleted_rows:4}});
 assert.equal(count('crm_sales_lists'),2);assert.equal(count('crm_sales_list_rows'),2);
 assert.equal(db.prepare('SELECT id FROM crm_sales_lists WHERE id=?').get(ids.target),undefined);
 assert.equal(db.prepare('SELECT lead_id FROM crm_sales_list_rows WHERE list_id=?').get(ids.shared).lead_id,ids.lead);
 assert.equal(db.prepare('SELECT lead_id FROM crm_sales_list_rows WHERE list_id=?').get(ids.otherOffice).lead_id,ids.otherOfficeLead);
 assert.equal(count('clover_crm_leads'),3);assert.equal(count('clover_crm_activity'),1);assert.equal(count('clover_crm_campaigns'),2);assert.equal(count('crm_phone_suppressions'),1);assert.equal(count('audit_events'),1);
 await assert.rejects(()=>call(),{status:404});
});
test('agent, cross-office access, unconfirmed or stale requests cannot delete a list',async t=>{
 const {ids,body,call,count}=fixture(t);
 await assert.rejects(()=>call({role:'agent'}),{status:403});
 await assert.rejects(()=>call({office:2,actor:2}),{status:404});
 await assert.rejects(()=>call({body:{...body,confirmation:'cancel'}}),{status:400});
 await assert.rejects(()=>call({body:{...body,list_id:ids.shared}}),{status:400});
 await assert.rejects(()=>call({body:{...body,name:'Old name'}}),{status:409});
 assert.equal(count('crm_sales_lists'),3);assert.equal(count('crm_sales_list_rows'),6);assert.equal(count('audit_events'),0);
});
test('deletion is atomic if auditing fails',async t=>{
 const {call,count}=fixture(t);
 await assert.rejects(()=>call({audit:()=>{throw Error('test failure');}}),/test failure/);
 assert.equal(count('crm_sales_lists'),3);assert.equal(count('crm_sales_list_rows'),6);assert.equal(count('audit_events'),0);
});
