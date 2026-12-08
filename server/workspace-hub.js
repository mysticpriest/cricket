'use strict';
const access=require('./access'),home=require('./workspace-home'),ops=require('./operations-suite');
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const TYPES=['page','task','workbook','file','event','contact','workflow','case','reminder','knowledge','document','form'];
const NOTICE_TYPES=['reminder','qc','announcement','message','schedule','correction'];
function scope(u){if(!u)fail(401,'Sign in required');if(!u.office?.id||!['agent','qc','admin'].includes(u.role))fail(403,'Employee account required');return u.office.id;}
function literal(q){return '%'+q.toLowerCase().replace(/[!%_]/g,x=>'!'+x)+'%';}
function search(db,u,params){
 const office=scope(u),policy=access.policy(db,u),q=(params.get('q')||'').trim(),kind=params.get('type')||'all';
 if(q.length>80||!['all',...TYPES].includes(kind))fail(400,'Invalid search query or category');
 if(q.length<2)return {groups:[],total:0};
 const pattern=literal(q),groups=[],wanted=k=>kind==='all'||kind===k,add=(type,label,rows)=>{if(rows.length)groups.push({type,label,limited:rows.length>8,results:rows.slice(0,8)});};
 const run=(sql,args,href,detail)=>db.prepare(sql).all(...args).map(r=>({title:r.title,href:typeof href==='function'?href(r):href,detail:typeof detail==='function'?detail(r):detail}));
 if(wanted('page'))add('page','Applications',home.navigation(db,u).apps.filter(x=>(x.title+' '+(x.description||'')).toLowerCase().includes(q.toLowerCase())).map(x=>({title:x.title,href:x.href,detail:x.group})));
 if(wanted('document')&&policy.has('cloud'))add('document','Documents',require('./docs').search(db,u,pattern).map(r=>({title:r.title,href:'docs.html?id='+encodeURIComponent(r.id),detail:r.shared?'Shared document':'Private document'})));
 if(wanted('form')&&policy.has('communities'))add('form','Published forms',require('./forms').search(db,u,pattern).map(r=>({title:r.title,detail:'Internal form',href:'forms.html?id='+encodeURIComponent(r.id)})));
 if(wanted('knowledge')&&policy.has('communities'))add('knowledge','Knowledge articles',require('./knowledge').search(db,u,pattern).map(r=>({title:r.title,detail:r.category,href:'knowledge.html?id='+encodeURIComponent(r.id)})));
 if(wanted('task')&&policy.has('todo'))add('task','Tasks',run("SELECT title FROM cricket_tasks WHERE office_id=? AND (creator_id=? OR assignee_id=?) AND archived_at IS NULL AND LOWER(title) LIKE ? ESCAPE '!' ORDER BY updated_at DESC,id LIMIT 9",[office,u.id,u.id,pattern],'todo.html','Focus · open app to find task'));
 if(wanted('workbook')&&policy.has('lists'))add('workbook','Workbooks',run("SELECT id,title FROM cricket_workbooks WHERE office_id=? AND owner_id=? AND archived_at IS NULL AND LOWER(title) LIKE ? ESCAPE '!' ORDER BY updated_at DESC,id LIMIT 9",[office,u.id,pattern],r=>'lists.html?id='+encodeURIComponent(r.id),'Private workbook'));
 if(wanted('file')&&policy.has('cloud'))add('file','Files and folders',run("SELECT i.name AS title,i.kind FROM cloud_items i WHERE i.office_id=? AND i.trashed_at IS NULL AND (i.owner_id=? OR (i.kind='file' AND EXISTS(SELECT 1 FROM cloud_shares s WHERE s.office_id=i.office_id AND s.item_id=i.id AND s.recipient_id=?))) AND LOWER(i.name) LIKE ? ESCAPE '!' ORDER BY i.updated_at DESC,i.id LIMIT 9",[office,u.id,u.id,pattern],'cloud.html',r=>r.kind==='folder'?'Cloud folder':'Cloud file'));
 if(wanted('event')&&policy.has('calendar'))add('event','Calendar events',run("SELECT e.title,e.start_at FROM cricket_calendar_events e WHERE e.office_id=? AND e.cancelled_at IS NULL AND (e.owner_id=? OR e.visibility='office' OR (e.visibility='invited' AND EXISTS(SELECT 1 FROM cricket_calendar_guests g WHERE g.office_id=e.office_id AND g.event_id=e.id AND g.user_id=?))) AND LOWER(e.title) LIKE ? ESCAPE '!' ORDER BY e.start_at DESC,e.id LIMIT 9",[office,u.id,u.id,pattern],'calendar.html',r=>'Starts '+r.start_at.slice(0,10)));
 if(wanted('contact')&&['agent','admin'].includes(u.role)&&policy.has('clover_crm'))add('contact','CRM contacts',run("SELECT company AS title,stage FROM clover_crm_leads WHERE office_id=? AND (LOWER(company) LIKE ? ESCAPE '!' OR LOWER(contact) LIKE ? ESCAPE '!') ORDER BY updated_at DESC,id LIMIT 9",[office,pattern,pattern],'crm.html',r=>'CRM · '+r.stage));
 if(wanted('workflow')&&['agent','admin'].includes(u.role)&&policy.has('workflow_builder'))add('workflow','Published workflows',run("SELECT id,title FROM ops_workflows WHERE office_id=? AND status='published' AND LOWER(title) LIKE ? ESCAPE '!' ORDER BY updated_at DESC,id LIMIT 9",[office,pattern],r=>'workflow-runner.html?id='+encodeURIComponent(r.id),'Published procedure'));
 if(wanted('case')&&['admin','qc'].includes(u.role)&&policy.has('case_management')&&(u.role==='admin'||policy.has('quality_control')))add('case','Case references',run("SELECT case_id AS title FROM cases WHERE office_id=? AND deleted_at IS NULL AND LOWER(case_id) LIKE ? ESCAPE '!' ORDER BY created_at DESC,id LIMIT 9",[office,pattern],u.role==='admin'?'cases.html':'qc.html','Case reference only'));
 if(wanted('reminder'))add('reminder','Personal reminders',run("SELECT title FROM workspace_reminders WHERE office_id=? AND user_id=? AND done=0 AND LOWER(title) LIKE ? ESCAPE '!' ORDER BY updated_at DESC,id LIMIT 9",[office,u.id,pattern],'index.html','Personal reminder'));
 return {groups,total:groups.reduce((n,g)=>n+g.results.length,0)};
}
function inbox(db,u,params){
 const office=scope(u),policy=access.policy(db,u),state=params.get('state')||'all',type=params.get('type')||'all';
 if(!['all','unread','read'].includes(state)||!['all',...NOTICE_TYPES].includes(type))fail(400,'Invalid inbox filter');
 // The existing deduplicated reminder/schedule generator is shared with the legacy inbox.
 ops.automaticNotifications(db,u,policy);
 const filter=policy.noticeWhere(),where='office_id=? AND user_id=? AND '+filter.sql,args=[office,u.id,...filter.args];
 const rows=db.prepare('SELECT id,type,title,body,href,read_at AS readAt,created_at AS createdAt FROM ops_notifications WHERE '+where+(state==='all'?'':state==='unread'?' AND read_at IS NULL':' AND read_at IS NOT NULL')+(type==='all'?'':' AND type=?')+' ORDER BY created_at DESC,id DESC LIMIT 81').all(...args,...(type==='all'?[]:[type]));
 const unread=db.prepare('SELECT COUNT(*) AS n FROM ops_notifications WHERE '+where+' AND read_at IS NULL').get(...args).n;
 const actions=[],today=new Date().toISOString().slice(0,10),count=(sql,...a)=>db.prepare(sql).get(...a).n;
 if(policy.has('todo'))actions.push({title:'Due or overdue tasks',href:'todo.html',count:count("SELECT COUNT(*) AS n FROM cricket_tasks WHERE office_id=? AND assignee_id=? AND archived_at IS NULL AND status<>'done' AND due_date<=?",office,u.id,today)});
 if(policy.has('calendar'))actions.push({title:'Pending upcoming invitations',href:'calendar.html',count:count("SELECT COUNT(*) AS n FROM cricket_calendar_guests g JOIN cricket_calendar_events e ON e.id=g.event_id AND e.office_id=g.office_id WHERE g.office_id=? AND g.user_id=? AND g.response='pending' AND e.cancelled_at IS NULL AND e.visibility IN ('invited','office') AND e.end_at>?",office,u.id,today)});
 if(policy.has('quality_control')&&policy.has('case_management')){
 const base=" FROM reviews r JOIN cases c ON c.id=r.case_id AND c.office_id=r.office_id LEFT JOIN qc_coaching k ON k.review_id=r.id AND k.office_id=r.office_id WHERE r.office_id=? AND c.agent_id=? AND c.deleted_at IS NULL";
 actions.push({title:'Unacknowledged evaluations',href:'coaching.html',count:count('SELECT COUNT(*) AS n'+base+' AND k.acknowledged_at IS NULL',office,u.id)});
 actions.push({title:'Open coaching plans',href:'coaching.html',count:count('SELECT COUNT(*) AS n'+base+" AND k.status='open'",office,u.id)});
 }
 if(policy.has('communities'))actions.push({title:'Available forms not yet submitted',href:'forms.html',count:require('./forms').pendingCount(db,u)});
 if(policy.has('communications'))actions.push({title:'Unread Connect messages',href:'connect.html',count:count("SELECT COUNT(*) AS n FROM connect_messages m JOIN users u ON u.id=m.sender_id AND u.office_id=m.office_id LEFT JOIN connect_read_receipts r ON r.message_id=m.id AND r.office_id=m.office_id AND r.recipient_id=m.recipient_id WHERE m.office_id=? AND m.recipient_id=? AND r.message_id IS NULL",office,u.id)});
 return {notifications:rows.slice(0,80),limited:rows.length>80,unread,actions,today};
}
function mark(db,u,b){
 const office=scope(u);
 if(!Array.isArray(b?.ids)||!b.ids.length||b.ids.length>80||new Set(b.ids).size!==b.ids.length||!b.ids.every(x=>typeof x==='string'&&UUID.test(x))||typeof b.read!=='boolean')fail(400,'Choose 1–80 unique notification references and a read state');
 db.exec('BEGIN IMMEDIATE');try{const filter=access.policy(db,u).noticeWhere(),get=db.prepare('SELECT id FROM ops_notifications WHERE office_id=? AND user_id=? AND id=? AND '+filter.sql),update=db.prepare('UPDATE ops_notifications SET read_at=? WHERE office_id=? AND user_id=? AND id=?'),stamp=b.read?new Date().toISOString():null;for(const id of b.ids)if(!get.get(office,u.id,id,...filter.args))fail(404,'Notification unavailable');for(const id of b.ids)update.run(stamp,office,u.id,id);db.exec('COMMIT');return {updated:b.ids.length};}catch(e){db.exec('ROLLBACK');throw e;}
}
async function route({p,req,res,user,db,url,send,readBody}){scope(user);if(p==='/api/workspace/spotlight'&&req.method==='GET')return send(res,200,search(db,user,url.searchParams));if(p==='/api/workspace/inbox'&&req.method==='GET')return send(res,200,inbox(db,user,url.searchParams));if(p==='/api/workspace/inbox/read'&&req.method==='POST')return send(res,200,mark(db,user,await readBody(req)));fail(405,'Workspace tool endpoint unavailable');}
module.exports={literal,search,inbox,mark,route};
