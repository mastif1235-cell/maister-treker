const core=require('../js/sync-engine-core'),{Engine}=require('../js/sync-engine-runtime'),assert=require('node:assert/strict');
const uuid=()=>crypto.randomUUID();
const create=id=>({entity:'ticket',id,payload:{value:1}});
const original=core.enqueueBatch(null,['b','c'].map(create),uuid),before=JSON.stringify(original);
const a=core.markAttempted(original,'ticket','b');
const b=core.acknowledge(a,'ticket','b',1);
assert.equal(a.records['ticket:c'],b.records['ticket:c']);
assert.ok(a.records['ticket:b'].head.attempted);assert.equal(JSON.stringify(original),before);
assert.equal(b.records['ticket:b'].head,null);
(async()=>{
 let online=false,disk=original;
 const sent=[];
 const e=await new Engine({core,concurrency:1,online:()=>online,storage:{load:async()=>disk,save:async s=>{disk=structuredClone(s)}},
 transport:{send:async item=>{
   assert.ok(disk.records['ticket:'+item.id].head.attempted);
   sent.push(item.id);
   if(item.id==='b')await e.persistTransition(s=>core.enqueue(s,create('a'),uuid));
   return {ok:true,confirmed:true,state:{revision:item.revision}};
 }}}).init();
 online=true;await e.flush();assert.deepEqual(sent,['b','a','c']);assert.equal(e.pendingCount(),0);
})().catch(e=>{console.error(e);process.exit(1)});
