'use strict';
// Exercise native pure navigation model in normal backend CI, without installing Electron or building installers.
require('../desktop/workspace.test');
const test=require('node:test'),assert=require('node:assert/strict'),{spawnSync}=require('node:child_process'),path=require('node:path');
test('changed Office and Desktop entry scripts parse under Node',()=>{for(const file of ['calendar.js','docs.js','docs-format.js','forms.js','forms-logic.js','lists.js','lists-analysis.js','desktop/main.js','desktop/cricket-preload.js','desktop/shell.js','desktop/workspace.js']){const result=spawnSync(process.execPath,['--check',path.resolve(__dirname,'..',file)],{encoding:'utf8'});assert.equal(result.status,0,file+'\n'+result.stderr);}});
