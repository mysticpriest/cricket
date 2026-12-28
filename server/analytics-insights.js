'use strict';
const workforce=require('./workforce-overview');
const DAY=86400000;
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const iso=t=>new Date(t).toISOString(),date=t=>iso(t).slice(0,10);
const DEFINITIONS=[
 {key:'verifiedCalls',label:'Verified logged outbound calls',unit:'count',source:'crm',description:'Unique provider call records linked to documented outbound CRM call activity, by completion time. Unlogged calls excluded.'},
 {key:'answeredCalls',label:'Answered verified calls',unit:'count',source:'crm',description:'Verified logged outbound calls marked answered by the provider.'},
 {key:'documentedActivity',label:'Documented CRM activity',unit:'count',source:'crm',description:'Saved CRM activity records across channels, including verified and manually logged activity. Not an additional call count.'},
 {key:'cases',label:'Documented cases',unit:'count',source:'cases',description:'Saved non-deleted cases, by creation time. Not a verified call count.'},
 {key:'reviews',label:'Quality evaluations',unit:'count',source:'quality',description:'Submitted reviews of non-deleted cases, counted by reviewer and review time.'},
 {key:'working',label:'Recorded working time',unit:'ms',source:'workforce',description:'Original attendance events in working status, clipped to the reporting interval.'},
 {key:'break',label:'Recorded break time',unit:'ms',source:'workforce',description:'Original attendance events in break status.'},
 {key:'meeting',label:'Recorded meeting time',unit:'ms',source:'workforce',description:'Original attendance events in meeting status.'},
 {key:'system_issues',label:'Recorded system issue time',unit:'ms',source:'workforce',description:'Original attendance events in system issue status.'},
 {key:'unknown',label:'Unknown attendance time',unit:'ms',source:'workforce',description:'Attendance time without a recognized recorded status; not assumed to be work.'},
 {key:'elapsed',label:'Recorded elapsed attendance',unit:'ms',source:'workforce',description:'Elapsed clock time including all statuses. Excludes call-attribution shifts and approved correction adjustments.'}
];
function periods(params,now){
 const today=date(now),from=params.get('from')||date(Date.parse(today+'T00:00:00Z')-6*DAY),to=params.get('to')||today;
 const r=workforce.range(from,to);if(to>today)fail(400,'Reporting dates cannot be in the future');
 const end=Math.min(r.end,now),span=r.end-r.start,previousStart=r.start-span;
 return {current:{from,to,start:r.start,end},previous:{from:date(previousStart),to:date(r.start-DAY),start:previousStart,end:previousStart+Math.max(0,end-r.start)},partial:end<r.end};
}
function feedbackSummary(db,office,employee,period,now){
 const rows=db.prepare("SELECT COALESCE(s.revision,-1) AS revision,COUNT(*) AS n,SUM(r.score) AS points,SUM(CASE WHEN k.acknowledged_at IS NOT NULL THEN 1 ELSE 0 END) AS acknowledged,SUM(CASE WHEN r.decision='flagged' THEN 1 ELSE 0 END) AS flagged,SUM(CASE WHEN r.decision='coaching' THEN 1 ELSE 0 END) AS coaching,SUM(CASE WHEN k.status='open' THEN 1 ELSE 0 END) AS open_count,SUM(CASE WHEN k.status='submitted' THEN 1 ELSE 0 END) AS submitted,SUM(CASE WHEN k.status='completed' THEN 1 ELSE 0 END) AS completed,SUM(CASE WHEN k.status='open' AND k.due_date<? THEN 1 ELSE 0 END) AS overdue FROM reviews r JOIN cases c ON c.id=r.case_id AND c.office_id=r.office_id LEFT JOIN qc_review_scorecards s ON s.review_id=r.id AND s.office_id=r.office_id LEFT JOIN qc_coaching k ON k.review_id=r.id AND k.office_id=r.office_id WHERE r.office_id=? AND c.deleted_at IS NULL AND r.created_at>=? AND r.created_at<?"+(employee===null?'':' AND c.agent_id=?')+" GROUP BY COALESCE(s.revision,-1) ORDER BY COALESCE(s.revision,-1)").all(date(now),office,iso(period.start),iso(period.end),...(employee===null?[]:[employee]));
 const totals={evaluations:0,acknowledged:0,flagged:0,coaching:0,open:0,submitted:0,completed:0,overdue:0};
 const standards=rows.map(r=>{totals.evaluations+=Number(r.n);for(const k of ['acknowledged','flagged','coaching','submitted','completed','overdue'])totals[k]+=Number(r[k]||0);totals.open+=Number(r.open_count||0);return {revision:r.revision===-1?null:r.revision,count:Number(r.n),average:Math.round(Number(r.points)/Number(r.n)*10)/10};});
 return {...totals,standards,cohort:'review_created_in_selected_period',stateAsOf:iso(now)};
}
function report(db,user,params,hasAccess,now=Date.now(),options={}){
 if(!user?.office?.id||!['admin','agent','qc'].includes(user.role))fail(403,'Office employee account required');
 const office=user.office.id,admin=user.role==='admin',p=periods(params,now);
 const roster=db.prepare('SELECT id,display_name AS name,role FROM users WHERE office_id=?'+(admin?'':' AND id=?')+' ORDER BY display_name,id').all(...(admin?[office]:[office,user.id]));
 const raw=params.get('employee')||'';let employee=admin?null:user.id;
 if(raw){if(!/^[1-9]\d{0,14}$/.test(raw)||!Number.isSafeInteger(Number(raw))||!roster.some(r=>r.id===Number(raw)))fail(400,'Employee is not in your reporting scope');employee=Number(raw);}
 const available={crm:['admin','agent'].includes(user.role)&&hasAccess('clover_crm'),cases:hasAccess('case_management'),quality:['admin','qc'].includes(user.role)&&hasAccess('quality_control')&&hasAccess('case_management'),workforce:hasAccess('workforce')};
 const metrics=DEFINITIONS.filter(m=>available[m.source]),zero=()=>Object.fromEntries(metrics.map(m=>[m.key,0]));
 const people=roster.filter(x=>employee===null||x.id===employee);
 function aggregate(period){
  const totals=zero(),days=Array.from({length:Math.round((Date.parse(period.to+'T00:00:00Z')-Date.parse(period.from+'T00:00:00Z'))/DAY)+1},(_,i)=>({date:date(period.start+i*DAY),...Object.fromEntries(metrics.filter(m=>m.unit==='count').map(m=>[m.key,0]))}));
  const byDay=new Map(days.map(x=>[x.date,x])),byEmployee=new Map(people.map(x=>[x.id,{id:x.id,name:x.name,...zero()}]));
  const grouped=(sql,actor,stamp,extra=[])=>db.prepare(sql+' AND '+stamp+'>=? AND '+stamp+'<?'+(employee===null?'':' AND '+actor+'=?')+' GROUP BY day,employeeId').all(office,...extra,iso(period.start),iso(period.end),...(employee===null?[]:[employee]));
  function apply(key,rows,field='n'){for(const r of rows){const v=Number(r[field]||0);totals[key]+=v;const day=byDay.get(r.day),emp=byEmployee.get(r.employeeId);if(day)day[key]+=v;if(emp)emp[key]+=v;}}
  if(available.crm){
   const verified=grouped("SELECT substr(q.completed_at,1,10) AS day,q.actor_id AS employeeId,COUNT(*) AS n,SUM(CASE WHEN q.answered=1 THEN 1 ELSE 0 END) AS answered FROM crm_quo_calls q JOIN clover_crm_activity a ON a.id=q.activity_id AND a.office_id=q.office_id AND a.actor_id=q.actor_id WHERE q.office_id=? AND a.channel='call' AND a.direction='outbound'",'q.actor_id','q.completed_at');
   apply('verifiedCalls',verified);apply('answeredCalls',verified,'answered');
   apply('documentedActivity',grouped('SELECT substr(a.created_at,1,10) AS day,a.actor_id AS employeeId,COUNT(*) AS n FROM clover_crm_activity a WHERE a.office_id=?','a.actor_id','a.created_at'));
   // Historical aggregates are whole UTC hours; exclude an incomplete archived
   // hour instead of guessing how many calls occurred inside it.
   if(db.prepare('PRAGMA table_info(crm_archive_activity)').all().length){
    const end=iso(Math.floor(period.end/3600000)*3600000),extra=employee===null?[]:[employee],scope=employee===null?'':' AND actor_id=?';
    const archived=db.prepare("SELECT substr(completed_at,1,10) AS day,actor_id AS employeeId,SUM(calls) AS n,SUM(answered) AS answered FROM crm_archive_verified WHERE office_id=? AND completed_at>=? AND completed_at<?"+scope+" GROUP BY day,employeeId").all(office,iso(period.start),end,...extra);
    apply('verifiedCalls',archived);apply('answeredCalls',archived,'answered');
    apply('documentedActivity',db.prepare("SELECT substr(created_at,1,10) AS day,actor_id AS employeeId,SUM(event_count) AS n FROM crm_archive_activity WHERE office_id=? AND created_at>=? AND created_at<?"+scope+" GROUP BY day,employeeId").all(office,iso(period.start),end,...extra));
    if(period.end%3600000!==0){
     const incomplete=db.prepare('SELECT 1 AS n FROM crm_archive_activity WHERE office_id=? AND created_at=?'+scope+' LIMIT 1').get(office,end,...extra)||db.prepare('SELECT 1 AS n FROM crm_archive_verified WHERE office_id=? AND completed_at=?'+scope+' LIMIT 1').get(office,end,...extra);
     if(incomplete)period.archivedPartialHourExcluded=true;
    }
   }

  }
  if(available.cases)apply('cases',grouped('SELECT substr(c.created_at,1,10) AS day,c.agent_id AS employeeId,COUNT(*) AS n FROM cases c WHERE c.office_id=? AND c.deleted_at IS NULL','c.agent_id','c.created_at'));
  if(available.quality)apply('reviews',grouped('SELECT substr(r.created_at,1,10) AS day,r.reviewer_id AS employeeId,COUNT(*) AS n FROM reviews r JOIN cases c ON c.id=r.case_id AND c.office_id=r.office_id WHERE r.office_id=? AND c.deleted_at IS NULL','r.reviewer_id','r.created_at'));
  if(available.workforce){
   const u=new URL('http://localhost/?'+new URLSearchParams({from:period.from,to:period.to}));
   const work=workforce.overview(db,user,u,period.end);
   for(const row of work.rows){if(employee!==null&&row.userId!==employee)continue;const emp=byEmployee.get(row.userId);for(const m of metrics.filter(m=>m.source==='workforce')){totals[m.key]+=row[m.key];if(emp)emp[m.key]+=row[m.key];}}
  }
  return {totals,daily:days,employees:[...byEmployee.values()]};
 }
 return {generatedAt:iso(now),scope:admin?'organization':'personal',employee,roster,available,metrics,periods:p,current:aggregate(p.current),previous:aggregate(p.previous),feedback:options.includeFeedback!==false&&hasAccess('quality_control')&&hasAccess('case_management')?feedbackSummary(db,office,employee,p.current,now):null};
}
module.exports={periods,report,feedbackSummary,DEFINITIONS};

