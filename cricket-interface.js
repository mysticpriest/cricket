'use strict';
(function(){
 // Browser connectivity is not a service-health check. Never retry writes or reload automatically.
 const host=document.createElement('div');host.className='crk-connection-status';host.setAttribute('role','status');host.setAttribute('aria-live','polite');host.setAttribute('aria-atomic','true');host.hidden=true;
 const dot=document.createElement('span');dot.className='crk-connection-dot';dot.setAttribute('aria-hidden','true');const label=document.createElement('span');host.append(dot,label);document.body.append(host);
 let timer=0;
 function offline(){clearTimeout(timer);host.dataset.state='offline';label.textContent='Network unavailable. Check your connection before saving.';host.hidden=false;}
 function online(){clearTimeout(timer);if(host.hidden)return;host.dataset.state='online';label.textContent='Network connection restored.';host.hidden=false;timer=setTimeout(()=>{host.hidden=true;},3000);}
 window.addEventListener('offline',offline);window.addEventListener('online',online);
 window.addEventListener('pagehide',()=>{clearTimeout(timer);host.hidden=true;});
 window.addEventListener('pageshow',()=>{if(navigator.onLine===false)offline();});
 if(navigator.onLine===false)offline();
})();
