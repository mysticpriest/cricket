'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const ROOT=path.resolve(__dirname,'..');
const script=fs.readFileSync(path.join(ROOT,'fluent-shell.js'),'utf8');
const css=fs.readFileSync(path.join(ROOT,'fluent.css'),'utf8');
const pages=[
 'index.html','login.html','office.html','platform.html','subscription.html',
 'inbound.html','outbound.html','qc.html','analytics.html','cases.html','staff.html',
 'operations.html','office-workflow.html','team-hub.html','workforce.html',
 'workflow-builder.html','workflow-runner.html','connect.html'
];

test('Fluent design system is applied to every first-class Cricket screen',()=>{
 assert.match(css,/Segoe UI/);
 assert.match(css,/--crk-primary:/);
 assert.match(css,/\.platform-overview/);
 assert.match(css,/\.app-shell \.sidebar/);
 assert.match(css,/@media\(max-width:650px\)/);
 assert.match(css,/@media\(orientation:portrait\)/);
 assert.doesNotMatch(css,/linear-gradient|radial-gradient|conic-gradient/i);
 for(const page of pages){
   const source=fs.readFileSync(path.join(ROOT,page),'utf8');
   assert.match(source,/href="fluent\.css"/,page+' should receive common styles');
   if(!['office.html','login.html'].includes(page))
     assert.match(source,/src="fluent-shell\.js"/,page+' should load the app switcher');
 }
});
test('Platform portfolio and subscription filters have matching real controls',()=>{
 const platform=fs.readFileSync(path.join(ROOT,'platform.html'),'utf8');
 const platformJs=fs.readFileSync(path.join(ROOT,'platform.js'),'utf8');
 for(const id of ['platformTotalClients','platformActiveClients','platformStaffTotal','platformCasesTotal']){
   assert.match(platform,new RegExp('id="'+id+'"'));
   assert.match(platformJs,new RegExp(id));
 }
 const subscription=fs.readFileSync(path.join(ROOT,'subscription.html'),'utf8');
 const clientJs=fs.readFileSync(path.join(ROOT,'subscription.js'),'utf8');
 for(const id of ['subSeatsUsed','subSeatsLimit','subEnabledCount','subDraftSubtotal']){
   assert.match(subscription,new RegExp('id="'+id+'"'));
   assert.match(clientJs,new RegExp(id));
 }
 assert.match(subscription,/data-module-filter="enabled"/);
 assert.match(subscription,/data-module-filter="planned"/);
 assert.match(clientJs,/data\.pricing\.knownSubtotalUsd/);
 assert.match(clientJs,/card\.hidden/);
});
function mock({role='agent',disabled=['team_hub','quality_control'],moduleFailure=false,pinned=[],prior=[],identityMismatch=false}={}){
 class Element{
   constructor(tag){
     this.tagName=tag;this.children=[];this.attributes={};this.listeners={};
     this.dataset={};this.hidden=false;this.className='';
     this.classList={contains:name=>this.className.split(/\s+/).includes(name)};
   }
   append(...nodes){this.children.push(...nodes);}
   prepend(...nodes){this.children.unshift(...nodes);}
   setAttribute(key,value){this.attributes[key]=String(value);}
   getAttribute(key){return this.attributes[key]||null;}
   addEventListener(event,listener){this.listeners[event]=listener;}
   focus(){}
   querySelector(query){
     if(query==='a')return this.children.find(x=>x.tagName==='a')||null;
     return null;
   }
 }
 const host=new Element('div');host.className='topbar-actions';
 const events={};
 const document={
   readyState:'complete',
   createElement:tag=>new Element(tag),
   createElementNS:(_ns,tag)=>new Element(tag),
   querySelector:query=>query.includes('topbar-actions')?host:null,
   querySelectorAll:()=>[],
   addEventListener:(type,cb)=>{events[type]=cb;}
 };
 const catalog=[
 ['workspace.html','Cricket Workspace','Workspace',null,['agent','qc','admin']],
 ['index.html','Overview','Workspace',null,['agent','qc','admin']],
 ['identity.html','Account security','Administration',null,['agent','qc','admin','platform_admin']],
 ['platform.html','Platform Console','Administration',null,['platform_admin']],
 ['diagnostics.html','System health','Administration',null,['platform_admin']],
 ['inbound.html','Inbound','Operations','workflow_builder',['agent','admin']],
 ['flow.html','Cricket Flow','Operations','clover_crm',['agent','admin']],
 ['call-operations.html','Live call operations','Operations','clover_crm',['admin']],
 ['qc.html','Quality control','Operations','quality_control',['qc','admin']],
 ['team-hub.html','Cricket Teams','Office','team_hub',['agent','qc','admin']],
 ['staff.html','Staff accounts','Administration',null,['admin']]
 ];
 const apps=catalog.filter(x=>x[4].includes(role)&&!disabled.includes(x[3])).map(([href,title,group])=>({href,title,group,icon:'dashboard'}));
 const user={id:7,role,office:role==='platform_admin'?null:{id:1,workflowTemplate:'neutrauma'}};
 const fetch=async url=>({ok:!(moduleFailure&&url==='/api/workspace/navigation'),json:async()=>url==='/api/auth/me'?{user}:{apps:[...apps,{href:'https://evil.example',title:'Bad',group:'Office'}],pinned,identity:{id:identityMismatch?8:7,role,officeId:user.office?.id??null}}});
 const storage=new Map([['cricket_nav_recent_v1:'+role+':'+(user.office?.id??'platform')+':7',JSON.stringify(prior)]]);
 const sessionStorage={getItem:key=>storage.get(key)||null,setItem:(key,value)=>storage.set(key,value)};
 const location={pathname:'/inbound.html'};
 vm.runInNewContext(script,{document,window:{},fetch,location,console,sessionStorage},{filename:'fluent-shell.js'});
 return {host,events,storage};
}
test('Accessible app switcher filters unavailable modules and role-restricted pages',async()=>{
 const agent=mock();
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(agent.host.children.length,1);
 const shell=agent.host.children[0];
 assert.equal(shell.children[0].attributes['aria-haspopup'],'true');
 const menu=shell.children[1];
 const hrefs=menu.children.filter(x=>x.tagName==='a').map(x=>x.href);
 assert.ok(hrefs.includes('index.html'));
 assert.ok(hrefs.includes('inbound.html'));
 assert.ok(!hrefs.includes('qc.html'));
 assert.ok(!hrefs.includes('team-hub.html'));
 assert.ok(!hrefs.includes('staff.html'));
 assert.ok(!hrefs.includes('platform.html'));
 shell.children[0].listeners.click();
 assert.equal(menu.hidden,false);
 assert.equal(shell.children[0].attributes['aria-expanded'],'true');
 shell.children[0].listeners.click();
 assert.equal(menu.hidden,true);
 const admin=mock({role:'platform_admin'});
 await new Promise(resolve=>setImmediate(resolve));
 const adminLinks=admin.host.children[0].children[1].children.filter(x=>x.tagName==='a');
 assert.deepEqual(adminLinks.map(x=>x.href),['identity.html','platform.html','diagnostics.html']);
});

