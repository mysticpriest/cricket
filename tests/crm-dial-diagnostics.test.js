'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),{DatabaseSync}=require('node:sqlite'),crm=require('../server/clover-crm'),quo=require('../server/crm-quo'),diag=require('../server/crm-dial-diagnostics'),queue=require('../server/crm-phone-queue');
function fixture(t,status=200){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());db.exec("PRAGMA foreign_keys=ON;CREATE TABLE offices(id INTEGER PRIMARY KEY,slug TEXT,active INTEGER);CREATE TABLE users(id INTEGER PRIMARY KEY,office_id INTEGER,display_name TEXT,role TEXT);INSERT INTO offices VALUES(1,'test',1),(2,'other',1);INSERT INTO users VALUES(1,1,'Agent','agent'),(2,2,'Other','admin'),(3,1,'Unmapped','agent');");crm.setup(db);
 const user={id:1,email:'a@example.test',role:'agent',office:{id:1}},outside={id:2,email:'a@example.test',role:'admin',office:{id:2}},unmapped={id:3,email:'unmapped@example.test',role:'agent',office:{id:1}};
 let requests=0;const q=quo.integration({env:{CRICKET_QUO_API_KEY:'PRIVATE_TEST_KEY',CRICKET_QUO_OFFICE_SLUG:'test'},fetchImpl:async(u,options)=>{requests++;assert.equal(options.method,'GET');assert.ok(u.pathname.endsWith('/phone-numbers'));if(status===0)throw Error('PRIVATE_PROVIDER_ERROR');if(status!==200)return {ok:false,status};return {ok:true,json:async()=>({data:[{id:'PNtest',name:'Line',number:'+13125550199',users:[{id:'USone',email:user.email}]}]})};}});
 const req=async(path,method='GET',body={},who=user)=>{const url=new URL('https://test.local/api/crm/'+path),args={p:url.pathname,url,req:{method},res:{},user:who,office:who.office.id,db,send:(_,status,data)=>data,readBody:async()=>body,audit:()=>{throw Error('diagnostics must not write audit records');}};if(path.startsWith('quo/'))return q.route(args);return crm.route({...args,audit:()=>{}});};
 return {db,req,user,outside,unmapped,requests:()=>requests};
}
test('server diagnosis checks eligibility and line assignment without reserving a call or exposing contact identity',async t=>{
 const {db,req,user,outside,unmapped,requests}=fixture(t);
 const lead=(await req('leads','POST',{company:'PRIVATE_CUSTOMER',contact:'PRIVATE_CONTACT',phone:'3125550100',stage:'New'})).lead;
 const path='quo/diagnostics?lead='+lead.id+'&line=PNtest';
 const good=await req(path);assert.equal(good.checks[0].code,'CHECK_OK');assert.equal(good.scope,'server_only');assert.equal(good.phone_status.lines.length,1);assert.equal(requests(),1);
 const raw=JSON.stringify(good.checks);for(const v of [lead.id,lead.company,lead.contact,lead.phone,'PRIVATE_TEST_KEY',user.email])assert.ok(!raw.includes(v));
 assert.equal(db.prepare('SELECT count(*) AS n FROM crm_quo_attempts').get().n,0);
 assert.equal((await req('quo/diagnostics','GET',{},unmapped)).checks[0].code,'NO_LINE');
 assert.equal((await req(path,'GET',{},outside)).checks[0].code,'QUO_DISABLED');
 const missing=await req('quo/diagnostics?lead=00000000-0000-0000-0000-000000000000');assert.ok(missing.checks.some(x=>x.code==='PROSPECT_CHANGED'));
 const changed=await req('quo/diagnostics?line=PNother');assert.ok(changed.checks.some(x=>x.code==='LINE_CHANGED'));
 queue.suppress(db,1,lead.phone);const blocked=await req(path);assert.ok(blocked.checks.some(x=>x.code==='SUPPRESSED'));assert.equal(db.prepare('SELECT count(*) AS n FROM crm_quo_attempts').get().n,0);
 const clock=await req(path+'&smart=1');assert.ok(clock.checks.some(x=>x.code==='NO_SHIFT'));
});
test('current own preparation is recognized, while a different attempt is blocked',async t=>{
 const {db,req}=fixture(t),l=(await req('leads','POST',{company:'Test',phone:'3125550100',stage:'New'})).lead;
 const prep=await req('quo/leads/'+l.id+'/dial','POST',{line_id:'PNtest'});
 assert.ok((await req('quo/diagnostics?lead='+l.id+'&line=PNtest')).checks.some(x=>x.code==='RESERVED'));
 assert.ok((await req('quo/diagnostics?lead='+l.id+'&line=PNtest&attempt='+prep.attempt_id)).checks.every(x=>x.code!=='RESERVED'));
 assert.equal(db.prepare('SELECT count(*) AS n FROM crm_quo_attempts').get().n,1);
});
for(const [status,code] of [[0,'QUO_UNREACHABLE'],[401,'QUO_AUTH'],[403,'QUO_AUTH'],[429,'QUO_RATE_LIMIT'],[503,'QUO_API_ERROR']]){
 test('Quo error '+status+' produces actionable '+code,async t=>{const {req}=fixture(t,status);const result=await req('quo/diagnostics');assert.equal(result.checks[0].code,code);assert.equal(result.phone_status,null);assert.ok(!JSON.stringify(result).includes('PRIVATE_'));await assert.rejects(()=>req('quo/status'),e=>e.dialCode===code);});
}
test('internal errors never serialize private messages or DB details',()=>{const a=diag.fromError(Object.assign(Error('secret DB error'),{code:'53000'}));assert.equal(a.code,'CRICKET_CAPACITY');assert.equal(diag.fromError(Error('PRIVATE_DATA')).code,'CRICKET_SERVER');assert.ok(!JSON.stringify(a).includes('secret'));assert.equal(diag.fromError(Object.assign(Error('Number is on cooldown until 2030-01-01'),{status:409})).code,'COOLDOWN');});
