'use strict';
const PANELS=['cricket','research','quo'];
const PALETTES={
 studio:{bg:'#f7f8fa',panel:'#ffffff',bar:'#e7ebee',border:'#d1d8e0',ink:'#20262d',muted:'#59636e',accent:'#1268e9',input:'#ffffff',button:'#f7f9fc',light:true,crm:'#1268e9'},
 cricket:{bg:'#13232c',panel:'#20343d',bar:'#192d36',border:'#425b64',ink:'#edf6f6',muted:'#b3c8cd',accent:'#89d9d8',input:'#14272f',button:'#29434d',light:false,crm:'#176b73'},
 pearl:{bg:'#f3f6f7',panel:'#ffffff',bar:'#e5eeee',border:'#c3d1d6',ink:'#1c2c35',muted:'#526671',accent:'#176b73',input:'#ffffff',button:'#e4eeee',light:true,crm:'#176b73'},
 midnight:{bg:'#101725',panel:'#202c3e',bar:'#182335',border:'#42516a',ink:'#edf2fb',muted:'#aab9ce',accent:'#a795ff',input:'#121c2d',button:'#29384e',light:false,crm:'#46558b'},
 ocean:{bg:'#0a1925',panel:'#163449',bar:'#10293b',border:'#36566b',ink:'#eef9ff',muted:'#b2ccd9',accent:'#72c9f5',input:'#0b2233',button:'#22465c',light:false,crm:'#246c99'},
 forest:{bg:'#101e19',panel:'#20392f',bar:'#172b23',border:'#456659',ink:'#edf9f1',muted:'#b2cdbd',accent:'#7edbb0',input:'#14291f',button:'#2b483a',light:false,crm:'#2f7551'},
 graphite:{bg:'#141619',panel:'#292d34',bar:'#20242a',border:'#505965',ink:'#eff2f6',muted:'#bbc2cd',accent:'#b4c7dd',input:'#1b2027',button:'#353d48',light:false,crm:'#4c5768'},
 plum:{bg:'#1c1526',panel:'#332740',bar:'#281f35',border:'#615170',ink:'#faf3ff',muted:'#d0c1df',accent:'#d4abf8',input:'#241c31',button:'#453353',light:false,crm:'#765092'},
 sand:{bg:'#242019',panel:'#3c3326',bar:'#30281e',border:'#6b5d48',ink:'#fff6e6',muted:'#d8c9af',accent:'#efc483',input:'#292217',button:'#50432f',light:false,crm:'#91642b'},
 daylight:{bg:'#f0f4fa',panel:'#ffffff',bar:'#e5edf7',border:'#bdc9da',ink:'#1c2a40',muted:'#536680',accent:'#4f61b5',input:'#ffffff',button:'#e1e8f3',light:true,crm:'#465fa5'}
};
const DEFAULT={order:['cricket','research','quo'],weights:{cricket:50,research:28,quo:22},axis:'columns',visible:{research:true,quo:true},autoResearch:true,theme:'midnight'};
function floatingRect(v){if(!v||typeof v!=='object')return null;const n={};for(const k of ['x','y','width','height']){if(!Number.isFinite(v[k]))return null;n[k]=Math.round(v[k]);}if(n.width<300||n.height<220||n.width>10000||n.height>10000||Math.abs(n.x)>50000||Math.abs(n.y)>50000)return null;return n;}
function normalize(v){v=v&&typeof v==='object'?v:{};const order=Array.isArray(v.order)&&v.order.length===3&&new Set(v.order).size===3&&v.order.every(x=>PANELS.includes(x))?[...v.order]:[...DEFAULT.order];const weights={};for(const k of PANELS){const n=Number(v.weights?.[k]);weights[k]=Number.isFinite(n)?Math.min(95,Math.max(5,n)):DEFAULT.weights[k];}const floating={};for(const k of PANELS){const rect=floatingRect(v.floating?.[k]);if(rect)floating[k]=rect;}return {floating,order,weights,axis:v.axis==='rows'?'rows':'columns',visible:{research:v.visible?.research!==false,quo:v.visible?.quo!==false},autoResearch:v.autoResearch!==false,theme:Object.hasOwn(PALETTES,v.theme)?v.theme:(v.theme===undefined?'studio':DEFAULT.theme)};}
const DESTINATIONS=Object.freeze({
 home:{path:'/',label:'Overview',roles:['agent','admin','qc']},
 workspace:{path:'/workspace.html',label:'Cricket Workspace',roles:['agent','admin','qc']},
 crm:{module:'clover_crm',path:'/crm.html',label:'CRM',roles:['agent','admin']},
 flow:{module:'clover_crm',path:'/flow.html',label:'Flow',roles:['agent','admin']},
 shifts:{module:'clover_crm',path:'/shift-tracker.html',label:'Shift tracker',roles:['agent','admin']},
 analytics:{module:'analytics',path:'/analytics.html',label:'Analytics',roles:['agent','admin','qc']},
 quality:{module:'quality_control',path:'/qc.html',label:'Quality',roles:['admin','qc']},
 workflows:{module:'workflow_builder',path:'/workflow-runner.html',label:'Workflows',roles:['agent','admin']},
 teams:{module:'team_hub',path:'/team-hub.html',label:'Teams',roles:['agent','admin','qc']},
 connect:{module:'communications',path:'/connect.html',label:'Connect',roles:['agent','admin','qc']},
 lists:{module:'lists',path:'/lists.html',label:'Lists',roles:["agent","admin","qc"]},
 cloud:{module:'cloud',path:'/cloud.html',label:'Cloud',roles:["agent","admin","qc"]},
 focus:{module:'todo',path:'/todo.html',label:'Focus',roles:["agent","admin","qc"]},
 calendar:{module:'calendar',path:'/calendar.html',label:'Calendar',roles:["agent","admin","qc"]},
 docs:{module:'cloud',path:'/docs.html',label:'Docs',roles:['agent','admin','qc']},
 forms:{module:'communities',path:'/forms.html',label:'Forms',roles:['agent','admin','qc']},
 knowledge:{module:'communities',path:'/knowledge.html',label:'Knowledge',roles:['agent','admin','qc']},
 communities:{module:'communities',path:'/communities.html',label:'Communities',roles:["agent","admin","qc"]},
 workforce:{module:'workforce',path:'/workforce.html',label:'Workforce',roles:["agent","admin","qc"]},
 coaching:{module:'quality_control',path:'/coaching.html',label:'Quality feedback',roles:["agent","admin","qc"]},
 spotlight:{path:'/spotlight.html',label:'Spotlight',roles:["agent","admin","qc"]},
 notifications:{path:'/notifications.html',label:'Notifications',roles:["agent","admin","qc"]},
 identity:{path:'/identity.html',label:'Account security',roles:["agent","admin","qc"]},
 organization:{path:'/organization-studio.html',label:'Organization Studio',roles:["admin"]},
 automate:{module:'todo',path:'/automate.html',label:'Automate',roles:["admin"]},
 builder:{module:'workflow_builder',path:'/workflow-builder.html',label:'Workflow Studio',roles:["admin"]},
 clients:{module:'clover_crm',path:'/client-access.html',label:'Client Space',roles:["admin"]},
 callops:{module:'clover_crm',path:'/call-operations.html',label:'Live call operations',roles:["admin"]},
 staff:{module:'staff_accounts',path:'/staff.html',label:'Staff accounts',roles:["admin"]},
 modules:{path:'/subscription.html',label:'My modules',roles:["admin"]}
});
function destination(key,role){return typeof key==='string'&&Object.hasOwn(DESTINATIONS,key)&&DESTINATIONS[key].roles.includes(role)?DESTINATIONS[key].path:null;}
function availableDestinations(role,modules){return Object.keys(DESTINATIONS).filter(key=>destination(key,role)&&(!DESTINATIONS[key].module||modules?.[DESTINATIONS[key].module]===true));}
function confirmedDestinations(role,paths){const set=new Set(Array.isArray(paths)?paths.filter(x=>typeof x==='string'):[]);return Object.keys(DESTINATIONS).filter(key=>destination(key,role)&&(key==='home'||set.has(DESTINATIONS[key].path.slice(1))));}
function routeKey(path){return Object.keys(DESTINATIONS).find(key=>DESTINATIONS[key].path===path)||(path==='/index.html'?'home':null);}
function launchGroups(role,paths,pinned,recent){const allowed=new Set(confirmedDestinations(role,paths)),fixed=new Set(['home','crm','flow','shifts','callops']),eligible=k=>typeof k==='string'&&allowed.has(k)&&!fixed.has(k),unique=(items,limit)=>[...new Set((Array.isArray(items)?items:[]).filter(eligible))].slice(0,limit);const pins=unique((Array.isArray(pinned)?pinned:[]).map(h=>typeof h==='string'&&/^[a-z][a-z0-9-]*\.html$/.test(h)?routeKey('/'+h):null),12),recents=unique(recent,5).filter(k=>!pins.includes(k)),other=[...allowed].filter(k=>eligible(k)&&!pins.includes(k)&&!recents.includes(k));return {pinned:pins,recent:recents,other};}
function recordRecent(recent,key,role,paths){const allowed=new Set(confirmedDestinations(role,paths));return [...new Set([key,...(Array.isArray(recent)?recent:[])].filter(k=>typeof k==='string'&&allowed.has(k)&&!['home','crm','flow','shifts','callops'].includes(k)))].slice(0,5);}
function panelState(state){return ['idle','loading','ready','offline','failed','stopped'].includes(state)?state:'idle';}
function windowPlacement(value,areas){const rect=floatingRect(value?.bounds);if(!rect||!Array.isArray(areas)||!areas.length)return null;const area=areas.find(a=>rect.x<a.x+a.width&&rect.x+rect.width>a.x&&rect.y<a.y+a.height&&rect.y+rect.height>a.y)||areas[0];const width=Math.min(area.width,Math.max(850,rect.width)),height=Math.min(area.height,Math.max(550,rect.height));return {bounds:{x:Math.max(area.x,Math.min(area.x+area.width-width,rect.x)),y:Math.max(area.y,Math.min(area.y+area.height-height,rect.y)),width,height},maximized:value.maximized===true};}
function profileKey(u){const a=String(u?.office?.id??''),b=String(u?.id??'');return /^[1-9]\d{0,15}$/.test(a)&&/^[1-9]\d{0,15}$/.test(b)&&['agent','admin','qc'].includes(u.role)?a+':'+b:null;}
// Allocate every pixel, maintain readable minimums when space permits; gaps never overlap views.
function bounds(config,w,h,top=124,gap=8){const c=normalize(config),ids=c.order.filter(k=>!c.floating[k]&&(k==='cricket'||c.visible[k])),vertical=c.axis==='rows',total=Math.max(0,(vertical?h-top:w)-gap*(ids.length-1));if(!ids.length)return {};const min=vertical?140:ids.length===3?220:280;const base=Math.min(min,Math.floor(total/ids.length));const extra=total-base*ids.length,sum=ids.reduce((n,k)=>n+c.weights[k],0);let start=vertical?top:0,used=0;const result={};ids.forEach((k,i)=>{const size=i===ids.length-1?total-used:base+Math.floor(extra*c.weights[k]/sum);result[k]=vertical?{x:0,y:start,width:w,height:size}:{x:start,y:top,width:size,height:Math.max(0,h-top)};used+=size;start+=size+gap;});return result;}
function themeCSS(theme,page){const p=PALETTES[theme]||PALETTES.midnight;if(page==='/flow.html'){return `:root{color-scheme:${p.light?'light':'dark'};--bg:${p.bg};--panel:${p.panel};--bar:${p.bar};--border:${p.border};--ink:${p.ink};--muted:${p.muted};--purple:${p.accent}}body .top,body th,body tr:hover td{background:${p.bar};color:${p.ink}}body td,body th{border-color:${p.border}}body button:not(.green):not(.red):not(.orange):not(.purple),body a.callbtn:not(.green),body #next-card{background:${p.button};color:${p.ink};border-color:${p.border}}body input:not([type=checkbox]),body select,body textarea,body .tabbody pre{background:${p.input};color:${p.ink};border-color:${p.border}}body label,body .top a,body .sessionbar b{color:${p.ink}}body a,body .top a.active,body .tabs button.on,body .progress-label,body .subbar #counts{color:${p.accent}}body .company,body .avatar{background:${p.button};color:${p.accent}}body tr.selected td,body .quick-outcomes button.chosen{background:${p.button};color:${p.accent}}body .pill{color:${p.accent};border-color:${p.border}}body .pill[data-state=connected],body .pill[data-state=completed],body .yes{color:${p.light?'#12643a':'#65e49c'}}body .priority-cooldown,body .tablewrap td.priority-cooldown{color:${p.light?'#925800':'#edbf77'};background:transparent}body .priority-high,body #queue-live{color:${p.light?'#12643a':'#6fe4a0'}}body .priority-retry{color:${p.accent}}body #message{color:${p.light?'#884800':'#ffcc8d'}}body .no,body .muted,body .priority-invalid{color:${p.muted}}body .recovery{border-color:${p.border}}`;}
 if(page==='/crm.html')return `:root{--crm-forest:${p.crm};--crm-ink:#233043;--crm-line:#d3dce7}body{background:#f0f4f8}body .crm-notice,body .crm-phone-tracker,body .crm-record:hover,body .crm-table th{background:#eaf0f7}body .crm-sub,body .crm-record small,body .crm-metric small{color:#52637a}body .crm-main input,body .crm-main select,body .crm-main textarea,body .crm-main button{border-color:#c8d4e2}body .crm-main .primary,body .crm-tabs [aria-current=page],body .crm-channel-tabs button[aria-pressed=true]{background:${p.crm};border-color:${p.crm};color:white}body .crm-bar-fill,body .crm-avatar{background:${p.crm}}`;
 return '';}
