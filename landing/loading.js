'use strict';
(function(){
 const root=document.documentElement;
 if(document.readyState!=='loading'||matchMedia('(prefers-reduced-motion: reduce)').matches)return;
 let show=0,limit=0,done=false;
 function finish(){if(done)return;done=true;clearTimeout(show);clearTimeout(limit);root.classList.remove('cricket-loading');}
 show=setTimeout(()=>{if(!done)root.classList.add('cricket-loading');},100);
 limit=setTimeout(finish,1400);
 document.addEventListener('DOMContentLoaded',finish,{once:true});
 window.addEventListener('pageshow',finish,{once:true});
 window.addEventListener('pagehide',finish,{once:true});
})();
