'use strict';
// Encrypted, bounded, read-only historical export. Not a complete database backup.
const {Client}=require('pg'),{writeFileSync,readFileSync}=require('node:fs');
const {seal,open,MAX_ROWS,MAX_PLAIN}=require('../server/resource-archive');
const {connection}=require('./stage-cloud-storage');
async function main(){
 const args=process.argv.slice(2),get=k=>args.find(x=>x.startsWith('--'+k+'='))?.slice(k.length+3),pass=process.env.CRICKET_ARCHIVE_PASSPHRASE,out=get('out');
 if(!out||typeof pass!=='string'||pass.length<32)throw Error('Set output path and archive passphrase');
 if(get('decrypt')){const value=open(readFileSync(get('decrypt')),pass);writeFileSync(out,JSON.stringify(value,null,2),{mode:0o600,flag:'wx'});console.log('Archive verified and decrypted to requested private file.');return;}
 const office=get('office'),before=get('before'),cursorTime=get('after-time')||'',cursorId=get('after-id')||'';
 if(!/^[1-9][0-9]*$/.test(office||'')||!/^\d{4}-\d{2}-\d{2}$/.test(before||'')||!Number.isFinite(Date.parse(before))||new Date(before).toISOString().slice(0,10)!==before||Date.parse(before)>Date.now()-30*86400000||Boolean(cursorTime)!==Boolean(cursorId)||cursorTime&&!Number.isFinite(Date.parse(cursorTime))||cursorId&&!/^[0-9a-f-]{36}$/i.test(cursorId))throw Error('Specify office, cutoff at least 30 days ago, and optional cursor');
 const cutoff=before+'T00:00:00.000Z',db=new Client({connectionString:connection(),connectionTimeoutMillis:15000,statement_timeout:15000});let inTx=false;
 try{await db.connect();await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');inTx=true;
  const {rows:meta}=await db.query("SELECT id,created_at,octet_length(row_to_json(a)::text) AS bytes FROM clover_crm_activity a WHERE office_id=$1 AND channel='call' AND direction='outbound' AND created_at<$2 AND (created_at>$3 OR (created_at=$3 AND id>$4)) ORDER BY created_at,id LIMIT $5",[office,cutoff,cursorTime,cursorId,MAX_ROWS+1]);
  const selected=[];let count=0;for(const m of meta.slice(0,MAX_ROWS)){if(count+Number(m.bytes)>MAX_PLAIN/2)break;count+=Number(m.bytes);selected.push(m.id);}
  if(meta.length&&!selected.length)throw Error('Single record exceeds archive safety cap');
  const rows=selected.length?(await db.query('SELECT * FROM clover_crm_activity WHERE office_id=$1 AND id=ANY($2::text[]) ORDER BY created_at,id',[office,selected])).rows:[];
  if(rows.length!==selected.length)throw Error('Source archive scope changed');
  const last=rows.at(-1),more=meta.length>selected.length,archive=seal({office,cutoff,after:{time:cursorTime,id:cursorId},rows,more},pass);
  if(open(archive,pass).rows.length!==rows.length)throw Error('Archive self-check failed');
  await db.query('COMMIT');inTx=false;writeFileSync(out,archive,{mode:0o600,flag:'wx'});
  console.log(JSON.stringify({encrypted:true,rows:rows.length,bytes:archive.length,more,next:more?{time:last.created_at,id:last.id}:null,sourceRowsRemoved:0}));
 }finally{if(inTx)await db.query('ROLLBACK').catch(()=>{});await db.end().catch(()=>{});}
}
if(require.main===module)main().catch(()=>{console.error('Archive stopped safely. Validate input, read-only credentials and output path. No source rows removed.');process.exitCode=1;});
