'use strict';
// No private Quo endpoints, token access, or automatic call submission.
// This helper runs in an isolated world of the official Quo app only.
function locateField(doc,win,focus=false){
 const normalize=s=>String(s||'').trim().toLowerCase();
 const label=e=>normalize([e.getAttribute('aria-label'),e.getAttribute('placeholder'),e.getAttribute('title'),...(Array.from(e.labels||[],l=>l.textContent))].filter(Boolean).join(' '));
 const visible=e=>{const r=e.getBoundingClientRect(),style=win.getComputedStyle(e);return r.width>0&&r.height>0&&style.visibility!=='hidden'&&style.display!=='none'&&!e.closest('[hidden],[inert],[aria-hidden="true"]');};
 const eligible=e=>{if(e.disabled||e.readOnly||!visible(e)||!['tel','text','search'].includes(normalize(e.type))||e.getAttribute('autocomplete')==='one-time-code')return false;const l=label(e);if(/password|verification|login|sign.in|email|otp|code|message|sms|text message/.test(l))return false;return normalize(e.type)==='tel'||/\b(phone number|telephone number|dial number|dial a number|enter (a |the )?number|name or number|contact or number|contact or phone|number or contact|search (for )?a?\s*(name|contact|phone)( or (a )?(number|phone number))|name or phone)\b/.test(l);};
 const fields=Array.from(doc.querySelectorAll('input')).filter(eligible);
 const active=doc.activeElement;
 // Do not arbitrarily choose among multiple inputs or overwrite a previous destination.
 const e=fields.includes(active)?active:fields.length===1?fields[0]:null;
 if(!e)return {state:fields.length?'ambiguous':'not-found'};
 if(String(e.value||'').trim())return {state:'occupied'};
 if(focus){e.focus();if(doc.activeElement!==e)return {state:'not-focused'};}
 return {state:'ready'};
}
function fieldScript(focus){return '('+locateField.toString()+')(document,window,'+Boolean(focus)+')';}
module.exports={locateField,fieldScript};
