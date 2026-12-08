'use strict';
/*
 * Cricket / shared enterprise shell enhancements.
 * Progressive enhancement only: if this file is unavailable, all native
 * navigation and pages keep working. No frameworks, tracking, or external APIs.
 */
(()=>{
 const NS='http://www.w3.org/2000/svg';
 const GLYPHS=Object.freeze({
   apps:['M4 4h6v6H4z','M14 4h6v6h-6z','M4 14h6v6H4z','M14 14h6v6h-6z'],
   overview:['M3 3h8v8H3z','M13 3h8v5h-8z','M13 10h8v11h-8z','M3 13h8v8H3z'],
   analytics:['M4 20V10','M10 20V4','M16 20v-7','M22 20V8','M2 20h21'],
   inbound:['M4 4v6h6','M4 10l8-8','M6 17a5 5 0 0 0 5 5','M13 22h7v-7'],
   outbound:['M20 20v-6h-6','M20 14l-8 8','M18 7a5 5 0 0 0-5-5','M11 2H4v7'],
   cases:['M8 3h8l4 4v14H4V3z','M8 11h8','M8 15h8','M8 19h5'],
   qc:['M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z','M9 12l2 2 4-4'],
   operations:['M4 20h16','M5 20V9h5v11','M14 20V4h5v16'],
   workflow:['M6 3h12v4H6z','M6 17h12v4H6z','M12 7v10','M3 11h6v3H3z','M15 11h6v3h-6z'],
   team:['M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2','M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z','M17 11a4 4 0 0 0 0-8','M22 21v-2a4 4 0 0 0-3-3.87'],
   video:['M3 6h13v12H3z','M16 10l5-3v10l-5-3z'],
   calendar:['M4 6h16v15H4z','M8 3v6','M16 3v6','M4 11h16','M8 15h3'],
   staff:['M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z','M4 21v-2a8 8 0 0 1 16 0v2z'],
   settings:['M12 3v3','M12 18v3','M3 12h3','M18 12h3','M5.6 5.6l2.1 2.1','M16.3 16.3l2.1 2.1','M18.4 5.6l-2.1 2.1','M7.7 16.3l-2.1 2.1','M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0z'],
   search:['M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16z','M17 17l5 5'],
   briefcase:['M3 7h18v14H3z','M8 7V4h8v3','M3 13h18','M10 13v2h4v-2'],
   arrow:['M5 12h14','M13 6l6 6-6 6']
 });
 function svg(name){
   const node=document.createElementNS(NS,'svg');
   node.setAttribute('viewBox','0 0 24 24');
   node.setAttribute('fill','none');
   node.setAttribute('stroke','currentColor');
   node.setAttribute('stroke-width','1.8');
   node.setAttribute('stroke-linecap','round');
   node.setAttribute('stroke-linejoin','round');
   node.setAttribute('aria-hidden','true');
   node.setAttribute('focusable','false');
   for(const d of GLYPHS[name]||GLYPHS.apps){
     const path=document.createElementNS(NS,'path');
     path.setAttribute('d',d);node.append(path);
   }
   return node;
 }
 const glyphMap={home:'apps',dashboard:'overview',table:'cases',cloud:'apps',people:'team',chat:'team',check:'qc',calendar:'calendar',contact:'staff',phone:'outbound',clock:'calendar',workflow:'workflow',shield:'qc',chart:'analytics',settings:'settings'};
 const hrefIcon=Object.freeze({'workspace.html':'apps','index.html':'overview','crm.html':'cases','analytics.html':'analytics','inbound.html':'inbound','outbound.html':'outbound','cases.html':'cases','qc.html':'qc','operations.html':'operations','workflow-runner.html':'workflow','team-hub.html':'team','connect.html':'video','workforce.html':'calendar','workflow-builder.html':'workflow','staff.html':'staff','subscription.html':'apps','integrations.html':'settings'});
 const core=user=>user.role==='platform_admin'?[{title:'Platform Console',href:'platform.html',group:'Administration',icon:'dashboard'},{title:'Account security',href:'identity.html',group:'Administration',icon:'shield'}]:[{title:'Cricket Workspace',href:'workspace.html',group:'Workspace',icon:'home'},{title:'Overview',href:'index.html',group:'Workspace',icon:'dashboard'},{title:'Account security',href:'identity.html',group:'Administration',icon:'shield'}];
 function recentKey(user){return 'cricket_nav_recent_v1:'+user.role+':'+(user.office?.id??'platform')+':'+user.id;}
 function recent(user,options,pathname){const allowed=new Set(options.map(x=>x.href));let prior=[];try{const value=JSON.parse(sessionStorage.getItem(recentKey(user))||'[]');if(Array.isArray(value))prior=value.filter(x=>typeof x==='string'&&allowed.has(x));}catch(_){}const list=[...new Set([...(allowed.has(pathname)?[pathname]:[]),...prior])].slice(0,6);try{sessionStorage.setItem(recentKey(user),JSON.stringify(list));}catch(_){}return list;}
 function insertNavIcons(){
   for(const link of document.querySelectorAll('#appSidebar .nav-item')){
     const raw=link.getAttribute('href')||'';
     const value=raw.split('?')[0].split('#')[0].replace(/^\.\//,'');
     const iconName=hrefIcon[value];
     const slot=link.querySelector('.nav-icon');
     if(!iconName||!slot||slot.dataset.crkIcon===iconName)return;
     // Leave label, link and permissions alone. Only replace the decorative glyph.
     slot.replaceChildren(svg(iconName));
     slot.dataset.crkIcon=iconName;
   }
 }
 function button(label){
   const control=document.createElement('button');control.type='button';
   control.className='crk-switcher-button';
   control.setAttribute('aria-label',label);
   return control;
 }
 async function getSession(){
   try{
     const response=await fetch('/api/auth/me',{credentials:'same-origin'});
     if(!response.ok)return null;
     const data=await response.json();
     return data.user||null;
   }catch(_){return null;}
 }
 async function getNavigation(user){
   try{
     const response=await fetch('/api/workspace/navigation',{credentials:'same-origin',cache:'no-store'});
     if(!response.ok)throw Error('Unavailable');
     const data=await response.json();
     if(!Array.isArray(data.apps)||!Array.isArray(data.pinned)||data.identity?.id!==user.id||data.identity?.role!==user.role||data.identity?.officeId!==(user.office?.id??null))throw Error('Session changed');
     // No arbitrary URLs, fragments or query parameters are allowed in the app launcher.
     return {options:data.apps.filter(a=>typeof a.href==='string'&&/^[a-z][a-z0-9-]*\.html$/.test(a.href)&&typeof a.title==='string'&&['Workspace','Office','Operations','Administration'].includes(a.group)),pinned:data.pinned,branding:data.branding,confirmed:true};
   }catch(_){return {options:core(user),pinned:[],confirmed:false};}
 }
 function createSwitcher(user,navigation){
   if(document.querySelector('.crk-switcher'))return;
   const host=document.querySelector('#dashboard .topbar .topbar-actions, .connect-top-right, .crm-top-links')||document.querySelector('body > header, body > .topbar, .shell > .content > header');
   const mount=host||document.body;if(!mount)return;
   const shell=document.createElement('div');shell.className='crk-switcher'+(!host?' crk-floating':'');
   if(['teal','ocean','violet','forest','slate'].includes(navigation.branding?.palette))shell.setAttribute('data-crk-brand',navigation.branding.palette);
   const trigger=button('Open Cricket app switcher');
   trigger.setAttribute('aria-haspopup','true');
   trigger.setAttribute('aria-expanded','false');
   trigger.setAttribute('aria-controls','crkSwitcherMenu');
   trigger.append(svg('apps'));
   const name=document.createElement('span');
   name.className='crk-switcher-label';name.textContent='Navigator';
   const hint=document.createElement('kbd');hint.textContent='Alt + G';
   trigger.append(name,hint);
   const menu=document.createElement('nav');
   menu.className='crk-switcher-menu';menu.id='crkSwitcherMenu';
   menu.setAttribute('aria-label','Cricket apps and workspaces');
   menu.hidden=true;
   const title=document.createElement('div');title.className='crk-switcher-title';
   title.textContent='Cricket Workspace';
   menu.append(title);
   const description=document.createElement('p');description.className='crk-nav-description';
   description.textContent='Move between your available workspaces.';
   const search=document.createElement('input');search.type='search';search.className='crk-nav-search';search.placeholder='Find an application…';search.value='';
   search.setAttribute('aria-label','Search available Cricket applications');search.setAttribute('autocomplete','off');
   const status=document.createElement('p');status.className='crk-nav-status';status.setAttribute('role','status');status.setAttribute('aria-live','polite');
   menu.append(description,search,status);
   const options=navigation.options;
   const pathname=location.pathname.split('/').pop()||'index.html';
   const current=options.find(a=>a.href===pathname);
   description.textContent=current?'You are in '+current.title+'. Switch to another application.':'Move between your available workspaces.';
   const quick=document.createElement('div');quick.className='crk-quick';menu.append(quick);
   const entries=[],headings=[];
   function addLink(item,parent,group,compact=false){
     const link=document.createElement('a');link.href=item.href;link.className=compact?'crk-quick-link':'crk-switcher-item';
     if(item.href===pathname)link.setAttribute('aria-current','page');
     const icon=document.createElement('span');icon.className='crk-nav-icon';icon.append(svg(glyphMap[item.icon]||'apps'));
     const label=document.createElement('span');label.className='crk-nav-name';label.textContent=item.title;
     link.append(icon,label);
     if(!compact){const arrow=svg('arrow');arrow.setAttribute('class','crk-nav-arrow');link.append(arrow);}
     parent.append(link);const entry={link,search:(item.title+' '+group+' '+(item.description||'')).toLowerCase(),compact};entries.push(entry);return entry;
   }
   const quickGroups=[];
   for(const [label,keys] of [['Pinned',navigation.pinned],['Recommended',Array.isArray(navigation.branding?.recommended)?navigation.branding.recommended:[]],['Recent in this tab',recent(user,options,pathname).filter(x=>x!==pathname)]]){
     const items=[...new Set(keys)].map(h=>options.find(a=>a.href===h)).filter(Boolean).slice(0,6);
     if(!items.length)continue;
     const heading=document.createElement('div');heading.className='crk-nav-group';heading.textContent=label;const grid=document.createElement('div');grid.className='crk-quick-grid';quick.append(heading,grid);
     const members=items.map(item=>addLink(item,grid,label,true));quickGroups.push({heading,members,grid});
   }
   for(const group of ['Workspace','Office','Operations','Administration']){
     const items=options.filter(item=>item.group===group);if(!items.length)continue;
     const heading=document.createElement('div');heading.className='crk-nav-group';heading.textContent=group;menu.append(heading);
     const members=items.map(item=>addLink(item,menu,group));headings.push({heading,members});
   }
   function filter(){
     const words=search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
     let count=0;
     for(const entry of entries){entry.link.hidden=(entry.compact&&words.length>0)||!words.every(word=>entry.search.includes(word));if(!entry.link.hidden&&!entry.compact)count++;}
     for(const g of quickGroups){g.heading.hidden=g.grid.hidden=g.members.every(e=>e.link.hidden);}
     for(const group of headings)group.heading.hidden=group.members.every(entry=>entry.link.hidden);
     status.textContent=count?count+' available '+(count===1?'destination':'destinations'):'No matching applications. Try another search.';
   }
   search.addEventListener('input',filter);filter();
   if(!navigation.confirmed){
     const unavailable=document.createElement('p');unavailable.className='crk-nav-status';
     unavailable.textContent='Application access could not be confirmed. Only core links are shown. Reload to retry.';menu.append(unavailable);
   }
   const footer=document.createElement('div');footer.className='crk-switcher-hint';
   footer.textContent='↑ ↓ Navigate · Enter Open · Esc Close · Alt + G';
   menu.append(footer);
   shell.append(trigger,menu);
   // The dashboard header has right-side identity/sign-out controls. Preserve
   // their order. Other pages can append at the end of their own header.
   if(host?.classList.contains('topbar-actions'))mount.prepend(shell);
   else mount.append(shell);
   const setOpen=(visible,restore=true)=>{
     menu.hidden=!visible;
     trigger.setAttribute('aria-expanded',String(visible));
     if(visible){search.value='';filter();search.focus();}
     else if(restore)trigger.focus();
   };
   trigger.addEventListener('click',()=>{
     const visible=menu.hidden;
     setOpen(visible);
     if(!visible)trigger.focus();
   });
   document.addEventListener('pointerdown',e=>{
     if(!menu.hidden&&!shell.contains(e.target))setOpen(false,false);
   });
   document.addEventListener('keydown',e=>{
     const editable=e.target?.closest?.('input,textarea,select,[contenteditable=true]');
     if(e.altKey&&!e.ctrlKey&&!e.metaKey&&e.key.toLowerCase()==='g'&&!editable){
       e.preventDefault();setOpen(menu.hidden);
     }
     if(menu.hidden)return;
     if(e.key==='Escape'){e.preventDefault();setOpen(false);return;}
     if(e.target!==search&&!entries.some(entry=>entry.link===e.target))return;
     const visible=entries.filter(entry=>!entry.link.hidden).map(entry=>entry.link);
     const current=visible.indexOf(e.target);
     if(e.key==='ArrowDown'&&visible.length){e.preventDefault();visible[(current+1)%visible.length].focus();}
     else if(e.key==='ArrowUp'&&visible.length){e.preventDefault();if(current===0)search.focus();else visible[current<0?visible.length-1:current-1].focus();}
     else if(e.key==='Enter'&&e.target===search&&visible.length){e.preventDefault();visible[0].click();}
   });
   shell.addEventListener('focusout',e=>{if(!menu.hidden&&e.relatedTarget&&!shell.contains(e.relatedTarget))setOpen(false,false);});
 }
 // Load real-time Connect notifications on every entitled Cricket screen.
 // The dedicated Connect screen already includes this asset and owns its SSE
 // signaling channel; other screens subscribe to the same office event stream.
 async function loadScript(src){
   if(document.querySelector('script[src="'+src+'"]'))return;
   await new Promise((resolve,reject)=>{
     const el=document.createElement('script');
     el.src=src;
     el.onload=resolve;el.onerror=reject;
     document.head.append(el);
   });
 }
 async function startConnectAlerts(){
   try{
     if(!document.querySelector('link[href="connect-alerts.css"]')){
       const style=document.createElement('link');
       style.rel='stylesheet';style.href='connect-alerts.css';document.head.append(style);
     }
     if(!window.CricketSound)await loadScript('sound-engine.js');
     await loadScript('connect-alerts.js');
   }catch(_){/* Other workspaces remain fully usable without notifications. */}
 }
 async function initialize(){
   const page=location.pathname.split('/').pop();
   if(['office.html','login.html'].includes(page))return;
   insertNavIcons();
   const user=await getSession();
   if(!user)return;
   // Shared chrome is independent of app-specific themes and business logic.
   if(document.head&&!document.querySelector('link[href="cricket-navigator.css"]')){
     const style=document.createElement('link');style.rel='stylesheet';style.href='cricket-navigator.css';document.head.append(style);
   }
   const navigation=await getNavigation(user);
   createSwitcher(user,navigation);
   const salesPages=['crm.html','flow.html','shift-tracker.html','call-operations.html','client-access.html'];
   if(navigation.confirmed&&navigation.options.some(x=>x.href==='connect.html')&&page!=='connect.html'&&!salesPages.includes(page))
     void startConnectAlerts();
   // In legacy rendering a navigation link may be replaced after login, so
   // restore glyphs when its underlying element changes, never a label.
   const nav=document.querySelector('#appSidebar .nav');
   if(nav&&window.MutationObserver){
     new MutationObserver(()=>insertNavIcons()).observe(nav,{childList:true,subtree:true});
   }
   for(const a of document.querySelectorAll('.op-top nav a')){
     if(a.getAttribute('href')===page)a.setAttribute('aria-current','page');
   }
 }
 if(document.readyState==='loading')
   document.addEventListener('DOMContentLoaded',()=>void initialize(),{once:true});
 else void initialize();
})();
