'use strict';
(function(){
 const rates=Object.freeze({office:699,operations:1999,one:2499});
 function normalize(value){const n=Number(value);return Number.isFinite(n)?Math.max(1,Math.min(100,Math.round(n))):10;}
 function estimates(value){const seats=normalize(value);return Object.fromEntries(Object.entries(rates).map(([key,cents])=>[key,seats*cents]));}
 const format=cents=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(cents/100);
 if(typeof module==='object'&&module.exports){module.exports={rates,normalize,estimates,format};return;}
 const $=id=>document.getElementById(id),host=$('seat-estimator'),count=$('seat-count'),range=$('seat-range');if(!host||!count||!range)return;
 function render(value){const seats=normalize(value),totals=estimates(seats);count.value=range.value=String(seats);for(const [key,cents] of Object.entries(totals))$('seat-'+key).textContent=format(cents);}
 range.addEventListener('input',()=>render(range.value));
 count.addEventListener('input',()=>{if(count.validity.valid&&count.value!=='')render(count.value);});
 count.addEventListener('change',()=>render(count.value||range.value));
 render(count.value);host.hidden=false;
})();
