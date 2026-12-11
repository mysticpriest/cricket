'use strict';
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'),dest=path.join(root,'public-site');
fs.mkdirSync(dest,{recursive:true});
for(const d of ['demo','crm-demo','portal'])fs.rmSync(path.join(dest,d),{recursive:true,force:true});
// Explicit public allowlist. Never copy private application pages or server source.
for(const name of ['legal.html','terms.html','privacy.html','refund.html','cookies.html','accessibility.html','business.html','trust.css','cricket-design.css'])fs.copyFileSync(path.join(root,name),path.join(dest,name));
for(const d of ['landing']){const source=path.join(root,d),target=path.join(dest,d);fs.mkdirSync(target,{recursive:true});for(const name of fs.readdirSync(source)){if(/\.(html|css|js|svg|webp|png|jpg|ico)$/i.test(name))fs.copyFileSync(path.join(source,name),path.join(target,name));}}
fs.writeFileSync(path.join(dest,'index.html'),'<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="description" content="Cricket business software for teams, CRM, workflow management and office collaboration."><link rel="canonical" href="https://getcricketapp.online/landing/"><meta http-equiv="refresh" content="0;url=./landing/"><title>Cricket — Business workspace software</title></head><body><main><h1>Cricket — Business workspace software</h1><p>Explore our <a href="./landing/">products and plans</a>, <a href="./business.html">business information</a> and <a href="./legal.html">legal and privacy center</a>.</p></main></body></html>');
fs.mkdirSync(path.join(dest,'portal'),{recursive:true});fs.writeFileSync(path.join(dest,'portal','index.html'),'<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=https://app.getcricketapp.online/client.html"><title>Cricket client portal</title><a href="https://app.getcricketapp.online/client.html">Private client portal</a>');

for(const d of ['demo','crm-demo']){const target=path.join(dest,d);fs.mkdirSync(target,{recursive:true});fs.copyFileSync(path.join(root,d,'index.html'),path.join(target,'index.html'));}

// Public-only discoverability and navigation validation; never crawl private application routes.
const origin='https://getcricketapp.online',marketing=fs.readdirSync(path.join(dest,'landing')).filter(n=>/^(?:index|careers|job-[a-z-]+|product-[a-z-]+)\.html$/.test(n)).sort();
const policyPages=['legal.html','terms.html','privacy.html','refund.html','cookies.html','accessibility.html','business.html'];
const canonical=(name)=>origin+(name==='index.html'?'/landing/':'/landing/'+name);
const attr=s=>String(s).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
for(const name of marketing){
 const file=path.join(dest,'landing',name),html=fs.readFileSync(file,'utf8'),title=html.match(/<title>([^<]+)<\/title>/i)?.[1],description=html.match(/<meta name="description" content="([^"]+)"/i)?.[1];
 if(!title||!description||!html.includes('</head>'))throw Error('Missing page metadata: '+name);
 const url=canonical(name),meta='<link rel="canonical" href="'+url+'"><meta property="og:type" content="website"><meta property="og:site_name" content="Cricket"><meta property="og:title" content="'+attr(title)+'"><meta property="og:description" content="'+description+'"><meta property="og:url" content="'+url+'"><meta name="twitter:card" content="summary">';
 fs.writeFileSync(file,html.replace('</head>',meta+'</head>'));
}
// Local-only content policy for public legal pages; HTTP-level anti-framing must be configured at the hosting edge.
const legalPolicy=`<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-src 'none'; object-src 'none'; base-uri 'self'; form-action 'none'">`;
// Canonical legal documents and accurate site identity; no fabricated reviews or company registration.
for(const name of policyPages){const file=path.join(dest,name),html=fs.readFileSync(file,'utf8');fs.writeFileSync(file,html.replace('</head>',legalPolicy+'<link rel="canonical" href="'+origin+'/'+name+'"><meta property="og:site_name" content="Cricket"><meta property="og:url" content="'+origin+'/'+name+'"></head>'));}
const homeFile=path.join(dest,'landing','index.html'),homeHtml=fs.readFileSync(homeFile,'utf8');
const identity={'@context':'https://schema.org','@type':'WebSite',name:'Cricket',url:origin+'/landing/',description:'Business workspace software for CRM, operations and office collaboration.',inLanguage:'en',publisher:{'@type':'Organization',name:'Cricket',url:origin,logo:origin+'/landing/cricket-icon.svg',description:'Individually operated business software project based in North Macedonia.',contactPoint:{'@type':'ContactPoint',contactType:'customer support',url:'https://app.getcricketapp.online/privacy-request.html'}}};
fs.writeFileSync(homeFile,homeHtml.replace('</head>','<script type="application/ld+json">'+JSON.stringify(identity).replace(/</g,'\\u003c')+'</script></head>'));
// A public security reporting contact (RFC 9116). Renew the expiry before 9 June 2027.
const security='Contact: https://app.getcricketapp.online/privacy-request.html\nExpires: 2027-06-09T00:00:00Z\nPreferred-Languages: en\nCanonical: https://getcricketapp.online/.well-known/security.txt\nPolicy: https://getcricketapp.online/business.html#official\n';
fs.mkdirSync(path.join(dest,'.well-known'),{recursive:true});
fs.writeFileSync(path.join(dest,'.well-known','security.txt'),security);
fs.writeFileSync(path.join(dest,'security.txt'),security);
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

// Do not publish the superseded low-resolution trailer.
fs.rmSync(path.join(dest,'landing','cricket-showcase.mp4'),{force:true});
const {decorate}=require('../landing/loading');
for(const name of marketing){const file=path.join(dest,'landing',name);fs.writeFileSync(file,decorate(fs.readFileSync(file,'utf8'),'./'));}
for(const name of policyPages){const file=path.join(dest,name);fs.writeFileSync(file,decorate(fs.readFileSync(file,'utf8'),'./landing/'));}

// Content-address local stylesheet and script references in the deploy output.
const crypto=require('node:crypto');
for(const name of marketing){const file=path.join(dest,'landing',name);let html=fs.readFileSync(file,'utf8');html=html.replace(/((?:href|src)="\.\/([a-z0-9-]+\.(?:css|js)))\?v=[^"]+"/gi,(_all,prefix,asset)=>{const bytes=fs.readFileSync(path.join(dest,'landing',asset));return prefix+'?v='+crypto.createHash('sha256').update(bytes).digest('hex').slice(0,12)+'"';});fs.writeFileSync(file,html);}
