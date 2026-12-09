'use strict';
(function(){
 const $=id=>document.getElementById(id),tour=$('hero-tour'),toggle=$('tour-toggle');
 if(!tour||!toggle)return;
 const host=tour.closest('.hero-showcase'),label=toggle.querySelector('span'),video=$('tour-video'),slides=$('tour-slides'),caption=$('tour-scene'),intro=tour.querySelector('.tour-intro'),outro=tour.querySelector('.tour-outro'),layers=[$('tour-front'),$('tour-back')],reduce=matchMedia('(prefers-reduced-motion: reduce)');
 const scenes=[['desktop','Desktop · Configurable workspace'],['crm','CRM · Sales operations'],['connect','Connect · Team communication'],['lists','Lists · In development'],['cloud','Cloud · In development'],['analytics','Analytics · Performance']];
 let timer=0,epoch=0,active=false,playing=false,front=0,autoAttempted=false,observer=null,hasVideo=typeof tour.dataset.videoSrc==='string'&&/^\.\/cricket-showcase\.mp4(?:\?v=[a-f0-9]{12})?$/.test(tour.dataset.videoSrc);
 function clear(){clearTimeout(timer);timer=0;}
 function update(){toggle.setAttribute('aria-pressed',String(active));label.textContent=playing?'Stop tour':active?'Replay tour':'Watch the tour';tour.dataset.playing=String(playing);}
 function stop(){++epoch;clear();playing=false;active=false;video.pause();video.hidden=true;slides.hidden=false;intro.hidden=false;outro.hidden=true;caption.textContent='';for(const img of layers){img.className='tour-layer';img.removeAttribute('src');}tour.hidden=true;delete host.dataset.tourActive;update();}
 function end(token){if(token!==epoch||!active)return;playing=false;clear();update();}
 function schedule(fn,ms,token){clear();timer=setTimeout(()=>{if(token===epoch&&active&&playing)fn();},ms);}
 function playSlides(token){
   tour.dataset.mode='slides';video.pause();video.hidden=true;slides.hidden=false;intro.hidden=false;outro.hidden=true;caption.textContent='';front=0;
   for(const img of layers){img.className='tour-layer';img.removeAttribute('src');}
   let index=0;const preloaded=scenes.map(([name])=>{const im=new Image();im.src='./preview-'+name+'.svg';return im;});
   function next(){if(index===scenes.length){for(const im of layers)im.className='tour-layer';caption.textContent='';outro.hidden=false;schedule(()=>end(token),850,token);return;}
     const i=index++,old=layers[front],incoming=layers[1-front],image=preloaded[i];
     function show(){if(token!==epoch||!active||!playing)return;incoming.src=image.src;incoming.className='tour-layer is-entering';old.className=old.hasAttribute('src')?'tour-layer is-leaving':'tour-layer';front=1-front;caption.textContent=scenes[i][1];schedule(()=>{incoming.className='tour-layer is-current';old.className='tour-layer';intro.hidden=true;schedule(next,700,token);},reduce.matches?0:320,token);}
     if(image.complete&&image.naturalWidth>0)show();else if(image.decode){image.decode().then(show,()=>{if(token===epoch)stop();});}else{image.onload=show;image.onerror=()=>{if(token===epoch)stop();};}
   }
   schedule(next,650,token);
 }
 function start(manual){
   stop();const token=++epoch;active=true;playing=true;tour.hidden=false;host.dataset.tourActive='true';update();
   if(hasVideo){tour.dataset.mode='video';slides.hidden=true;video.hidden=false;video.muted=true;if(!video.getAttribute('src'))video.src=tour.dataset.videoSrc;else if(video.readyState>0)video.currentTime=0;video.onended=()=>end(token);video.onerror=()=>{if(token!==epoch)return;hasVideo=false;playSlides(token);};video.play().catch(()=>{if(token!==epoch)return;if(manual){hasVideo=false;playSlides(token);}else{stop();}});}
   else playSlides(token);
 }
 toggle.hidden=false;toggle.addEventListener('click',()=>{autoAttempted=true;if(playing)stop();else start(true);});
 $('tour-close').addEventListener('click',()=>{autoAttempted=true;stop();toggle.focus();});
 host.querySelectorAll('[data-showcase]').forEach(b=>b.addEventListener('click',()=>{autoAttempted=true;stop();}));
 document.addEventListener('visibilitychange',()=>{if(document.hidden&&active){autoAttempted=true;stop();}});
 reduce.addEventListener('change',()=>{if(reduce.matches&&active){autoAttempted=true;stop();}});
 if('IntersectionObserver'in window){observer=new IntersectionObserver(entries=>{for(const e of entries){if(e.isIntersecting&&e.intersectionRatio>=.55&&!autoAttempted&&!reduce.matches&&!navigator.connection?.saveData&&!document.hidden){autoAttempted=true;start(false);}else if(!e.isIntersecting&&playing){autoAttempted=true;stop();}}},{threshold:[0,.55]});observer.observe(host);}
})();
