'use strict';
(()=>{
 const COOKIE_VERSION='2026-12-11',TERMS_VERSION='2026-12-11',TTL=180*86400000;
 const COOKIE_KEY='cricket-cookie-choice-v2',TERMS_KEY='cricket-website-terms-v1',SKIP_COOKIE='cricket-cookie-skip-v2',SKIP_TERMS='cricket-terms-skip-v1';
 const read=(store,key)=>{try{return JSON.parse(window[store].getItem(key));}catch{return null;}};
 const write=(store,key,value)=>{try{window[store].setItem(key,JSON.stringify(value));return true;}catch{return false;}};
 const remove=(store,key)=>{try{window[store].removeItem(key);}catch{}};
 const current=(key,version,choice)=>{const v=read('localStorage',key);return v?.version===version&&v?.choice===choice&&Number.isFinite(v.at)&&v.at<=Date.now()&&Date.now()-v.at<TTL;};
 const skip=(key,version)=>read('sessionStorage',key)?.version===version;
 let cookieDone=current(COOKIE_KEY,COOKIE_VERSION,'essential-only')||skip(SKIP_COOKIE,COOKIE_VERSION);
 let termsDone=current(TERMS_KEY,TERMS_VERSION,'accepted')||skip(SKIP_TERMS,TERMS_VERSION);
 let opener=null,kind='',manual=false;
 const dialog=document.createElement('dialog');dialog.className='cricket-consent';dialog.setAttribute('aria-labelledby','cricket-consent-title');dialog.setAttribute('aria-describedby','cricket-consent-description');
 dialog.innerHTML='<div class="consent-top"><span class="consent-brand">cricket<span>.</span></span><span id="cricket-consent-stage" class="consent-stage"></span></div><div id="cricket-consent-content"></div>';
 document.body.append(dialog);
 const content=dialog.querySelector('#cricket-consent-content'),stage=dialog.querySelector('#cricket-consent-stage');
 const policyLinks='<p class="consent-links"><a href="https://getcricketapp.online/cookies.html" target="_blank" rel="noopener noreferrer">Cookie Policy (opens in new tab)</a><a href="https://getcricketapp.online/privacy.html" target="_blank" rel="noopener noreferrer">Privacy Policy (opens in new tab)</a></p>';
 const termsLinks='<p class="consent-links"><a href="https://getcricketapp.online/terms.html" target="_blank" rel="noopener noreferrer">Read Terms &amp; Conditions (opens in new tab)</a><a href="https://getcricketapp.online/refund.html" target="_blank" rel="noopener noreferrer">Refund Policy (opens in new tab)</a></p>';
 function show(next){kind=next;stage.textContent=next==='cookies'?'PRIVACY / COOKIE PREFERENCES':'LEGAL / TERMS OF SERVICE';content.innerHTML=next==='cookies'?
 '<h2 id="cricket-consent-title" tabindex="-1">Your cookie preferences</h2><p id="cricket-consent-description">We use essential cookies and browser storage to keep Cricket working and remember your choices. Optional analytics, advertising cookies and external website embeds are currently disabled.</p><div class="consent-option"><div><strong>Essential storage</strong><small>Sign-in, security and requested preferences</small></div><span>Required where needed</span></div><div class="consent-option"><div><strong>Optional tracking</strong><small>Analytics and advertising</small></div><span>Not enabled</span></div>'+policyLinks+'<div class="consent-actions"><button type="button" data-choice="accept">Accept essential cookies</button><button type="button" data-choice="skip">Continue without remembering</button></div><p class="consent-fine">Both options keep optional tracking off. If you accept, we remember your choice for up to 180 days. Otherwise the notice is dismissed for this tab session.</p>':
 '<h2 id="cricket-consent-title" tabindex="-1">Terms &amp; Conditions</h2><p id="cricket-consent-description">Please review Cricket’s Terms of Service before using our software. They explain access, acceptable use, accounts, pricing, cancellation and your rights.</p><div class="consent-summary"><p><strong>Terms version:</strong> 8 December 2026</p><p>Accepting these website terms does not create an account, authorize payment, accept optional tracking or replace a written customer agreement.</p></div>'+termsLinks+'<div class="consent-actions"><button type="button" data-choice="accept">I agree to the terms</button><button type="button" data-choice="skip">Not now — browse only</button></div><p class="consent-fine">You may browse the public site without accepting. Workspace requests require separate explicit acceptance. We remember your website choice for up to 180 days.</p>';
 if(!dialog.open){if(typeof dialog.showModal==='function')dialog.showModal();else dialog.setAttribute('open','');}
 document.documentElement.classList.add('consent-open');dialog.querySelector('h2').focus();
 }
 function finish(){if(dialog.open&&typeof dialog.close==='function')dialog.close();else dialog.removeAttribute('open');document.documentElement.classList.remove('consent-open');kind='';if(opener?.isConnected)opener.focus();opener=null;manual=false;}
 function advance(){if(!cookieDone)show('cookies');else if(!termsDone)show('terms');else finish();}
 function choose(choice){const accepted=choice==='accept',at=Date.now();if(kind==='cookies'){remove('sessionStorage',SKIP_COOKIE);if(accepted){if(!write('localStorage',COOKIE_KEY,{version:COOKIE_VERSION,choice:'essential-only',at}))write('sessionStorage',SKIP_COOKIE,{version:COOKIE_VERSION});}else{remove('localStorage',COOKIE_KEY);write('sessionStorage',SKIP_COOKIE,{version:COOKIE_VERSION});}cookieDone=true;}else if(kind==='terms'){remove('sessionStorage',SKIP_TERMS);if(accepted){if(!write('localStorage',TERMS_KEY,{version:TERMS_VERSION,choice:'accepted',at}))write('sessionStorage',SKIP_TERMS,{version:TERMS_VERSION});}else{remove('localStorage',TERMS_KEY);write('sessionStorage',SKIP_TERMS,{version:TERMS_VERSION});}termsDone=true;}else return;
 if(manual)finish();else advance();
 }
 dialog.addEventListener('click',e=>{const b=e.target.closest('[data-choice]');if(b)choose(b.dataset.choice);});
 dialog.addEventListener('cancel',e=>{e.preventDefault();choose('skip');});
 document.querySelectorAll('[data-cookie-settings],[data-terms-settings]').forEach(b=>b.addEventListener('click',()=>{opener=b;manual=true;show(b.hasAttribute('data-cookie-settings')?'cookies':'terms');}));
 if(!cookieDone||!termsDone){opener=document.activeElement;advance();}
})();