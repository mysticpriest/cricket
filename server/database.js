'use strict';
const {Worker,MessageChannel,receiveMessageOnPort}=require('node:worker_threads');
const path=require('node:path');
const {performance}=require('node:perf_hooks');
const {translate}=require('./postgres-sql');
const resourceCache=require('./resource-cache');
// Transitional single-process adapter. The worker performs async network I/O,
// but the existing application API is synchronous. Do not use for high traffic.
class PostgresDatabase {
 constructor(url){
  const parsed=new URL(url);
  if(!['postgres:','postgresql:'].includes(parsed.protocol))throw Error('Invalid DATABASE_URL');
  if(parsed.hostname.endsWith('.neon.tech')&&parsed.hostname.includes('-pooler.'))throw Error('Use Neon direct connection (disable pooling in Connect)');
  const {port1,port2}=new MessageChannel();
  this.port=port1;this.closed=false;this.stats={operations:0,failed:0,slow:0,totalMs:0,maxMs:0,resultBytes:0,readRows:0,schemaHits:0};this.revisions=new Map();this.schemaRevision=0;this.schemaCache=new Map();this.inTransaction=false;
  this.worker=new Worker(path.join(__dirname,'postgres-worker.js'),{workerData:{url,port:port2},transferList:[port2]});
  this.worker.on('error',()=>{console.error('PostgreSQL worker stopped');process.exit(1);});
  this.worker.on('exit',code=>{if(!this.closed){console.error('PostgreSQL worker exited');process.exit(1);}});
  try{this.call({mode:'ping'});}catch(e){this.closed=true;this.worker.terminate();this.port.close();throw e;}
 }
 call(msg){
  const started=performance.now();this.stats.operations++;
  try{const value=this.exchange(msg);if(msg.mode==='get'||msg.mode==='all'){this.stats.resultBytes+=Buffer.byteLength(JSON.stringify(value)??'');this.stats.readRows+=msg.mode==='all'?value.length:(value?1:0);}return value;}catch(e){this.stats.failed++;throw e;}finally{const ms=performance.now()-started;this.stats.totalMs+=ms;this.stats.maxMs=Math.max(this.stats.maxMs,ms);if(ms>=250)this.stats.slow++;}
 }
 diagnostics(){const s=this.stats;return {engine:'postgresql',adapter:'synchronous_worker',operations:s.operations,failed:s.failed,slow250Ms:s.slow,averageOperationMs:s.operations?Math.round(s.totalMs/s.operations*10)/10:null,maxOperationMs:Math.round(s.maxMs*10)/10,estimatedReadResultBytes:s.resultBytes,readRows:s.readRows,schemaCacheHits:s.schemaHits,...resourceCache.stats(this)};}
 exchange(msg){
  if(this.closed)throw Error('Database closed');
  const signal=new SharedArrayBuffer(4),flag=new Int32Array(signal);
  this.port.postMessage({...msg,signal});
  if(Atomics.wait(flag,0,0,msg.mode==='close'?3000:35000)==='timed-out'){console.error('Database operation timed out; terminating to avoid ambiguous writes');process.exit(1);}
  const packet=receiveMessageOnPort(this.port)?.message;
  if(!packet||packet.fatal){console.error('Database connection interrupted; terminating without retry');process.exit(1);}
  if(!packet.ok)throw Object.assign(Error(packet.message),{code:packet.code});
  return packet.value;
 }
 readRevision(deps){if(this.inTransaction)return null;return JSON.stringify([this.schemaRevision,...deps.map(t=>this.revisions.get(t)||0)]);}
 statement(sql,mode,args){
  const q=translate(sql,mode);
  if(args.length!==q.params)throw Error('Incorrect number of SQL parameters');
  if(q.skip)return;
  const raw=String(sql).trim(),schema=raw.match(/^PRAGMA table_info\(([a-z_][a-z_0-9]*)\)$/i);
  const schemaKey=schema?.[1].toLowerCase();
  if(schemaKey&&mode==='all'&&!this.inTransaction&&this.schemaCache.has(schemaKey)){this.stats.schemaHits++;return this.schemaCache.get(schemaKey).map(c=>({...c}));}
  const value=this.call({mode,sql:q.sql,params:q.values||args,returnsId:q.returnsId});
  if(schemaKey&&mode==='all'&&!this.inTransaction&&this.schemaCache.size<256)this.schemaCache.set(schemaKey,value.map(c=>({...c})));
  if(/^BEGIN\b/i.test(raw))this.inTransaction=true;
  else if(/^(COMMIT|ROLLBACK)\b/i.test(raw))this.inTransaction=false;
  else if(mode==='exec'||mode==='run'&&value?.changes){
   const table=raw.match(/^(?:INSERT(?:\s+OR\s+IGNORE)?\s+INTO|UPDATE|DELETE\s+FROM)\s+([a-z_][a-z_0-9]*)\b/i)?.[1]?.toLowerCase();
   if(table&&mode==='run')this.revisions.set(table,(this.revisions.get(table)||0)+1);
   else {this.schemaRevision++;this.schemaCache.clear();}
  }
  return value;
 }
 exec(sql){return this.statement(sql,'exec',[]);}
 prepare(sql){return {get:(...args)=>this.statement(sql,'get',args),all:(...args)=>this.statement(sql,'all',args),run:(...args)=>this.statement(sql,'run',args)};}
 close(){if(!this.closed){try{this.call({mode:'close'});}finally{this.closed=true;this.port.close();this.worker.terminate();}}}
}
function openDatabase(filename){if(process.env.DATABASE_URL)return new PostgresDatabase(process.env.DATABASE_URL);return new (require('node:sqlite').DatabaseSync)(filename);}
module.exports={openDatabase,PostgresDatabase};

