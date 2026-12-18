'use strict';
// Maintenance-only operator utility. Never changes PostgreSQL or deletes an object.
const {Client}=require('pg');
const {S3Client,GetObjectCommand,PutObjectCommand}=require('@aws-sdk/client-s3');
const {stage,MAX_FILE}=require('../server/cloud-stage');
const MAX_BATCH=50,MAX_BYTES=5*1048576;
function params(argv){const office=argv.find(x=>x.startsWith('--office='))?.slice(9),copy=argv.includes('--copy'),after=argv.find(x=>x.startsWith('--after='))?.slice(8)||'';if(!/^[1-9][0-9]*$/.test(office||'')||after&&!/^[0-9a-f-]{36}$/i.test(after)||argv.some(x=>x!=='--copy'&&!x.startsWith('--office=')&&!x.startsWith('--after=')))throw Error('Use --office=ID [--after=UUID] [--copy]');return {office,copy,after};}
function connection(){const url=new URL(process.env.BACKUP_DATABASE_URL||'');if(!process.env.BACKUP_EXPECTED_HOST||url.hostname!==process.env.BACKUP_EXPECTED_HOST||!['postgresql:','postgres:'].includes(url.protocol)||!url.hostname.endsWith('.neon.tech')||url.hostname.includes('-pooler.')||decodeURIComponent(url.username)!=='cricket_backup_reader'||url.pathname!=='/neondb'||!['require','verify-ca','verify-full'].includes(url.searchParams.get('sslmode')))throw Error('Direct Neon backup reader URI required');url.searchParams.set('sslmode','verify-full');url.searchParams.delete('sslrootcert');return url.toString();}
function storage(){
 const endpoint=new URL(process.env.AWS_ENDPOINT_URL_S3||''),bucket=process.env.CRICKET_CLOUD_BUCKET;
 if(endpoint.protocol!=='https:'||!endpoint.hostname.endsWith('.neon.tech')||bucket!=='cricket-cloud'||!process.env.AWS_ACCESS_KEY_ID||!process.env.AWS_SECRET_ACCESS_KEY||!process.env.AWS_REGION)throw Error('Private Neon Cloud storage configuration required');
 const client=new S3Client({endpoint:endpoint.origin,region:process.env.AWS_REGION,forcePathStyle:true,credentials:{accessKeyId:process.env.AWS_ACCESS_KEY_ID,secretAccessKey:process.env.AWS_SECRET_ACCESS_KEY},maxAttempts:2});
 return {async get(key,max){
  try{const r=await client.send(new GetObjectCommand({Bucket:bucket,Key:key}),{abortSignal:AbortSignal.timeout(20000)});
   if(!Number.isSafeInteger(r.ContentLength)||r.ContentLength<0||r.ContentLength>max){r.Body?.destroy?.();throw Error('Invalid destination length');}
   const chunks=[];let size=0;for await(const chunk of r.Body){size+=chunk.length;if(size>max){r.Body.destroy?.();throw Error('Oversized destination');}chunks.push(Buffer.from(chunk));}return Buffer.concat(chunks);
  }catch(e){if(e?.name==='NoSuchKey'||e?.$metadata?.httpStatusCode===404)return null;throw e;}
 },async putIfAbsent(key,bytes){await client.send(new PutObjectCommand({Bucket:bucket,Key:key,Body:bytes,ContentType:'application/octet-stream',IfNoneMatch:'*'}),{abortSignal:AbortSignal.timeout(20000)});},close(){client.destroy();}};
}
async function main(){
 const {office,copy,after}=params(process.argv.slice(2));
 if(copy&&process.env.CRICKET_STAGE_CONFIRM!=='COPY_ONLY')throw Error('Set CRICKET_STAGE_CONFIRM=COPY_ONLY to copy files explicitly.');
 const db=new Client({connectionString:connection(),connectionTimeoutMillis:15000,statement_timeout:15000});
 let store,tx=false;try{await db.connect();await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');tx=true;
 const {rows}=await db.query("SELECT id,size_bytes FROM cloud_items WHERE office_id=$1 AND kind='file' AND id>$2 ORDER BY id LIMIT $3",[office,after,MAX_BATCH+1]);
 let bytes=0,verified=0,last=after;store=copy?storage():null;
 for(const row of rows.slice(0,MAX_BATCH)){const size=Number(row.size_bytes);if(!Number.isSafeInteger(size)||size<0||size>MAX_FILE)throw Error('Unexpected file size');if(bytes+size>MAX_BYTES)break;
  if(copy){const r=await db.query("SELECT id,office_id,size_bytes,sha256,content_base64 FROM cloud_items WHERE office_id=$1 AND id=$2 AND kind='file'",[office,row.id]);if(r.rows.length!==1)throw Error('Source changed');await stage(r.rows[0],store);verified++;}
  bytes+=size;last=row.id;
 }
 const remaining=rows.length>0&&last!==rows.at(-1).id;await db.query('COMMIT');tx=false;
 process.stdout.write(JSON.stringify({mode:copy?'copy_only_verified':'dry_run',office,bytes,verified,more:remaining,nextAfter:remaining?last:null})+'\n');
 }finally{if(tx)await db.query('ROLLBACK').catch(()=>{});await db.end().catch(()=>{});store?.close();}
}
if(require.main===module)main().catch(()=>{console.error('Cloud staging stopped safely. Check configuration, source integrity and storage access. PostgreSQL was not modified.');process.exitCode=1;});
module.exports={params,connection};
