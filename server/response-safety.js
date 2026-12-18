'use strict';
const browserRoots=new Set(['assets','landing','portal','demo','crm-demo']);
// Only runtime browser assets, never repository internals or hidden path segments.
function isBrowserAsset(decoded){
 if(typeof decoded!=='string'||!decoded.startsWith('/')||decoded.includes('\\')||decoded.includes('\0'))return false;
 const parts=decoded.slice(1).split('/');
 if(parts.some(p=>!p||p.startsWith('.')||p==='..'))return false;
 if(parts.length>1&&!browserRoots.has(parts[0]))return false;
 return !/\.(?:test|spec)\.js$/i.test(parts.at(-1));
}
function applyResponseSafety(res,production){
 const headers={'X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'no-referrer','Permissions-Policy':'camera=(self), microphone=(self), geolocation=(), payment=(), usb=()'};
 if(production)headers['Strict-Transport-Security']='max-age=15552000';
 for(const [name,value] of Object.entries(headers))res.setHeader(name,value);
}
function decorateInterface(html){
 if(typeof html!=='string'||!/<\/head\s*>/i.test(html)||!/<body(?:\s[^>]*)?>/i.test(html)||/<meta[^>]+http-equiv=["']?refresh/i.test(html)||html.includes('/cricket-interface.js'))return html;
 return html.replace(/<head(?:\s[^>]*)?>/i,head=>head+'<script defer src="/cricket-motion.js?v=2"></script>').replace(/<\/head\s*>/i,'<link rel="stylesheet" href="/cricket-interface.css?v=1"><link rel="stylesheet" href="/cricket-motion.css?v=2"><script defer src="/cricket-interface.js?v=1"></script></head>');
}
module.exports={isBrowserAsset,applyResponseSafety,decorateInterface};


