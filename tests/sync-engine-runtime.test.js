'use strict';
const assert=require('node:assert/strict');
const core=require('../js/sync-engine-core.js');
const {Engine}=require('../js/sync-engine-runtime.js');
function storage(seed={records:{}}){let value=JSON.parse(JSON.stringify(seed));let saves=0;return{load:async()=>JSON.parse(JSON.stringify(value)),save:async v=>{saves++;value=JSON.parse(JSON.stringify(v));},value:()=>value,saves:()=>saves};}
const payload=id=>({id,date:'23.08.2026',time:'10:00',content:'x',sum:1,tags:[]});
(async()=>{
  let online=false,sends=0;const db=storage();
  const engine=new Engine({core,storage:db,payload:(_entity,item)=>item,online:()=>online,transport:{send:async m=>{sends++;return{ok:true,confirmed:true,state:{revision:m.revision,tombstone:m.action==='deleteTicket'}};}}});
  await engine.init();
  await engine.recordDiff('ticket',[],[payload('t1')]);
  assert.equal(sends,0,'offline queues without network');assert.equal(core.pending(db.value()).length,1,'journal durable before send');
  online=true;const a=engine.flush(),b=engine.flush();assert.equal(a,b,'only one recovery loop');await a;assert.equal(sends,1);assert.equal(engine.pendingCount(),0);

  const pending=core.markAttempted(core.enqueue({records:{}},{entity:'ticket',id:'restart',payload:payload('restart')},()=> 'restart_request_abcdefghijkl'),'ticket','restart');
  const restartDb=storage(pending);let restartSends=0;
  const restarted=new Engine({core,storage:restartDb,payload:(_entity,item)=>item,online:()=>true,transport:{send:async m=>{restartSends++;return{ok:true,confirmed:true,state:{revision:m.revision,tombstone:false}};}}});
  await restarted.init();await restarted.loop;assert.equal(restartSends,1,'already-online startup recovers head');

  const offlineRestartPending=core.markAttempted(core.enqueue({records:{}},{entity:'ticket',id:'offline-restart',payload:payload('offline-restart')},()=> 'offline_restart_request_abcdefghijkl'),'ticket','offline-restart');
  const offlineRestartDb=storage(offlineRestartPending);let restartOnline=false,restartTransportOk=false,restartOnlineSends=0;const browserTimers=[];
  const nativeSetTimeout=globalThis.setTimeout,nativeClearTimeout=globalThis.clearTimeout;
  try{
    globalThis.setTimeout=function(fn,delay){assert.equal(this,globalThis,'browser timer keeps its Window/global receiver');const timer={id:browserTimers.length+1,fn,delay,cancelled:false};browserTimers.push(timer);return timer.id;};
    globalThis.clearTimeout=function(id){assert.equal(this,globalThis,'browser clearTimer keeps its Window/global receiver');const timer=browserTimers.find(item=>item.id===id);if(timer)timer.cancelled=true;};
    const offlineRestarted=new Engine({core,storage:offlineRestartDb,payload:(_entity,item)=>item,online:()=>restartOnline,transport:{send:async m=>{restartOnlineSends++;return restartTransportOk?{ok:true,confirmed:true,state:{revision:m.revision,tombstone:false}}:{ok:false,result:{status:'error',code:'NETWORK'}};}}});
    await offlineRestarted.init();assert.equal(restartOnlineSends,0,'offline cold start restores pending without sending');
    restartOnline=true;await offlineRestarted.flush();
    assert.equal(restartOnlineSends,1,'online event path starts one immediate Google send');
    assert.equal(browserTimers.length,1,'temporary online failure schedules browser backoff without Illegal invocation');
    assert.equal(browserTimers[0].delay,2000,'online recovery starts with two-second backoff');
    restartTransportOk=true;browserTimers[0].fn();await offlineRestarted.loop;
    assert.equal(restartOnlineSends,2,'restored transport sends pending exactly once after backoff');
    assert.equal(offlineRestarted.pendingCount(),0,'offline restart pending reaches zero automatically');
  } finally {
    globalThis.setTimeout=nativeSetTimeout;globalThis.clearTimeout=nativeClearTimeout;
  }

  let tail=core.enqueue({records:{}},{entity:'ticket',id:'tail',payload:payload('tail')},()=> 'head_request_abcdefghijkl');tail=core.markAttempted(tail,'ticket','tail');tail=core.enqueue(tail,{entity:'ticket',id:'tail',payload:{...payload('tail'),content:'edit'}},()=> 'tail_request_abcdefghijkl');
  const tailDb=storage(tail);let order=[];const tailEngine=new Engine({core,storage:tailDb,payload:(_entity,item)=>item,online:()=>true,transport:{send:async m=>{order.push(m.action);return{ok:true,confirmed:true,state:{revision:m.revision,tombstone:false}};}}});
  await tailEngine.init();await tailEngine.loop;assert.deepEqual(order,['addTicket','updateTicket'],'restart recovers head then tail serially');

  const stuckItem={entity:'ticket',id:'production-gap',action:'addTicket',revision:2,requestId:'stuck_request_abcdefghijkl',body:{...payload('production-gap'),action:'addTicket',revision:2}};
  const stuckDb=storage({records:{'ticket:production-gap':{entity:'ticket',id:'production-gap',committedRevision:1,tombstone:false,head:stuckItem,tail:null}}});
  const recoveredSends=[];
  const recoveryEngine=new Engine({core,storage:stuckDb,payload:(_entity,item)=>item,online:()=>true,transport:{send:async m=>{
    recoveredSends.push({action:m.action,revision:m.revision,id:m.id});
    if(m.revision===2)return{ok:false,result:{status:'error',code:'REVISION_GAP',state:{revision:0,rowIndex:-1,tombstone:false}}};
    return{ok:true,confirmed:true,state:{revision:1,tombstone:false}};
  }}});
  await recoveryEngine.init();await recoveryEngine.loop;
  assert.deepEqual(recoveredSends,[{action:'addTicket',revision:2,id:'production-gap'},{action:'addTicket',revision:1,id:'production-gap'}],'only exact missing-row addTicket gap is rebased once');
  assert.equal(recoveryEngine.pendingCount(),0,'recovered ticket is acknowledged normally');
  assert.equal(stuckDb.value().records['ticket:production-gap'].committedRevision,1,'recovered ticket commits revision one');

  const malformedItem={entity:'ticket',id:'malformed-rebase',action:'addTicket',revision:1,requestId:'malformed_request_abcdefghijkl',body:{...payload('malformed-rebase'),action:'addTicket',revision:2},attempted:true};
  const malformedDb=storage({records:{'ticket:malformed-rebase':{entity:'ticket',id:'malformed-rebase',committedRevision:0,tombstone:false,head:malformedItem,tail:null}}});
  const malformedSends=[];
  const malformedEngine=new Engine({core,storage:malformedDb,payload:(_entity,item)=>item,online:()=>true,transport:{send:async m=>{
    malformedSends.push({revision:m.revision,bodyRevision:m.body.revision,bodyAction:m.body.action,bodyId:m.body.id});
    if(m.body.revision===2)return{ok:false,result:{status:'error',code:'REVISION_GAP',state:{revision:0,rowIndex:-1,tombstone:false}}};
    return{ok:true,confirmed:true,state:{revision:1,tombstone:false}};
  }}});
  await malformedEngine.init();await malformedEngine.loop;
  assert.deepEqual(malformedSends,[
    {revision:1,bodyRevision:2,bodyAction:'addTicket',bodyId:'malformed-rebase'},
    {revision:1,bodyRevision:1,bodyAction:'addTicket',bodyId:'malformed-rebase'}
  ],'exact malformed revision-one rebase is rebuilt with a canonical revision-one body');
  assert.equal(malformedEngine.pendingCount(),0,'malformed recovered ticket is acknowledged normally');
  const malformedHead=core.recoverUncommittedAddTicketGap(
    {records:{'ticket:malformed-rebase':{entity:'ticket',id:'malformed-rebase',committedRevision:0,tombstone:false,head:malformedItem,tail:null}}},
    malformedItem,{revision:0,rowIndex:-1,tombstone:false},()=> 'fresh_request_abcdefghijkl'
  ).state.records['ticket:malformed-rebase'].head;
  assert.equal(malformedHead.revision,1,'malformed recovery preserves head revision one');
  assert.equal(malformedHead.body.revision,1,'malformed recovery rewrites body revision to one');
  assert.equal(malformedHead.body.action,'addTicket','malformed recovery preserves addTicket action');
  assert.equal(malformedHead.body.id,'malformed-rebase','malformed recovery preserves the entity id');
  const exactGapState={records:{'ticket:production-gap':{entity:'ticket',id:'production-gap',committedRevision:1,tombstone:false,head:stuckItem,tail:null}}};
  for(const server of [{revision:1,rowIndex:-1,tombstone:false},{revision:0,rowIndex:2,tombstone:false},{revision:0,rowIndex:-1,tombstone:true}]){
    const rejected=core.recoverUncommittedAddTicketGap(exactGapState,stuckItem,server,()=> 'unused_request_abcdefghijkl');
    assert.equal(rejected.recovered,false,'recovery rejects every non-exact server state');
    assert.deepEqual(rejected.state,exactGapState,'rejected recovery leaves the journal unchanged');
  }

  let transportOk=false,backoffSends=0,timerId=0;const timers=[];
  const backoffDb=storage();
  const backoffEngine=new Engine({core,storage:backoffDb,payload:(_entity,item)=>item,online:()=>true,retryDelays:[2000,5000,15000,30000],setTimeout:(fn,delay)=>{const timer={id:++timerId,fn,delay,cancelled:false};timers.push(timer);return timer.id;},clearTimeout:id=>{const timer=timers.find(item=>item.id===id);if(timer)timer.cancelled=true;},transport:{send:async m=>{backoffSends++;return transportOk?{ok:true,confirmed:true,state:{revision:m.revision,tombstone:false}}:{ok:false,result:{status:'error',code:'NETWORK'}};}}});
  await backoffEngine.init();await backoffEngine.recordDiff('ticket',[],[payload('backoff')]);await backoffEngine.loop;
  assert.equal(backoffSends,1,'transport failure performs only one immediate request');
  assert.equal(timers.length,1,'transport failure schedules one retry timer');
  assert.equal(timers[0].delay,2000,'automatic retry starts with two-second backoff');
  await Promise.resolve();await Promise.resolve();
  assert.equal(backoffSends,1,'microtasks do not create a request storm');
  for(const expectedDelay of [5000,15000,30000,30000]){
    timers[timers.length-1].fn();await backoffEngine.loop;
    assert.equal(timers[timers.length-1].delay,expectedDelay,'automatic retries advance and cap the backoff');
  }
  transportOk=true;timers[timers.length-1].fn();await backoffEngine.loop;
  assert.equal(backoffSends,6,'transport performs exactly one successful send after recovery');
  assert.equal(backoffEngine.pendingCount(),0,'successful delayed retry clears pending');

  transportOk=false;const manualTimers=[];let manualSends=0;
  const manualEngine=new Engine({core,storage:storage(),payload:(_entity,item)=>item,online:()=>true,retryDelays:[2000,5000,15000,30000],setTimeout:(fn,delay)=>{const timer={id:manualTimers.length+1,fn,delay,cancelled:false};manualTimers.push(timer);return timer.id;},clearTimeout:id=>{const timer=manualTimers.find(item=>item.id===id);if(timer)timer.cancelled=true;},transport:{send:async m=>{manualSends++;return transportOk?{ok:true,confirmed:true,state:{revision:m.revision,tombstone:false}}:{ok:false,result:{status:'error',code:'NETWORK'}};}}});
  await manualEngine.init();await manualEngine.recordDiff('ticket',[],[payload('manual')]);await manualEngine.loop;
  assert.equal(manualSends,1,'manual scenario begins with one failed request');
  transportOk=true;await manualEngine.flush();
  assert.equal(manualSends,2,'manual flush retries immediately without waiting for timer');
  assert.equal(manualTimers[0].cancelled,true,'manual flush cancels scheduled automatic retry');
  assert.equal(manualEngine.pendingCount(),0,'manual retry clears pending after success');

  const independentDb=storage();const independentCalls=[];
  const independentEngine=new Engine({core,storage:independentDb,payload:(_entity,item)=>item,online:()=>true,setTimeout:()=>1,clearTimeout:()=>{},transport:{send:async item=>{
    independentCalls.push(`${item.entity}:${item.id}:${item.revision}`);
    if(item.id==='A')return{ok:false,result:{status:'error',code:'VALIDATION_FAILED'}};
    return{ok:true,confirmed:true,state:{revision:item.revision,tombstone:false}};
  }}});
  await independentEngine.init();
  await independentEngine.recordDiff('ticket',[],[payload('A'),payload('B')]);
  await independentEngine.recordDiff('shift',[],[{id:'S',date:'23.08.2026',hours:8,coworker:'Сам'}]);
  await independentEngine.loop;
  assert.deepEqual(independentCalls,['ticket:A:1','ticket:B:1','shift:S:1'],'failed ticket does not block an independent ticket or shift');
  assert.equal(independentCalls.filter(value=>value.startsWith('ticket:A')).length,1,'failed entity is attempted only once per flush');
  assert.deepEqual(core.pending(independentDb.value()).map(item=>`${item.entity}:${item.id}`),['ticket:A'],'only the failed entity remains pending');

  let sameEntity=core.enqueue({records:{}},{entity:'ticket',id:'A',payload:payload('A')},()=> 'same_head_request_abcdefghijkl');
  sameEntity=core.markAttempted(sameEntity,'ticket','A');
  sameEntity=core.enqueue(sameEntity,{entity:'ticket',id:'A',payload:{...payload('A'),content:'tail'}},()=> 'same_tail_request_abcdefghijkl');
  const sameCalls=[];const sameDb=storage(sameEntity);
  const sameEngine=new Engine({core,storage:sameDb,payload:(_entity,item)=>item,online:()=>true,setTimeout:()=>1,clearTimeout:()=>{},transport:{send:async item=>{sameCalls.push(item.revision);return{ok:false,result:{status:'error',code:'VALIDATION_FAILED'}};}}});
  await sameEngine.init();await sameEngine.loop;
  assert.deepEqual(sameCalls,[1],'failed head blocks its own tail and is not retried in the same flush');
  assert.equal(core.pending(sameDb.value())[0].revision,1,'failed head remains first for its entity');
  console.log('PASS durable-before-send/offline-online/single-loop/startup head/head+tail recovery');
})().catch(e=>{console.error(e);process.exitCode=1;});
