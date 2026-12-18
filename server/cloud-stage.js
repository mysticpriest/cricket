'use strict';
// Copy-only staging. Source rows are never edited and no object is removed.
const {createHash}=require('node:crypto');
const MAX_FILE=1048576;
const HASH=/^[0-9a-f]{64}$/,ID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function sha(bytes){return createHash('sha256').update(bytes).digest('hex');}
function source(row){
 const office=String(row.office_id),size=Number(row.size_bytes),hash=row.sha256;
 if(!/^[1-9][0-9]*$/.test(office)||!ID.test(row.id)||!HASH.test(hash)||!Number.isSafeInteger(size)||size<0||size>MAX_FILE||typeof row.content_base64!=='string'||row.content_base64.length>Math.ceil(MAX_FILE/3)*4)throw Error('Invalid source metadata');
 const bytes=Buffer.from(row.content_base64,'base64');
 if(bytes.toString('base64')!==row.content_base64||bytes.length!==size||sha(bytes)!==hash)throw Error('Source file failed integrity verification');
 return {key:'staged/v1/office-'+office+'/'+row.id.toLowerCase()+'/'+hash,bytes,hash,size};
}
function verify(bytes,expected){if(!Buffer.isBuffer(bytes)||bytes.length!==expected.size||sha(bytes)!==expected.hash)throw Error('Destination file failed integrity verification');}
async function stage(row,store){
 const expected=source(row),old=await store.get(expected.key,MAX_FILE);
 if(old!==null){verify(old,expected);return {status:'already_verified',bytes:expected.size,key:expected.key};}
 // The implementation must not overwrite an existing object. A racing copy
 // fails safely, and rerunning will verify the destination.
 await store.putIfAbsent(expected.key,expected.bytes);
 const copied=await store.get(expected.key,MAX_FILE);
 verify(copied,expected);
 return {status:'copied_and_verified',bytes:expected.size,key:expected.key};
}
module.exports={source,stage,verify,MAX_FILE};
