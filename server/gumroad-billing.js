'use strict';
// Payment verification foundation. No provisioning or payment initiation here.
const {createHash,randomBytes,createCipheriv,createDecipheriv}=require('node:crypto');
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const hash=s=>createHash('sha256').update(s).digest('hex');
function config(env=process.env){
 const product=String(env.GUMROAD_STANDARD_PRODUCT_ID||'').trim()||'_HKJARfkZ5wl8ujbofd52g==',raw=String(env.GUMROAD_STANDARD_CHECKOUT_URL||'').trim()||'https://sturevski.gumroad.com/l/dgplnh';
 let url;try{url=new URL(raw);}catch{return null;}
 if(product!=='_HKJARfkZ5wl8ujbofd52g=='||url.port||url.protocol!=='https:'||url.hostname!=='sturevski.gumroad.com'||url.pathname!=='/l/dgplnh'||url.username||url.password||url.search||url.hash)return null;
 return {product,url:url.href};
}
function checkout(seats,env=process.env){const c=config(env);if(!c)fail(503,'Checkout is not configured');if(!Number.isSafeInteger(seats)||seats<1||seats>100)fail(400,'Choose 1–100 seats');const u=new URL(c.url);u.searchParams.set('wanted','true');u.searchParams.set('monthly','true');u.searchParams.set('quantity',String(seats));return u.href;}
function validatePurchase(p,{product,email,seats,now=Date.now()}){
 if(!p||p.product_id!==product||String(p.email||'').toLowerCase()!==email.toLowerCase()||p.recurrence!=='monthly'||!p.subscription_id||!p.sale_id||p.is_gift_receiver_purchase||p.test===true||p.refunded!==false||p.chargebacked!==false||p.disputed!==false)fail(422,'Purchase is not eligible for Cricket Standard');
 const quantity=Number(p.quantity);if(!Number.isSafeInteger(quantity)||(seats!=null&&quantity!==seats)||quantity<1||quantity>100||(quantity>1&&p.is_multiseat_license!==true)||String(p.currency).toLowerCase()!=='usd'||!Number.isSafeInteger(p.price)||(seats!=null&&p.price<1000*quantity))fail(422,'Purchase does not match the selected seats and price');
 // Cancellation may stop renewal while the paid period remains active; ended/failed status controls access.
 for(const k of ['subscription_ended_at','subscription_failed_at'])if(p[k]!=null){const t=Date.parse(p[k]);if(!Number.isFinite(t)||t<=now)fail(422,'Subscription has ended');}
 return {sale_id:p.sale_id,subscription_id:p.subscription_id,quantity,amount:p.price,currency:'USD'};
}
async function verify({license,email,seats,env=process.env,fetcher=fetch}){
 const c=config(env);if(!c)fail(503,'Payment verification is not configured');
 if(typeof license!=='string'||! /^[A-Za-z0-9-]{16,128}$/.test(license.trim())||typeof email!=='string'||! /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||(seats!=null&&(!Number.isSafeInteger(seats)||seats<1||seats>100)))fail(400,'Enter the purchase email, license and seat count');
 let response;try{response=await fetcher('https://api.gumroad.com/v2/licenses/verify',{method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),body:new URLSearchParams({product_id:c.product,license_key:license.trim(),increment_uses_count:'false'})});}catch{fail(503,'Payment provider unavailable');}
 if(response.status===404)fail(422,'Purchase could not be verified');if(!response.ok)fail(503,'Payment provider unavailable');let data;try{data=await response.json();}catch{fail(503,'Invalid provider response');}if(data.success!==true)fail(422,'Purchase could not be verified');
 const purchase=validatePurchase(data.purchase,{product:c.product,email,seats});if(data.purchase.test===true)fail(422,'Test purchases cannot activate a live office');const sale=await sellerSale(purchase.sale_id,env,fetcher);if(sale.product_id!==c.product||String(sale.email||'').toLowerCase()!==email.toLowerCase()||sale.subscription_id!==purchase.subscription_id||sale.test===true||sale.refunded||sale.partially_refunded||sale.disputed||sale.chargebacked||sale.chargedback)fail(422,'Sale is not eligible for activation');return {...purchase,license_hash:hash(license.trim())};
}
async function sellerSale(id,env=process.env,fetcher=fetch){
 if(!env.GUMROAD_ACCESS_TOKEN)fail(503,'Merchant verification not configured');
 let r;try{r=await fetcher('https://api.gumroad.com/v2/sales/'+encodeURIComponent(id)+'?'+new URLSearchParams({access_token:env.GUMROAD_ACCESS_TOKEN}),{signal:AbortSignal.timeout(10000),redirect:'error'});}catch{fail(503,'Payment provider unavailable');}
 if(r.status===404)fail(422,'Sale not found in merchant account');if(!r.ok)fail(503,'Merchant verification unavailable');let x;try{x=await r.json();}catch{fail(503,'Invalid merchant response');}if(x.success!==true||!x.sale)fail(503,'Merchant verification unavailable');return x.sale;
}
const LEASE=48*3600000;
function setup(db){db.exec("CREATE TABLE IF NOT EXISTS gumroad_offices(office_id INTEGER PRIMARY KEY REFERENCES offices(id),sale_id TEXT NOT NULL UNIQUE,subscription_id TEXT NOT NULL UNIQUE,license_hash TEXT NOT NULL UNIQUE,license_box TEXT NOT NULL,email TEXT NOT NULL,seats INTEGER NOT NULL,verified_at BIGINT NOT NULL,state TEXT NOT NULL CHECK(state IN ('active','blocked')))");}
function key(env=process.env){if(!env.GUMROAD_ACCESS_TOKEN)fail(503,'Merchant credentials unavailable');return createHash('sha256').update('cricket:gumroad:license:v1:'+env.GUMROAD_ACCESS_TOKEN).digest();}
function seal(license,env=process.env){const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',key(env),iv),body=Buffer.concat([c.update(license,'utf8'),c.final()]);return [iv,c.getAuthTag(),body].map(x=>x.toString('base64url')).join('.');}
function unseal(box,env=process.env){const [iv,tag,body]=box.split('.').map(x=>Buffer.from(x,'base64url')),d=createDecipheriv('aes-256-gcm',key(env),iv);d.setAuthTag(tag);return Buffer.concat([d.update(body),d.final()]).toString('utf8');}
function entitlement(db,office,now=Date.now()){if(!office)return true;const r=db.prepare('SELECT state,verified_at,seats FROM gumroad_offices WHERE office_id=?').get(office);return !r||(r.state==='active'&&Number(r.verified_at)>now-LEASE);}
function attach(db,office,p,license,email,env=process.env){db.prepare("INSERT INTO gumroad_offices(office_id,sale_id,subscription_id,license_hash,license_box,email,seats,verified_at,state) VALUES(?,?,?,?,?,?,?,?,'active')").run(office,p.sale_id,p.subscription_id,p.license_hash,seal(license.trim(),env),email,p.quantity,Date.now());}
let checking=false;
async function refresh(db,env=process.env,fetcher=fetch){if(checking||!config(env)||!env.GUMROAD_ACCESS_TOKEN)return;checking=true;try{const rows=db.prepare('SELECT * FROM gumroad_offices ORDER BY verified_at LIMIT 100').all();for(const r of rows){try{const p=await verify({license:unseal(r.license_box,env),email:r.email,seats:null,env,fetcher});if(p.subscription_id!==r.subscription_id)fail(422,'Subscription changed');db.exec('BEGIN IMMEDIATE');try{db.prepare('UPDATE office_subscription_settings SET seat_limit=?,updated_at=? WHERE office_id=?').run(p.quantity,new Date().toISOString(),r.office_id);const used=db.prepare('SELECT COUNT(*) AS n FROM users WHERE office_id=?').get(r.office_id).n;db.prepare('UPDATE gumroad_offices SET seats=?,verified_at=?,state=? WHERE office_id=?').run(p.quantity,Date.now(),Number(used)>p.quantity?'blocked':'active',r.office_id);db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}}catch(e){if(e.status===422)db.prepare("UPDATE gumroad_offices SET state='blocked',verified_at=? WHERE office_id=?").run(Date.now(),r.office_id);}}}finally{checking=false;}}
module.exports={config,checkout,validatePurchase,verify,setup,entitlement,attach,refresh};
