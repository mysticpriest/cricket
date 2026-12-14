'use strict';
// Read data only. No formula execution, external relationships, or uploaded workbook persistence.
(()=> {
 const MAX_FILE=3*1024*1024,MAX_XML=24*1024*1024,MAX_ROWS=5001,MAX_COLS=150;
 const dec=new TextDecoder('utf-8');
 const check=(ok,msg)=>{if(!ok)throw Error(msg);};
 function csv(text){
  text=text.replace(/^\uFEFF/,'');const delimiter=text.split(/\r?\n/,1)[0].includes('\t')?'\t':',';const rows=[];let row=[],cell='',quote=false;
  for(let i=0;i<text.length;i++){const c=text[i];if(quote){if(c==='"'){if(text[i+1]==='"'){cell+='"';i++;}else quote=false;}else cell+=c;}else if(c==='"'&&!cell)quote=true;else if(c===delimiter){row.push(cell);cell='';}else if(c==='\n'||c==='\r'){if(c==='\r'&&text[i+1]==='\n')i++;row.push(cell);if(row.some(v=>v.trim()))rows.push(row);row=[];cell='';}else cell+=c;check(row.length<MAX_COLS&&rows.length<=MAX_ROWS,'File exceeds 5,000 data rows or 150 columns');}
  check(!quote,'Unclosed CSV quotation');row.push(cell);if(row.some(v=>v.trim()))rows.push(row);check(rows.length<=MAX_ROWS&&row.length<=MAX_COLS,'File exceeds import limits');return rows;
 }
 function xml(s){check(!/<!DOCTYPE|<!ENTITY/i.test(s),'Unsupported XML declaration');const doc=new DOMParser().parseFromString(s,'application/xml');check(!doc.querySelector('parsererror'),'Invalid workbook XML');return doc;}
 const nodes=(doc,name)=>Array.from(doc.getElementsByTagNameNS('*',name));
 function zip(buffer){
  const b=new Uint8Array(buffer),d=new DataView(buffer);let end=-1;
  for(let i=b.length-22;i>=Math.max(0,b.length-65557);i--){if(d.getUint32(i,true)===0x06054b50&&i+22+d.getUint16(i+20,true)===b.length){end=i;break;}}
  check(end>=0,'Invalid XLSX archive');check(d.getUint16(end+4,true)===0&&d.getUint16(end+6,true)===0,'Multi-part ZIP not supported');
  const n=d.getUint16(end+10,true),size=d.getUint32(end+12,true),start=d.getUint32(end+16,true);check(n<=2000&&start+size<=end,'Invalid or oversized XLSX directory');let pos=start,total=0;const map=new Map();
  for(let i=0;i<n;i++){check(pos+46<=end&&d.getUint32(pos,true)===0x02014b50,'Invalid ZIP entry');const flags=d.getUint16(pos+8,true),method=d.getUint16(pos+10,true),compressed=d.getUint32(pos+20,true),uncompressed=d.getUint32(pos+24,true),nl=d.getUint16(pos+28,true),extra=d.getUint16(pos+30,true),comment=d.getUint16(pos+32,true),offset=d.getUint32(pos+42,true);check(pos+46+nl+extra+comment<=end,'Invalid ZIP entry length');const name=dec.decode(b.subarray(pos+46,pos+46+nl));total+=uncompressed;check(total<=MAX_XML&&!(flags&1)&&!map.has(name),'Workbook too large, encrypted or invalid');map.set(name,{method,compressed,uncompressed,offset});pos+=46+nl+extra+comment;}
  return async name=>{const e=map.get(name);if(!e)return null;const o=e.offset;check(o+30<=start&&d.getUint32(o,true)===0x04034b50,'Invalid workbook entry');const from=o+30+d.getUint16(o+26,true)+d.getUint16(o+28,true);check(from+e.compressed<=start,'Invalid workbook bounds');const bytes=b.subarray(from,from+e.compressed);if(e.method===0){check(bytes.length===e.uncompressed,'Invalid entry size');return dec.decode(bytes);}check(e.method===8,'Unsupported workbook compression');
   check(typeof DecompressionStream==='function','Update your browser to import XLSX, or save the file as CSV');
   const reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();let count=0;const chunks=[];
   try{while(true){const {done,value}=await reader.read();if(done)break;count+=value.length;check(count<=e.uncompressed&&count<=MAX_XML,'Workbook expands beyond allowed size');chunks.push(value);}}finally{await reader.cancel().catch(()=>{});}
   check(count===e.uncompressed,'Invalid workbook entry size');return await new Blob(chunks).text();
  };
 }
 function pathFor(target){check(typeof target==='string'&&!target.includes('\\')&&!target.includes(':')&&!target.split('/').includes('..'),'Invalid worksheet path');return target.startsWith('/')?target.slice(1):'xl/'+target;}
 function column(ref){const m=String(ref||'').match(/^[A-Z]+/);if(!m)return -1;let x=0;for(const c of m[0])x=x*26+c.charCodeAt(0)-64;return x-1;}
 async function workbook(file){
  check(file&&file.size>0&&file.size<=MAX_FILE,'Choose a CSV or XLSX file of at most 3 MB');
  if(/\.csv$/i.test(file.name))return {sheets:[{name:'CSV',read:async()=>csv(await file.text())}]};
  check(/\.xlsx$/i.test(file.name),'Supported formats: .xlsx and .csv (save older .xls files as .xlsx)');
  const read=zip(await file.arrayBuffer()),w=xml(await read('xl/workbook.xml')||''),rels=xml(await read('xl/_rels/workbook.xml.rels')||'');
  const related=new Map(nodes(rels,'Relationship').filter(r=>!r.getAttribute('TargetMode')&&/\/worksheet$/.test(r.getAttribute('Type')||'')).map(r=>[r.getAttribute('Id'),pathFor(r.getAttribute('Target'))]));
  const ss=await read('xl/sharedStrings.xml'),strings=ss?nodes(xml(ss),'si').map(si=>nodes(si,'t').map(t=>t.textContent).join('')):[];
  const sheets=nodes(w,'sheet').map(s=>({name:s.getAttribute('name'),path:related.get(s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships','id')||s.getAttribute('r:id'))})).filter(s=>s.path).map(s=>({name:s.name,read:async()=>{
   const raw=await read(s.path);check(raw,'Worksheet missing');const doc=xml(raw),rows=[];
   for(const r of nodes(doc,'row')){const row=[];let next=0;for(const c of nodes(r,'c')){const col=column(c.getAttribute('r')),i=col>=0?col:next;next=i+1;const t=c.getAttribute('t'),v=nodes(c,'v')[0]?.textContent??'',value=t==='s'?strings[Number(v)]??'':t==='inlineStr'?nodes(c,'t').map(n=>n.textContent).join(''):t==='e'?'':v;if(value!==''){check(i<MAX_COLS,'Worksheet has data beyond 150 columns');row[i]=value;}}if(row.some(v=>String(v??'').trim())){rows.push(Array.from(row,v=>String(v??'')));check(rows.length<=MAX_ROWS,'Worksheet exceeds 5,000 data rows');}}
   return rows;
  }}));
  check(sheets.length,'No readable worksheets');return {sheets};
 }
 function quality(rows){
  const phones=new Set(),emails=new Set(),totals={rows:rows.length,missingCompany:0,missingPhone:0,repeated:0,restricted:0};
  for(const r of rows){
   let p=String(r.phone||'').replace(/\D/g,'');if(p.length===11&&p[0]==='1')p=p.slice(1);if(p.length<7)p='';
   let e=String(r.email||'').trim().toLowerCase();if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))e='';
   if(!String(r.company||'').trim())totals.missingCompany++;
   if(!String(r.phone||'').trim())totals.missingPhone++;
   if((p&&phones.has(p))||(e&&emails.has(e)))totals.repeated++;
   if(p)phones.add(p);if(e)emails.add(e);
   if(/\b(?:do\s*not\s*(?:call|contact)|dnc|opt[\s-]*out|unsubscribe)\b/i.test(String(r.disposition||'')))totals.restricted++;
  }
  return totals;
 }
 window.CricketImport={workbook,csv,quality};
})();
