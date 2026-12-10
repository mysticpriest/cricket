'use strict';
const quo=require('./crm-quo-settings'),queue=require('./crm-phone-queue');
const MODES=new Set(['none','device','quo']);
function fail(status,message){throw Object.assign(Error(message),{status});}
function setup(db){db.exec("CREATE TABLE IF NOT EXISTS crm_workspace_tools(office_id INTEGER PRIMARY KEY REFERENCES offices(id),calling_mode TEXT NOT NULL CHECK(calling_mode IN ('none','device','quo')),bbb_enabled INTEGER NOT NULL CHECK(bbb_enabled IN (0,1)),updated_at TEXT NOT NULL);");}
function read(db,office,env=process.env){
 const row=db.prepare('SELECT calling_mode,bbb_enabled FROM crm_workspace_tools WHERE office_id=?').get(office);
 const q=db.prepare('SELECT enabled,secret FROM crm_quo_settings WHERE office_id=?').get(office);
 const configured=Boolean(q?.secret)||Boolean(env.CRICKET_QUO_API_KEY&&quo.legacyOwner(db,env)===Number(office));
 const enabled=configured&&(!q||Boolean(Number(q.enabled)));
 return {calling_mode:row?row.calling_mode:enabled?'quo':'none',bbb_enabled:Boolean(Number(row?.bbb_enabled)),quo_configured:configured,quo_enabled:enabled};
}
async function route({p,req,res,user,office,db,send,readBody,audit},env=process.env){
 if(!user||!['agent','admin'].includes(user.role)||Number(user.office?.id)!==Number(office))fail(403,'Workspace access required');
 if(p==='/api/crm/workspace-tools'&&req.method==='GET')return send(res,200,read(db,office,env));
 if(p==='/api/crm/workspace-tools'&&req.method==='POST'){
  if(user.role!=='admin')fail(403,'Office administrator required');
  const b=await readBody(req);if(!MODES.has(b?.calling_mode)||typeof b?.bbb_enabled!=='boolean')fail(400,'Invalid workspace tools');
  db.prepare('INSERT INTO crm_workspace_tools(office_id,calling_mode,bbb_enabled,updated_at) VALUES(?,?,?,?) ON CONFLICT(office_id) DO UPDATE SET calling_mode=excluded.calling_mode,bbb_enabled=excluded.bbb_enabled,updated_at=excluded.updated_at').run(office,b.calling_mode,Number(b.bbb_enabled),new Date().toISOString());
  audit(null,user.id,'crm_workspace_tools_updated','Calling and research preferences updated');
  return send(res,200,read(db,office,env));
 }
 const m=p.match(/^\/api\/crm\/device-dial\/([a-f0-9-]{36})$/i);
 if(m&&req.method==='POST'){
  if(read(db,office,env).calling_mode!=='device')fail(403,'Device calling is not enabled for this workspace');
  const l=db.prepare('SELECT * FROM clover_crm_leads WHERE office_id=? AND id=?').get(office,m[1]);
  if(!l)fail(404,'Prospect not found');if(l.do_not_contact||['Won','Lost'].includes(l.stage))fail(409,'Prospect is not eligible for calling');
  if(l.campaign_id&&!db.prepare('SELECT id FROM clover_crm_campaigns WHERE office_id=? AND id=? AND active=1').get(office,l.campaign_id))fail(409,'Campaign is archived');
  if(l.follow_up&&l.follow_up>new Date().toISOString().slice(0,10))fail(409,'Callback is scheduled for '+l.follow_up);
  const n=queue.normalize(l.phone);if(!n)fail(400,'A valid phone number with country code is required');
  const state=queue.classify(queue.snapshot(db,office),n);if(!['high','retry','same_day'].includes(state.queue_priority))fail(409,'Number unavailable: '+state.queue_priority.replaceAll('_',' '));
  return send(res,200,{phone:n,transport:'device',verification:'manual',expires_at:Date.now()+60000});
 }
 fail(404,'Workspace tools endpoint not found');
}
module.exports={setup,read,route};
