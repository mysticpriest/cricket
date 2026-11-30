/* Cricket native questionnaire. Session-only answers; download by default, configurable explicit submission. */
(() => {
  'use strict';
  const dialog = document.getElementById('fit-dialog');
  const form = document.getElementById('fit-native-form');
  if (!dialog || !form || typeof dialog.showModal !== 'function') return;
  const pages = [...form.querySelectorAll('[data-fit-page]')];
  const inputFields = [...form.querySelectorAll('.fit-field input')];
  const nav = [...form.querySelectorAll('.fit-nav-item')];
  const scroll = document.getElementById('fit-form-scroll');
  const progress = document.getElementById('fit-progress');
  const back = document.getElementById('fit-back');
  const next = document.getElementById('fit-next');
  const submit = document.getElementById('fit-submit');
  const validation = document.getElementById('fit-validation');
  const status = document.getElementById('fit-submit-status');
  const retry = document.getElementById('fit-retry');
  const review = document.getElementById('fit-review-list');
  const close = dialog.querySelector('[data-fit-close]');
  let page = 0;
  let opener = null;
  let sent = false;
  const populated = input => input.value.trim().length > 0 && input.validity.valid;
  const endpoint=(()=>{try{const u=new URL(window.CRICKET_LANDING_CONFIG?.questionnaireEndpoint||'');return u.protocol==='https:'?u.href:'';}catch{return '';}})();
  let sending=false;
  if(endpoint){submit.textContent='Submit questionnaire ↗';document.getElementById('fit-delivery-note').textContent='Your answers will be sent to Cricket’s configured enquiry service. Only continue if you agree to send your business contact details.';}
  const fieldsOn = index => [...pages[index].querySelectorAll('.fit-field input')];
  const complete = index => fieldsOn(index).every(populated);
  function showError(input, invalid) {
    const message = document.getElementById(input.getAttribute('aria-describedby'));
    if (invalid) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
    message.hidden = !invalid;
  }
  function updateProgress() {
    const count = inputFields.filter(populated).length;
    progress.value = count;
    document.getElementById('fit-progress-label').textContent = count + ' of ' + inputFields.length + ' answered';
    document.getElementById('fit-progress-percent').textContent = Math.round(count / inputFields.length * 100) + '%';
    nav.forEach((button,i) => {
      button.classList.toggle('is-complete', i < pages.length - 1 && complete(i));
      if (i === page) button.setAttribute('aria-current','step');
      else button.removeAttribute('aria-current');
    });
  }
  function renderReview() {
    review.replaceChildren();
    pages.slice(0,-1).forEach((section,i) => {
      const group = document.createElement('section');
      group.className = 'fit-review-group';
      const heading = document.createElement('div');
      heading.className = 'fit-review-heading';
      const title = document.createElement('h4');
      title.textContent = section.querySelector('h3').textContent;
      const edit = document.createElement('button');
      edit.type = 'button'; edit.className = 'fit-quiet';
      edit.textContent = 'Edit'; edit.setAttribute('aria-label','Edit ' + title.textContent);
      edit.dataset.fitEdit = String(i);
      heading.append(title,edit);
      const list = document.createElement('dl');
      fieldsOn(i).forEach(input => {
        const dt = document.createElement('dt');
        const dd = document.createElement('dd');
        dt.textContent = input.labels[0].querySelector('span:nth-child(2)').textContent.replace(/\s*\*\s*$/,'');
        dd.textContent = input.value.trim() || 'Not answered';
        list.append(dt,dd);
      });
      group.append(heading,list);review.append(group);
    });
  }
  function showPage(index, focus = true) {
    page = Math.max(0,Math.min(pages.length-1,index));
    pages.forEach((section,i) => section.hidden = i !== page);
    back.disabled = page === 0;
    const last = page === pages.length-1;
    next.hidden = last;
    next.textContent = page === pages.length-2 ? 'Review answers →' : 'Continue →';
    submit.hidden = !last;
    submit.disabled = sent;
    if (last) renderReview();
    validation.hidden = true;
    updateProgress();
    scroll.scrollTop = 0;
    if (focus) pages[page].querySelector('h3').focus({preventScroll:true});
    nav[page].scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
  }
  function validatePage(index) {
    const invalid = fieldsOn(index).filter(input => !populated(input));
    fieldsOn(index).forEach(input => showError(input,!populated(input)));
    if (!invalid.length) return true;
    showPage(index,false);
    validation.textContent = 'Please answer all required questions in this section.';
    validation.hidden = false;
    invalid[0].focus({preventScroll:true});
    invalid[0].scrollIntoView({block:'nearest',behavior:'instant'});
    return false;
  }
  function goTo(index) {
    if (index === page) return;
    if (index > page) {
      for(let i=0;i<index;i++) if(!validatePage(i)) return;
    }
    showPage(index);
  }
  form.addEventListener('input', event => {
    if (!inputFields.includes(event.target)) return;
    if (populated(event.target)) showError(event.target,false);
    if (complete(page)) validation.hidden = true;
    updateProgress();
  });
  form.addEventListener('click', event => {
    const jump = event.target.closest('[data-fit-jump]');
    const edit = event.target.closest('[data-fit-edit]');
    if (jump) goTo(Number(jump.dataset.fitJump));
    if (edit) showPage(Number(edit.dataset.fitEdit));
  });
  back.addEventListener('click',()=>showPage(page-1));
  next.addEventListener('click',()=>goTo(page+1));
  form.addEventListener('keydown', event => {
    if (event.key === 'Enter' && inputFields.includes(event.target)) {
      event.preventDefault();
      goTo(page+1);
    }
  });
  document.getElementById('fit-clear').addEventListener('click',()=>{
    if(inputFields.some(populated) && !window.confirm('Clear all answers and start again?')) return;
    form.reset();
    inputFields.forEach(input=>showError(input,false));
    sent=false; status.hidden=true; retry.hidden=true;
    showPage(0);
  });
  retry.addEventListener('click',()=>{
    if(!window.confirm('Try submitting again? A previous request may have been received.')) return;
    sent=false; submit.disabled=false; retry.hidden=true; status.hidden=true; submit.focus();
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if(sending || sent || page !== pages.length-1) return;
    for(let i=0;i<pages.length-1;i++){
      if(!validatePage(i)){event.preventDefault();return;}
    }
    const answers=Object.fromEntries(inputFields.map(input=>[input.name,input.value.trim()]));
    if(!endpoint){
      const report=['CRICKET — WORKSPACE QUESTIONNAIRE','',...inputFields.flatMap(input=>[input.labels[0].querySelector('span:nth-child(2)').textContent.replace(/\s*\*\s*$/,''),input.value.trim(),''])].join('\n');
      const link=document.createElement('a');link.href=URL.createObjectURL(new Blob([report],{type:'text/plain;charset=utf-8'}));link.download='cricket-workspace-questionnaire.txt';document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(link.href),1000);
      status.textContent='Your questionnaire download was requested. Nothing was sent to Cricket.';status.hidden=false;return;
    }
    sending=true;submit.disabled=true;status.hidden=false;retry.hidden=true;status.textContent='Sending questionnaire…';
    const locked=[...form.querySelectorAll('button,input')];const disabled=locked.map(e=>e.disabled);locked.forEach(e=>e.disabled=true);const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
    try{const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({source:'cricket-workspace-questionnaire',answers}),credentials:'omit',cache:'no-store',signal:controller.signal});const result=await response.json();if(!response.ok||result.received!==true)throw Error('Unconfirmed');sent=true;status.textContent='Your questionnaire has been received.';}
    catch{status.textContent='Delivery could not be confirmed. Your answers are still here. Please try again only if needed.';retry.hidden=false;}
    finally{clearTimeout(timer);sending=false;locked.forEach((e,i)=>e.disabled=disabled[i]);submit.disabled=sent;}

  });
  document.addEventListener('click', event=>{
    const trigger=event.target.closest('[data-fit-open]');
    if(!trigger || event.defaultPrevented || event.button!==0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if(dialog.open)return;
    const planDialog=document.getElementById('plan-dialog');
    if(planDialog?.open){planDialog.close();const plan=trigger.dataset.selectedPlan;if(plan){document.getElementById('fit-q-plan').value=plan;updateProgress();}}
    opener=trigger;
    dialog.showModal();
    document.documentElement.classList.add('fit-modal-open');
    showPage(page);
  });
  close.addEventListener('click',()=>{if(!sending)dialog.close();});
  dialog.addEventListener('cancel',e=>{if(sending)e.preventDefault();});
  dialog.addEventListener('close',()=>{
    document.documentElement.classList.remove('fit-modal-open');
    if(opener && opener.isConnected && !opener.closest('dialog:not([open])')) opener.focus({preventScroll:true});
    else document.querySelector('#fit [data-fit-open]')?.focus({preventScroll:true});
  });
  updateProgress();
})();
