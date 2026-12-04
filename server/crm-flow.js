'use strict';
const queue=require('./crm-phone-queue');
function fail(status,message){throw Object.assign(Error(message),{status});}
function route({db,office,url,send,res}){
 const p=url.searchParams,offset=Number(p.get('offset')||0),mode=p.get('queue')||'all',campaign=mode==='followups'?'':p.get('campaign')||'',list=mode==='followups'?'':p.get('list')||'',sort=p.get('sort')||'contact';
 if(!Number.isSafeInteger(offset)||offset<0||offset>1000000||!['contact','company','recent'].includes(sort))fail(400,'Invalid queue page');
 if(!['all','followups'].includes(mode))fail(400,'Invalid queue mode');const where=['l.office_id=?'],args=[office];if(campaign){if(campaign==='unassigned')where.push('l.campaign_id IS NULL');else{if(!/^[a-f0-9-]{36}$/i.test(campaign)||!db.prepare('SELECT id FROM clover_crm_campaigns WHERE office_id=? AND id=?').get(office,campaign))fail(404,'Campaign not found');where.push('l.campaign_id=?');args.push(campaign);}}
 if(list){if(!/^[a-f0-9-]{36}$/i.test(list)||!db.prepare('SELECT id FROM crm_sales_lists WHERE office_id=? AND id=?').get(office,list))fail(404,'List not found');where.push("EXISTS (SELECT 1 FROM crm_sales_list_rows r WHERE r.office_id=l.office_id AND r.lead_id=l.id AND r.list_id=? AND r.result IN ('added','linked'))");args.push(list);}
 const q=(p.get('q')||'').trim().slice(0,120);if(q){where.push("(LOWER(l.company) LIKE ? OR LOWER(l.contact) LIKE ? OR LOWER(l.phone) LIKE ? OR LOWER(l.email) LIKE ?)");for(let i=0;i<4;i++)args.push('%'+q.toLowerCase()+'%');}
 const clause=where.join(' AND '),order={contact:'l.contact,l.company,l.id',company:'l.company,l.contact,l.id',recent:'l.updated_at DESC,l.id'}[sort];
 const snap=queue.snapshot(db,office),candidates=db.prepare('SELECT l.id,l.phone FROM clover_crm_leads l WHERE '+clause+' ORDER BY '+order).all(...args);
 const ranked=candidates.map(r=>({...r,...queue.classify(snap,r.phone)})).filter(r=>mode==='all'||r.queue_attempts>0),visible=ranked.filter(r=>r.queue_priority!=='reserved');
 visible.sort(queue.compare);
 const seen=new Set(),available=visible.filter(r=>{const n=queue.normalize(r.phone);if(!n)return true;if(seen.has(n))return false;seen.add(n);return true;});
 const limit=list?250:100,selected=available.slice(offset,offset+limit),ids=selected.map(r=>r.id);
 const details=ids.length?db.prepare("SELECT l.*, (SELECT a.outcome FROM clover_crm_activity a WHERE a.office_id=l.office_id AND a.lead_id=l.id ORDER BY a.created_at DESC,a.id DESC LIMIT 1) AS last_outcome FROM clover_crm_leads l WHERE l.office_id=? AND l.id IN ("+ids.map(()=>'?').join(',')+")").all(office,...ids):[];
 const byId=new Map(details.map(r=>[r.id,r])),rows=selected.filter(r=>byId.has(r.id)).map(r=>({...byId.get(r.id),queue_priority:r.queue_priority,queue_available_at:r.queue_available_at,queue_attempts:r.queue_attempts,queue_today:r.queue_today}));
 return send(res,200,{rows,total:available.length,offset,limit,reserved:ranked.length-visible.length,duplicates:visible.length-available.length,cooldown:available.filter(r=>r.queue_priority==='cooldown').length,exhausted:available.filter(r=>r.queue_priority==='exhausted').length});
}
function followup({db,office,lead,body,user,send,res,audit}){const d=body?.follow_up;if(typeof d!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(d)||!Number.isFinite(Date.parse(d))||new Date(d+'T00:00:00Z').toISOString().slice(0,10)!==d)fail(400,'Invalid follow-up date');db.prepare('UPDATE clover_crm_leads SET follow_up=?,updated_at=? WHERE office_id=? AND id=? AND do_not_contact=0').run(d,new Date().toISOString(),office,lead.id);audit(null,user.id,'crm_flow_followup','CRM record '+lead.id);return send(res,200,{ok:true});}
module.exports={route,followup};
