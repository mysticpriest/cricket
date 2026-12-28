'use strict';
const {number}=require('./call-safety');
const STAGING=process.argv.includes('--cricket-staging');
const CRICKET=STAGING?'https://cricket-shared-pool-staging.onrender.com':'https://app.getcricketapp.online';
const QUO='https://my.quo.com';
const appOrigins={cricket:new Set([CRICKET]),quo:new Set([QUO,'https://app.quo.com','https://app.openphone.com','https://my.openphone.com'])};
const authOrigins=new Set(['https://accounts.google.com','https://login.microsoftonline.com','https://login.live.com','https://appleid.apple.com','https://auth.quo.com','https://auth.openphone.com','https://signin.openphone.com']);
function origin(url){try{const u=new URL(url);return u.protocol==='https:'&&!u.username&&!u.password?u.origin:null;}catch{return null;}}
function allowed(kind,url,auth=true){const o=origin(url);return !!o&&(appOrigins[kind]?.has(o)||(kind==='quo'&&auth&&authOrigins.has(o)));}
function popupAllowed(kind,url,opener){return allowed(kind,opener)&&(allowed(kind,url)||(kind==='quo'&&url==='about:blank'));}
function safeOrigin(url){return origin(url)||(url==='about:blank'?'about:blank':'non-HTTPS or invalid URL');}
function phoneFromLink(url){if(typeof url!=='string'||!url.startsWith('tel:'))return null;const value=url.slice(4);return number(value)===value&&value.startsWith('+')?value:null;}
function microphoneAllowed(kind,url,enabled,types){return kind==='quo'&&enabled&&allowed(kind,url,false)&&Array.isArray(types)&&types.length===1&&types[0]==='audio';}
function bbbAllowed(url){try{const u=new URL(url);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&['bbb.org','www.bbb.org'].includes(u.hostname)&&u.pathname!=='/';}catch{return false;}}
function resourceAllowed(url){try{const u=new URL(url);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&((u.hostname==='calendly.com'&&u.pathname==='/cloverb2b/demo')||(u.hostname==='docs.google.com'&&u.pathname==='/document/d/1I_6jmC_V1T6khH0uArcUPR7MbWFsSe73mbvuFuQ-IWU/edit'));}catch{return false;}}
module.exports={STAGING,resourceAllowed,bbbAllowed,CRICKET,QUO,origin,allowed,popupAllowed,safeOrigin,phoneFromLink,microphoneAllowed};

