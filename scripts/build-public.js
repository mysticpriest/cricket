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
