'use strict';
const callingSafety=require('../call-safety');
const queue=require('./crm-phone-queue');
const cache=require('./resource-cache');
const DEPS=['clover_crm_leads','clover_crm_campaigns','clover_crm_activity','crm_sales_lists','crm_sales_list_rows','crm_quo_attempts','crm_quo_calls','crm_phone_dials','crm_quo_queue_cooldowns','crm_phone_suppressions','crm_finished_phones','crm_flow_settings'];
function fail(status,message){throw Object.assign(Error(message),{status});}
function route({db,office,url,send,res}){
 // The smart dial selection is always fresh; only advisory queue pages are shared.
 const p=url.searchParams, key=JSON.stringify(['flow',office,...['offset','queue','campaign','list','sort','q','view'].map(k=>p.get(k))]);
 const data=p.get('queue')==='smart'?build(db,office,url):cache.read(db,key,DEPS,15000,()=>build(db,office,url));
 return send(res,200,data);
}
function build(db,office,url){
 const p=url.searchParams,offset=Number(p.get('offset')||0),mode=p.get('queue')||'all',globalList=mode!=='followups'&&p.get('list')==='global',campaign=mode!=='all'||globalList?'':p.get('campaign')||'',list=mode!=='all'||globalList?'':p.get('list')||'',sort=p.get('sort')||'contact';
 if(!Number.isSafeInteger(offset)||offset<0||offset>1000000||!['contact','company','recent'].includes(sort))fail(400,'Invalid queue page');
 if(!['all','followups','smart'].includes(mode))fail(400,'Invalid queue mode');const where=['l.office_id=?','l.flow_removed_at IS NULL'],args=[office];if(mode==='smart')where.push("l.do_not_contact=0 AND l.stage NOT IN ('Won','Lost','Meeting booked') AND (l.campaign_id IS NULL OR EXISTS(SELECT 1 FROM clover_crm_campaigns c WHERE c.office_id=l.office_id AND c.id=l.campaign_id AND c.active=1))");if(campaign){if(campaign==='unassigned')where.push('l.campaign_id IS NULL');else{if(!/^[a-f0-9-]{36}$/i.test(campaign)||!db.prepare('SELECT id FROM clover_crm_campaigns WHERE office_id=? AND id=?').get(office,campaign))fail(404,'Campaign not found');where.push('l.campaign_id=?');args.push(campaign);}}
 if(globalList)where.push("EXISTS (SELECT 1 FROM crm_sales_list_rows r JOIN crm_sales_lists sl ON sl.id=r.list_id AND sl.office_id=r.office_id WHERE r.office_id=l.office_id AND r.lead_id=l.id AND r.result IN ('added','linked'))");
 if(list){if(!/^[a-f0-9-]{36}$/i.test(list)||!db.prepare('SELECT id FROM crm_sales_lists WHERE office_id=? AND id=?').get(office,list))fail(404,'List not found');where.push("EXISTS (SELECT 1 FROM crm_sales_list_rows r WHERE r.office_id=l.office_id AND r.lead_id=l.id AND r.list_id=? AND r.result IN ('added','linked'))");args.push(list);}
 const q=(p.get('q')||'').trim().slice(0,120);if(q){where.push("(LOWER(l.company) LIKE ? ESCAPE '!' OR LOWER(l.contact) LIKE ? ESCAPE '!' OR LOWER(l.phone) LIKE ? ESCAPE '!' OR LOWER(l.email) LIKE ? ESCAPE '!')");for(let i=0;i<4;i++)args.push('%'+q.toLowerCase().replace(/[!%_]/g,x=>'!'+x)+'%');}
 const clause=where.join(' AND '),order={contact:'l.contact,l.company,l.id',company:'l.company,l.contact,l.id',recent:'l.updated_at DESC,l.id'}[sort];
 const snap=queue.snapshot(db,office);queue.syncFinishedIfDue(db,office,snap);const day=new Date(snap.now).toISOString().slice(0,10),candidates=db.prepare('SELECT l.id,l.phone'+(mode==='smart'?',l.follow_up':'')+' FROM clover_crm_leads l WHERE '+clause+' ORDER BY '+order).all(...args);
 const ranked=candidates.map(r=>{const priority=queue.classify(snap,r.phone);if(!callingSafety.number(r.phone)&&['high','retry','same_day'].includes(priority.queue_priority)){priority.queue_priority='invalid';priority.rank=6;}return {...r,...priority};}).filter(r=>mode==='all'||mode==='smart'&&(!r.follow_up||r.follow_up<=day)&&['high','retry','same_day'].includes(r.queue_priority)||mode==='followups'&&r.queue_attempts>0),visible=ranked.filter(r=>!['reserved','exhausted'].includes(r.queue_priority)&&r.queue_attempts<3);
 if(mode==='smart'){visible.sort((a,b)=>{const callback=r=>r.follow_up&&r.follow_up<=day?0:1;return a.rank-b.rank||callback(a)-callback(b)||queue.compare(a,b);});}else visible.sort(queue.compare);
 const excluded=new Set(mode==='smart'?(p.get('exclude')||'').split(',').filter(x=>/^[a-f0-9-]{36}$/i.test(x)).slice(0,250):[]),excludedPhones=new Set(candidates.filter(r=>excluded.has(r.id)).map(r=>queue.normalize(r.phone)).filter(Boolean)),seen=new Set(),available=visible.filter(r=>{if(excluded.has(r.id)||excludedPhones.has(queue.normalize(r.phone)))return false;const n=queue.normalize(r.phone);if(!n)return true;if(seen.has(n))return false;seen.add(n);return true;});
 const limit=list?250:100,selected=available.slice(offset,offset+limit),ids=selected.map(r=>r.id);
 const fields=p.get('view')==='worker'?'l.id,l.company,l.contact,l.email,l.phone,l.campaign,l.campaign_id,l.stage,l.do_not_contact,l.industry,l.job_title,l.website,l.region,l.follow_up,l.updated_at':'l.*';
 const details=ids.length?db.prepare("SELECT "+fields+", (SELECT a.outcome FROM clover_crm_activity a WHERE a.office_id=l.office_id AND a.lead_id=l.id ORDER BY a.created_at DESC,a.id DESC LIMIT 1) AS last_outcome FROM clover_crm_leads l WHERE l.office_id=? AND l.id IN ("+ids.map(()=>'?').join(',')+")").all(office,...ids):[];
 const byId=new Map(details.map(r=>[r.id,r])),rows=selected.filter(r=>byId.has(r.id)).map(r=>({...byId.get(r.id),queue_priority:r.queue_priority,queue_available_at:r.queue_available_at,queue_attempts:r.queue_attempts,queue_today:r.queue_today,queue_max_attempts:r.queue_max_attempts,queue_per_day:r.queue_per_day}));
 return {rows,policy:{maxAttempts:snap.policy.maxAttempts,perDay:snap.policy.perDay,gapHours:snap.policy.gapHours,retryDays:snap.policy.retryDays,windowEnabled:snap.policy.windowEnabled,timeZone:snap.policy.timeZone,startHour:snap.policy.startHour,endHour:snap.policy.endHour,windowOpen:snap.windowOpen},scope:globalList?'global':list?'list':mode==='followups'?'followups':'office',total:available.length,offset,limit,reserved:ranked.filter(r=>r.queue_priority==='reserved').length,duplicates:visible.length-available.length,cooldown:available.filter(r=>r.queue_priority==='cooldown').length,exhausted:ranked.filter(r=>r.queue_attempts>=3).length};
}
function followup({db,office,lead,body,user,send,res,audit}){const d=body?.follow_up;if(typeof d!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(d)||!Number.isFinite(Date.parse(d))||new Date(d+'T00:00:00Z').toISOString().slice(0,10)!==d)fail(400,'Invalid follow-up date');db.prepare('UPDATE clover_crm_leads SET follow_up=?,updated_at=? WHERE office_id=? AND id=? AND do_not_contact=0 AND flow_removed_at IS NULL').run(d,new Date().toISOString(),office,lead.id);audit(null,user.id,'crm_flow_followup','CRM record '+lead.id);return send(res,200,{ok:true});}
module.exports={route,followup};


