'use strict';
const {randomUUID}=require('node:crypto');
const staffShifts=require('./crm-staff-shifts');
const CHANNELS={
 call:['No answer','Conversation','Qualified','Meeting booked','Not interested','Do not contact','Busy','Voicemail','Wrong number','Callback requested','Gatekeeper','Hang-up','Failed'],
 email:['Sent','Reply received','Qualified','Meeting booked','Not interested','Do not contact','Bounced','Failed'],
 message:['Sent','Reply received','Qualified','Meeting booked','Not interested','Do not contact','Delivery failed','Failed']
};
const CONNECTED=['Conversation','Qualified','Meeting booked','Not interested','Do not contact','Callback requested','Gatekeeper','Hang-up'];
function fail(status,message){throw Object.assign(Error(message),{status});}
function text(v,max){if(typeof v!=='string'||v.trim().length>max)fail(400,'Invalid CRM field');return v.trim();}
function column(db,t,n,def){if(!db.prepare('PRAGMA table_info('+t+')').all().some(c=>c.name===n))db.exec('ALTER TABLE '+t+' ADD COLUMN '+n+' '+def);}
function setup(db){
 const leadFields={job_title:"TEXT NOT NULL DEFAULT ''",industry:"TEXT NOT NULL DEFAULT ''",website:"TEXT NOT NULL DEFAULT ''",region:"TEXT NOT NULL DEFAULT ''",tags:"TEXT NOT NULL DEFAULT ''",follow_up:"TEXT NOT NULL DEFAULT ''",owner_id:"INTEGER REFERENCES users(id)",flow_removed_at:"TEXT"};
 const clientFields={industry:"TEXT NOT NULL DEFAULT ''",website:"TEXT NOT NULL DEFAULT ''",contact:"TEXT NOT NULL DEFAULT ''",email:"TEXT NOT NULL DEFAULT ''",phone:"TEXT NOT NULL DEFAULT ''",notes:"TEXT NOT NULL DEFAULT ''"};
 for(const [n,d] of Object.entries(leadFields))column(db,'clover_crm_leads',n,d);
 for(const [n,d] of Object.entries(clientFields))column(db,'clover_crm_clients',n,d);
 for(const [n,d] of Object.entries({channel:"TEXT NOT NULL DEFAULT 'call'",direction:"TEXT NOT NULL DEFAULT 'outbound'",duration_seconds:"INTEGER NOT NULL DEFAULT 0",source:"TEXT NOT NULL DEFAULT 'legacy'",request_id:"TEXT"}))column(db,'clover_crm_activity',n,d);
 db.exec(
 "CREATE UNIQUE INDEX IF NOT EXISTS idx_crm_activity_request ON clover_crm_activity(office_id,actor_id,request_id) WHERE request_id IS NOT NULL;"+
 "CREATE INDEX IF NOT EXISTS idx_crm_activity_reporting ON clover_crm_activity(office_id,created_at,channel,campaign_id);"+
 "CREATE INDEX IF NOT EXISTS idx_crm_followups ON clover_crm_leads(office_id,follow_up,owner_id);"+
 "CREATE TABLE IF NOT EXISTS clover_crm_profiles(office_id INTEGER NOT NULL REFERENCES offices(id),user_id INTEGER NOT NULL REFERENCES users(id),nickname TEXT NOT NULL DEFAULT '',job_title TEXT NOT NULL DEFAULT '',bio TEXT NOT NULL DEFAULT '',accent TEXT NOT NULL DEFAULT '#376d9f',extension TEXT NOT NULL DEFAULT '',daily_target INTEGER NOT NULL DEFAULT 0,updated_at TEXT NOT NULL,PRIMARY KEY(office_id,user_id));"
 );
}
function roster(db,office){return db.prepare("SELECT u.id,u.display_name AS name,u.role,COALESCE(p.nickname,'') AS nickname,COALESCE(p.job_title,'') AS job_title,COALESCE(p.bio,'') AS bio,COALESCE(p.accent,'#376d9f') AS accent,COALESCE(p.extension,'') AS extension,COALESCE(p.daily_target,0) AS daily_target FROM users u LEFT JOIN clover_crm_profiles p ON p.user_id=u.id AND p.office_id=u.office_id WHERE u.office_id=? AND u.role IN ('agent','admin') ORDER BY u.display_name,u.id").all(office);}
function dateOnly(v){return typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&!Number.isNaN(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;}
function fields(b,existing,spec){if(!b||typeof b!=='object'||Array.isArray(b))fail(400,'Invalid record');const out={};for(const [k,m] of Object.entries(spec))out[k]=text(Object.hasOwn(b,k)?b[k]:existing?.[k]??'',m);return out;}
function leadDetails(db,office,b,existing){const v=fields(b,existing,{job_title:120,industry:120,website:300,region:120,tags:250,follow_up:10});if(v.follow_up&&!dateOnly(v.follow_up))fail(400,'Invalid follow-up date');let owner=Object.hasOwn(b,'owner_id')?b.owner_id:existing?.owner_id??null;if(owner===''||owner===null)owner=null;else{if(!/^[1-9]\d*$/.test(String(owner))||!Number.isSafeInteger(Number(owner)))fail(400,'Invalid owner');owner=Number(owner);if(!db.prepare("SELECT id FROM users WHERE id=? AND office_id=? AND role IN ('agent','admin')").get(owner,office))fail(404,'Employee not found');}return {...v,owner_id:owner};}
function clientDetails(b,existing){return fields(b,existing,{industry:120,website:300,contact:160,email:254,phone:50,notes:2000});}
function activity(b){
 if(!b||typeof b!=='object'||Array.isArray(b))fail(400,'Invalid activity');
 const channel=b.channel??'call',direction=b.direction??'outbound';
 if(!Object.hasOwn(CHANNELS,channel)||!['inbound','outbound'].includes(direction)||!CHANNELS[channel].includes(b.outcome))fail(400,'Invalid channel, direction or outcome');
 if(b.outcome==='Sent'&&direction!=='outbound'||b.outcome==='Reply received'&&direction!=='inbound')fail(400,'Choose the appropriate activity direction');
 const duration=b.duration_seconds??0;
 if(!Number.isInteger(duration)||duration<0||duration>86400||(channel!=='call'&&duration!==0))fail(400,'Invalid call duration');
 const request=b.request_id??null;
 if(request!==null&&(typeof request!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(request)))fail(400,'Invalid request ID');
 return {channel,direction,outcome:b.outcome,notes:text(b.notes??'',2000),duration_seconds:duration,request_id:request};
}
const WORKER="COALESCE(ss.worker,'Unassigned')";
const SHIFT_JOINS=" LEFT JOIN crm_quo_calls qc ON qc.activity_id=a.id AND qc.office_id=a.office_id AND qc.actor_id=a.actor_id LEFT JOIN crm_staff_shift_calls sc ON sc.provider_id=qc.provider_id LEFT JOIN crm_staff_shift_activity sa ON sa.activity_id=a.id LEFT JOIN crm_staff_shifts ss ON ss.id=COALESCE(sc.shift_id,sa.shift_id) AND ss.office_id=a.office_id AND ss.actor_id=a.actor_id ";
function filters(url,db,office,aggregated=false){
 const q=url?.searchParams||new URLSearchParams(),end=new Date().toISOString().slice(0,10),start=new Date(Date.parse(end+'T00:00:00Z')-29*86400000).toISOString().slice(0,10);
 const from=q.get('from')||start,to=q.get('to')||end;
 if(!dateOnly(from)||!dateOnly(to)||to<from||Date.parse(to)-Date.parse(from)>365*86400000)fail(400,'Choose a valid date range of at most 366 days');
 const until=new Date(Date.parse(to+'T00:00:00Z')+86400000).toISOString();
 const where=['a.office_id=?','a.created_at>=?','a.created_at<?'],args=[office,from+'T00:00:00.000Z',until];
 const campaign=q.get('campaign')||'',agent=q.get('agent')||'',channel=q.get('channel')||'',worker=q.get('worker')||'',named=staffShifts.allowed(db,office),roster=named?staffShifts.reportRoster(db,office):[];
 if(worker){if(!named||![...roster,'Unassigned'].includes(worker))fail(400,'Invalid shift worker');where.push((aggregated?'a.worker':WORKER)+'=?');args.push(worker);}
 if(campaign==='unassigned')where.push('a.campaign_id IS NULL');else if(campaign){if(!db.prepare('SELECT id FROM clover_crm_campaigns WHERE office_id=? AND id=?').get(office,campaign))fail(404,'Campaign not found');where.push('a.campaign_id=?');args.push(campaign);}
 if(agent){if(!/^[1-9]\d*$/.test(agent)||!Number.isSafeInteger(Number(agent))||!db.prepare('SELECT id FROM users WHERE office_id=? AND id=?').get(office,Number(agent)))fail(404,'Employee not found');where.push('a.actor_id=?');args.push(Number(agent));}
 if(channel){if(!Object.hasOwn(CHANNELS,channel))fail(400,'Invalid channel');where.push('a.channel=?');args.push(channel);}
 return {from,to,where:where.join(' AND '),args,named,worker,roster,joins:named?SHIFT_JOINS:''};
}
const METRIC_SQL="SUM(a.event_count) AS events, SUM(CASE WHEN a.channel='call' AND a.direction='outbound' THEN a.event_count ELSE 0 END) AS outbound_calls, SUM(CASE WHEN a.channel='call' AND a.direction='inbound' THEN a.event_count ELSE 0 END) AS inbound_calls, SUM(CASE WHEN a.channel='call' AND a.direction='outbound' AND a.outcome IN ("+CONNECTED.map(x=>"'"+x+"'").join(',')+") THEN a.event_count ELSE 0 END) AS connected_calls, SUM(CASE WHEN a.channel='call' THEN a.duration_seconds ELSE 0 END) AS call_seconds, SUM(CASE WHEN a.channel='call' AND a.timed_count>0 THEN a.timed_count ELSE 0 END) AS timed_calls, SUM(CASE WHEN a.channel='email' AND a.direction='outbound' THEN a.event_count ELSE 0 END) AS email_attempts, SUM(CASE WHEN a.channel='email' AND a.outcome='Bounced' THEN a.event_count ELSE 0 END) AS email_bounces, SUM(CASE WHEN a.channel='email' AND a.direction='outbound' AND a.outcome='Sent' THEN a.event_count ELSE 0 END) AS emails_sent, SUM(CASE WHEN a.channel='email' AND a.direction='inbound' AND a.outcome='Reply received' THEN a.event_count ELSE 0 END) AS email_replies, SUM(CASE WHEN a.channel='message' AND a.direction='outbound' THEN a.event_count ELSE 0 END) AS message_attempts, SUM(CASE WHEN a.channel='message' AND a.outcome='Delivery failed' THEN a.event_count ELSE 0 END) AS message_delivery_failures, SUM(CASE WHEN a.channel='message' AND a.direction='outbound' AND a.outcome='Sent' THEN a.event_count ELSE 0 END) AS messages_sent, SUM(CASE WHEN a.channel='message' AND a.direction='inbound' AND a.outcome='Reply received' THEN a.event_count ELSE 0 END) AS message_replies, SUM(CASE WHEN a.outcome='Qualified' THEN a.event_count ELSE 0 END) AS qualified_outcomes, SUM(CASE WHEN a.outcome='Meeting booked' THEN a.event_count ELSE 0 END) AS meeting_outcomes, CASE WHEN SUM(CASE WHEN a.outcome='Meeting booked' AND a.archived=1 THEN a.event_count ELSE 0 END)>0 THEN NULL ELSE COUNT(DISTINCT CASE WHEN a.outcome='Meeting booked' THEN a.lead_id END) END AS unique_meeting_leads, SUM(CASE WHEN a.outcome='Do not contact' THEN a.event_count ELSE 0 END) AS opt_outs, SUM(CASE WHEN a.channel='call' AND a.direction='outbound' AND a.outcome IN ('Conversation','Qualified','Meeting booked','Not interested','Callback requested') THEN a.event_count ELSE 0 END) AS conversations, SUM(CASE WHEN a.channel='call' AND a.direction='outbound' AND a.outcome IN ('Qualified','Meeting booked') THEN a.event_count ELSE 0 END) AS positive_calls, SUM(CASE WHEN a.channel='call' AND a.direction='outbound' AND a.outcome='Meeting booked' THEN a.event_count ELSE 0 END) AS call_meetings, SUM(CASE WHEN a.channel='call' AND a.direction='outbound' AND a.outcome='Callback requested' THEN a.event_count ELSE 0 END) AS callbacks, SUM(CASE WHEN a.channel='call' AND a.direction='outbound' AND a.outcome='Voicemail' THEN a.event_count ELSE 0 END) AS voicemails";
function numeric(row){return Object.fromEntries(Object.entries(row||{}).map(([k,v])=>[k,v===null&&k!=='unique_meeting_leads'?0:v]));}
function activityBase(named,where){
 // Restrict both branches of the union to the current office. Live rows have
 // weight 1; old rows have aggregate weights and no prospect identity.
 const live="SELECT a.office_id,a.created_at,a.actor_id,a.campaign_id,a.channel,a.direction,a.outcome,a.source,a.lead_id,a.duration_seconds,1 AS event_count,CASE WHEN a.duration_seconds>0 THEN 1 ELSE 0 END AS timed_count,0 AS archived,"+(named?WORKER:"'Unassigned'")+" AS worker FROM clover_crm_activity a "+(named?SHIFT_JOINS:'')+" WHERE a.office_id=?";
 const archived="SELECT office_id,created_at,actor_id,NULLIF(campaign_key,'') AS campaign_id,channel,direction,outcome,source,NULL AS lead_id,duration_seconds,event_count,timed_count,1 AS archived,worker FROM crm_archive_activity WHERE office_id=?";
 return ' FROM ('+live+' UNION ALL '+archived+') a WHERE '+where;
}
function exportDaily(db,office,from,until,mode,limit){
 const named=mode!=='disabled',emp=mode==='legacy'?'a.worker':mode==='account'?"CASE WHEN a.worker='Unassigned' THEN 'unassigned' ELSE CAST(a.actor_id AS TEXT) END":"CAST(a.actor_id AS TEXT)";
 const day="substr(a.created_at,1,10)",base=activityBase(named,'a.office_id=? AND a.created_at>=? AND a.created_at<?');
 // Reuse the CRM report's metric definitions, including archived rollups.
 const rows=db.prepare('SELECT '+day+' AS day,'+emp+' AS employee_key,a.campaign_id,'+METRIC_SQL+", SUM(CASE WHEN a.channel='call' AND a.direction='outbound' AND a.source='quo' THEN a.event_count ELSE 0 END) AS verified_outbound_calls"+base+' GROUP BY '+day+','+emp+',a.campaign_id ORDER BY day,employee_key,a.campaign_id LIMIT ?').all(office,office,office,from,until,limit+1);
 return rows;
}
function report(db,office,url){
 const f=filters(url,db,office,true),where=f.where,args=[office,office,...f.args];
 const base=activityBase(f.named,where);
 const totals=numeric(db.prepare('SELECT '+METRIC_SQL+base).get(...args));
 const group=(field)=>db.prepare('SELECT '+field+' AS key,'+METRIC_SQL+base+' GROUP BY '+field+' ORDER BY '+field).all(...args).map(numeric);
 const hourlyRows=db.prepare("SELECT substr(a.created_at,12,2) AS hour,SUM(a.event_count) AS calls,SUM(CASE WHEN a.source='quo' THEN a.event_count ELSE 0 END) AS quo_calls,SUM(CASE WHEN a.outcome='Meeting booked' THEN a.event_count ELSE 0 END) AS meetings"+base+" AND a.channel='call' AND a.direction='outbound' GROUP BY substr(a.created_at,12,2) ORDER BY hour").all(...args);
 const hours=new Map(hourlyRows.map(x=>[x.hour,x])),hourly=Array.from({length:24},(_,i)=>{const hour=String(i).padStart(2,'0'),x=hours.get(hour);return {hour,calls:Number(x?.calls)||0,quo_calls:Number(x?.quo_calls)||0,meetings:Number(x?.meetings)||0};});
 const outcomes=db.prepare('SELECT a.channel,a.direction,a.outcome,SUM(a.event_count) AS count'+base+' GROUP BY a.channel,a.direction,a.outcome ORDER BY a.channel,a.direction,a.outcome').all(...args);
 const sources=db.prepare('SELECT a.source,SUM(a.event_count) AS count'+base+' GROUP BY a.source').all(...args);
 const workers=f.named?group('a.worker'):null;
 const namedRows=workers?(f.worker?[f.worker]:f.roster).map(name=>workers.find(x=>x.key===name)||{key:name,...Object.fromEntries(Object.keys(totals).map(k=>[k,0]))}):null;
 if(workers&&!f.worker){const unknown=workers.find(x=>x.key==='Unassigned');if(unknown&&Number(unknown.events)>0)namedRows.push(unknown);}
 return {from:f.from,to:f.to,totals,hourly,daily:group("substr(a.created_at,1,10)"),agents:group('a.actor_id'),campaigns:group("COALESCE(a.campaign_id,'unassigned')"),outcomes,sources,timezone:'UTC',...(f.named?{worker_roster:f.roster,workers:namedRows}: {})};
}
function route({p,req,res,url,user,office,db,send,readBody,audit}){
 const verb=req.method;
 if(p==='/api/crm/team'&&verb==='GET')return send(res,200,{members:require('./resource-cache').read(db,'crm-roster:'+office,['users','clover_crm_profiles'],30000,()=>roster(db,office)),me:user.id});
 if(p==='/api/crm/profile'&&verb==='PATCH')return readBody(req).then(b=>{
  const v=fields(b,null,{nickname:80,job_title:120,bio:500,accent:7,extension:30}),target=b.daily_target;
  if(!/^#[0-9a-f]{6}$/i.test(v.accent)||!Number.isInteger(target)||target<0||target>10000)fail(400,'Invalid profile preferences');
  db.prepare("INSERT INTO clover_crm_profiles(office_id,user_id,nickname,job_title,bio,accent,extension,daily_target,updated_at) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(office_id,user_id) DO UPDATE SET nickname=excluded.nickname,job_title=excluded.job_title,bio=excluded.bio,accent=excluded.accent,extension=excluded.extension,daily_target=excluded.daily_target,updated_at=excluded.updated_at").run(office,user.id,v.nickname,v.job_title,v.bio,v.accent,v.extension,target,new Date().toISOString());audit(null,user.id,'crm_profile_updated','Own CRM profile');return send(res,200,{profile:roster(db,office).find(x=>x.id===user.id)});
 });
 if(p==='/api/crm/report'&&verb==='GET')return send(res,200,report(db,office,url));
 if(p==='/api/crm/outreach'&&verb==='GET'){
  const f=filters(url,db,office);
  const rows=db.prepare('SELECT a.id,a.lead_id,a.actor_id,a.campaign_id,a.channel,a.direction,a.outcome,a.duration_seconds,a.source,a.notes,a.created_at,l.company,l.contact'+(f.named?','+WORKER+' AS worker':'')+' FROM clover_crm_activity a JOIN clover_crm_leads l ON l.id=a.lead_id AND l.office_id=a.office_id '+f.joins+' WHERE '+f.where+' ORDER BY a.created_at DESC,a.id DESC LIMIT 500').all(...f.args);
  return send(res,200,{events:rows,limit:500});
 }
 if(p==='/api/crm/followups'&&verb==='GET'){
  const rows=db.prepare("SELECT id,company,contact,follow_up,owner_id,campaign_id,stage FROM clover_crm_leads WHERE office_id=? AND flow_removed_at IS NULL AND follow_up<>'' AND do_not_contact=0 AND stage NOT IN ('Won','Lost') ORDER BY follow_up,id LIMIT 500").all(office);
  return send(res,200,{leads:rows,limit:500});
 }
 fail(404,'CRM outreach route not found');
}
module.exports={setup,route,activity,leadDetails,clientDetails,report,exportDaily,CHANNELS};


