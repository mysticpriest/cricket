'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(require.resolve('./main.js'),'utf8');
const fn=source.slice(source.indexOf('function quoHealthCode(){'),source.indexOf('function publishQuoHealth('));
function fixture(o={}){
 const wc={isDestroyed:()=>!!o.destroyed,isCrashed:()=>!!o.crashed,isLoadingMainFrame:()=>!!o.loading,getURL:()=>o.url||'https://my.quo.com'};
 const v={webContents:wc,getBounds:()=>({width:o.zero?0:800,height:600})},floating=o.minimized?{isDestroyed:()=>false,isVisible:()=>true,isMinimized:()=>true}:null;
 return vm.runInNewContext(fn+'\nquoHealthCode()',{
  win:{contentView:{children:o.orphan?[]:[v]}},views:o.missing?{}:{quo:v},health:{quo:o.state||'ready'},quoUnresponsive:!!o.unresponsive,config:{visible:{quo:!o.hidden}},editing:!!o.editing,
  floatingWindows:new Map(floating?[['quo',floating]]:[]),policy:{allowed:(_kind,url)=>url==='https://my.quo.com'}
 });
}
test('local Quo panel check separates visibility, navigation, network and renderer failure',()=>{
 assert.equal(fixture(),'PANEL_READY');for(const [o,code] of [[{missing:true},'PANEL_STOPPED'],[{crashed:true},'PANEL_STOPPED'],[{destroyed:true},'PANEL_STOPPED'],[{state:'stopped'},'PANEL_STOPPED'],[{unresponsive:true},'PANEL_UNRESPONSIVE'],[{state:'offline'},'PANEL_FAILED'],[{state:'failed'},'PANEL_FAILED'],[{loading:true},'PANEL_LOADING'],[{url:'https://signin.openphone.com'},'PANEL_SIGNIN'],[{hidden:true},'PANEL_HIDDEN'],[{zero:true},'PANEL_HIDDEN'],[{orphan:true},'PANEL_HIDDEN'],[{minimized:true},'PANEL_HIDDEN'],[{editing:true},'PANEL_HIDDEN']])assert.equal(fixture(o),code);
});
test('watchdog cancels the handoff token before returning so a late renderer cannot submit',async()=>{
 const fn=source.slice(source.indexOf('async function boundedHandoff('),source.indexOf('function dialReport('));
 const result=await vm.runInNewContext('let transferId=9;let report;'+fn+'\n(async()=>{await boundedHandoff(new Promise(()=>{}),9,"attempt");return {transferId,report};})()',{
  setTimeout:cb=>{queueMicrotask(cb);return 1;},clearTimeout:()=>{},dialReport:(code,attempt)=>{globalThis.__testReport=[code,attempt];}
 });assert.equal(result.transferId,10);assert.deepEqual(globalThis.__testReport,['handoff-timeout','attempt']);delete globalThis.__testReport;
});
