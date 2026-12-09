'use strict';
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'),dest=path.join(root,'public-site');
fs.mkdirSync(dest,{recursive:true});
for(const d of ['demo','crm-demo','portal'])fs.rmSync(path.join(dest,d),{recursive:true,force:true});
// Explicit public allowlist. Never copy private application pages or server source.
for(const name of ['legal.html','terms.html','privacy.html','refund.html','cookies.html','accessibility.html','business.html','trust.css','cricket-design.css'])fs.copyFileSync(path.join(root,name),path.join(dest,name));
for(const d of ['landing']){const source=path.join(root,d),target=path.join(dest,d);fs.mkdirSync(target,{recursive:true});for(const name of fs.readdirSync(source)){if(/\.(html|css|js|svg|webp|png|jpg|ico)$/i.test(name))fs.copyFileSync(path.join(source,name),path.join(target,name));}}
fs.writeFileSync(path.join(dest,'index.html'),'<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=./landing/"><title>Cricket</title><a href="./landing/">Cricket website</a>');
fs.mkdirSync(path.join(dest,'portal'),{recursive:true});fs.writeFileSync(path.join(dest,'portal','index.html'),'<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=https://app.getcricketapp.online/client.html"><title>Cricket client portal</title><a href="https://app.getcricketapp.online/client.html">Private client portal</a>');

for(const d of ['demo','crm-demo']){const target=path.join(dest,d);fs.mkdirSync(target,{recursive:true});fs.copyFileSync(path.join(root,d,'index.html'),path.join(target,'index.html'));}

// Public-only discoverability and navigation validation; never crawl private application routes.
const origin='https://getcricketapp.online',marketing=fs.readdirSync(path.join(dest,'landing')).filter(n=>/^(?:index|product-[a-z-]+)\.html$/.test(n)).sort();
const policyPages=['legal.html','terms.html','privacy.html','refund.html','cookies.html','accessibility.html','business.html'];
const canonical=(name)=>origin+(name==='index.html'?'/landing/':'/landing/'+name);
const attr=s=>String(s).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
for(const name of marketing){
 const file=path.join(dest,'landing',name),html=fs.readFileSync(file,'utf8'),title=html.match(/<title>([^<]+)<\/title>/i)?.[1],description=html.match(/<meta name="description" content="([^"]+)"/i)?.[1];
 if(!title||!description||!html.includes('</head>'))throw Error('Missing page metadata: '+name);
 const url=canonical(name),meta='<link rel="canonical" href="'+url+'"><meta property="og:type" content="website"><meta property="og:site_name" content="Cricket"><meta property="og:title" content="'+attr(title)+'"><meta property="og:description" content="'+description+'"><meta property="og:url" content="'+url+'"><meta name="twitter:card" content="summary">';
 fs.writeFileSync(file,html.replace('</head>',meta+'</head>'));
}
const urls=[...marketing.map(canonical),...policyPages.map(n=>origin+'/'+n)];
fs.writeFileSync(path.join(dest,'sitemap.xml'),'<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'+urls.map(u=>'  <url><loc>'+u+'</loc></url>').join('\n')+'\n</urlset>\n');
fs.writeFileSync(path.join(dest,'robots.txt'),'User-agent: *\nAllow: /\nDisallow: /demo/\nDisallow: /crm-demo/\nDisallow: /portal/\nSitemap: '+origin+'/sitemap.xml\n');
// Restrict this check to the shared navbar: all local links and linked fragments must resolve.
const home=fs.readFileSync(path.join(dest,'landing','index.html'),'utf8');
const header=home.match(/<header class="site-header">[\s\S]*?<\/header>/)?.[0];if(!header)throw Error('Missing public navigation');
for(const [,href] of header.matchAll(/<a\b[^>]*\bhref="([^"]+)"/g)){
 if(!href.startsWith('./')&&!href.startsWith('#'))continue;
 const url=new URL(href,origin+'/landing/index.html'),local=path.resolve(dest,'.'+url.pathname);
 if(!local.startsWith(dest+path.sep)||!fs.existsSync(local)||!fs.statSync(local).isFile())throw Error('Broken navbar destination: '+href);
 if(url.hash){const target=decodeURIComponent(url.hash.slice(1)),html=fs.readFileSync(local,'utf8');if(![...html.matchAll(/\bid="([^"]+)"/g)].some(m=>m[1]===target))throw Error('Broken navbar fragment: '+href);}
}

// Opt in to the exact approved trailer only when its named asset is present.
const trailerName='cricket-showcase.mp4',trailerSource=path.join(root,'landing',trailerName),trailerTarget=path.join(dest,'landing',trailerName);
fs.rmSync(trailerTarget,{force:true});
if(fs.existsSync(trailerSource)){const bytes=fs.readFileSync(trailerSource);if(bytes.length<12||bytes.length>15*1024*1024||bytes.subarray(4,8).toString()!=='ftyp')throw Error('Invalid Cricket trailer MP4');fs.writeFileSync(trailerTarget,bytes);const version=require('node:crypto').createHash('sha256').update(bytes).digest('hex').slice(0,12),file=path.join(dest,'landing','index.html'),source=fs.readFileSync(file,'utf8');fs.writeFileSync(file,source.replace('id="hero-tour"','id="hero-tour" data-video-src="./'+trailerName+'?v='+version+'"'));}
const loadingMarkup='<div class="cricket-loader" aria-hidden="true"><div class="cricket-loader-content"><div class="cricket-loader-brand"><img src="./cricket-icon.svg" alt="" width="43" height="43">cricket.</div><span class="cricket-loader-copy">Your business. Connected.</span><div class="cricket-loader-line"></div></div></div>';
for(const name of marketing){const file=path.join(dest,'landing',name),source=fs.readFileSync(file,'utf8');fs.writeFileSync(file,source.replace('</head>','<link rel="stylesheet" href="./loading.css?v=1"><script src="./loading.js?v=1"></script></head>').replace('<body>','<body>'+loadingMarkup));}

// Content-address local stylesheet and script references in the deploy output.
const crypto=require('node:crypto');
for(const name of marketing){const file=path.join(dest,'landing',name);let html=fs.readFileSync(file,'utf8');html=html.replace(/((?:href|src)="\.\/([a-z0-9-]+\.(?:css|js)))\?v=[^"]+"/gi,(_all,prefix,asset)=>{const bytes=fs.readFileSync(path.join(dest,'landing',asset));return prefix+'?v='+crypto.createHash('sha256').update(bytes).digest('hex').slice(0,12)+'"';});fs.writeFileSync(file,html);}
