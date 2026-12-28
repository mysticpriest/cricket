'use strict';
// Dial validation is deliberately stricter than stored-contact normalization.
// Do not use it to rewrite historical phone hashes, opt-outs or provider records.
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.CricketCallSafety=api;})(typeof globalThis!=='undefined'?globalThis:this,()=>{
 const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
 function number(v){
  const s=String(v??'').trim();
  if(!/^\+?[\d(). \t-]+$/.test(s)||!/[0-9]/.test(s))return '';
  const d=s.replace(/\D/g,'');let n=s.startsWith('+')?'+'+d:d.length===10?'+1'+d:d.length===11&&d.startsWith('1')?'+'+d:'';
  if(!/^\+[1-9]\d{6,14}$/.test(n))return '';
  // NANP numbers must contain 10 national digits; area and exchange cannot start with 0/1.
  if(n.startsWith('+1')&&!/^\+1[2-9]\d{2}[2-9]\d{6}$/.test(n))return '';
  return n;
 }
 function preparation(a,expected,now=Date.now()){
  if(!a||!uuid(a.attempt_id)||!number(a.phone)||a.phone!==number(a.phone)||a.phone!==number(expected))return 'BAD_PREPARATION';
  const at=Date.parse(a.prepared_at);
  if(!Number.isFinite(at)||at>now+60000)return 'BAD_PREPARATION';
  if(now-at>=14*60000)return 'PREPARATION_EXPIRED';
  return '';
 }
 const states=new Set(['prepared','ringing','connected','completed','uncertain','released']);
 function validSignal(s){return !!s&&states.has(s.state)&&Number.isFinite(Date.parse(s.prepared_at))&&
  (!['ringing','connected','completed'].includes(s.state)||typeof s.provider_id==='string'&&/^AC[A-Za-z0-9_-]{1,160}$/.test(s.provider_id));}
 const fixes={
  INVALID_DESTINATION:['Invalid or missing destination','Open the prospect in List Editor and correct the phone number and country code, or skip it. A valid format cannot guarantee the number is assigned or reachable.'],
  BAD_PREPARATION:['Call preparation did not match the prospect','Do not dial. Refresh the record, check its number and assigned line, and prepare again. If an attempt may exist, use recovery.'],
  PREPARATION_EXPIRED:['Call preparation expired','Prepare the prospect again before calling. If Quo may be active, check it first.'],
  CALL_STATE_INVALID:['Call status could not be verified','Check Quo for an active call, then use Check calling or Recheck. Do not start another call until the state is resolved.'],
  TRACKING_LOST:['Cricket cannot locate the call attempt','Check Quo; if no call is active, use recovery or return to the queue. Check Unlogged calls for any late verified completion.'],
  SESSION_EXPIRED:['Cricket sign-in expired','Check Quo first and preserve your notes. Sign in again before attempting a new call; check Unlogged calls afterwards.'],
  NETWORK_OFFLINE:['Network connection unavailable','Reconnect to the internet and check Quo. Recheck when online. Never redial while call status is unknown.'],
  RESPONSE_INVALID:['Cricket returned an unexpected response','Run Check calling and copy the support ID. If you have an active call, keep Quo open and wait for recovery.'],
  UI_ERROR:['Cricket screen encountered an unexpected error','Do not dial again. Check Quo first; preserve any notes, then reload Cricket when safe. Copy the support code if this repeats.'],
  PANEL_HIDDEN:['Quo panel is hidden or detached','Choose Show / recover Quo to bring it into the workspace without reloading.'],
  PANEL_LOADING:['Quo is still loading','Wait for the official panel to finish loading. Check your connection; do not submit the call again.'],
  PANEL_FAILED:['Quo could not load','Check the network and open Show / recover Quo. Reload only after confirming no call is active.'],
  PANEL_STOPPED:['Quo panel stopped or disappeared','Check whether a call is active in Quo. Show / recover Quo can recreate a stopped panel after confirmation; it cannot hang up a call.'],
  PANEL_UNRESPONSIVE:['Quo is not responding','Wait briefly. Check the call in Quo before choosing Show / recover Quo or reloading.'],
  PANEL_SIGNIN:['Quo sign-in or verification required','Show Quo, complete sign-in in the official panel and confirm the correct outgoing line.'],
  HANDOFF_TIMEOUT:['Quo handoff timed out','Inspect Quo before trying anything else. If no call is active, reset and skip; nothing was automatically redialed.'],
  NO_CALL_CONFIRMED:['No call confirmed by Quo','Check Quo for any active call. If there is none, use Reset & skip; Cricket does not log an unconfirmed call.'],
  EXTENDED_RINGING:['Ringing has not progressed','Check the actual call in Quo. Never reset or dial again while it is active. If ended, recheck or reset and skip.'],
  COMPLETION_DELAY:['Completed call details are delayed','Use Recheck and wait for a verified record. Do not record it manually or redial.']
 };
 function diagnosis(code,level='blocked'){const x=fixes[code];return x?{code,level,category:code.startsWith('PANEL_')||code==='HANDOFF_TIMEOUT'?'Desktop / Quo':'Calling safety',title:x[0],fix:x[1]}:null;}
 function attention(s,now=Date.now()){
  if(!s||s.verified||s.logged||s.paused||!s.launched)return '';
  const since=now-(s.launchedAt||now),elapsed=now-(s.providerSince||s.launchedAt||now);
  if(s.providerState==='completed'&&elapsed>=15000)return 'COMPLETION_DELAY';
  if(s.providerState==='ringing'&&elapsed>=45000)return 'EXTENDED_RINGING';
  if((!s.providerState||s.providerState==='prepared')&&since>=15000)return 'NO_CALL_CONFIRMED';
  return '';
 }
 return Object.freeze({uuid,number,preparation,validSignal,diagnosis,attention});
});
