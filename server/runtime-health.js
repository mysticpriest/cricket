'use strict';
const {performance,monitorEventLoopDelay}=require('node:perf_hooks');
const round=n=>Math.round(n*10)/10;
const BUCKETS=[10,50,100,250,1000,5000];
function createRuntime({probe,databaseStats=()=>null,clock=Date.now,monotonic=()=>performance.now(),histogram=monitorEventLoopDelay({resolution:20}),probeTtlMs=5000}){
 const started=clock();let draining=false,lastProbe=null,inFlight=0;
 const counters={requests:0,completed:0,aborted:0,clientErrors:0,serverErrors:0,latencyMsTotal:0,latencyMsMax:0,buckets:Array(BUCKETS.length+1).fill(0)};
 histogram.enable();
 function readiness(force=false){if(draining)return {ok:false,status:'draining'};const now=clock();if(!force&&lastProbe&&now-lastProbe.checkedAt<probeTtlMs)return lastProbe;const start=monotonic();let ok=false;try{ok=probe()===true;}catch{}lastProbe={ok,status:ok?'ready':'database_unavailable',checkedAt:clock(),probeMs:round(monotonic()-start)};return lastProbe;}
 function observe(res){const start=monotonic();inFlight++;counters.requests++;let ended=false;
 const finish=completed=>{if(ended)return;ended=true;inFlight--;if(!completed){counters.aborted++;return;}counters.completed++;const ms=Math.max(0,monotonic()-start);counters.latencyMsTotal+=ms;counters.latencyMsMax=Math.max(counters.latencyMsMax,ms);const index=BUCKETS.findIndex(n=>ms<=n);counters.buckets[index<0?BUCKETS.length:index]++;if(res.statusCode>=500)counters.serverErrors++;else if(res.statusCode>=400)counters.clientErrors++;};
 res.once('finish',()=>finish(true));res.once('close',()=>finish(res.writableFinished===true));
 }
 function diagnostics(){const health=readiness(),memory=process.memoryUsage(),samples=Number(histogram.count||0);return {status:health.status,database:{ready:health.ok,checkedAt:health.checkedAt??null,probeMs:health.probeMs??null,...(databaseStats()||{})},uptimeSeconds:Math.max(0,Math.floor((clock()-started)/1000)),requests:{received:counters.requests,completed:counters.completed,aborted:counters.aborted,inFlight,clientErrors:counters.clientErrors,serverErrors:counters.serverErrors,averageMs:counters.completed?round(counters.latencyMsTotal/counters.completed):null,maxMs:round(counters.latencyMsMax),latencyBuckets:BUCKETS.map((upperMs,i)=>({upperMs,count:counters.buckets[i]})).concat({upperMs:null,count:counters.buckets.at(-1)})},memory:{rssBytes:memory.rss,heapUsedBytes:memory.heapUsed},eventLoop:{p95Ms:samples?round(histogram.percentile(95)/1e6):null,samples},scope:'single_process_since_start'};}
 return {readiness,observe,diagnostics,beginShutdown(){draining=true;histogram.disable();},isDraining:()=>draining};
}
module.exports={createRuntime};
