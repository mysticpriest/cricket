'use strict';
const {app,BrowserWindow,WebContentsView,session,ipcMain,clipboard,dialog,shell,systemPreferences,screen,nativeImage}=require('electron');
const path=require('node:path');
const {execFile}=require('node:child_process');
const {promisify}=require('node:util');
async function preserveDownloadWarning(file){if(process.platform==='win32'){await fs.promises.writeFile(file+':Zone.Identifier','[ZoneTransfer]\r\nZoneId=3\r\n');}else if(process.platform==='darwin'){await promisify(execFile)('/usr/bin/xattr',['-w','com.apple.quarantine','0081;'+Math.floor(Date.now()/1000).toString(16)+';Cricket;'+require('node:crypto').randomUUID(),file]);}}
const fs=require('node:fs');
const {pathToFileURL}=require('node:url');
const policy=require('./policy');
const callSafety=require('./call-safety');
const updates=require('./updates');
const version=require('./package.json').version;
let release=null,updateState='Not checked',checking=false,lastCheck=0,downloading=false,installer=null,installerVersion=null;
async function checkUpdates(manual=false){if(policy.STAGING){updateState='Staging build · production updates disabled';notify();return;}if(checking||downloading)return;if(manual&&Date.now()-lastCheck<15000)return;checking=true;lastCheck=Date.now();updateState='Checking for updates…';notify();try{const next=await updates.check(version,process.platform,process.arch);if(next?.version!==installerVersion){installer=null;installerVersion=null;}release=next;updateState=installer?'Installer verified · ready to open':release?'Update '+release.version+' available':'No newer published installer found';}catch{release=null;updateState='Could not check updates · try again';}finally{checking=false;notify();}}
async function openUpdate(){if(!release||checking||downloading)return;if(installer&&installerVersion===release.version){const r=await dialog.showMessageBox(win,{type:'question',title:'Install Cricket update',message:'Open the verified Cricket '+release.version+' installer?',detail:'End all Quo calls, save your notes and clock out if you are finishing your shift. The installer may require Cricket to close. On Mac, drag Cricket to Applications after closing the old app. No automatic restart.',buttons:['Open installer','Not now'],defaultId:1,cancelId:1});if(r.response===0){try{await preserveDownloadWarning(installer);const error=await shell.openPath(installer);if(error)throw Error(error);}catch{updateState='Could not open safely · downloading through your browser instead';notify();await shell.openExternal(release.url);}}return;}const r=await dialog.showMessageBox(win,{type:'info',title:'Cricket update',message:'Cricket '+release.version+' is available',detail:'Download and check the installer against GitHub’s SHA-256 digest? This will not close Cricket or start installation. You can continue working.',buttons:['Download update','Cancel'],defaultId:0,cancelId:1});if(r.response!==0||downloading||checking)return;const candidate=release;downloading=true;updateState='Downloading update…';notify();try{const file=await updates.download(candidate,app.getPath('temp'),(done,total)=>{updateState='Downloading '+Math.floor(100*done/total)+'%';notify();});installer=file;installerVersion=candidate.version;updateState='Installer verified · ready to open';}catch(e){updateState='Download failed · '+String(e.message||'Try again').slice(0,100);}finally{downloading=false;notify();}}

