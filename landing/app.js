'use strict';
(function(){
 const $=id=>document.getElementById(id),nav=$('navlinks'),menu=document.querySelector('.menu');
 const header=document.querySelector('.site-header'),desktop=matchMedia('(min-width: 981px) and (hover: hover) and (pointer: fine)'),wide=matchMedia('(min-width: 981px)');
 const mega=[...nav.querySelectorAll('.mega')];let closeTimer=0,openTimer=0,hovered=null;
 function clearTimers(){clearTimeout(closeTimer);clearTimeout(openTimer);}
 function closeMenus(){clearTimers();hovered=null;mega.forEach(other=>other.open=false);}
 function setMenu(open){if(!open)closeMenus();nav.classList.toggle('open',open);menu.setAttribute('aria-expanded',String(open));menu.setAttribute('aria-label',open?'Close navigation':'Open navigation');menu.querySelector('.nav-menu-label').textContent=open?'Close':'Menu';}
 function show(item){mega.forEach(other=>{if(other!==item)other.open=false;});item.open=true;}
 function closeUnfocused(){for(const item of mega)if(!item.contains(document.activeElement))item.open=false;}
 menu.addEventListener('click',()=>setMenu(!nav.classList.contains('open')));
 for(const item of mega){
   item.addEventListener('toggle',()=>{if(item.open)mega.forEach(other=>{if(other!==item)other.open=false;});});
   item.addEventListener('pointerenter',e=>{if(!desktop.matches||e.pointerType!=='mouse')return;clearTimers();hovered=item;openTimer=setTimeout(()=>{if(hovered===item&&desktop.matches)show(item);},85);});
   item.addEventListener('pointerleave',e=>{if(!desktop.matches||e.pointerType!=='mouse')return;clearTimers();hovered=null;closeTimer=setTimeout(closeUnfocused,180);});
   item.querySelector('summary').addEventListener('keydown',e=>{if(e.key==='ArrowDown'){e.preventDefault();clearTimers();show(item);item.querySelector('.mega-link')?.focus();}});
 }
 nav.addEventListener('pointerleave',e=>{if(desktop.matches&&e.pointerType==='mouse'){clearTimers();hovered=null;closeTimer=setTimeout(closeUnfocused,180);}});
 for(const link of nav.querySelectorAll('a'))link.addEventListener('click',()=>setMenu(false));
 document.addEventListener('pointerdown',e=>{if(!header.contains(e.target))setMenu(false);});
 document.addEventListener('focusin',e=>{if(!header.contains(e.target)&&wide.matches)closeMenus();});
 document.addEventListener('keydown',e=>{if(e.key!=='Escape')return;const open=mega.find(d=>d.open);if(open){e.preventDefault();clearTimers();open.open=false;open.querySelector('summary').focus();}else if(nav.classList.contains('open')){e.preventDefault();setMenu(false);menu.focus();}});
 wide.addEventListener('change',()=>setMenu(false));
 desktop.addEventListener('change',()=>closeMenus());
 header.dataset.navReady='true';
 $('year').textContent=new Date().getFullYear();
 const reduce=matchMedia('(prefers-reduced-motion: reduce)');
 if('IntersectionObserver' in window&&!reduce.matches){const observer=new IntersectionObserver(entries=>entries.forEach(e=>{if(e.isIntersecting){e.target.classList.add('animate-in');observer.unobserve(e.target);}}),{threshold:.12});document.querySelectorAll('.reveal').forEach(e=>observer.observe(e));}
 // A selector changes only the static illustration, never simulates a live app.
 const showcase={desktop:['Cricket Desktop','A configurable workspace for your daily operations.','Desktop'],connect:['Cricket Connect','Office conversations and notifications in one place.','Connect'],crm:['Cricket CRM','Prospects, calling lists and documented outreach.','CRM'],workflows:['Cricket Workflows','Guide teams through repeatable processes.','Workflows']};
 const previewButtons=[...document.querySelectorAll('[data-showcase]')],previewImage=$('showcase-image');
 if(previewImage&&previewButtons.length){const panel=previewImage.closest('.showcase-figure'),controls=previewButtons[0].closest('.showcase-tabs');let selected='desktop';controls.hidden=false;function selectPreview(key){if(!Object.hasOwn(showcase,key)||key===selected)return;selected=key;const [name,description,label]=showcase[key];previewButtons.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.showcase===key)));previewImage.src='./preview-'+key+'.svg';previewImage.alt=name+' — illustrative interface with fictional information';$('showcase-name').textContent=name;$('showcase-description').textContent=description;const link=$('showcase-link');link.href='./product-'+key+'.html';link.textContent='Explore '+label+' →';if(!reduce.matches&&panel.animate)panel.animate([{opacity:.82},{opacity:1}],{duration:240,easing:'ease-out'});}previewButtons.forEach(b=>b.addEventListener('click',()=>selectPreview(b.dataset.showcase)));}
 let scrolled=false;function updateHeaderDepth(){const next=window.scrollY>16;if(next!==scrolled){scrolled=next;header.dataset.scrolled=String(next);}}window.addEventListener('scroll',updateHeaderDepth,{passive:true});updateHeaderDepth();
 const benefits=[...document.querySelectorAll('[data-benefit]')];
 function selectBenefit(index,focus=false){benefits.forEach((b,i)=>{const active=i===index;b.setAttribute('aria-selected',String(active));b.tabIndex=active?0:-1;$(b.getAttribute('aria-controls')).hidden=!active;if(active&&focus)b.focus({preventScroll:true});});}
 benefits.forEach((b,i)=>{b.addEventListener('click',()=>selectBenefit(i));b.addEventListener('keydown',e=>{let next=i;if(e.key==='ArrowRight')next=(i+1)%benefits.length;else if(e.key==='ArrowLeft')next=(i+benefits.length-1)%benefits.length;else if(e.key==='Home')next=0;else if(e.key==='End')next=benefits.length-1;else return;e.preventDefault();selectBenefit(next,true);});});


 const cards=[...document.querySelectorAll('.product-card[data-category]')],filters=[...document.querySelectorAll('[data-filter]')],search=$('product-search');let category='all';
 function filterProducts(){if(!search)return;const query=search.value.trim().toLowerCase(),words=query.split(/\s+/).filter(Boolean);let count=0;for(const card of cards){const show=(category==='all'||card.dataset.suite===category||(category==='concept'&&card.dataset.category==='concept'))&&words.every(word=>card.dataset.name.toLowerCase().includes(word));card.hidden=!show;if(show)count++;}filters.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.filter===category)));$('catalog-count').textContent=count+' product'+(count===1?'':'s')+(count?'':' — try a different search.');const reset=$('catalog-reset');if(reset)reset.hidden=category==='all'&&!query;}
 filters.forEach(b=>b.addEventListener('click',()=>{category=b.dataset.filter;filterProducts();}));search?.addEventListener('input',filterProducts);$('catalog-reset')?.addEventListener('click',()=>{category='all';search.value='';filterProducts();search.focus();});
 const needs=[...document.querySelectorAll('[data-need]')],result=$('finder-result');
 const recommendation={sales:[['crm','Cricket CRM'],['flow','Flow Dialler']],team:[['teams','Cricket Teams'],['connect','Cricket Connect']],operations:[['workflows','Cricket Workflows'],['analytics','Cricket Analytics'],['shifts','Shift Tracker'],['quality','Quality Control']],files:[['lists','Cricket Lists (concept)'],['cloud','Cricket Cloud (concept)'],['todo','Cricket To-Do (concept)'],['communities','Cricket Communities (concept)']]};
 function updateFinder(){if(!result)return;const selected=needs.filter(n=>n.checked).map(n=>n.dataset.need),found=selected.flatMap(n=>recommendation[n]);result.replaceChildren();if(found.length){const office=selected.some(n=>n==='team'||n==='files'),operations=selected.some(n=>n==='sales'||n==='operations'),suite=office&&operations?'one':office?'office':'operations',name={one:'Cricket One',office:'Cricket Office',operations:'Cricket Operations'}[suite],box=document.createElement('div'),hint=document.createElement('small'),link=document.createElement('a');box.className='finder-suite';hint.textContent='Suggested planned suite';link.href='#suite-'+suite;link.textContent=name+' →';box.append(hint,link);result.append(box);}const title=document.createElement('p');title.textContent=found.length?'Products to explore':'Select at least one area to see suggestions.';result.append(title);if(found.length){const list=document.createElement('ul');for(const [id,label] of found){const li=document.createElement('li'),a=document.createElement('a');a.href='./product-'+id+'.html';a.textContent=label+' ↗';li.append(a);list.append(li);}result.append(list);}}
 needs.forEach(n=>n.addEventListener('change',updateFinder));updateFinder();
 const dialog=$('plan-dialog');let opener;const registration='https://app.getcricketapp.online/register.html';
 if(dialog)document.querySelectorAll('[data-plan]').forEach(b=>b.addEventListener('click',()=>{const plan=b.dataset.plan.toLowerCase();if(!['standard','business','enterprise'].includes(plan))return;const href=registration+'?plan='+encodeURIComponent(plan);if(typeof dialog.showModal!=='function'){location.href=href;return;}$('plan-title').textContent=b.dataset.plan;$('plan-amount').textContent='$'+b.dataset.price+' USD / month';$('plan-questionnaire').href=href;opener=b;dialog.showModal();document.documentElement.classList.add('dialog-open');$('plan-close').focus();}));$('plan-close')?.addEventListener('click',()=>dialog.close());dialog?.addEventListener('close',()=>{document.documentElement.classList.remove('dialog-open');opener?.focus();});document.documentElement.classList.add('enhanced');
})();