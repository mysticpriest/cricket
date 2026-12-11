'use strict';
// Shared projections must check the same entitlement as their source.
// Request-local cache only; never retain access decisions across requests.
const modules=require('./modules');
const STAFF=['agent','qc','admin'],OPERATORS=['agent','admin'];
const NAV=[
 ['Cricket Workspace','workspace.html',null,STAFF],
 ['Overview','index.html',null,STAFF],
 ['Cricket Spotlight','spotlight.html',null,STAFF],
 ['Notification Center','notifications.html',null,STAFF],
 ['Account security','identity.html',null,STAFF],
 ['Analytics','analytics.html','analytics',STAFF],
 ['Inbound','inbound.html','workflow_builder',OPERATORS,'neutrauma'],
 ['Outbound','outbound.html','workflow_builder',OPERATORS,'neutrauma'],
 ['Office workflows','office-workflow.html','workflow_builder',OPERATORS,'starter'],
 ['Guided workflows','workflow-runner.html','workflow_builder',OPERATORS],
 ['Workflow Builder','workflow-builder.html','workflow_builder',['admin']],
 ['Staff accounts','staff.html','staff_accounts',['admin']],
 ['Live Operations','operations.html','workforce',['admin']],
 ['Case archive','cases.html','case_management',['admin']],
 ['Quality Control','qc.html','quality_control',['admin','qc']],
 ['Quality feedback','coaching.html','quality_control',STAFF],
 ['Cricket Teams','team-hub.html','team_hub',STAFF],
 ['Workforce calendar','workforce.html','workforce',STAFF],
 ['Cricket CRM','crm.html','clover_crm',OPERATORS],
 ['Cricket Flow','flow.html','clover_crm',OPERATORS],
 ['Client access','client-access.html','clover_crm',['admin']],
 ['Shift Tracker','shift-tracker.html','clover_crm',OPERATORS],
 ['Live call operations','call-operations.html','clover_crm',['admin']],
 ['Office setup','onboarding.html',null,['admin']],
 ['Organization Studio','organization-studio.html',null,['admin']],
 ['Cricket Automate','automate.html','todo',['admin']],
 ['My modules','subscription.html',null,['admin']],
 ['Integrations','integrations.html',null,['admin']],
 ['Cricket Connect','connect.html','communications',STAFF],
 ['Cricket Lists','lists.html','lists',STAFF],
 ['Cricket Cloud','cloud.html','cloud',STAFF],
 ['Cricket Docs','docs.html','cloud',STAFF],
 ['Cricket Forms','forms.html','communities',STAFF],
 ['Cricket To-Do','todo.html','todo',STAFF],
 ['Cricket Calendar','calendar.html','calendar',STAFF],
 ['Cricket Knowledge','knowledge.html','communities',STAFF],
 ['Cricket Communities','communities.html','communities',STAFF]
];
const NOTICES=[
 ['reminder','index.html',[]],
 ['qc','index.html',['case_management','quality_control']],
 ['announcement','team-hub.html',['team_hub']],
 ['message','team-hub.html',['team_hub']],
 ['schedule','workforce.html',['workforce']],
 ['correction','workforce.html',['workforce']]
];
const DIVISIONS=Object.freeze({overview:null,inbound:'workflow_builder',outbound:'workflow_builder',cases:'case_management',qc:'quality_control',staff:'staff_accounts',operations:'workforce',analytics:'analytics'});
function policy(db,user){
 const employee=!!user?.office?.id&&STAFF.includes(user.role),cache=new Map();
 const has=key=>{if(!employee)return false;if(key===null)return true;if(!cache.has(key))cache.set(key,modules.hasForUser(db,user,key));return cache.get(key);};
 const navigation=()=>NAV.filter(([,href,key,roles,template])=>employee&&roles.includes(user.role)&&(!template||template===user.office.workflowTemplate)&&has(key)&&(href!=='coaching.html'||has('case_management'))).map(([title,href])=>({title,href,type:'page'}));
 const notices=()=>NOTICES.filter(([, ,keys])=>employee&&keys.every(has));
 const notice=(type,href)=>notices().some(([t,h])=>t===type&&h===href);
 const noticeWhere=()=>{const rows=notices();return {sql:rows.length?'('+rows.map(()=>'(type=? AND href=?)').join(' OR ')+')':'1=0',args:rows.flatMap(([t,h])=>[t,h])};};
 const division=key=>Object.hasOwn(DIVISIONS,key)&&has(DIVISIONS[key]);
 return {has,navigation,notice,noticeWhere,division};
}
function redactPresence(row,access){return access.division(row.division)?row:{...row,division:'overview',route:'',step:'',stage:'idle',routeStartedAt:null};}
module.exports={policy,redactPresence};
