'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const queue=require('../server/crm-phone-queue');

test('idle Flow refresh rate is reduced and backs off without changing active call polling',()=>{
 const source=fs.readFileSync(path.join(__dirname,'../flow.js'),'utf8');
 const model=vm.runInNewContext(source.slice(0,source.indexOf('const $=id'))+'\nflowCallView;');
 assert.equal(model.queuePollDelay(0,0),45000);
 assert.equal(model.queuePollDelay(1,0),90000);
 assert.equal(model.queuePollDelay(2,0),180000);
 assert.equal(model.queuePollDelay(99,0),180000);
 assert.equal(model.queuePollDelay(0,.5),47500);
 assert.equal(model.pollDelay({launchedAt:1000},2000,0),2500);
});
test('finished sync scans only linked leads when exhausted destinations exist',()=>{
 const db=new DatabaseSync(':memory:');
 try{
  db.exec(`CREATE TABLE crm_finished_phones(office_id INTEGER,phone_hash TEXT,finished_at TEXT,PRIMARY KEY(office_id,phone_hash));
  CREATE TABLE clover_crm_leads(id TEXT,office_id INTEGER,phone TEXT);
  CREATE TABLE crm_sales_list_rows(office_id INTEGER,lead_id TEXT,result TEXT);
  INSERT INTO clover_crm_leads VALUES ('a',1,'+15551234567'),('b',1,'+15551234567'),('c',2,'+15551234567'),('d',1,'+15551234568');
  INSERT INTO crm_sales_list_rows VALUES (1,'a','linked'),(1,'b','finished'),(2,'c','added'),(1,'d','added');`);
  let scans=0;
  const observed={prepare(sql){if(sql.includes('SELECT l.id,l.phone FROM clover_crm_leads'))scans++;return db.prepare(sql);}};
  const now=Date.parse('2026-12-17T15:00:00Z'),k=queue.hash('+15551234567'),times=[now-3*queue.DAY,now-2*queue.DAY,now-queue.DAY];
  queue.syncFinished(observed,1,{history:new Map([[k,times.slice(0,2)]]),active:new Set()},now);
  assert.equal(scans,0);
  queue.syncFinished(observed,1,{history:new Map([[k,times]]),active:new Set([k])},now);
  assert.equal(scans,0);
  queue.syncFinished(observed,1,{history:new Map([[k,times]]),active:new Set()},now);
  assert.equal(scans,1);
  assert.deepEqual(db.prepare('SELECT result FROM crm_sales_list_rows ORDER BY lead_id').all().map(r=>r.result),['finished','finished','added','added']);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM crm_finished_phones').get().n,1);
 }finally{db.close();}
});

