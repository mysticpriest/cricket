'use strict';
(function(root,factory){const engine=factory();if(typeof module==='object'&&module.exports)module.exports=engine;else root.CricketQuality=engine;})(typeof globalThis!=='undefined'?globalThis:this,function(){
 const fail=message=>{throw Object.assign(Error(message),{status:400});};
 const check=(condition,message)=>{if(!condition)fail(message);};
 const validId=/^[a-z][a-z0-9_]{0,39}$/;
 const DEFAULT={title:'Standard quality review',minimum:0,criteria:[['verification','Customer verification'],['accuracy','Information accuracy'],['resolution','Appropriate resolution'],['documentation','Documentation quality'],['professionalism','Professionalism']].map(([id,label])=>({id,label,weight:1,critical:false,allowNA:true}))};
 function normalize(raw){
  check(raw&&typeof raw==='object'&&!Array.isArray(raw),'Invalid scorecard');
  check(typeof raw.title==='string'&&raw.title.trim().length>=3&&raw.title.trim().length<=90,'Enter a scorecard name (3–90 characters)');
  check(Number.isSafeInteger(raw.minimum)&&raw.minimum>=0&&raw.minimum<=100,'Minimum approval score must be 0–100');
  check(Array.isArray(raw.criteria)&&raw.criteria.length>=1&&raw.criteria.length<=20,'Add 1–20 criteria');
  const seen=new Set(),criteria=raw.criteria.map(c=>{
   check(c&&typeof c.id==='string'&&validId.test(c.id)&&!['constructor','prototype','__proto__'].includes(c.id)&&!seen.has(c.id),'Invalid or duplicate criterion ID');seen.add(c.id);
   check(typeof c.label==='string'&&c.label.trim().length>=2&&c.label.trim().length<=120,'Enter criterion labels (2–120 characters)');
   check(Number.isSafeInteger(c.weight)&&c.weight>=1&&c.weight<=100,'Weights must be whole numbers from 1–100');
   check(typeof c.critical==='boolean'&&typeof c.allowNA==='boolean','Invalid criterion settings');
   check(!c.critical||!c.allowNA,'Critical criteria cannot be marked N/A');
   return {id:c.id,label:c.label.trim(),weight:c.weight,critical:c.critical,allowNA:c.allowNA};
  });return {title:raw.title.trim(),minimum:raw.minimum,criteria};
 }
 function evaluate(card,answers){
  const c=normalize(card);check(answers&&typeof answers==='object'&&!Array.isArray(answers),'Invalid review criteria');
  check(Object.keys(answers).length===c.criteria.length&&Object.keys(answers).every(k=>c.criteria.some(x=>x.id===k)),'Answer every criterion on the selected scorecard');
  let earned=0,possible=0;const failed=[];
  for(const x of c.criteria){check(Object.hasOwn(answers,x.id)&&[true,false,null].includes(answers[x.id]),'Choose Pass, Fail or N/A for '+x.label);const v=answers[x.id];if(v===null){check(x.allowNA,'N/A is not allowed for '+x.label);continue;}possible+=x.weight;if(v)earned+=x.weight;else if(x.critical)failed.push(x.id);}
  check(possible>0,'Select at least one applicable criterion');
  const score=Math.round(earned/possible*100);
  return {score,earned,possible,criticalFailures:failed,minimumDecision:failed.length?'flagged':score<c.minimum?'coaching':'approved'};
 }
 function decisionAllowed(result,decision){const severity={approved:0,coaching:1,flagged:2};return Object.hasOwn(severity,decision)&&severity[decision]>=severity[result.minimumDecision];}
 return {DEFAULT,normalize,evaluate,decisionAllowed};
});
