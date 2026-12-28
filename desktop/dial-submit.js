'use strict';
// Only inspect the official app; no private endpoints or authentication access.
function inspectCall(doc,win,target,line,click=false){
 const norm=s=>String(s||'').trim().toLowerCase().replace(/\s+/g,' ');
 const phone=v=>{const s=String(v||'').trim();if(!/^\+?[\d(). \t-]+$/.test(s))return '';const d=s.replace(/\D/g,'');const n=s.startsWith('+')?'+'+d:d.length===10?'+1'+d:d.length===11&&d.startsWith('1')?'+'+d:'';return /^\+[1-9]\d{6,14}$/.test(n)&&(!n.startsWith('+1')||/^\+1[2-9]\d{2}[2-9]\d{6}$/.test(n))?n:'';};
 const shown=e=>{const r=e.getBoundingClientRect(),s=win.getComputedStyle(e);return r.width>0&&r.height>0&&s.visibility!=='hidden'&&s.display!=='none'&&!e.closest('[hidden],[inert],[aria-hidden="true"]');};
 const label=e=>norm(e.getAttribute('aria-label')||e.getAttribute('title')||e.textContent);
 const callLabel=/^(call|make call|make a call|start call|start a call|dial|place call|place a call|call now)$/;
 const controls=root=>[...root.querySelectorAll('button,[role="button"]')].filter(shown);
 if(controls(doc).some(e=>/^(hang up|hangup|end call|disconnect call|end current call)$/.test(label(e))))return {state:'active-call'};
 if(!target||phone(target)!==target)return {state:'invalid-destination'};if(!line||phone(line)!==line)return {state:'line-unverified'};
 const contexts=[...doc.querySelectorAll('[role="dialog"],dialog,[role="region"],[aria-modal="true"]')].filter(e=>shown(e)&&/\b(new call|make a call|start a call|dial a number|dial pad|dialpad)\b/i.test([e.getAttribute('aria-label'),e.textContent].join(' ')));
 const scopes=contexts.filter(e=>!contexts.some(x=>x!==e&&typeof e.contains==='function'&&e.contains(x)));
 if(scopes.length!==1)return {state:'dialog-unverified',scopes:scopes.length};
 const root=scopes[0];
 const fields=[...root.querySelectorAll('input')].filter(e=>shown(e)&&!e.disabled&&!e.readOnly&&['text','tel','search'].includes(e.type)&&!(/password|verification|email|login|message|sms|code/.test(norm([e.getAttribute('placeholder'),e.getAttribute('aria-label')].join(' '))))&&phone(e.value)===target);
 if(fields.length!==1)return {state:'destination-unverified',fields:fields.length};
 if(fields[0].getAttribute('aria-invalid')==='true'||fields[0].validity?.valid===false||[...root.querySelectorAll('[role="alert"],[aria-live]')].some(e=>shown(e)&&/invalid (?:phone )?number|not a valid (?:phone )?number|number (?:is )?not valid|cannot call this number/i.test(String(e.textContent||'').slice(0,500))))return {state:'destination-rejected'};
 // Only trust an explicit caller-ID/from control and its currently displayed value.
 // A select's full text includes *all* possible lines, so inspect selectedOptions only.
 const matches=[...root.querySelectorAll('button,[role="button"],select,[aria-label]')].filter(e=>shown(e)&&e!==fields[0]&&(/\b(from|calling from|caller id|outgoing|phone line|my number)\b/.test(label(e))||e.tagName==='SELECT')).map(e=>{
 const v=e.tagName==='SELECT'?[e.selectedOptions?.[0]?.textContent,e.selectedOptions?.[0]?.getAttribute?.('aria-label')]:[e.getAttribute('aria-label'),e.textContent];
 return [...String(v.filter(Boolean).join(' ')).matchAll(/\+?\d[\d(). -]{6,20}\d/g)].map(m=>phone(m[0])).filter(Boolean);
 }).flat();
 const actual=[...new Set(matches)];if(actual.length!==1||actual[0]!==line)return {state:'line-unverified',matches:actual.length};
 const recognized=controls(root).filter(e=>callLabel.test(label(e)));
 const buttons=recognized.filter(e=>!e.disabled&&e.getAttribute('aria-disabled')!=='true');
 if(recognized.length>1)return {state:'button-ambiguous',buttons:recognized.length};
 if(!recognized.length)return {state:'button-missing',buttons:0};
 if(buttons.length!==1)return {state:'button-disabled',buttons:0};
 const button=buttons[0],r=button.getBoundingClientRect(),x=Math.floor(r.left+r.width/2),y=Math.floor(r.top+r.height/2);
 if(click){ // Return coordinates only. Main process sends one real pointer click.
  if(!Number.isFinite(x)||!Number.isFinite(y)||x<0||y<0||x>=win.innerWidth||y>=win.innerHeight)return {state:'button-offscreen'};
  const hit=doc.elementFromPoint(x,y);if(hit!==button&&!button.contains(hit))return {state:'button-obstructed'};
  return {state:'verified-pointer',x,y};
 }
 return {state:'verified'};
}
function submitScript(target,line,click){return '('+inspectCall.toString()+')(document,window,'+JSON.stringify(target)+','+JSON.stringify(line)+','+Boolean(click)+')';}
const guidance=Object.freeze({
 'destination-rejected':'Quo rejected the phone number. Correct it in Cricket or skip it; do not bypass the validation.',
 'invalid-destination':'The destination format is invalid. Correct the prospect or skip it. Cricket did not submit a call.',
 'panel-hidden':'Quo panel is hidden. Use Show / recover Quo to bring it back without reloading.',
 'panel-loading':'Quo is still loading. Wait until it is ready and check for any call before retrying.',
 'panel-failed':'Quo failed to load. Check the network, then restore the panel only after checking for an active call.',
 'panel-stopped':'Quo stopped or disappeared. Check any active call, then choose Show / recover Quo.',
 'panel-unresponsive':'Quo is not responding. Wait or restore only after checking that no call is active.',
 'handoff-timeout':'Quo handoff timed out. Cricket stopped the automatic attempt. Check Quo before reset or retry.',

 'active-call':'A call is already active in Quo. Finish it before dialing another prospect.',
 'signin':'Quo panel is not ready. Sign in to the assigned Quo account and check for any active call.',
 'mic-disabled':'Microphone access is unavailable. Enable the microphone in Cricket Desktop tools and your device settings, then check Quo.',
 'manual-mode':'Number entered. One-click calling is disabled; verify the destination and outgoing line, then use Quo’s Call button if no call is active.',
 'line-unverified':'Outgoing line could not be verified. Select the assigned line in Quo; ask your administrator if it is unavailable.',
 'button-missing':'Quo did not show a recognizable Call button. Check sign-in, the outgoing line, and reopen the call dialog only if no call is active.',
 'button-disabled':'Quo’s Call button is disabled. Check the number, outgoing line, network and microphone permissions; do not bypass it.',
 'button-ambiguous':'Multiple Quo call controls are visible. Verify the correct dialog manually; do not dial twice.',
 'dialog-unverified':'Quo’s call dialog could not be verified. Open Start a call in the official panel and check for an active call.',
 'destination-unverified':'The displayed number could not be verified. Check it against the prospect before calling.',
 'button-obstructed':'The Call button is covered. Close overlays or resize the panel; check for an active call.',
 'button-offscreen':'The Call button is outside the panel. Widen or float Quo and inspect it.',
 'occupied':'Quo already has a number entered. Check for an active call before clearing it or using Fill Quo number.',
 'ambiguous':'Several fields match. Focus the correct Quo number field, or copy and paste manually after checking for an active call.',
 'not-found':'No recognized Quo number field. Sign in if necessary, then open Start a call.',
 'not-focused':'Quo number field could not receive focus. Bring the panel forward and focus the correct field.',
 'handoff-failed':'Cricket Desktop could not complete the handoff. Check Quo for an active call. Copy diagnostics if this repeats.',
 'handoff-busy':'A previous handoff is still in progress. Wait and check Quo before retrying.',
 'submitted':'Call requested in Quo. Waiting for provider confirmation; do not click again.'
});
function handoffMessage(code){return Object.hasOwn(guidance,code)?guidance[code]:guidance['handoff-failed'];}
module.exports={inspectCall,submitScript,handoffMessage,guidance};

