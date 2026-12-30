'use strict';
const {randomUUID}=require('node:crypto');
const outreach=require('./crm-outreach');
const directory=require('./crm-directory');
const appointments=require('./crm-appointments');
const salesLists=require('./crm-sales-lists');
const quo=require('./crm-quo');
const phoneQueue=require('./crm-phone-queue');
const STAGES=['New','Contacted','Qualified','Meeting booked','Proposal','Won','Lost'];
const OUTCOMES=['No answer','Conversation','Qualified','Meeting booked','Not interested','Do not contact'];
function fail(status,message){throw Object.assign(Error(message),{status});}
function staff(user){if(!user)fail(401,'Sign in required');if(!user.office?.id||!['agent','admin'].includes(user.role))fail(403,'CRM staff access required');return user.office.id;}
function str(v,max,required=false){if(typeof v!=='string'||v.trim().length>max||(required&&!v.trim()))fail(400,'Invalid CRM field');return v.trim();}
function payload(b){if(!b||typeof b!=='object'||Array.isArray(b))fail(400,'Invalid record');const stage=str(b.stage,30,true);if(!STAGES.includes(stage))fail(400,'Invalid stage');return {company:str(b.company,160,true),contact:str(b.contact||'',160),email:str(b.email||'',254),phone:str(b.phone||'',50),campaign:str(b.campaign||'',120),stage,notes:str(b.notes||'',2000)};}
function setup(db){db.exec(`
CREATE TABLE IF NOT EXISTS clover_crm_leads(id TEXT PRIMARY KEY,office_id INTEGER NOT NULL REFERENCES offices(id),company TEXT NOT NULL,contact TEXT NOT NULL,email TEXT NOT NULL,phone TEXT NOT NULL,campaign TEXT NOT NULL,stage TEXT NOT NULL CHECK(stage IN ('New','Contacted','Qualified','Meeting booked','Proposal','Won','Lost')),notes TEXT NOT NULL,do_not_contact INTEGER NOT NULL DEFAULT 0 CHECK(do_not_contact IN (0,1)),created_by INTEGER NOT NULL REFERENCES users(id),created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_clover_crm_office ON clover_crm_leads(office_id,updated_at DESC);
CREATE TABLE IF NOT EXISTS clover_crm_activity(id TEXT PRIMARY KEY,office_id INTEGER NOT NULL REFERENCES offices(id),lead_id TEXT NOT NULL REFERENCES clover_crm_leads(id),actor_id INTEGER NOT NULL REFERENCES users(id),outcome TEXT NOT NULL,notes TEXT NOT NULL,created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_clover_crm_activity_office ON clover_crm_activity(office_id,lead_id,created_at DESC);

CREATE TABLE IF NOT EXISTS clover_crm_clients(
 id TEXT PRIMARY KEY, office_id INTEGER NOT NULL REFERENCES offices(id),
 name TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(office_id,id)
);
CREATE TABLE IF NOT EXISTS clover_crm_campaigns(
 id TEXT PRIMARY KEY, office_id INTEGER NOT NULL REFERENCES offices(id),
 client_id TEXT NOT NULL, name TEXT NOT NULL, monthly_target INTEGER NOT NULL CHECK(monthly_target BETWEEN 0 AND 100000),
 active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)), created_at TEXT NOT NULL,
 UNIQUE(office_id,id), FOREIGN KEY(office_id,client_id) REFERENCES clover_crm_clients(office_id,id)
);
CREATE INDEX IF NOT EXISTS idx_clover_crm_clients_office ON clover_crm_clients(office_id,name);
CREATE INDEX IF NOT EXISTS idx_clover_crm_campaigns_office ON clover_crm_campaigns(office_id,client_id);
`);
 // Existing records remain unassigned until explicitly linked. Never infer identity from a name.
 for(const table of ['clover_crm_leads','clover_crm_activity'])if(!db.prepare('PRAGMA table_info('+table+')').all().some(c=>c.name==='campaign_id'))db.exec('ALTER TABLE '+table+' ADD COLUMN campaign_id TEXT REFERENCES clover_crm_campaigns(id)');
 db.exec('CREATE INDEX IF NOT EXISTS idx_crm_lead_campaign ON clover_crm_leads(office_id,campaign_id); CREATE INDEX IF NOT EXISTS idx_crm_activity_campaign ON clover_crm_activity(office_id,campaign_id,created_at)');
 outreach.setup(db);directory.setup(db);appointments.setup(db);salesLists.setup(db);quo.setup(db);phoneQueue.preserveOptOuts(db);require('./crm-call-operations').setup(db);
}
function lead(db,office,id){const row=db.prepare('SELECT * FROM clover_crm_leads WHERE office_id=? AND id=?').get(office,id);if(!row)fail(404,'Lead not found');return row;}
function admin(user){if(user.role!=='admin')fail(403,'CRM administrator access required');}
function client(db,office,id){const row=db.prepare('SELECT * FROM clover_crm_clients WHERE office_id=? AND id=?').get(office,id);if(!row)fail(404,'Client not found');return row;}
function campaign(db,office,id){const row=db.prepare('SELECT * FROM clover_crm_campaigns WHERE office_id=? AND id=?').get(office,id);if(!row)fail(404,'Campaign not found');return row;}
function target(v){if(!Number.isInteger(v)||v<0||v>100000)fail(400,'Monthly target must be a whole number from 0 to 100000');return v;}
function assignment(db,office,b,existing=null){
 // Once assigned, a lead cannot be transferred: earlier client-specific activity must not move to another client.
 const requested=Object.hasOwn(b,'campaign_id')?str(b.campaign_id||'',36):existing?.campaign_id||'';
 if(existing?.campaign_id&&requested!==existing.campaign_id)fail(409,'Assigned prospects cannot be moved to another campaign');
 if(!requested)return null;
 const row=campaign(db,office,requested);
 if(!row.active&&existing?.campaign_id!==row.id)fail(409,'Campaign is archived');
 return row;
}
function clientRoutes({p,req,res,user,db,send,readBody,audit,office}){
 const verb=req.method;
 if(p==='/api/crm/clients'&&verb==='GET')return send(res,200,{clients:db.prepare('SELECT id,name,created_at,industry,website,contact,email,phone,notes FROM clover_crm_clients WHERE office_id=? ORDER BY name,id').all(office),canManage:user.role==='admin'});
 if(p==='/api/crm/campaigns'&&verb==='GET')return send(res,200,{campaigns:db.prepare('SELECT c.id,c.client_id,c.name,c.monthly_target,c.active,c.created_at,k.name AS client_name,(SELECT count(*) FROM clover_crm_leads l WHERE l.office_id=c.office_id AND l.campaign_id=c.id AND l.flow_removed_at IS NULL) AS prospect_count FROM clover_crm_campaigns c JOIN clover_crm_clients k ON k.id=c.client_id AND k.office_id=c.office_id WHERE c.office_id=? ORDER BY k.name,c.name,c.id').all(office)});
 if(p==='/api/crm/clients'&&verb==='POST'){admin(user);return readBody(req).then(b=>{const id=randomUUID(),name=str(b?.name,160,true),v=outreach.clientDetails(b);db.prepare('INSERT INTO clover_crm_clients(id,office_id,name,created_at,industry,website,contact,email,phone,notes) VALUES(?,?,?,?,?,?,?,?,?,?)').run(id,office,name,new Date().toISOString(),v.industry,v.website,v.contact,v.email,v.phone,v.notes);audit(null,user.id,'crm_client_created','Client '+id);return send(res,201,{client:client(db,office,id)});});}
 if(p==='/api/crm/campaigns'&&verb==='POST'){admin(user);return readBody(req).then(b=>{const c=client(db,office,str(b?.client_id,36,true)),id=randomUUID(),name=str(b?.name,120,true),t=target(b?.monthly_target);if(b.active!==undefined&&typeof b.active!=='boolean')fail(400,'Invalid active state');db.prepare('INSERT INTO clover_crm_campaigns(id,office_id,client_id,name,monthly_target,active,created_at) VALUES(?,?,?,?,?,?,?)').run(id,office,c.id,name,t,Number(b.active!==false),new Date().toISOString());audit(null,user.id,'crm_campaign_created','Campaign '+id);return send(res,201,{campaign:campaign(db,office,id)});});}
 const m=p.match(/^\/api\/crm\/(clients|campaigns)\/([a-f0-9-]{36})$/i);
 if(m&&verb==='PATCH'){admin(user);return readBody(req).then(b=>{
  if(m[1]==='clients'){const c=client(db,office,m[2]),v=outreach.clientDetails(b,c);db.prepare('UPDATE clover_crm_clients SET name=?,industry=?,website=?,contact=?,email=?,phone=?,notes=? WHERE office_id=? AND id=?').run(str(b?.name,160,true),v.industry,v.website,v.contact,v.email,v.phone,v.notes,office,c.id);audit(null,user.id,'crm_client_updated','Client '+c.id);return send(res,200,{client:client(db,office,c.id)});}
  const c=campaign(db,office,m[2]);if(b?.client_id!==undefined&&b.client_id!==c.client_id)fail(409,'Campaign client cannot be changed');if(typeof b?.active!=='boolean')fail(400,'Invalid active state');const name=str(b.name,120,true),t=target(b.monthly_target);
  db.exec('BEGIN IMMEDIATE');try{db.prepare('UPDATE clover_crm_campaigns SET name=?,monthly_target=?,active=? WHERE office_id=? AND id=?').run(name,t,Number(b.active),office,c.id);db.prepare('UPDATE clover_crm_leads SET campaign=? WHERE office_id=? AND campaign_id=?').run(name,office,c.id);db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}
  audit(null,user.id,'crm_campaign_updated','Campaign '+c.id);return send(res,200,{campaign:campaign(db,office,c.id)});
 });}
 fail(404,'CRM client route not found');
}
function route({p,req,res,url,user,db,send,readBody,audit}){
 const office=staff(user),verb=req.method;
 if(p==='/api/crm/exports/cloveros'&&verb==='GET')return require('./crm-cloveros-export').route({db,office,user,url,send,res});
 if(p==='/api/crm/flow/settings')return require('./crm-flow-settings').route({req,res,user,office,db,send,readBody,audit});
 if(p==='/api/crm/directory'||p.startsWith('/api/crm/directory/'))return directory.route({p,req,res,url,user,office,db,send,readBody,audit});
 if(p==='/api/crm/operations'||p.startsWith('/api/crm/operations/'))return require('./crm-call-operations').route({p,req,res,user,office,db,send,readBody,audit});
 if(p==='/api/crm/shifts'||p==='/api/crm/shifts/current'||p==='/api/crm/shifts/policy')return require('./crm-staff-shifts').route({p,req,res,user,office,db,send,readBody,audit});
 if(p.startsWith('/api/crm/quo/'))return quo.route({p,req,res,url,user,office,db,send,readBody,audit});
 if(p==='/api/crm/cleanup')return require('./crm-cleanup').route({req,res,url,user,office,db,send,readBody,audit});
 if(p==='/api/crm/lists'||p.startsWith('/api/crm/lists/'))return salesLists.route({p,req,res,url,user,office,db,send,readBody,audit});
 if(p==='/api/crm/appointments'||p.startsWith('/api/crm/appointments/')||p==='/api/crm/client-report'||p==='/api/crm/client-updates')return appointments.route({p,req,res,url,user,office,db,send,readBody,audit});
 if(['/api/crm/team','/api/crm/profile','/api/crm/report','/api/crm/outreach','/api/crm/followups'].includes(p))return outreach.route({p,req,res,url,user,office,db,send,readBody,audit});
 if(/^\/api\/crm\/(clients|campaigns)(?:\/|$)/.test(p))return clientRoutes({p,req,res,user,db,send,readBody,audit,office});
 if(p==='/api/crm/flow'&&verb==='GET')return require('./crm-flow').route({db,office,url,send,res});
 const flowDelete=p.match(/^\/api\/crm\/flow\/leads\/([a-f0-9-]{36})$/i);
 if(flowDelete&&verb==='DELETE')return readBody(req).then(body=>send(res,200,require('./crm-flow-delete').remove({db,office,id:flowDelete[1],user,body,audit})));
 const flowFollow=p.match(/^\/api\/crm\/flow\/leads\/([a-f0-9-]{36})\/followup$/i);if(flowFollow&&verb==='PATCH')return readBody(req).then(b=>{const l=lead(db,office,flowFollow[1]);if(l.flow_removed_at||l.do_not_contact||['Won','Lost'].includes(l.stage))fail(409,'Prospect is not eligible for follow-up');return require('./crm-flow').followup({db,office,lead:l,body:b,user,send,res,audit});});
 if(p==='/api/crm/leads'&&verb==='GET'){
  const params=url?.searchParams||new URLSearchParams(),hasPage=params.has('limit')||params.has('offset'),limit=Number(params.get('limit')||1000),offset=Number(params.get('offset')||0);
  if(!Number.isSafeInteger(limit)||limit<1||limit>1000||!Number.isSafeInteger(offset)||offset<0||offset>1000000)fail(400,'Invalid lead page');
  const result=require('./resource-cache').read(db,JSON.stringify(['crm-leads',office,limit,offset,hasPage]),['clover_crm_leads'],15000,()=>{
   const rows=db.prepare('SELECT * FROM clover_crm_leads WHERE office_id=? AND flow_removed_at IS NULL ORDER BY updated_at DESC,id LIMIT ? OFFSET ?').all(office,limit,offset);
   const counts=db.prepare('SELECT stage,COUNT(*) AS count FROM clover_crm_leads WHERE office_id=? AND flow_removed_at IS NULL GROUP BY stage').all(office);
   return {leads:rows,counts,stages:STAGES,...(hasPage?{offset,limit,total:counts.reduce((n,x)=>n+Number(x.count),0)}:{})};
  });return send(res,200,result);
 }
 if(p==='/api/crm/leads'&&verb==='POST')return readBody(req).then(b=>{const v=payload(b),d=outreach.leadDetails(db,office,b),c=assignment(db,office,b),id=randomUUID(),now=new Date().toISOString();db.prepare('INSERT INTO clover_crm_leads(id,office_id,company,contact,email,phone,campaign,stage,notes,created_by,created_at,updated_at,campaign_id,job_title,industry,website,region,tags,follow_up,owner_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(id,office,v.company,v.contact,v.email,v.phone,c?.name||v.campaign,v.stage,v.notes,user.id,now,now,c?.id||null,d.job_title,d.industry,d.website,d.region,d.tags,d.follow_up,d.owner_id);audit(null,user.id,'crm_lead_created','CRM record '+id);return send(res,201,{lead:lead(db,office,id)});});
 const stageRoute=p.match(/^\/api\/crm\/leads\/([a-f0-9-]{36})\/stage$/i);
 if(stageRoute&&verb==='PATCH')return readBody(req).then(b=>{
  if(!STAGES.includes(b?.stage)||!STAGES.includes(b?.expected_stage))fail(400,'Invalid pipeline stage');
  const id=stageRoute[1];let changed=false;
  db.exec('BEGIN IMMEDIATE');try{
   const fresh=lead(db,office,id);
   if(fresh.flow_removed_at)fail(409,'Prospect was deleted. Refresh the workspace.');
   if(fresh.stage!==b.expected_stage)fail(409,'Pipeline changed elsewhere. Refresh and try again.');
   if(fresh.stage!==b.stage){db.prepare('UPDATE clover_crm_leads SET stage=?,updated_at=? WHERE office_id=? AND id=?').run(b.stage,new Date().toISOString(),office,id);changed=true;}
   db.exec('COMMIT');
  }catch(e){db.exec('ROLLBACK');throw e;}
  if(changed)audit(null,user.id,'crm_pipeline_stage_changed','CRM record '+id+' / '+b.expected_stage+' → '+b.stage);
  return send(res,200,{lead:lead(db,office,id)});
 });
 const m=p.match(/^\/api\/crm\/leads\/([a-f0-9-]{36})(?:\/(activity))?$/i);
 if(m){const id=m[1],existing=lead(db,office,id);
  if(!m[2]&&verb==='GET')return send(res,200,{lead:existing});
  if(!m[2]&&verb==='PATCH')return readBody(req).then(b=>{db.exec('BEGIN IMMEDIATE');try{const fresh=lead(db,office,id);if(fresh.flow_removed_at)fail(409,'Prospect was deleted. Refresh the workspace.');const v=payload(b),d=outreach.leadDetails(db,office,b,fresh),c=assignment(db,office,b,fresh);if(fresh.do_not_contact){phoneQueue.suppress(db,office,fresh.phone);phoneQueue.suppress(db,office,v.phone);}db.prepare('UPDATE clover_crm_leads SET company=?,contact=?,email=?,phone=?,campaign=?,stage=?,notes=?,updated_at=?,campaign_id=?,job_title=?,industry=?,website=?,region=?,tags=?,follow_up=?,owner_id=? WHERE office_id=? AND id=?').run(v.company,v.contact,v.email,v.phone,c?.name||v.campaign,v.stage,v.notes,new Date().toISOString(),c?.id||null,d.job_title,d.industry,d.website,d.region,d.tags,d.follow_up,d.owner_id,office,id);audit(null,user.id,'crm_lead_updated','CRM record '+id);db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}return send(res,200,{lead:lead(db,office,id)});});
  if(m[2]&&verb==='GET')return send(res,200,{activity:db.prepare('SELECT outcome,notes,created_at,channel,direction,duration_seconds,source,actor_id FROM clover_crm_activity WHERE office_id=? AND lead_id=? ORDER BY created_at DESC LIMIT 100').all(office,id)});
  if(m[2]&&verb==='POST')return readBody(req).then(body=>{
   const v=outreach.activity(body),now=new Date().toISOString();let replay=false;
   db.exec('BEGIN IMMEDIATE');try{
    const fresh=lead(db,office,id);
    const prior=v.request_id?db.prepare('SELECT lead_id,channel,direction,outcome,duration_seconds,notes FROM clover_crm_activity WHERE office_id=? AND actor_id=? AND request_id=?').get(office,user.id,v.request_id):null;
    if(prior){if(prior.lead_id!==id||['channel','direction','outcome','duration_seconds','notes'].some(k=>prior[k]!==v[k]))fail(409,'Request ID already used for different activity');replay=true;}
    else{
     if(fresh.flow_removed_at&&v.outcome!=='Do not contact')fail(409,'Prospect was deleted. Refresh the workspace.');
     if(fresh.do_not_contact&&v.outcome!=='Do not contact')fail(409,'Lead is marked do not contact');
     if(fresh.campaign_id&&v.direction==='outbound'&&v.outcome!=='Do not contact'&&!campaign(db,office,fresh.campaign_id).active)fail(409,'Campaign is archived');
     const activityId=randomUUID();db.prepare('INSERT INTO clover_crm_activity(id,office_id,lead_id,actor_id,outcome,notes,created_at,campaign_id,channel,direction,duration_seconds,source,request_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)').run(activityId,office,id,user.id,v.outcome,v.notes,now,fresh.campaign_id||null,v.channel,v.direction,v.duration_seconds,'manual',v.request_id);require('./crm-staff-shifts').attachActivity(db,office,user.id,activityId,user.sessionKey);if(v.channel==='call'&&v.direction==='outbound'){const queue=require('./crm-phone-queue'),n=queue.normalize(fresh.phone);if(n)queue.recordDial(db,office,'manual:'+activityId,queue.hash(n),now);}
     if(v.outcome==='Do not contact')phoneQueue.suppress(db,office,fresh.phone,now);
     const stages={Conversation:'Contacted',Qualified:'Qualified','Meeting booked':'Meeting booked'};
     const next=stages[v.outcome],stage=next&&STAGES.indexOf(next)>STAGES.indexOf(fresh.stage)?next:fresh.stage;
     db.prepare('UPDATE clover_crm_leads SET do_not_contact=?,stage=?,updated_at=? WHERE office_id=? AND id=?').run(Number(Boolean(fresh.do_not_contact||v.outcome==='Do not contact')),stage,now,office,id);
    }
    db.exec('COMMIT');
   }catch(e){db.exec('ROLLBACK');throw e;}
   if(!replay)audit(null,user.id,'crm_activity_logged','CRM record '+id+' / '+v.channel);
   return send(res,replay?200:201,{lead:lead(db,office,id),replay});
  });
 }
 fail(404,'CRM route not found');
}
module.exports={setup,route,STAGES,OUTCOMES};


