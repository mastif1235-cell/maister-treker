'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),crypto=require('node:crypto');
const {files,names,output,cache}=require('../scripts/build-startup.cjs')();
const read=n=>files.get(n).toString();
function load(order){
 const events=[],storage={getItem:()=>null,setItem(){},removeItem(){}};
 const listen=name=>events.push(name);
 const document={readyState:'loading',hidden:false,addEventListener:listen,removeEventListener(){},getElementById:()=>null,querySelectorAll:()=>[],querySelector:()=>null,documentElement:{dataset:{},style:{}},body:{classList:{add(){},remove(){}}}};
 const c=vm.createContext({crypto:crypto.webcrypto,performance:{mark(){},now:()=>100},atob,btoa,AbortController,TextEncoder,TextDecoder,URL,URLSearchParams,location:new URL('https://test.invalid/'),navigator:{onLine:false},localStorage:storage,sessionStorage:storage,document,addEventListener:listen,removeEventListener(){},setTimeout(){},clearTimeout(){},setInterval(){},clearInterval(){},requestAnimationFrame(){},matchMedia:()=>({matches:false,addEventListener(){}})});
 c.window=c;c.self=c;
 for(const n of order)vm.runInContext(read(n),c,{filename:n});
 assert.equal(c.MTAppRuntimeRevision,JSON.parse(read('runtime-proof.json')).cacheName.match(/runtime-\d+$/)[0]);
 assert.equal(typeof c.init,'function');
 assert.equal(typeof c.ensureAppUnlocked,'function');
 return [Object.keys(c).sort(),events,vm.runInContext('JSON.stringify([settings.theme,settings.appLockEnabled,tickets.length])',c)];
}
test('same global exports and event registration before DOMContentLoaded',()=>{
 const before=load(names);assert.deepEqual(load(output),before);
});
test('startup script order, integrity and release assets agree',()=>{
 assert.ok(output.length<40);assert.deepEqual(output.slice(0,2),names.slice(0,2));
 for(const n of ['index.html','sw.js',...output])assert.ok(require('node:fs').readFileSync(n).equals(files.get(n)),n);
 const tags=[...read('index.html').matchAll(/<script src="([^"]+)" integrity="sha256-([^"]+)"/g)];
 assert.deepEqual(tags.map(m=>m[1]),output);
 for(const [,n,h] of tags)assert.equal(crypto.createHash('sha256').update(files.get(n)).digest('base64'),h);
 const proof=JSON.parse(read('runtime-proof.json'));
 for(const [p,h] of Object.entries(proof.assets))assert.equal(crypto.createHash('sha256').update(files.get(p.slice(2))).digest('hex'),h);
});
test('worker requires all startup scripts and fails installation on missing bundle',async()=>{
 const c=vm.createContext({self:{addEventListener(){}},URL,Request});
 vm.runInContext(read('sw.js'),c);
 assert.deepEqual(Array.from(vm.runInContext('CORE_ASSETS',c)),cache);
 const cached=new Set(cache);
 for(const p of cached)assert.ok(p==='./'||files.has(p.slice(2)),p);
 const mock={match:async p=>cached.has(p)?{...require('./sw-response.cjs')(p),text:async()=>read('index.html')}:null};
 await c.mtAssertBootRuntimeComplete(mock);
 for(const n of output){
  cached.delete('./'+n);
  await assert.rejects(c.mtAssertBootRuntimeComplete(mock),/MT_BOOT_RUNTIME_INCOMPLETE/);
  cached.add('./'+n);
 }
});
test('install pins bytes on both request paths and discards a mixed release',async()=>{
 for(const corrupt of [null,'./app.js','./index.html','./'+output.find(n=>n.startsWith('js/boot-'))]){
  const handlers={},deleted=[],cached=new Set();
  let activated=false,done;
  const add=async req=>{
   const key=req.url.slice(2)||'index.html';
   if(output.includes(key)||key==='index.html'||key==='styles.css'){
    const bytes=req.url===corrupt?Buffer.from('stale'):files.get(key);
    assert.equal(req.integrity,'sha256-'+crypto.createHash('sha256').update(bytes).digest('base64'));
   }
   cached.add(req.url);
  };
  const target={add,addAll:async requests=>{for(const req of requests)await add(req);},
    match:async key=>cached.has(key)?{...require('./sw-response.cjs')(key),text:async()=>read('index.html')}:null};
  const c={URL,Request:class{constructor(url,opts){this.url=url;Object.assign(this,opts);}},
    self:{addEventListener:(n,f)=>handlers[n]=f,skipWaiting:()=>{activated=true;}},
    caches:{open:async()=>target,delete:async name=>deleted.push(name)}};
  vm.runInNewContext(read('sw.js'),c);
  handlers.install({waitUntil:p=>{done=p;}});
  if(corrupt)await assert.rejects(done);else await done;
  assert.equal(activated,!corrupt);
  assert.deepEqual(deleted,corrupt?[JSON.parse(read('runtime-proof.json')).cacheName]:[]);
 }
});
