'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createMaintenanceServer}=require('../server/maintenance');
test('maintenance server serves 503 notice for every page and never accepts API requests',async()=>{
 const server=createMaintenanceServer();await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{
  const base='http://127.0.0.1:'+server.address().port;
  for(const path of ['/','/office.html','/flow.html']){
   const r=await fetch(base+path);
   assert.equal(r.status,503);assert.match(r.headers.get('cache-control'),/no-store/);
   assert.match(await r.text(),/temporarily unavailable/i);
  }
  const api=await fetch(base+'/api/auth/login',{method:'POST',body:'{}',headers:{'Content-Type':'application/json'}});
  assert.equal(api.status,503);assert.equal((await api.json()).maintenance,true);
  const ready=await fetch(base+'/api/ready');assert.equal(ready.status,503);assert.equal((await ready.json()).ok,false);
  const head=await fetch(base+'/',{method:'HEAD'});assert.equal(head.status,503);assert.equal(await head.text(),'');
 }finally{await new Promise(resolve=>server.close(resolve));}
});
