'use strict';
// Only inspect the official app; no private endpoints or authentication access.
function inspectCall(doc,win,target,line,click=false){
 const norm=s=>String(s||'').trim().toLowerCase().replace(/\s+/g,' ');
 const phone=v=>{const s=String(v||'').trim();if(!/^[+\d().\s-]+$/.test(s))return '';const d=s.replace(/\D/g,'');if(s.startsWith('+'))return /^[1-9]\d{6,14}$/.test(d)?'+'+d:'';return d.length===10?'+1'+d:d.length===11&&d.startsWith('1')?'+'+d:'';};
 const shown=e=>{const r=e.getBoundingClientRect(),s=win.getComputedStyle(e);return r.width>0&&r.height>0&&s.visibility!=='hidden'&&s.display!=='none'&&!e.closest('[hidden],[inert],[aria-hidden="true"]');};
 const label=e=>norm(e.getAttribute('aria-label')||e.getAttribute('title')||e.textContent);
 const callLabel=/^(call|make call|make a call|start call|start a call|dial|place call|place a call|call now)$/;
 const controls=root=>[...root.querySelectorAll('button,[role="button"]')].filter(shown);
 if(controls(doc).some(e=>/^(hang up|hangup|end call|disconnect call|end current call)$/.test(label(e))))return {state:'active-call'};
 if(!/^\+[1-9]\d{6,14}$/.test(target)||!/^\+[1-9]\d{6,14}$/.test(line||''))return {state:'line-unverified'};
 const contexts=[...doc.querySelectorAll('[role="dialog"],dialog,[role="region"],[aria-modal="true"]')].filter(e=>shown(e)&&/\b(new call|make a call|start a call|dial a number|dial pad|dialpad)\b/i.test([e.getAttribute('aria-label'),e.textContent].join(' ')));
 const scopes=contexts.filter(e=>!contexts.some(x=>x!==e&&typeof e.contains==='function'&&e.contains(x)));
 if(scopes.length!==1)return {state:'dialog-unverified',scopes:scopes.length};
 const root=scopes[0];
 const fields=[...root.querySelectorAll('input')].filter(e=>shown(e)&&!e.disabled&&!e.readOnly&&['text','tel','search'].includes(e.type)&&!(/password|verification|email|login|message|sms|code/.test(norm([e.getAttribute('placeholder'),e.getAttribute('aria-label')].join(' '))))&&phone(e.value)===target);
 if(fields.length!==1)return {state:'destination-unverified',fields:fields.length};
 // Only trust an explicit caller-ID/from control and its currently displayed value.
 // A select's full text includes *all* possible lines, so inspect selectedOptions only.
 const matches=[...root.querySelectorAll('button,[role="button"],select,[aria-label]')].filter(e=>shown(e)&&e!==fields[0]&&(/\b(from|calling from|caller id|outgoing|phone line|my number)\b/.test(label(e))||e.tagName==='SELECT')).map(e=>{
 const v=e.tagName==='SELECT'?[e.selectedOptions?.[0]?.textContent,e.selectedOptions?.[0]?.getAttribute?.('aria-label')]:[e.getAttribute('aria-label'),e.textContent];
 return [...String(v.filter(Boolean).join(' ')).matchAll(/\+?\d[\d(). -]{6,20}\d/g)].map(m=>phone(m[0])).filter(Boolean);
 }).flat();
 const actual=[...new Set(matches)];if(actual.length!==1||actual[0]!==line)return {state:'line-unverified',matches:actual.length};
 const buttons=controls(root).filter(e=>!e.disabled&&e.getAttribute('aria-disabled')!=='true'&&callLabel.test(label(e)));
 if(buttons.length!==1)return {state:'button-unverified',buttons:buttons.length};
 const button=buttons[0],r=button.getBoundingClientRect(),x=Math.floor(r.left+r.width/2),y=Math.floor(r.top+r.height/2);
 if(click){ // Return coordinates only. Main process sends one real pointer click.
  if(!Number.isFinite(x)||!Number.isFinite(y)||x<0||y<0||x>=win.innerWidth||y>=win.innerHeight)return {state:'button-offscreen'};
  const hit=doc.elementFromPoint(x,y);if(hit!==button&&!button.contains(hit))return {state:'button-obstructed'};
  return {state:'verified-pointer',x,y};
 }
 return {state:'verified'};
}
function submitScript(target,line,click){return '('+inspectCall.toString()+')(document,window,'+JSON.stringify(target)+','+JSON.stringify(line)+','+Boolean(click)+')';}
module.exports={inspectCall,submitScript};
