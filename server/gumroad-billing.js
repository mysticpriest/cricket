'use strict';
// Payment verification foundation. No provisioning or payment initiation here.
const {createHash}=require('node:crypto');
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const hash=s=>createHash('sha256').update(s).digest('hex');
function config(env=process.env){
 const product=String(env.GUMROAD_STANDARD_PRODUCT_ID||'').trim(),raw=String(env.GUMROAD_STANDARD_CHECKOUT_URL||'').trim();
 let url;try{url=new URL(raw);}catch{return null;}
 if(!product||url.protocol!=='https:'||url.hostname!=='sturevski.gumroad.com'||url.pathname!=='/l/dgplnh'||url.username||url.password||url.search||url.hash)return null;
 return {product,url:url.href};
}
function checkout(seats,env=process.env){const c=config(env);if(!c)fail(503,'Checkout is not configured');if(!Number.isSafeInteger(seats)||seats<1||seats>100)fail(400,'Choose 1–100 seats');const u=new URL(c.url);u.searchParams.set('wanted','true');u.searchParams.set('quantity',String(seats));return u.href;}
function validatePurchase(p,{product,email,seats,now=Date.now()}){
 if(!p||p.product_id!==product||String(p.email||'').toLowerCase()!==email.toLowerCase()||p.recurrence!=='monthly'||!p.subscription_id||!p.sale_id||p.is_gift_receiver_purchase||p.refunded!==false||p.chargebacked!==false||p.disputed!==false)fail(422,'Purchase is not eligible for Cricket Standard');
 const quantity=Number(p.quantity);if(!Number.isSafeInteger(quantity)||quantity!==seats||quantity<1||quantity>100||String(p.currency).toLowerCase()!=='usd'||!Number.isSafeInteger(p.price)||p.price<1000*quantity)fail(422,'Purchase does not match the selected seats and price');
 for(const k of ['subscription_ended_at','subscription_cancelled_at','subscription_failed_at'])if(p[k]!=null){const t=Date.parse(p[k]);if(!Number.isFinite(t)||t<=now)fail(422,'Subscription has ended');}
 return {sale_id:p.sale_id,subscription_id:p.subscription_id,quantity,amount:p.price,currency:'USD'};
}
async function verify({license,email,seats,env=process.env,fetcher=fetch}){
 const c=config(env);if(!c)fail(503,'Payment verification is not configured');
 if(typeof license!=='string'||! /^[A-Za-z0-9-]{16,128}$/.test(license.trim())||typeof email!=='string'||! /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||!Number.isSafeInteger(seats)||seats<1||seats>100)fail(400,'Enter the purchase email, license and seat count');
 let response;try{response=await fetcher('https://api.gumroad.com/v2/licenses/verify',{method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),body:new URLSearchParams({product_id:c.product,license_key:license.trim(),increment_uses_count:'false'})});}catch{fail(503,'Payment provider unavailable');}
 if(response.status===404)fail(422,'Purchase could not be verified');if(!response.ok)fail(503,'Payment provider unavailable');let data;try{data=await response.json();}catch{fail(503,'Invalid provider response');}if(data.success!==true)fail(422,'Purchase could not be verified');
 return {...validatePurchase(data.purchase,{product:c.product,email,seats}),license_hash:hash(license.trim())};
}
module.exports={config,checkout,validatePurchase,verify};
