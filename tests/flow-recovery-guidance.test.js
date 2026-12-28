'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../flow.js'),'utf8').split('const $=id=>document.getElementById(id)')[0];
const model=vm.runInNewContext(source+'\nflowCallView;');
test('recovery guidance never infers completion from elapsed time',()=>{const s={launched:true,launchedAt:80000,lastSignalAt:99000,providerState:'prepared',providerSince:80000};assert.match(model.guidance(s,100000)[0],/No call confirmed/);assert.equal(model.documentation(s,'Conversation',false,'',false).enabled,false);assert.match(model.guidance({...s,lastSignalAt:60000},100000)[0],/attention/);assert.equal(model.guidance({...s,verified:{duration_seconds:12}},100000),null);});
test('documentation requires verification, outcome and callback date',()=>{const s={verified:{id:'test'}};assert.equal(model.documentation(s,'',false,'',false).enabled,false);assert.equal(model.documentation(s,'Conversation',true,'',false).enabled,false);assert.equal(model.documentation(s,'Do not contact',true,'2026-12-20',false).enabled,false);assert.equal(model.documentation(s,'Conversation',true,'2026-12-20',false).enabled,true);assert.equal(model.documentation(s,'Conversation',false,'',true).enabled,false);});

test('completion lookup requires exact attempt and provider ID',()=>{const s={attempt:'mine'},calls=[{id:'old',attempt_id:'older'},{id:'correct',attempt_id:'mine'},{id:'unbound'}];assert.equal(model.matchCalls(s,calls,null).length,1);assert.equal(model.matchCalls(s,calls,null)[0].id,'correct');assert.equal(model.matchCalls(s,calls,{provider_id:'old'}).length,0);assert.equal(model.matchCalls({},calls,null).length,0);});
test('polling continues slowly after twenty minutes and backs off during outages',()=>{assert.equal(model.pollDelay({launchedAt:1000},2000,0),2500);assert.equal(model.pollDelay({launchedAt:1000},1300000,0),10000);assert.equal(model.pollDelay({launchedAt:1000,pollFailures:10},2000,0),15000);});


test('desktop diagnostic describes missing button without declaring a call complete or offering automatic redial',()=>{const d=model.handoff('button-missing');assert.equal(d.code,'DESKTOP_BUTTON_MISSING');assert.match(d.fix,/no call is active/);assert.equal(model.handoff('arbitrary untrusted string'),null);assert.equal(model.documentation({launched:true,handoff:d},'Conversation',false,'',false).enabled,false);});

test('repeated prepared polling and native handoff errors explicitly block instead of pretending to dial',()=>{
 const now=100000,s={launched:true,launchedAt:80000,providerState:'prepared',providerSince:80000,lastSignalAt:99000};
 assert.equal(model.view(s,now).stage,'blocked');assert.equal(model.view(s,now).elapsed,0);
 const rejected={...s,launchedAt:99000,handoff:model.handoff('destination-rejected')};assert.equal(model.view(rejected,now).stage,'blocked');assert.equal(model.documentation(rejected,'Conversation',false,'',false).enabled,false);
 assert.equal(model.view({...s,providerState:'ringing',providerSince:50000},now).stage,'stale');
});
