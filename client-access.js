'use strict';
const $=id=>document.getElementById(id);
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=String(text);if(cls)n.className=cls;return n;};
const status=s=>$('status').textContent=s;
async function api(path,method='GET',body){const r=await fetch(path,{method,credentials:'same-origin',cache:'no-store',...(body?{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});const d=await r.json();if(r.status===401){location.replace('/login.html?next=client-access.html');throw Error('Your session expired. Sign in again.');}if(!r.ok)throw Object.assign(Error(d.error||'Request failed'),{status:r.status});return d;}
const safe=fn=>async e=>{e?.preventDefault?.();try{status('');await fn(e);}catch(err){status(err.message);}};
function option(text,value){return new Option(text,value);}

let campaigns=[];
async function load(){const [c,g]=await Promise.all([api('/api/crm/campaigns'),api('/api/crm/client-access')]);campaigns=c.campaigns;const f=$('grant').elements.campaign_id,prior=f.value;f.replaceChildren(option('Choose campaign',''),...campaigns.map(x=>option(x.client_name+' · '+x.name,x.id)));if(campaigns.some(x=>x.id===prior))f.value=prior;
$('grants').replaceChildren(...(g.grants.length?g.grants.map(x=>{const row=el('div',undefined,'row'),v=el('div'),expired=x.expires_at<=Date.now();v.append(el('strong',x.label),el('p',campaigns.find(c=>c.id===x.campaign_id)?.name||'Campaign'),el('small',x.revoked_at?'Revoked':expired?'Expired':'Expires '+new Date(x.expires_at).toUTCString()));row.append(v);if(!x.revoked_at){const b=el('button','Revoke','secondary');b.onclick=safe(async()=>{if(!confirm('Revoke this access code and all its sessions?'))return;await api('/api/crm/client-access/'+x.id+'/revoke','POST');await load();});row.append(b);}return row;}):[el('p','No access codes issued yet.')]));
}
$('grant').onsubmit=safe(async e=>{const f=e.target,d=Object.fromEntries(new FormData(f));$('issued').hidden=true;$('code').textContent='';const result=await api('/api/crm/client-access','POST',{...d,days:Number(d.days)});$('code').textContent=result.code;$('issued').hidden=false;f.elements.label.value='';await load();});
$('copy').onclick=safe(async()=>{await navigator.clipboard.writeText($('code').textContent);status('Copied. Share privately.');});
$('clear').onclick=()=>{$('code').textContent='';$('issued').hidden=true;};
load().catch(e=>status(e.message));
