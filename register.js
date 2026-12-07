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
