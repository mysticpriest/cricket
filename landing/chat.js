(() => {
'use strict';
const root=document.getElementById('cricket-chat');if(!root)return;
const get=id=>document.getElementById(id);
const launch=get('cricket-chat-launch'),panel=get('cricket-chat-panel'),messages=get('cc-messages'),form=get('cc-form'),input=get('cc-input'),send=get('cc-send'),mode=get('cc-mode'),disclaimer=get('cc-disclaimer');
const suggestions=[...root.querySelectorAll('[data-cc-question]')];
const endpoint=''; // External AI transport is disabled until approved privacy review.
const links={pricing:{label:'View pricing',href:'./index.html#pricing'},fit:{label:'Workspace request',href:'https://app.getcricketapp.online/register.html'},book:{label:'Explore Cricket Desktop',href:'./product-desktop.html'},how:{label:'How it works',href:'./index.html#features'},apps:{label:'Explore applications',href:'./index.html#applications'},crm:{label:'Explore Cricket CRM',href:'./product-crm.html'},portal:{label:'Client portal',href:'./product-portal.html'}};
let history=[],busy=false,controller=null,generation=0;
const avatarSrc='./guide.svg';
const teaser=get('cc-teaser');
const clock=new Intl.DateTimeFormat(undefined,{hour:'numeric',minute:'2-digit'});
const reducedMotion=window.matchMedia('(prefers-reduced-motion: reduce)');
function makeAvatar(){const img=document.createElement('img');img.className='cc-avatar';img.src=avatarSrc;img.width=30;img.height=30;img.alt='';img.decoding='async';return img;}
function makeRow(role){
 const row=document.createElement('div');row.className='cc-row cc-row-'+role;
 if(role==='assistant')row.append(makeAvatar());
 return row;
}
function append(role,text,actions=[]){
 const row=makeRow(role);
 const el=document.createElement('div');el.className='cc-message '+(role==='user'?'cc-user':role==='note'?'cc-note':'cc-assistant');
 const content=document.createElement('div');content.className='cc-message-text';content.textContent=text;el.append(content);
 if(actions.length){const actionRow=document.createElement('div');actionRow.className='cc-links';actions.forEach(key=>{const item=links[key];if(!item)return;const link=document.createElement('a');link.href=item.href;link.textContent=item.label;if(key==='book'){link.target='_blank';link.rel='noopener noreferrer';}else link.addEventListener('click',()=>toggle(false)); actionRow.append(link);});el.append(actionRow);}
 if(role==='note')row.append(el);
 else {
  const wrap=document.createElement('div');wrap.className='cc-message-wrap';
  const meta=document.createElement('div');meta.className='cc-message-meta';
  const name=document.createElement('strong');name.textContent=role==='user'?'You':'Steven Bot';
  const time=document.createElement('time');const now=new Date();time.dateTime=now.toISOString();time.textContent=clock.format(now);
  meta.append(name,time);wrap.append(el,meta);row.append(wrap);
 }
 messages.append(row);messages.scrollTop=messages.scrollHeight;return row;
}
function typing(){
 const row=makeRow('assistant'),wrap=document.createElement('div'),bubble=document.createElement('div'),label=document.createElement('span');
 wrap.className='cc-message-wrap';bubble.className='cc-message cc-assistant cc-typing';bubble.setAttribute('aria-hidden','true');
 for(let i=0;i<3;i++)bubble.append(document.createElement('span'));
 label.className='cc-typing-label';label.textContent='Steven Bot is preparing a reply…';
 wrap.append(bubble,label);row.append(wrap);messages.append(row);messages.scrollTop=messages.scrollHeight;return row;
}
function welcome(){append('assistant','Hey! I’m Steven Bot, Cricket’s automated assistant. How can I help you with your workspace?',[]);}
function toggle(open){panel.hidden=!open;launch.setAttribute('aria-expanded',String(open));launch.setAttribute('aria-label',open?'Close Steven Bot chat':'Open Steven Bot chat');teaser.hidden=open||teaser.dataset.seen==='true';teaser.setAttribute('aria-expanded',String(open));if(open){teaser.dataset.seen='true';messages.scrollTop=messages.scrollHeight;input.focus({preventScroll:true});}else launch.focus({preventScroll:true});}
function setBusy(value){busy=value;send.disabled=value;suggestions.forEach(b=>b.disabled=value);}
function guide(text){
 const q=text.toLowerCase();
 if(/price|pricing|cost|budget|\$|\bpay\b|how much|standard|enterprise|subscription|business plan/.test(q))return ['Our planned suites are Cricket Office ($6.99), Operations ($19.99) and One ($24.99), proposed USD per seat per month. These are not active subscriptions. Existing workspace requests still use the previous indicative tiers. Manual bank transfers require written agreement; no automatic checkout is available.',['pricing','fit']];
 if(/cloud|storage|files|drive/.test(q))return ['Cricket Cloud is intended to organize business files and resources. It is in development; storage quotas and production availability are not yet confirmed.',['apps','fit']];
 if(/lists|spreadsheet|excel/.test(q))return ['Cricket Lists is a spreadsheet-style workspace for organizing information. It is in development; specific file compatibility and feature limits are not yet confirmed.',['apps']];
 if(/to.do|task|community|communities/.test(q))return ['Cricket To-Do and Communities are planned tools for personal tasks and team collaboration. Both are in development.',['apps','fit']];
 if(/connect|chat|video|communication/.test(q))return ['Cricket Connect brings employee messaging and calls into the workspace. It exists in staging; production hosting and availability need confirmation.',['apps','book']];
 if(/client portal|client dashboard|campaign report/.test(q))return ['The client portal product page describes authorized campaign reports, appointments and updates. Actual access depends on your workspace configuration.',['portal']];
 if(/crm|lead|sales|prospect/.test(q))return ['Cricket CRM organizes prospects, pipeline stages, internal notes and call outcomes. The product page has static illustrations using fictional records.',['crm','portal']];
 if(/security|privacy|encrypt|compliance|sso/.test(q))return ['Cricket’s staging platform includes employee authentication and office-specific access controls. Production security and compliance commitments are not finalized.',['fit']];
 if(/sign up|subscribe|purchase|buy|trial|login|sign in|start|contact|demo/.test(q))return ['You can explore Cricket’s product pages and static interface illustrations without an account. Online checkout is not enabled. Workspace requests are reviewed manually; agreed payment requests are visible to office administrators. Use the first-party workspace request form; no payment is collected.',['book','fit']];
 if(/questionnaire|onboard|custom|fit|team size|requirements/.test(q))return ['Use the short workspace request form. Cricket asks only for your company, contact name, work email and preferred plan.',['fit']];
 if(/apps|applications|available|features|tools|how|work|team/.test(q))return ['Cricket brings business applications and configurable workspaces together. Connect, Workflows, Analytics and CRM exist in staging; Cloud, Lists, To-Do and Communities are in development.',['apps','how']];
 return ['I’m Steven Bot, Cricket’s automated website guide. I can explain the planned prices, applications and workspace request. I don’t have access to private accounts or live customer data.',['pricing','apps','fit']];
}
async function ask(text){
 text=text.trim().slice(0,800);if(!text||busy)return;
 input.value='';input.style.height='';append('user',text);
 if(!endpoint){
  const token=++generation;setBusy(true);const pending=typing();
  const [answer,actions]=guide(text);
  window.setTimeout(()=>{if(token!==generation)return;pending.remove();append('assistant',answer,actions);setBusy(false);},reducedMotion.matches?0:Math.min(950,450+answer.length*2));
  return;
 }
 const token=++generation;setBusy(true);history.push({role:'user',content:text});
 const pending=typing();
 controller=new AbortController();const localController=controller;const timer=setTimeout(()=>localController.abort(),20000);
 try{
  const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({messages:history.slice(-7)}),signal:localController.signal,credentials:'omit',cache:'no-store'});
  if(!response.ok)throw Error('Unavailable');const data=await response.json();
  if(typeof data.reply!=='string'||!data.reply.trim())throw Error('Empty response');
  if(token!==generation)return;
  const answer=data.reply.trim().slice(0,2400);history.push({role:'assistant',content:answer});history=history.slice(-8);
  pending.remove();append('assistant',answer,['pricing','book']);
 }catch{
  if(token!==generation)return;
  pending.remove();append('note','AI is temporarily unavailable. Here is an answer from our website guide.');
  const [answer,actions]=guide(text);append('assistant',answer,actions);history.push({role:'assistant',content:answer});history=history.slice(-8);
 }finally{clearTimeout(timer);if(token===generation){controller=null;setBusy(false);}}
}
teaser.addEventListener('click',()=>toggle(true));launch.addEventListener('click',()=>toggle(panel.hidden));get('cc-close').addEventListener('click',()=>toggle(false));
root.addEventListener('keydown',event=>{if(event.key==='Escape'&&!panel.hidden){event.stopPropagation();toggle(false);}});
get('cc-reset').addEventListener('click',()=>{generation++;controller?.abort();controller=null;history=[];messages.replaceChildren();setBusy(false);welcome();input.value='';input.style.height='';input.focus();});
form.addEventListener('submit',event=>{event.preventDefault();ask(input.value);});
input.addEventListener('keydown',event=>{if(event.key==='Enter'&&!event.shiftKey&&!event.isComposing){event.preventDefault();ask(input.value);}});
input.addEventListener('input',()=>{input.style.height='auto';input.style.height=Math.min(input.scrollHeight,84)+'px';});
suggestions.forEach(b=>b.addEventListener('click',()=>ask(b.dataset.ccQuestion)));
if(endpoint){mode.textContent='Steven Bot · AI-powered assistant';disclaimer.textContent='AI assistant, not Steven personally. Messages go to our AI service and may contain errors. Do not share sensitive information.';}
welcome();
})();
