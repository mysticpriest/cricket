'use strict';
const $=id=>document.getElementById(id);
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=String(text);if(cls)n.className=cls;return n;};
const status=s=>$('status').textContent=s;
async function api(path,method='GET',body){const r=await fetch(path,{method,credentials:'same-origin',cache:'no-store',...(body?{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});const d=await r.json();if(!r.ok)throw Object.assign(Error(d.error||'Request failed'),{status:r.status});return d;}
const safe=fn=>async e=>{e?.preventDefault?.();try{status('');await fn(e);}catch(err){status(err.message);}};
function option(text,value){return new Option(text,value);}
$('request').onsubmit=safe(async e=>{const f=e.target,b=f.querySelector('button');b.disabled=true;try{await api('/api/register/request','POST',Object.fromEntries(new FormData(f)));f.reset();f.hidden=true;$('confirmation').hidden=false;}finally{b.disabled=false;}});
// Preselect only recognized plan codes from the public pricing page; server validates again.
const requestedPlan=new URLSearchParams(location.search).get('plan');if(['standard','business','enterprise'].includes(requestedPlan))$('request').elements.plan.value=requestedPlan;

(async()=>{try{const x=await api('/api/register/gumroad/config');$('gumroad-online').hidden=!x.enabled;}catch{}})();
$('gumroad-seats').oninput=()=>{const n=Number($('gumroad-seats').value);if(Number.isSafeInteger(n)&&n>=1&&n<=100){$('gumroad-total').textContent='$'+(10*n).toFixed(2)+' USD / month before applicable tax';$('gumroad-activate-seats').value=String(n);}};
$('gumroad-checkout').onsubmit=safe(async e=>{const f=e.target,b=f.querySelector('button');const tab=window.open('about:blank','_blank');if(tab)tab.opener=null;b.disabled=true;try{const x=await api('/api/register/gumroad/checkout','POST',{seats:Number(f.elements.seats.value)});const u=new URL(x.url);if(u.protocol!=='https:'||u.hostname!=='sturevski.gumroad.com'||u.pathname!=='/l/dgplnh')throw Error('Unexpected checkout address');if(tab)tab.location.replace(u.href);else location.assign(u.href);}catch(e){tab?.close();throw e;}finally{b.disabled=false;}});
$('gumroad-activate').onsubmit=safe(async e=>{const f=e.target,b=f.querySelector('button'),body=Object.fromEntries(new FormData(f));body.seats=Number(body.seats);b.disabled=true;try{const x=await api('/api/register/gumroad/activate','POST',body);$('gumroad-office-key').textContent=x.officeKey;$('gumroad-success-detail').textContent=x.office.name+' · '+x.seats+' employee seat(s)';f.reset();f.hidden=true;$('gumroad-checkout').hidden=true;$('gumroad-success').hidden=false;status('Your office is activated. Save the Office Key before leaving this page.');}finally{b.disabled=false;body.password='';body.license='';}});
$('gumroad-copy-key').onclick=safe(async()=>{await navigator.clipboard.writeText($('gumroad-office-key').textContent);status('Office Key copied. Store it securely.');});
