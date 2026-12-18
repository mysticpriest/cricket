'use strict';
/*
 * Cricket / shared enterprise shell enhancements.
 * Progressive enhancement only: if this file is unavailable, all native
 * navigation and pages keep working. No frameworks, tracking, or external APIs.
 */
(()=>{
 const NS='http://www.w3.org/2000/svg';
 const GLYPHS=Object.freeze({
   home:['M3 10l9-7 9 7v11H3z M9 21v-8h6v8'],
   table:['M3 4h18v16H3z M3 9h18 M3 15h18 M9 9v11 M15 9v11'],
   document:['M5 3h10l4 4v14H5z M14 3v5h5 M8 12h8 M8 16h6'],
   book:['M12 6v15 M3 4h5a4 4 0 0 1 4 3 4 4 0 0 1 4-3h5v15h-5a4 4 0 0 0-4 2 4 4 0 0 0-4-2H3z'],
   check:['M4 4h16v16H4z M7 12l3 3 7-7'],
   clock:['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18 M12 7v5l3 2'],
   chat:['M4 4h16v12H9l-5 4z','M8 9h8','M8 12h5'],
   phone:['M5 3h4l2 5-3 2a13 13 0 0 0 6 6l2-3 5 2v4c0 1-1 2-2 2A17 17 0 0 1 3 5c0-1 1-2 2-2z'],
   cloud:['M6 18h12a4 4 0 0 0 0-8h-1a5 5 0 0 0-10-1 4 4 0 0 0-1 9z'],
   bell:['M6 17h12l-2-3V9a4 4 0 0 0-8 0v5z','M10 20h4'],
   form:['M5 3h14v18H5z','M8 8h8','M8 12h8','M8 16h5'],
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
 const glyphMap={home:'home',dashboard:'overview',table:'table',cloud:'cloud',people:'team',chat:'chat',check:'check',calendar:'calendar',contact:'staff',phone:'phone',clock:'clock',workflow:'workflow',shield:'qc',chart:'analytics',settings:'settings'};
 const hrefIcon=Object.freeze({'workspace.html':'apps','index.html':'overview','crm.html':'cases','analytics.html':'analytics','inbound.html':'inbound','outbound.html':'outbound','cases.html':'cases','qc.html':'qc','operations.html':'operations','workflow-runner.html':'workflow','team-hub.html':'team','connect.html':'chat','workforce.html':'calendar','workflow-builder.html':'workflow','staff.html':'staff','subscription.html':'apps','integrations.html':'settings'});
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

 const OFFICE_RAIL=[
 ['workspace.html','Home','home'],['connect.html','Messages','chat'],['crm.html','CRM','briefcase'],['flow.html','Calls','phone'],['calendar.html','Schedule','calendar'],['todo.html','Tasks','check'],['lists.html','Lists','table'],['docs.html','Docs','document'],['forms.html','Forms','form'],['cloud.html','Cloud','cloud'],['team-hub.html','Teams','team'],['communities.html','Commons','team'],['knowledge.html','Knowledge','book'],['notifications.html','Alerts','bell'],['spotlight.html','Search','search'],['identity.html','Account','settings']
 ];
 function createOfficeRail(navigation,page){
   const body=document.body;if(!body?.dataset.crkOffice||!navigation.confirmed||document.querySelector('.crk-office-rail'))return;
   const palette=navigation.branding?.palette;if(navigation.branding?.revision>0&&['teal','ocean','violet','forest','slate'].includes(palette))body.dataset.crkOfficeBrand=palette;
   const allowed=new Set(navigation.options.map(a=>a.href)),host=body.querySelector(':scope > header')||body.querySelector('.shell > .content > header');
   if(!host)return;
   if(body.dataset.crkOffice!=='home'){
     const rail=document.createElement('nav');rail.className='crk-office-rail';rail.setAttribute('aria-label','Cricket application rail');
     for(const [href,title,icon] of OFFICE_RAIL){if(!allowed.has(href))continue;const a=document.createElement('a');a.href=href;a.title=title;a.setAttribute('aria-label',title);if(href===page)a.setAttribute('aria-current','page');if(href==='identity.html')a.classList.add('crk-rail-end');const label=document.createElement('span');label.textContent=title;a.append(svg(icon),label);rail.append(a);}
     if(rail.children.length){host.after(rail);body.classList.add('crk-has-rail');}
   }
   const resize=()=>body.style.setProperty('--crk-header-height',Math.ceil(host.getBoundingClientRect().height)+'px');resize();if(window.ResizeObserver)new ResizeObserver(resize).observe(host);else window.addEventListener('resize',resize);
   const actions=host.querySelector('.connect-top-right')||host;
   if(allowed.has('spotlight.html')&&page!=='spotlight.html'&&page!=='workspace.html'){const a=document.createElement('a');a.href='spotlight.html';a.className='crk-header-link';a.setAttribute('aria-label','Search workspace');const label=document.createElement('span');label.textContent='Search';a.append(svg('search'),label);actions.append(a);}
   if(allowed.has('notifications.html')&&page!=='notifications.html'&&page!=='connect.html'){const a=document.createElement('a');a.href='notifications.html';a.className='crk-header-link';a.setAttribute('aria-label','Notification Center');const label=document.createElement('span');label.textContent='Alerts';a.append(svg('bell'),label);actions.append(a);}
 }
 function connectNotificationDrawer(navigation,page){
   if(!document.body?.dataset?.crkOffice||!navigation.confirmed||!navigation.options.some(a=>a.href==='notifications.html')||page==='notifications.html')return;
   const make=(tag,value,cls)=>{const n=document.createElement(tag);if(value!==undefined)n.textContent=String(value);if(cls)n.className=cls;return n;};
   let panel=document.getElementById('coNoticePanel'),trigger=document.getElementById('coNoticeToggle');
   if(!panel){
     const old=document.querySelector('.crk-header-link[aria-label="Notification Center"]'),header=document.querySelector('body > header, .shell > .content > header');
     if(!header)return;
     trigger=make('button',undefined,'crk-header-link');trigger.type='button';trigger.setAttribute('aria-label','Notification Center');trigger.append(svg('bell'),make('span','Alerts'));if(old)old.replaceWith(trigger);else header.append(trigger);
     panel=make('aside',undefined,'co-notice-panel crk-global-notice');panel.id='coNoticePanel';panel.hidden=true;panel.setAttribute('aria-label','Notification Center');
     const head=make('div',undefined,'co-notice-head'),close=make('button','×','crk-notice-button');close.id='coNoticeClose';close.type='button';close.setAttribute('aria-label','Close notifications');head.append(make('h2','Notification Center'),close);
     const tools=make('div',undefined,'co-notice-tools'),full=make('a','Open full center'),refresh=make('button','Refresh','crk-notice-button');full.href='notifications.html';refresh.id='coNoticeRefresh';refresh.type='button';tools.append(full,refresh);
     const status=make('p',undefined,'co-notice-caption');status.id='coNoticeStatus';status.setAttribute('role','status');const content=make('div');content.id='coNoticeContent';panel.append(head,tools,status,content);document.body.append(panel);
   }
   if(!trigger)return;trigger.hidden=false;trigger.setAttribute('aria-controls',panel.id);trigger.setAttribute('aria-expanded','false');
   const allowed=new Set(navigation.options.map(a=>a.href)),body=document.getElementById('coNoticeContent'),status=document.getElementById('coNoticeStatus'),close=document.getElementById('coNoticeClose'),refresh=document.getElementById('coNoticeRefresh');
   const filters=make('div',undefined,'crk-notice-tabs'),unread=make('button','For you','crk-notice-button'),timeline=make('button','Timeline','crk-notice-button');unread.type=timeline.type='button';filters.append(unread,timeline);panel.insertBefore(filters,status);
   let epoch=0,busy=false,mode='unread',enabled=true;
   function safeHref(raw){if(typeof raw!=='string')return null;const base=raw.split('?')[0];return allowed.has(base)&&(raw===base||/^(?:workflow-runner|knowledge|lists|docs|forms)\.html\?id=[a-f0-9-]{36}$/i.test(raw))?raw:null;}
   function group(title){const section=make('section',undefined,'co-notice-group');section.append(make('h3',title));body.append(section);return section;}
   function controls(){unread.setAttribute('aria-pressed',String(mode==='unread'));timeline.setAttribute('aria-pressed',String(mode==='all'));unread.disabled=timeline.disabled=refresh.disabled=busy;}
   async function load(){if(panel.hidden||busy||!enabled)return;busy=true;controls();const token=++epoch;body.replaceChildren();status.textContent='Loading your notifications…';try{const r=await fetch('/api/workspace/inbox?state='+mode+'&type=all',{credentials:'same-origin',cache:'no-store'});if(!r.ok)throw Object.assign(Error('Notifications unavailable. Open Notification Center to retry.'),{status:r.status});const d=await r.json();if(token!==epoch||panel.hidden)return;
     if(mode==='unread'){const actions=group('Action required'),pending=(Array.isArray(d.actions)?d.actions:[]).filter(a=>Number.isFinite(a.count)&&a.count>0);for(const a of pending){const row=make('div',undefined,'co-notice-row'),link=safeHref(a.href),label=make(link?'a':'strong',a.title);if(link)label.href=link;row.append(label,make('span',a.count,'co-notice-count'));actions.append(row);}if(!pending.length)actions.append(make('p','No outstanding actions.','co-notice-caption'));}
     const inbox=group(mode==='unread'?'Unread notifications':'Recent notifications'),notices=Array.isArray(d.notifications)?d.notifications:[];
     for(const n of notices.slice(0,20)){const row=make('div',undefined,'co-notice-row crk-notice-detail'),link=safeHref(n.href),label=make(link?'a':'strong',n.title),content=make('div',undefined,'crk-notice-text');if(link)label.href=link;content.append(label,make('small',new Date(n.createdAt).toLocaleString()));row.dataset.unread=String(!n.readAt);row.append(content);if(typeof n.id==='string'&&/^[a-f0-9-]{36}$/i.test(n.id)){const mark=make('button',n.readAt?'Unread':'Read','crk-notice-button');mark.type='button';mark.setAttribute('aria-label',n.readAt?'Mark notification unread':'Mark notification read');mark.onclick=()=>void change(n.id,!n.readAt);row.append(mark);}inbox.append(row);}
     if(!notices.length)inbox.append(make('p','No matching notifications.','co-notice-caption'));status.textContent=Number.isFinite(d.unread)?d.unread+' unread · '+Math.min(notices.length,20)+' shown':'Current notifications';
   }catch(e){if(token===epoch&&!panel.hidden){body.replaceChildren();status.textContent=e.message;if(e.status===401||e.status===403){enabled=false;toggle(false,false);trigger.hidden=true;}}}finally{if(token===epoch){busy=false;controls();}}}
   async function change(id,read){if(busy||panel.hidden||!enabled)return;busy=true;controls();const token=++epoch;for(const b of body.querySelectorAll('button'))b.disabled=true;try{const r=await fetch('/api/workspace/inbox/read',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({ids:[id],read})});if(!r.ok)throw Object.assign(Error('Could not update notification.'),{status:r.status});if(token===epoch){busy=false;await load();}}catch(e){if(token===epoch&&!panel.hidden){status.textContent=e.message;if(e.status===401||e.status===403){enabled=false;toggle(false,false);trigger.hidden=true;}}}finally{if(token===epoch){busy=false;controls();for(const b of body.querySelectorAll('button'))b.disabled=false;}}}
   function toggle(open,focus=true){if(open&&!enabled)return;panel.hidden=!open;trigger.setAttribute('aria-expanded',String(open));if(open){void load();if(focus)close.focus();}else{++epoch;busy=false;controls();body.replaceChildren();status.textContent='';if(focus)trigger.focus();}}
   function filter(next){if(busy||mode===next)return;mode=next;void load();}
   unread.onclick=()=>filter('unread');timeline.onclick=()=>filter('all');trigger.onclick=()=>toggle(panel.hidden);close.onclick=()=>toggle(false);refresh.onclick=()=>void load();
   document.addEventListener('cricket:connect-unavailable',()=>{enabled=false;toggle(false,false);trigger.hidden=true;});
   panel.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();toggle(false);}});
   controls();if(page==='connect.html'&&window.innerWidth>=1500)toggle(true,false);
 }
 function createSwitcher(user,navigation){
   if(document.querySelector('.crk-switcher'))return;
   const host=document.querySelector('#dashboard .topbar .topbar-actions, .connect-top-right, .crm-top-links')||document.querySelector('body > header, body > .topbar, .shell > .content > header');
   const mount=host||document.body;if(!mount)return;
   const shell=document.createElement('div');shell.className='crk-switcher'+(!host?' crk-floating':'');
   if(navigation.branding?.revision>0&&['teal','ocean','violet','forest','slate'].includes(navigation.branding?.palette))shell.setAttribute('data-crk-brand',navigation.branding.palette);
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
     const icon=document.createElement('span');icon.className='crk-nav-icon';icon.append(svg(({ 'docs.html':'document','knowledge.html':'book','forms.html':'form','notifications.html':'bell','spotlight.html':'search','crm.html':'briefcase' })[item.href]||glyphMap[item.icon]||'apps'));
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
   const isOpen=()=>trigger.getAttribute('aria-expanded')==='true';
   const setOpen=(visible,restore=true)=>{
     if(visible===isOpen())return;
     trigger.setAttribute('aria-expanded',String(visible));
     if(window.CricketMotion){window.CricketMotion.menu(menu,trigger,visible);window.CricketMotion.edge(menu);}
     else menu.hidden=!visible;
     if(visible){search.value='';filter();search.focus();}
     else if(restore)trigger.focus();
   };
   trigger.addEventListener('click',()=>{
     const visible=!isOpen();
     setOpen(visible);
     if(!visible)trigger.focus();
   });
   document.addEventListener('pointerdown',e=>{
     if(isOpen()&&!shell.contains(e.target))setOpen(false,false);
   });
   document.addEventListener('keydown',e=>{
     const editable=e.target?.closest?.('input,textarea,select,[contenteditable=true]');
     if(e.altKey&&!e.ctrlKey&&!e.metaKey&&e.key.toLowerCase()==='g'&&!editable){
       e.preventDefault();setOpen(!isOpen());
     }
     if(!isOpen())return;
     if(e.key==='Escape'){e.preventDefault();setOpen(false);return;}
     if(e.target!==search&&!entries.some(entry=>entry.link===e.target))return;
     const visible=entries.filter(entry=>!entry.link.hidden).map(entry=>entry.link);
     const current=visible.indexOf(e.target);
     if(e.key==='ArrowDown'&&visible.length){e.preventDefault();visible[(current+1)%visible.length].focus();}
     else if(e.key==='ArrowUp'&&visible.length){e.preventDefault();if(current===0)search.focus();else visible[current<0?visible.length-1:current-1].focus();}
     else if(e.key==='Enter'&&e.target===search&&visible.length){e.preventDefault();visible[0].click();}
   });
   shell.addEventListener('focusout',e=>{if(isOpen()&&e.relatedTarget&&!shell.contains(e.relatedTarget))setOpen(false,false);});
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
 function createWorkerNavigation(user,navigation,page){
   if(user.role!=='agent'||page!=='flow.html'||!navigation.confirmed||!navigation.options.some(a=>a.href==='flow.html'))return false;
   const nav=document.querySelector('#flow-sidebar nav');if(!nav)return false;
   const allowed=new Set(navigation.options.map(a=>a.href));const links=[...nav.querySelectorAll('a[href]')];
   for(const a of links){const raw=a.getAttribute('href'),base=raw.split('?')[0];if(raw==='/legal.html')continue;if(raw==='index.html')continue;if(!allowed.has(base))a.hidden=true;}
   const management=[...nav.querySelectorAll('.flow-nav-label')].find(n=>n.textContent==='MANAGEMENT');if(management)management.textContent='OTHER WORK';
   const more=document.createElement('details');more.className='worker-apps';const summary=document.createElement('summary');summary.textContent='More applications';more.append(summary);
   const existing=new Set(links.map(a=>a.getAttribute('href').split('?')[0]));
   for(const a of navigation.options){if(existing.has(a.href))continue;const link=document.createElement('a');link.href=a.href;link.textContent=a.title;more.append(link);}
   if(more.children.length>1)nav.append(more);
   return true;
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
   if(!createWorkerNavigation(user,navigation,page)){createSwitcher(user,navigation);createOfficeRail(navigation,page);connectNotificationDrawer(navigation,page);}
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

