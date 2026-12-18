'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),{createHash}=require('node:crypto'),{source,stage}=require('../server/cloud-stage'),{seal,open}=require('../server/resource-archive');
const id='1a1c2c3d-1234-4321-abcd-123456789012',content=Buffer.from('test file'),hash=createHash('sha256').update(content).digest('hex');
const row={office_id:1,id,sha256:hash,size_bytes:content.length,content_base64:content.toString('base64')};
test('cloud stage is copy-only, scoped, non-overwriting and verifies copies on repeat',async()=>{
 const objects=new Map(),calls=[];
 const store={get:async(k)=>objects.get(k)??null,putIfAbsent:async(k,v)=>{assert.ok(!objects.has(k));objects.set(k,Buffer.from(v));calls.push(k);}};
 const first=await stage(row,store),again=await stage(row,store),other=await stage({...row,office_id:2},store);
 assert.equal(first.status,'copied_and_verified');assert.equal(again.status,'already_verified');assert.equal(calls.length,2);assert.notEqual(first.key,other.key);assert.deepEqual(row.content_base64,content.toString('base64'));
 objects.set(first.key,Buffer.from('corrupt'));await assert.rejects(()=>stage(row,store),/Destination file failed/);assert.equal(calls.length,2);
 await assert.rejects(()=>stage({...row,sha256:'0'.repeat(64)},store),/Source file failed/);
 assert.throws(()=>source({...row,office_id:'../other'}),/Invalid source/);
});
test('cloud stage fails closed on a failed copy or missing verification readback',async()=>{
 await assert.rejects(()=>stage(row,{get:async()=>null,putIfAbsent:async()=>{throw Error('write failed');}}),/write failed/);
 await assert.rejects(()=>stage(row,{get:async()=>null,putIfAbsent:async()=>{}}),/Destination file failed/);
});
test('archive is scoped, compressed, authenticated and round-trips historical records without cleartext',()=>{
 const pass='synthetic-passphrase-32-characters-long',rows=[{id,office_id:'1',channel:'call',direction:'outbound',created_at:'2026-01-01T00:00:00.000Z',notes:'SENSITIVE FIXTURE ONLY'}],input={office:1,cutoff:'2026-08-01T00:00:00.000Z',after:null,rows,more:false};
 const bytes=seal(input,pass);assert.ok(!bytes.includes(Buffer.from('SENSITIVE FIXTURE ONLY')));assert.deepEqual(open(bytes,pass).rows,rows);
 assert.throws(()=>open(bytes,pass+'x'));const corrupt=Buffer.from(bytes);corrupt[corrupt.length-1]^=1;assert.throws(()=>open(corrupt,pass));
 assert.throws(()=>seal({...input,office:2},pass),/Invalid archive scope/);
 assert.throws(()=>seal({...input,cutoff:'2025-01-01'},pass),/Invalid archive scope/);
 assert.throws(()=>seal(input,'short'),/passphrase/);
});
