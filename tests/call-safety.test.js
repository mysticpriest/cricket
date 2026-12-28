'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),s=require('../call-safety');
test('strict dial checks reject impossible NANP lengths, area/exchange, extra plus, extensions, and malformed characters',()=>{
 for(const v of ['','123','+1312555010','+10125550100','+13121550100','+1312+5550100','(312) 555-0100 x2','3125550100;ext=2','+00123456789','+1 31255501000','5551234567'])assert.equal(s.number(v),'',v);
 for(const [v,expected] of [['(312) 555-0100','+13125550100'],['+1 (312) 555-0100','+13125550100'],['+44 20 7946 0123','+442079460123']])assert.equal(s.number(v),expected);
 assert.equal(require('../server/crm-phone-queue').normalize('+15551234567'),'+15551234567','historical hashes remain unchanged');
});
test('only exact current immutable destination and a fresh scoped reservation pass preparation',()=>{
 const now=Date.now(),a={phone:'+13125550100',attempt_id:'11111111-1111-4111-8111-111111111111',prepared_at:new Date(now-1000).toISOString()};
 assert.equal(s.preparation(a,'3125550100',now),'');assert.equal(s.preparation(a,'3125550101',now),'BAD_PREPARATION');assert.equal(s.preparation({...a,attempt_id:'garbage'},a.phone,now),'BAD_PREPARATION');assert.equal(s.preparation({...a,phone:'+13121550100'},a.phone,now),'BAD_PREPARATION');assert.equal(s.preparation({...a,prepared_at:new Date(now-900000).toISOString()},a.phone,now),'PREPARATION_EXPIRED');assert.equal(s.preparation({...a,prepared_at:'bad'},a.phone,now),'BAD_PREPARATION');
});
test('a repeated prepared response never confirms a call; malformed provider states cannot verify',()=>{
 const now=Date.now(),at=new Date(now).toISOString(),a={launched:true,launchedAt:now-20000,providerState:'prepared',providerSince:now-1000,lastSignalAt:now};
 assert.equal(s.attention(a,now),'NO_CALL_CONFIRMED');assert.equal(s.attention({...a,providerState:'ringing',providerSince:now-50000},now),'EXTENDED_RINGING');assert.equal(s.attention({...a,providerState:'completed',providerSince:now-16000},now),'COMPLETION_DELAY');assert.equal(s.attention({...a,verified:{id:'ACtest'}},now),'');
 assert.equal(s.validSignal({state:'prepared',prepared_at:at,provider_id:null}),true);assert.equal(s.validSignal({state:'connected',prepared_at:at,provider_id:null}),false);assert.equal(s.validSignal({state:'completed',prepared_at:at,provider_id:'ACtest'}),true);assert.equal(s.validSignal({state:'other',prepared_at:at}),false);
});
test('desktop and browser use exactly the same dial safety module and all fixed faults explain recovery',()=>{
 assert.equal(fs.readFileSync(path.join(__dirname,'../call-safety.js'),'utf8'),fs.readFileSync(path.join(__dirname,'../desktop/call-safety.js'),'utf8'));
 for(const code of ['PANEL_HIDDEN','PANEL_STOPPED','PANEL_UNRESPONSIVE','PANEL_FAILED','PANEL_LOADING','PANEL_SIGNIN','HANDOFF_TIMEOUT','UI_ERROR','TRACKING_LOST','SESSION_EXPIRED','INVALID_DESTINATION','CALL_STATE_INVALID','NETWORK_OFFLINE','NO_CALL_CONFIRMED']){const d=s.diagnosis(code);assert.ok(d?.title&&d?.fix,code);}
 assert.equal(s.diagnosis('unknown secret'),null);
});
