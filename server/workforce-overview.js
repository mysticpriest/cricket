'use strict';
const DAY=86400000;
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
function day(value){if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))fail(400,'Use UTC calendar dates');const t=Date.parse(value+'T00:00:00Z');if(!Number.isFinite(t)||new Date(t).toISOString().slice(0,10)!==value)fail(400,'Invalid calendar date');return t;}
function range(from,to){const start=day(from),end=day(to)+DAY;if(end<=start||end-start>31*DAY)fail(400,'Choose a range of 1–31 calendar days');return {start,end};}
const statuses={start_shift:'working',break:'break',meeting:'meeting',system_issues:'system_issues',end_shift:'ended'};
function durations(shift,events,start,end,now){
 const a=Math.max(start,Number(shift.startedAt)),b=Math.min(end,Number(shift.endedAt??now),now);
 const totals={working:0,break:0,meeting:0,system_issues:0,unknown:0};
 if(b<=a)return {...totals,elapsed:0};
 let cursor=Number(shift.startedAt),state='unknown';
 function add(t){const overlap=Math.max(0,Math.min(t,b)-Math.max(cursor,a));totals[state==='ended'?'unknown':state]+=overlap;cursor=t;}
 for(const e of events){const t=Number(e.createdAt);if(!Number.isFinite(t)||t<cursor||t>b)continue;add(t);state=Object.hasOwn(statuses,e.action)?statuses[e.action]:'unknown';}
 add(b);return {...totals,elapsed:b-a};
}
function overlap(db,office,user,start,end){return db.prepare('SELECT id FROM ops_schedules WHERE office_id=? AND user_id=? AND start_at<? AND end_at>? LIMIT 1').get(office,user,end,start);}
function overview(db,user,url,now=Date.now()){
 const p=url.searchParams,today=new Date(now).toISOString().slice(0,10),r=range(p.get('from')||today,p.get('to')||today),office=user.office.id,admin=user.role==='admin';
 const roster=db.prepare('SELECT id,display_name AS name,role FROM users WHERE office_id=?'+(admin?'':' AND id=?')+' ORDER BY display_name,id').all(...(admin?[office]:[office,user.id]));
 const scope=admin?'':' AND s.user_id=?',args=admin?[office]:[office,user.id];
 const shifts=db.prepare('SELECT s.id,s.user_id AS userId,u.display_name AS employee,s.started_at AS startedAt,s.ended_at AS endedAt,s.status FROM work_shifts s JOIN users u ON u.id=s.user_id AND u.office_id=s.office_id WHERE s.office_id=?'+scope+' AND s.started_at<? AND (s.ended_at IS NULL OR s.ended_at>?) ORDER BY s.started_at DESC,s.id DESC LIMIT 5001').all(...args,r.end,r.start);
 if(shifts.length>5000)fail(400,'Too many records in this range. Choose fewer days.');
 const events=db.prepare('SELECT e.shift_id AS shiftId,e.action,e.created_at AS createdAt FROM work_shift_events e JOIN work_shifts s ON s.id=e.shift_id AND s.office_id=e.office_id AND s.user_id=e.user_id WHERE s.office_id=?'+scope+' AND s.started_at<? AND (s.ended_at IS NULL OR s.ended_at>?) AND e.created_at<=? ORDER BY e.created_at,e.id LIMIT 100001').all(...args,r.end,r.start,Math.min(r.end,now));
 if(events.length>100000)fail(400,'Too many clock events. Choose fewer days.');
 const by=new Map();for(const e of events){if(!by.has(e.shiftId))by.set(e.shiftId,[]);by.get(e.shiftId).push(e);}
 const rows=shifts.map(s=>({...s,...durations(s,by.get(s.id)||[],r.start,r.end,now)}));
 const schedules=db.prepare('SELECT s.id,s.user_id AS userId,u.display_name AS employee,s.start_at AS startAt,s.end_at AS endAt,s.notes FROM ops_schedules s JOIN users u ON u.id=s.user_id AND u.office_id=s.office_id WHERE s.office_id=?'+scope+' AND s.start_at<? AND s.end_at>? ORDER BY s.start_at,s.id LIMIT 5001').all(...args,r.end,r.start);
 if(schedules.length>5000)fail(400,'Too many schedules. Choose fewer days.');
 const active=db.prepare('SELECT s.id,s.user_id AS userId,s.started_at AS startedAt,s.status,s.updated_at AS updatedAt FROM work_shifts s WHERE s.office_id=?'+scope+' AND s.ended_at IS NULL').all(...args);
 const totals={elapsed:0,working:0,break:0,meeting:0,system_issues:0,unknown:0};for(const row of rows)for(const k of Object.keys(totals))totals[k]+=row[k];
 return {range:r,serverTime:now,canManage:admin,roster,active,rows,schedules,totals,own:active.find(s=>s.userId===user.id)||null};
}
module.exports={range,durations,overlap,overview};
