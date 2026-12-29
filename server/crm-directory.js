'use strict';
const {randomUUID}=require('node:crypto');
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const STAGES=['New','Contacted','Qualified','Meeting booked','Proposal','Won','Lost'];
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const SORTS={recent:'l.updated_at DESC,l.id DESC',oldest:'l.updated_at ASC,l.id ASC',company:'LOWER(l.company) ASC,l.id ASC',due:"CASE WHEN l.follow_up='' THEN 1 ELSE 0 END,l.follow_up ASC,l.id ASC"};
function setup(db){db.exec("CREATE TABLE IF NOT EXISTS crm_saved_views(id TEXT PRIMARY KEY,office_id INTEGER NOT NULL REFERENCES offices(id),user_id INTEGER NOT NULL REFERENCES users(id),name TEXT NOT NULL,filters_json TEXT NOT NULL,created_at TEXT NOT NULL,UNIQUE(office_id,user_id,name)); CREATE INDEX IF NOT EXISTS idx_crm_directory_order ON clover_crm_leads(office_id,updated_at DESC,id DESC);");}
function normalize(raw={}){
 const out={};for(const [k,max] of Object.entries({q:120,stage:30,owner:20,campaign:36,contact:16,sort:12})){const v=raw[k]??'';if(typeof v!=='string'||v.length>max)fail(400,'Invalid '+k+' filter');out[k]=v.trim();}
 if(out.stage&&!STAGES.includes(out.stage))fail(400,'Invalid stage');
 if(out.owner&&!['mine','unassigned'].includes(out.owner)&&(!/^[1-9]\d*$/.test(out.owner)||!Number.isSafeInteger(Number(out.owner))))fail(400,'Invalid owner');
 if(out.campaign&&out.campaign!=='unassigned'&&!UUID.test(out.campaign))fail(400,'Invalid campaign');
 if(!['','allowed','blocked'].includes(out.contact))fail(400,'Invalid contact status');
 out.sort=out.sort||'recent';if(!Object.hasOwn(SORTS,out.sort))fail(400,'Invalid sort');return out;
}
function query(office,userId,f){const conditions=['l.office_id=?','l.flow_removed_at IS NULL'],args=[office];
 if(f.q){const like='%'+f.q.replace(/[!%_]/g,'!$&')+'%';const cols=['company','contact','email','phone','industry','region','tags','campaign','job_title'];conditions.push('('+cols.map(c=>"LOWER(l."+c+") LIKE LOWER(?) ESCAPE '!'").join(' OR ')+')');args.push(...cols.map(()=>like));}
 if(f.stage){conditions.push('l.stage=?');args.push(f.stage);}
 if(f.owner==='unassigned')conditions.push('l.owner_id IS NULL');else if(f.owner){conditions.push('l.owner_id=?');args.push(f.owner==='mine'?userId:Number(f.owner));}
 if(f.campaign==='unassigned')conditions.push('l.campaign_id IS NULL');else if(f.campaign){conditions.push('l.campaign_id=?');args.push(f.campaign);}
 if(f.contact){conditions.push('l.do_not_contact=?');args.push(f.contact==='blocked'?1:0);}
 return {where:conditions.join(' AND '),args,order:SORTS[f.sort]};
}
function page(db,office,userId,f,offset=0,limit=50){const q=query(office,userId,f);
 const total=db.prepare('SELECT COUNT(*) AS n FROM clover_crm_leads l WHERE '+q.where).get(...q.args).n;
 const start=Math.min(offset,Math.max(0,Math.floor((total-1)/limit)*limit));
 const rows=db.prepare("SELECT l.id,l.company,l.contact,l.email,l.phone,l.stage,l.owner_id,l.campaign_id,l.campaign,l.industry,l.region,l.follow_up,l.do_not_contact,l.updated_at,u.display_name AS owner_name FROM clover_crm_leads l LEFT JOIN users u ON u.id=l.owner_id AND u.office_id=l.office_id WHERE "+q.where+' ORDER BY '+q.order+' LIMIT ? OFFSET ?').all(...q.args,limit,start);
 return {rows,total,offset:start,limit,filters:f};
}
function bulk(db,office,user,body,audit){
 if(user.role!=='admin')fail(403,'CRM administrator required');
 if(!body||!Array.isArray(body.records)||body.records.length<1||body.records.length>100||Object.keys(body).length!==2||!Object.hasOwn(body,'owner_id'))fail(400,'Select 1–100 records and an owner');
 const owner=body.owner_id;if(owner!==null&&(!Number.isSafeInteger(owner)||owner<1))fail(400,'Invalid owner');
 const ids=new Set();for(const r of body.records){if(!r||typeof r.id!=='string'||!UUID.test(r.id)||typeof r.updated_at!=='string'||r.updated_at.length>40||ids.has(r.id))fail(400,'Invalid record selection');ids.add(r.id);}
 db.exec('BEGIN IMMEDIATE');try{
  if(owner!==null&&!db.prepare("SELECT id FROM users WHERE office_id=? AND id=? AND role IN ('agent','admin')").get(office,owner))fail(404,'Owner not found in organization');
  const stamp=new Date().toISOString();let changed=0;
  for(const r of body.records){const current=db.prepare('SELECT owner_id,updated_at FROM clover_crm_leads WHERE office_id=? AND id=? AND flow_removed_at IS NULL').get(office,r.id);if(!current)fail(404,'Record not found');if(current.updated_at!==r.updated_at)fail(409,'A record changed. Refresh the directory and select again.');if(current.owner_id===owner)continue;
   const next=stamp===r.updated_at?new Date(Date.parse(stamp)+1).toISOString():stamp;
   const result=db.prepare('UPDATE clover_crm_leads SET owner_id=?,updated_at=? WHERE office_id=? AND id=? AND updated_at=?').run(owner,next,office,r.id,r.updated_at);if(!result.changes)fail(409,'Record changed. Refresh and retry.');changed++;
   audit(null,user.id,'crm_bulk_owner_changed','CRM record '+r.id+' / owner '+(owner??'unassigned'));
  }
  db.exec('COMMIT');return {changed};
 }catch(e){db.exec('ROLLBACK');throw e;}
}
async function route({p,req,res,url,user,office,db,send,readBody,audit}){
 if(p==='/api/crm/directory'&&req.method==='GET'){const f=normalize(Object.fromEntries(url.searchParams)),offset=Number(url.searchParams.get('offset')||0);if(!Number.isSafeInteger(offset)||offset<0||offset>10000000)fail(400,'Invalid page');return send(res,200,page(db,office,user.id,f,offset,50));}
 if(p==='/api/crm/directory/assign'&&req.method==='POST')return send(res,200,bulk(db,office,user,await readBody(req),audit));
 if(p==='/api/crm/directory/views'&&req.method==='GET'){const rows=db.prepare('SELECT id,name,filters_json FROM crm_saved_views WHERE office_id=? AND user_id=? ORDER BY name,id').all(office,user.id);return send(res,200,{views:rows.map(r=>({id:r.id,name:r.name,filters:JSON.parse(r.filters_json)}))});}
 if(p==='/api/crm/directory/views'&&req.method==='POST'){
  const b=await readBody(req);if(typeof b?.name!=='string'||!b.name.trim()||b.name.length>80||!b.filters||typeof b.filters!=='object'||Array.isArray(b.filters))fail(400,'Choose a view name and filters');
  const name=b.name.trim(),filters=normalize(b.filters);db.exec('BEGIN IMMEDIATE');try{
   if(db.prepare('SELECT id FROM crm_saved_views WHERE office_id=? AND user_id=? AND name=?').get(office,user.id,name))fail(409,'A saved view already uses that name');
   if(db.prepare('SELECT COUNT(*) AS n FROM crm_saved_views WHERE office_id=? AND user_id=?').get(office,user.id).n>=30)fail(409,'Remove a saved view before adding another');
   const id=randomUUID();db.prepare('INSERT INTO crm_saved_views(id,office_id,user_id,name,filters_json,created_at) VALUES(?,?,?,?,?,?)').run(id,office,user.id,name,JSON.stringify(filters),new Date().toISOString());db.exec('COMMIT');return send(res,201,{view:{id,name,filters}});
  }catch(e){db.exec('ROLLBACK');throw e;}
 }
 const match=p.match(/^\/api\/crm\/directory\/views\/([a-f0-9-]{36})$/i);
 if(match&&req.method==='DELETE'){const r=db.prepare('DELETE FROM crm_saved_views WHERE id=? AND office_id=? AND user_id=?').run(match[1],office,user.id);if(!r.changes)fail(404,'Saved view not found');return send(res,200,{ok:true});}
 fail(404,'Directory route not found');
}
module.exports={setup,normalize,query,page,bulk,route};