const workspace=require('./workspace');
const {fieldScript}=require('./dial-assist');
const {submitScript,handoffMessage,guidance:dialGuidance}=require('./dial-submit');
let transferId=0, pendingLine='', autoCall=false, transferBusy=false, lastSubmit=0,quoUnresponsive=false,quoHealthSent='',quoHealthRecipient=null;
function prefsFile(){return path.join(app.getPath('userData'),'calling-preferences.json');}
function loadCallingPreferences(){try{const d=JSON.parse(fs.readFileSync(prefsFile(),'utf8'));mic=d.mic===true;autoCall=d.autoCall===true;}catch{}}
function saveCallingPreferences(){try{fs.writeFileSync(prefsFile(),JSON.stringify({mic,autoCall}),{mode:0o600});}catch{}}
const delay=ms=>new Promise(r=>setTimeout(r,ms));
let win, views={}, mic=false, pending='', status='Ready. Sign in to both services.';
const floatingWindows=new Map();let floatingTimer=null;
const iconPath=path.join(__dirname,'cricket-logo.png');
const titles={cricket:'Cricket · Workspace',research:'Cricket · BBB research',quo:'Cricket · Quo dialler'};
let closing=false, researchURL='',profile=null,profileName='',profileRole=null,profilePaths=[],profilePinned=[],recentApps=[],activeDestination=null,health={cricket:'idle',research:'idle',quo:'idle'},config=workspace.normalize(),editing=false,editorOwner=null,themeRevision=0;let utilityOpen=false;
function windowFile(){return path.join(app.getPath('userData'),'window-placement-v1.json');}
function readWindowPlacement(){try{return workspace.windowPlacement(JSON.parse(fs.readFileSync(windowFile(),'utf8')),screen.getAllDisplays().map(d=>d.workArea));}catch{return null;}}
function saveWindowPlacement(){if(!win||win.isDestroyed()||win.isMinimized())return;try{const file=windowFile(),tmp=file+'.tmp';fs.writeFileSync(tmp,JSON.stringify({bounds:win.getNormalBounds(),maximized:win.isMaximized()}),{mode:0o600});fs.renameSync(tmp,file);}catch{}}
function profileFile(){return path.join(app.getPath('userData'),'workspaces-v1.json');}
function readLayouts(){try{const raw=JSON.parse(fs.readFileSync(profileFile(),'utf8'));return raw&&typeof raw==='object'&&!Array.isArray(raw)?raw:{};}catch{return {};}}
function persist(){if(!profile)return false;try{const all=readLayouts();all[profile]=workspace.normalize(config);const file=profileFile(),tmp=file+'.tmp';fs.writeFileSync(tmp,JSON.stringify(all,null,2),{mode:0o600});fs.renameSync(tmp,file);return true;}catch{setStatus('Could not save workspace on this device.');return false;}}
function clearResearch(){researchURL='';health.research='idle';const wc=views.research?.webContents;if(wc&&!wc.isDestroyed()){wc.stop();wc.loadURL('about:blank').then(()=>{if(!researchURL&&!wc.isDestroyed())wc.navigationHistory.clear();}).catch(()=>{});}}
function safeFloatBounds(rect){const displays=screen.getAllDisplays();const area=(displays.find(d=>{const a=d.workArea;return rect.x<a.x+a.width&&rect.x+rect.width>a.x&&rect.y<a.y+a.height&&rect.y+rect.height>a.y;})||screen.getPrimaryDisplay()).workArea;const width=Math.min(area.width,Math.max(320,rect.width)),height=Math.min(area.height,Math.max(240,rect.height));return {x:Math.max(area.x,Math.min(area.x+area.width-width,rect.x)),y:Math.max(area.y,Math.min(area.y+area.height-height,rect.y)),width,height};}
function rememberFloating(){clearTimeout(floatingTimer);floatingTimer=setTimeout(()=>{if(!profile||closing)return;for(const [k,w] of floatingWindows)if(!w.isDestroyed()&&!w.isMinimized()&&!w.isMaximized())config.floating[k]=w.getBounds();persist();},180);}
function dock(k,save=true){const w=floatingWindows.get(k);if(!w)return;floatingWindows.delete(k);try{w.contentView.removeChildView(views[k]);if(win&&!win.isDestroyed())win.contentView.addChildView(views[k]);}catch{}if(!w.isDestroyed())w.destroy();delete config.floating[k];if(save){persist();layout();}}
function dockAll(){clearTimeout(floatingTimer);for(const k of [...floatingWindows.keys()])dock(k,false);}
function floatPanel(k,rect,show=true){if(!workspace.PANELS.includes(k)||!views[k]||floatingWindows.has(k)||!win||win.isDestroyed())return;const b=win.getBounds(),initial=workspace.floatingRect(rect)||{x:b.x+80,y:b.y+100,width:k==='cricket'?900:k==='research'?750:480,height:700};const bounds=safeFloatBounds(initial);const w=new BrowserWindow({...bounds,title:titles[k],icon:iconPath,minWidth:320,minHeight:240,show:false,backgroundColor:'#172033',autoHideMenuBar:true,webPreferences:{...prefs}});w.setMenuBarVisibility(false);w.webContents.setWindowOpenHandler(()=>({action:'deny'}));w.webContents.on('will-navigate',e=>e.preventDefault());w.webContents.on('will-attach-webview',e=>e.preventDefault());try{win.contentView.removeChildView(views[k]);w.contentView.addChildView(views[k]);}catch(e){w.destroy();win.contentView.addChildView(views[k]);setStatus('Could not detach this panel.');return;}floatingWindows.set(k,w);config.floating[k]=bounds;const resize=()=>{if(w.isDestroyed())return;const [width,height]=w.getContentSize();views[k].setBounds({x:0,y:0,width,height});};w.on('resize',()=>{resize();rememberFloating();});w.on('move',rememberFloating);w.on('close',e=>{if(closing)return;e.preventDefault();dock(k);});resize();views[k].setVisible(true);if(show)w.showInactive();}
function restoreFloating(){for(const [k,r] of Object.entries(config.floating)){if(k==='research'&&!researchURL)continue;if(k!=='cricket'&&!config.visible[k])continue;floatPanel(k,r);}}
function selectProfile(user){const key=workspace.profileKey(user);if(key===profile){if(key){const wasFocused=workspace.focusedAgent(profileRole,profilePaths);profileRole=user.role;profilePaths=Array.isArray(user.destinations)?user.destinations:[];profilePinned=Array.isArray(user.pinned)?user.pinned:[];recentApps=workspace.recordRecent(recentApps,activeDestination,profileRole,profilePaths);profileName=String(user.displayName||'Employee').slice(0,80);if(wasFocused!==workspace.focusedAgent(profileRole,profilePaths))layout();else notify();}return;}editing=false;editorOwner=null;for(const [k,w] of floatingWindows)if(!w.isDestroyed()&&!w.isMinimized()&&!w.isMaximized())config.floating[k]=w.getBounds();persist();dockAll();clearResearch();pending='';pendingLine='';++transferId;profile=key;profileRole=key?user.role:null;profilePaths=key&&Array.isArray(user.destinations)?user.destinations:[];profilePinned=key&&Array.isArray(user.pinned)?user.pinned:[];recentApps=[];if(key)recentApps=workspace.recordRecent([],activeDestination,profileRole,profilePaths);profileName=key?String(user.displayName||'Employee').slice(0,80):'';config=workspace.profileLayout(key?readLayouts()[key]:null,workspace.focusedAgent(profileRole,profilePaths));restoreFloating();layout();void applyTheme();}
async function applyTheme(){const wc=views.cricket?.webContents;if(!wc||wc.isDestroyed())return;let page;try{page=new URL(wc.getURL()).pathname;}catch{return;}if(!policy.allowed('cricket',wc.getURL(),false))return;const css=profile?workspace.themeCSS(config.theme,page):'',rev=++themeRevision;try{await wc.executeJavaScriptInIsolatedWorld(1002,[{code:`(()=>{if(location.origin!==${JSON.stringify(policy.CRICKET)}||location.pathname!==${JSON.stringify(page)})return;const old=document.getElementById('cricket-desktop-palette');if(old)old.remove();const css=${JSON.stringify(css)};if(css){const style=document.createElement('style');style.id='cricket-desktop-palette';style.textContent=css;(document.head||document.documentElement).append(style);}})()`}],false);}catch{}if(rev!==themeRevision)return;}
function openResearch(url){if(!policy.bbbAllowed(url)||!win||win.isDestroyed())return;researchURL=url;if(config.autoResearch)config.visible.research=true;if(config.visible.research&&config.floating.research)floatPanel('research',config.floating.research);layout();const wc=views.research?.webContents;if(wc&&!wc.isDestroyed()&&wc.getURL()!==url)wc.loadURL(url).catch(()=>setStatus('BBB could not load. Use Open BBB in browser to access the saved page.'));}
function observePanel(wc,kind){
 let failed=false;
 const set=state=>{if(kind==='quo'&&views.quo?.webContents!==wc)return;health[kind]=workspace.panelState(state);notify();};
 wc.on('did-start-navigation',(_e,url,isInPlace,isMainFrame)=>{if(!isMainFrame||isInPlace)return;failed=false;if(kind==='research'&&url==='about:blank'){set('idle');return;}set('loading');});
 wc.on('did-fail-load',(_e,code,_desc,_url,main)=>{if(!main||code===-3)return;if(kind==='research'&&!researchURL)return;failed=true;set([-106,-105,-109,-102].includes(code)?'offline':'failed');});
 wc.on('did-finish-load',()=>{if(failed)return;if(kind==='research'&&!researchURL){set('idle');return;}set('ready');});
 wc.on('render-process-gone',()=>{failed=true;set('stopped');});
 if(kind==='quo'){wc.on('unresponsive',()=>{if(views.quo?.webContents!==wc)return;quoUnresponsive=true;setStatus('Quo is not responding. Check for active calls before restoring the panel.');notify();});wc.on('responsive',()=>{if(views.quo?.webContents!==wc)return;quoUnresponsive=false;notify();});wc.on('destroyed',()=>{if(views.quo?.webContents===wc){health.quo='stopped';notify();}});}
 if(kind==='cricket'){const route=(_e,url)=>{try{const u=new URL(url);activeDestination=u.origin===policy.CRICKET?workspace.routeKey(u.pathname):null;}catch{activeDestination=null;}if(profile)recentApps=workspace.recordRecent(recentApps,activeDestination,profileRole,profilePaths);notify();};wc.on('did-navigate',route);wc.on('did-navigate-in-page',(_e,url,main)=>{if(main)route(_e,url);});}
}
async function navigate(key){
 if(editing||transferBusy){setStatus('Finish the current handoff or workspace edit first.');return;}
 const dest=key==='home'?'/':workspace.confirmedDestinations(profileRole,profilePaths).includes(key)?workspace.destination(key,profileRole):null;
 if(!dest){setStatus('This application is not confirmed available for your account. Open Home to refresh access.');return;}
 const wc=views.cricket?.webContents;if(!wc||wc.isDestroyed())return;
 if(floatingWindows.has('cricket'))floatingWindows.get('cricket').show();
 const url=policy.CRICKET+dest;
 if(wc.getURL()===url){wc.focus();return;}
 try{await wc.loadURL(url);}catch{setStatus('Cricket page could not load. Use Reload Cricket or Open web.');}
}
async function confirmQuoChange(action){
 if(editing||transferBusy){setStatus('Finish the current handoff or workspace edit first.');return false;}
 const result=await dialog.showMessageBox(win,{type:'warning',title:'Quo calling workspace',message:action==='login'?'Open Quo sign-in?':'Reload Quo?',detail:'This may disconnect an active call. Check Quo and end any active call before continuing.',buttons:['Continue','Cancel'],defaultId:1,cancelId:1});
 return result.response===0&&!editing&&!transferBusy;
}
function createResearch(){const ses=session.fromPartition('cricket-bbb-research-v08');ses.setPermissionCheckHandler(()=>false);ses.setPermissionRequestHandler((_wc,_permission,cb)=>cb(false));ses.setDisplayMediaRequestHandler((_request,cb)=>cb({}));ses.on('will-download',e=>e.preventDefault());const v=new WebContentsView({webPreferences:{...prefs,session:ses}}),wc=v.webContents;wc.setWindowOpenHandler(({url})=>{if(policy.bbbAllowed(url))wc.loadURL(url).catch(()=>{});return {action:'deny'};});const restrict=(e,legacy)=>{if(e.isMainFrame!==false&&!policy.bbbAllowed(e.url||legacy))e.preventDefault();};wc.on('will-navigate',restrict);wc.on('will-redirect',restrict);wc.on('will-attach-webview',e=>e.preventDefault());wc.on('did-fail-load',(_e,code,_desc,_url,main)=>{if(main&&code!==-3&&researchURL)setStatus('BBB could not load ('+code+'). Open it in your browser if needed.');});observePanel(wc,'research');wc.on('did-navigate',notify);wc.on('render-process-gone',()=>setStatus('BBB panel stopped responding. Reload BBB.'));win.contentView.addChildView(v);v.setVisible(false);return v;}
const diagnostics=[];
function note(event,url){diagnostics.push(new Date().toISOString()+' '+event+' · '+policy.safeOrigin(url));if(diagnostics.length>80)diagnostics.shift();}

