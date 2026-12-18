'use strict';
/* Local-only presentation effects. Never wrap fetch, retry requests, intercept ordinary
   application clicks, or infer that a write succeeded. Call success() only after success. */
(()=>{
 if(window.CricketMotion)return;
 const reduced=()=>window.matchMedia('(prefers-reduced-motion: reduce)').matches;
 const fine=()=>window.matchMedia('(pointer:fine) and (hover:hover)').matches;
 const ease='cubic-bezier(.16,1,.3,1)',move='cubic-bezier(.45,0,.25,1)';
 const active=new WeakMap(),listKeys=new WeakMap(),segmentState=new WeakMap(),busyButtons=new WeakMap(),menuState=new WeakMap();
 const animate=(el,frames,options={})=>{
   if(!el||reduced()||typeof el.animate!=='function')return null;
   active.get(el)?.cancel();const a=el.animate(frames,{duration:150,easing:ease,...options});
   active.set(el,a);a.finished.catch(()=>{}).finally(()=>{if(active.get(el)===a)active.delete(el);});return a;
 };
 const motion=(el,frames,options)=>animate(el,frames,options);
 function pulse(el){return motion(el,[{opacity:.7,scale:'.985'},{opacity:1,scale:'1.025',offset:.6},{opacity:1,scale:'1'}],{duration:220});}
 function success(el){if(!el)return;el.classList.add('crk-motion-status-success');pulse(el);}
 function iconSwap(el,apply){if(!el)return;apply();motion(el,[{opacity:.35,filter:'blur(2px)'},{opacity:1,filter:'blur(0)'}],{duration:150});}
 function heart(label,filled){const n=document.createElement('span');n.className='crk-motion-heart';n.setAttribute('aria-hidden','true');n.dataset.filled=String(filled);n.textContent=filled?'♥':'♡';label.prepend(n);return n;}
 function heartPulse(el){motion(el,[{scale:'.85 1.08',translate:'0 2px',rotate:'-8deg'},{scale:'1.18 .85',translate:'2px -5px',rotate:'5deg',offset:.48},{scale:'1',translate:'0 0',rotate:'0deg'}],{duration:330,easing:move});}
 function list(host,key,selector=':scope > *'){
   if(!host||key===listKeys.get(host))return;listKeys.set(host,key);
   if(reduced())return;
   // Small bounded prefix only: no delay for the rest of a large CRM table.
   [...host.querySelectorAll(selector)].slice(0,7).forEach((row,i)=>motion(row,[{opacity:.72,translate:'0 5px'},{opacity:1,translate:'0 0'}],{duration:180,delay:i*25,fill:'backwards'}));
 }
 function scrollSnapshot(host){
   const nested=[...host.querySelectorAll('.crm-table-scroll,.grid-wrap')].slice(0,4).map(n=>[n.scrollLeft,n.scrollTop]);const positions=[];for(let n=host;n&&n!==document.body;n=n.parentElement){
     if(n.scrollHeight>n.clientHeight||n.scrollWidth>n.clientWidth)positions.push([n,n.scrollLeft,n.scrollTop]);
   }
   const x=window.scrollX,y=window.scrollY;return ()=>{for(const [n,l,t] of positions)if(n.isConnected){n.scrollLeft=l;n.scrollTop=t;}for(const [i,n] of [...host.querySelectorAll('.crm-table-scroll,.grid-wrap')].slice(0,4).entries()){if(nested[i]){n.scrollLeft=nested[i][0];n.scrollTop=nested[i][1];}}if(window.scrollX!==x||window.scrollY!==y)window.scrollTo({left:x,top:y,behavior:'instant'});};
 }
 // Restore focus to the same logical control after a DOM replacement, never
 // steal focus from search, a dialog, or another action the user has chosen.
 function focusSnapshot(host){
   const before=document.activeElement,key=before?.dataset?.crkFocus;
   if(!key||!host?.contains(before))return ()=>{};
   return ()=>{if(before.isConnected||!(document.activeElement===document.body||document.activeElement===null))return;
     const target=[...host.querySelectorAll('[data-crk-focus]')].find(n=>n.dataset.crkFocus===key&&!n.disabled);
     target?.focus({preventScroll:true});
   };
 }
 function replace(host,...nodes){if(!host)return;const restore=scrollSnapshot(host);host.replaceChildren(...nodes);restore();}
 function skeleton(host,on){
   if(!host)return;
   const current=host.querySelector(':scope > .crk-motion-skeleton');
   if(!on){if(current){current.remove();motion(host,[{opacity:.72},{opacity:1}],{duration:150});}host.removeAttribute('aria-busy');return;}
   host.setAttribute('aria-busy','true');if(host.childElementCount)return;
   const s=document.createElement('div');s.className='crk-motion-skeleton';s.setAttribute('aria-hidden','true');
   for(let i=0;i<3;i++)s.append(document.createElement('span'));host.append(s);
 }
 function busy(button,working){if(!button)return;button.dataset.crkBusy=String(working);if(working){if(!busyButtons.has(button))busyButtons.set(button,{width:button.offsetWidth,inline:button.style.minInlineSize});const {width}=busyButtons.get(button);if(width)button.style.minInlineSize=width+'px';}else{const saved=busyButtons.get(button);busyButtons.delete(button);if(saved)button.style.minInlineSize=saved.inline;}}
 function reason(el,message){if(!el)return;const id=el.id?'crk-reason-'+el.id:null;if(!id)return;
   let note=document.getElementById(id);
   if(!message){note?.remove();const ids=(el.getAttribute('aria-describedby')||'').split(/\s+/).filter(x=>x&&x!==id);if(ids.length)el.setAttribute('aria-describedby',ids.join(' '));else el.removeAttribute('aria-describedby');return;}
   // Keep toolbar positions stable: the visible note belongs below, not inside, the controls.
   if(!note){note=document.createElement('p');note.id=id;note.className='crk-motion-reason';note.setAttribute('role','note');(el.closest('.actions,.titlebar,.ribbon-group')||el).insertAdjacentElement('afterend',note);}
   if(note.textContent!==message)note.textContent=message;
   const ids=new Set((el.getAttribute('aria-describedby')||'').split(/\s+/).filter(Boolean));ids.add(id);el.setAttribute('aria-describedby',[...ids].join(' '));
 }
 function origin(panel,trigger){if(!panel||!trigger)return;const p=panel.getBoundingClientRect(),t=trigger.getBoundingClientRect();const clamp=(value,max)=>Math.max(0,Math.min(max,value));panel.style.setProperty('--crk-origin',clamp(t.left+t.width/2-p.left,p.width)+'px '+clamp(t.top+t.height/2-p.top,p.height)+'px');}
 function menu(panel,trigger,open){
   if(!panel)return;panel.dataset.crkMenu="true";const old=menuState.get(panel);old?.cancel();panel.inert=!open;
   if(open){panel.hidden=false;origin(panel,trigger);const a=motion(panel,[{opacity:0,scale:'.95',translate:'0 -3px'},{opacity:1,scale:'1',translate:'0 0'}],{duration:250});if(a)menuState.set(panel,a);return;}
   if(panel.hidden)return;const a=motion(panel,[{opacity:1,scale:'1'},{opacity:0,scale:'.97'}],{duration:120,easing:'cubic-bezier(.4,0,1,1)'});
   if(!a){panel.hidden=true;return;}menuState.set(panel,a);a.finished.then(()=>{if(menuState.get(panel)===a){panel.hidden=true;menuState.delete(panel);}},()=>{});
 }
 function edge(panel){if(!panel||panel.dataset.crkEdge)return;panel.dataset.crkEdge='true';let last=0;panel.addEventListener('wheel',e=>{
   if(reduced()||e.ctrlKey||Math.abs(e.deltaY)<8||panel.scrollHeight<=panel.clientHeight+1||performance.now()-last<450)return;
   const atStart=panel.scrollTop<=0&&e.deltaY<0,atEnd=panel.scrollTop+panel.clientHeight>=panel.scrollHeight-2&&e.deltaY>0;
   if(atStart||atEnd){last=performance.now();const target=panel.querySelector('.crk-switcher-title');motion(target,[{translate:'0 0'},{translate:'0 '+(atStart?4:-4)+'px',offset:.45},{translate:'0 0'}],{duration:160,easing:move});}
 },{passive:true});}
 function segments(group){if(!group)return;group.classList.add('crk-motion-segments');let s=segmentState.get(group);if(!s){const bar=document.createElement('span');bar.className='crk-motion-glide';bar.setAttribute('aria-hidden','true');group.append(bar);s={bar};segmentState.set(group,s);if(window.ResizeObserver){const ro=new ResizeObserver(()=>segments(group));ro.observe(group);}}
   const selected=group.querySelector('[aria-pressed=true],[aria-selected=true]');if(!selected||!group.getClientRects().length){s.bar.hidden=true;return;}s.bar.hidden=false;const g=group.getBoundingClientRect(),b=selected.getBoundingClientRect();s.bar.style.setProperty('--crk-pill-x',(b.left-g.left+group.scrollLeft)+'px');s.bar.style.setProperty('--crk-pill-w',b.width+'px');
 }
 function magnet(button){if(!button||!fine()||reduced())return;let inner=button.querySelector('[aria-hidden=true]');if(!inner)return;button.addEventListener('pointermove',e=>{if(!fine()||reduced())return;const r=button.getBoundingClientRect();inner.style.translate=Math.max(-3,Math.min(3,(e.clientX-r.left-r.width/2)*.07))+'px '+Math.max(-2,Math.min(2,(e.clientY-r.top-r.height/2)*.10))+'px';},{passive:true});button.addEventListener('pointerleave',()=>{inner.style.removeProperty('translate');});}
 function tilt(visual){if(!visual||!fine()||reduced())return;let last=0,previous=null;visual.addEventListener('pointermove',e=>{if(reduced()||performance.now()-last<32)return;const dx=previous?e.clientX-previous:e.movementX;previous=e.clientX;last=performance.now();visual.style.rotate=Math.max(-1.2,Math.min(1.2,dx*.045))+'deg';},{passive:true});visual.addEventListener('pointerleave',()=>{visual.style.removeProperty('rotate');previous=null;});}
 function confirmDestructive(message,{label='Permanently delete',word='DELETE'}={}){
   if(typeof HTMLDialogElement==='undefined'||!HTMLDialogElement.prototype.showModal)return Promise.resolve(window.confirm(message));
   return new Promise(resolve=>{
     const previous=document.activeElement,d=document.createElement('dialog');d.className='crk-confirm';d.setAttribute('aria-labelledby','crk-confirm-title');d.setAttribute('aria-describedby','crk-confirm-description');
     const title=document.createElement('h2');title.id='crk-confirm-title';title.textContent=label+'?';const copy=document.createElement('p');copy.id='crk-confirm-description';copy.textContent=message;
     const field=document.createElement('label');field.textContent='Type '+word+' to confirm using the keyboard';const input=document.createElement('input');input.autocomplete='off';input.spellcheck=false;field.append(input);
     const actions=document.createElement('div');actions.className='crk-confirm-actions';
     const make=(text,cls)=>{const b=document.createElement('button');b.type='button';b.textContent=text;b.className=cls;return b;};
     const cancel=make('Cancel','crk-confirm-cancel'),hold=make('Hold to confirm','crk-confirm-hold'),confirm=make(label,'crk-confirm-delete');confirm.disabled=true;
     const fill=document.createElement('span');fill.setAttribute('aria-hidden','true');hold.append(fill);actions.append(cancel,hold,confirm);
     const helper=document.createElement('p');helper.className='crk-motion-reason';helper.textContent='Hold for 1 second, or type '+word+' and select '+label+'. Release early to cancel.';
     d.append(title,copy,field,helper,actions);document.body.append(d);let done=false,frame=0,start=0,pointer=null;
     function clearHold(){cancelAnimationFrame(frame);frame=0;start=0;pointer=null;hold.style.setProperty('--crk-hold','0');}
     function finish(value){if(done)return;done=true;clearHold();d.close();d.remove();if(previous?.isConnected)previous.focus({preventScroll:true});resolve(value);}
     function tick(now){if(pointer===null||document.hidden)return clearHold();const p=Math.min(1,(now-start)/1000);hold.style.setProperty('--crk-hold',String(p));if(p===1){finish(true);return;}frame=requestAnimationFrame(tick);}
     cancel.onclick=()=>finish(false);d.addEventListener('cancel',e=>{e.preventDefault();finish(false);});d.addEventListener('close',()=>{if(!done)finish(false);});
     input.oninput=()=>{confirm.disabled=input.value.trim()!==word;};confirm.onclick=()=>{if(input.value.trim()===word)finish(true);};
     hold.addEventListener('pointerdown',e=>{if(e.button!==0||pointer!==null)return;e.preventDefault();pointer=e.pointerId;start=performance.now();hold.setPointerCapture(e.pointerId);frame=requestAnimationFrame(tick);});
     hold.addEventListener('pointermove',e=>{const r=hold.getBoundingClientRect();if(e.pointerId===pointer&&(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom))clearHold();});
     for(const event of ['pointerup','pointercancel','lostpointercapture','blur'])hold.addEventListener(event,clearHold);
     hold.addEventListener('click',e=>{if(e.detail===0)input.focus();});
     d.showModal();cancel.focus();
   });
 }
 const api={focusSnapshot,pulse,success,iconSwap,heart,heartPulse,list,scrollSnapshot,replace,skeleton,busy,reason,origin,menu,edge,segments,magnet,tilt,confirmDestructive};
 window.CricketMotion=Object.freeze(api);
 function init(){
   for(const b of document.querySelectorAll('.client-login-button,#officeKeySubmit,.hero .actions .primary')){b.classList.add('crk-motion-press');magnet(b);}
   for(const v of document.querySelectorAll('.client-support-visual'))tilt(v);
   let trigger=null;const dialogs=[...document.querySelectorAll('dialog:not(.crk-confirm)')];
   if(dialogs.length){
     document.addEventListener('click',e=>{trigger=e.target instanceof Element?e.target.closest('button,a,[role=button]'):null;},{capture:true});
     const observe=new MutationObserver(records=>{for(const {target} of records){if(target.open&&trigger?.isConnected)origin(target,trigger);}});
     for(const d of dialogs)observe.observe(d,{attributes:true,attributeFilter:['open']});
   }
   // Preserve a stable submit hitbox and show indeterminate progress ONLY when
   // the existing app declares itself busy. No new network requests.
   for(const f of document.querySelectorAll('#loginForm,#officeKeyForm')){const b=f.querySelector('button[type=submit]');if(!b)continue;const sync=()=>busy(b,f.getAttribute('aria-busy')==='true');new MutationObserver(sync).observe(f,{attributes:true,attributeFilter:['aria-busy']});sync();}
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();

