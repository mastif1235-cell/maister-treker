'use strict';
const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const read=p=>fs.readFileSync(p,'utf8');
(async()=>{
  const c=vm.createContext({self:{addEventListener(){}},URL,Request,Response});
  vm.runInContext(read('sw.js'),c);
  const [core,hashes]=vm.runInContext('[CORE_ASSETS,MT_INSTALL_INTEGRITY]',c);
  assert.deepEqual(Object.keys(hashes),Array.from(core));
  for(const asset of core)assert.equal(hashes[asset],'sha256-'+crypto.createHash('sha256').update(fs.readFileSync(asset==='./'?'index.html':asset)).digest('base64'));
  assert(!c.mtValidType('./app.js',new Response('script',{headers:{'Content-Type':'text/html'}})));
  let req,timer;
  const db=vm.createContext({indexedDB:{open(){return req={};}},setTimeout(fn,ms){assert.equal(ms,8000);timer=fn;},clearTimeout(){}});
  vm.runInContext(read('js/storage-registry.js'),db);
  let closed=0,invalid=0;
  const open=()=>db.mtOpenDatabase('synthetic',1,()=>{},()=>invalid++);
  for(const reason of ['blocked','timeout','error']){
    const pending=open();
    if(reason==='timeout')timer();
    else if(reason==='blocked')req.onblocked();
    else{req.error=Error('OPEN');req.onerror();}
    await assert.rejects(pending,/IDB_BLOCKED|IDB_TIMEOUT|OPEN/);
    req.result={close(){closed++;}};req.onsuccess();
  }
  const pending=open();req.result={close(){closed++;}};req.onsuccess();
  (await pending).onversionchange();
  assert.equal(closed,4);assert.equal(invalid,1);
  const notices=[];
  const storage={estimate:async()=>({quota:100000000,usage:0}),persisted:async()=>true};
  const u=vm.createContext({navigator:{storage},showToast:m=>notices.push(m),sessionStorage:{getItem(){},setItem(){}}});
  vm.runInContext(read('js/storage-orchestration.js'),u);
  await u.mtStorageNotice();assert.equal(notices.length,0);
  storage.persisted=async()=>false;await u.mtStorageNotice();assert.match(notices.pop(),/очистити/);
  storage.estimate=async()=>({quota:100,usage:98});await u.mtStorageNotice();assert.match(notices.pop(),/Мало місця/);
  console.log('PASS',core.length,'SRI pins, MIME, IDB failure, timeout, blocked, late close, versionchange, storage notices');
})().catch(e=>{console.error(e);process.exitCode=1;});
