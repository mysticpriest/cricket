'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const net=require('node:net');
const {spawn}=require('node:child_process');
const ROOT=path.resolve(__dirname,'..');
const NKEY='NEUTRAUMA-OPS-INTEGRATION-KEY-2026',PKEY='PLATFORM-OPS-INTEGRATION-KEY-2026';
const json=(method,body,cookie)=>({method,headers:{'Content-Type':'application/json',...(cookie?{Cookie:cookie}:{})},body:JSON.stringify(body)});
async function req(origin,p,options={}){
 const res=await fetch(origin+p,options);
 let data=null;try{data=await res.json();}catch(_){}
 return {status:res.status,data,headers:res.headers,text:res};
}
const ck=resp=>resp.headers.getSetCookie()
 .find(x=>x.startsWith(resp.data.user.role==='platform_admin'?'cricket_platform_session=':'cricket_session=')).split(';')[0];
async function port(){return new Promise((resolve,reject)=>{
 const server=net.createServer();server.listen(0,'127.0.0.1',()=>{
  const p=server.address().port;server.close(()=>resolve(p));
 });server.on('error',reject);
});}
async function ready(url,proc){for(let i=0;i<65;i++){
 if(proc.exitCode!==null)throw Error('Server exited');
 try{if((await fetch(url+'/api/health')).ok)return;}catch(_){}
 await new Promise(r=>setTimeout(r,65));
}throw Error('Server did not initialize');}
async function login(origin,key,email,password){
 const r=await req(origin,'/api/auth/login',json('POST',{officeKey:key,email,password}));
 assert.equal(r.status,200,email+' '+JSON.stringify(r.data));
 return {user:r.data.user,cookie:ck(r)};
}
test('Six operations features are tenant-isolated, role-gated and connected to cases/QC',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cricket-ops-suite-'));
 const p=await port(),url='http://127.0.0.1:'+p;
 const env={...process.env,HOST:'127.0.0.1',PORT:String(p),CRICKET_DATA_DIR:dir,
  CRICKET_NEUTRAUMA_OFFICE_KEY:NKEY,
  CRICKET_ADMIN_EMAIL:'suite-admin@example.test',CRICKET_ADMIN_PASSWORD:'suite-admin-secure-password',
  CRICKET_PLATFORM_OFFICE_KEY:PKEY,
  CRICKET_PLATFORM_ADMIN_EMAIL:'suite-platform@example.test',
  CRICKET_PLATFORM_ADMIN_PASSWORD:'suite-platform-secure-password',
  NODE_ENV:'development'};
 const child=spawn(process.execPath,['server/server.js'],{cwd:ROOT,env,stdio:['ignore','pipe','pipe']});
 let stderr='';child.stderr.on('data',chunk=>stderr+=String(chunk));
 try{
  await ready(url,child);
  const admin=await login(url,NKEY,'suite-admin@example.test','suite-admin-secure-password');
  const platform=await login(url,PKEY,'suite-platform@example.test','suite-platform-secure-password');
  const agentCreated=await req(url,'/api/users',json('POST',{
   displayName:'Suite Agent',email:'suite-agent@example.test',role:'agent',password:'suite-agent-secure-password'
  },admin.cookie));
  assert.equal(agentCreated.status,201,JSON.stringify(agentCreated.data));
  const qcCreated=await req(url,'/api/users',json('POST',{
   displayName:'Suite Reviewer',email:'suite-reviewer@example.test',role:'qc',password:'suite-qc-secure-password'
  },admin.cookie));
  assert.equal(qcCreated.status,201,JSON.stringify(qcCreated.data));
  const agent=await login(url,NKEY,'suite-agent@example.test','suite-agent-secure-password');
  const qc=await login(url,NKEY,'suite-reviewer@example.test','suite-qc-secure-password');
  const newOffice=await req(url,'/api/platform/offices',json('POST',{
   name:'Operations Demo Client',adminName:'Demo Client Owner',
   adminEmail:'demo-client-ops@example.test',adminPassword:'demo-client-secure-password',
   routes:[{name:'Delivery',instructions:'Use fictitious order data.'}]
  },platform.cookie));
  assert.equal(newOffice.status,201,JSON.stringify(newOffice.data));
  const officeB=await login(url,newOffice.data.officeKey,'demo-client-ops@example.test','demo-client-secure-password');
  // 1: Office-owned workflow builder + guided case submission.
  const definition={title:'Example billing support',description:'Fictional customer billing inquiry',
   status:'published',steps:[
    {label:'Was account verified?',type:'yesno',required:true,options:[]},
    {label:'Reason for contact',type:'text',required:true,options:[]},
    {label:'Final decision',type:'select',required:true,options:['Information','Escalated']}
   ]};
  assert.equal((await req(url,'/api/ops/workflows',json('POST',definition,agent.cookie))).status,403);
  assert.equal((await req(url,'/api/ops/workflows',json('POST',definition,platform.cookie))).status,403);
  const created=await req(url,'/api/ops/workflows',json('POST',definition,admin.cookie));
  assert.equal(created.status,201,JSON.stringify(created.data));
  const workflowId=created.data.workflow.id;
  assert.ok(/^[a-f0-9-]{36}$/i.test(workflowId));
  const published=await req(url,'/api/ops/workflows',{headers:{Cookie:agent.cookie}});
  assert.equal(published.status,200);
  assert.equal(published.data.workflows.length,1);
  assert.equal(published.data.workflows[0].title,definition.title);
  const foreign=await req(url,'/api/ops/workflows/'+workflowId,{headers:{Cookie:officeB.cookie}});
  assert.equal(foreign.status,404);
  const bList=await req(url,'/api/ops/workflows',{headers:{Cookie:officeB.cookie}});
  assert.equal(bList.data.workflows.length,0);
  const missing=await req(url,'/api/ops/workflows/'+workflowId+'/complete',json('POST',{
   outcome:'resolved',answers:{s1:'Yes',s2:''},note:'Fictional example'
  },agent.cookie));
  assert.equal(missing.status,400);
  const completed=await req(url,'/api/ops/workflows/'+workflowId+'/complete',json('POST',{
   outcome:'resolved',answers:{s1:'Yes',s2:'Explained statement line items',s3:'Information'},
   note:'Fictional caller. Guidance provided and call closed.'
  },agent.cookie));
  assert.equal(completed.status,201,JSON.stringify(completed.data));
  assert.equal(completed.data.saved,true);
  assert.equal(completed.data.caseId,undefined,'Agent must not receive private case ID');
  const cases=await req(url,'/api/cases',{headers:{Cookie:qc.cookie}});
  assert.equal(cases.status,200);
  assert.equal(cases.data.total,1,'Custom workflow enters the existing QC case list');
  const caseId=cases.data.cases[0].caseId;
  const fullCase=await req(url,'/api/cases/'+caseId,{headers:{Cookie:qc.cookie}});
  assert.equal(fullCase.status,200);
  assert.match(fullCase.data.case.note,/Reason for contact/);
  assert.equal((await req(url,'/api/cases',{headers:{Cookie:officeB.cookie}})).data.total,0);
  const review=await req(url,'/api/cases/'+caseId+'/reviews',json('POST',{
   decision:'approved',criteria:{verification:true,accuracy:true,resolution:true,documentation:true,professionalism:true},
   feedback:'Fictional example approved'
  },qc.cookie));
  assert.equal(review.status,201);
  // Notification center includes QC feedback for original agent.
  const afterQc=await req(url,'/api/ops/notifications',{headers:{Cookie:agent.cookie}});
  assert.equal(afterQc.status,200);
  assert.ok(afterQc.data.notifications.some(x=>x.type==='qc'&&x.title.includes('approved')));
  // Quality Studio: tenant isolation, version guard and immutable review snapshot.
  const scorecard={revision:0,title:'Service quality',minimum:80,criteria:[
    {id:'accuracy',label:'Accuracy',weight:70,critical:true,allowNA:false},
    {id:'courtesy',label:'Courtesy',weight:30,critical:false,allowNA:true}]};
  assert.equal((await req(url,'/api/qc/scorecard',json('PUT',scorecard,qc.cookie))).status,403);
  const publishedCard=await req(url,'/api/qc/scorecard',json('PUT',scorecard,admin.cookie));
  assert.equal(publishedCard.status,200);
  assert.equal(publishedCard.data.scorecard.revision,1);
  assert.equal((await req(url,'/api/qc/scorecard',json('PUT',scorecard,admin.cookie))).status,409);
  const stale={decision:'flagged',criteria:{accuracy:false,courtesy:true},feedback:'Accuracy requires coaching',scorecardRevision:0};
  assert.equal((await req(url,'/api/cases/'+caseId+'/reviews',json('POST',stale,qc.cookie))).status,409);
  assert.equal((await req(url,'/api/cases/'+caseId+'/reviews',json('POST',{...stale,scorecardRevision:1,decision:'approved'},qc.cookie))).status,400);
  const weighted=await req(url,'/api/cases/'+caseId+'/reviews',json('POST',{...stale,scorecardRevision:1},qc.cookie));
  assert.equal(weighted.status,201);assert.equal(weighted.data.score,30);
  assert.equal((await req(url,'/api/qc/scorecard',json('PUT',{...scorecard,revision:1,title:'Updated quality'},admin.cookie))).status,200);
  const historyCard=await req(url,'/api/cases/'+caseId,{headers:{Cookie:qc.cookie}});
  assert.equal(historyCard.data.reviews[0].scorecard.title,'Service quality');
  assert.equal(historyCard.data.reviews[0].scorecard.revision,1);
  assert.equal(historyCard.data.reviews[1].score,100);
  // Coaching is an independent lifecycle attached to an immutable evaluation.
  const feedbackPath='/api/qc/coaching';
  const feedback=await req(url,feedbackPath,{headers:{Cookie:agent.cookie}});
  assert.equal(feedback.status,200,JSON.stringify(feedback.data));
  assert.equal(feedback.data.reviews.length,2);
  const flagged=feedback.data.reviews.find(x=>x.decision==='flagged'),reviewPath=feedbackPath+'/'+flagged.id;
  assert.equal(flagged.score,30);assert.equal(flagged.canAcknowledge,true);assert.equal(flagged.canPlan,false);
  assert.equal((await req(url,feedbackPath+'?view=team',{headers:{Cookie:agent.cookie}})).status,403);
  assert.equal((await req(url,feedbackPath,{headers:{Cookie:officeB.cookie}})).data.reviews.length,0);
  assert.equal((await req(url,reviewPath,json('PATCH',{action:'acknowledge',revision:0},officeB.cookie))).status,404);
  assert.equal((await req(url,reviewPath,json('PATCH',{action:'acknowledge',revision:0},qc.cookie))).status,403);
  const ack=await req(url,reviewPath,json('PATCH',{action:'acknowledge',revision:0},agent.cookie));
  assert.equal(ack.status,200);assert.ok(ack.data.review.acknowledged_at);
  assert.equal((await req(url,reviewPath,json('PATCH',{action:'acknowledge',revision:0},agent.cookie))).status,409);
  assert.equal((await req(url,reviewPath,json('PATCH',{action:'plan',revision:1,plan:'Review accuracy checklist',dueDate:'2099-01-01'},agent.cookie))).status,403);
  const plan=await req(url,reviewPath,json('PATCH',{action:'plan',revision:1,plan:'Review accuracy checklist',dueDate:'2099-01-01'},qc.cookie));
  assert.equal(plan.status,200,JSON.stringify(plan.data));assert.equal(plan.data.review.status,'open');
  assert.equal((await req(url,reviewPath,json('PATCH',{action:'complete',revision:2,note:'Not submitted'},qc.cookie))).status,403);
  const progress=await req(url,reviewPath,json('PATCH',{action:'submit',revision:2,note:'Practiced accuracy checklist'},agent.cookie));
  assert.equal(progress.status,200);assert.equal(progress.data.review.status,'submitted');
  assert.equal((await req(url,reviewPath,json('PATCH',{action:'complete',revision:3,note:'Self approval forbidden'},agent.cookie))).status,403);
  const reopened=await req(url,reviewPath,json('PATCH',{action:'reopen',revision:3,note:'Repeat checklist practice'},qc.cookie));
  assert.equal(reopened.status,200);assert.equal(reopened.data.review.status,'open');
  const againProgress=await req(url,reviewPath,json('PATCH',{action:'submit',revision:4,note:'Completed additional practice'},agent.cookie));
  assert.equal(againProgress.status,200);
  const closed=await req(url,reviewPath,json('PATCH',{action:'complete',revision:5,note:'Improvement demonstrated'},admin.cookie));
  assert.equal(closed.status,200);assert.equal(closed.data.review.status,'completed');assert.equal(closed.data.review.score,flagged.score);
  const sameReview=await req(url,'/api/cases/'+caseId,{headers:{Cookie:qc.cookie}});
  assert.equal(sameReview.data.reviews[0].score,flagged.score);
  assert.equal(sameReview.data.reviews[0].decision,'flagged');
  assert.equal((await req(url,feedbackPath+'?view=team',{headers:{Cookie:qc.cookie}})).data.reviews.length,2);

    // 2: Separate announcements, messaging + notifications.
  const ann=await req(url,'/api/ops/team/announcements',json('POST',{
   title:'Office demonstration update',body:'Only Suite employees should receive this notice.'
  },admin.cookie));
  assert.equal(ann.status,201);
  assert.equal((await req(url,'/api/ops/team/announcements',json('POST',{
   title:'Not allowed',body:'Agents cannot publish announcements.'
  },agent.cookie))).status,403);
  const team=await req(url,'/api/ops/team',{headers:{Cookie:agent.cookie}});
  assert.equal(team.status,200);
  assert.equal(team.data.announcements.length,1);
  assert.equal((await req(url,'/api/ops/team',{headers:{Cookie:officeB.cookie}})).data.announcements.length,0);
  const badRecipient=await req(url,'/api/ops/team/messages',json('POST',{
   recipientId:officeB.user.id,body:'Other office must not receive this.'
  },agent.cookie));
  assert.equal(badRecipient.status,400);
  const sent=await req(url,'/api/ops/team/messages',json('POST',{
   recipientId:admin.user.id,body:'Can you approve my scheduled shift?'
  },agent.cookie));
  assert.equal(sent.status,201);
  assert.equal((await req(url,'/api/ops/team',{headers:{Cookie:admin.cookie}})).data.messages.length,1);
  assert.equal((await req(url,'/api/ops/team',{headers:{Cookie:officeB.cookie}})).data.messages.length,0);
  const adminAlerts=await req(url,'/api/ops/notifications',{headers:{Cookie:admin.cookie}});
  const messageAlert=adminAlerts.data.notifications.find(x=>x.type==='message');
  assert.ok(messageAlert);
  assert.equal((await req(url,'/api/ops/notifications/'+messageAlert.id+'/read',
   {method:'POST',headers:{Cookie:officeB.cookie}})).status,404);
  const mark=await req(url,'/api/ops/notifications/'+messageAlert.id+'/read',
   {method:'POST',headers:{Cookie:admin.cookie}});
  assert.equal(mark.status,200);
  // 3: Workforce schedules and time-clock correction approval.
  const start=new Date(Date.now()+36e5).toISOString(),end=new Date(Date.now()+7.2e6).toISOString();
  const schedule=await req(url,'/api/ops/workforce/schedules',json('POST',{
   userId:agent.user.id,startAt:start,endAt:end,notes:'Training shift'
  },admin.cookie));
  assert.equal(schedule.status,201,JSON.stringify(schedule.data));
  assert.equal((await req(url,'/api/ops/workforce/schedules',json('POST',{
   userId:agent.user.id,startAt:start,endAt:end,notes:'No permission'
  },agent.cookie))).status,403);
  assert.equal((await req(url,'/api/ops/workforce/schedules',json('POST',{
   userId:officeB.user.id,startAt:start,endAt:end,notes:'Foreign'
  },admin.cookie))).status,404);
  const agentWork=await req(url,'/api/ops/workforce',{headers:{Cookie:agent.cookie}});
  assert.equal(agentWork.data.schedules.length,1);
  assert.equal((await req(url,'/api/ops/workforce',{headers:{Cookie:officeB.cookie}})).data.schedules.length,0);
  const notifications=await req(url,'/api/ops/notifications',{headers:{Cookie:agent.cookie}});
  assert.ok(notifications.data.notifications.some(x=>x.type==='schedule'));
  assert.ok(notifications.data.notifications.some(x=>x.type==='announcement'));
  // Create completed shift through existing five-state clock API.
  assert.equal((await req(url,'/api/workspace/shift',json('POST',{action:'start_shift'},agent.cookie))).status,200);
  assert.equal((await req(url,'/api/workspace/shift',json('POST',{action:'end_shift'},agent.cookie))).status,200);
  const done=await req(url,'/api/ops/workforce',{headers:{Cookie:agent.cookie}});
  const shift=done.data.timesheets.find(x=>x.userId===agent.user.id&&x.endedAt);
  assert.ok(shift);
  const correction=await req(url,'/api/ops/workforce/corrections',json('POST',{
   shiftId:shift.id,startAt:new Date(Date.now()-7200000).toISOString(),
   endAt:new Date(Date.now()-3600000).toISOString(),reason:'Test correction of fictional work times.'
  },agent.cookie));
  assert.equal(correction.status,201,JSON.stringify(correction.data));
  assert.equal((await req(url,'/api/ops/workforce/corrections/'+correction.data.id,
   json('PATCH',{status:'approved',note:'Attempt by agent'},agent.cookie))).status,403);
  assert.equal((await req(url,'/api/ops/workforce/corrections/'+correction.data.id,
   json('PATCH',{status:'approved',note:'Attempt by other office'},officeB.cookie))).status,404);
  assert.equal((await req(url,'/api/ops/workforce/corrections/'+correction.data.id,
   json('PATCH',{status:'approved',note:'Approved fictional shift correction'},admin.cookie))).status,200);
  const approved=await req(url,'/api/ops/workforce',{headers:{Cookie:agent.cookie}});
  assert.equal(approved.data.corrections[0].status,'approved');
  assert.equal(approved.data.timesheets.find(x=>x.id===shift.id).startedAt,shift.startedAt,
   'Correction approvals do not alter original clock records');
  assert.equal((await req(url,'/api/ops/workforce/export',{headers:{Cookie:agent.cookie}})).status,403);
  const exportR=await fetch(url+'/api/ops/workforce/export',{headers:{Cookie:admin.cookie}});
  assert.equal(exportR.status,200);
  assert.match(exportR.headers.get('content-type'),/text\/csv/);
  assert.match(await exportR.text(),/Suite Agent/);
  // 4: Permission-filtered search (global Ctrl+K).
  const search=await req(url,'/api/ops/search?q=billing',{headers:{Cookie:agent.cookie}});
  assert.ok(search.data.results.some(x=>x.title===definition.title));
  const staffSearch=await req(url,'/api/ops/search?q=staff',{headers:{Cookie:agent.cookie}});
  assert.ok(!staffSearch.data.results.some(x=>x.href==='staff.html'));
  const admins=await req(url,'/api/ops/search?q=staff',{headers:{Cookie:admin.cookie}});
  assert.ok(admins.data.results.some(x=>x.href==='staff.html'));
  const searchB=await req(url,'/api/ops/search?q=billing',{headers:{Cookie:officeB.cookie}});
  assert.ok(!searchB.data.results.some(x=>x.title===definition.title));
  // Shared projections must respect both current module flags and saved history.
  const officeId=admin.user.office.id,changeModule=(key,enabled)=>req(url,'/api/platform/offices/'+officeId+'/modules/'+key,json('PATCH',{enabled},platform.cookie));
  const beforeDisable=await req(url,'/api/ops/notifications',{headers:{Cookie:agent.cookie}});
  const scheduleNotice=beforeDisable.data.notifications.find(x=>x.type==='schedule');
  const hubInbox='/api/workspace/inbox',hubSearch='/api/workspace/spotlight';
  const inboxAgent=await req(url,hubInbox,{headers:{Cookie:agent.cookie}});assert.equal(inboxAgent.status,200,JSON.stringify(inboxAgent.data));assert.ok(inboxAgent.data.notifications.some(x=>x.id===scheduleNotice.id));
  assert.equal((await req(url,hubInbox+'/read',json('POST',{ids:[scheduleNotice.id],read:true},officeB.cookie))).status,404);
  assert.equal((await req(url,hubInbox+'/read',json('POST',{ids:[scheduleNotice.id,scheduleNotice.id],read:true},agent.cookie))).status,400);
  assert.equal((await req(url,hubInbox+'/read',json('POST',{ids:[scheduleNotice.id,'00000000-0000-4000-8000-000000000099'],read:true},agent.cookie))).status,404);
  assert.equal((await req(url,hubInbox+'/read',json('POST',{ids:[scheduleNotice.id],read:true},agent.cookie))).status,200);
  assert.ok((await req(url,hubInbox+'?state=read&type=schedule',{headers:{Cookie:agent.cookie}})).data.notifications.some(x=>x.id===scheduleNotice.id));
  assert.equal((await req(url,hubInbox+'/read',json('POST',{ids:[scheduleNotice.id],read:false},agent.cookie))).status,200);
  assert.ok((await req(url,hubInbox+'?state=unread&type=schedule',{headers:{Cookie:agent.cookie}})).data.notifications.some(x=>x.id===scheduleNotice.id));
  assert.ok((await req(url,hubSearch+'?q=billing&type=workflow',{headers:{Cookie:agent.cookie}})).data.total>0);
  assert.equal((await req(url,hubSearch+'?q=billing&type=workflow',{headers:{Cookie:officeB.cookie}})).data.total,0);

  assert.ok(scheduleNotice);
  assert.equal((await changeModule('workforce',false)).status,200);
  const hidden=await req(url,'/api/ops/notifications',{headers:{Cookie:agent.cookie}});
  assert.equal((await req(url,hubInbox+'/read',json('POST',{ids:[scheduleNotice.id],read:true},agent.cookie))).status,404);
  assert.ok(!(await req(url,hubInbox,{headers:{Cookie:agent.cookie}})).data.notifications.some(x=>x.id===scheduleNotice.id));
  assert.ok(hidden.data.notifications.every(x=>!['schedule','correction'].includes(x.type)));
  assert.equal(hidden.data.unread,hidden.data.notifications.filter(x=>!x.readAt).length);
  assert.equal((await req(url,'/api/ops/notifications/'+scheduleNotice.id+'/read',json('POST',{},agent.cookie))).status,404);
  const personal=await req(url,'/api/workspace/me',{headers:{Cookie:agent.cookie}});
  assert.equal(personal.data.shiftAvailable,false);assert.equal(personal.data.shift,null);
  assert.equal((await req(url,'/api/workspace/shift',json('POST',{action:'start_shift'},agent.cookie))).status,403);
  assert.equal((await changeModule('workflow_builder',false)).status,200);
  const deniedSearch=await req(url,'/api/ops/search?q=billing',{headers:{Cookie:agent.cookie}});
  assert.ok(!deniedSearch.data.results.some(x=>x.title===definition.title));
  assert.equal((await req(url,'/api/ops/workflows',{headers:{Cookie:agent.cookie}})).status,403);
  assert.equal((await req(url,'/api/presence',json('POST',{division:'inbound',stage:'idle'},agent.cookie))).status,403);
  assert.equal((await changeModule('quality_control',false)).status,200);
  assert.equal((await changeModule('case_management',false)).status,200);
  const dashboard=await req(url,'/api/dashboard',{headers:{Cookie:agent.cookie}});
  assert.equal(dashboard.data.available,false);assert.equal(dashboard.data.total,null);
  assert.equal((await req(url,'/api/analytics/agents',{headers:{Cookie:agent.cookie}})).status,403);
  assert.equal((await changeModule('team_hub',false)).status,200);
  const quiet=await req(url,'/api/ops/notifications',{headers:{Cookie:agent.cookie}});
  assert.ok(quiet.data.notifications.every(x=>x.type==='reminder'));
  for(const key of ['case_management','quality_control','workflow_builder','workforce','team_hub'])assert.equal((await changeModule(key,true)).status,200,key);
  const restored=await req(url,'/api/ops/notifications',{headers:{Cookie:agent.cookie}});
  assert.ok(restored.data.notifications.some(x=>x.id===scheduleNotice.id),'History retained');
  assert.equal((await req(url,'/api/workspace/me',{headers:{Cookie:agent.cookie}})).data.shiftAvailable,true);
  // Independent draft lifecycle, immutable publications and restore.
  const workflowPath='/api/ops/workflows/'+workflowId;
  const original=(await req(url,workflowPath,{headers:{Cookie:admin.cookie}})).data.workflow;
  assert.equal(original.publishedVersion,1);
  const draft={...definition,title:'Revised billing support',status:'draft',editRevision:original.editRevision};
  const saved=await req(url,workflowPath,json('PUT',draft,admin.cookie));
  assert.equal(saved.status,200,JSON.stringify(saved.data));assert.equal(saved.data.workflow.hasDraft,true);assert.equal(saved.data.workflow.publishedVersion,1);
  assert.equal((await req(url,workflowPath,{headers:{Cookie:agent.cookie}})).data.workflow.title,definition.title);
  assert.equal((await req(url,workflowPath+'?view=published',{headers:{Cookie:admin.cookie}})).data.workflow.title,definition.title);
  assert.equal((await req(url,workflowPath,json('PUT',draft,admin.cookie))).status,409);
  assert.equal((await req(url,workflowPath+'/history',{headers:{Cookie:agent.cookie}})).status,403);
  assert.equal((await req(url,workflowPath+'/history',{headers:{Cookie:officeB.cookie}})).status,404);
  assert.equal((await req(url,workflowPath+'/history',{headers:{Cookie:admin.cookie}})).data.publications[0].executions,1);
  const release=await req(url,workflowPath,json('PUT',{...draft,status:'published',editRevision:saved.data.workflow.editRevision},admin.cookie));
  assert.equal(release.status,200);assert.equal(release.data.workflow.publishedVersion,2);assert.equal(release.data.workflow.hasDraft,false);
  assert.equal((await req(url,workflowPath+'/complete',json('POST',{version:1,outcome:'resolved',answers:{s1:'Yes',s2:'Old route',s3:'Information'}},agent.cookie))).status,409);
  const restoredVersion=await req(url,workflowPath+'/restore',json('POST',{publicationVersion:1,editRevision:release.data.workflow.editRevision},admin.cookie));
  assert.equal(restoredVersion.status,200);assert.equal(restoredVersion.data.workflow.title,definition.title);
  assert.equal((await req(url,workflowPath,{headers:{Cookie:agent.cookie}})).data.workflow.title,draft.title);
  assert.equal((await req(url,workflowPath,json('DELETE',{editRevision:release.data.workflow.editRevision},admin.cookie))).status,409);
  const withdrawn=await req(url,workflowPath,json('DELETE',{editRevision:restoredVersion.data.workflow.editRevision},admin.cookie));
  assert.equal(withdrawn.status,200);assert.equal((await req(url,workflowPath,{headers:{Cookie:agent.cookie}})).status,404);
  assert.equal(withdrawn.data.workflow.title,definition.title);
  const republished=await req(url,workflowPath,json('PUT',{...definition,editRevision:withdrawn.data.workflow.editRevision},admin.cookie));
  assert.equal(republished.status,200);assert.equal(republished.data.workflow.publishedVersion,4);
  const history=await req(url,workflowPath+'/history',{headers:{Cookie:admin.cookie}});
  assert.deepEqual(history.data.publications.map(x=>x.version),[4,2,1]);
  assert.equal(history.data.publications.at(-1).title,definition.title);
  assert.equal(history.data.publications.at(-1).executions,1);
  // Static pages require employee role boundaries.
  assert.equal((await fetch(url+'/workflow-builder.html',{headers:{Cookie:agent.cookie}})).status,403);
  assert.equal((await fetch(url+'/workflow-builder.html',{headers:{Cookie:admin.cookie}})).status,200);
  for(const page of ['workflow-runner.html','team-hub.html','workforce.html'])
   assert.equal((await fetch(url+'/'+page,{headers:{Cookie:agent.cookie}})).status,200,page);
  assert.equal((await req(url,'/api/ops/team',{headers:{Cookie:platform.cookie}})).status,403);
  assert.ok(!stderr.includes('Error:'),stderr);
 }finally{
  child.kill('SIGTERM');
  await new Promise(resolve=>{
   if(child.exitCode!==null)resolve();
   else{child.once('exit',resolve);setTimeout(resolve,2500);}
  });
  fs.rmSync(dir,{recursive:true,force:true});
 }
});
