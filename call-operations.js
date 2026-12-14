'use strict';
const CallOperationsModel=(()=>{
 const categories={Available:'ready',Preparing:'ready',Ringing:'calling',Connected:'calling','Awaiting Quo':'calling',Documentation:'wrap','On break':'break','Clocked in · no recent heartbeat':'stale','Off shift':'offline'};
 const order=['calling','wrap','ready','break','stale','offline'];
 const labels={ready:'Available / preparing',calling:'Calling / awaiting',wrap:'Documentation',break:'On break',stale:'No heartbeat / unknown',offline:'Off shift'};
 function category(worker){return Object.hasOwn(categories,worker?.status)?categories[worker.status]:'stale';}
 function counts(team){const result=Object.fromEntries(order.map(k=>[k,0]));for(const w of team)result[category(w)]++;return result;}
 function filter(team,search='',status='all',sort='status'){
  const q=String(search).trim().toLowerCase(),name=w=>String(w.name||'');
  const rows=team.filter(w=>(status==='all'||category(w)===status)&&(!q||(name(w)+' '+String(w.company||'')).toLowerCase().includes(q)));
  return rows.sort((a,b)=>{
   const primary=sort==='calls'?(Number(b.calls)||0)-(Number(a.calls)||0):sort==='meetings'?(Number(b.meetings)||0)-(Number(a.meetings)||0):sort==='name'?0:order.indexOf(category(a))-order.indexOf(category(b));
   return primary||name(a).localeCompare(name(b));
  });
 }
 function safeLink(value){try{const u=new URL(value);return ['https:','http:'].includes(u.protocol)&&!u.username&&!u.password?u.href:'';}catch{return '';}}
 return {category,counts,filter,labels,order,safeLink};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=CallOperationsModel;
if(typeof document!=='undefined')(()=>{
 const $=id=>document.getElementById(id),el=(t,v,c)=>{const n=document.createElement(t);if(v!=null)n.textContent=String(v);if(c)n.className=c;return n;};
 const model=CallOperationsModel;let loading=false,snapshot=null,lastReceived=0,failed=false,playbookReady=false;
 async function api(path,body){
  const r=await fetch('/api/crm/operations'+path,{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(12000),...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
  if(r.status===401){location.replace('login.html?next=call-operations.html');throw Error('Session expired');}
  if(r.status===403){location.replace('index.html');throw Error('Administrator access required');}
  const d=await r.json();if(!r.ok)throw Error(d.error||'Request failed');return d;
 }
 function freshness(){
  const node=$('fresh');
  if(!snapshot){node.dataset.state=failed?'stale':'waiting';node.textContent=failed?'Connection unavailable · no snapshot':'Connecting to your office…';return;}
  const age=Math.max(0,Math.floor((Date.now()-lastReceived)/1000));
  const stale=failed||age>25;
  node.dataset.state=stale?'stale':'live';
  node.textContent=(stale?'Stale snapshot':'Live snapshot')+' · UTC '+snapshot.day+' · received '+age+'s ago';
 }
 function bars(id,rows,max){const host=$(id);host.replaceChildren();for(const [label,value] of rows){const row=el('div',null,'bar-row'),title=el('div',null,'bar-label'),track=el('div',null,'track'),fill=el('div',null,'fill');title.append(el('span',label),el('strong',value));fill.style.width=Math.max(0,Math.min(100,100*value/Math.max(1,max)))+'%';track.append(fill);row.append(title,track);host.append(row);}if(!rows.length)host.append(el('p','No documented activity yet.','muted'));}
 function drawTeam(){
  if(!snapshot)return;
  const all=snapshot.team,rows=model.filter(all,$('teamSearch').value,$('teamFilter').value,$('teamSort').value),team=$('team');
  $('teamCount').textContent=rows.length+' of '+all.length+' workers';
  team.replaceChildren();
  if(!rows.length){const r=el('tr'),td=el('td',all.length?'No workers match these filters.':'No workers in the roster.','empty');td.colSpan=6;r.append(td);team.append(r);return;}
  for(const w of rows){const r=el('tr'),status=el('span',w.status||'Unknown','worker-status');status.dataset.category=model.category(w);const statusCell=el('td');statusCell.append(status);
   r.append(el('td',w.name),statusCell,el('td',w.company||'—'),...['calls','connects','meetings'].map(k=>el('td',w[k],'numeric')));team.append(r);}
 }
 function render(d){
  if(!Array.isArray(d.team)||!d.totals||!d.queue||!Array.isArray(d.outcomes))throw Error('Invalid snapshot');
  snapshot=d;lastReceived=Date.now();failed=false;freshness();
  const t=d.totals,k=$('kpis');k.replaceChildren();
  for(const [label,v] of [['Clocked in',d.active_count],['Outbound dials',t.calls],['Connects',t.connects],['Conversations',t.conversations],['Meetings',t.meetings],['Booking rate',t.calls?(100*t.meetings/t.calls).toFixed(1)+'%':'—']]){const a=el('article');a.append(el('span',label,'muted'),el('strong',v));k.append(a);}
  const counts=model.counts(d.team),statusCounts=$('statusCounts');statusCounts.replaceChildren();for(const key of model.order){const a=el('article'),label=el('span',model.labels[key],'worker-status');label.dataset.category=key;a.append(label,el('strong',counts[key]));statusCounts.append(a);}drawTeam();
  const labels={new:'New numbers',due:'Due follow-ups',second:'Eligible second attempt',scheduled:'Scheduled',exhausted:'Limit reached',reserved:'Reserved',suppressed:'Do not contact'};
  bars('queue',Object.entries(d.queue).map(([key,v])=>[labels[key]||key,v]),Math.max(...Object.values(d.queue),1));
  bars('outcomes',d.outcomes.map(x=>[x.outcome,x.count]),Math.max(...d.outcomes.map(x=>x.count),1));bars('funnel',[['Dials',t.calls],['Connects',t.connects],['Conversations',t.conversations],['Meetings',t.meetings]],t.calls);
 }
 async function load(){if(loading||document.hidden)return;loading=true;$('refresh').disabled=true;try{render(await api(''));}catch{failed=true;freshness();if(!snapshot){const r=el('tr'),td=el('td','Unable to load team data. Use Refresh now to retry.','empty');td.colSpan=6;r.append(td);$('team').replaceChildren(r);}}finally{loading=false;$('refresh').disabled=false;}}
 function setLink(id,value){const href=model.safeLink(value),a=$(id);a.hidden=!href;if(href)a.href=href;else a.removeAttribute('href');}
 $('refresh').onclick=load;for(const id of ['teamSearch','teamFilter','teamSort'])$(id).addEventListener(id==='teamSearch'?'input':'change',drawTeam);
 $('publish').onclick=async()=>{if(!playbookReady)return;$('publish').disabled=true;try{await api('/playbook',{script:$('script').value,objections:$('objections').value});$('message').textContent='Published to calling workspace.';}catch(e){$('message').textContent=e.message;}finally{$('publish').disabled=false;}};
 api('/playbook').then(p=>{$('script').value=p.script||'';$('objections').value=p.objections||'';setLink('sourceLink',p.source_url);setLink('bookingLink',p.booking_url);playbookReady=p.can_manage===true;for(const id of ['script','objections','publish'])$(id).disabled=!playbookReady;}).catch(e=>$('message').textContent=e.message);
 void load();setInterval(()=>void load(),10000);setInterval(freshness,1000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)void load();});
})();
