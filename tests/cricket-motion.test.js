'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8');
const {decorateInterface}=require('../server/response-safety');
function setup(reduced=false){
 const element=()=>({hidden:false,inert:false,dataset:{},style:{setProperty(k,v){this[k]=v;},removeProperty(k){delete this[k];}},attrs:{},children:[],animations:[],classList:{add(){},remove(){}},
  setAttribute(k,v){this.attrs[k]=v;},removeAttribute(k){delete this.attrs[k];},getAttribute(k){return this.attrs[k];},append(...c){c.forEach(n=>{n.parent=this;this.children.push(n);});},prepend(n){n.parent=this;this.children.unshift(n);},remove(){this.parent.children=this.parent.children.filter(n=>n!==this);},get childElementCount(){return this.children.length;},
  querySelector(s){return s.includes('skeleton')?this.children.find(n=>n.className==='crk-motion-skeleton'):null;},querySelectorAll(s){return s.includes('crm-table-scroll')?[]:this.children;},replaceChildren(...n){this.children=n;},getBoundingClientRect(){return {left:0,top:0,width:100,height:100};},
  animate(frames,opts){let resolve,reject;const a={frames,opts,finished:new Promise((rs,rj)=>{resolve=rs;reject=rj;}),finish:resolve,cancel:reject};this.animations.push(a);return a;},
  scrollTop:0,scrollLeft:0,clientHeight:50,scrollHeight:500,clientWidth:100,scrollWidth:100,isConnected:true,addEventListener(){},focus(){},offsetWidth:120});
 const document={readyState:'loading',body:element(),addEventListener(){},createElement:element};
 const window={matchMedia:q=>({matches:q.includes('reduced-motion')&&reduced}),scrollX:0,scrollY:0,scrollTo(){},confirm:()=>false};
 const context={document,window,performance:{now:()=>0},requestAnimationFrame:()=>1,cancelAnimationFrame(){},console};
 vm.runInNewContext(read('cricket-motion.js'),context);
 return {M:window.CricketMotion,element,document,window};
}
test('decorator installs local enhancement before deferred scripts, CSS after app styles and no duplicate injection',()=>{
 const h='<html><head><script defer src="/crm.js"></script></head><body></body></html>';const d=decorateInterface(h);
 assert.ok(d.indexOf('/cricket-motion.js')<d.indexOf('/crm.js'));assert.match(d,/cricket-motion\.css\?v=1/);assert.equal(decorateInterface(d),d);
 assert.equal(decorateInterface('<head><meta http-equiv="refresh" content="0"></head><body></body>'),'<head><meta http-equiv="refresh" content="0"></head><body></body>');
});
test('menu entrances use 250ms/.95, exits 120ms and immediately become inert',async()=>{
 const {M,element}=setup(),panel=element(),trigger=element();panel.hidden=true;
 M.menu(panel,trigger,true);assert.equal(panel.hidden,false);assert.equal(panel.inert,false);assert.equal(panel.animations.at(-1).opts.duration,250);assert.equal(panel.animations[0].frames[0].scale,'.95');
 M.menu(panel,trigger,false);assert.equal(panel.inert,true);const exit=panel.animations.at(-1);assert.equal(exit.opts.duration,120);
 M.menu(panel,trigger,true);assert.equal(panel.hidden,false);assert.equal(panel.inert,false);exit.finish();await Promise.resolve();assert.equal(panel.hidden,false);
 M.menu(panel,trigger,false);panel.animations.at(-1).finish();await Promise.resolve();assert.equal(panel.hidden,true);
});
test('reduced motion executes menu state change immediately without animations',()=>{
 const {M,element}=setup(true),panel=element(),trigger=element();panel.hidden=true;M.menu(panel,trigger,true);assert.equal(panel.hidden,false);M.menu(panel,trigger,false);assert.equal(panel.hidden,true);assert.equal(panel.animations.length,0);
});
test('stagger is bounded, 25ms and never repeats on the same view key',()=>{
 const {M,element}=setup(),h=element();for(let i=0;i<20;i++)h.append(element());M.list(h,'view');assert.deepEqual(h.children.map(x=>x.animations[0]?.opts.delay??null),[0,25,50,75,100,125,150,...Array(13).fill(null)]);
 M.list(h,'view');assert.equal(h.children[0].animations.length,1);
});
test('skeleton appears only for empty content, removes itself and clears aria-busy',()=>{
 const {M,element}=setup(),h=element();M.skeleton(h,true);assert.equal(h.getAttribute('aria-busy'),'true');assert.equal(h.children[0].children.length,3);M.skeleton(h,false);assert.equal(h.childElementCount,0);assert.equal(h.getAttribute('aria-busy'),undefined);
 h.append(element());M.skeleton(h,true);assert.equal(h.childElementCount,1);M.skeleton(h,false);assert.equal(h.childElementCount,1);
});
test('busy progress maintains hitbox and restores previous inline sizing',()=>{
 const {M,element}=setup(),b=element();b.style.minInlineSize='95px';M.busy(b,true);assert.equal(b.style.minInlineSize,'120px');assert.equal(b.dataset.crkBusy,'true');M.busy(b,false);assert.equal(b.style.minInlineSize,'95px');assert.equal(b.dataset.crkBusy,'false');
});
test('scroll position stays intact during replacement',()=>{
 const {M,element}=setup(),h=element();h.scrollTop=123;h.scrollLeft=17;h.replaceChildren=function(...n){this.children=n;this.scrollTop=0;this.scrollLeft=0;};M.replace(h,element());assert.equal(h.scrollTop,123);assert.equal(h.scrollLeft,17);
});
test('cloud hold confirmation keeps the existing server mutation behind a confirmed decision',()=>{
 const cloud=read('cloud.js');assert.match(cloud,/await window\.CricketMotion\.confirmDestructive\(warning\)/);assert.match(cloud,/if\(ok&&selected\?\.id===x\.id&&!busy&&\$\('item-dialog'\)\.open\)return modify\(x,'purge'\)/);
 const motion=read('cricket-motion.js');assert.match(motion,/pointerup','pointercancel','lostpointercapture','blur/);assert.match(motion,/input\.value\.trim\(\)===word/);assert.match(motion,/e\.preventDefault\(\);finish\(false\)/);assert.doesNotMatch(motion,/\bfetch\s*\(|localStorage|sessionStorage/);
});
test('critical workflow code is not attached to presentation hooks',()=>{
 assert.doesNotMatch(read('cricket-motion.js'),/\/api\/|location\.reload|document\.cookie/);
 const css=read('cricket-motion.css');assert.match(css,/prefers-reduced-motion/);assert.match(css,/forced-colors/);assert.match(css,/--crk-menu:250ms/);assert.match(css,/--crk-exit:120ms/);
});
