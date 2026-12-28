'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),{inspectCall,submitScript}=require('./dial-submit');
const target='+13125550100',line='+13125550199';
function fixture({destination=target,caller=line,buttons=1,dialog=true,disabled=false,active=false,obstructed=false,otherLine=false,select=false}={}){const e=(text,attrs={})=>({textContent:text,getAttribute:k=>attrs[k]||null,getBoundingClientRect:()=>({left:10,top:20,width:100,height:20}),closest:()=>null,contains:()=>false});const field={...e('',{'aria-label':'Phone number'}),type:'tel',value:destination};const callerControl=select?{...e('All numbers '+line),tagName:'SELECT',selectedOptions:[e('Selected '+caller)]}:e('Calling from '+caller+(otherLine?' +13125550999':''));const btns=Array.from({length:buttons},()=>({...e('Call'),disabled}));const root={...e('New call'),querySelectorAll:s=>s==='input'?[field]:s.includes('select')?[callerControl]:btns};const doc={querySelectorAll:s=>s==='button,[role="button"]'?(active?[e('Hang up')]:btns):dialog?[root]:[],elementFromPoint:()=>obstructed?{}:btns[0]};return {doc,win:{innerWidth:1000,innerHeight:800,getComputedStyle:()=>({visibility:'visible',display:'block'})}};}
test('only exact destination and selected caller ID produce verified pointer coordinates',()=>{const f=fixture();assert.equal(inspectCall(f.doc,f.win,target,line,false).state,'verified');assert.deepEqual(inspectCall(f.doc,f.win,target,line,true),{state:'verified-pointer',x:60,y:30});});
test('wrong number, wrong line, ambiguity, active call and overlay stop submission',()=>{for(const spec of [{destination:'+13125550101'},{caller:'+13125550198'},{buttons:2},{disabled:true},{dialog:false},{active:true},{obstructed:true},{otherLine:true},{select:true,caller:'+13125550198'}]){const f=fixture(spec);assert.notEqual(inspectCall(f.doc,f.win,target,line,true).state,'verified-pointer');}});
test('generated script compiles without dependencies',()=>assert.doesNotThrow(()=>new Function('document','window','return '+submitScript(target,line,true))));


test('missing or disabled Quo Call button has a specific fix and never submits',()=>{
 const {handoffMessage}=require('./dial-submit');for(const [spec,code] of [[{buttons:0},'button-missing'],[{disabled:true},'button-disabled'],[{buttons:2},'button-ambiguous']]){const f=fixture(spec);assert.equal(inspectCall(f.doc,f.win,target,line,true).state,code);assert.match(handoffMessage(code),/Quo/);}
});
test('invalid destination format and explicit Quo input validation never generate click coordinates',()=>{
 const f=fixture();assert.equal(inspectCall(f.doc,f.win,'+13121550100',line,true).state,'invalid-destination');
 const g=fixture(),root=g.doc.querySelectorAll('[role="dialog"]')[0],field=root.querySelectorAll('input')[0],prior=field.getAttribute;field.getAttribute=k=>k==='aria-invalid'?'true':prior(k);
 assert.equal(inspectCall(g.doc,g.win,target,line,true).state,'destination-rejected');
});
