'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const context={window:{},TextDecoder};vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../crm-import.js'),'utf8'),context);
test('preflight reports repeated contact identifiers and opt-outs without changing rows',()=>{
 const rows=[{company:'A',phone:'(312) 555-0100',email:'a@example.test'},{company:'B',phone:'+1 312 555 0100',disposition:'Do not contact'},{company:'C',email:'A@EXAMPLE.TEST'},{company:'',phone:''}];
 const before=JSON.stringify(rows),q=context.window.CricketImport.quality(rows);
 assert.equal(q.rows,4);assert.equal(q.repeated,2);assert.equal(q.missingPhone,2);assert.equal(q.missingCompany,1);assert.equal(q.restricted,1);assert.equal(JSON.stringify(rows),before);
});
