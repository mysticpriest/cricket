'use strict';
// Fixed, non-sensitive troubleshooting codes. Never serialize provider payloads,
// credentials, phone numbers, local account details, or arbitrary exception messages.
const queue=require('./crm-phone-queue'),shifts=require('./crm-staff-shifts'),pool=require('./crm-quo-pool'),hooks=require('./crm-quo-webhooks');
const {createHash}=require('node:crypto');
const safety=require('../call-safety');
const catalog={
 QUO_DISABLED:['Configuration','Quo is not enabled for this office','Ask your administrator to enable or reconnect Quo in CRM settings.'],
 QUO_UNREACHABLE:['Quo','Quo API could not be reached','Check internet connectivity and Quo. Wait briefly, then run Check calling again. Do not place another call if one might be active.'],
 QUO_AUTH:['Quo','Quo rejected the API connection','Ask your administrator to check the Quo integration credentials/permissions. Signing in to the Quo panel alone does not repair the API.'],
 QUO_RATE_LIMIT:['Quo','Quo API is rate limited','Wait before checking again. Keep any existing call open; do not repeatedly press Call or Refresh.'],
 QUO_RESPONSE:['Quo','Quo returned an unexpected response','Try Check calling again later. If it persists, send the diagnostic code to your administrator.'],
 QUO_API_ERROR:['Quo','Quo API request failed','Check Quo service availability and connection. If the problem continues, send the diagnostic code to your administrator.'],
 NO_SHIFT:['Cricket setup','No active calling shift','Clock in under your own worker name in Shift Tracker; then refresh your phone assignment.'],
 NO_LINE:['Configuration','No authorized phone line assigned','Ask your administrator to check your Cricket-to-Quo mapping and Quo line permissions.'],
 POOL_CLAIM:['Configuration','Office phone assignment required','Clock in, then choose Claim office phone line. If unavailable, ask your administrator to check pool availability.'],
 POOL_BUSY:['Configuration','Office phone pool is unavailable','A line may be in use or awaiting recovery. Finish outstanding calls or ask your administrator to review the pool.'],
 POOL_CHANGED:['Configuration','Previous phone assignment is no longer valid','Finish any active call, refresh your phone assignment, or ask your administrator to review the pool.'],
 WEBHOOK_NOT_READY:['Configuration','Quo event connection is not verified','Ask an administrator to verify the signed webhook connection. Do not assume an unconfirmed call completed.'],
 LINE_INVALID:['Configuration','Assigned outgoing phone line is invalid','Ask your administrator to verify the line in Quo and refresh the assignment.'],
 TRACKING_LOST:['Call safety','Call attempt could not be found','Check Quo for any active call. If none, recover your reservation and check Unlogged calls for delayed completions.'],
 LINE_CHANGED:['Configuration','Selected phone line is no longer assigned','Refresh the assignment and select an authorized line before preparing a new call.'],
 ACTIVE_CALL:['Call safety','A call or reservation is still active','Check Quo. Finish and document any active call. Use Cricket call recovery only after confirming no call is active.'],
 RESERVED:['Call safety','Prospect is reserved or on a reset hold','Choose another prospect. Do not bypass the reservation.'],
 COOLDOWN:['Calling policy','Prospect is in cooldown','Wait until the next allowed time or choose another prospect.'],
 CALL_LIMIT:['Calling policy','Maximum calling attempts reached','Choose another prospect; the attempt limit is enforced across lists.'],
 CALL_WINDOW:['Calling policy','Outside the office calling window','Wait until the allowed calling window opens or ask your administrator to review the schedule.'],
 SUPPRESSED:['Calling policy','Prospect is marked do not contact','Do not dial this prospect. Choose another eligible record.'],
 INVALID_DESTINATION:['Contact data','Prospect has an invalid or missing phone number','Correct the number with a valid country code or skip the record.'],
 PROSPECT_CHANGED:['Contact data','Prospect is no longer eligible','Refresh the queue. The prospect may have been edited, removed, closed or archived. Choose another eligible record.'],
 FOLLOWUP:['Calling policy','Prospect has a scheduled callback or booked meeting','Choose another prospect or wait until the scheduled callback date.'],
 SESSION:['Cricket setup','Session or calling access unavailable','Refresh the authenticated Cricket session; if needed, sign in again. Do not refresh during an active call.'],
 CRICKET_CAPACITY:['Cricket service','Cricket database temporarily unavailable','Wait for the database to become available. If this persists, give the diagnostic code and request ID to your administrator.'],
 CRICKET_SERVER:['Cricket service','Cricket encountered an internal error','Do not repeatedly dial. Check Quo for any active call, then run Check calling. Send the request ID to your administrator if it repeats.'],
 CRICKET_RESTART:['Cricket service','Cricket is reconnecting','Wait briefly and run Check calling again. If a call may be active, check Quo first.'],
 NETWORK:['Connection','Cricket could not be reached','Check the internet connection; check Quo for an active call before retrying.'],
 UNCONFIRMED:['Desktop / Quo','Quo has not confirmed a call','Check the Quo panel: sign-in, outgoing line, microphone, and whether Call is visible/enabled. If a call is active, do not dial again.'],
 CHECK_OK:['Cricket','Cricket calling checks passed','This confirms server-side checks only. Verify the official Quo panel, microphone and Call button on this device.']
};
function check(code,level='blocked',extra={}){const c=catalog[code];return {code,level,category:c[0],title:c[1],fix:c[2],...extra};}
function fromError(e={}) {
 if(e.code==='53000')return check('CRICKET_CAPACITY');
 if(Object.hasOwn(catalog,e.dialCode||''))return check(e.dialCode);
 const m=String(e.message||''),status=Number(e.status);
 // Match only application-authored errors, never return the raw message in diagnostics.
 const rules=[
 [/^Quo is not enabled for this office|^Office pool is not enabled/,'QUO_DISABLED'],
 [/^Clock in/,'NO_SHIFT'],[/^No active office pool assignment/,'POOL_CLAIM'],
 [/^No (?:Quo line matches|authorized pool lines)/,'NO_LINE'],
 [/^All office pool lines/,'POOL_BUSY'],[/^Your previous assignment|^Your office phone assignment/,'POOL_CHANGED'],
 [/^Connect Quo and verify|^Wait for the verified Quo completion/,'WEBHOOK_NOT_READY'],
 [/^Call (?:attempt|reservation) not found/,'TRACKING_LOST'],[/^Quo line not assigned/,'LINE_CHANGED'],[/^An unresolved call|^A recent call is still active|^A call has already|^Call has started/,'ACTIVE_CALL'],
 [/^This phone number is reserved|^Number is temporarily reserved/,'RESERVED'],
 [/^Number is on cooldown/,'COOLDOWN'],[/^Configured maximum calling attempts/,'CALL_LIMIT'],[/^Outside the configured calling window/,'CALL_WINDOW'],
 [/^This phone number is marked do not contact|^Prospect is marked do not contact/,'SUPPRESSED'],
 [/^Use a valid phone number|^Invalid destination/,'INVALID_DESTINATION'],
 [/^Requested callback|^Meeting already booked/,'FOLLOWUP'],
 [/^Prospect (?:not found|is closed|number changed|is no longer eligible)|^Campaign is archived/,'PROSPECT_CHANGED'],
 [/^Invalid Quo employee mapping/,'NO_LINE']
 ];
 for(const [re,code] of rules)if(re.test(m))return check(code);
 if(status===401||status===403)return check('SESSION');
 if(status===429)return check('QUO_RATE_LIMIT');
 if(status>=500||!status)return check('CRICKET_SERVER');
 return null;
}
// Only explicit checks, never a reservation, provider call, reconciliation or mutation.
async function report({db,office,user,url,key,pooled,signedOnly,scoped,loadLines,getNumbers}){
 const checks=[],add=(code,level='blocked',extra)=>checks.push(check(code,level,extra)),done=phone_status=>({checks,phone_status,checked_at:new Date().toISOString(),scope:'server_only'});
 if(!scoped){add('QUO_DISABLED');return done({enabled:false,pool:false,lines:[]});}
 const smart=url.searchParams.get('smart')==='1',leadId=url.searchParams.get('lead'),lineId=url.searchParams.get('line'),attemptId=url.searchParams.get('attempt');
 const clocked=!!shifts.active(db,office,user.id,user.sessionKey);
 if((pooled||smart||user.sessionKey)&&!clocked)add('NO_SHIFT');
 let own;
 try{own=await loadLines();}catch(e){const reason=fromError(e);if(!e.dialCode&&!['NO_LINE'].includes(reason?.code))throw e;checks.push(reason);return done(null);}
 const phone_status={enabled:true,pool:pooled,lines:own.map(({id,label,number,email})=>({id,label,number,...(pooled?{provider_email:email}:{})}))};
 if(!own.length){if(pooled&&clocked)add('POOL_CLAIM');else if(!pooled)add('NO_LINE');}
 if(lineId&&!own.some(l=>l.id===lineId))add('LINE_CHANGED');else if(lineId&&own.some(l=>l.id===lineId&&!safety.number(l.number)))add('LINE_INVALID');
 if(signedOnly){const w=db.prepare('SELECT state,key_hash,last_test FROM crm_quo_webhooks WHERE office_id=?').get(office);if(w?.state!=='registered'||w.key_hash!==createHash('sha256').update(key).digest('hex')||!w.last_test)add('WEBHOOK_NOT_READY','warning');}
 const reservations=hooks.ownReservations(db,office,user.id,key,user.sessionKey);
 if(reservations.some(r=>['ringing','connected'].includes(r.state)))add('ACTIVE_CALL','warning');
 if(pooled&&own.length&&!attemptId){try{pool.assertCurrent(db,office,user,key,own[0],await getNumbers());}catch(e){const d=fromError(e);if(!d||d.code==='CRICKET_SERVER')throw e;checks.push(d);}}
 if(leadId){
  const lead=db.prepare('SELECT id,phone,stage,do_not_contact,campaign_id,follow_up,flow_removed_at FROM clover_crm_leads WHERE office_id=? AND id=?').get(office,leadId);
  if(!lead||lead.flow_removed_at)add('PROSPECT_CHANGED');
  else if(lead.do_not_contact)add('SUPPRESSED');
  else if(['Won','Lost'].includes(lead.stage)||lead.campaign_id&&!db.prepare('SELECT id FROM clover_crm_campaigns WHERE office_id=? AND id=? AND active=1').get(office,lead.campaign_id))add('PROSPECT_CHANGED');
  else if(smart&&(lead.stage==='Meeting booked'||lead.follow_up&&lead.follow_up>new Date().toISOString().slice(0,10)))add('FOLLOWUP');
  else if(!safety.number(lead.phone))add('INVALID_DESTINATION');
  else{
   const now=Date.now(),snap=queue.snapshot(db,office,now,lead.phone),priority=queue.classify(snap,lead.phone);
   if(!snap.windowOpen)add('CALL_WINDOW');
   // A current, owned preparation is expected to reserve its own number.
   const isOwn=reservations.some(a=>a.id===attemptId&&a.lead_id===lead.id&&(!lineId||a.line_id===lineId)&&a.state==='prepared');
   const code={reserved:isOwn?null:'RESERVED',suppressed:'SUPPRESSED',exhausted:'CALL_LIMIT',cooldown:'COOLDOWN',invalid:'INVALID_DESTINATION'}[priority.queue_priority];
   if(code&&!checks.some(k=>k.code===code))add(code,'blocked',code==='COOLDOWN'?{available_at:priority.queue_available_at}:undefined);
  }
 }
 if(!checks.length)add('CHECK_OK','ok');
 return done(phone_status);
}
module.exports={check,fromError,report};
