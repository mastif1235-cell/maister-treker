const assert=require('assert'),fs=require('fs'),path=require('path'),vm=require('vm');
const root=path.resolve(__dirname,'..'),read=file=>fs.readFileSync(path.join(root,file),'utf8');

const values=new Map(),localStorage={getItem:key=>values.get(key)||null,setItem:(key,value)=>values.set(key,String(value)),removeItem:key=>values.delete(key)};
const context={localStorage,module:{exports:{}},globalThis:null};context.globalThis=context;vm.createContext(context);vm.runInContext(read('js/maptiler-local-config.js'),context);
const config=context.module.exports;
assert.equal(config.hasKey(),false,'KEY-1 starts without a key');
const settingsBefore='{"theme":"dark"}';values.set('settings',settingsBefore);
assert.equal(config.saveKey('  local-user-key  '),true);assert.equal(config.getKey(),'local-user-key','KEY-2 trims and reads only the device-local key');
assert.equal(values.get('settings'),settingsBefore,'saving a map key must not modify ordinary settings');
assert.deepEqual([...values.entries()].filter(([,value])=>value==='local-user-key'),[[config.KEY_STORAGE,'local-user-key']]);
assert.equal(config.saveLayer('satellite'),true);assert.equal(config.getLayer(),'satellite');
assert.equal(config.clearKey(),true);assert.equal(config.hasKey(),false,'KEY-6 clears the key');assert.equal(config.getLayer(),'satellite','layer preference is separate');

const {loaded,cached}=require('./helpers/startup-modules.cjs');
const html=read('index.html'),settings=loaded.filter(file=>/^js\/settings.*\.js$/.test(file)).map(read).join('\n'),backup=read('js/backup-system.js'),telegram=read('js/photo-telegram-domain.js');
assert.match(html,/id="mapTilerKeyInput"[^>]+type="password"|type="password"[^>]+id="mapTilerKeyInput"/);
assert.match(html,/img-src[^;]+https:\/\/api\.maptiler\.com/);assert.match(html,/connect-src[^;]+api\.maptiler\.com/,'MapLibre raster requests use the restricted official MapTiler origin');
assert.ok(loaded.indexOf('js/maptiler-local-config.js')>=0 && loaded.indexOf('js/maptiler-local-config.js')<loaded.indexOf('js/tools-map.js'));assert.ok(cached.includes('js/maptiler-local-config.js'));
const withoutMapControls=settings.replace(/\bMTMapTilerLocal(?:\?\.|\.)(?:hasKey|saveKey|clearKey|saveLayer)\b/g,'');
assert.doesNotMatch(withoutMapControls,/mt-maptiler-key-v1|MTMapTilerLocal/,
  'settings UI can check existence, write and clear, but never read a raw device key');
for(const [name,source] of [['backup',backup],['telegram',telegram]])assert.doesNotMatch(source,/mt-maptiler-key-v1|MTMapTilerLocal/,`KEY-3/4/5 ${name} path cannot access device key`);
assert.doesNotMatch(read('app.js'),/mt-maptiler-key-v1|MTMapTilerLocal/,'ticket/sync model cannot access key');
console.log('PASS v91 BYOK local storage, no-leak boundaries, UI, CSP, asset wiring');
