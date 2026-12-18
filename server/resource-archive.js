'use strict';
const {randomBytes,scryptSync,createCipheriv,createDecipheriv,createHash}=require('node:crypto');
const {gzipSync,gunzipSync}=require('node:zlib');
const MAGIC=Buffer.from('CRICKET-ARCHIVE-1\n'),MAX_PLAIN=8*1048576,MAX_ROWS=500;
function digest(x){return createHash('sha256').update(x).digest('hex');}
function key(pass,salt){if(typeof pass!=='string'||pass.length<32||pass.length>1024)throw Error('Archive passphrase must be 32–1024 characters');return scryptSync(pass,salt,32,{N:32768,r:8,p:1,maxmem:64*1048576});}
function seal({office,cutoff,after,rows,more},pass){
 if(!/^[1-9][0-9]*$/.test(String(office))||!Array.isArray(rows)||rows.length>MAX_ROWS||rows.some(r=>String(r.office_id)!==String(office)||r.channel!=='call'||r.direction!=='outbound'||!(r.created_at<cutoff)))throw Error('Invalid archive scope');
 const json=Buffer.from(JSON.stringify({format:'cricket-outbound-call-export-v1',office:String(office),cutoff,after,more,rows,rowsSha256:digest(JSON.stringify(rows))}));
 if(json.length>MAX_PLAIN)throw Error('Archive batch exceeds safe size');
 const salt=randomBytes(16),iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key(pass,salt),iv);cipher.setAAD(MAGIC);
 const encrypted=Buffer.concat([cipher.update(gzipSync(json)),cipher.final()]);
 return Buffer.concat([MAGIC,salt,iv,cipher.getAuthTag(),encrypted]);
}
function open(bytes,pass){
 if(!Buffer.isBuffer(bytes)||bytes.length>MAX_PLAIN+1024||bytes.length<MAGIC.length+44||!bytes.subarray(0,MAGIC.length).equals(MAGIC))throw Error('Invalid archive format');
 let off=MAGIC.length;const salt=bytes.subarray(off,off+=16),iv=bytes.subarray(off,off+=12),tag=bytes.subarray(off,off+=16);
 const decipher=createDecipheriv('aes-256-gcm',key(pass,salt),iv);decipher.setAAD(MAGIC);decipher.setAuthTag(tag);
 const json=gunzipSync(Buffer.concat([decipher.update(bytes.subarray(off)),decipher.final()]),{maxOutputLength:MAX_PLAIN}),value=JSON.parse(json);
 if(value.format!=='cricket-outbound-call-export-v1'||!Array.isArray(value.rows)||value.rows.length>MAX_ROWS||digest(JSON.stringify(value.rows))!==value.rowsSha256)throw Error('Archive integrity validation failed');return value;
}
module.exports={seal,open,MAX_ROWS,MAX_PLAIN};
