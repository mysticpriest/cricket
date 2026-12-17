'use strict';

// Deliberately independent from the production database and all integrations.
const http = require('node:http');
const message = 'Cricket is temporarily unavailable. Please contact your administrator.';
const page = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#eff5f9"><title>Cricket | Temporarily unavailable</title>
<style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;font:16px/1.5 system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#163047;background:radial-gradient(ellipse at 26% 12%,#d9eef4 0,transparent 46%),linear-gradient(135deg,#f6f9fc,#e9f0f6)}
main{width:min(100%,540px);padding:48px 40px;border:1px solid #d7e5ed;background:#fff;border-radius:24px;box-shadow:0 18px 60px #244c6920}header{display:flex;align-items:center;gap:8px;font-weight:760;letter-spacing:-.04em;font-size:25px;margin-bottom:42px}.mark{display:grid;place-items:center;background:#cce5ea;color:#15556c;width:36px;height:36px;border-radius:12px;font-size:20px;font-weight:750}header strong{color:#17465d}h1{font-size:clamp(28px,5vw,40px);line-height:1.12;letter-spacing:-.045em;margin:0 0 18px}p{margin:0;color:#516879}.status{display:flex;align-items:center;gap:9px;margin:0 0 15px;color:#99631c;font-size:13px;font-weight:650}.dot{height:8px;width:8px;border-radius:50%;background:#d89b47}.foot{margin-top:32px;padding-top:20px;border-top:1px solid #e6eef3;font-size:13px;color:#607487}@media(max-width:450px){main{padding:32px 24px}}
</style>
</head>
<body><main><header><span class="mark" aria-hidden="true">C</span><strong>cricket.</strong></header>
<p class="status"><span class="dot" aria-hidden="true"></span> Service unavailable</p><h1>Cricket is temporarily unavailable.</h1><p>Please contact your administrator for further information.</p><p class="foot">We appreciate your patience.</p></main></body></html>`;

function createMaintenanceServer(){
 return http.createServer((req,res)=>{
  const api=(req.url||'').startsWith('/api/')||(req.headers.accept||'').includes('application/json');
  const body=api?JSON.stringify({error:message,maintenance:true,ok:false}):page;
  res.writeHead(503,{
   'Content-Type':api?'application/json; charset=utf-8':'text/html; charset=utf-8',
   'Cache-Control':'no-store, max-age=0','Retry-After':'3600','X-Content-Type-Options':'nosniff',
   'Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
   'Connection':'close'
  });
  res.end(req.method==='HEAD'?undefined:body);
 });
}
function start(){
 const port=Number(process.env.PORT||3000),host=process.env.HOST||'0.0.0.0';
 const server=createMaintenanceServer();
 server.listen(port,host,()=>process.stdout.write('Cricket maintenance-only service listening. No database connection initiated.\n'));
 const shutdown=()=>server.close(()=>process.exit(0));
 process.once('SIGTERM',shutdown);process.once('SIGINT',shutdown);
 return server;
}
module.exports={createMaintenanceServer,start};
