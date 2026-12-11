'use strict';
const access=require('./access'),studio=require('./workspace-studio');
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const META=Object.freeze({
 'workspace.html':['Workspace','home','Your unified app directory and daily priorities.'],
 'index.html':['Workspace','dashboard','Your existing customizable operations dashboard.'],
 'spotlight.html':['Workspace','dashboard','Find authorized records and applications.'],
 'notifications.html':['Workspace','chat','Unread notices and outstanding actions.'],
 'automate.html':['Administration','workflow','Build and run reusable task automations.'],
 'onboarding.html':['Administration','settings','Complete your office setup checklist.'],
 'organization-studio.html':['Administration','settings','Customize workspace appearance and recommended applications.'],
 'identity.html':['Administration','shield','Manage your password and sign-in sessions.'],
 'lists.html':['Office','table','Create workbooks, calculate and import data.'],
 'cloud.html':['Office','cloud','Limited file storage and sharing preview.'],
 'docs.html':['Office','table','Write, format and share documents; revisit saved versions.'],
 'forms.html':['Office','check','Create internal surveys and submit structured feedback.'],
 'team-hub.html':['Office','people','Channels and team discussions.'],
 'connect.html':['Office','chat','Direct messaging and communication.'],
 'todo.html':['Office','check','Tasks, deadlines and personal focus.'],
 'calendar.html':['Office','calendar','Plan meetings, repeat events and manage invitations.'],
 'knowledge.html':['Office','table','Published internal policies, training and procedures.'],
 'communities.html':['Office','people','Share knowledge and ideas.'],
 'crm.html':['Operations','contact','Contacts, prospects and campaigns.'],
 'flow.html':['Operations','phone','Manage your calling queue and follow-ups.'],
 'workforce.html':['Operations','clock','Attendance and schedules.'],
 'workflow-runner.html':['Operations','workflow','Follow guided business procedures.'],
 'workflow-builder.html':['Operations','workflow','Build, test and publish workflows.'],
 'qc.html':['Operations','shield','Review cases and manage scorecards.'],
 'coaching.html':['Operations','check','Evaluation feedback and coaching plans.'],
 'analytics.html':['Operations','chart','Business metrics and monthly objectives.'],
 'client-access.html':['Operations','contact','Manage campaign client access.'],
 'shift-tracker.html':['Operations','clock','Track your calling shifts.'],
 'call-operations.html':['Operations','phone','Monitor call operations.'],
 'operations.html':['Operations','dashboard','Monitor authorized workforce activity.'],
 'cases.html':['Operations','table','Review saved case records.'],
 'inbound.html':['Operations','phone','Open your configured inbound procedure.'],
 'outbound.html':['Operations','phone','Open your configured outbound procedure.'],
 'office-workflow.html':['Operations','workflow','Open your organization procedures.'],
 'staff.html':['Administration','people','Manage employee accounts.'],
 'subscription.html':['Administration','settings','Review enabled apps and seat allocation.'],
 'integrations.html':['Administration','settings','Manage available integration settings.']
});
function setup(db){studio.setup(db);db.exec("CREATE TABLE IF NOT EXISTS cricket_home_preferences(office_id INTEGER NOT NULL REFERENCES offices(id) ON DELETE CASCADE,user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,revision INTEGER NOT NULL,preferences_json TEXT NOT NULL,updated_at TEXT NOT NULL,PRIMARY KEY(office_id,user_id))");}
function scope(u){if(!u)fail(401,'Sign in required');if(!u.office?.id||!['agent','qc','admin'].includes(u.role))fail(403,'Employee account required');return u.office.id;}
function apps(policy){return policy.navigation().filter(x=>Object.hasOwn(META,x.href)&&x.href!=='workspace.html').map(x=>{const [group,icon,description]=META[x.href];return {...x,group,icon,description};});}
function prefs(db,u){const row=db.prepare('SELECT revision,preferences_json FROM cricket_home_preferences WHERE office_id=? AND user_id=?').get(scope(u),u.id);return row?{revision:row.revision,...JSON.parse(row.preferences_json)}:{revision:0,pinned:[],density:'comfortable'};}
function validate(b,allowed){if(!Number.isSafeInteger(b?.revision)||b.revision<0||!Array.isArray(b.pinned)||b.pinned.length>12||new Set(b.pinned).size!==b.pinned.length||!b.pinned.every(x=>typeof x==='string'&&allowed.has(x))||!['comfortable','compact'].includes(b.density))fail(400,'Invalid or unavailable workspace preference');return {pinned:b.pinned,density:b.density};}
const PLATFORM_APPS=[
 {title:'Platform Console',href:'platform.html',group:'Administration',icon:'dashboard',description:'Manage organizations and platform settings.'},
 {title:'System health',href:'diagnostics.html',group:'Administration',icon:'chart',description:'Current service diagnostics.'},
 {title:'Account security',href:'identity.html',group:'Administration',icon:'shield',description:'Manage password and sessions.'},
 {title:'Integrations',href:'integrations.html',group:'Administration',icon:'settings',description:'Platform integrations.'},
 {title:'Customer administration',href:'customer-admin.html',group:'Administration',icon:'contact',description:'Registration requests.'},
 {title:'Privacy requests',href:'privacy-admin.html',group:'Administration',icon:'shield',description:'Manage privacy requests.'},
 {title:'Billing administration',href:'billing-admin.html',group:'Administration',icon:'table',description:'Manual billing preview.'}
];
function navigation(db,u){
 if(!u)fail(401,'Sign in required');
 if(u.role==='platform_admin')return {apps:PLATFORM_APPS,pinned:[],identity:{role:u.role,id:u.id,officeId:null}};
 scope(u);const available=[{title:'Cricket Workspace',href:'workspace.html',group:'Workspace',icon:'home',description:'Unified workspace home.'},...apps(access.policy(db,u))],allowed=new Set(available.map(a=>a.href));return {apps:available,pinned:prefs(db,u).pinned.filter(x=>allowed.has(x)),identity:{role:u.role,id:u.id,officeId:u.office.id},branding:studio.projection(db,u,available)};
}
function view(db,u){const office=scope(u),policy=access.policy(db,u),available=apps(policy),saved=prefs(db,u),allowed=new Set(available.map(x=>x.href));const day=new Date().toISOString().slice(0,10);
 const reminders=db.prepare("SELECT id,title,due_at AS dueAt FROM workspace_reminders WHERE office_id=? AND user_id=? AND done=0 ORDER BY CASE WHEN due_at IS NULL THEN 1 ELSE 0 END,due_at,id LIMIT 5").all(office,u.id);
 const tasks=policy.has('todo')?{count:db.prepare("SELECT COUNT(*) AS n FROM cricket_tasks WHERE office_id=? AND assignee_id=? AND archived_at IS NULL AND status<>'done'").get(office,u.id).n,due:db.prepare("SELECT COUNT(*) AS n FROM cricket_tasks WHERE office_id=? AND assignee_id=? AND archived_at IS NULL AND status<>'done' AND due_date<=?").get(office,u.id,day).n,items:db.prepare("SELECT id,title,due_date AS dueDate,priority FROM cricket_tasks WHERE office_id=? AND assignee_id=? AND archived_at IS NULL AND status<>'done' ORDER BY CASE WHEN due_date IS NULL THEN 1 ELSE 0 END,due_date,id LIMIT 5").all(office,u.id)}:null;
 const filter=policy.noticeWhere(),unread=db.prepare("SELECT COUNT(*) AS n FROM ops_notifications WHERE office_id=? AND user_id=? AND read_at IS NULL AND "+filter.sql).get(office,u.id,...filter.args).n;
 return {user:{name:u.displayName,role:u.role,office:u.office.name},apps:available,preferences:{...saved,pinned:saved.pinned.filter(x=>allowed.has(x))},today:day,tasks,reminders,unread,branding:studio.projection(db,u,available),layout:studio.layout(db,u)};
}
function save(db,u,b){const office=scope(u);db.exec('BEGIN IMMEDIATE');try{const value=validate(b,new Set(apps(access.policy(db,u)).map(x=>x.href))),old=prefs(db,u);if(old.revision!==b.revision)fail(409,'Workspace preferences changed. Refresh and try again.');db.prepare('INSERT INTO cricket_home_preferences(office_id,user_id,revision,preferences_json,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(office_id,user_id) DO UPDATE SET revision=excluded.revision,preferences_json=excluded.preferences_json,updated_at=excluded.updated_at').run(office,u.id,old.revision+1,JSON.stringify(value),new Date().toISOString());db.exec('COMMIT');return {revision:old.revision+1,...value};}catch(e){db.exec('ROLLBACK');throw e;}}
async function route({req,res,user,db,send,readBody}){scope(user);if(req.method==='GET')return send(res,200,view(db,user));if(req.method==='PUT')return send(res,200,{preferences:save(db,user,await readBody(req))});fail(405,'Workspace endpoint unavailable');}
module.exports={setup,apps,validate,view,save,route,navigation,available:(db,u)=>apps(access.policy(db,u))};
