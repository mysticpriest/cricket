'use strict';
const queue=require('./crm-phone-queue');
const valid=(v,p)=>typeof v==='string'&&v.startsWith(p)&&/^[A-Za-z0-9_-]{1,180}$/.test(v);
const states={ringing:1,connected:2,completed:3};
function setup(db){db.exec("CREATE TABLE IF NOT EXISTS crm_quo_inbound(office_id INTEGER NOT NULL REFERENCES offices(id),provider_id TEXT NOT NULL,key_hash TEXT NOT NULL,line_id TEXT NOT NULL,phone TEXT NOT NULL,state TEXT NOT NULL,started_at TEXT NOT NULL,event_at TEXT NOT NULL,PRIMARY KEY(office_id,provider_id)); CREATE INDEX IF NOT EXISTS idx_quo_inbound_recent ON crm_quo_inbound(office_id,event_at);");}
function apply(db,r,event){
 const x=event.data?.resource,c=event.data?.context;
 if(x?.direction!=='incoming'||c?.orgId!==r.org_id||!valid(x.id,'AC')||!valid(c.phoneNumberId,'PN'))return;
 const state={'call.ringing':'ringing','call.answered':'connected','call.completed':'completed'}[event.type];if(!state)return;
 const started=Date.parse(x.createdAt),updated=Date.parse(x.updatedAt||event.createdAt),now=Date.now();
 if(!Number.isFinite(started)||started>now+60000||started<now-48*3600000)return;
 const at=new Date(Number.isFinite(updated)&&updated<=now+60000?updated:now).toISOString();
 const old=db.prepare('SELECT * FROM crm_quo_inbound WHERE office_id=? AND provider_id=?').get(r.office_id,x.id);
 if(old&&(old.key_hash!==r.key_hash||old.line_id!==c.phoneNumberId||states[old.state]>states[state]||old.event_at>at))return;
 let phone='';if(c.participants?.resolution==='available'&&Array.isArray(c.participants.external)&&c.participants.external.length===1&&/^\+[1-9]\d{6,14}$/.test(c.participants.external[0]))phone=c.participants.external[0];
 if(old?.phone&&phone&&old.phone!==phone)return;
 db.prepare("INSERT INTO crm_quo_inbound(office_id,provider_id,key_hash,line_id,phone,state,started_at,event_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(office_id,provider_id) DO UPDATE SET phone=excluded.phone,state=excluded.state,event_at=excluded.event_at").run(r.office_id,x.id,r.key_hash,c.phoneNumberId,phone||old?.phone||'',state,new Date(started).toISOString(),at);
 db.prepare('DELETE FROM crm_quo_inbound WHERE office_id=? AND event_at<?').run(r.office_id,new Date(now-48*3600000).toISOString());
}
function recent(db,office,lines,key,now=Date.now()){
 if(!lines.length)return [];
 const ids=new Set(lines.map(l=>l.id)),calls=db.prepare("SELECT provider_id,line_id,phone,state,started_at,event_at FROM crm_quo_inbound WHERE office_id=? AND key_hash=? AND event_at>=? ORDER BY event_at DESC LIMIT 50").all(office,queue.hash(key),new Date(now-15*60000).toISOString()).filter(c=>ids.has(c.line_id)&&(c.state==='ringing'?Date.parse(c.event_at)>now-120000:c.state==='connected'?Date.parse(c.event_at)>now-15*60000:Date.parse(c.event_at)>now-120000));
 if(!calls.length)return [];
 const leads=db.prepare('SELECT id,company,contact,phone,website,region,industry,campaign,stage FROM clover_crm_leads WHERE office_id=? AND flow_removed_at IS NULL').all(office),byPhone=new Map();
 for(const l of leads){const n=queue.normalize(l.phone);if(!n)continue;if(!byPhone.has(n))byPhone.set(n,[]);byPhone.get(n).push({id:l.id,company:l.company,contact:l.contact,website:l.website,region:l.region,industry:l.industry,campaign:l.campaign,stage:l.stage});}
 return calls.map(c=>{const matches=c.phone?byPhone.get(c.phone)||[]:[];return {id:c.provider_id,phone:c.phone,line:lines.find(l=>l.id===c.line_id)?.label||'Quo',state:c.state,started_at:c.started_at,event_at:c.event_at,match_count:matches.length,matches:matches.slice(0,10)};});
}
module.exports={setup,apply,recent};
