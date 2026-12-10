'use strict';
// Separate campaign-scoped client identities. Never use a staff session as a client credential.
const {randomBytes,randomUUID,createHash}=require('node:crypto');
const {snapshot}=require('./crm-appointments');
const modules=require('./modules');
const profiles=require('./operating-profile');
const space=require('./client-space');
const accounts=require('./client-identity');
const PLANS={standard:10,business:15,enterprise:35};
const DAY=86400000,COOKIE='cricket_client_session';
const hash=s=>createHash('sha256').update(s).digest('hex');
const secret=()=>randomBytes(32).toString('base64url');
const stamp=()=>new Date().toISOString();
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const validId=s=>typeof s==='string'&&/^[a-f0-9-]{36}$/i.test(s);
const validEmail=s=>typeof s==='string'&&s.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
function field(v,max,min=1){if(typeof v!=='string'||v.trim().length<min||v.trim().length>max)fail(400,'Invalid or missing field');return v.trim();}
const POLICY_VERSION="2026-12-07";
const TERMS_VERSION="2026-12-08";
function setup(db){
 db.exec("CREATE TABLE IF NOT EXISTS client_access_grants(id TEXT PRIMARY KEY,office_id INTEGER NOT NULL REFERENCES offices(id),campaign_id TEXT NOT NULL,label TEXT NOT NULL,secret_hash TEXT NOT NULL UNIQUE,created_by INTEGER NOT NULL REFERENCES users(id),created_at TEXT NOT NULL,expires_at INTEGER NOT NULL,revoked_at TEXT,FOREIGN KEY(office_id,campaign_id) REFERENCES clover_crm_campaigns(office_id,id));"+
 "CREATE INDEX IF NOT EXISTS idx_client_grants_office ON client_access_grants(office_id,campaign_id);"+
 "CREATE TABLE IF NOT EXISTS client_access_sessions(token_hash TEXT PRIMARY KEY,grant_id TEXT NOT NULL REFERENCES client_access_grants(id) ON DELETE CASCADE,expires_at INTEGER NOT NULL);"+
 "CREATE INDEX IF NOT EXISTS idx_client_session_exp ON client_access_sessions(expires_at);"+
 "CREATE TABLE IF NOT EXISTS signup_requests(id TEXT PRIMARY KEY,company TEXT NOT NULL,contact TEXT NOT NULL,email TEXT NOT NULL,plan TEXT NOT NULL CHECK(plan IN ('standard','business','enterprise')),status TEXT NOT NULL CHECK(status IN ('pending','provisioned','declined')),created_at TEXT NOT NULL,reviewed_at TEXT,office_id INTEGER REFERENCES offices(id));"+
 "CREATE INDEX IF NOT EXISTS idx_signup_status ON signup_requests(status,created_at);"+
 "CREATE TABLE IF NOT EXISTS office_plan_selection(office_id INTEGER PRIMARY KEY REFERENCES offices(id) ON DELETE CASCADE,plan TEXT NOT NULL CHECK(plan IN ('standard','business','enterprise')),status TEXT NOT NULL CHECK(status IN ('preview','manual_active','paused')),updated_at TEXT NOT NULL)");
 for(const [name,definition] of [["privacy_version","TEXT NOT NULL DEFAULT ''"],["privacy_ack_at","TEXT NOT NULL DEFAULT ''"],["terms_version","TEXT NOT NULL DEFAULT ''"],["terms_ack_at","TEXT NOT NULL DEFAULT ''"]])if(!db.prepare("PRAGMA table_info(signup_requests)").all().some(c=>c.name===name))db.exec("ALTER TABLE signup_requests ADD COLUMN "+name+" "+definition);
 db.exec("CREATE TABLE IF NOT EXISTS privacy_requests(id TEXT PRIMARY KEY,email TEXT NOT NULL,category TEXT NOT NULL,message TEXT NOT NULL,privacy_version TEXT NOT NULL,created_at TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'pending',resolved_at TEXT,resolved_by INTEGER REFERENCES platform_admins(id)); CREATE INDEX IF NOT EXISTS idx_privacy_requests_status ON privacy_requests(status,created_at)");
 if(!db.prepare('PRAGMA table_info(signup_requests)').all().some(c=>c.name==='operating_profile_json'))db.exec("ALTER TABLE signup_requests ADD COLUMN operating_profile_json TEXT NOT NULL DEFAULT ''");
 profiles.setup(db);
 space.setup(db);
 accounts.setup(db);
}
function cookie(value,secure,clear=false){return COOKIE+'='+value+'; Path=/api/client/; HttpOnly; SameSite=Strict'+(secure?'; Secure':'')+(clear?'; Max-Age=0':'');}
function token(req){const item=String(req.headers.cookie||'').split(';').map(v=>v.trim()).find(v=>v.startsWith(COOKIE+'='));const value=item?.slice(COOKIE.length+1);return /^[A-Za-z0-9_-]{43}$/.test(value||'')?value:null;}
function grant(db,id){return db.prepare('SELECT g.id,g.office_id,g.campaign_id,g.label,g.expires_at,g.revoked_at,o.active AS office_active,o.name AS office_name,o.slug AS office_slug FROM client_access_grants g JOIN offices o ON o.id=g.office_id WHERE g.id=?').get(id);}
function allowed(db,g){return g&&!g.revoked_at&&g.expires_at>Date.now()&&g.office_active===1&&modules.has(db,g.office_id,'clover_crm');}
function clientSession(db,req){const t=token(req);if(!t)fail(401,'Client access required');const s=db.prepare('SELECT grant_id FROM client_access_sessions WHERE token_hash=? AND expires_at>?').get(hash(t),Date.now());const g=s&&grant(db,s.grant_id);if(!allowed(db,g))fail(401,'Client access expired or revoked');return g;}
function officeAdmin(user){if(!user)fail(401,'Sign in required');if(user.role!=='admin'||!user.office?.id)fail(403,'Office administrator required');return user.office.id;}
function platform(user){if(!user)fail(401,'Sign in required');if(user.role!=='platform_admin')fail(403,'Platform administrator required');}
const buckets=new Map();
function rate(name,max,period){const t=Date.now();let b=buckets.get(name);if(!b||t-b.start>=period){b={start:t,count:0};buckets.set(name,b);}if(++b.count>max)fail(429,'Too many requests; try again later');}
function plan(db,office){const row=db.prepare('SELECT plan,status,updated_at FROM office_plan_selection WHERE office_id=?').get(office);return {...(row||{plan:null,status:'preview',updated_at:null}),monthlyUsd:row?PLANS[row.plan]:null,currency:'USD',billingEnabled:false};}
function assignPlan(db,office,value,status){if(!Object.hasOwn(PLANS,value)||!['preview','manual_active','paused'].includes(status))fail(400,'Choose a valid plan and status');db.prepare('INSERT INTO office_plan_selection(office_id,plan,status,updated_at) VALUES(?,?,?,?) ON CONFLICT(office_id) DO UPDATE SET plan=excluded.plan,status=excluded.status,updated_at=excluded.updated_at').run(office,value,status,stamp());}
function requestForOffice(db,id,email){if(!validId(id))fail(400,'Invalid registration request');const r=db.prepare("SELECT * FROM signup_requests WHERE id=? AND status='pending'").get(id);if(!r||r.email!==email)fail(409,'Pending request does not match the administrator email');return r;}
function finishRequest(db,id,office){const changed=db.prepare("UPDATE signup_requests SET status='provisioned',office_id=?,reviewed_at=? WHERE id=? AND status='pending'").run(office,stamp(),id);if(!changed.changes)fail(409,'Registration already processed');}
async function route({p,req,res,url,user,db,send,readBody,secure,audit}){
 const verb=req.method;
 const issueSession=g=>{const t=secret();db.prepare('DELETE FROM client_access_sessions WHERE expires_at<=?').run(Date.now());const prior=token(req);if(prior)db.prepare('DELETE FROM client_access_sessions WHERE token_hash=?').run(hash(prior));db.prepare('INSERT INTO client_access_sessions(token_hash,grant_id,expires_at) VALUES(?,?,?)').run(hash(t),g.id,Math.min(g.expires_at,Date.now()+8*3600000));return t;};
 if(p==='/api/client/enroll'&&verb==='POST'){rate('client-login',120,60000);const t=await accounts.enroll(db,await readBody(req),grant,allowed,issueSession);return send(res,200,{ok:true},{'Set-Cookie':cookie(t,secure)});}
 if(p==='/api/client/login'&&verb==='POST'){
  rate('client-login',120,60000);
  const b=await readBody(req),code=b?.code;
  if(b?.mode==='account'){const t=await accounts.authenticate(db,b,grant,allowed,issueSession);return send(res,200,{ok:true},{'Set-Cookie':cookie(t,secure)});}
  if(typeof code!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(code))fail(401,'Invalid or expired access code');
  const row=db.prepare('SELECT id FROM client_access_grants WHERE secret_hash=?').get(hash(code)),g=row&&grant(db,row.id);
  if(!allowed(db,g)||accounts.read(db,g.id))fail(401,'Invalid or expired access code');
  const t=issueSession(g);return send(res,200,{ok:true},{'Set-Cookie':cookie(t,secure)});
 }
 if(p==='/api/client/logout'&&verb==='POST'){const t=token(req);if(t)db.prepare('DELETE FROM client_access_sessions WHERE token_hash=?').run(hash(t));return send(res,200,{ok:true},{'Set-Cookie':cookie('',secure,true)});}
 if(p==='/api/client/report'&&verb==='GET'){rate('client-report',360,60000);const g=clientSession(db,req),settings=space.read(db,g.office_id,g.campaign_id);return send(res,200,{...space.redact(snapshot(db,g.office_id,g.campaign_id,url),settings),provider:{name:g.office_name,brand:settings.theme},portal:{title:settings.title||g.office_name,welcome:settings.welcome,theme:settings.theme},access:{label:g.label,mode:accounts.read(db,g.id)?'account':'code',expiresAt:g.expires_at}});}
 if(p==='/api/client/requests'&&['GET','POST'].includes(verb)){rate('client-requests',360,60000);const g=clientSession(db,req);if(!space.read(db,g.office_id,g.campaign_id).requests)fail(403,'Client requests are disabled');if(verb==='GET')return send(res,200,{requests:space.clientRequests(db,g)});const body=await readBody(req);const live=clientSession(db,req);if(live.id!==g.id)fail(401,'Client access changed');const result=space.createRequest(db,live,body);return send(res,result.duplicate?200:201,result);}
 const portal=p.match(/^\/api\/crm\/client-access\/space\/([a-f0-9-]{36})(?:\/(requests)(?:\/([a-f0-9-]{36})\/resolve)?)?$/i);
 if(portal){const office=officeAdmin(user),campaign=portal[1];space.ensureCampaign(db,office,campaign);
  if(!portal[2]&&verb==='GET')return send(res,200,{settings:space.read(db,office,campaign)});
  if(!portal[2]&&verb==='PUT')return send(res,200,{settings:space.save(db,office,campaign,user.id,await readBody(req),audit)});
  if(portal[2]&&!portal[3]&&verb==='GET')return send(res,200,{requests:space.inbox(db,office,campaign)});
  if(portal[3]&&verb==='POST')return send(res,200,space.resolve(db,office,campaign,portal[3],user.id,await readBody(req),audit));
  fail(405,'Method not allowed');
 }
 if(p.startsWith('/api/client/'))fail(404,'Unknown client endpoint');
 if(p==='/api/crm/client-access'&&verb==='GET'){
  const office=officeAdmin(user);
  return send(res,200,{grants:db.prepare('SELECT g.id,g.campaign_id,g.label,g.created_at,g.expires_at,g.revoked_at,CASE WHEN c.grant_id IS NULL THEN \'code\' ELSE \'account\' END AS mode,c.enrolled_at FROM client_access_grants g LEFT JOIN client_account_credentials c ON c.grant_id=g.id WHERE g.office_id=? ORDER BY g.created_at DESC LIMIT 200').all(office)});
 }
 if(p==='/api/crm/client-access'&&verb==='POST'){
  const office=officeAdmin(user),b=await readBody(req);
  if(!modules.has(db,office,'clover_crm'))fail(403,'CRM disabled');
  if(!validId(b?.campaign_id)||!db.prepare('SELECT id FROM clover_crm_campaigns WHERE office_id=? AND id=?').get(office,b.campaign_id))fail(404,'Campaign not found');
  const label=field(b.label,100),days=b.days??30;if(![1,7,30].includes(days))fail(400,'Choose 1, 7 or 30 days');
  const mode=b.mode??'code';if(!['code','account'].includes(mode))fail(400,'Choose an access mode');
  const id=randomUUID(),code=secret(),expires=Date.now()+days*DAY;
  db.exec('BEGIN IMMEDIATE');try{db.prepare('INSERT INTO client_access_grants(id,office_id,campaign_id,label,secret_hash,created_by,created_at,expires_at) VALUES(?,?,?,?,?,?,?,?)').run(id,office,b.campaign_id,label,hash(code),user.id,stamp(),expires);
  if(mode==='account')accounts.create(db,id);
  audit(null,user.id,'client_access_created','Grant '+id);db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}
  return send(res,201,{id,code,expires_at:expires,mode});
 }
 const reset=p.match(/^\/api\/crm\/client-access\/([a-f0-9-]{36})\/reset-invitation$/i);
 if(reset&&verb==='POST'){const office=officeAdmin(user);return send(res,200,accounts.reset(db,office,reset[1],grant,allowed,audit,user.id));}
 const revoke=p.match(/^\/api\/crm\/client-access\/([a-f0-9-]{36})\/revoke$/i);
 if(revoke&&verb==='POST'){
  const office=officeAdmin(user),g=grant(db,revoke[1]);if(!g||g.office_id!==office)fail(404,'Access grant not found');
  db.exec('BEGIN IMMEDIATE');try{
   db.prepare('UPDATE client_access_grants SET revoked_at=? WHERE id=? AND office_id=? AND revoked_at IS NULL').run(stamp(),g.id,office);
   db.prepare('DELETE FROM client_access_sessions WHERE grant_id=?').run(g.id);
   audit(null,user.id,'client_access_revoked','Grant '+g.id);db.exec('COMMIT');
  }catch(e){db.exec('ROLLBACK');throw e;}
  return send(res,200,{ok:true});
 }
 if(p==='/api/register/request'&&verb==='POST'){
  rate('signup',40,3600000);
  const b=await readBody(req);
  if(b?.website)return send(res,202,{ok:true});
  if(b?.privacy_ack!==POLICY_VERSION)fail(400,'Read and acknowledge the current privacy notice');
  if(b?.terms_ack!==TERMS_VERSION)fail(400,'Read and agree to the current Terms of Service');
  const company=field(b?.company,80,3),contact=field(b?.contact,80,2),email=field(b?.email,254).toLowerCase(),selected=b?.plan;
  if(!validEmail(email)||!Object.hasOwn(PLANS,selected)||!/^[\p{L}\p{M}][\p{L}\p{M} .'-]*$/u.test(contact))fail(400,'Enter a valid name, email and plan');
  const operating=b.operating_profile===undefined?null:profiles.validate(b.operating_profile);
  db.exec('BEGIN IMMEDIATE');try{
   // Generic acknowledgement prevents account discovery; requests never provision accounts automatically.
   if(!db.prepare("SELECT id FROM signup_requests WHERE email=? AND status='pending'").get(email))
    db.prepare("INSERT INTO signup_requests(id,company,contact,email,plan,status,created_at,privacy_version,privacy_ack_at,terms_version,terms_ack_at,operating_profile_json) VALUES(?,?,?,?,?,'pending',?,?,?,?,?,?)").run(randomUUID(),company,contact,email,selected,stamp(),POLICY_VERSION,stamp(),TERMS_VERSION,stamp(),operating?JSON.stringify(operating):'');
   db.exec('COMMIT');
  }catch(e){db.exec('ROLLBACK');throw e;}
  return send(res,202,{ok:true});
 }
 if(p==='/api/privacy/request'&&verb==='POST'){
  rate('privacy',40,3600000);const b=await readBody(req);if(b?.website)return send(res,202,{ok:true,reference:randomUUID()});
  if(b?.privacy_ack!==POLICY_VERSION)fail(400,'Read and acknowledge the current privacy notice');
  const email=field(b?.email,254).toLowerCase(),category=b?.category,message=field(b?.message,2000);
  if(!validEmail(email)||!['access','correction','deletion','restriction','portability','withdrawal','accessibility','billing','copyright','other'].includes(category))fail(400,'Enter a valid email and request type');
  const id=randomUUID();db.prepare("INSERT INTO privacy_requests(id,email,category,message,privacy_version,created_at,status) VALUES(?,?,?,?,?,?,'pending')").run(id,email,category,message,POLICY_VERSION,stamp());return send(res,202,{ok:true,reference:id});
 }
 if(p==='/api/platform/privacy-requests'&&verb==='GET'){platform(user);return send(res,200,{requests:db.prepare("SELECT id,email,category,message,privacy_version,created_at,status,resolved_at FROM privacy_requests ORDER BY CASE WHEN status='pending' THEN 0 ELSE 1 END,created_at DESC LIMIT 200").all()});}
 const privacyResolve=p.match(/^\/api\/platform\/privacy-requests\/([a-f0-9-]{36})\/resolve$/i);if(privacyResolve&&verb==='POST'){platform(user);const result=db.prepare("UPDATE privacy_requests SET status='resolved',resolved_at=?,resolved_by=? WHERE id=? AND status='pending'").run(stamp(),user.id,privacyResolve[1]);if(!result.changes)fail(404,'Pending request not found');return send(res,200,{ok:true});}
 if(p==='/api/platform/registration-requests'&&verb==='GET'){
  platform(user);return send(res,200,{requests:db.prepare('SELECT id,company,contact,email,plan,status,created_at,office_id,terms_version,terms_ack_at,operating_profile_json FROM signup_requests ORDER BY created_at DESC LIMIT 200').all().map(({operating_profile_json,...r})=>({...r,operatingProfile:profiles.fromRequest({operating_profile_json})}))});
 }
 const decline=p.match(/^\/api\/platform\/registration-requests\/([a-f0-9-]{36})\/decline$/i);
 if(decline&&verb==='POST'){
  platform(user);const r=db.prepare("UPDATE signup_requests SET status='declined',reviewed_at=? WHERE id=? AND status='pending'").run(stamp(),decline[1]);if(!r.changes)fail(404,'Pending request not found');return send(res,200,{ok:true});
 }
 if(p==='/api/subscription/plan'&&verb==='GET'){const office=officeAdmin(user);return send(res,200,plan(db,office));}
 const selection=p.match(/^\/api\/platform\/offices\/(\d+)\/plan$/);
 if(selection){
  platform(user);const office=Number(selection[1]);if(!Number.isSafeInteger(office)||!db.prepare('SELECT id FROM offices WHERE id=?').get(office))fail(404,'Office not found');
  if(verb==='GET')return send(res,200,plan(db,office));
  if(verb==='PATCH'){const b=await readBody(req);db.exec('BEGIN IMMEDIATE');try{assignPlan(db,office,b?.plan,b?.status);db.prepare('INSERT INTO platform_audit(admin_id,action,office_id,created_at) VALUES(?,?,?,?)').run(user.id,'plan_selection_updated',office,stamp());db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}return send(res,200,plan(db,office));}
 }
 fail(404,'Unknown route');
}
module.exports={setup,route,requestForOffice,finishRequest,assignPlan};
