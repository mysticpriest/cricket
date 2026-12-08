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
  // Public readiness is minimal; operational diagnostics require platform identity.
  const ready=await request('/api/ready');assert.equal(ready.status,200);assert.deepEqual(ready.data,{ok:true});
  assert.equal((await request('/api/platform/diagnostics')).status,401);
  const health=await request('/api/platform/diagnostics','GET',null,platform);
  assert.equal(health.status,200);assert.equal(health.data.database.engine,'postgresql');assert.equal(health.data.database.ready,true);assert.ok(health.data.database.operations>0);assert.equal(health.data.scope,'single_process_since_start');
  assert.ok(!JSON.stringify(health.data).includes(url));
  const requestId=(await fetch(base+'/api/ready')).headers.get('x-request-id');assert.match(requestId,/^[a-f0-9-]{36}$/);
  const a=await office(platform,'CRM test A','a@example.test'),b=await office(platform,'CRM test B','b@example.test');
  for(const o of [a,b]){const r=await request('/api/platform/offices/'+o.office.id+'/modules/clover_crm','PATCH',{enabled:true},platform);assert.equal(r.status,200,JSON.stringify(r.data));}
  const ac=await login(a.officeKey,'a@example.test','office-test-password'),bc=await login(b.officeKey,'b@example.test','office-test-password');
  assert.equal((await request('/api/platform/diagnostics','GET',null,ac)).status,403);
  // Exercise shared authorization and new Office routes on actual PostgreSQL.
  const task=await request('/api/todo/tasks','POST',{title:'Postgres private deadline',priority:'normal',due:'2030-01-05',assigneeId:(await request('/api/auth/me','GET',null,ac)).data.user.id},ac);
  assert.equal(task.status,201,JSON.stringify(task.data));assert.equal((await request('/api/todo/tasks','GET',null,bc)).data.tasks.length,0);
  const query='?from=2030-01-05&to=2030-01-06&utcFrom=2030-01-05T00%3A00%3A00.000Z&utcTo=2030-01-06T00%3A00%3A00.000Z';
  const calendar=await request('/api/calendar/events'+query,'GET',null,ac);
  assert.equal(calendar.status,200,JSON.stringify(calendar.data));assert.equal(calendar.data.tasks[0].id,task.data.task.id);
  assert.equal((await request('/api/calendar/events'+query,'GET',null,bc)).data.tasks.length,0);
  const disable=async (key,enabled)=>request('/api/platform/offices/'+a.office.id+'/modules/'+key,'PATCH',{enabled},platform);
  assert.equal((await disable('todo',false)).status,200);
  assert.equal((await request('/api/calendar/events'+query,'GET',null,ac)).data.tasks.length,0);
  assert.equal((await request('/api/todo/tasks','GET',null,ac)).status,403);
  assert.equal((await disable('todo',true)).status,200);
  assert.equal((await disable('workforce',false)).status,200);
  assert.equal((await request('/api/workspace/me','GET',null,ac)).data.shiftAvailable,false);
  assert.equal((await request('/api/workspace/shift','POST',{action:'start_shift'},ac)).status,403);
  assert.equal((await request('/api/ops/notifications','GET',null,ac)).status,200);
  assert.equal((await disable('workforce',true)).status,200);
  const shiftPolicy=await request('/api/crm/shifts/policy','GET',null,ac);assert.equal(shiftPolicy.data.mode,'disabled');
  assert.equal((await request('/api/crm/shifts/policy','POST',{mode:'account',confirm:true},ac)).status,201);
  assert.equal((await request('/api/crm/shifts/policy','GET',null,bc)).data.mode,'disabled');
  const shiftInfo=await request('/api/crm/shifts','GET',null,ac);assert.equal(shiftInfo.status,200,JSON.stringify(shiftInfo.data));assert.equal(shiftInfo.data.roster.length,1);
  assert.equal((await request('/api/crm/shifts','POST',{action:'clock_in',worker:'Another employee'},ac)).status,403);
  assert.equal((await request('/api/crm/shifts','POST',{action:'clock_in',worker:shiftInfo.data.roster[0]},ac)).status,201);
  assert.equal((await request('/api/crm/shifts/current','GET',null,bc)).status,404);
  assert.equal((await request('/api/crm/shifts','POST',{action:'clock_out'},ac)).status,200);
  const workflowDef={title:'Postgres guided route',description:'Synthetic test',status:'published',steps:[{label:'Confirm details',type:'text',required:true,options:[]}]};
  const wf=await request('/api/ops/workflows','POST',workflowDef,ac);assert.equal(wf.status,201,JSON.stringify(wf.data));
  const wfPath='/api/ops/workflows/'+wf.data.workflow.id;
  const draft=await request(wfPath,'PUT',{...workflowDef,title:'Postgres draft',status:'draft',editRevision:wf.data.workflow.editRevision},ac);
  assert.equal(draft.status,200,JSON.stringify(draft.data));assert.equal(draft.data.workflow.publishedVersion,1);
  assert.equal((await request(wfPath+'?view=published','GET',null,ac)).data.workflow.title,workflowDef.title);
  assert.equal((await request(wfPath+'/history','GET',null,bc)).status,404);
  const month=new Date().toISOString().slice(0,7),targetPath='/api/analytics/targets',goal={month,metric:'cases',goal:75,revision:0};
  const initialTargets=await request(targetPath+'?month='+month,'GET',null,ac);assert.equal(initialTargets.status,200,JSON.stringify(initialTargets.data));
  assert.equal(initialTargets.data.targets.find(x=>x.key==='cases').goal,null);
  assert.equal((await request(targetPath,'PUT',goal,ac)).status,200);
  assert.equal((await request(targetPath,'PUT',goal,ac)).status,409);
  const savedTargets=await request(targetPath+'?month='+month,'GET',null,ac);assert.equal(savedTargets.data.targets.find(x=>x.key==='cases').goal,75);
  assert.equal((await request(targetPath+'?month='+month,'GET',null,bc)).data.targets.find(x=>x.key==='cases').goal,null);
  assert.equal((await request(targetPath,'GET',null,platform)).status,403);
  const qualityReport=await request('/api/analytics/insights','GET',null,ac);assert.equal(qualityReport.status,200,JSON.stringify(qualityReport.data));assert.equal(qualityReport.data.feedback.evaluations,0);
  const client=await request('/api/crm/clients','POST',{name:'Client A'},ac);assert.equal(client.status,201,JSON.stringify(client.data));
  const campaign=await request('/api/crm/campaigns','POST',{client_id:client.data.client.id,name:'Campaign',monthly_target:20},ac);assert.equal(campaign.status,201,JSON.stringify(campaign.data));
  const lead=await request('/api/crm/leads','POST',{company:'Example prospect',stage:'New',campaign_id:campaign.data.campaign.id},ac);assert.equal(lead.status,201,JSON.stringify(lead.data));
  const act=await request('/api/crm/leads/'+lead.data.lead.id+'/activity','POST',{channel:'call',outcome:'Conversation',duration_seconds:60},ac);assert.equal(act.status,201,JSON.stringify(act.data));
  const report=await request('/api/crm/report','GET',null,ac);assert.equal(report.status,200,JSON.stringify(report.data));assert.equal(report.data.totals.outbound_calls,1);
  assert.equal((await request('/api/crm/leads/'+lead.data.lead.id,'GET',null,bc)).status,404);
  assert.equal((await request('/api/crm/leads','GET',null,bc)).data.leads.length,0);

  const cid=campaign.data.campaign.id;
  assert.equal((await request('/api/client/report','GET',null,ac)).status,401);
  assert.equal((await request('/api/crm/client-access','POST',{campaign_id:cid,label:'Foreign',days:7},bc)).status,404);
  const meet=await request('/api/crm/appointments','POST',{lead_id:lead.data.lead.id,scheduled_at:'2030-01-05T10:00:00.000Z',status:'Booked',internal_notes:'PRIVATE-MEETING-TEST',client_notes:'Approved note'},ac);assert.equal(meet.status,201,JSON.stringify(meet.data));
  const issue=await request('/api/crm/client-access','POST',{campaign_id:cid,label:'Client test',days:7},ac);assert.equal(issue.status,201,JSON.stringify(issue.data));assert.equal(issue.data.code.length,43);
  const signed=await request('/api/client/login','POST',{code:issue.data.code});assert.equal(signed.status,200);const cc=signed.cookie;
  const preview=await request('/api/client/report?campaign=foreign','GET',null,cc);assert.equal(preview.status,200);assert.equal(preview.data.workspace.id,cid);assert.equal(preview.data.appointments.length,0);
  assert.equal((await request('/api/crm/appointments/'+meet.data.appointment.id,'PATCH',{scheduled_at:'2030-01-05T10:00:00.000Z',status:'Booked',client_notes:'Approved note',internal_notes:'PRIVATE-MEETING-TEST',published:true},ac)).status,200);
  const published=await request('/api/client/report','GET',null,cc);assert.equal(published.data.appointments.length,1);assert.equal(published.data.appointments[0].notes,'Approved note');assert.doesNotMatch(JSON.stringify(published.data),/PRIVATE-MEETING-TEST/);
  assert.equal((await request('/api/crm/leads','GET',null,cc)).status,401);
  assert.equal((await request('/api/platform/offices','GET',null,cc)).status,401);
  const grants=await request('/api/crm/client-access','GET',null,ac);assert.ok(!JSON.stringify(grants.data).includes(issue.data.code));assert.ok(!JSON.stringify(grants.data).includes('secret_hash'));
  assert.equal((await request('/api/crm/client-access/'+issue.data.id+'/revoke','POST',null,bc)).status,404);
  assert.equal((await request('/api/register/request','POST',{company:'Approved business',contact:'Test Owner',email:'owner-new@example.test',plan:'business',privacy_ack:'2026-12-07',terms_ack:'2026-12-08'})).status,202);
  assert.equal((await request('/api/register/request','POST',{company:'Approved business',contact:'Test Owner',email:'owner-new@example.test',plan:'business',privacy_ack:'2026-12-07',terms_ack:'2026-12-08'})).status,202);
  assert.equal((await request('/api/platform/registration-requests','GET',null,ac)).status,403);
  assert.equal((await request('/api/register/request','POST',{company:'No consent',contact:'Test Owner',email:'no-ack@example.test',plan:'business'})).status,400);
  assert.equal((await request('/api/register/request','POST',{company:'No terms',contact:'Test Owner',email:'no-terms@example.test',plan:'business',privacy_ack:'2026-12-07'})).status,400);
  assert.equal((await request('/api/privacy/request','POST',{email:'privacy@example.test',category:'access',message:'Test request'})).status,400);
  const privacy=await request('/api/privacy/request','POST',{email:'privacy@example.test',category:'access',message:'Test request',privacy_ack:'2026-12-07'});assert.equal(privacy.status,202);assert.equal((await request('/api/platform/privacy-requests','GET',null,ac)).status,403);const inbox=await request('/api/platform/privacy-requests','GET',null,platform);assert.equal(inbox.data.requests[0].id,privacy.data.reference);assert.equal((await request('/api/platform/privacy-requests/'+privacy.data.reference+'/resolve','POST',{},platform)).status,200);
  const pending=await request('/api/platform/registration-requests','GET',null,platform);assert.equal(pending.data.requests.length,1);
  const registered=await request('/api/platform/offices','POST',{name:'Approved business',adminName:'Test Owner',adminEmail:'owner-new@example.test',adminPassword:'new-office-password',registrationId:pending.data.requests[0].id},platform);assert.equal(registered.status,201,JSON.stringify(registered.data));
  const newAdmin=await login(registered.data.officeKey,'owner-new@example.test','new-office-password');
  const selectedPlan=await request('/api/subscription/plan','GET',null,newAdmin);assert.equal(selectedPlan.data.plan,'business');assert.equal(selectedPlan.data.billingEnabled,false);
  assert.equal((await request('/api/platform/offices/'+registered.data.office.id+'/plan','PATCH',{plan:'enterprise',status:'manual_active'},newAdmin)).status,403);
  assert.equal((await request('/api/platform/offices/'+registered.data.office.id+'/plan','PATCH',{plan:'enterprise',status:'manual_active'},platform)).status,200);

  const orderBody={office_id:registered.data.office.id,plan:'enterprise',kind:'activation',amount_cents:3500,agreement_ref:'TEST-ORDER-1',activation_date:new Date().toISOString().slice(0,10),agreement_confirmed:true};
  assert.equal((await request('/api/platform/billing','POST',orderBody,newAdmin)).status,403);
  assert.equal((await request('/api/platform/billing','POST',{...orderBody,agreement_confirmed:false},platform)).status,400);
  const issued=await request('/api/platform/billing','POST',orderBody,platform);assert.equal(issued.status,201,JSON.stringify(issued.data));const oid=issued.data.order.id,orderPath='/api/subscription/billing/'+oid,adminPath='/api/platform/billing/'+oid;
  assert.equal((await request('/api/subscription/billing','GET',null,ac)).data.orders.length,0);
  assert.equal((await request(orderPath+'/accept','POST',{agreement_accepted:true,terms_version:issued.data.order.terms_version},ac)).status,404);
  assert.equal((await request(orderPath+'/report','POST',{transfer_sent:true},newAdmin)).status,409);
  assert.equal((await request(orderPath+'/accept','POST',{agreement_accepted:true,terms_version:issued.data.order.terms_version},newAdmin)).status,200);
  assert.equal((await request(orderPath+'/report','POST',{transfer_sent:true},newAdmin)).status,200);
  assert.equal((await request(adminPath+'/confirm','POST',{bank_verified:true,amount_cents:3400},platform)).status,400);
  assert.equal((await request(adminPath+'/confirm','POST',{bank_verified:true,amount_cents:3500},platform)).data.order.state,'paid');
  assert.equal((await request(orderPath+'/request-refund','POST',{reason:'Test refund'},newAdmin)).data.order.state,'refund_requested');
  assert.equal((await request(adminPath+'/refund','POST',{refund_sent:true,amount_cents:3500,refund_reference:'TEST-REFUND'},newAdmin)).status,403);
  assert.equal((await request(adminPath+'/refund','POST',{refund_sent:true,amount_cents:3500,refund_reference:'TEST-REFUND'},platform)).data.order.state,'refunded');
  await stop();await start();
  assert.equal((await request('/api/ready')).status,200);
  const again=await login(a.officeKey,'a@example.test','office-test-password');
  assert.equal((await request(targetPath+'?month='+month,'GET',null,again)).data.targets.find(x=>x.key==='cases').goal,75);
  assert.equal((await request(targetPath,'PUT',{...goal,goal:null,revision:1},again)).status,200);
  const cleared=(await request(targetPath+'?month='+month,'GET',null,again)).data.targets.find(x=>x.key==='cases');assert.equal(cleared.goal,null);assert.equal(cleared.revision,2);
  assert.equal((await request(wfPath,'GET',null,again)).data.workflow.title,'Postgres draft');
  assert.equal((await request(wfPath+'?view=published','GET',null,again)).data.workflow.title,workflowDef.title);
  assert.equal((await request(wfPath+'/history','GET',null,again)).data.publications.length,1);
  assert.equal((await request('/api/crm/shifts/policy','GET',null,again)).data.mode,'account');
  const pastShifts=await request('/api/crm/shifts','GET',null,again);assert.equal(pastShifts.data.active,null);assert.ok(pastShifts.data.history.some(s=>s.ended_at));
  assert.equal((await request('/api/crm/report','GET',null,again)).data.totals.outbound_calls,1);
  assert.equal((await request('/api/crm/leads','GET',null,again)).data.leads.length,1);
  assert.equal((await request('/api/client/report','GET',null,cc)).status,200);
  assert.equal((await request('/api/crm/client-access/'+issue.data.id+'/revoke','POST',null,again)).status,200);
  assert.equal((await request('/api/client/report','GET',null,cc)).status,401);
  assert.equal((await request('/api/client/login','POST',{code:issue.data.code})).status,401);
 }finally{await stop();}
});