const shellURL=pathToFileURL(path.join(__dirname,'shell.html')).href;
const prefs={nodeIntegration:false,contextIsolation:true,sandbox:true,webSecurity:true,allowRunningInsecureContent:false,webviewTag:false};
// Quo's December 2026 floating call controls use document PiP on supported
// browsers. Electron's embedded WebContentsView can expose the API without
// a visible window, leaving a real call with no controls. Keep the API absent
// in this view so the provider can use its normal in-page controls.
const quoPrefs={...prefs,disableBlinkFeatures:'DocumentPictureInPictureAPI'};
const routes={cricket:policy.CRICKET+'/',quo:policy.QUO+'/'};
function notify(){if(win&&!win.isDestroyed()&&!win.webContents.isDestroyed())win.webContents.send('desktop:state',{panel:config.visible.quo,mic,pending,status,autoCall,transferBusy,workspace:workspace.normalize(config),floated:[...floatingWindows.keys()],palettes:workspace.PALETTES,profile:profileName,profileKey:profile,workerFocus:workspace.focusedAgent(profileRole,profilePaths),editing,activeDestination,health:{...health},destinations:workspace.confirmedDestinations(profileRole,profilePaths),launchGroups:workspace.launchGroups(profileRole,profilePaths,profilePinned,recentApps),researchReady:Boolean(researchURL),version:policy.STAGING?version+' · STAGING':version,updateState,updateAvailable:Boolean(release),checking,downloading,installerReady:Boolean(installer&&release?.version===installerVersion)});publishQuoHealth();}
function setStatus(s){status=s;notify();}
function layout(){if(!win||win.isDestroyed()||!views.cricket||!views.quo||!views.research)return;if(startingWindow===win){for(const v of Object.values(views))if(v?.webContents&&!v.webContents.isDestroyed())v.setVisible(false);notify();return;}const [w,h]=win.getContentSize(),effective=workspace.normalize(config);effective.visible.research=effective.visible.research&&Boolean(researchURL);const boxes=workspace.chromeBounds(effective,w,h,workspace.focusedAgent(profileRole,profilePaths),utilityOpen);for(const k of workspace.PANELS){const v=views[k],box=boxes[k],floating=floatingWindows.get(k);if(!v?.webContents||v.webContents.isDestroyed())continue;if(floating&&!floating.isDestroyed()){const visible=!editing&&(k==='cricket'||effective.visible[k]);v.setVisible(visible);if(visible){if(!floating.isVisible())floating.showInactive();}else floating.hide();continue;}if(box&&!editing){v.setBounds(box);v.setVisible(true);}else v.setVisible(false);}notify();}
function quoHealthCode(){
 const v=views.quo,wc=v?.webContents;
 if(!wc||wc.isDestroyed()||wc.isCrashed()||health.quo==='stopped')return 'PANEL_STOPPED';
 if(quoUnresponsive)return 'PANEL_UNRESPONSIVE';
 if(['offline','failed'].includes(health.quo))return 'PANEL_FAILED';
 if(health.quo==='loading'||wc.isLoadingMainFrame())return 'PANEL_LOADING';
 if(!policy.allowed('quo',wc.getURL(),false))return 'PANEL_SIGNIN';
 const floating=floatingWindows.get('quo'),b=v.getBounds(),owner=floating||win;
 if(!config.visible.quo||editing||!b.width||!b.height||Array.isArray(owner?.contentView?.children)&&!owner.contentView.children.includes(v)||floating&&(floating.isDestroyed()||!floating.isVisible()||floating.isMinimized()))return 'PANEL_HIDDEN';
 return 'PANEL_READY';
}
function publishQuoHealth(force=false){
 const wc=views.cricket?.webContents;if(!wc||wc.isDestroyed()||!policy.allowed('cricket',wc.getURL(),false))return;
 let code;try{code=quoHealthCode();}catch{code='PANEL_STOPPED';}
 if(!force&&quoHealthRecipient===wc&&quoHealthSent===code)return;quoHealthRecipient=wc;quoHealthSent=code;
 try{wc.send('desktop:quo-health',{code});}catch{}
}
// Bring a healthy panel back without navigating or interrupting a call. A restart
// is a separate, explicit action, never a watchdog's automatic response.
async function restoreQuoPanel(){
 if(editing||transferBusy){setStatus('Finish the handoff or workspace edit, then show Quo.');return false;}
 if(!win||win.isDestroyed())return false;
 let code;try{code=quoHealthCode();}catch{code='PANEL_STOPPED';}
 const v=views.quo,wc=v?.webContents;
 if(['PANEL_STOPPED','PANEL_UNRESPONSIVE','PANEL_FAILED'].includes(code)){
  const r=await dialog.showMessageBox(win,{type:'warning',title:'Restore Quo panel',message:'Reload or recreate the Quo workspace?',detail:'Check whether a call is active in Quo before proceeding. Recovery may disconnect a real call and never logs a completion.',buttons:['Restore Quo','Cancel'],defaultId:1,cancelId:1});
  if(r.response!==0||editing||transferBusy||!win||win.isDestroyed())return false;
  ++transferId;pending='';pendingLine='';quoUnresponsive=false;
  if(!wc||wc.isDestroyed()||wc.isCrashed()||code==='PANEL_STOPPED'||code==='PANEL_UNRESPONSIVE'){
   const floating=floatingWindows.get('quo');if(floating){floatingWindows.delete('quo');try{floating.contentView.removeChildView(v);}catch{}if(!floating.isDestroyed())floating.destroy();}
   try{if(v)win.contentView.removeChildView(v);}catch{}try{if(wc&&!wc.isDestroyed())wc.close();}catch{}
   delete config.floating.quo;health.quo='loading';views.quo=createView('quo');
  }else {health.quo='loading';wc.reload();}
 }
 config.visible.quo=true;
 const floating=floatingWindows.get('quo');if(floating&&!floating.isDestroyed()){if(floating.isMinimized())floating.restore();floating.show();floating.focus();}else if(floating){floatingWindows.delete('quo');delete config.floating.quo;try{win.contentView.addChildView(views.quo);}catch{}}
 if(!floatingWindows.has('quo')&&Array.isArray(win.contentView.children)&&!win.contentView.children.includes(views.quo))win.contentView.addChildView(views.quo);
 persist();layout();publishQuoHealth(true);setStatus('Quo panel shown. Verify sign-in, outgoing line and call state before dialing.');return true;
}
async function boundedHandoff(task,id,attempt){
 let watchdog;try{await Promise.race([task,new Promise(resolve=>{watchdog=setTimeout(()=>{if(id===transferId){++transferId;dialReport('handoff-timeout',attempt);}resolve();},12000);})]);}finally{clearTimeout(watchdog);}
}
function dialReport(code,attempt=''){
 if(!Object.hasOwn(dialGuidance,code))code='handoff-failed';
 setStatus(handoffMessage(code));
 const wc=views.cricket?.webContents;if(wc&&!wc.isDestroyed()&&policy.allowed('cricket',wc.getURL(),false)&&/^[-a-f0-9]{36}$/i.test(attempt))try{wc.send('desktop:dial-check',{code,attempt});}catch{}
}
function microphoneReady(){if(!mic)return false;if(['darwin','win32'].includes(process.platform)){try{if(['denied','restricted'].includes(systemPreferences.getMediaAccessStatus('microphone')))return false;}catch{}}return true;}
async function fillQuo(num,id,openShortcut=true,submit=false,line='',attempt=''){
 const wc=views.quo?.webContents;
 const current=()=>id===transferId&&wc&&!wc.isDestroyed()&&!wc.isCrashed()&&!quoUnresponsive&&health.quo==='ready'&&policy.allowed('quo',wc.getURL(),false)&&quoHealthCode()==='PANEL_READY';
 if(!current()){if(id===transferId){let code;try{code=quoHealthCode();}catch{code='PANEL_STOPPED';}dialReport({'PANEL_STOPPED':'panel-stopped','PANEL_UNRESPONSIVE':'panel-unresponsive','PANEL_FAILED':'panel-failed','PANEL_LOADING':'panel-loading','PANEL_HIDDEN':'panel-hidden'}[code]||'signin',attempt);}return;}
 try{
  if(!callSafety.number(num)||num!==callSafety.number(num)){dialReport('invalid-destination',attempt);return;}
  wc.focus();
  const preflight=await wc.executeJavaScriptInIsolatedWorld(1001,[{code:submitScript(num,line,false)}],false);if(!current())return;if(['active-call','destination-rejected','invalid-destination'].includes(preflight.state)){dialReport(preflight.state,attempt);return;}
  if(submit&&autoCall&&microphoneReady()&&line&&Date.now()-lastSubmit<3500){dialReport('handoff-busy',attempt);return;}
  const inspect=async focus=>{if(!current())return {state:'cancelled'};return wc.executeJavaScriptInIsolatedWorld(1001,[{code:fieldScript(focus)}],false);};
  let r=await inspect(false);
  if(!current())return;
  if(r.state==='not-found'&&openShortcut){
   // Open Quo's new-call interface using the platform-specific shortcut.
   const modifiers=process.platform==='darwin'?['control']:['control','shift'];
   wc.sendInputEvent({type:'keyDown',keyCode:'C',modifiers});
   wc.sendInputEvent({type:'keyUp',keyCode:'C',modifiers});
   note('Quo new-call shortcut sent',wc.getURL());
   for(let i=0;i<12&&current();i++){await delay(125);r=await inspect(false);if(r.state!=='not-found')break;}
  }
  if(!current())return;
  if(r.state==='ready'){
   r=await inspect(true);
   if(!current())return;
   if(r.state==='ready'){
    await wc.insertText(num);
    if(!current())return;
    note('Quo dialler number entry attempted',wc.getURL());
    if(submit&&autoCall&&microphoneReady()&&line){let result={state:'waiting'};for(let i=0;i<12&&current();i++){await delay(i?125:150);result=await wc.executeJavaScriptInIsolatedWorld(1001,[{code:submitScript(num,line,true)}],false);if(!current())return;if(['active-call','destination-rejected','invalid-destination'].includes(result.state))break;if(result.state==='verified-pointer'){if(!autoCall||!microphoneReady()||!current()||Date.now()-lastSubmit<3500){if(current())dialReport(!microphoneReady()?'mic-disabled':'handoff-busy',attempt);return;}lastSubmit=Date.now();wc.sendInputEvent({type:'mouseDown',x:result.x,y:result.y,button:'left',clickCount:1});wc.sendInputEvent({type:'mouseUp',x:result.x,y:result.y,button:'left',clickCount:1});note('Quo verified pointer click sent',wc.getURL());dialReport('submitted',attempt);return;}}if(!current())return;note('Quo automatic submit stopped: '+result.state+' (scopes '+(result.scopes??'-')+', fields '+(result.fields??'-')+', lines '+(result.matches??'-')+', buttons '+(result.buttons??'-')+')',wc.getURL());dialReport(result.state,attempt);return;}if(submit)note('Automatic submission not enabled or microphone/caller ID unavailable',wc.getURL());dialReport(!microphoneReady()?'mic-disabled':submit&&autoCall&&!line?'line-unverified':'manual-mode',attempt);return;
   }
  }
  note('Quo dialler field '+r.state,wc.getURL());
  dialReport(r.state==='occupied'&&['button-disabled','button-missing','button-ambiguous'].includes(preflight.state)?preflight.state:r.state,attempt);
 }catch(e){if(id===transferId){note('Quo dialler handoff failed',wc?.getURL());dialReport('handoff-failed',attempt);}}
}
function receiveTel(url,kind,line='',trustedClick=false,attempt=''){
 if(kind!=='cricket'||typeof url!=='string'||!url.startsWith('tel:'))return false;
 const num=policy.phoneFromLink(url);if(!num||callSafety.number(num)!==num){dialReport('invalid-destination',attempt);return true;}
 if(transferBusy){dialReport('handoff-busy',attempt);return true;}
 if(editing){dialReport('panel-hidden',attempt);return true;}
 pending=num;pendingLine=callSafety.number(line);config.visible.quo=true;
 const floating=floatingWindows.get('quo');if(floating&&!floating.isDestroyed()&&floating.isMinimized())floating.restore();
 if(config.floating.quo)floatPanel('quo',config.floating.quo);layout();
 const id=++transferId;note('CRM call link received',policy.CRICKET);setStatus('Opening Quo’s call interface…');transferBusy=true;notify();
 void boundedHandoff(fillQuo(num,id,true,trustedClick,pendingLine,attempt),id,attempt).catch(()=>dialReport('handoff-failed',attempt)).finally(()=>{transferBusy=false;notify();});return true;
}
function protect(wc,kind,isPopup=false){
 const navigate=(e,legacyUrl)=>{if(e.isMainFrame===false)return;const url=e.url||legacyUrl;if(receiveTel(url,kind)){e.preventDefault();return;}if(isPopup&&kind==='quo'&&url==='about:blank')return;if(!policy.allowed(kind,url)){e.preventDefault();note(kind+' navigation blocked',url);setStatus('Blocked '+kind+' navigation to '+policy.safeOrigin(url)+'. Copy diagnostics if login fails.');}else if(kind==='quo')note('Quo navigation allowed',url);};
 wc.on('will-navigate',navigate);wc.on('will-redirect',navigate);
 wc.setWindowOpenHandler(({url})=>{if(kind==='cricket'&&policy.allowed('cricket',wc.getURL(),false)&&policy.bbbAllowed(url)){openResearch(url);return {action:'deny'};}if(kind==='cricket'&&policy.allowed('cricket',wc.getURL(),false)&&policy.resourceAllowed(url)){void shell.openExternal(url);return {action:'deny'};}if(receiveTel(url,kind))return {action:'deny'};if(policy.popupAllowed(kind,url,wc.getURL())){if(kind==='quo'){note('Quo popup allowed',url);setStatus('Quo opened a sign-in or application window. Complete it there.');}return {action:'allow',overrideBrowserWindowOptions:{parent:win,width:800,height:720,show:true,webPreferences:{...(kind==='quo'?quoPrefs:prefs),session:wc.session}}};}note(kind+' popup blocked',url);setStatus('Blocked '+kind+' popup to '+policy.safeOrigin(url)+'. Copy diagnostics if login fails.');return {action:'deny'};});
 wc.on('did-create-window',child=>{protect(child.webContents,kind,true);if(kind==='quo'){child.show();child.focus();child.on('closed',()=>{note('Quo popup closed',policy.QUO);setStatus('Quo window closed. Check the right panel for sign-in status.');});}});
 wc.on('did-navigate',(_e,url)=>{if(kind==='quo')note('Quo loaded',url);});
 wc.on('will-attach-webview',e=>e.preventDefault());
 wc.on('did-fail-load',(_e,code,desc,_url,main)=>{if(main&&code!==-3){note(kind+' load failed '+code,_url);setStatus(kind+' could not load ('+code+'). Copy diagnostics or open the normal browser.');}});
 wc.on('render-process-gone',()=>setStatus(kind+' stopped responding. Reload that panel.'));
}
function createView(kind){const ses=session.fromPartition('persist:cricket-desktop-'+(policy.STAGING?'staging-':'')+kind);ses.setPermissionCheckHandler((_wc,permission,requestingOrigin,details)=>{
 if(permission==='media')return policy.microphoneAllowed(kind,requestingOrigin,mic,details?.mediaType==='audio'?['audio']:[]);
 if(permission==='speaker-selection')return kind==='quo'&&mic&&policy.allowed(kind,requestingOrigin,false);
 if(permission==='clipboard-sanitized-write')return policy.allowed(kind,requestingOrigin,false);
 return false;
 });ses.setPermissionRequestHandler((wc,permission,cb,details)=>{
 const u=details?.requestingUrl||wc?.getURL()||'';
 if(permission==='media')return cb(policy.microphoneAllowed(kind,u,mic,details?.mediaTypes));
 if(permission==='speaker-selection')return cb(kind==='quo'&&mic&&policy.allowed(kind,u,false));
 if(permission==='clipboard-sanitized-write')return cb(policy.allowed(kind,u,false));
 cb(false);
 });
 ses.setDisplayMediaRequestHandler((_request,callback)=>callback({}));
 const view=new WebContentsView({webPreferences:{...(kind==='quo'?quoPrefs:prefs),session:ses,backgroundThrottling:false,...(kind==='cricket'?{preload:path.join(__dirname,'cricket-preload.js'),additionalArguments:policy.STAGING?['--cricket-staging']:[]}:{})}});protect(view.webContents,kind);observePanel(view.webContents,kind);win.contentView.addChildView(view);view.webContents.loadURL(routes[kind]).catch(()=>setStatus(kind+' failed to load. Try Reload.'));return view;
}
ipcMain.on('desktop:crm-tel',(e,href,line,attempt)=>{const wc=views.cricket?.webContents;if(!wc||wc.isDestroyed()||e.sender!==wc||e.senderFrame!==wc.mainFrame)return;let u;try{u=new URL(e.senderFrame.url);}catch{return;}if(u.origin!==policy.CRICKET||!['/crm.html','/flow.html'].includes(u.pathname))return;const token=callSafety.uuid(attempt)?attempt:'';try{receiveTel(href,'cricket',line,true,token);}catch{dialReport('handoff-failed',token);}});
ipcMain.on('desktop:quo-health-request',(e,action)=>{
 const wc=views.cricket?.webContents;if(!wc||wc.isDestroyed()||e.sender!==wc||e.senderFrame!==wc.mainFrame)return;
 let u;try{u=new URL(e.senderFrame.url);}catch{return;}if(u.origin!==policy.CRICKET||!['/crm.html','/flow.html'].includes(u.pathname))return;
 if(action==='restore')void restoreQuoPanel().catch(()=>setStatus('Quo panel could not be restored. Copy diagnostics and reopen Cricket only when safe.'));else if(action==='check')publishQuoHealth(true);
});
ipcMain.on('desktop:profile',(e,user)=>{const wc=views.cricket?.webContents;if(!wc||wc.isDestroyed()||e.sender!==wc||e.senderFrame!==wc.mainFrame||!policy.allowed('cricket',e.senderFrame.url,false))return;selectProfile(user);});
function trusted(e){return !!win&&!win.isDestroyed()&&e.sender===win.webContents&&e.senderFrame===win.webContents.mainFrame&&e.senderFrame.url===shellURL;}
ipcMain.handle('desktop:action',async(e,action,value)=>{if(!trusted(e))throw Error('Unauthorized desktop command');switch(action){
 case 'state':notify();break;
 case 'utility-menu':utilityOpen=value===true;layout();break;
 case 'check-updates':await checkUpdates(true);break;
 case 'download-update':await openUpdate();break;
 case 'release-page':await shell.openExternal(updates.RELEASE_PAGE);break;
 case 'float-panel':if(!profile||editing||transferBusy||!workspace.PANELS.includes(value))break;if(floatingWindows.has(value)){dock(value);break;}if(value==='research'&&!researchURL){setStatus('Open a prospect BBB page before floating the research panel.');break;}if(value!=='cricket')config.visible[value]=true;floatPanel(value,config.floating[value]);persist();layout();break;
 case 'dock-all':dockAll();config.floating={};persist();layout();break;
 case 'home':case 'crm':case 'flow':case 'shifts':case 'callops':await navigate(action);break;
 case 'navigate':await navigate(value);break;
 case 'toggle':if(transferBusy){setStatus('Wait for the handoff to finish before hiding Quo.');break;}if(!config.visible.quo||quoHealthCode()!=='PANEL_READY'){await restoreQuoPanel();break;}config.visible.quo=false;persist();layout();break;
 case 'restore-quo':await restoreQuoPanel();break;
 case 'toggle-research':config.visible.research=!config.visible.research;if(config.visible.research&&researchURL&&config.floating.research)floatPanel('research',config.floating.research);persist();layout();break;
 case 'wider':config.weights.quo=Math.min(95,config.weights.quo+8);config.visible.quo=true;persist();layout();break;
 case 'narrower':config.weights.quo=Math.max(5,config.weights.quo-8);persist();layout();break;
 case 'edit-workspace':if(!profile){setStatus('Sign into an employee profile before customizing your workspace.');break;}if(transferBusy){setStatus('Finish the call handoff before editing.');break;}editing=true;editorOwner=profile;layout();win.webContents.focus();break;
 case 'cancel-workspace':editing=false;editorOwner=null;layout();break;
 case 'save-workspace':if(!editing||!profile||editorOwner!==profile)throw Error('Workspace profile changed. Reopen the editor.');dockAll();config=workspace.normalize(value);editing=false;editorOwner=null;restoreFloating();persist();layout();void applyTheme();break;
 case 'research-reload':if(researchURL){const wc=views.research.webContents;if(policy.bbbAllowed(wc.getURL()))wc.reload();else wc.loadURL(researchURL).catch(()=>{});}break;
 case 'research-back':if(researchURL&&views.research.webContents.navigationHistory.canGoBack())views.research.webContents.navigationHistory.goBack();break;
 case 'research-forward':if(researchURL&&views.research.webContents.navigationHistory.canGoForward())views.research.webContents.navigationHistory.goForward();break;
 case 'research-browser':if(policy.bbbAllowed(researchURL))await shell.openExternal(researchURL);break;
 case 'mic':if(!mic){const r=await dialog.showMessageBox(win,{type:'question',buttons:['Enable Quo microphone','Cancel'],defaultId:1,cancelId:1,title:'Microphone access',message:'Allow the official Quo web application to use your microphone on this device?',detail:'Cricket Desktop does not record or transmit calls itself. Quo controls the call.'});mic=r.response===0;if(mic&&process.platform==='darwin'){try{mic=await systemPreferences.askForMediaAccess('microphone');}catch{mic=false;}if(!mic){saveCallingPreferences();setStatus('macOS microphone access not granted. Open System Settings > Privacy & Security > Microphone, allow the app or Terminal, and restart Cricket.');break;}}saveCallingPreferences();setStatus(mic?'Quo microphone permission enabled. If necessary reload Quo before calling.':'Microphone remains disabled.');}else{mic=false;saveCallingPreferences();setStatus('Microphone permission disabled for new requests. End any ongoing call in Quo; existing streams may remain active.');}break;
 case 'auto':if(!autoCall){const r=await dialog.showMessageBox(win,{type:'question',buttons:['Enable one-click calling','Cancel'],defaultId:1,cancelId:1,message:'Allow a single automatic Quo Call click after you explicitly select Call prospect?',detail:'Cricket will only submit when the exact destination and outgoing line are visible in a uniquely identified call dialog. It will not start unattended dialing, retry automatically or bypass Quo restrictions.'});autoCall=r.response===0;}else autoCall=false;saveCallingPreferences();setStatus(autoCall?'One-click pilot enabled on this device. Enable microphone and choose the correct caller ID.':'Automatic submission disabled.');break;
 case 'fill':if(pending&&!transferBusy){config.visible.quo=true;if(config.floating.quo)floatPanel('quo',config.floating.quo);layout();transferBusy=true;notify();try{const id=++transferId;await boundedHandoff(fillQuo(pending,id,false),id,'');}finally{transferBusy=false;notify();}}break;
 case 'copy':if(pending){clipboard.writeText(pending);setStatus('Number copied. Paste into the actual Quo dialler and click Call.');}break;
 case 'reload-cricket':if(editing||transferBusy){setStatus('Finish the current handoff or workspace edit first.');break;}views.cricket.webContents.reload();break;
 case 'quo-login':if(!await confirmQuoChange('login'))break;++transferId;views.quo.webContents.loadURL(policy.QUO+'/login').catch(()=>setStatus('Could not open official Quo login. Copy diagnostics.'));config.visible.quo=true;if(config.floating.quo)floatPanel('quo',config.floating.quo);layout();break;
 case 'diagnostics':clipboard.writeText(['Cricket Desktop '+version,'Platform '+process.platform+' '+process.arch,'Electron '+process.versions.electron,'Current Quo origin: '+policy.safeOrigin(views.quo.webContents.getURL()),'Panel load states: '+JSON.stringify(health),...diagnostics].join('\n'));setStatus('Diagnostics copied. Contains only origins and event labels, not passwords, tokens or URL paths.');break;
 case 'reload-quo':if(['PANEL_STOPPED','PANEL_UNRESPONSIVE','PANEL_FAILED'].includes(quoHealthCode())){await restoreQuoPanel();break;}if(!await confirmQuoChange('reload'))break;++transferId;views.quo.webContents.reload();break;
 case 'browser-cricket':await shell.openExternal(routes.cricket);break;
 case 'browser-quo':await shell.openExternal(routes.quo);break;
 default:throw Error('Unknown command');
 }notify();});
