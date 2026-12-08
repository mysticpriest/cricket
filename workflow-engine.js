'use strict';
(function(root,factory){const engine=factory();if(typeof module==='object'&&module.exports)module.exports=engine;else root.CricketWorkflow=engine;})(typeof globalThis!=='undefined'?globalThis:this,function(){
 const fail=message=>{throw Object.assign(Error(message),{status:400});};
 const check=(ok,message)=>{if(!ok)fail(message);};
 const ID=/^[a-zA-Z][a-zA-Z0-9_-]{0,39}$/;
 const choices=s=>s.type==='yesno'?['Yes','No']:s.type==='select'?s.options:[];
 const str=(v,max)=>{check(typeof v==='string'&&v.trim().length<=max,'Invalid text field');return v.trim();};
 function normalize(input){
  check(Array.isArray(input)&&input.length>=1&&input.length<=12,'Add 1–12 workflow steps');
  const steps=input.map((s,i)=>{
   check(s&&typeof s==='object'&&!Array.isArray(s),'Invalid step');
   const id=s.id===undefined?'s'+(i+1):s.id;check(typeof id==='string'&&ID.test(id)&&!['constructor','prototype','__proto__','next','end'].includes(id),'Invalid step ID');
   const label=str(s.label,100);check(label.length>=2,'Each step needs a label (2–100 characters)');
   check(['text','yesno','select','number','date'].includes(s.type),'Invalid step type');check(typeof s.required==='boolean','Step required setting missing');
   let options=[];if(s.type==='select'){check(Array.isArray(s.options)&&s.options.length>=2&&s.options.length<=10,'Select step needs 2–10 choices');options=s.options.map(v=>str(v,80));check(options.every(Boolean)&&new Set(options).size===options.length,'Invalid or duplicated choices');}
   const routes=s.routes===undefined?[]:s.routes;check(Array.isArray(routes)&&routes.length<=10,'Invalid branches');const seen=new Set();
   const clean=routes.map(r=>{check(r&&typeof r==='object'&&typeof r.answer==='string'&&choices({type:s.type,options}).includes(r.answer)&&!seen.has(r.answer),'Branch must match a unique answer choice');seen.add(r.answer);check(typeof r.target==='string','Invalid branch target');return {answer:r.answer,target:r.target};});
   const next=s.next??'next';check(typeof next==='string','Invalid default destination');return {id,label,type:s.type,required:s.required,options,next,routes:clean};
  });
  check(new Set(steps.map(s=>s.id)).size===steps.length,'Duplicate step IDs');
  const index=new Map(steps.map((s,i)=>[s.id,i]));
  const resolve=(t,i)=>t==='next'?(steps[i+1]?.id||'end'):t;
  const edges=steps.map((s,i)=>{
   const targets=[s.next,...s.routes.map(r=>r.target)].map(t=>resolve(t,i));
   for(const t of targets)check(t==='end'||(index.has(t)&&index.get(t)>i),'Branches must go to a later step or finish. Check reordered or deleted steps.');
   // A default path is possible if choices are not exhaustive or the answer is optional.
   const fallback=!s.required||!choices(s).length||s.routes.length!==choices(s).length;
   return [...(fallback?[targets[0]]:[]),...targets.slice(1)];
  });
  const visited=new Set();function walk(id){if(id==='end'||visited.has(id))return;visited.add(id);for(const target of edges[index.get(id)])walk(target);}walk(steps[0].id);
  check(visited.size===steps.length,'Every step must be reachable from the first step');
  return steps;
 }
 function answer(step,raw,strict){
  if(raw!==undefined&&typeof raw!=='string')fail('Invalid answer for '+step.label);
  const value=(raw||'').trim();check(value.length<=350,'Step answer is too long');
  if(!value){if(strict&&step.required)fail('Complete required step: '+step.label);return value;}
  if(choices(step).length)check(choices(step).includes(value),'Invalid selection for '+step.label);
  if(step.type==='number')check(/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(value)&&Number.isFinite(Number(value)),'Enter a valid number for '+step.label);
  if(step.type==='date'){const t=Date.parse(value+'T00:00:00Z');check(/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===value,'Enter a valid date for '+step.label);}
  return value;
 }
 function trace(input,answers={},strict=false){
  const steps=normalize(input);check(answers&&typeof answers==='object'&&!Array.isArray(answers),'Invalid answers');
  const index=new Map(steps.map((s,i)=>[s.id,i])),path=[],values={};let id=steps[0].id,complete=true;
  while(id!=='end'){const i=index.get(id),step=steps[i];path.push(step);const value=answer(step,Object.hasOwn(answers,id)?answers[id]:undefined,strict);values[id]=value;
   if(!value&&step.required){complete=false;break;}
   const target=step.routes.find(r=>r.answer===value)?.target||step.next;
   id=target==='next'?(steps[i+1]?.id||'end'):target;
  }
  if(strict)check(Object.keys(answers).every(k=>path.some(s=>s.id===k)),'Submission contains answers outside the selected route');
  return {path,values,complete};
 }
 return {normalize,trace,choices};
});
