'use strict';
// Only hand off the trusted user's click on the server-prepared CRM call link.
// The site's own click handler runs first (including its cancellation checks).
const {ipcRenderer}=require('electron');
const cricketOrigin=process.argv.includes('--cricket-staging')?'https://cricket-shared-pool-staging.onrender.com':'https://app.getcricketapp.online';
if(process.isMainFrame)document.addEventListener('click',event=>{
 if(!event.isTrusted||event.defaultPrevented||event.button!==0||event.ctrlKey||event.metaKey||event.altKey||event.shiftKey)return;
 if(location.origin!==cricketOrigin||!['/crm.html','/flow.html'].includes(location.pathname))return;
 const button=event.target?.closest?.('button');if(button&&!button.disabled&&!button.closest('[hidden]')){
 if(['show-quo-queue','show-quo-session','show-quo-crm'].includes(button.id)){ipcRenderer.send('desktop:quo-health-request','restore');return;}
 if(['dial-check-queue','dial-check-session','quo-connect'].includes(button.id))ipcRenderer.send('desktop:quo-health-request','check');
 }
 const a=event.target?.closest?.('a#quo-open');
 if(!a||a.hidden||a.closest('[hidden]'))return;
 const href=a.getAttribute('href')||'';
 if(!/^tel:\+[1-9]\d{6,14}$/.test(href))return;
 let line=a.dataset.line||'';if(!line&&location.pathname==='/crm.html'){const t=document.getElementById('quo-line')?.selectedOptions?.[0]?.textContent||'';const m=t.match(/\+?\d[\d(). -]{6,20}\d\s*$/);if(m){const d=m[0].replace(/\D/g,'');line=m[0].startsWith('+')?'+'+d:d.length===10?'+1'+d:d.length===11&&d.startsWith('1')?'+'+d:'';}}event.preventDefault();ipcRenderer.send('desktop:crm-tel',href,line,a.dataset.attempt||'');
});

// Fixed local diagnostic codes only. The page can display them, but they do
// not grant permissions, release reservations, or report network call completion.
if(process.isMainFrame)ipcRenderer.on('desktop:dial-check',(_event,report)=>{
 if(location.origin!==cricketOrigin||!['/crm.html','/flow.html'].includes(location.pathname)||!report||!/^[-a-z]{1,40}$/.test(report.code||'')||!/^[-a-f0-9]{36}$/i.test(report.attempt||''))return;
 window.dispatchEvent(new CustomEvent('cricket:desktop-dial-check',{detail:JSON.stringify({code:report.code,attempt:report.attempt})}));
});

if(process.isMainFrame)ipcRenderer.on('desktop:quo-health',(_event,report)=>{
 if(location.origin!==cricketOrigin||!['/crm.html','/flow.html'].includes(location.pathname)||!['PANEL_READY','PANEL_HIDDEN','PANEL_LOADING','PANEL_FAILED','PANEL_STOPPED','PANEL_UNRESPONSIVE','PANEL_SIGNIN'].includes(report?.code))return;
 window.dispatchEvent(new CustomEvent('cricket:desktop-quo-health',{detail:JSON.stringify({code:report.code})}));
});
if(process.isMainFrame&&location.origin===cricketOrigin&&['/crm.html','/flow.html'].includes(location.pathname)){document.addEventListener('DOMContentLoaded',()=>ipcRenderer.send('desktop:quo-health-request','check'),{once:true});}
// Read the authenticated Cricket identity, never the shared email, for local preferences.
if(process.isMainFrame&&location.origin===cricketOrigin){
 let running=false;
 async function identify(){if(running)return;running=true;try{if(['/login.html','/office.html','/platform.html'].includes(location.pathname)){ipcRenderer.send('desktop:profile',null);return;}const r=await fetch('/api/auth/me',{credentials:'same-origin',cache:'no-store'});if(r.status===401||r.status===403){ipcRenderer.send('desktop:profile',null);return;}if(!r.ok){ipcRenderer.send('desktop:profile',null);return;}const {user}=await r.json();if(!user){ipcRenderer.send('desktop:profile',null);return;}let destinations=[],pinned=[];if(user.office?.id){try{const nav=await fetch('/api/workspace/navigation',{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(4000)});if(nav.ok){const d=await nav.json();if(d.identity?.id===user.id&&d.identity?.role===user.role&&d.identity?.officeId===user.office.id&&Array.isArray(d.apps)){destinations=d.apps.map(x=>x.href).filter(x=>typeof x==='string'&&/^[a-z][a-z0-9-]*\.html$/.test(x));pinned=Array.isArray(d.pinned)?d.pinned.filter(x=>destinations.includes(x)).slice(0,12):[];}}}catch{}}ipcRenderer.send('desktop:profile',{id:user.id,office:{id:user.office?.id},role:user.role,displayName:user.displayName,destinations,pinned});}catch{}finally{running=false;}}
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',identify,{once:true});else void identify();
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)void identify();});
}