let startingWindow=null;
function create(){utilityOpen=false;const placement=readWindowPlacement();win=new BrowserWindow({title:policy.STAGING?'Cricket STAGING · Test workspace':'Cricket · Personal workspace',icon:iconPath,autoHideMenuBar:true,width:1600,height:940,...(placement?.bounds||{}),minWidth:850,minHeight:550,backgroundColor:'#e6f5ff',webPreferences:{...prefs,preload:path.join(__dirname,'preload.js')}});const startupWin=win;startingWindow=startupWin;const startupAt=Date.now();let startupTimer,minimumTimer;const startupDone=()=>{clearTimeout(startupTimer);clearTimeout(minimumTimer);if(startingWindow!==startupWin)return;startingWindow=null;if(win===startupWin&&!win.isDestroyed())layout();};const startupReady=()=>{if(startingWindow!==startupWin)return;clearTimeout(minimumTimer);minimumTimer=setTimeout(startupDone,Math.max(0,1100-(Date.now()-startupAt)));};startupTimer=setTimeout(startupDone,1800);win.webContents.setWindowOpenHandler(()=>({action:'deny'}));win.webContents.on('will-navigate',e=>e.preventDefault());win.webContents.on('will-attach-webview',e=>e.preventDefault());win.loadFile('shell.html');views.cricket=createView('cricket');health.quo='loading';views.quo=createView('quo');views.research=createResearch();views.cricket.webContents.once('did-finish-load',startupReady);views.cricket.webContents.on('did-fail-load',(_e,code,_desc,_url,isMainFrame)=>{if(isMainFrame&&code!==-3)startupDone();});views.cricket.webContents.once('render-process-gone',startupDone);views.cricket.webContents.on('did-finish-load',()=>{void applyTheme();publishQuoHealth(true);});views.cricket.webContents.on('did-start-navigation',(_e,url,isInPlace,isMainFrame)=>{if(isMainFrame&&!isInPlace){try{if(['/login.html','/office.html','/platform.html'].includes(new URL(url).pathname))selectProfile(null);}catch{}}});win.on('resize',layout);win.webContents.on('did-finish-load',layout);if(placement?.maximized)win.maximize();win.on('close',e=>{if(closing)return;e.preventDefault();dialog.showMessageBox(win,{type:'question',buttons:['Close Cricket Desktop','Keep open'],defaultId:1,cancelId:1,message:'Close both workspaces?',detail:'Closing the app can disconnect an active Quo call. End calls in Quo first.'}).then(r=>{if(r.response===0){for(const [k,w] of floatingWindows)if(!w.isDestroyed()&&!w.isMinimized()&&!w.isMaximized())config.floating[k]=w.getBounds();persist();saveWindowPlacement();closing=true;win.close();}});});win.on('closed',()=>{clearTimeout(startupTimer);clearTimeout(minimumTimer);if(startingWindow===startupWin)startingWindow=null;clearTimeout(floatingTimer);for(const w of floatingWindows.values())if(!w.isDestroyed())w.destroy();floatingWindows.clear();for(const v of Object.values(views)){if(!v.webContents.isDestroyed())v.webContents.close();}views={};win=null;});layout();}
const existingData=path.join(app.getPath('appData'),policy.STAGING?'cricket-desktop-staging':'cricket-desktop');fs.mkdirSync(existingData,{recursive:true});app.setPath('userData',existingData);
let launchCRM=process.argv.some(a=>a==='cricket://crm'||a==='cricket://crm/');function openCRMProtocol(){launchCRM=true;if(win&&!win.isDestroyed()){if(win.isMinimized())win.restore();win.show();win.focus();const wc=views.cricket?.webContents;if(wc&&!wc.isDestroyed()){launchCRM=false;wc.loadURL(policy.CRICKET+'/flow.html').catch(()=>setStatus('Open CRM from the workspace.'));}}}if(!app.requestSingleInstanceLock())app.quit();else{app.on('open-url',(e,url)=>{e.preventDefault();if(url==='cricket://crm'||url==='cricket://crm/')openCRMProtocol();});app.on('second-instance',(_event,argv)=>{if(argv.some(a=>a==='cricket://crm'||a==='cricket://crm/'))openCRMProtocol();else if(win){if(win.isMinimized())win.restore();win.focus();}});app.whenReady().then(()=>{app.setName(policy.STAGING?'Cricket Staging':'Cricket');if(app.isPackaged&&!policy.STAGING)app.setAsDefaultProtocolClient('cricket');if(process.platform==='darwin'&&app.dock)app.dock.setIcon(nativeImage.createFromPath(iconPath));loadCallingPreferences();if(process.platform==='darwin'&&mic&&systemPreferences.getMediaAccessStatus('microphone')!=='granted')mic=false;create();if(launchCRM)openCRMProtocol();setTimeout(()=>void checkUpdates(),5000);const updateTimer=setInterval(()=>void checkUpdates(),6*3600000);updateTimer.unref();});app.on('window-all-closed',()=>app.quit());}

