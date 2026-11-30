/* Open the exact owner-supplied Google Form; Google owns field validation and response confirmation. */
(()=>{'use strict';
const dialog=document.getElementById('fit-dialog'),frame=document.getElementById('fit-google-frame'),status=document.getElementById('fit-embed-status');
if(!dialog||!frame)return;
const close=dialog.querySelector('[data-fit-close]'),original="https://docs.google.com/forms/d/e/1FAIpQLSf2H8sLnyLbSavScFd45JRPBV7QX1mZG1m-_YGoCE34IURbkw/viewform";
let opener=null,loaded=false,timer;
frame.addEventListener('load',()=>{if(!frame.hasAttribute('src'))return;clearTimeout(timer);status.textContent='';});
function open(trigger){
 if(typeof dialog.showModal!=='function'){window.location.assign(original);return;}
 if(dialog.open)return;
 const plan=document.getElementById('plan-dialog');if(plan?.open)plan.close();
 opener=trigger;dialog.showModal();document.documentElement.classList.add('fit-modal-open');close.focus({preventScroll:true});
 if(!loaded){loaded=true;status.textContent='Loading questionnaire…';frame.src=frame.dataset.src;timer=setTimeout(()=>{status.textContent='If the form does not appear, open the original form below.';},12000);}
}
document.addEventListener('click',e=>{const trigger=e.target.closest('[data-fit-open]');if(!trigger||e.defaultPrevented||e.button!==0||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;e.preventDefault();open(trigger);});
close.addEventListener('click',()=>dialog.close());
dialog.addEventListener('close',()=>{document.documentElement.classList.remove('fit-modal-open');if(opener?.isConnected&&!opener.closest('dialog:not([open])')&&!opener.closest('[hidden]'))opener.focus({preventScroll:true});else document.querySelector('#fit [data-fit-open]')?.focus({preventScroll:true});});
})();