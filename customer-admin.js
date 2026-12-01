'use strict';
const $=id=>document.getElementById(id);
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=String(text);if(cls)n.className=cls;return n;};
const status=s=>$('status').textContent=s;
async function api(path,method='GET',body){const r=await fetch(path,{method,credentials:'same-origin',cache:'no-store',...(body?{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});const d=await r.json();if(!r.ok)throw Object.assign(Error(d.error||'Request failed'),{status:r.status});return d;}
const safe=fn=>async e=>{e?.preventDefault?.();try{status('');await fn(e);}catch(err){status(err.message);}};
function option(text,value){return new Option(text,value);}

async function loadRequests(){const d=await api('/api/platform/registration-requests');$('requests').replaceChildren(...(d.requests.length?d.requests.map(r=>{const n=el('div',undefined,'row'),v=el('div');v.append(el('strong',r.company),el('p',r.contact+' · '+r.email),el('small',r.plan+' · '+r.status+' · '+r.created_at));n.append(v);if(r.status==='pending'){const a=el('a','Provision workspace');a.href='/platform.html?registration='+encodeURIComponent(r.id);const b=el('button','Decline','secondary');b.onclick=safe(async()=>{if(confirm('Decline this request?')){await api('/api/platform/registration-requests/'+r.id+'/decline','POST');await loadRequests();}});n.append(a,b);}return n;}):[el('p','No registration requests.')]));}
const f=$('plan-form');async function loadPlan(){if(!f.elements.office.value)return;const d=await api('/api/platform/offices/'+f.elements.office.value+'/plan');f.elements.plan.value=d.plan||'standard';f.elements.status.value=d.status;$('current').textContent=d.plan?'Recorded: '+d.plan+' · '+d.status+' · $'+d.monthlyUsd+'/month (no charge)':'No plan recorded yet.';}
f.elements.office.onchange=safe(loadPlan);
f.onsubmit=safe(async()=>{const {office,plan,status:state}=Object.fromEntries(new FormData(f));await api('/api/platform/offices/'+office+'/plan','PATCH',{plan,status:state});await loadPlan();status('Plan saved. Billing remains disabled.');});
(async()=>{await loadRequests();const d=await api('/api/platform/offices');f.elements.office.replaceChildren(...d.offices.map(x=>option(x.name,x.id)));await loadPlan();})().catch(e=>status(e.message));