test('Navigator search respects entitlements and fails closed when module data is unavailable',async()=>{
 const agent=mock();await new Promise(resolve=>setImmediate(resolve));
 const menu=agent.host.children[0].children[1];const search=menu.children.find(x=>x.tagName==='input');
 assert.ok(search);const links=menu.children.filter(x=>x.tagName==='a');assert.ok(links.some(x=>x.href==='flow.html'));assert.ok(!links.some(x=>x.href==='call-operations.html'));
 search.value='flow';search.listeners.input();assert.ok(links.find(x=>x.href==='flow.html').hidden===false);assert.ok(links.find(x=>x.href==='index.html').hidden===true);
 search.value='no such application';search.listeners.input();assert.ok(links.every(x=>x.hidden));
 const failed=mock({moduleFailure:true});await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(failed.host.children[0].children[1].children.filter(x=>x.tagName==='a').map(x=>x.href),['workspace.html','index.html','identity.html']);
});
test('Navigator is shared with the standalone sales screens without importing global Fluent overrides',()=>{
 const nav=fs.readFileSync(path.join(ROOT,'cricket-navigator.css'),'utf8');assert.match(nav,/data-sales-theme=dark/);assert.match(nav,/@media\(forced-colors:active\)/);assert.match(nav,/focus-visible/);
 for(const page of ['crm.html','flow.html','shift-tracker.html','call-operations.html','client-access.html']){const source=fs.readFileSync(path.join(ROOT,page),'utf8');assert.match(source,/href="cricket-navigator\.css"/);assert.match(source,/src="fluent-shell\.js(?:\?v=\d+)?"/);}
});

test('Navigator quick links only include confirmed apps, recent visits are tab scoped, and identity mismatches fail closed',async()=>{
 const a=mock({pinned:['flow.html','qc.html','https://evil.example'],prior:['index.html','staff.html','team-hub.html']});
 await new Promise(resolve=>setImmediate(resolve));const menu=a.host.children[0].children[1],quick=menu.children.find(x=>x.className==='crk-quick');
 const links=quick.children.filter(x=>x.className==='crk-quick-grid').flatMap(x=>x.children.map(a=>a.href));
 assert.deepEqual(links,['flow.html','index.html']);assert.deepEqual(JSON.parse(a.storage.get('cricket_nav_recent_v1:agent:1:7')),['inbound.html','index.html']);
 assert.ok(!menu.children.some(x=>x.href==='https://evil.example'));
 const mismatch=mock({identityMismatch:true});await new Promise(resolve=>setImmediate(resolve));assert.deepEqual(mismatch.host.children[0].children[1].children.filter(x=>x.tagName==='a').map(x=>x.href),['workspace.html','index.html','identity.html']);
});
