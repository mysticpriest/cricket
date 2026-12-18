'use strict';
const form=document.querySelector('#loginForm');
const message=document.querySelector('#loginMessage');
const submit=document.querySelector('#loginButton');
const emailInput=document.querySelector('#email');
const passwordInput=document.querySelector('#password');
const profileField=document.querySelector('#profileField'),profileInput=document.querySelector('#profileId');
function resetProfile(){profileField.hidden=true;profileInput.replaceChildren();}emailInput.addEventListener('input',resetProfile);passwordInput.addEventListener('input',resetProfile);
const nextAllowed={
  'onboarding.html':['admin'],
  'knowledge.html':['agent','qc','admin'],
  'automate.html':['admin'],
  'organization-studio.html':['admin'],
  'spotlight.html':['agent','qc','admin'],
  'notifications.html':['agent','qc','admin'],
  'lists.html':['agent','qc','admin'],
  'cloud.html':['agent','qc','admin'],
  'todo.html':['agent','qc','admin'],
  'calendar.html':['agent','qc','admin'],
  'communities.html':['agent','qc','admin'],
  'team-hub.html':['agent','qc','admin'],
  'connect.html':['agent','qc','admin'],
  'workforce.html':['agent','qc','admin'],
  'coaching.html':['agent','qc','admin'],
  'workflow-builder.html':['admin'],
  'subscription.html':['admin'],
  'billing.html':['admin'],
  'platform.html':['platform_admin'],
  'diagnostics.html':['platform_admin'],
  'billing-admin.html':['platform_admin'],
  'customer-admin.html':['platform_admin'],
  'privacy-admin.html':['platform_admin'],
  'workflow-runner.html':['agent','admin'],
  'integrations.html':['admin','platform_admin'],
  'workspace.html':['agent','qc','admin'],
  'identity.html':['agent','qc','admin','platform_admin'],
  'index.html':['agent','qc','admin'],
  'crm.html':['agent','admin'],
  'flow.html':['agent','admin'],
  'shift-tracker.html':['agent','admin'],
  'call-operations.html':['admin'],
  'client-access.html':['admin'],
  'inbound.html':['agent','admin'],
  'outbound.html':['agent','admin'],
  'cases.html':['admin'],
  'qc.html':['qc','admin'],
  'staff.html':['admin'],
  'operations.html':['admin'],
  'analytics.html':['agent','qc','admin'],
  'office-workflow.html':['agent','admin']
};
const requested=new URLSearchParams(location.search).get('next');
const destination=Object.hasOwn(nextAllowed,requested)?requested:'index.html';
async function api(path,options={}){
  const response=await fetch(path,{credentials:'same-origin',...options});
  let data={};
  try{data=await response.json();}
  catch(_){throw Error('Cricket backend is unavailable.');}
  if(!response.ok)throw Error(data.error||'Sign-in failed.');
  return data;
}
function applyClientBrand(result){
  const office=result.office||{};
  const branding=office.branding||{};
  const platform=result.scope==='platform';
  document.querySelector('#rememberField').hidden=platform||office.rememberAllowed!==true;
  const name=platform?'Cricket Platform':office.name||'Your office';
  const color=/^#[0-9a-f]{6}$/i.test(branding.color||'')?branding.color:'#24679f';
  document.body.style.setProperty('--client-accent',color);
  document.querySelector('#officeLoginName').textContent=name;
  document.querySelector('#officeLoginLabel').textContent=platform?'PLATFORM ADMINISTRATION':'EMPLOYEE ACCESS';
  document.querySelector('#clientBrandName').textContent=name;
  document.querySelector('#clientBrandTagline').textContent=platform?'Platform Operations':branding.tagline||'Operations Workspace';
  document.querySelector('#clientBrandWelcome').textContent=platform
    ?'Manage client offices, keys, and workflow configuration.'
    :branding.welcome||'The right tools for your team, all in one place.';
  document.querySelector('#clientBrandFoot').textContent=platform?'CRICKET ADMINISTRATOR':name.toUpperCase();
  const image=document.querySelector('#clientBrandImage');
  const mark=document.querySelector('#clientBrandMark');
  if(branding.logoUrl==='/assets/neutrauma-logo.webp'&&!platform){
    image.src=branding.logoUrl;
    image.alt=name+' logo';
    image.hidden=false;
    mark.hidden=true;
  }else{
    image.hidden=true;
    mark.hidden=false;
    mark.textContent=platform?'C':name.trim().slice(0,1).toUpperCase();
  }
  document.title='Cricket | '+name+' Sign In';
}
function workerStart(user,safe,nav,desktop){return desktop===true&&user.role==='agent'&&safe==='index.html'&&nav?.identity?.id===user.id&&nav.identity.role==='agent'&&nav.identity.officeId===user.office?.id&&Array.isArray(nav.apps)&&nav.apps.some(a=>a.href==='flow.html')?'flow.html':safe;}
async function goToAuthorizedDestination(user){
  if(!user||!user.role)throw Error('Employee account could not be verified.');
  if(user.role==='platform_admin'){location.replace(nextAllowed[destination].includes(user.role)?destination:'platform.html');return;}
  let safe=nextAllowed[destination].includes(user.role)?destination:'index.html';
  if(user.role==='agent'&&safe==='index.html'&&/\bElectron\/\d/i.test(navigator.userAgent)){try{const nav=await api('/api/workspace/navigation',{cache:'no-store',signal:AbortSignal.timeout(4000)});safe=workerStart(user,safe,nav,true);}catch{/* keep the normal authorized home on failure */}}
  location.replace(user.office?.workflowTemplate==='starter'&&safe==='inbound.html'
    ?'office-workflow.html':safe);
}
document.querySelector('#togglePassword').addEventListener('click',event=>{
  const show=passwordInput.type==='password';
  passwordInput.type=show?'text':'password';
  const b=event.currentTarget,apply=()=>{b.textContent=show?'Hide':'Show';};if(window.CricketMotion)window.CricketMotion.iconSwap(b,apply);else apply();
  event.currentTarget.setAttribute('aria-label',show?'Hide password':'Show password');
});
const TAB_KEY='cricket_tab_open';
const ACTIVITY_KEY='cricket_last_activity';
function initializeTab(user){sessionStorage.setItem('cricket_idle_policy',user.remembered?'remembered':user.office?.idleMs===86400000?'extended':'standard');sessionStorage.setItem(TAB_KEY,'1');sessionStorage.setItem(ACTIVITY_KEY,String(Date.now()));}
const sessionInitialization=(async()=>{
  try{
    const {user}=await api('/api/auth/me');
    if(!user){
      const response=await fetch('/api/office/selection',{credentials:'same-origin'});
      if(!response.ok){location.replace('office.html?next='+encodeURIComponent(destination));return;}
      const selection=await response.json();
      applyClientBrand(selection);
      return;
    }
    const tabActive=sessionStorage.getItem(TAB_KEY)==='1';
    const previous=Number(sessionStorage.getItem(ACTIVITY_KEY))||0;
    if(user.remembered===true||(tabActive&&previous>0&&Date.now()-previous<(user.office?.idleMs||20*60*1000))){
      initializeTab(user);await goToAuthorizedDestination(user);return;
    }
    sessionStorage.removeItem(TAB_KEY);
    sessionStorage.removeItem(ACTIVITY_KEY);
    await api('/api/auth/logout',{method:'POST'});
    location.replace('office.html?next='+encodeURIComponent(destination));
  }catch(_){
    message.textContent='Cannot reach Cricket. Confirm the server is running.';
  }
})();
let signingIn=false;
form.addEventListener('submit',async event=>{
  event.preventDefault();
  if(signingIn)return;
  signingIn=true;submit.disabled=true;form.setAttribute('aria-busy','true');
  function release(){signingIn=false;submit.disabled=false;form.removeAttribute('aria-busy');}
  await sessionInitialization;
  message.textContent='';
  if(!emailInput.validity.valid||!passwordInput.value){
    message.textContent='Enter your work email (name@organization.com) and password, then select Sign in.';release();(!emailInput.validity.valid?emailInput:passwordInput).focus();return;
  }
  if(!profileField.hidden&&!profileInput.value){message.textContent='Select your own name from the staff profile list, then continue.';release();profileInput.focus();return;}
  submit.disabled=true;submit.textContent='Signing in…';
  try{
    const result=await api('/api/auth/login',{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({email:emailInput.value.trim(),password:passwordInput.value,rememberMe:!document.querySelector('#rememberField').hidden&&document.querySelector('#rememberMe').checked,...(!profileField.hidden&&profileInput.value?{profileId:Number(profileInput.value)}:{})})
    });
    if(result.profileRequired){profileInput.replaceChildren(new Option('Select your name',''),...result.profiles.map(p=>new Option(p.name+' · #'+p.id,String(p.id))));profileField.hidden=false;profileInput.focus();message.textContent='Choose your staff profile, then sign in.';release();submit.textContent='Continue';return;}const user=result.user;
    initializeTab(user);
    passwordInput.value='';
    await goToAuthorizedDestination(user);
  }catch(error){
    message.textContent=error.message==='Failed to fetch'?'Cannot reach Cricket. Check your internet connection and try again.':error.message;
    release();submit.innerHTML='Sign in <span aria-hidden="true">→</span>';
  }
});
