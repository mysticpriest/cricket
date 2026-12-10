'use strict';
// Only hand off the trusted user's click on the server-prepared CRM call link.
// The site's own click handler runs first (including its cancellation checks).
const {ipcRenderer}=require('electron');
if(process.isMainFrame)document.addEventListener('click',event=>{
 if(!event.isTrusted||event.defaultPrevented||event.button!==0||event.ctrlKey||event.metaKey||event.altKey||event.shiftKey)return;
 if(location.origin!=='https://app.getcricketapp.online'||!['/crm.html','/flow.html'].includes(location.pathname))return;
 const a=event.target?.closest?.('a#quo-open,a#device-open');
 if(!a||a.hidden||a.closest('[hidden]'))return;
 const href=a.getAttribute('href')||'';
 if(!/^tel:\+[1-9]\d{6,14}$/.test(href))return;
 if(a.id==='device-open'){event.preventDefault();ipcRenderer.send('desktop:device-tel',href);return;}
 let line=a.dataset.line||'';if(!line&&location.pathname==='/crm.html'){const t=document.getElementById('quo-line')?.selectedOptions?.[0]?.textContent||'';const m=t.match(/\+?\d[\d(). -]{6,20}\d\s*$/);if(m){const d=m[0].replace(/\D/g,'');line=m[0].startsWith('+')?'+'+d:d.length===10?'+1'+d:d.length===11&&d.startsWith('1')?'+'+d:'';}}event.preventDefault();ipcRenderer.send('desktop:crm-tel',href,line);
});

// Read the authenticated Cricket identity, never the shared email, for local preferences.
if(process.isMainFrame&&location.origin==='https://app.getcricketapp.online'){
 document.addEventListener('DOMContentLoaded',()=>{document.documentElement.dataset.crkDeviceDial='yes';},{once:true});
 let running=false;
 async function identify(){if(running)return;running=true;try{if(['/login.html','/office.html','/platform.html'].includes(location.pathname)){ipcRenderer.send('desktop:profile',null);return;}const r=await fetch('/api/auth/me',{credentials:'same-origin',cache:'no-store'});if(r.status===401||r.status===403){ipcRenderer.send('desktop:profile',null);return;}if(!r.ok){ipcRenderer.send('desktop:profile',null);return;}const {user}=await r.json();if(!user){ipcRenderer.send('desktop:profile',null);return;}let destinations=[],pinned=[],tools={calling_mode:'none',bbb_enabled:false};if(user.office?.id){try{const nav=await fetch('/api/workspace/navigation',{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(4000)});if(nav.ok){const d=await nav.json();if(d.identity?.id===user.id&&d.identity?.role===user.role&&d.identity?.officeId===user.office.id&&Array.isArray(d.apps)){destinations=d.apps.map(x=>x.href).filter(x=>typeof x==='string'&&/^[a-z][a-z0-9-]*\.html$/.test(x));pinned=Array.isArray(d.pinned)?d.pinned.filter(x=>destinations.includes(x)).slice(0,12):[];}}}catch{}}if(user.office?.id&&['agent','admin'].includes(user.role)){try{const p=await fetch('/api/crm/workspace-tools',{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(4000)});if(p.ok)tools=await p.json();}catch{}}ipcRenderer.send('desktop:profile',{tools,id:user.id,office:{id:user.office?.id},role:user.role,displayName:user.displayName,destinations,pinned});}catch{}finally{running=false;}}
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',identify,{once:true});else void identify();
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)void identify();});
}
