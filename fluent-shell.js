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
 const moduleItems=[
  {title:'Account security',href:'identity.html',icon:'settings',roles:['agent','qc','admin']},
  {title:'Cricket Communities',href:'communities.html',icon:'cases',module:'communities',roles:['agent','qc','admin']},
  {title:'Cricket Calendar',href:'calendar.html',icon:'cases',module:'calendar',roles:['agent','qc','admin']},
  {title:'Cricket To-Do',href:'todo.html',icon:'cases',module:'todo',roles:['agent','qc','admin']},
  {title:'Cricket Cloud',href:'cloud.html',icon:'cases',module:'cloud',roles:['agent','qc','admin']},
  {title:'Cricket Lists',href:'lists.html',icon:'overview',module:'lists',roles:['agent','qc','admin']},
  {title:'Cricket Flow',href:'flow.html',icon:'outbound',module:'clover_crm',roles:['agent','admin']},
  {title:'Shift Tracker',href:'shift-tracker.html',icon:'calendar',module:'clover_crm',roles:['agent','admin']},
  {title:'Live call operations',href:'call-operations.html',icon:'operations',module:'clover_crm',roles:['admin']},
  {title:'Client access',href:'client-access.html',icon:'staff',module:'clover_crm',roles:['admin']},
  {title:'Cricket CRM',href:'crm.html',icon:'cases',module:'clover_crm',roles:['agent','admin']},
  {title:'Cricket Workspace',href:'workspace.html',icon:'apps'},
  {title:'Overview',href:'index.html',icon:'overview'},
  {title:'Analytics',href:'analytics.html',icon:'analytics',module:'analytics'},
  {title:'Inbound',href:'inbound.html',icon:'inbound',module:'workflow_builder',roles:['agent','admin'],template:'neutrauma'},
  {title:'Outbound',href:'outbound.html',icon:'outbound',module:'workflow_builder',roles:['agent','admin'],template:'neutrauma'},
  {title:'Office workflows',href:'office-workflow.html',icon:'workflow',module:'workflow_builder',roles:['agent','admin'],template:'starter'},
  {title:'Guided workflows',href:'workflow-runner.html',icon:'workflow',module:'workflow_builder',roles:['agent','admin']},
  {title:'Quality control',href:'qc.html',icon:'qc',module:'quality_control',roles:['qc','admin']},
  {title:'Quality feedback',href:'coaching.html',icon:'qc',module:'quality_control',roles:['agent','qc','admin']},
  {title:'Case archive',href:'cases.html',icon:'cases',module:'case_management',roles:['admin']},
  {title:'Cricket Teams',href:'team-hub.html',icon:'team',module:'team_hub'},
  {title:'Cricket Connect',href:'connect.html',icon:'video',module:'communications'},
  {title:'Workforce',href:'workforce.html',icon:'calendar',module:'workforce'},
  {title:'Live operations',href:'operations.html',icon:'operations',module:'workforce',roles:['admin']},
  {title:'Workflow Builder',href:'workflow-builder.html',icon:'workflow',module:'workflow_builder',roles:['admin']},
  {title:'Staff accounts',href:'staff.html',icon:'staff',roles:['admin']},
  {title:'My modules',href:'subscription.html',icon:'apps',roles:['admin']}
 ];
 const groupFor=item=>['communities.html','calendar.html','todo.html','cloud.html','lists.html','team-hub.html','connect.html'].includes(item.href)?'Office': ['staff.html','subscription.html','platform.html'].includes(item.href)?'Administration':['index.html','workspace.html'].includes(item.href)?'Workspace':'Operations';
 const hrefIcon=Object.freeze(Object.fromEntries(moduleItems.map(x=>[x.href,x.icon])));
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
 async function getModules(user){
   if(!user.office)return {};
   try{
     const response=await fetch('/api/modules/me',{credentials:'same-origin'});
     if(!response.ok)return {};
     const data=await response.json();
     return Object.fromEntries((data.modules||[]).map(x=>[x.key,x.enabled]));
   }catch(_){return {};}
 }
 function createSwitcher(user,availability){
   if(document.querySelector('.crk-switcher'))return;
   const host=document.querySelector('#dashboard .topbar .topbar-actions, .connect-top-right, .crm-top-links')||document.querySelector('body > header, body > .topbar');
   if(!host)return;
   const shell=document.createElement('div');shell.className='crk-switcher';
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
   title.textContent='Cricket Navigator';
   menu.append(title);
   const description=document.createElement('p');description.className='crk-nav-description';
   description.textContent='Move between your available workspaces.';
   const search=document.createElement('input');search.type='search';search.className='crk-nav-search';search.placeholder='Find an application…';search.value='';
   search.setAttribute('aria-label','Search available Cricket applications');search.setAttribute('autocomplete','off');
   const status=document.createElement('p');status.className='crk-nav-status';status.setAttribute('role','status');status.setAttribute('aria-live','polite');
   menu.append(description,search,status);
   const options=user.role==='platform_admin'
     ? [{title:'Platform administration',href:'platform.html',icon:'apps'},{title:'Account security',href:'identity.html',icon:'settings'}]
     :moduleItems.filter(item=>{
       if(item.roles&&!item.roles.includes(user.role))return false;
       if(item.template&&item.template!==user.office?.workflowTemplate)return false;
       if(item.module&&availability[item.module]!==true)return false;
       return true;
     });
   const pathname=location.pathname.split('/').pop()||'index.html';
   const groups=['Workspace','Office','Operations','Administration'];
   const entries=[],headings=[];
   for(const group of groups){
     const items=options.filter(item=>groupFor(item)===group);
     if(!items.length)continue;
     const heading=document.createElement('div');heading.className='crk-nav-group';heading.textContent=group;menu.append(heading);
     const members=[];headings.push({heading,members});
     for(const item of items){
       const link=document.createElement('a');
       link.href=item.href;link.className='crk-switcher-item';
       if(item.href===pathname)link.setAttribute('aria-current','page');
       const icon=document.createElement('span');icon.className='crk-nav-icon';icon.append(svg(item.icon));
       const label=document.createElement('span');label.className='crk-nav-name';label.textContent=item.title;
       const arrow=svg('arrow');arrow.setAttribute('class','crk-nav-arrow');
       link.append(icon,label,arrow);menu.append(link);
       const entry={link,search:(item.title+' '+group).toLowerCase()};entries.push(entry);members.push(entry);
     }
   }
   function filter(){
     const words=search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
     let count=0;
     for(const entry of entries){entry.link.hidden=!words.every(word=>entry.search.includes(word));if(!entry.link.hidden)count++;}
     for(const group of headings)group.heading.hidden=group.members.every(entry=>entry.link.hidden);
     status.textContent=count?count+' available '+(count===1?'destination':'destinations'):'No matching applications. Try another search.';
   }
   search.addEventListener('input',filter);filter();
   if(user.office&&!Object.keys(availability).length){
     const unavailable=document.createElement('p');unavailable.className='crk-nav-status';
     unavailable.textContent='Module access could not be confirmed. Some apps may be hidden until you reload.';menu.append(unavailable);
   }
   const footer=document.createElement('div');footer.className='crk-switcher-hint';
   footer.textContent='↑ ↓ Navigate · Enter Open · Esc Close · Alt + G';
   menu.append(footer);
   shell.append(trigger,menu);
   // The dashboard header has right-side identity/sign-out controls. Preserve
   // their order. Other pages can append at the end of their own header.
   if(host.classList.contains('topbar-actions'))host.prepend(shell);
   else host.append(shell);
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
   const available=await getModules(user);
   createSwitcher(user,available);
   const salesPages=['crm.html','flow.html','shift-tracker.html','call-operations.html','client-access.html'];
   if(available.communications===true&&page!=='connect.html'&&!salesPages.includes(page))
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
