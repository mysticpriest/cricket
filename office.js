'use strict';
const keyForm=document.querySelector('#officeKeyForm');
const keyInput=document.querySelector('#officeKey');
const message=document.querySelector('#officeKeyMessage');
const submit=document.querySelector('#officeKeySubmit');
const next=new URLSearchParams(location.search).get('next');
const allowed=new Set(['onboarding.html','knowledge.html','automate.html','organization-studio.html','spotlight.html','notifications.html',"lists.html","cloud.html","todo.html","calendar.html","communities.html","team-hub.html","connect.html","workforce.html","coaching.html","workflow-builder.html","subscription.html","billing.html","platform.html","diagnostics.html","billing-admin.html","customer-admin.html","privacy-admin.html","workflow-runner.html","integrations.html",'workspace.html','identity.html','client-access.html','crm.html','index.html','inbound.html','outbound.html','qc.html','analytics.html','flow.html','shift-tracker.html','call-operations.html','staff.html','cases.html','operations.html','office-workflow.html']);
const dest=allowed.has(next)?next:'index.html';
// A remembered session is verified by the server, never by stored credentials.
let selecting=false;
if(new URLSearchParams(location.search).get('change')!=='1')fetch('/api/auth/me',{credentials:'same-origin',cache:'no-store'}).then(r=>r.ok?r.json():null).then(d=>{if(!selecting&&d?.user?.remembered===true)location.replace('login.html?next='+encodeURIComponent(dest));}).catch(()=>{});
const brandColor=color=>/^#[0-9a-f]{6}$/i.test(color||'')?color:'#215d90';
document.querySelector('#officeToggle').addEventListener('click',()=>{
  const show=keyInput.type==='password';keyInput.type=show?'text':'password';
  const b=document.querySelector('#officeToggle'),apply=()=>{b.textContent=show?'Hide':'Show';};if(window.CricketMotion)window.CricketMotion.iconSwap(b,apply);else apply();
  document.querySelector('#officeToggle').setAttribute('aria-label',show?'Hide office key':'Show office key');
});
function showOfficeHandoff(result){
  const office=result.office||{};
  const brand=office.branding||{};
  const name=result.scope==='platform'?'Cricket Platform':office.name||'Your office';
  const overlay=document.querySelector('#officeHandoff');
  document.querySelector('#handoffOfficeName').textContent=name;
  document.querySelector('#handoffTagline').textContent=brand.tagline||'Preparing your workspace';
  overlay.style.setProperty('--handoff-color',brandColor(brand.color));
  const logo=document.querySelector('#handoffLogo');
  const monogram=document.querySelector('#handoffMonogram');
  if(brand.logoUrl==='/assets/neutrauma-logo.webp'){
    logo.src=brand.logoUrl;logo.alt=name+' logo';logo.hidden=false;monogram.hidden=true;
  }else{
    logo.hidden=true;monogram.hidden=false;monogram.textContent=name.trim().slice(0,1).toUpperCase();
  }
  overlay.hidden=false;
  requestAnimationFrame(()=>overlay.classList.add('is-visible'));
}
keyForm.addEventListener('submit',async event=>{
  event.preventDefault();if(selecting)return;
  const key=keyInput.value.trim();
  if(key.length<16){message.textContent='Enter the complete office key provided by your administrator, then continue.';keyInput.focus();return;}
  selecting=true;keyForm.setAttribute('aria-busy','true');submit.disabled=true;submit.textContent='Checking key…';message.textContent='';
  try{
    // A new office selection always ends the previous employee/platform session.
    await fetch('/api/auth/logout',{method:'POST',credentials:'same-origin'});
    const response=await fetch('/api/office/resolve',{
      method:'POST',credentials:'same-origin',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({officeKey:key})
    });
    const result=await response.json();
    if(!response.ok)throw Error(result.error||'Office key was not accepted');
    try{sessionStorage.removeItem('cricket_tab_open');sessionStorage.removeItem('cricket_last_activity');}catch(_){}
    keyInput.value='';
    showOfficeHandoff(result);
    const delay=window.matchMedia('(prefers-reduced-motion: reduce)').matches?0:300;
    window.setTimeout(()=>location.replace('login.html?next='+encodeURIComponent(dest)),delay);
  }catch(error){
    message.textContent=error.message==='Failed to fetch'?'Cannot reach Cricket. Check your internet connection and try again.':error.message;
    selecting=false;keyForm.removeAttribute('aria-busy');submit.disabled=false;submit.innerHTML='Continue <span aria-hidden="true">→</span>';
  }
});
