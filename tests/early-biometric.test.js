'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const read=file=>fs.readFileSync(file,'utf8');
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function boot(extra={}){
 const calls=[],elements={},marks=[],doc=new EventTarget(),win=new EventTarget();
 const settings={appLockEnabled:true,appLockPasswordVerifier:'fake',appLockBiometricEnabled:true,appLockCredentialId:'AQI=',...extra};
 const el=id=>elements[id]??={classList:{add(){},remove(){},contains(){return false;}},style:{}};
 Object.assign(doc,{hidden:false,getElementById:el,body:el('body')});
 win.PublicKeyCredential=function(){};
 const c=vm.createContext({document:doc,window:win,settings,crypto:require('node:crypto').webcrypto,TextEncoder,AbortController,atob,btoa,
   clearTimeout(){},setTimeout(){},addEventListener(){},localStorage:{getItem:k=>k==='settings'?JSON.stringify(settings):null,removeItem(){}},
   performance:{now:()=>c.now,mark:m=>marks.push(m)},now:10,
   navigator:{credentials:{get:opts=>new Promise((resolve,reject)=>calls.push({opts,resolve,reject}))}}});
 const run=src=>vm.runInContext(src,c);
 run(read('js/early-biometric.js'));
 function start(){
  run(read('js/app-lock-core.js'));run(read('js/security-lock.js'));
  c.ensureAppUnlocked().then(()=>c.open=true);
 }
 return {c,doc,calls,start,el,marks,run};
}
const ok={rawId:new Uint8Array([1,2]).buffer};
test('early prompt is second script, verified once at the original gate',async()=>{
 const scripts=[...read('index.html').matchAll(/<script src="([^"]+)"/g)];
 assert.equal(scripts[1][1],'js/early-biometric.js');
 const b=boot();assert.equal(b.calls.length,1);
 assert.equal(b.calls[0].opts.publicKey.userVerification,'required');
 assert.equal(b.calls[0].opts.publicKey.challenge.length,32);
 b.calls[0].resolve(ok);await tick();assert.ok(!b.c.open);
 b.start();await tick();assert.ok(b.c.open);assert.equal(b.calls.length,1);
 b.c.showLockScreen(()=>{});assert.equal(b.calls.length,2);
});
for(const mode of ['wrong ID','cancel','hidden','expired','changed ID']){
 test(mode+' cannot open the app',async()=>{
  const b=boot();b.start();
  if(mode==='hidden'){b.doc.hidden=true;b.doc.dispatchEvent(new Event('visibilitychange'));b.doc.hidden=false;assert.ok(b.calls[0].opts.signal.aborted);}
  if(mode==='expired')b.c.now=31000;
  if(mode==='changed ID')b.c.settings.appLockCredentialId='AwQ=';
  if(mode==='cancel')b.calls[0].reject(Error('cancelled'));
  else b.calls[0].resolve(mode==='wrong ID'?{rawId:new Uint8Array([3]).buffer}:ok);
  await tick();assert.ok(!b.c.open);assert.equal(b.calls.length,1);
  b.el('lockBiometricBtn').onclick();assert.equal(b.calls.length,2);
 });
}
test('password-only and disabled lock make no early request',async()=>{
 for(const extra of [{appLockEnabled:false},{appLockBiometricEnabled:false},{appLockPasswordVerifier:''}]){
  const b=boot(extra);b.start();await tick();assert.equal(b.calls.length,0);
  if(extra.appLockBiometricEnabled===false)assert.ok(!b.c.open);
 }
});
test('password fallback closes outstanding early request',async()=>{
 const b=boot();b.start();b.run('securityVerifyPassword=async()=>true;securityResetThrottle=()=>{};securityLoadThrottle=()=>({})');
 b.el('lockPasswordInput').value='synthetic';await b.el('lockUnlockBtn').onclick();await tick();
 assert.ok(b.c.open);assert.ok(b.calls[0].opts.signal.aborted);
});
