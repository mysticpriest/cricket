'use strict';
const {randomUUID}=require('node:crypto');
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
function setup(db){db.exec("CREATE TABLE IF NOT EXISTS staff_login_profiles(user_id INTEGER PRIMARY KEY REFERENCES users(id),office_id INTEGER NOT NULL REFERENCES offices(id),login_email TEXT NOT NULL,enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),created_by INTEGER NOT NULL REFERENCES users(id),created_at TEXT NOT NULL); CREATE INDEX IF NOT EXISTS idx_staff_login_profiles_email ON staff_login_profiles(office_id,login_email);");}
function candidates(db,office,email){return db.prepare("SELECT u.*,p.login_email,p.enabled AS profile_enabled FROM users u LEFT JOIN staff_login_profiles p ON p.user_id=u.id AND p.office_id=u.office_id WHERE u.office_id=? AND ((p.user_id IS NULL AND u.email=?) OR (p.login_email=? AND p.enabled=1 AND u.role='agent')) ORDER BY u.display_name,u.id").all(office,email,email);}
function authenticate(db,office,email,password,profile,verify){if(typeof password!=='string'||password.length>128)return {found:null};const rows=candidates(db,office,email),cache=new Map(),matched=rows.filter(r=>{if(!cache.has(r.password_hash))cache.set(r.password_hash,verify(password,r.password_hash));return cache.get(r.password_hash);});if(!matched.length)return {found:null};if(matched.length>1){if(matched.some(r=>r.role!=='agent'))return {found:null};if(profile==null)return {profiles:matched.map(r=>({id:Number(r.id),name:r.display_name}))};const found=matched.find(r=>Number(r.id)===Number(profile));return {found:found||null};}if(profile!=null&&Number(matched[0].id)!==Number(profile))return {found:null};return {found:matched[0]};}
function create(db,{office,actor,email,name,password,role,shared,hashPassword,verifyPassword,color,stamp,requireSeat}){
 if(shared&&role!=='agent')fail(400,'Shared sign-in profiles must use the Agent role. Administrator and QC credentials must remain separate.');
 if(email.endsWith('@profiles.cricket.invalid'))fail(400,'Choose a regular sign-in email.');
 db.exec('BEGIN IMMEDIATE');try{
 requireSeat();const rows=db.prepare("SELECT u.*,p.login_email FROM users u LEFT JOIN staff_login_profiles p ON p.user_id=u.id AND p.office_id=u.office_id WHERE u.office_id=? AND ((p.user_id IS NULL AND u.email=?) OR p.login_email=?)").all(office,email,email);
 if(!shared&&rows.length)fail(409,'That sign-in email already exists. Choose Shared sign-in profile to create another agent.');
 if(shared&&rows.length>=30)fail(409,'A shared sign-in email supports up to 30 staff profiles.');
 if(shared&&rows.some(r=>String(r.display_name).trim().toLowerCase()===name.toLowerCase()))fail(409,'Choose a different employee name for this shared login.');
 if(shared&&rows.some(r=>r.role!=='agent'&&verifyPassword(password,r.password_hash)))fail(400,'Use a different shared staff password from the administrator or QC password.');
 const group=rows.find(r=>r.login_email&&r.role==='agent');
 if(shared&&group&&!verifyPassword(password,group.password_hash))fail(400,'Enter the existing shared staff password for this email.');
 const stored=shared?randomUUID()+'@profiles.cricket.invalid':email;
 const hash=shared&&group?group.password_hash:hashPassword(password);
 const result=db.prepare('INSERT INTO users(email,display_name,role,password_hash,created_at,theme_color,office_id) VALUES(?,?,?,?,?,?,?)').run(stored,name,role,hash,stamp,color,office);
 const id=Number(result.lastInsertRowid);
 if(shared)db.prepare('INSERT INTO staff_login_profiles(user_id,office_id,login_email,enabled,created_by,created_at) VALUES(?,?,?,?,?,?)').run(id,office,email,1,actor,stamp);
 db.exec('COMMIT');return {id,email:stored,loginEmail:email,sharedLogin:shared,displayName:name,role,themeColor:color};
 }catch(e){db.exec('ROLLBACK');throw e;}
}
module.exports={setup,candidates,authenticate,create};
