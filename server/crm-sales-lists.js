'use strict';
const {randomUUID}=require('node:crypto');
const MAX_ROWS=5000;
function fail(status,message){throw Object.assign(Error(message),{status});}
function str(v,max,required=false){if(typeof v!=='string'||v.trim().length>max||(required&&!v.trim()))fail(400,'Invalid list field');return v.trim();}
function id(v){if(typeof v!=='string'||!/^[a-f0-9-]{36}$/i.test(v))fail(400,'Invalid record ID');return v;}
function admin(user){if(user.role!=='admin')fail(403,'Only an office administrator can import or configure lists');}
function setup(db){db.exec(
 "CREATE TABLE IF NOT EXISTS crm_sales_lists(id TEXT PRIMARY KEY,office_id INTEGER NOT NULL REFERENCES offices(id),campaign_id TEXT NOT NULL,owner_id INTEGER NOT NULL REFERENCES users(id),name TEXT NOT NULL,source_name TEXT NOT NULL,expected_rows INTEGER NOT NULL,call_script TEXT NOT NULL DEFAULT '',calling_order TEXT NOT NULL DEFAULT 'source',created_at TEXT NOT NULL,UNIQUE(office_id,id),FOREIGN KEY(office_id,campaign_id) REFERENCES clover_crm_campaigns(office_id,id));"+
 "CREATE TABLE IF NOT EXISTS crm_sales_list_rows(office_id INTEGER NOT NULL,list_id TEXT NOT NULL,row_number INTEGER NOT NULL,lead_id TEXT REFERENCES clover_crm_leads(id),source_disposition TEXT NOT NULL,result TEXT NOT NULL,PRIMARY KEY(office_id,list_id,row_number),FOREIGN KEY(office_id,list_id) REFERENCES crm_sales_lists(office_id,id));"+
 "CREATE INDEX IF NOT EXISTS idx_crm_sales_list_rows_lead ON crm_sales_list_rows(office_id,lead_id); CREATE INDEX IF NOT EXISTS idx_crm_sales_lists_office ON crm_sales_lists(office_id,created_at);"
);}
function getList(db,office,key){const l=db.prepare('SELECT * FROM crm_sales_lists WHERE office_id=? AND id=?').get(office,key);if(!l)fail(404,'List not found');return l;}
function campaign(db,office,key){const c=db.prepare('SELECT id,name,active FROM clover_crm_campaigns WHERE office_id=? AND id=?').get(office,key);if(!c)fail(404,'Campaign not found');if(!c.active)fail(409,'Campaign is archived');return c;}
function summary(db,office,key){return db.prepare("SELECT l.*,c.name AS campaign_name,u.display_name AS owner_name,(SELECT count(*) FROM crm_sales_list_rows r WHERE r.office_id=l.office_id AND r.list_id=l.id) AS processed,(SELECT count(*) FROM crm_sales_list_rows r WHERE r.office_id=l.office_id AND r.list_id=l.id AND r.result IN ('added','linked')) AS records,(SELECT count(*) FROM crm_sales_list_rows r WHERE r.office_id=l.office_id AND r.list_id=l.id AND r.result='duplicate') AS duplicates,(SELECT count(*) FROM crm_sales_list_rows r WHERE r.office_id=l.office_id AND r.list_id=l.id AND r.result='invalid') AS invalid FROM crm_sales_lists l JOIN clover_crm_campaigns c ON c.id=l.campaign_id AND c.office_id=l.office_id JOIN users u ON u.id=l.owner_id AND u.office_id=l.office_id WHERE l.office_id=?"+(key?' AND l.id=?':'')+' ORDER BY l.created_at DESC,l.id').all(...(key?[office,key]:[office]));}
function phoneKey(v){let d=String(v||'').replace(/\D/g,'');if(d.length===11&&d[0]==='1')d=d.slice(1);return d.length>=7?d:'';}
function emailKey(v){const e=String(v||'').trim().toLowerCase();return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)?e:'';}
function suppressed(v){return /\b(?:do\s*not\s*(?:call|contact)|dnc|opt[\s-]*out|unsubscribe)\b/i.test(v);}
function initialStage(d){if(/meeting\s*(?:scheduled|booked)/i.test(d))return 'Meeting booked';if(/not interested/i.test(d))return 'Lost';if(/warm lead|follow[\s-]*up/i.test(d))return 'Contacted';return 'New';}
function readRow(r,n){if(!r||typeof r!=='object'||!Number.isInteger(r.row_number)||r.row_number<1||r.row_number>n)fail(400,'Invalid source row number');const v={row_number:r.row_number};for(const [k,max] of Object.entries({company:160,contact:160,phone:50,email:254,website:300,industry:120,job_title:120,region:120,tags:250,notes:2000,disposition:250}))v[k]=str(r[k]??'',max);return v;}
function route({p,req,res,user,office,db,send,readBody,audit,url}){
 const verb=req.method;
 if(p==='/api/crm/lists'&&verb==='GET')return send(res,200,{lists:summary(db,office),canManage:user.role==='admin'});
 if(p==='/api/crm/lists'&&verb==='POST'){admin(user);return readBody(req).then(b=>{
  const key=id(b?.id),name=str(b.name,150,true),source=str(b.source_name,250,true),c=campaign(db,office,id(b.campaign_id)),n=b.expected_rows,script=str(b.call_script??'',4000);
  if(!Number.isInteger(n)||n<1||n>MAX_ROWS)fail(400,'Import 1 to '+MAX_ROWS+' rows at a time');
  const prev=db.prepare('SELECT * FROM crm_sales_lists WHERE office_id=? AND id=?').get(office,key);
  if(prev){if(prev.name!==name||prev.source_name!==source||prev.campaign_id!==c.id||prev.expected_rows!==n||prev.owner_id!==user.id)fail(409,'Import ID already used');return send(res,200,{list:summary(db,office,key)[0]});}
  db.prepare('INSERT INTO crm_sales_lists(id,office_id,campaign_id,owner_id,name,source_name,expected_rows,call_script,created_at) VALUES(?,?,?,?,?,?,?,?,?)').run(key,office,c.id,user.id,name,source,n,script,new Date().toISOString());audit(null,user.id,'crm_list_created','List '+key);return send(res,201,{list:summary(db,office,key)[0]});
 });}
 const m=p.match(/^\/api\/crm\/lists\/([a-f0-9-]{36})(?:\/(rows|metrics))?$/i);if(!m)fail(404,'List route not found');
 const key=m[1],l=getList(db,office,key);
 if(!m[2]&&verb==='PATCH'){admin(user);return readBody(req).then(b=>{const name=str(b.name??l.name,150,true),script=str(b.call_script??l.call_script,4000),order=b.calling_order??l.calling_order;if(!['source','oldest','company'].includes(order))fail(400,'Invalid calling order');db.prepare('UPDATE crm_sales_lists SET name=?,call_script=?,calling_order=? WHERE office_id=? AND id=?').run(name,script,order,office,key);return send(res,200,{list:summary(db,office,key)[0]});});}
 if(m[2]==='rows'&&verb==='POST'){admin(user);return readBody(req).then(b=>{
  if(!Array.isArray(b?.rows)||!b.rows.length||b.rows.length>40)fail(400,'Import batch must contain 1–40 rows');
  const rows=b.rows.map(r=>readRow(r,l.expected_rows));if(new Set(rows.map(r=>r.row_number)).size!==rows.length)fail(400,'Duplicate row numbers');
  db.exec('BEGIN IMMEDIATE');try{
   const current=getList(db,office,key),c=campaign(db,office,current.campaign_id),stamp=new Date().toISOString();
   const existing=db.prepare('SELECT id,campaign_id,phone,email,do_not_contact FROM clover_crm_leads WHERE office_id=?').all(office),phones=new Map(),emails=new Map();
   const add=(map,k,r)=>{if(k){if(!map.has(k))map.set(k,[]);map.get(k).push(r);}};
   const index=r=>{add(phones,phoneKey(r.phone),r);add(emails,emailKey(r.email),r);};existing.forEach(index);
   const done=new Set(db.prepare('SELECT row_number FROM crm_sales_list_rows WHERE office_id=? AND list_id=?').all(office,key).map(r=>Number(r.row_number)));
   const members=new Set(db.prepare("SELECT lead_id FROM crm_sales_list_rows WHERE office_id=? AND list_id=? AND result IN ('added','linked')").all(office,key).map(r=>r.lead_id));
   const insert=db.prepare('INSERT INTO crm_sales_list_rows(office_id,list_id,row_number,lead_id,source_disposition,result) VALUES(?,?,?,?,?,?)');
   const create=db.prepare('INSERT INTO clover_crm_leads(id,office_id,company,contact,email,phone,campaign,stage,notes,do_not_contact,created_by,created_at,updated_at,campaign_id,job_title,industry,website,region,tags,owner_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
   for(const r of rows){if(done.has(r.row_number))continue;let result='invalid',leadId=null;const matches=[...new Map([...(phones.get(phoneKey(r.phone))||[]),...(emails.get(emailKey(r.email))||[])].map(x=>[x.id,x])).values()],dnc=suppressed(r.disposition);
    if(dnc)require('./crm-phone-queue').suppress(db,office,r.phone,stamp);
    if(dnc)for(const match of matches){require('./crm-phone-queue').suppress(db,office,match.phone,stamp);if(!match.do_not_contact){db.prepare('UPDATE clover_crm_leads SET do_not_contact=1,updated_at=? WHERE office_id=? AND id=?').run(stamp,office,match.id);match.do_not_contact=1;}}
    if(r.company){if(matches.length){const match=matches.find(x=>x.campaign_id===c.id&&!members.has(x.id));if(match){leadId=match.id;members.add(leadId);result='linked';}else result='duplicate';}
     else{leadId=randomUUID();create.run(leadId,office,r.company,r.contact,r.email,r.phone,c.name,initialStage(r.disposition),r.notes,Number(dnc),user.id,stamp,stamp,c.id,r.job_title,r.industry,r.website,r.region,r.tags,current.owner_id);index({id:leadId,campaign_id:c.id,phone:r.phone,email:r.email,do_not_contact:Number(dnc)});members.add(leadId);result='added';}}
    insert.run(office,key,r.row_number,leadId,r.disposition,result);
   }
   db.exec('COMMIT');
  }catch(e){db.exec('ROLLBACK');throw e;}
  audit(null,user.id,'crm_list_import_batch','List '+key+' / '+rows.length+' rows');return send(res,200,{list:summary(db,office,key)[0]});
 });}
 if(m[2]==='rows'&&verb==='GET'){
  const offset=Number(url?.searchParams.get('offset')||0);if(!Number.isInteger(offset)||offset<0||offset>MAX_ROWS)fail(400,'Invalid page');
  const rows=db.prepare("SELECT r.row_number,r.source_disposition,r.result,l.*, (SELECT a.outcome FROM clover_crm_activity a WHERE a.office_id=r.office_id AND a.lead_id=r.lead_id ORDER BY a.created_at DESC,a.id DESC LIMIT 1) AS last_outcome FROM crm_sales_list_rows r JOIN clover_crm_leads l ON l.id=r.lead_id AND l.office_id=r.office_id WHERE r.office_id=? AND r.list_id=? AND r.result IN ('added','linked') ORDER BY "+({source:'r.row_number',oldest:'l.updated_at,r.row_number',company:'l.company,r.row_number'}[l.calling_order]||'r.row_number')+' LIMIT 250 OFFSET ?').all(office,key,offset);
  return send(res,200,{list:summary(db,office,key)[0],rows,offset,limit:250});
 }
 if(m[2]==='metrics'&&verb==='GET'){
  const r=db.prepare("SELECT COUNT(*) AS dials,SUM(CASE WHEN a.outcome IN ('Conversation','Qualified','Meeting booked','Not interested','Do not contact','Callback requested','Gatekeeper','Hang-up') THEN 1 ELSE 0 END) AS connects,SUM(CASE WHEN a.outcome IN ('Conversation','Qualified','Meeting booked','Not interested','Callback requested') THEN 1 ELSE 0 END) AS conversations,SUM(CASE WHEN a.outcome IN ('Qualified','Meeting booked') THEN 1 ELSE 0 END) AS positive,SUM(CASE WHEN a.outcome='Meeting booked' THEN 1 ELSE 0 END) AS meetings,SUM(CASE WHEN a.outcome='Callback requested' THEN 1 ELSE 0 END) AS callbacks,SUM(CASE WHEN a.outcome='Voicemail' THEN 1 ELSE 0 END) AS voicemails FROM clover_crm_activity a WHERE a.office_id=? AND a.channel='call' AND a.direction='outbound' AND EXISTS (SELECT 1 FROM crm_sales_list_rows r WHERE r.office_id=a.office_id AND r.list_id=? AND r.lead_id=a.lead_id AND r.result IN ('added','linked'))").get(office,key);return send(res,200,{metrics:Object.fromEntries(Object.entries(r).map(([k,v])=>[k,Number(v||0)]))});
 }
 fail(404,'List route not found');
}
module.exports={setup,route,phoneKey,suppressed,initialStage};
