'use strict';
const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict');
const {Engine}=require('../js/sync-engine-runtime'),core=require('../js/sync-engine-core');
const source=['storage-registry','local-state-storage','storage-orchestration'].map(n=>fs.readFileSync('js/'+n+'.js','utf8')).join('\n');
const key='mtPendingShiftDiffV1',row=hours=>[{id:'7',hours,date:'01.01.2027',coworker:'test'}];
async function test(mode){
 let journal={records:{}},fail=true,disk=new Map(),interrupted;
 const storage={getItem:k=>disk.get(k)??null,removeItem:k=>disk.delete(k),setItem(k,v){
   if((mode==='quota'&&k===key)||(mode==='fallback'&&k==='shifts'))throw Error('quota');
   disk.set(k,v);if(k===key)interrupted=new Map(disk);
 }};
 function boot(){
   const syncEngine=new Engine({core,storage:{save:async state=>{if(fail)throw Error('journal');journal=state;}},online:()=>false,payload:(_,s)=>s});
   syncEngine.state=journal;
   const ctx=vm.createContext({localStorage:storage,syncEngine,shiftsRevision:0,showToast(){}});
   vm.runInContext(source+'\nvar shifts=loadShiftsWithFallback(),syncShiftsSnapshot=structuredCopy(shifts);function structuredCopy(v){return JSON.parse(JSON.stringify(v))}',ctx);
   return ctx;
 }
 let c=boot();const first=await c.saveShiftList(row(7));
 if(mode==='quota'){assert(!first.local);assert(!disk.has('shifts'));return;}
 if(mode==='fallback')assert.equal(first.local,'fallback');
 if(mode==='early'){disk=interrupted;fail=false;await boot().mtRecoverShiftIntent();assert(!disk.has(key));assert(!journal.records['shift:7']);return;}
 if(mode==='queued'){const raw=disk.get(key);fail=false;await boot().mtRecoverShiftIntent();disk.set(key,raw);}
 if(mode==='undo'){await c.saveShiftList([]);fail=false;await boot().mtRecoverShiftIntent();assert(!disk.has(key));assert(!journal.records['shift:7']);return;}
 if(mode==='second'||mode==='retry'){
   c=boot();await c.mtRecoverShiftIntent();
   assert((await c.saveShiftList(row(9))).local);
   if(mode==='second')disk=interrupted;
 }
 fail=false;c=boot();await c.mtRecoverShiftIntent();
 const r=journal.records['shift:7'];assert.equal(r.head.body.hours,mode==='retry'?9:7);assert(!r.tail);assert(!disk.has(key));
}
(async()=>{for(const m of ['quota','early','fallback','queued','second','retry','undo'])await test(m);})().catch(e=>{console.error(e);process.exitCode=1;});
