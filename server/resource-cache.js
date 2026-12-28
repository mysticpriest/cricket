'use strict';
// Small, process-local advisory read cache. Never use for authentication, writes,
// call preparation, customer entitlements or provider verification.
const states=new WeakMap(), MAX_BYTES=6*1024*1024, MAX_ENTRIES=80;
function state(db){let s=states.get(db);if(!s){s={entries:new Map(),bytes:0,hits:0,misses:0,skipped:0};states.set(db,s);}return s;}
function drop(s,key){const entry=s.entries.get(key);if(entry){s.bytes-=entry.bytes;s.entries.delete(key);}}
function read(db,key,deps,ttl,loader,clock=Date.now){
 const revision=db.readRevision?.(deps);
 if(revision==null)return loader(); // SQLite fixtures and in-flight transactions stay uncached.
 const s=state(db),now=clock(),entry=s.entries.get(key);
 if(entry&&entry.revision===revision&&now<entry.expires){s.entries.delete(key);s.entries.set(key,entry);s.hits++;return entry.value;}
 drop(s,key);s.misses++;
 const value=loader(),after=db.readRevision(deps);if(after==null)return value;
 const bytes=Buffer.byteLength(JSON.stringify(value)??'');
 if(bytes>MAX_BYTES/2){s.skipped++;return value;}
 for(const [k,e] of s.entries)if(e.expires<=now)drop(s,k);
 while(s.entries.size>=MAX_ENTRIES||s.bytes+bytes>MAX_BYTES)drop(s,s.entries.keys().next().value);
 s.entries.set(key,{revision:after,deps:[...deps],expires:now+ttl,value,bytes});s.bytes+=bytes;
 return value;
}
function stats(db){const s=state(db);return {cachedReadHits:s.hits,cachedReadMisses:s.misses,cachedReadSkipped:s.skipped,cachedReadEntries:s.entries.size,cachedReadBytes:s.bytes};}
function pruneInvalid(db){const s=state(db);let removed=0;for(const [key,entry] of s.entries){if(!entry.deps||db.readRevision?.(entry.deps)!==entry.revision){drop(s,key);removed++;}}return removed;}
module.exports={read,stats,pruneInvalid};

