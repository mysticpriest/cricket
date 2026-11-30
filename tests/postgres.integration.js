'use strict';
// Dedicated empty CI database only. Never run against the user's Neon database.
const test=require('node:test'),assert=require('node:assert/strict'),{spawn}=require('node:child_process'),net=require('node:net');
const {PostgresDatabase}=require('../server/database');
const url=process.env.CRICKET_TEST_POSTGRES_URL;
const KEY='POSTGRES-TEST-OFFICE-KEY',PKEY='POSTGRES-TEST-PLATFORM-KEY';
test('PostgreSQL backend boots, persists across restart, authenticates and isolates CRM tenants',{skip:!url,timeout:90000},async()=>{
 const p=await new Promise((resolve,reject)=>{const x=net.createServer();x.listen(0,'127.0.0.1',()=>{const port=x.address().port;x.close(()=>resolve(port));});x.on('error',reject);});
 const base='http://127.0.0.1:'+p;
 const env={...process.env,DATABASE_URL:url,HOST:'127.0.0.1',PORT:String(p),NODE_ENV:'development',PUBLIC_ORIGIN:base,CRICKET_ADMIN_EMAIL:'initial@example.test',CRICKET_ADMIN_PASSWORD:'initial-test-password',CRICKET_NEUTRAUMA_OFFICE_KEY:KEY,CRICKET_PLATFORM_ADMIN_EMAIL:'platform@example.test',CRICKET_PLATFORM_ADMIN_PASSWORD:'platform-test-password',CRICKET_PLATFORM_OFFICE_KEY:PKEY};
 let child,log='';
 async function start(){child=spawn(process.execPath,['server/server.js'],{env,stdio:['ignore','ignore','pipe']});child.stderr.on('data',d=>log+=d);for(let i=0;i<200;i++){if(child.exitCode!==null)throw Error('Startup failed: '+log);try{if((await fetch(base+'/api/health')).ok)return;}catch{}await new Promise(r=>setTimeout(r,100));}throw Error('Startup timeout: '+log);}
 async function stop(){if(child&&child.exitCode===null){const done=new Promise(r=>child.once('exit',r));child.kill('SIGTERM');await done;}}
 async function request(path,method='GET',body,cookie){const r=await fetch(base+path,{method,headers:{...(cookie?{Cookie:cookie}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,data:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]};}
 async function login(key,email,password){const r=await request('/api/auth/login','POST',{officeKey:key,email,password});assert.equal(r.status,200,JSON.stringify(r.data));return r.cookie;}
 async function office(admin,name,email){const r=await request('/api/platform/offices','POST',{name,adminName:'CRM Admin',adminEmail:email,adminPassword:'office-test-password',routes:[{name:'Sales',instructions:'Example outreach'}]},admin);assert.equal(r.status,201,JSON.stringify(r.data));return r.data;}
 try{
  await start();
  const platform=await login(PKEY,env.CRICKET_PLATFORM_ADMIN_EMAIL,env.CRICKET_PLATFORM_ADMIN_PASSWORD);
  const a=await office(platform,'CRM test A','a@example.test'),b=await office(platform,'CRM test B','b@example.test');
  for(const o of [a,b]){const r=await request('/api/platform/offices/'+o.office.id+'/modules/clover_crm','PATCH',{enabled:true},platform);assert.equal(r.status,200,JSON.stringify(r.data));}
  const ac=await login(a.officeKey,'a@example.test','office-test-password'),bc=await login(b.officeKey,'b@example.test','office-test-password');
  const client=await request('/api/crm/clients','POST',{name:'Client A'},ac);assert.equal(client.status,201,JSON.stringify(client.data));
  const campaign=await request('/api/crm/campaigns','POST',{client_id:client.data.client.id,name:'Campaign',monthly_target:20},ac);assert.equal(campaign.status,201,JSON.stringify(campaign.data));
  const lead=await request('/api/crm/leads','POST',{company:'Example prospect',stage:'New',campaign_id:campaign.data.campaign.id},ac);assert.equal(lead.status,201,JSON.stringify(lead.data));
  const act=await request('/api/crm/leads/'+lead.data.lead.id+'/activity','POST',{channel:'call',outcome:'Conversation',duration_seconds:60},ac);assert.equal(act.status,201,JSON.stringify(act.data));
  const report=await request('/api/crm/report','GET',null,ac);assert.equal(report.status,200,JSON.stringify(report.data));assert.equal(report.data.totals.outbound_calls,1);
  assert.equal((await request('/api/crm/leads/'+lead.data.lead.id,'GET',null,bc)).status,404);
  assert.equal((await request('/api/crm/leads','GET',null,bc)).data.leads.length,0);
  await stop();await start();
  const again=await login(a.officeKey,'a@example.test','office-test-password');
  assert.equal((await request('/api/crm/report','GET',null,again)).data.totals.outbound_calls,1);
  assert.equal((await request('/api/crm/leads','GET',null,again)).data.leads.length,1);
 }finally{await stop();}
});
