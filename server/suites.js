'use strict';
// Commercial allocation ledger, independent of existing paid/manual billing.
const PLANS=Object.freeze({
 office:Object.freeze({label:'Cricket Office',monthlyCents:699,modules:['communities','calendar','todo','cloud','lists','team_hub','communications']}),
 operations:Object.freeze({label:'Cricket Operations',monthlyCents:1999,modules:['clover_crm','workflow_builder','quality_control','case_management','analytics','workforce']}),
 one:Object.freeze({label:'Cricket One',monthlyCents:2499,modules:['communities','calendar','todo','cloud','lists','team_hub','communications','clover_crm','workflow_builder','quality_control','case_management','analytics','workforce']})
});
const keys=Object.keys(PLANS), own=(o,k)=>Object.hasOwn(o,k), plain=o=>o!==null&&typeof o==='object'&&!Array.isArray(o);
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const pilotAllowed=()=>process.env.CRICKET_SUITE_PILOT==='1'&&process.env.NODE_ENV!=='production';
function install(db){db.exec("CREATE TABLE IF NOT EXISTS office_suite_policies (office_id INTEGER PRIMARY KEY REFERENCES offices(id) ON DELETE CASCADE, revision INTEGER NOT NULL CHECK(revision>=1), mode TEXT NOT NULL CHECK(mode IN ('draft','pilot')), allocation_json TEXT NOT NULL, assignments_json TEXT NOT NULL, updated_at TEXT NOT NULL)");}
function read(db,office){const r=db.prepare('SELECT revision,mode,allocation_json,assignments_json,updated_at AS updatedAt FROM office_suite_policies WHERE office_id=?').get(office);return r?{revision:r.revision,mode:r.mode,allocation:JSON.parse(r.allocation_json),assignments:JSON.parse(r.assignments_json),updatedAt:r.updatedAt}:{revision:0,mode:'draft',allocation:{office:0,operations:0,one:0},assignments:[],updatedAt:null};}
function members(db,office){return db.prepare('SELECT id,display_name AS name,role FROM users WHERE office_id=? ORDER BY display_name,id').all(office);}
function validate(body,staff,allowPilot=pilotAllowed()){
 if(!plain(body)||Object.keys(body).length!==4||Object.keys(body).some(k=>!['revision','mode','allocation','assignments'].includes(k))||!Number.isSafeInteger(body.revision)||body.revision<0)fail(400,'Invalid licensing revision');
 if(!['draft','pilot'].includes(body.mode))fail(400,'Choose draft or isolated pilot mode');
 if(body.mode==='pilot'&&!allowPilot)fail(403,'Pilot enforcement is disabled in this environment');
 const a=body.allocation;
 if(!plain(a)||Object.keys(a).length!==3||keys.some(k=>!own(a,k)||!Number.isSafeInteger(a[k])||a[k]<0||a[k]>100000))fail(400,'Enter whole seat quantities from 0 to 100000');
 if(!Array.isArray(body.assignments)||body.assignments.length>staff.length)fail(400,'Invalid employee assignments');
 const ids=new Set(staff.map(u=>u.id)),seen=new Set(),used={office:0,operations:0,one:0};
 const assignments=body.assignments.map(x=>{if(!plain(x)||Object.keys(x).length!==2||!Number.isSafeInteger(x.userId)||!ids.has(x.userId)||seen.has(x.userId)||typeof x.plan!=='string'||!own(PLANS,x.plan))fail(400,'Each assignment must identify one employee of this organization and a valid suite');seen.add(x.userId);used[x.plan]++;return {userId:x.userId,plan:x.plan};});
 for(const k of keys)if(used[k]>a[k])fail(409,'Not enough '+PLANS[k].label+' seats');
 if(body.mode==='pilot'&&staff.some(u=>!seen.has(u.id)))fail(409,'Assign every existing employee before starting a pilot');
 return {revision:body.revision,mode:body.mode,allocation:Object.fromEntries(keys.map(k=>[k,a[k]])),assignments:assignments.sort((x,y)=>x.userId-y.userId)};
}
function summarize(policy,staff){const ids=new Set(staff.map(u=>u.id)),assignments=policy.assignments.filter(x=>ids.has(x.userId)),used={office:0,operations:0,one:0};for(const x of assignments)if(own(used,x.plan))used[x.plan]++;return {...policy,assignments,used,unassigned:staff.length-assignments.length,monthlyEstimateCents:keys.reduce((n,k)=>n+policy.allocation[k]*PLANS[k].monthlyCents,0),currency:'USD',draftPricing:true};}
function allowsPolicy(policy,userId,key){if(policy.mode!=='pilot'||key==='staff_accounts')return true;const plan=policy.assignments.find(x=>x.userId===userId)?.plan;return typeof plan==='string'&&own(PLANS,plan)&&PLANS[plan].modules.includes(key);}
function allows(db,user,key){return Boolean(user?.office?.id)&&allowsPolicy(read(db,user.office.id),user.id,key);}
function snapshot(db,office){const staff=members(db,office);return {officeId:office,plans:PLANS,policy:summarize(read(db,office),staff),employees:staff,pilotAvailable:pilotAllowed(),disclaimer:'Proposed prices only. No charge, invoice or payment activation.'};}
function write(db,office,actor,body){
 db.exec('BEGIN IMMEDIATE');
 try{const old=read(db,office),next=validate(body,members(db,office));if(next.revision!==old.revision)fail(409,'Licensing changed. Reload and review before saving.');
 const now=new Date().toISOString(),revision=old.revision+1;
 if(old.revision===0)db.prepare('INSERT INTO office_suite_policies(office_id,revision,mode,allocation_json,assignments_json,updated_at) VALUES(?,?,?,?,?,?)').run(office,revision,next.mode,JSON.stringify(next.allocation),JSON.stringify(next.assignments),now);
 else {const r=db.prepare('UPDATE office_suite_policies SET revision=?,mode=?,allocation_json=?,assignments_json=?,updated_at=? WHERE office_id=? AND revision=?').run(revision,next.mode,JSON.stringify(next.allocation),JSON.stringify(next.assignments),now,office,old.revision);if(!r.changes)fail(409,'Licensing changed. Reload before saving.');}
 db.prepare('INSERT INTO platform_audit(admin_id,action,office_id,created_at) VALUES(?,?,?,?)').run(actor,'suite_policy:'+next.mode+':revision='+revision,office,now);
 db.exec('COMMIT');return {changedAccess:old.mode==='pilot'||next.mode==='pilot'};}catch(e){db.exec('ROLLBACK');throw e;}
}
async function route({p,req,res,user,db,send,readBody,onAccessChange}){
 if(!user)fail(401,'Sign in required');
 if(p==='/api/subscription/suites'){if(user.role!=='admin'||!user.office?.id)fail(403,'Office administrator required');if(req.method!=='GET')fail(405,'Method not allowed');return send(res,200,snapshot(db,user.office.id));}
 if(user.role!=='platform_admin')fail(403,'Platform administrator required');
 const match=p.match(/^\/api\/platform\/offices\/(\d+)\/suites$/),office=Number(match?.[1]);
 if(!Number.isSafeInteger(office)||office<1||!db.prepare('SELECT id FROM offices WHERE id=?').get(office))fail(404,'Organization not found');
 if(req.method==='GET')return send(res,200,snapshot(db,office));
 if(req.method!=='PUT')fail(405,'Method not allowed');
 const result=write(db,office,user.id,await readBody(req));if(result.changedAccess&&typeof onAccessChange==='function')onAccessChange(office);return send(res,200,snapshot(db,office));
}
module.exports={PLANS,install,read,validate,summarize,allowsPolicy,allows,snapshot,write,route,pilotAllowed};
