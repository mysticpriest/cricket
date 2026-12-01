'use strict';
const $=id=>document.getElementById(id);
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=String(text);if(cls)n.className=cls;return n;};
const status=s=>$('status').textContent=s;
async function api(path,method='GET',body){const r=await fetch(path,{method,credentials:'same-origin',cache:'no-store',...(body?{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});const d=await r.json();if(!r.ok)throw Object.assign(Error(d.error||'Request failed'),{status:r.status});return d;}
const safe=fn=>async e=>{e?.preventDefault?.();try{status('');await fn(e);}catch(err){status(err.message);}};
function option(text,value){return new Option(text,value);}

function hide(){document.documentElement.dataset.brand='cricket';$('provider-brand').textContent='cricket.';$('provider-link').href='https://getcricketapp.online';$('provider-link').textContent='Cricket website'; $('login').hidden=false;$('report').hidden=true;$('heading').textContent='Your campaign, in focus.';for(const id of ['metrics','daily','appointments','updates'])$(id).replaceChildren(); }
function draw(d){
 const clover=d.provider?.brand==='clover';document.documentElement.dataset.brand=clover?'clover':'cricket';$('provider-brand').textContent=clover?'clover.':'cricket.';$('provider-link').href=clover?'https://cloverb2b.online':'https://getcricketapp.online';$('provider-link').textContent=clover?'Clover website':'Cricket website';
 $('login').hidden=true;$('report').hidden=false;$('heading').textContent=d.workspace.company+' · '+d.workspace.campaign;
 $('period').textContent=d.from+' through '+d.to+' · UTC';
 const totals=d.daily.reduce((a,x)=>({calls:a.calls+x.calls,conversations:a.conversations+x.conversations,booked:a.booked+x.booked,emails:a.emails+x.emails,messages:a.messages+x.messages}),{calls:0,conversations:0,booked:0,emails:0,messages:0});
 $('metrics').replaceChildren(...[['Outbound calls',totals.calls],['Conversations',totals.conversations],['Bookings',totals.booked],['Monthly target',d.workspace.target],['Emails sent',totals.emails],['Messages sent',totals.messages]].map(([k,v])=>{const x=el('div',undefined,'metric');x.append(el('small',k),el('strong',v));return x;}));
 $('daily').replaceChildren(...d.daily.map(x=>{const row=el('tr');for(const k of ['day','calls','conversations','booked','emails','messages'])row.append(el('td',x[k]));return row;}));if(!d.daily.length){const r=el('tr'),c=el('td','No activity in this period.');c.colSpan=6;r.append(c);$('daily').append(r);}
 $('appointments').replaceChildren(...(d.appointments.length?d.appointments.map(x=>{const n=el('div',undefined,'row'),v=el('div');v.append(el('strong',x.company+(x.contact?' · '+x.contact:'')),el('p',new Date(x.scheduled_at).toUTCString()),el('p',x.notes||''));n.append(v,el('span',x.status));return n;}):[el('p','No published appointments.')]));
 $('updates').replaceChildren(...(d.updates.length?d.updates.map(x=>{const n=el('div');n.append(el('h3',x.title),el('small',new Date(x.created_at).toUTCString()),el('p',x.body));return n;}):[el('p','No updates published yet.')]));
}
async function refresh(){try{draw(await api('/api/client/report'));}catch(e){hide();if(e.status!==401)throw e;}}
$('login-form').onsubmit=safe(async()=>{const input=$('login-form').elements.code,code=input.value;input.value='';await api('/api/client/login','POST',{code});await refresh();});
$('refresh').onclick=safe(refresh);$('logout').onclick=safe(async()=>{await api('/api/client/logout','POST');hide();});
refresh().catch(e=>status(e.message));
