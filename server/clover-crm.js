'use strict';
const {randomUUID}=require('node:crypto');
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
`);}
function lead(db,office,id){const row=db.prepare('SELECT * FROM clover_crm_leads WHERE office_id=? AND id=?').get(office,id);if(!row)fail(404,'Lead not found');return row;}
function route({p,req,res,url,user,db,send,readBody,audit}){
 const office=staff(user),verb=req.method;
 if(p==='/api/crm/leads'&&verb==='GET'){const rows=db.prepare('SELECT * FROM clover_crm_leads WHERE office_id=? ORDER BY updated_at DESC LIMIT 1000').all(office);const counts=db.prepare('SELECT stage,COUNT(*) AS count FROM clover_crm_leads WHERE office_id=? GROUP BY stage').all(office);return send(res,200,{leads:rows,counts,stages:STAGES});}
 if(p==='/api/crm/leads'&&verb==='POST')return readBody(req).then(b=>{const v=payload(b),id=randomUUID(),now=new Date().toISOString();db.prepare('INSERT INTO clover_crm_leads(id,office_id,company,contact,email,phone,campaign,stage,notes,created_by,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run(id,office,v.company,v.contact,v.email,v.phone,v.campaign,v.stage,v.notes,user.id,now,now);audit(null,user.id,'crm_lead_created','CRM record '+id);return send(res,201,{lead:lead(db,office,id)});});
 const m=p.match(/^\/api\/crm\/leads\/([a-f0-9-]{36})(?:\/(activity))?$/i);
 if(m){const id=m[1],existing=lead(db,office,id);
  if(!m[2]&&verb==='PATCH')return readBody(req).then(b=>{const v=payload(b);db.prepare('UPDATE clover_crm_leads SET company=?,contact=?,email=?,phone=?,campaign=?,stage=?,notes=?,updated_at=? WHERE office_id=? AND id=?').run(v.company,v.contact,v.email,v.phone,v.campaign,v.stage,v.notes,new Date().toISOString(),office,id);audit(null,user.id,'crm_lead_updated','CRM record '+id);return send(res,200,{lead:lead(db,office,id)});});
  if(m[2]&&verb==='GET')return send(res,200,{activity:db.prepare('SELECT outcome,notes,created_at FROM clover_crm_activity WHERE office_id=? AND lead_id=? ORDER BY created_at DESC LIMIT 100').all(office,id)});
  if(m[2]&&verb==='POST')return readBody(req).then(b=>{const outcome=str(b?.outcome,30,true),notes=str(b?.notes||'',2000);if(!OUTCOMES.includes(outcome))fail(400,'Invalid outcome');if(existing.do_not_contact&&outcome!=='Do not contact')fail(409,'Lead is marked do not contact');const now=new Date().toISOString();db.exec('BEGIN IMMEDIATE');try{const fresh=lead(db,office,id);if(fresh.do_not_contact&&outcome!=='Do not contact')fail(409,'Lead is marked do not contact');db.prepare('INSERT INTO clover_crm_activity(id,office_id,lead_id,actor_id,outcome,notes,created_at) VALUES(?,?,?,?,?,?,?)').run(randomUUID(),office,id,user.id,outcome,notes,now);if(outcome==='Do not contact')db.prepare('UPDATE clover_crm_leads SET do_not_contact=1,updated_at=? WHERE office_id=? AND id=?').run(now,office,id);else db.prepare('UPDATE clover_crm_leads SET updated_at=? WHERE office_id=? AND id=?').run(now,office,id);db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}audit(null,user.id,'crm_activity_logged','CRM record '+id);return send(res,201,{lead:lead(db,office,id)});});
 }
 fail(404,'CRM route not found');
}
module.exports={setup,route,STAGES,OUTCOMES};