function focusedAgent(role,paths){return role==='agent'&&confirmedDestinations(role,paths).includes('flow');}
function profileLayout(saved,focused){const c=normalize(saved);if(!focused)return c;const d=normalize();const legacy=!Object.keys(c.floating).length&&c.axis===d.axis&&JSON.stringify(c.order)===JSON.stringify(d.order)&&JSON.stringify(c.weights)===JSON.stringify(d.weights)&&c.visible.quo===d.visible.quo&&c.visible.research===d.visible.research&&c.autoResearch===d.autoResearch;return (!saved||legacy)?normalize({...c,weights:{cricket:70,research:20,quo:30},visible:{research:false,quo:true},autoResearch:false}):c;}
function chromeBounds(config,w,h,focused,open){const left=focused&&open?248:0,top=!focused&&open?264:64;const boxes=bounds(config,Math.max(0,w-left),h,top);for(const b of Object.values(boxes))b.x+=left;return boxes;}
const model={PANELS,PALETTES,DEFAULT,normalize,profileKey,bounds,focusedAgent,profileLayout,chromeBounds,themeCSS,floatingRect,DESTINATIONS,destination,availableDestinations,confirmedDestinations,routeKey,launchGroups,recordRecent,panelState,windowPlacement};
if(typeof module!=='undefined'&&module.exports)module.exports=model;else globalThis.WorkspaceModel=model;
