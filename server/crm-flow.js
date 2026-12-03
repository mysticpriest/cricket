'use strict';
function fail(status,message){throw Object.assign(Error(message),{status});}
function route({db,office,url,send,res}){
 const p=url.searchParams,offset=Number(p.get('offset')||0),campaign=p.get('campaign')||'',sort=p.get('sort')||'contact';
 if(!Number.isSafeInteger(offset)||offset<0||offset>1000000||!['contact','company','recent'].includes(sort))fail(400,'Invalid queue page');
 const where=['l.office_id=?'],args=[office];if(campaign){if(campaign==='unassigned')where.push('l.campaign_id IS NULL');else{if(!/^[a-f0-9-]{36}$/i.test(campaign)||!db.prepare('SELECT id FROM clover_crm_campaigns WHERE office_id=? AND id=?').get(office,campaign))fail(404,'Campaign not found');where.push('l.campaign_id=?');args.push(campaign);}}
 const q=(p.get('q')||'').trim().slice(0,120);if(q){where.push("(LOWER(l.company) LIKE ? OR LOWER(l.contact) LIKE ? OR LOWER(l.phone) LIKE ? OR LOWER(l.email) LIKE ?)");for(let i=0;i<4;i++)args.push('%'+q.toLowerCase()+'%');}
 const clause=where.join(' AND '),order={contact:'l.contact,l.company,l.id',company:'l.company,l.contact,l.id',recent:'l.updated_at DESC,l.id'}[sort];
 const total=Number(db.prepare('SELECT count(*) AS n FROM clover_crm_leads l WHERE '+clause).get(...args).n);
 const rows=db.prepare("SELECT l.*, (SELECT a.outcome FROM clover_crm_activity a WHERE a.office_id=l.office_id AND a.lead_id=l.id ORDER BY a.created_at DESC,a.id DESC LIMIT 1) AS last_outcome FROM clover_crm_leads l WHERE "+clause+" ORDER BY "+order+" LIMIT 100 OFFSET ?").all(...args,offset);
 return send(res,200,{rows,total,offset,limit:100});
}
module.exports={route};
