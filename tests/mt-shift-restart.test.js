'use strict';
const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict');
const {Engine}=require('../js/sync-engine-runtime'),core=require('../js/sync-engine-core');
const source=fs.readFileSync('js/storage-orchestration.js','utf8');
async function run(before,after,action,conflict=false){
 const disk=new Map(),warnings=[];
 let journal={records:before.length?{'shift:7':{entity:'shift',id:'7',committedRevision:1,head:null,tail:null}}:{}};
 const localStorage={getItem:k=>disk.get(k)??null,setItem:(k,v)=>disk.set(k,v),removeItem:k=>disk.delete(k)};
 function boot(rows,fail){
  const syncEngine=new Engine({core,storage:{save:async state=>{if(fail)throw Error('mock');journal=state;}},online:()=>false,payload:(_,s)=>s});
  syncEngine.state=journal;
  const c=vm.createContext({syncEngine,localStorage,shifts:rows,syncShiftsSnapshot:rows,shiftsRevision:0,
    readConfirmedShiftsFallback:()=>null,PENDING_SHIFTS_FALLBACK_KEY:'pending',CONFIRMED_SHIFTS_FALLBACK_KEY:'confirmed',showToast:t=>warnings.push(t)});
  vm.runInContext(source,c);return c;
 }
 const result=await boot(before,true).saveShiftList(after);
 assert(result.local&&!result.queued);
 const diskRows=JSON.parse(disk.get('shifts'));assert.deepEqual(diskRows,after);
 if(conflict)journal.records['shift:7'].committedRevision++;
 const restart=boot(diskRows,false);
 await restart.mtRecoverShiftIntent();
 if(conflict){assert.equal(warnings.length,1);assert(!journal.records['shift:7'].head);return;}
 const head=journal.records['shift:7'].head;
 assert.equal(head.action,action);if(after.length)assert.equal(head.body.hours,7);
 await boot(diskRows,false).mtRecoverShiftIntent();
 assert.equal(journal.records['shift:7'].head.requestId,head.requestId);assert(!journal.records['shift:7'].tail);
 assert(!disk.has('mtPendingShiftDiffV1'));
}
(async()=>{
 const old=[{id:'7',hours:3}],next=[{id:'7',hours:7}];
 await run([],next,'addShift');await run(old,next,'updateShift');await run(old,[],'deleteShift');await run(old,next,null,true);
})().catch(e=>{console.error(e);process.exitCode=1;});
