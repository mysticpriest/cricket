'use strict';
const {randomUUID}=require('node:crypto');
const outreach=require('./crm-outreach');
const STATUSES=['Booked','Completed','Cancelled','No show'];
function fail(status,message){throw Object.assign(Error(message),{status});}
function str(v,max,required=false){if(typeof v!=='string'||v.trim().length>max||(required&&!v.trim()))fail(400,'Invalid appointment field');return v.trim();}
function setup(db){db.exec(
 "CREATE TABLE IF NOT EXISTS clover_crm_appointments(id TEXT PRIMARY KEY,office_id INTEGER NOT NULL REFERENCES offices(id),campaign_id TEXT NOT NULL REFERENCES clover_crm_campaigns(id),lead_id TEXT NOT NULL REFERENCES clover_crm_leads(id),created_by INTEGER NOT NULL REFERENCES users(id),scheduled_at TEXT NOT NULL,status TEXT NOT NULL CHECK(status IN ('Booked','Completed','Cancelled','No show')),company TEXT NOT NULL,contact TEXT NOT NULL,client_notes TEXT NOT NULL DEFAULT '',internal_notes TEXT NOT NULL DEFAULT '',published INTEGER NOT NULL DEFAULT 0 CHECK(published IN (0,1)),created_at TEXT NOT NULL,updated_at TEXT NOT NULL);"+
 "CREATE INDEX IF NOT EXISTS idx_crm_appointments_campaign ON clover_crm_appointments(office_id,campaign_id,scheduled_at);"+
 "CREATE TABLE IF NOT EXISTS clover_crm_updates(id TEXT PRIMARY KEY,office_id INTEGER NOT NULL REFERENCES offices(id),campaign_id TEXT NOT NULL REFERENCES clover_crm_campaigns(id),actor_id INTEGER NOT NULL REFERENCES users(id),title TEXT NOT NULL,body TEXT NOT NULL,created_at TEXT NOT NULL);"+
 "CREATE INDEX IF NOT EXISTS idx_crm_updates_campaign ON clover_crm_updates(office_id,campaign_id,created_at);"
);}
function campaign(db,office,id){const r=db.prepare('SELECT c.*,k.name AS client_name FROM clover_crm_campaigns c JOIN clover_crm_clients k ON k.id=c.client_id AND k.office_id=c.office_id WHERE c.office_id=? AND c.id=?').get(office,id);if(!r)fail(404,'Campaign not found');return r;}
function record(db,office,id){const r=db.prepare('SELECT * FROM clover_crm_appointments WHERE office_id=? AND id=?').get(office,id);if(!r)fail(404,'Appointment not found');return r;}
function values(b){if(!b||typeof b!=='object'||Array.isArray(b))fail(400,'Invalid appointment');const at=b.scheduled_at;if(typeof at!=='string'||! /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(at)||!Number.isFinite(Date.parse(at))||new Date(at).toISOString().slice(0,19)!==at.slice(0,19))fail(400,'Invalid UTC meeting date');
 if(!STATUSES.includes(b.status))fail(400,'Invalid appointment status');return {scheduled_at:new Date(at).toISOString(),status:b.status,client_notes:str(b.client_notes??'',1000),internal_notes:str(b.internal_notes??'',2000)};
}
function admin(user){if(user.role!=='admin')fail(403,'CRM administrator access required');}
function snapshot(db,office,campaignId,url){const c=campaign(db,office,campaignId);const query=new URL('http://local/');query.searchParams.set('campaign',c.id);if(url?.searchParams){for(const k of ['from','to'])if(url.searchParams.has(k))query.searchParams.set(k,url.searchParams.get(k));}const report=outreach.report(db,office,query);
 const appointments=db.prepare('SELECT company,contact,scheduled_at,status,client_notes AS notes FROM clover_crm_appointments WHERE office_id=? AND campaign_id=? AND published=1 ORDER BY scheduled_at DESC LIMIT 1000').all(office,c.id);
 const updates=db.prepare('SELECT created_at,title,body FROM clover_crm_updates WHERE office_id=? AND campaign_id=? ORDER BY created_at DESC LIMIT 100').all(office,c.id);
 // Booking creation dates, not repeated "meeting booked" outcomes. Cancelled appointments remain booked-history entries.
 const booked=db.prepare("SELECT substr(created_at,1,10) AS day,count(*) AS n FROM clover_crm_appointments WHERE office_id=? AND campaign_id=? AND published=1 AND substr(created_at,1,10)>=? AND substr(created_at,1,10)<=? GROUP BY day").all(office,c.id,report.from,report.to);
 const byDay=new Map(report.daily.map(d=>[d.key,{day:d.key,calls:d.outbound_calls,conversations:d.connected_calls,booked:0,emails:d.emails_sent,email_replies:d.email_replies,messages:d.messages_sent,message_replies:d.message_replies}]));
 for(const b of booked){if(!byDay.has(b.day))byDay.set(b.day,{day:b.day,calls:0,conversations:0,booked:0,emails:0,email_replies:0,messages:0,message_replies:0});byDay.get(b.day).booked=b.n;}
 return {workspace:{id:c.id,company:c.client_name,campaign:c.name,target:c.monthly_target},daily:[...byDay.values()].sort((a,b)=>a.day.localeCompare(b.day)),appointments,updates,source:'staff-recorded activity; published appointments only',timezone:'UTC',from:report.from,to:report.to};
}
function route({p,req,res,url,user,office,db,send,readBody,audit}){
 const verb=req.method;
 if(p==='/api/crm/appointments'&&verb==='GET'){
  const rows=db.prepare('SELECT a.*,c.name AS campaign_name,k.name AS client_name FROM clover_crm_appointments a JOIN clover_crm_campaigns c ON c.id=a.campaign_id AND c.office_id=a.office_id JOIN clover_crm_clients k ON k.id=c.client_id AND k.office_id=c.office_id WHERE a.office_id=? ORDER BY a.scheduled_at DESC LIMIT 1000').all(office);
  return send(res,200,{appointments:rows,statuses:STATUSES});
 }
 if(p==='/api/crm/appointments'&&verb==='POST')return readBody(req).then(b=>{
  const v=values(b),lead=db.prepare('SELECT * FROM clover_crm_leads WHERE office_id=? AND id=?').get(office,str(b.lead_id,36,true));if(!lead||lead.flow_removed_at||!lead.campaign_id)fail(400,'Choose a prospect assigned to a campaign');if(lead.do_not_contact)fail(409,'Lead is marked do not contact');if(!campaign(db,office,lead.campaign_id).active)fail(409,'Campaign is archived');
  const id=randomUUID(),now=new Date().toISOString();
  db.exec('BEGIN IMMEDIATE');try{
   if(!db.prepare('SELECT id FROM clover_crm_leads WHERE office_id=? AND id=? AND flow_removed_at IS NULL').get(office,lead.id))fail(409,'Prospect was deleted. Refresh the workspace.');
   // A unique scheduled meeting cannot be created twice for one prospect at the same time.
   if(db.prepare("SELECT id FROM clover_crm_appointments WHERE office_id=? AND lead_id=? AND scheduled_at=? AND status<>'Cancelled'").get(office,lead.id,v.scheduled_at))fail(409,'An appointment already exists for this prospect at that time');
   db.prepare('INSERT INTO clover_crm_appointments(id,office_id,campaign_id,lead_id,created_by,scheduled_at,status,company,contact,client_notes,internal_notes,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)').run(id,office,lead.campaign_id,lead.id,user.id,v.scheduled_at,v.status,lead.company,lead.contact,v.client_notes,v.internal_notes,now,now);
   if(v.status==='Booked'&&['New','Contacted','Qualified'].includes(lead.stage))db.prepare("UPDATE clover_crm_leads SET stage='Meeting booked',updated_at=? WHERE office_id=? AND id=?").run(now,office,lead.id);
   db.exec('COMMIT');
  }catch(e){db.exec('ROLLBACK');throw e;}
  audit(null,user.id,'crm_appointment_created','Appointment '+id);return send(res,201,{appointment:record(db,office,id)});
 });
 const m=p.match(/^\/api\/crm\/appointments\/([a-f0-9-]{36})$/i);
 if(m&&verb==='PATCH')return readBody(req).then(b=>{
  const old=record(db,office,m[1]),v=values(b);if(old.published)admin(user);
  if(b.lead_id!==undefined&&b.lead_id!==old.lead_id)fail(409,'Appointment prospect is fixed');
  if(db.prepare("SELECT id FROM clover_crm_appointments WHERE office_id=? AND lead_id=? AND scheduled_at=? AND status<>'Cancelled' AND id<>?").get(office,old.lead_id,v.scheduled_at,old.id)&&v.status!=='Cancelled')fail(409,'Another appointment already exists at that time');
  // A suppressed lead cannot be rescheduled or changed back to Booked.
  const lead=db.prepare('SELECT do_not_contact FROM clover_crm_leads WHERE office_id=? AND id=?').get(office,old.lead_id);if(lead?.do_not_contact&&v.status==='Booked'&&(old.status!=='Booked'||v.scheduled_at!==old.scheduled_at))fail(409,'Lead is marked do not contact');
  let published=old.published;if(b.published!==undefined){if(typeof b.published!=='boolean')fail(400,'Invalid publication state');if(Number(b.published)!==old.published){admin(user);published=Number(b.published);}}
  db.prepare('UPDATE clover_crm_appointments SET scheduled_at=?,status=?,client_notes=?,internal_notes=?,published=?,updated_at=? WHERE office_id=? AND id=?').run(v.scheduled_at,v.status,v.client_notes,v.internal_notes,published,new Date().toISOString(),office,old.id);
  audit(null,user.id,'crm_appointment_updated','Appointment '+old.id);return send(res,200,{appointment:record(db,office,old.id)});
 });
 if(p==='/api/crm/client-updates'&&verb==='POST'){admin(user);return readBody(req).then(b=>{
  const c=campaign(db,office,str(b?.campaign_id,36,true)),id=randomUUID(),title=str(b.title,160,true),body=str(b.body,2000,true);
  db.prepare('INSERT INTO clover_crm_updates(id,office_id,campaign_id,actor_id,title,body,created_at) VALUES(?,?,?,?,?,?,?)').run(id,office,c.id,user.id,title,body,new Date().toISOString());audit(null,user.id,'crm_client_update_published','Update '+id);return send(res,201,{id});
 });}
 if(p==='/api/crm/client-report'&&verb==='GET'){admin(user);return send(res,200,snapshot(db,office,url?.searchParams.get('campaign')||'',url));}
 fail(404,'CRM appointment route not found');
}
module.exports={setup,route,snapshot,STATUSES};
