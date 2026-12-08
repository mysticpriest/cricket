'use strict';
const {randomBytes,createHash}=require('node:crypto'),passwords=require('./identity');
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const hash=s=>createHash('sha256').update(s).digest('hex'),secret=()=>randomBytes(32).toString('base64url');
const validId=s=>typeof s==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(s),validCode=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{43}$/.test(s);
const WINDOW=15*60000,MAX=5;
function setup(db){db.exec("CREATE TABLE IF NOT EXISTS client_account_credentials(grant_id TEXT PRIMARY KEY REFERENCES client_access_grants(id) ON DELETE CASCADE,password_hash TEXT,enrolled_at TEXT,revision INTEGER NOT NULL DEFAULT 0,attempt_window INTEGER NOT NULL DEFAULT 0,attempts INTEGER NOT NULL DEFAULT 0)");}
function tx(db,fn){db.exec('BEGIN IMMEDIATE');try{const r=fn();db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}}
function read(db,id){return db.prepare('SELECT password_hash,enrolled_at,revision,attempt_window,attempts FROM client_account_credentials WHERE grant_id=?').get(id);}
function create(db,id){db.prepare('INSERT INTO client_account_credentials(grant_id) VALUES(?)').run(id);}
function clearSessions(db,id){db.prepare('DELETE FROM client_access_sessions WHERE grant_id=?').run(id);}
function active(db,id,grant,allowed){const g=grant(db,id);if(!allowed(db,g))fail(401,'Invalid or expired client credentials');return g;}
function consumeAttempt(db,id,grant,allowed){return tx(db,()=>{active(db,id,grant,allowed);const c=read(db,id);if(!c?.password_hash)fail(401,'Invalid or expired client credentials');const now=Date.now(),fresh=c.attempt_window>now-WINDOW;if(fresh&&c.attempts>=MAX)fail(429,'Too many sign-in attempts. Try again later.');db.prepare('UPDATE client_account_credentials SET attempt_window=?,attempts=? WHERE grant_id=?').run(fresh?c.attempt_window:now,fresh?c.attempts+1:1,id);return c;});}
async function authenticate(db,b,grant,allowed,issueSession){
 if(!validId(b?.accountId)||typeof b.password!=='string'||b.password.length>128)fail(401,'Invalid or expired client credentials');
 const id=b.accountId.toLowerCase(),c=consumeAttempt(db,id,grant,allowed);
 if(!await passwords.verify(b.password,c.password_hash))fail(401,'Invalid or expired client credentials');
 return tx(db,()=>{const g=active(db,id,grant,allowed),fresh=read(db,id);if(!fresh||fresh.revision!==c.revision||fresh.password_hash!==c.password_hash)fail(401,'Invalid or expired client credentials');db.prepare('UPDATE client_account_credentials SET attempt_window=0,attempts=0 WHERE grant_id=?').run(id);clearSessions(db,id);return issueSession(g);});
}
async function enroll(db,b,grant,allowed,issueSession){
 if(!validId(b?.accountId)||!validCode(b.code)||!passwords.validPassword(b.password))fail(400,'Enter the account ID, invitation code and a 12–128 character password');
 const id=b.accountId.toLowerCase(),codeHash=hash(b.code);
 const eligible=()=>{const g=active(db,id,grant,allowed),c=read(db,id),r=db.prepare('SELECT secret_hash FROM client_access_grants WHERE id=?').get(id);if(!c||c.password_hash||r?.secret_hash!==codeHash)fail(401,'Invalid or expired client invitation');return {g,c};};
 const first=eligible(),next=await passwords.hash(b.password);
 return tx(db,()=>{const {g,c}=eligible();if(c.revision!==first.c.revision)fail(401,'Invalid or expired client invitation');db.prepare('UPDATE client_account_credentials SET password_hash=?,enrolled_at=?,revision=revision+1,attempt_window=0,attempts=0 WHERE grant_id=?').run(next,new Date().toISOString(),id);db.prepare('UPDATE client_access_grants SET secret_hash=? WHERE id=?').run(hash(secret()),id);clearSessions(db,id);return issueSession(g);});
}
function reset(db,office,id,grant,allowed,audit,actor){return tx(db,()=>{const g=grant(db,id);if(!g||g.office_id!==office||!read(db,id))fail(404,'Client account not found');if(!allowed(db,g))fail(409,'Client account expired, revoked or unavailable');const code=secret();db.prepare('UPDATE client_access_grants SET secret_hash=? WHERE office_id=? AND id=?').run(hash(code),office,id);db.prepare('UPDATE client_account_credentials SET password_hash=NULL,enrolled_at=NULL,revision=revision+1,attempt_window=0,attempts=0 WHERE grant_id=?').run(id);clearSessions(db,id);audit(null,actor,'client_account_invitation_reset','Grant '+id);return {id,code,expires_at:g.expires_at,mode:'account'};});}
module.exports={setup,read,create,authenticate,enroll,reset};
