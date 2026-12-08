'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
test('solution marketing tabs and mega menus remain accessible without simulations',()=>{const h=read('landing/index.html'),j=read('landing/app.js');for(const id of ['sales','operate','team']){assert.match(h,new RegExp('id="benefit-tab-'+id+'"'));assert.match(h,new RegExp('id="benefit-'+id+'" role="tabpanel"'));}assert.match(h,/class="mega"/);assert.match(j,/selectBenefit/);assert.match(j,/other\.open=false/);assert.doesNotMatch(h,/(?:src|href)="https?:\/\/[^"]*getweave\.com/i);});
