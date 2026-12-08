'use strict';
// Four office-scoped operations interfaces — no external JS dependencies.
(()=>{
 const page=document.body.dataset.opsPage;
 if(!page)return;
 const $=id=>document.getElementById(id);
 const el=(tag,cls,text)=>{
   const x=document.createElement(tag);if(cls)x.className=cls;if(text!==undefined)x.textContent=String(text);
   return x;
 };
 const button=(label,action,cls='op-ghost')=>{
   const b=el('button',cls,label);b.type='button';b.addEventListener('click',action);return b;
 };
 const api=async(url,options={})=>{
   const res=await fetch(url,{credentials:'same-origin',...options});
   let body={};try{body=await res.json();}catch(_){}
   if(!res.ok)throw Error(body.error||('Request failed ('+res.status+')'));
   return body;
 };
 const json=(method,body)=>({method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
 const status=(message,error=false)=>{
   const node=$('opStatus');node.textContent=message;node.classList.toggle('error',error);
   if(message)window.CricketSound?.play(error?'error':'success');
 };
 const date=stamp=>new Date(stamp).toLocaleString(undefined,{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'});
 const local=millis=>{
   const d=new Date(millis),shifted=new Date(d.getTime()-d.getTimezoneOffset()*60000);
   return shifted.toISOString().slice(0,16);
 };
 const safe=fn=>async event=>{
   try{await fn(event);}catch(error){status(error.message,true);}
 };
 let user,workflows=[],selected=null,teamData=null,workforceData=null,wf=null,wfBusy=false,wfEpoch=0,wfSkew=0;

 // Studio and guided runner share the same validated routing engine as the server.
 const engine=()=>window.CricketWorkflow;
 let builderVersion=null,studioBusy=false,runnerBusy=false,runState=null,simState=null;
 const selectOptions=(node,items,value)=>{node.replaceChildren();for(const [v,label] of items){const o=el('option','',label);o.value=v;node.append(o);}node.value=value;if(node.value!==value){const missing=el('option','','Missing or invalid target: '+value);missing.value=value;node.append(missing);node.value=value;}};
 const stepRows=()=>[...$('wbSteps').children];
 const stepChoices=row=>{const type=row.querySelector('.op-step-type').value;return type==='yesno'?['Yes','No']:type==='select'?row.querySelector('.op-step-options').value.split('\n').map(x=>x.trim()).filter(Boolean):[];};
 function stepEditor(initial={}){
   const row=el('div','op-step-editor');row.dataset.stepId=initial.id||'n'+crypto.randomUUID().replaceAll('-','');row._routes=new Map((initial.routes||[]).map(r=>[r.answer,r.target]));
   const controls=el('div','op-step-top'),index=el('strong','studio-step-number','Step');controls.append(index);
   controls.append(button('↑',()=>{if(row.previousElementSibling)row.parentElement.insertBefore(row,row.previousElementSibling);refreshBranches();}),button('↓',()=>{if(row.nextElementSibling)row.parentElement.insertBefore(row.nextElementSibling,row);refreshBranches();}),button('Remove',()=>{row.remove();refreshBranches();},'op-remove'));
   const label=el('input','op-step-label');label.maxLength=100;label.minLength=2;label.required=true;label.placeholder='Question or instruction';label.value=initial.label||'';label.setAttribute('aria-label','Step label');
   const type=el('select','op-step-type');selectOptions(type,[['text','Text answer'],['yesno','Yes / No'],['select','Multiple choice'],['number','Number'],['date','Date']],initial.type||'text');type.setAttribute('aria-label','Input type');
   const required=el('label','op-check'),check=el('input');check.type='checkbox';check.checked=initial.required!==false;required.append(check,el('span','','Required'));
   const options=el('textarea','op-step-options');options.rows=2;options.placeholder='Choices — one per line';options.value=(initial.options||[]).join('\n');options.setAttribute('aria-label','Multiple choice options');options.hidden=type.value!=='select';
   const settings=el('div','op-step-settings');settings.append(type,required);
   const routing=el('div','studio-routing'),defaultLabel=el('label','','Default destination'),next=el('select','studio-next');next.dataset.initial=initial.next||'next';defaultLabel.append(next);const routes=el('div','studio-routes');routing.append(defaultLabel,routes);
   type.addEventListener('change',()=>{options.hidden=type.value!=='select';refreshBranches();});options.addEventListener('change',refreshBranches);label.addEventListener('change',refreshBranches);
   row.append(controls,label,settings,options,routing);return row;
 }
 function refreshBranches(){
   const rows=stepRows();for(const [i,row] of rows.entries()){
     row.querySelector('.studio-step-number').textContent='Step '+(i+1);
     const targets=[['next','Next step'],['end','Finish route'],...rows.slice(i+1).map((r,j)=>[r.dataset.stepId,'Step '+(i+j+2)+' · '+(r.querySelector('.op-step-label').value||'Untitled')])];
     const next=row.querySelector('.studio-next'),prior=next.dataset.initial||next.value||'next';delete next.dataset.initial;selectOptions(next,targets,prior);
     const host=row.querySelector('.studio-routes');host.replaceChildren();const choices=[...new Set(stepChoices(row))];
     for(const choice of choices){const label=el('label','studio-branch','If '+choice),select=el('select');select.setAttribute('aria-label','Destination for '+choice);selectOptions(select,[['','Use default'],...targets],row._routes.get(choice)||'');select.onchange=()=>{if(select.value)row._routes.set(choice,select.value);else row._routes.delete(choice);};label.append(select);host.append(label);}
   }
   $('wbMap').replaceChildren(el('p','op-muted','Refresh the route map to validate the current definition.'));
 }
 function stepValues(){return stepRows().map(row=>{const type=row.querySelector('.op-step-type').value;return {id:row.dataset.stepId,label:row.querySelector('.op-step-label').value.trim(),type,required:row.querySelector('.op-check input').checked,options:type==='select'?stepChoices(row):[],next:row.querySelector('.studio-next').value,routes:stepChoices(row).filter(c=>row._routes.has(c)).map(answer=>({answer,target:row._routes.get(answer)}))};});}
 function drawMap(){const steps=engine().normalize(stepValues()),host=$('wbMap');host.replaceChildren();const label=t=>t==='next'?'Next step (or finish)':t==='end'?'Finish':('Step '+(steps.findIndex(s=>s.id===t)+1));for(const [i,step] of steps.entries()){const card=el('div','studio-node');card.append(el('strong','','Step '+(i+1)+' · '+step.label),el('small','','Default → '+label(step.next)));for(const r of step.routes)card.append(el('small','studio-edge',r.answer+' → '+label(r.target)));host.append(card);}return steps;}
 async function loadBuilder(){const response=await api('/api/ops/workflows');workflows=response.workflows;renderBuilderList();}
 function renderBuilderList(){const host=$('wbList');host.replaceChildren();if(!workflows.length)host.append(el('p','op-muted','No custom workflows yet. Create the first route.'));for(const workflow of workflows){const entry=el('article','op-list-entry');entry.append(el('strong','',workflow.title),el('p','',workflow.description||'No description'));const row=el('div','op-list-meta');row.append(el('small','',(workflow.publishedVersion?'Live v'+workflow.publishedVersion:'Unpublished')+(workflow.hasDraft?' · Draft saved':'')+' · '+workflow.steps.length+' steps'),button('Edit',()=>{if(studioBusy)return;if(confirm('Open workflow? Unsaved edits will be discarded.'))selectBuilder(workflow);}));entry.append(row);host.append(entry);}}
 function selectBuilder(workflow){selected=workflow?.id||null;builderVersion=workflow?.editRevision||null;$('wbEditorTitle').textContent=workflow?'Edit workflow · revision '+builderVersion:'Create a workflow';$('wbTitle').value=workflow?.title||'';$('wbDescription').value=workflow?.description||'';$('wbStatus').value='draft';$('wbReleaseState').textContent=workflow?.publishedVersion?'Live version '+workflow.publishedVersion+(workflow.hasDraft?' · Unpublished changes':' · No saved draft'):'Not published';$('wbHistory').disabled=!workflow;const steps=$('wbSteps');steps.replaceChildren();for(const item of workflow?.steps||[{}])steps.append(stepEditor(item));refreshBranches();$('wbUnpublish').hidden=!workflow||workflow.liveStatus!=='published';status('');}
 function makeInput(step,value){const wrap=el('label','op-run-step');wrap.append(el('strong','',step.label+(step.required?' *':'')));let input;if(step.type==='text'){input=el('textarea');input.rows=2;input.maxLength=350;}else if(step.type==='number'||step.type==='date'){input=el('input');input.type=step.type;if(step.type==='number')input.step='any';}else{input=el('select');selectOptions(input,[['','Choose an answer'],...engine().choices(step).map(x=>[x,x])],'');}input.dataset.stepId=step.id;input.required=step.required;input.value=value||'';wrap.append(input);return {wrap,input};}
 // Keep existing input nodes so typing does not lose focus. Clear answers for abandoned branches.
 function renderRoute(state,host,progress,done){let trace;try{trace=engine().trace(state.steps,state.answers);}catch(error){progress.textContent=error.message;done(false);return;}const active=new Set(trace.path.map(s=>s.id));for(const [key,node] of state.nodes){if(!active.has(key)){node.wrap.remove();state.nodes.delete(key);delete state.answers[key];}}
   for(const step of trace.path){if(!state.nodes.has(step.id)){const node=makeInput(step,state.answers[step.id]);state.nodes.set(step.id,node);node.input.addEventListener('input',()=>{state.answers[step.id]=node.input.value;renderRoute(state,host,progress,done);});host.append(node.wrap);}}
   // A changed branch can rejoin existing steps: keep DOM order identical to the server path.
   for(const [i,step] of trace.path.entries()){const wrap=state.nodes.get(step.id).wrap;if(host.children[i]!==wrap)host.insertBefore(wrap,host.children[i]||null);}
   progress.textContent=trace.complete?'Route complete · '+trace.path.length+' visited steps':trace.path.length+' visited step'+(trace.path.length===1?'':'s')+' · complete the required answer to continue';done(trace.complete);
 }
 function builder(){
   $('wbNew').onclick=()=>{if(!studioBusy&&confirm('Start a new workflow? Unsaved edits will be discarded.'))selectBuilder(null);};
   $('wbAddStep').onclick=()=>{if(studioBusy)return;if(stepRows().length>=12){status('Maximum 12 steps per workflow',true);return;}$('wbSteps').append(stepEditor());refreshBranches();};
   $('wbPreview').onclick=safe(async()=>{drawMap();status('Route map validated.');});
   $('wbTest').onclick=safe(async()=>{const steps=drawMap();simState={steps,answers:{},nodes:new Map()};$('wbSimSteps').replaceChildren();renderRoute(simState,$('wbSimSteps'),$('wbSimStatus'),()=>{});$('wbSimulation').showModal();});
   $('wbSimClose').onclick=()=>$('wbSimulation').close();
   $('wbForm').addEventListener('submit',safe(async event=>{event.preventDefault();if(studioBusy)return;const value={title:$('wbTitle').value,description:$('wbDescription').value,status:$('wbStatus').value,steps:drawMap(),...(selected?{editRevision:builderVersion}:{})};if(value.status==='published'&&!confirm('Publish this version for employees?'))return;studioBusy=true;$('wbSave').disabled=true;try{const path=selected?'/api/ops/workflows/'+selected:'/api/ops/workflows';const response=await api(path,json(selected?'PUT':'POST',value));const id=selected||response.workflow.id;await loadBuilder();selectBuilder(workflows.find(x=>x.id===id));status(value.status==='draft'?'Draft saved. Live workflow unchanged.':'New version published.');}finally{studioBusy=false;$('wbSave').disabled=false;}}));
   $('wbUnpublish').onclick=safe(async()=>{if(!selected||studioBusy||!confirm('Unpublish the live route? Unsaved edits will be discarded; saved drafts and existing cases remain.'))return;studioBusy=true;try{await api('/api/ops/workflows/'+selected,json('DELETE',{editRevision:builderVersion}));await loadBuilder();selectBuilder(workflows.find(x=>x.id===selected));status('Workflow unpublished.');}finally{studioBusy=false;}});
   $('wbHistory').onclick=safe(async()=>{if(!selected||studioBusy)return;studioBusy=true;try{const id=selected,revision=builderVersion,history=await api('/api/ops/workflows/'+id+'/history'),host=$('wbPublications');host.replaceChildren();for(const p of history.publications){const row=el('article','op-list-entry');row.append(el('strong','','Version '+p.version+' · '+p.title),el('small','op-muted',date(p.publishedAt)+' · '+p.executions+' recorded executions'+(p.imported?' · Imported snapshot':'')));row.append(button('Restore to draft',safe(async()=>{if(studioBusy||!confirm('Replace the saved draft with version '+p.version+'? Unsaved edits will be discarded. Live route remains unchanged.'))return;studioBusy=true;try{await api('/api/ops/workflows/'+id+'/restore',json('POST',{editRevision:revision,publicationVersion:p.version}));$('wbHistoryDialog').close();await loadBuilder();selectBuilder(workflows.find(x=>x.id===id));status('Version restored as draft. Publish when ready.');}finally{studioBusy=false;}})));host.append(row);}if(!history.publications.length)host.append(el('p','op-muted','No recoverable publications yet.'));$('wbHistoryDialog').showModal();}finally{studioBusy=false;}});
   $('wbHistoryClose').onclick=()=>{if(!studioBusy)$('wbHistoryDialog').close();};
   void loadBuilder().then(()=>selectBuilder(null)).catch(error=>status(error.message,true));
 }
 function selectRunner(workflow){selected=workflow.id;runState={steps:engine().normalize(workflow.steps),version:workflow.version,answers:{},nodes:new Map()};$('wrTitle').textContent=workflow.title+' · v'+workflow.version;$('wrDescription').textContent=workflow.description||'Complete the guided questions.';$('wrSteps').replaceChildren();$('wrForm').hidden=false;$('wrNote').value='';$('wrOutcome').value='resolved';renderRoute(runState,$('wrSteps'),$('wrProgress'),complete=>{$('wrComplete').disabled=!complete||runnerBusy;});}
 async function loadRunner(){const response=await api('/api/ops/workflows?view=published');workflows=response.workflows.filter(x=>x.status==='published');$('wrCount').textContent=workflows.length+' routes';const list=$('wrList');list.replaceChildren();if(!workflows.length){list.append(el('p','op-muted','No published custom workflows yet. Ask your administrator to create one.'));return;}for(const wf of workflows){const card=el('button','op-route-button');card.type='button';card.append(el('strong','',wf.title),el('small','','v'+wf.version+' · '+wf.steps.length+' possible steps'));card.onclick=()=>{if(runnerBusy)return;if(runState&&(Object.values(runState.answers).some(Boolean)||$('wrNote').value)&&!confirm('Switch routes and discard unsaved answers?'))return;for(const n of list.children)n.classList.remove('active');card.classList.add('active');selectRunner(wf);};list.append(card);}const requested=new URLSearchParams(location.search).get('id'),index=Math.max(0,workflows.findIndex(x=>x.id===requested));list.children[index]?.click();}
 function runner(){
   $('wrForm').addEventListener('submit',safe(async event=>{event.preventDefault();if(!selected||!runState||runnerBusy)return;const trace=engine().trace(runState.steps,runState.answers,true);runnerBusy=true;$('wrComplete').disabled=true;for(const n of runState.nodes.values())n.input.disabled=true;try{const result=await api('/api/ops/workflows/'+selected+'/complete',json('POST',{version:runState.version,answers:trace.values,note:$('wrNote').value,outcome:$('wrOutcome').value}));status('Case documented successfully'+(result.caseId?' · '+result.caseId:'')+'. Available to authorized QC reviewers.');const wf=workflows.find(x=>x.id===selected);selectRunner(wf);}finally{runnerBusy=false;for(const n of runState.nodes.values())n.input.disabled=false;renderRoute(runState,$('wrSteps'),$('wrProgress'),complete=>{$('wrComplete').disabled=!complete;});}}));
   void loadRunner().catch(error=>status(error.message,true));
 }
 function card(title,text,caption){
   const wrap=el('article','op-list-entry');
   wrap.append(el('strong','',title));
   if(text)wrap.append(el('p','',text));
   if(caption)wrap.append(el('small','op-caption',caption));
   return wrap;
 }
 async function loadTeam(){
   teamData=await api('/api/ops/team');
   const announcements=$('teamAnnouncements');announcements.replaceChildren();
   if(!teamData.announcements.length)announcements.append(el('p','op-muted','No office announcements yet.'));
   for(const item of teamData.announcements)announcements.append(card(item.title,item.body,
     item.author+' · '+date(item.createdAt)));
   const messages=$('teamMessages');messages.replaceChildren();
   if(!teamData.messages.length)messages.append(el('p','op-muted','Your messages will appear here.'));
   for(const msg of teamData.messages){
     const from=msg.senderId===user.id?'To '+msg.recipientName:'From '+msg.senderName;
     const entry=card(from,msg.body,date(msg.createdAt));
     entry.classList.add('op-message',msg.senderId===user.id?'is-outgoing':'is-incoming');
     messages.append(entry);
   }
   const select=$('teamRecipient'),selectedValue=select.value;
   select.replaceChildren();
   const choose=el('option','', 'Choose a colleague');choose.value='';select.append(choose);
   for(const staff of teamData.staff.filter(x=>x.id!==user.id)){
     const option=el('option','',staff.displayName+' ('+staff.role+')');option.value=String(staff.id);
     select.append(option);
   }
   select.value=selectedValue;
 }
 function team(){
   if(user.role==='admin')$('teamAnnounceForm').hidden=false;
   $('teamAnnounceForm').addEventListener('submit',safe(async event=>{
     event.preventDefault();
     await api('/api/ops/team/announcements',
       json('POST',{title:$('teamAnnounceTitle').value,body:$('teamAnnounceBody').value}));
     event.target.reset();await loadTeam();status('Announcement published to your office.');
   }));
   $('teamMessageForm').addEventListener('submit',safe(async event=>{
     event.preventDefault();
     await api('/api/ops/team/messages',json('POST',{
       recipientId:Number($('teamRecipient').value),body:$('teamBody').value
     }));
     $('teamBody').value='';await loadTeam();status('Message sent.');
   }));
   void loadTeam().catch(error=>status(error.message,true));
   // Keep incoming messages and office announcements up to date without
   // replacing the message compose form or interrupting typing.
   window.setInterval(()=>{
     if(!document.hidden)void loadTeam().catch(()=>{});
   },15000);
   document.addEventListener('visibilitychange',()=>{
     if(!document.hidden)void loadTeam().catch(()=>{});
   });
 }
 async function loadWorkforce(){
   workforceData=await api('/api/ops/workforce');
   const scheduleHost=$('workSchedules');scheduleHost.replaceChildren();
   if(!wf?.schedules.length)scheduleHost.append(el('p','op-muted','No scheduled shifts yet.'));
   for(const shift of (wf?.schedules||[])){
     const item=card(shift.employee||'Scheduled shift',
       date(shift.startAt)+' → '+date(shift.endAt),shift.notes);
     if(user.role==='admin'){
       item.append(button('Remove schedule',safe(async()=>{
         if(!confirm('Remove this scheduled shift?'))return;
         await api('/api/ops/workforce/schedules/'+encodeURIComponent(shift.id),{method:'DELETE'});
         await refreshWf();status('Scheduled shift removed.');
       }),'op-remove'));
     }
     scheduleHost.append(item);
   }
   const sheet=$('workTimesheets');sheet.replaceChildren();
   if(!workforceData.timesheets.length)sheet.append(el('p','op-muted','No recorded shifts.'));
   for(const shift of workforceData.timesheets.slice(0,40)){
     const duration=shift.endedAt?((shift.endedAt-shift.startedAt)/3600000).toFixed(2)+' hours':'Open shift';
     sheet.append(card(shift.employee,date(shift.startedAt)+' → '+(shift.endedAt?date(shift.endedAt):'Active'),duration));
   }
   const select=$('workShift'),prior=select.value;
   select.replaceChildren();
   const empty=el('option','', 'Select your completed shift');empty.value='';select.append(empty);
   for(const shift of workforceData.timesheets.filter(x=>x.userId===user.id&&x.endedAt)){
     const opt=el('option','',date(shift.startedAt));opt.value=String(shift.id);
     opt.dataset.start=String(shift.startedAt);opt.dataset.end=String(shift.endedAt);
     select.append(opt);
   }
   select.value=prior||'';
   const requests=$('workCorrections');requests.replaceChildren();
   if(!workforceData.corrections.length)requests.append(el('p','op-muted','No correction requests.'));
   for(const request of workforceData.corrections){
     const item=card(request.employee+' · '+request.status,
       date(request.proposedStart)+' → '+date(request.proposedEnd),
       request.reason+(request.reviewNote?' · '+request.reviewNote:''));
     if(user.role==='admin'&&request.status==='pending'){
       const decisions=el('div','op-form-actions');
       for(const state of ['approved','rejected']){
         decisions.append(button(state==='approved'?'Approve':'Reject',safe(async()=>{
           await api('/api/ops/workforce/corrections/'+encodeURIComponent(request.id),
             json('PATCH',{status:state,note:'Reviewed by office administrator'}));
           await loadWorkforce();status('Correction '+state+'. Original timestamps remain unchanged.');
         }),state==='approved'?'op-button':'op-remove'));
       }
       item.append(decisions);
     }
     requests.append(item);
   }
 }
 async function loadStaff(){
   const data=await api('/api/ops/workforce/overview');
   const select=$('workEmployee');select.replaceChildren();
   for(const person of data.roster){
     const option=el('option','',person.name+' ('+person.role+')');
     option.value=String(person.id);select.append(option);
   }
 }
 const wfLabels={working:'Working',break:'On break',meeting:'In meeting',system_issues:'System issues'};
 const wfTime=ms=>{const n=Math.max(0,Math.floor((Number(ms)||0)/1000));return Math.floor(n/3600)+'h '+String(Math.floor(n%3600/60)).padStart(2,'0')+'m';};
 function wfTick(){if(!wf)return;const a=wf.own;$('wfElapsed').textContent=a?wfTime(Date.now()+wfSkew-a.startedAt):'—';}
 function wfControls(){const a=wf?.own;for(const b of document.querySelectorAll('[data-shift]'))b.disabled=wfBusy||!wf||(!a&&b.dataset.shift!=='start_shift')||(a&&((b.dataset.shift==='start_shift'&&a.status==='working')||b.dataset.shift===a.status));}
 function renderWf(){$('wfSnapshot').textContent='Last confirmed: '+new Date(wf.serverTime).toLocaleTimeString();const a=wf.own;$('wfCurrent').textContent=a?(wfLabels[a.status]||a.status)+' · Since '+date(a.startedAt):'Not clocked in';wfTick();wfControls();
   const host=$('wfMetrics');host.replaceChildren();for(const [k,label] of [['elapsed','Recorded elapsed'],['working','Working'],['break','Break'],['meeting','Meetings'],['system_issues','System issues'],['unknown','Unknown']]){const c=el('div','wf-metric');c.append(el('small','',label),el('strong','',wfTime(wf.totals[k])));host.append(c);}
   $('wfTeam').hidden=!wf.canManage;const people=$('wfPeople');people.replaceChildren();if(wf.canManage){const map=new Map(wf.active.map(a=>[a.userId,a]));for(const person of wf.roster){const row=el('div','wf-person'),active=map.get(person.id);row.append(el('strong','',person.name),el('span','',active?(wfLabels[active.status]||active.status):'Not clocked in'));people.append(row);}}
   const rows=$('wfRows');rows.replaceChildren();if(!wf.rows.length){rows.append(el('p','op-muted','No recorded attendance in this period.'));return;}const table=el('table'),head=el('thead'),tr=el('tr');for(const name of ['Employee','Clock in (local)','Clock out (local)','Elapsed in range','Working','Break','Meeting','Issues','Unknown']){const th=el('th','',name);th.scope='col';tr.append(th);}head.append(tr);table.append(head);const body=el('tbody');for(const shift of wf.rows){const row=el('tr');for(const value of [shift.employee,date(shift.startedAt),shift.endedAt?date(shift.endedAt):'Open',...['elapsed','working','break','meeting','system_issues','unknown'].map(k=>wfTime(shift[k]))])row.append(el('td','',value));body.append(row);}table.append(body);rows.append(table);
 }
 async function loadWf(){const token=++wfEpoch,query=new URLSearchParams({from:$('wfFrom').value,to:$('wfTo').value});const data=await api('/api/ops/workforce/overview?'+query,{cache:'no-store'});if(token!==wfEpoch)return;wf=data;wfSkew=data.serverTime-Date.now();renderWf();}
 async function refreshWf(){await loadWf();await loadWorkforce();}
 function workforce(){
   const today=new Date();$('wfFrom').value=new Date(+today-6*86400000).toISOString().slice(0,10);$('wfTo').value=new Date(+today+7*86400000).toISOString().slice(0,10);
   $('wfApply').onclick=safe(refreshWf);$('wfRefresh').onclick=safe(refreshWf);
   for(const b of document.querySelectorAll('[data-shift]'))b.onclick=safe(async()=>{if(wfBusy)return;if(b.dataset.shift==='end_shift'&&!confirm('Clock out of your attendance shift?'))return;wfBusy=true;wfControls();try{await api('/api/workspace/shift',json('POST',{action:b.dataset.shift}));await refreshWf();status('Attendance updated.');}finally{wfBusy=false;wfControls();}});
   setInterval(wfTick,1000);
   let wfPolling=false;setInterval(async()=>{if(document.hidden||wfBusy||wfPolling||!wf)return;wfPolling=true;try{await loadWf();}catch{ /* keep last confirmed snapshot; manual refresh reports failures */ }finally{wfPolling=false;}},15000);
   if(user.role==='admin'){
     $('workScheduleForm').hidden=false;
     $('workExport').hidden=false;
     void loadStaff().catch(error=>status(error.message,true));
   }
   $('workScheduleForm').addEventListener('submit',safe(async event=>{
     event.preventDefault();
     await api('/api/ops/workforce/schedules',json('POST',{
       userId:Number($('workEmployee').value),startAt:new Date($('workStart').value).toISOString(),
       endAt:new Date($('workEnd').value).toISOString(),notes:$('workNotes').value
     }));
     event.target.reset();await refreshWf();status('Shift scheduled and employee notified.');
   }));
   $('workShift').addEventListener('change',()=>{
     const o=$('workShift').selectedOptions[0];
     if(o?.dataset.start){$('workFixStart').value=local(Number(o.dataset.start));$('workFixEnd').value=local(Number(o.dataset.end));}
   });
   $('workCorrectionForm').addEventListener('submit',safe(async event=>{
     event.preventDefault();
     await api('/api/ops/workforce/corrections',json('POST',{
       shiftId:Number($('workShift').value),startAt:new Date($('workFixStart').value).toISOString(),
       endAt:new Date($('workFixEnd').value).toISOString(),reason:$('workReason').value
     }));
     event.target.reset();await loadWorkforce();status('Correction request submitted for administrative review.');
   }));
   void refreshWf().catch(error=>status(error.message,true));
 }
 async function boot(){
   try{
     const response=await api('/api/auth/me');
     user=response.user;if(!user||!user.office)throw Error('Sign in with an office account');
     if(page==='builder'){
       if(user.role!=='admin')throw Error('Only office administrators can configure workflows');
       builder();
     }else if(page==='runner'){
       if(!['agent','admin'].includes(user.role))throw Error('Agent workspace required');
       runner();
     }else if(page==='team')team();
     else if(page==='workforce')workforce();
   }catch(error){status(error.message,true);}
 }
 void boot();
})();