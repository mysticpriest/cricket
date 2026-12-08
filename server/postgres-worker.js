'use strict';
const {workerData}=require('node:worker_threads');
const {Client,types}=require('pg');
const port=workerData.port;
// SQLite returned JS numbers for integer identifiers, epoch timestamps and counts.
const safeNumber=value=>{const n=Number(value);if(!Number.isSafeInteger(n))throw Error('Database integer exceeds safe JS range');return n;};
types.setTypeParser(20,safeNumber);types.setTypeParser(1700,safeNumber);
let client=null,broken=false,inTransaction=false;
const url=new URL(workerData.url);
if(!['postgresql:','postgres:'].includes(url.protocol))throw Error('DATABASE_URL must be a PostgreSQL URL');
const neon=url.hostname.endsWith('.neon.tech');
if(neon&&url.hostname.includes('-pooler.'))throw Error('Use a direct Neon connection (turn off connection pooling in Connect)');
if(neon){
 // Enforce trusted certificate and hostname verification; pg uses TLS defaults.
 url.searchParams.set('sslmode','verify-full');
 url.searchParams.delete('channel_binding');
}
async function connect(){
 if(client&&!broken)return client;
 if(inTransaction)throw Object.assign(Error('Database connection lost during transaction'),{fatal:true});
 if(client)await client.end().catch(()=>{});
 const next=new Client({connectionString:url.toString(),connectionTimeoutMillis:12000,query_timeout:20000,statement_timeout:18000,enableChannelBinding:neon,keepAlive:true});
 broken=false;client=next;
 next.on('error',()=>{if(client===next)broken=true;});
 next.on('end',()=>{if(client===next)broken=true;});
 try{await next.connect();}catch(e){broken=true;throw e;}
 return next;
}
async function handle(msg){
 if(msg.mode==='close'){if(client)await client.end();return null;}
 const c=await connect();
 if(msg.mode==='ping'){await c.query('SELECT 1');return null;}
 const starting=/^BEGIN\b/i.test(msg.sql),ending=/^(COMMIT|ROLLBACK)\b/i.test(msg.sql);
 if(starting)inTransaction=true;
 try{
  const r=await c.query(msg.sql,msg.params);
  if(ending)inTransaction=false;
  if(msg.mode==='run')return {changes:r.rowCount||0,lastInsertRowid:msg.returnsId?(r.rows[0]?.id||0):0};
  if(msg.mode==='get')return r.rows[0];
  if(msg.mode==='all')return r.rows;
  return null;
 }catch(e){
  // Never retry a write after an ambiguous network failure.
  // SQLSTATE 57014 means PostgreSQL confirmed cancellation; a client-side timeout is ambiguous.
  if(broken||(/^08/.test(e.code||''))||(['ECONNRESET','EPIPE','ETIMEDOUT','ECONNABORTED','ENOTCONN'].includes(e.code))||(!e.code&&/timeout|connection terminated/i.test(e.message||'')))e.fatal=true;
  // BEGIN plus advisory lock is a multi-statement operation; a failed lock can leave an aborted transaction.
  if(starting&&!e.fatal){try{await c.query('ROLLBACK');inTransaction=false;}catch{e.fatal=true;}}
  if(ending)e.fatal=true;
  throw e;
 }
}
port.on('message',async msg=>{
 let result;
 try{result={ok:true,value:await handle(msg)};}
 catch(e){result={ok:false,code:e.code||'',fatal:Boolean(e.fatal),message:'PostgreSQL operation failed'+(e.code?' ('+e.code+')':'')};}
 // Send result before notifying the blocked caller; no SQL/credentials in errors.
 port.postMessage(result);
 const flag=new Int32Array(msg.signal);Atomics.store(flag,0,1);Atomics.notify(flag,0);
 if(msg.mode==='close')port.close();
});
