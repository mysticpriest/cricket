'use strict';
// Deliberately narrow translation for the existing Cricket SQL dialect.
// SQL is application-owned; user values are always separate parameters.
const generated=new Set(['users','offices','cases','reviews','audit_events','platform_admins','platform_audit','work_shifts','work_shift_events']);
function translate(input,mode='all'){
 const raw=String(input).trim();
 const pragma=raw.match(/^PRAGMA table_info\(([a-z_][a-z_0-9]*)\)$/i);
 if(pragma)return {sql:"SELECT column_name AS name FROM information_schema.columns WHERE table_schema=current_schema() AND table_name=$1 ORDER BY ordinal_position",values:[pragma[1]],params:0,returnsId:false};
 if(raw==='PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;')return {skip:true,params:0};
 if(/^PRAGMA\b/i.test(raw))throw Error('Unsupported database pragma');
 if(/^BEGIN IMMEDIATE$/i.test(raw))return {sql:"BEGIN; SELECT pg_advisory_xact_lock(71208419)",params:0,returnsId:false};
 let n=0;
 // Preserve SQL string/identifier literals and comments while translating unquoted tokens.
 const fragments=raw.split(/('(?:''|[^'])*'|"(?:[^"]|"")*"|--[^\n]*|\/\*[\s\S]*?\*\/)/g);
 for(let i=0;i<fragments.length;i+=2){
  let part=fragments[i];
  part=part.replace(/\bINTEGER\s+PRIMARY\s+KEY\s+AUTOINCREMENT\b/gi,'BIGSERIAL PRIMARY KEY');
  part=part.replace(/\bINTEGER\b/gi,'BIGINT');
  part=part.replace(/\b([a-z_][a-z_0-9]*(?:\.[a-z_][a-z_0-9]*)?)\s+COLLATE\s+NOCASE\b/gi,'LOWER($1)');
  part=part.replace(/\bLIKE\b/gi,'ILIKE');
  // PostgreSQL folds bare camelCase aliases; preserve the API field names.
  part=part.replace(/\b[A-Za-z_][A-Za-z_0-9]*\b/g,word=>/[a-z][A-Z]/.test(word)?'"'+word+'"':word);
  part=part.replace(/\?/g,()=>'$'+(++n));
  fragments[i]=part;
 }
 let sql=fragments.join('');
 const ignore=/^INSERT\s+OR\s+IGNORE\s+INTO\b/i.test(sql);
 if(ignore)sql=sql.replace(/^INSERT\s+OR\s+IGNORE\s+INTO\b/i,'INSERT INTO').replace(/;$/,'')+' ON CONFLICT DO NOTHING';
 const table=sql.match(/^INSERT\s+INTO\s+([a-z_0-9]+)\b/i)?.[1]?.toLowerCase();
 const returnsId=mode==='run'&&generated.has(table)&&!/\bRETURNING\b/i.test(sql);
 if(returnsId)sql=sql.replace(/;$/,'')+' RETURNING id';
 return {sql,params:n,returnsId};
}
module.exports={translate};
