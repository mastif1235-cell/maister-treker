'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {Engine}=require('../js/sync-engine-runtime'),core=require('../js/sync-engine-core');
const {createSyncer}=require('../js/address-book-sync');
for(const code of ['AUTH_FAILED','HTTP_429'])test('S03 restart '+code,async()=>{
  let calls=0,db={records:{}},online=false;
  const timers=[],storage={load:async()=>structuredClone(db),save:async s=>{db=structuredClone(s);}};
  const spawn=()=>new Engine({storage,core,payload:(_,x)=>x,online:()=>online,
    setTimeout:(_,ms)=>timers.push(ms),clearTimeout(){},
    transport:{send:async()=>{calls++;return {ok:false,result:{code,retryAt:code==='HTTP_429'?Date.now()+3600000:0}};}}}).init();
  const e=await spawn();
  await e.recordDiff('ticket',[],[{id:'test1'}]);online=true;await e.flush();
  const reload=await spawn();await reload.loop;
  await reload.flush();assert.equal(calls,1);assert.equal(reload.pendingCount(),1);
  if(code==='AUTH_FAILED'){
    assert.equal(timers.length,0);await reload.resetAuthorization();await reload.flush();assert.equal(calls,2);
  }else assert.ok(timers.length>=2&&timers.every(ms=>ms>3500000));
});
test('S20 retry only local receipt after quota recovery',async()=>{
  let calls=0,canSave=false,local=null,retry;
  const city={id:crypto.randomUUID(),name:'Place'};
  const sync=createSyncer({getBook:()=>({cities:[city],streets:[]}),getConfig:()=>({ready:true,backendUrl:'https://local.invalid',bearer:'test'}),
    storage:{getItem:()=>local,setItem:(_,v)=>{if(!canSave)throw Error('quota');local=v;}},
    fetchImpl:async()=>{calls++;return Response.json({ok:true,cities:1,streets:0,dropped:0});},
    setTimer:(fn,ms)=>{if(ms===3000)retry=fn;},clearTimer(){}});
  const result=await sync.flush();assert.equal(result.ok,false);assert.equal(result.delivered,true);
  assert.equal(sync.status().pending,true);canSave=true;retry();
  assert.equal(sync.status().pending,false);await sync.flush();assert.equal(calls,1);
});
test('S02 incomplete receipts stop after three delayed retries',async()=>{
  let db={records:{}},calls=0;
  const timers=[];
  const engine=await new Engine({core,storage:{load:async()=>db,save:async s=>{db=s;}},
    online:()=>true,payload:(_,x)=>x,setTimeout:fn=>timers.push(fn),clearTimeout(){},
    transport:{send:async()=>{calls++;return {ok:true};}}}).init();
  await engine.recordDiff('ticket',[],[{id:'case1'}]);await engine.loop;
  for(let i=0;i<3;i++){timers.shift()();await engine.loop;}
  assert.equal(calls,4);assert.equal(timers.length,0);assert.equal(core.pending(db).length,1);
});
