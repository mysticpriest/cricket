'use strict';
const {createHash}=require('node:crypto');
const DAY=86400000,RESERVATION=15*60000,ACTIVE=48*3600000,RESET_HOLD=60000;
const hash=s=>createHash('sha256').update(String(s)).digest('hex');
function normalize(v){const s=String(v||'').trim();if(!/^[+\d().\s-]+$/.test(s))return '';const d=s.replace(/\D/g,'');if(s.startsWith('+'))return /^[1-9]\d{6,14}$/.test(d)?'+'+d:'';return d.length===10?'+1'+d:d.length===11&&d.startsWith('1')?'+'+d:'';}
function setup(db){db.exec("CREATE TABLE IF NOT EXISTS crm_quo_queue_cooldowns(office_id INTEGER NOT NULL REFERENCES offices(id),phone_hash TEXT NOT NULL,completed_at TEXT NOT NULL,PRIMARY KEY(office_id,phone_hash)); CREATE INDEX IF NOT EXISTS idx_quo_queue_attempts ON crm_quo_attempts(office_id,state,phone_hash,created_at);");}
function stamp(n){return new Date(n).toISOString();}
function record(db,office,phoneHash,at){if(!Number.isFinite(Date.parse(at)))return;db.prepare("INSERT INTO crm_quo_queue_cooldowns(office_id,phone_hash,completed_at) VALUES(?,?,?) ON CONFLICT(office_id,phone_hash) DO UPDATE SET completed_at=CASE WHEN excluded.completed_at>crm_quo_queue_cooldowns.completed_at THEN excluded.completed_at ELSE crm_quo_queue_cooldowns.completed_at END").run(office,phoneHash,at);}
function snapshot(db,office,now=Date.now()){
 const active=new Set(),last=new Map();
 const attempts=db.prepare("SELECT phone_hash,state,created_at,event_at FROM crm_quo_attempts WHERE office_id=? AND ((state='prepared' AND created_at>=?) OR (state IN ('ringing','connected') AND event_at>=?) OR (state='completed' AND event_at>=?) OR (state='uncertain' AND provider_id='' AND event_at>=?))").all(office,stamp(now-RESERVATION),stamp(now-ACTIVE),stamp(now-30*DAY),stamp(now-RESET_HOLD));
 for(const a of attempts){if(a.state==='completed'){const at=Date.parse(a.event_at);if(Number.isFinite(at))last.set(a.phone_hash,Math.max(last.get(a.phone_hash)||0,at));}else active.add(a.phone_hash);}
 for(const a of db.prepare('SELECT phone_hash,completed_at FROM crm_quo_queue_cooldowns WHERE office_id=? AND completed_at>=?').all(office,stamp(now-30*DAY))){const at=Date.parse(a.completed_at);if(Number.isFinite(at))last.set(a.phone_hash,Math.max(last.get(a.phone_hash)||0,at));}
 return {active,last,now};
}
function classify(s,phone){const n=normalize(phone);if(!n)return {queue_priority:'invalid',queue_available_at:null,rank:3,last:0};const k=hash(n),last=s.last.get(k)||0;if(s.active.has(k))return {queue_priority:'reserved',queue_available_at:null,rank:4,last};if(last&&last+DAY>s.now)return {queue_priority:'cooldown',queue_available_at:stamp(last+DAY),rank:2,last};if(last)return {queue_priority:'retry',queue_available_at:null,rank:1,last};return {queue_priority:'high',queue_available_at:null,rank:0,last:0};}
module.exports={DAY,RESERVATION,ACTIVE,RESET_HOLD,hash,normalize,setup,record,snapshot,classify};
