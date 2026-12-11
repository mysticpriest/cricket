'use strict';
const {createHash}=require('node:crypto');
const RECIPIENTS=Object.freeze(['lucky@cloverb2b.online','shturevski@gmail.com']);
const MAX_FILE=3*1024*1024,MAX_BODY=4*1024*1024+16384;
const ORIGINS=new Set(['https://getcricketapp.online','https://www.getcricketapp.online']);
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const hash=s=>createHash('sha256').update(s).digest('hex');
function config(env=process.env){const key=String(env.RESEND_API_KEY||'').trim(),from=String(env.CRICKET_EMAIL_FROM||'').trim();return env.CRICKET_CAREERS_EMAIL_ENABLED==='true'&&key&&/^[A-Za-z0-9._%+-]+@(?:[a-z0-9-]+\.)*getcricketapp\.online$/i.test(from)?{key,from}:null;}
function field(value,max,label,required=true){if(typeof value!=='string'||value.length>max||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)||required&&!value.trim())fail(400,'Enter a valid '+label);return value.trim();}
function validate(b){
 if(!b||b.job!=='clover-sdr'||b.notice!=='clover-recruitment-v2'||b.website)fail(400,'Complete the application and privacy acknowledgment');
 const name=field(b.name,100,'full name'),email=field(b.email,254,'email').toLowerCase(),phone=field(b.phone,40,'phone'),city=field(b.city,100,'city'),salary=field(b.salary,150,'salary expectations',false),intro=field(b.intro,2000,'short introduction');
 if(!/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(email)||!/^[+\d(). -]{7,40}$/.test(phone)||phone.replace(/\D/g,'').length<7)fail(400,'Enter a valid email and phone number');
 const cv=b.cv;if(!cv||typeof cv.content!=='string'||cv.content.length>Math.ceil(MAX_FILE/3)*4||!cv.content.length||cv.content.length%4||!/^[A-Za-z0-9+/]+={0,2}$/.test(cv.content))fail(400,'Choose a PDF CV up to 3 MB');
 const bytes=Buffer.from(cv.content,'base64');if(bytes.length>MAX_FILE||bytes.toString('base64')!==cv.content||!/^%PDF-[12]\.\d/.test(bytes.subarray(0,12).toString('ascii'))||!bytes.subarray(-1024).includes(Buffer.from('%%EOF')))fail(400,'The CV must be a valid PDF up to 3 MB');
 // Fixed attachment filename; never use applicant-controlled filenames or headers.
 return {name,email,phone,city,salary,intro,cv:cv.content};
}
async function deliver(b,env=process.env,fetcher=fetch){
 const cfg=config(env);if(!cfg)fail(503,'Online applications are temporarily unavailable');
 const v=validate(b),reference=hash(JSON.stringify(v));
 const text=['New Clover SDR application via Cricket Careers','Reference: '+reference.slice(0,12),'Full name: '+v.name,'Email: '+v.email,'Phone: '+v.phone,'City: '+v.city,'Salary expectations: '+(v.salary||'Not specified'),'','Introduction:',v.intro,'','CV attached. Treat uploaded documents as untrusted and scan before opening.'].join('\n');
 let r;try{r=await fetcher('https://api.resend.com/emails',{method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),headers:{Authorization:'Bearer '+cfg.key,'Content-Type':'application/json','Idempotency-Key':'clover-sdr-v2/'+reference},body:JSON.stringify({from:'Cricket Careers <'+cfg.from+'>',to:[...RECIPIENTS],reply_to:v.email,subject:'New Clover SDR application',text,attachments:[{filename:'Applicant-CV.pdf',content:v.cv}]})});}catch{fail(502,'Email delivery unavailable');}
 if(!r.ok)fail(502,'Email delivery unavailable');let result;try{result=await r.json();}catch{fail(502,'Email delivery unavailable');}if(typeof result.id!=='string'||!result.id)fail(502,'Email delivery unavailable');
 return {ok:true,reference:reference.slice(0,12)};
}
const network=new Map(),emails=new Map();let globalWindow={start:0,count:0},inFlight=0;
function take(map,k,max,now){for(const [key,row] of map)if(now-row.start>=3600000)map.delete(key);if(!map.has(k)&&map.size>=2048)fail(429,'Too many requests. Try again later.');const row=map.get(k)||{start:now,count:0};if(row.count>=max)fail(429,'Too many applications. Try again later.');row.count++;map.set(k,row);}
async function route({req,res,send,readBody,env=process.env,fetcher=fetch}){
 const origin=req.headers.origin;if(!ORIGINS.has(origin))return send(res,403,{error:'Application requests must come from Cricket Careers'});
 res.setHeader('Access-Control-Allow-Origin',origin);res.setHeader('Vary','Origin');res.setHeader('Access-Control-Allow-Methods','GET, POST, OPTIONS');res.setHeader('Access-Control-Allow-Headers','Content-Type');
 if(req.method==='OPTIONS'){res.writeHead(204,{'Cache-Control':'no-store'});return res.end();}
 if(req.method==='GET')return send(res,200,{enabled:!!config(env),maxFileBytes:MAX_FILE});
 if(req.method!=='POST')return send(res,405,{error:'Method not allowed'});
 if(!config(env))return send(res,503,{error:'Online applications are temporarily unavailable. Apply by email instead.'});
 if(!/^application\/json(?:\s*;|$)/i.test(String(req.headers['content-type']||'')))return send(res,415,{error:'Invalid application format'});
 if(Number(req.headers['content-length'])>MAX_BODY)return send(res,413,{error:'Choose a PDF CV up to 3 MB'});
 const now=Date.now();if(now-globalWindow.start>=3600000)globalWindow={start:now,count:0};if(globalWindow.count>=60||inFlight>=4)return send(res,429,{error:'Application service busy. Try again later.'});
 globalWindow.count++;inFlight++;
 try{take(network,hash(req.socket.remoteAddress||'unknown'),env.RENDER==='true'?60:12,now);const b=await readBody(req,MAX_BODY);const v=validate(b);take(emails,hash(v.email),5,now);const result=await deliver(b,env,fetcher);return send(res,201,result);}catch(e){const status=Number.isInteger(e.status)&&[400,413,429,502,503].includes(e.status)?e.status:500;return send(res,status,{error:status===502||status===500?'We could not confirm email delivery. Please retry or apply directly by email.':e.message});}finally{inFlight--;}
}
module.exports={config,validate,deliver,route,MAX_FILE,MAX_BODY};
