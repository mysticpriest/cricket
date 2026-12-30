'use strict';
// Versioned, read-only transfer format for independent business intelligence tools.
// Export only office-level business metadata and aggregates, never prospect/event/credential records.
const outreach=require('./crm-outreach'),shifts=require('./crm-staff-shifts');
const DAY=86400000,MAX_DAYS=31,MAX_ROWS=25000;
const METRICS=['events','outbound_calls','inbound_calls','connected_calls','call_seconds','timed_calls','email_attempts','email_bounces','emails_sent','email_replies','message_attempts','message_delivery_failures','messages_sent','message_replies','qualified_outcomes','meeting_outcomes','opt_outs','conversations','positive_calls','call_meetings','callbacks','voicemails','verified_outbound_calls'];
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
function day(v){if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||!Number.isFinite(Date.parse(v+'T00:00:00Z'))||new Date(v+'T00:00:00Z').toISOString().slice(0,10)!==v)fail(400,'Choose valid UTC dates.');return Date.parse(v+'T00:00:00Z');}
const utc=t=>new Date(t).toISOString().slice(0,10);
const stamp=t=>new Date(t).toISOString();
function num(v){const n=Number(v??0);if(!Number.isSafeInteger(n)||n<0)fail(500,'An aggregate metric is outside the supported range.');return n;}
function zero(){return Object.fromEntries(METRICS.map(k=>[k,0]));}
function data(db,office,url,now=Date.now()){
 const q=url?.searchParams||new URLSearchParams(),from=q.get('from'),to=q.get('to'),start=day(from),last=day(to),end=last+DAY;
 if(start>last||end-start>MAX_DAYS*DAY||last>day(utc(now)))fail(400,'Choose a UTC range of 1–31 days ending no later than today.');
 // Only full-office snapshots are accepted; silently ignoring a filter could mislead importers.
 if([...q.keys()].some(k=>!['from','to'].includes(k))||q.getAll('from').length!==1||q.getAll('to').length!==1)fail(400,'Export a complete office date range without additional filters.');
 const mode=shifts.allowed(db,office)?shifts.policy(db,office).mode:'disabled';
 const names=new Map(db.prepare("SELECT id,display_name FROM users WHERE office_id=? AND role IN ('agent','admin') ORDER BY id").all(office).map(u=>[String(u.id),String(u.display_name||'Employee')]));
 const people=new Map(),add=(id,name,kind)=>{if(!people.has(id))people.set(id,{id,name,kind});return id;};
 function employee(key){
  key=String(key??'Unassigned');
  if(mode==='legacy'){if(key==='Unassigned')return add('unassigned','Unassigned','unassigned');return add('work-as:'+key,key,'work_as');}
  if(key==='unassigned')return add('unassigned','Unassigned','unassigned');
  return add('account:'+key,names.get(key)||'Former employee (#'+key+')','account');
 }
 if(mode==='legacy')for(const name of shifts.reportRoster(db,office))employee(name);
 else for(const id of names.keys())employee(id);
 const clients=db.prepare('SELECT id,name FROM clover_crm_clients WHERE office_id=? ORDER BY id').all(office).map(c=>({id:String(c.id),name:c.name}));
 const campaigns=db.prepare('SELECT id,client_id,name,monthly_target,active FROM clover_crm_campaigns WHERE office_id=? ORDER BY id').all(office).map(c=>({id:String(c.id),client_id:String(c.client_id),name:c.name,monthly_target:num(c.monthly_target),active:Boolean(Number(c.active))}));
 const known=new Set(campaigns.map(c=>c.id));
 const records=outreach.exportDaily(db,office,stamp(start),stamp(end),mode,MAX_ROWS);
 if(records.length>MAX_ROWS)fail(413,'Too many aggregate rows. Export a shorter date range.');
 const totals=zero(),activity_daily=records.map(r=>{
  const campaign_id=r.campaign_id==null?null:String(r.campaign_id);
  if(campaign_id&&!known.has(campaign_id)){campaigns.push({id:campaign_id,client_id:null,name:'Historical campaign',monthly_target:null,active:false});known.add(campaign_id);}
  const metrics=Object.fromEntries(METRICS.map(k=>[k,num(r[k])]));
  for(const k of METRICS)totals[k]=num(totals[k]+metrics[k]);
  return {day:r.day,employee_id:employee(r.employee_key),campaign_id,metrics};
 });
 // Closed shifts only. Count starts on their UTC date and split worked seconds
 // at UTC midnight. Active shifts are deliberately excluded as incomplete.
 const shiftsByDay=new Map(),shift_daily=[];
 if(mode!=='disabled'){
  const rows=db.prepare("SELECT actor_id,worker,started_at,ended_at FROM crm_staff_shifts WHERE office_id=? AND ended_at IS NOT NULL AND started_at<? AND ended_at>? ORDER BY started_at,id LIMIT ?").all(office,stamp(end),stamp(start),MAX_ROWS+1);
  if(rows.length>MAX_ROWS)fail(413,'Too many shift rows. Export a shorter date range.');
  function bucket(date,id){const key=JSON.stringify([date,id]);let r=shiftsByDay.get(key);if(!r){r={day:date,employee_id:id,closed_shifts_started:0,closed_shift_seconds:0};shiftsByDay.set(key,r);}return r;}
  for(const s of rows){
   const a=Date.parse(s.started_at),b=Math.min(Date.parse(s.ended_at),now),id=employee(mode==='legacy'?s.worker:s.actor_id);
   if(!Number.isFinite(a)||!Number.isFinite(b)||b<a)continue;
   if(a>=start&&a<end)bucket(utc(a),id).closed_shifts_started++;
   // Count elapsed whole seconds without double-rounding across midnight.
   let x=Math.max(start,a),stop=Math.min(end,b);
   while(x<stop){const step=Math.min(stop,Math.floor(x/DAY)*DAY+DAY),r=bucket(utc(x),id);r.closed_shift_seconds+=Math.floor((step-a)/1000)-Math.floor((x-a)/1000);x=step;}
  }
  shift_daily.push(...shiftsByDay.values());shift_daily.sort((a,b)=>a.day.localeCompare(b.day)||a.employee_id.localeCompare(b.employee_id));
  if(shift_daily.length>MAX_ROWS)fail(413,'Too many shift aggregates. Export a shorter date range.');
 }
 return {schema:'cricket.cloveros.analytics',schema_version:1,source:'cricket',source_office_id:String(office),exported_at:stamp(now),range:{from,to,timezone:'UTC',inclusive:true},coverage:{full_office:true,activity:'documented_activity_including_archived_rollups',employee_mode:mode,shift_data_available:mode!=='disabled',shift_data:'closed_only',current_day_provisional:to===utc(now)},clients,campaigns,employees:[...people.values()],activity_daily,shift_daily,totals};
}
function route({db,office,user,url,send,res}){
 if(user?.role!=='admin'||Number(user.office?.id)!==Number(office))fail(403,'Only office administrators can export CloverOS analytics.');
 return send(res,200,data(db,office,url));
}
module.exports={route,data,METRICS};
