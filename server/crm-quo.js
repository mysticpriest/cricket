'use strict';
const {randomUUID}=require('node:crypto');
const outreach=require('./crm-outreach');
const settings=require('./crm-quo-settings');
const hooks=require('./crm-quo-webhooks');
const BASE='https://api.quo.com/v1/';
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const validId=(s,prefix)=>typeof s==='string'&&new RegExp('^'+prefix+'[A-Za-z0-9_-]{1,160}$').test(s);
const date=v=>typeof v==='string'&&Number.isFinite(Date.parse(v))?new Date(v).toISOString():null;
function normalizePhone(v){const s=String(v||'').trim();if(!/^[+\d().\s-]+$/.test(s))return '';const d=s.replace(/\D/g,'');if(s.startsWith('+'))return /^[1-9]\d{6,14}$/.test(d)?'+'+d:'';if(d.length===10)return '+1'+d;if(d.length===11&&d.startsWith('1'))return '+'+d;return '';}
function setup(db){settings.setup(db);db.exec("CREATE TABLE IF NOT EXISTS crm_quo_calls(provider_id TEXT PRIMARY KEY,office_id INTEGER NOT NULL REFERENCES offices(id),lead_id TEXT NOT NULL REFERENCES clover_crm_leads(id),activity_id TEXT NOT NULL UNIQUE REFERENCES clover_crm_activity(id),actor_id INTEGER NOT NULL REFERENCES users(id),phone_number_id TEXT NOT NULL,provider_status TEXT NOT NULL,answered INTEGER NOT NULL,completed_at TEXT NOT NULL); CREATE INDEX IF NOT EXISTS idx_crm_quo_calls_office ON crm_quo_calls(office_id,lead_id)");hooks.setup(db);}
function integration({env=process.env,fetchImpl=(...args)=>fetch(...args)}={}){
 const configured=()=>Boolean(env.CRICKET_QUO_API_KEY&&env.CRICKET_QUO_OFFICE_SLUG);
 const scoped=(db,office)=>configured()&&Boolean(db.prepare('SELECT id FROM offices WHERE id=? AND slug=? AND active=1').get(office,env.CRICKET_QUO_OFFICE_SLUG));
 let cache=null,cacheAt=0,inflight=null;
 async function request(path,params){const u=new URL(path,BASE);if(u.origin!=='https://api.quo.com'||!u.pathname.startsWith('/v1/'))fail(500,'Invalid Quo route');if(params)for(const [k,v] of Object.entries(params))u.searchParams.set(k,v);let r;try{r=await fetchImpl(u,{method:'GET',headers:{Authorization:env.CRICKET_QUO_API_KEY,Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(8000)});}catch(_){fail(502,'Unable to reach Quo. Try again.');}if(!r.ok)fail(r.status===429?429:502,'Quo API returned HTTP '+r.status+'. Check the connection and permissions.');try{return await r.json();}catch(_){fail(502,'Quo returned an invalid response');}}
 async function numbers(){if(cache&&Date.now()-cacheAt<60000)return cache;if(inflight)return inflight;inflight=(async()=>{const r=await request('phone-numbers');if(!Array.isArray(r.data))fail(502,'Quo phone number data unavailable');cache=r.data;cacheAt=Date.now();return cache;})();try{return await inflight;}finally{inflight=null;}}
 function identityEmail(user){const email=String(user.email||'').toLowerCase();let mapping={};try{mapping=JSON.parse(env.CRICKET_QUO_EMAIL_MAP||'{}');}catch(_){fail(503,'Invalid Quo employee mapping configuration');}return String(Object.hasOwn(mapping,email)?mapping[email]:email).trim().toLowerCase();}
 async function lines(user){const email=identityEmail(user);if(!email)return [];const ns=await numbers(),out=[];for(const n of ns){if(!validId(n.id,'PN')||!Array.isArray(n.users))continue;const users=n.users.filter(x=>String(x.email||'').toLowerCase()===email&&validId(x.id,'US'));if(users.length!==1)continue;out.push({id:n.id,userId:users[0].id,label:String(n.name||'Quo line').slice(0,100),number:String(n.number||n.formattedNumber||'').slice(0,40)});}return out;}
 async function probe(){if(!configured())return;try{const ns=await numbers();console.info('[Quo] Read-only API connection verified; '+ns.length+' phone line(s) available.');}catch(e){console.warn('[Quo] Connection check failed: '+(e.status===429?'rate limited':e.status===502?'API unavailable or credentials rejected':'configuration error'));}}
 function lead(db,office,id){const l=db.prepare('SELECT * FROM clover_crm_leads WHERE office_id=? AND id=?').get(office,id);if(!l)fail(404,'Prospect not found');return l;}
 function phone(l){const n=normalizePhone(l.phone);if(!n)fail(400,'Use a valid phone number with country code (US/Canada 10-digit numbers are accepted).');return n;}
 function candidate(c,line,n){return c&&validId(c.id,'AC')&&c.phoneNumberId===line.id&&c.initiatedBy===line.userId&&c.direction==='outgoing'&&Array.isArray(c.participants)&&c.participants.length===1&&normalizePhone(c.participants[0])===n&&date(c.completedAt)&&date(c.createdAt)&&Date.parse(c.createdAt)>=Date.now()-48*3600000&&Date.parse(c.createdAt)<=Date.now()+60000;}
 function safeCall(c){return {id:c.id,created_at:date(c.createdAt),completed_at:date(c.completedAt),duration_seconds:Math.min(86400,Math.max(0,Math.floor(Number(c.duration)||0))),answered:Boolean(date(c.answeredAt)),status:String(c.status||'completed').slice(0,80)};}
 async function route({p,req,res,url,user,office,db,send,readBody,audit}){
  const verb=req.method;
  if(p==='/api/crm/quo/status'&&verb==='GET'){if(!scoped(db,office))return send(res,200,{enabled:false,lines:[]});const own=await lines(user);return send(res,200,{enabled:true,lines:own.map(({id,label,number})=>({id,label,number}))});}
  if(!scoped(db,office))fail(403,'Quo is not enabled for this office');
  const m=p.match(/^\/api\/crm\/quo\/leads\/([a-f0-9-]{36})\/(dial|calls|log|signal)$/i);if(!m)fail(404,'Quo route not found');
  const l=lead(db,office,m[1]),n=phone(l);
  if(m[2]==='signal'&&verb==='GET')return send(res,200,hooks.signal(db,office,l.id,user.id,url.searchParams.get('attempt'),env.CRICKET_QUO_API_KEY));
  if(m[2]==='dial'&&['GET','POST'].includes(verb)){if(l.do_not_contact)fail(409,'Prospect is marked do not contact');if(['Won','Lost'].includes(l.stage))fail(409,'Prospect is closed');if(l.campaign_id&&!db.prepare('SELECT id FROM clover_crm_campaigns WHERE id=? AND office_id=? AND active=1').get(l.campaign_id,office))fail(409,'Campaign is archived');const own=await lines(user);if(!own.length)fail(403,'No Quo line matches your Cricket email. Ask your administrator to configure an employee mapping.');if(verb==='POST'){const b=await readBody(req),line=own.find(x=>x.id===b?.line_id);if(!line)fail(403,'Quo line not assigned to you');return send(res,200,{phone:n,...hooks.prepare(db,office,l.id,user.id,line,n,env.CRICKET_QUO_API_KEY)});}return send(res,200,{phone:n});}
  if(m[2]==='calls'&&verb==='GET'){const line=(await lines(user)).find(x=>x.id===url.searchParams.get('line'));if(!line)fail(403,'Quo line not assigned to you');const r=await request('calls',{phoneNumberId:line.id,userId:line.userId,participants:n,createdAfter:new Date(Date.now()-48*3600000).toISOString(),maxResults:'30'});if(!Array.isArray(r.data))fail(502,'Invalid Quo call list');const calls=r.data.filter(c=>candidate(c,line,n)).map(safeCall).filter(c=>!db.prepare('SELECT provider_id FROM crm_quo_calls WHERE provider_id=?').get(c.id));return send(res,200,{calls,more:Boolean(r.nextPageToken)});}
  if(m[2]==='log'&&verb==='POST'){const b=await readBody(req);if(!validId(b?.call_id,'AC')||!validId(b?.line_id,'PN'))fail(400,'Select a completed Quo call');const previous=db.prepare('SELECT office_id,lead_id,actor_id FROM crm_quo_calls WHERE provider_id=?').get(b.call_id);if(previous){if(Number(previous.office_id)===Number(office)&&previous.lead_id===l.id&&Number(previous.actor_id)===Number(user.id))return send(res,200,{lead:l,replay:true});fail(409,'This Quo call has already been logged');}
   const line=(await lines(user)).find(x=>x.id===b.line_id);if(!line)fail(403,'Quo line not assigned to you');
   const c=(await request('calls/'+encodeURIComponent(b.call_id))).data;if(!candidate(c,line,n)||c.id!==b.call_id)fail(403,'Completed call does not match this employee, line and prospect');
   const call=safeCall(c),v=outreach.activity({channel:'call',direction:'outbound',outcome:b.outcome,notes:b.notes??'',duration_seconds:call.duration_seconds});let replay=false;
   db.exec('BEGIN IMMEDIATE');try{const fresh=lead(db,office,l.id);if(phone(fresh)!==n)fail(409,'Prospect number changed. Refresh before logging.');const prior=db.prepare('SELECT office_id,lead_id,actor_id FROM crm_quo_calls WHERE provider_id=?').get(c.id);
    if(prior){if(Number(prior.office_id)!==Number(office)||prior.lead_id!==fresh.id||Number(prior.actor_id)!==Number(user.id))fail(409,'This Quo call has already been logged');replay=true;}
    else{const id=randomUUID(),stamp=new Date().toISOString();db.prepare('INSERT INTO clover_crm_activity(id,office_id,lead_id,actor_id,outcome,notes,created_at,campaign_id,channel,direction,duration_seconds,source,request_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)').run(id,office,fresh.id,user.id,v.outcome,v.notes,call.created_at,fresh.campaign_id||null,'call','outbound',call.duration_seconds,'quo',null);
     db.prepare('INSERT INTO crm_quo_calls(provider_id,office_id,lead_id,activity_id,actor_id,phone_number_id,provider_status,answered,completed_at) VALUES(?,?,?,?,?,?,?,?,?)').run(c.id,office,fresh.id,id,user.id,line.id,call.status,Number(call.answered),call.completed_at);
     const order=['New','Contacted','Qualified','Meeting booked','Proposal','Won','Lost'],target={Conversation:'Contacted',Qualified:'Qualified','Meeting booked':'Meeting booked'}[v.outcome],stage=!fresh.do_not_contact&&target&&order.indexOf(target)>order.indexOf(fresh.stage)?target:fresh.stage;db.prepare('UPDATE clover_crm_leads SET stage=?,do_not_contact=?,updated_at=? WHERE office_id=? AND id=?').run(stage,Number(Boolean(fresh.do_not_contact||v.outcome==='Do not contact')),stamp,office,fresh.id);}
    db.exec('COMMIT');
   }catch(e){db.exec('ROLLBACK');throw e;}
   if(!replay)audit(null,user.id,'crm_quo_call_logged','CRM record '+l.id);return send(res,replay?200:201,{lead:lead(db,office,l.id),replay});
  }
  fail(404,'Quo route not found');
 }
 return {route,probe};
}
const legacy=integration();
async function liveRoute(ctx){if(ctx.p==='/api/crm/quo/webhooks'||ctx.p==='/api/crm/quo/webhooks/test')return hooks.admin(ctx);if(ctx.p==='/api/crm/quo/settings'||ctx.p==='/api/crm/quo/settings/test')return settings.officeRoute(ctx);const c=settings.read(ctx.db,ctx.office);if(!c.enabled){if(ctx.p==='/api/crm/quo/status'&&ctx.req.method==='GET')return ctx.send(ctx.res,200,{enabled:false,lines:[]});fail(403,'Quo is not enabled for this office');}const q=integration({env:{CRICKET_QUO_API_KEY:c.key,CRICKET_QUO_OFFICE_SLUG:c.slug,CRICKET_QUO_EMAIL_MAP:JSON.stringify(c.mapping)}});return q.route(ctx);}
module.exports={setup,normalizePhone,integration,route:liveRoute,probe:legacy.probe,platformRoute:settings.platformRoute};
