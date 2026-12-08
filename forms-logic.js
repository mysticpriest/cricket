'use strict';
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.CricketFormLogic=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
function active(questions,answers,index){const q=questions[index],c=q?.condition;if(!c)return true;return Number.isInteger(c.question)&&c.question>=0&&c.question<index&&active(questions,answers,c.question)&&answers[c.question]===c.equals;}
function valid(questions,index,c){if(!c||typeof c!=='object'||Array.isArray(c)||!Number.isInteger(c.question)||c.question<0||c.question>=index)return false;const source=questions[c.question];return !!source&&(source.type==='choice'&&Array.isArray(source.options)&&source.options.includes(c.equals)||source.type==='rating'&&Number.isInteger(c.equals)&&c.equals>=1&&c.equals<=5);}
return {active,valid};
});