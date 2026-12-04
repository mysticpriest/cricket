'use strict';
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {Readable,Transform}=require('node:stream');
const {pipeline}=require('node:stream/promises');
const REPO='mysticpriest/cricket';
const RELEASES='https://api.github.com/repos/'+REPO+'/releases?per_page=30';
const RELEASE_PAGE='https://github.com/'+REPO+'/releases';
const parts=v=>typeof v==='string'&&/^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(v)?v.split('.').map(Number):null;
function compare(a,b){const x=parts(a),y=parts(b);if(!x||!y)throw Error('Invalid version');for(let i=0;i<3;i++)if(x[i]!==y[i])return Math.sign(x[i]-y[i]);return 0;}
function filename(version,platform,arch){if(!parts(version))return null;if(platform==='win32'&&arch==='x64')return `Cricket-${version}-win-x64.exe`;if(platform==='darwin'&&['x64','arm64'].includes(arch))return `Cricket-${version}-mac-${arch}.dmg`;return null;}
function choose(releases,current,platform,arch){if(!Array.isArray(releases)||!parts(current))throw Error('Invalid release response');const candidates=[];for(const r of releases){if(!r||r.draft!==false||r.prerelease!==false||typeof r.tag_name!=='string'||!r.tag_name.startsWith('desktop-v'))continue;const v=r.tag_name.slice(9),name=filename(v,platform,arch);if(!name||compare(v,current)<=0||!Array.isArray(r.assets))continue;const url=`https://github.com/${REPO}/releases/download/desktop-v${v}/${name}`;const asset=r.assets.find(a=>a?.name===name&&a.state==='uploaded'&&a.browser_download_url===url&&Number.isSafeInteger(a.size)&&a.size>0&&a.size<=1024*1024*1024&&/^sha256:[a-f0-9]{64}$/i.test(a.digest||''));if(!asset)continue;candidates.push({version:v,name,url,size:asset.size,digest:asset.digest.toLowerCase(),page:`${RELEASE_PAGE}/tag/desktop-v${v}`});}return candidates.sort((a,b)=>compare(b.version,a.version))[0]||null;}
async function check(current,platform,arch,request=fetch){if(!filename(current,platform,arch))throw Error('No installer channel for this OS or architecture');const r=await request(RELEASES,{headers:{Accept:'application/vnd.github+json','User-Agent':'CricketDesktop/'+current},redirect:'error',signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error('Release server returned '+r.status);const raw=await r.text();if(raw.length>2*1024*1024)throw Error('Release response too large');return choose(JSON.parse(raw),current,platform,arch);}
function approvedDownloadURL(raw){try{const u=new URL(raw);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&['github.com','release-assets.githubusercontent.com','objects.githubusercontent.com'].includes(u.hostname);}catch{return false;}}
async function download(release,directory,onProgress=()=>{},request=fetch){
 // Selection happens inside the main process. Still validate the full trusted release path and name.
 const names=[filename(release?.version,'win32','x64'),filename(release?.version,'darwin','arm64'),filename(release?.version,'darwin','x64')];
 if(!release||!names.includes(release.name)||!release.name||release.url!==`https://github.com/${REPO}/releases/download/desktop-v${release.version}/${release.name}`||!/^sha256:[a-f0-9]{64}$/.test(release.digest||'')||!Number.isSafeInteger(release.size)||release.size<=0||release.size>1024*1024*1024)throw Error('Invalid installer metadata');
 const folder=await fs.promises.mkdtemp(path.join(directory,'cricket-update-')),file=path.join(folder,release.name),temp=file+'.partial',signal=AbortSignal.timeout(15*60000);
 try{let url=release.url,response;for(let n=0;n<=5;n++){if(!approvedDownloadURL(url))throw Error('Unexpected installer download host');response=await request(url,{redirect:'manual',signal,headers:{'User-Agent':'CricketDesktop'}});if(![301,302,303,307,308].includes(response.status))break;const next=response.headers.get('location');if(!next||n===5)throw Error('Invalid installer redirect');await response.body?.cancel();url=new URL(next,url).href;}
 if(!response?.ok||!response.body)throw Error('Installer download failed');let received=0;const hash=crypto.createHash('sha256');let last=0;const meter=new Transform({transform(chunk,encoding,cb){received+=chunk.length;if(received>release.size)return cb(Error('Installer size mismatch'));hash.update(chunk);const t=Date.now();if(t-last>=250){last=t;onProgress(received,release.size);}cb(null,chunk);}});
 await pipeline(Readable.fromWeb(response.body),meter,fs.createWriteStream(temp,{flags:'wx',mode:0o600}),{signal});if(received!==release.size||'sha256:'+hash.digest('hex')!==release.digest)throw Error('Installer checksum mismatch');await fs.promises.rename(temp,file);onProgress(received,release.size);return file;
 }catch(e){await fs.promises.rm(folder,{recursive:true,force:true});throw e;}}
module.exports={RELEASE_PAGE,compare,filename,choose,check,download,approvedDownloadURL};
