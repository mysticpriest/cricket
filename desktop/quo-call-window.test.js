'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(require.resolve('./main.js'),'utf8');
test('embedded Quo disables unsupported document PiP before the provider loads, without weakening renderer security',()=>{
 const declarations=source.slice(source.indexOf('const prefs='),source.indexOf('const routes='));
 const result=vm.runInNewContext(declarations+'\n({prefs,quoPrefs})');
 assert.equal(result.quoPrefs.disableBlinkFeatures,'DocumentPictureInPictureAPI');
 assert.equal(result.prefs.disableBlinkFeatures,undefined);
 for(const k of ['nodeIntegration','contextIsolation','sandbox','webSecurity','allowRunningInsecureContent','webviewTag'])assert.equal(result.quoPrefs[k],result.prefs[k]);
 const create=source.slice(source.indexOf('function createView(kind)'),source.indexOf("ipcMain.on('desktop:crm-tel'"));
 assert.match(create,/new WebContentsView\(\{webPreferences:\{\.\.\.\(kind==='quo'\?quoPrefs:prefs\),session:ses/);
 const protect=source.slice(source.indexOf('function protect('),source.indexOf('function createView('));
 assert.match(protect,/webPreferences:\{\.\.\.\(kind==='quo'\?quoPrefs:prefs\),session:wc\.session\}/);
});
