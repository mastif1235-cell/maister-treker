'use strict';
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const core=require('../js/sync-engine-core.js'),{Engine}=require('../js/sync-engine-runtime.js');
(async()=>{
 let marker,journal={records:{}},disk=[{id:'old'}],fail=false;
 const storage={load:async()=>journal,beginRestore:async previous=>{marker={kind:'restore',previous:structuredClone(previous)};},finishRecovery:async()=>{marker=null;},recovery:async()=>structuredClone(marker),
 save:async(next,opts)=>{assert.equal(opts.commitRestore,true);if(fail)throw Error('disk');journal=next;marker=null;}};
 const engine=await new Engine({core,storage,online:()=>false,onChange(){throw Error('render')}}).init();
 const c=vm.createContext({window:{},TextEncoder,TextDecoder,console,syncEngine:engine,tickets:disk,shifts:[],syncTicketsSnapshot:disk,syncShiftsSnapshot:[],MTSingleWriterLock:{canWrite:()=>true,warn:()=>true},MTSyncJournalStorage:storage,loadPendingTicketsFallback:()=>null,hasConfirmedShiftsFallback:()=>false,localStorage:{removeItem(){}},PENDING_TICKETS_FALLBACK_KEY:'fallback',showToast(){},ticketsDbPut:async rows=>{disk=rows;return true;}});
 for(const name of ['restore-from-sheets','backup-system'])vm.runInContext(fs.readFileSync('js/'+name+'.js','utf8'),c);
 const apply=c.MTSheetsRestoreRuntime.mtApplyRestore;
 const opts={deps:{},baselines:[{entity:'ticket',id:'t',revision:3}]};
 assert.equal((await apply(opts)).ok,true);assert.equal(marker,null);assert.equal(journal.records['ticket:t'].committedRevision,3);
 fail=true;assert.equal((await apply(opts)).ok,false);assert.equal(marker,null);
 await storage.beginRestore({tickets:disk});disk=[{id:'partial'}];
 await c.mtRecoverLocalWrite();assert.equal(disk[0].id,'old');assert.equal(marker,null);
 c.syncEngine={state:{records:{}},seedBaselines:async()=>{throw Error('seed');},replaceState:async()=>{throw Error('rollback');}};
 const result=await apply(opts);assert.ok(result.rollbackFailed.includes('журнал синхронізації'));assert.equal(c.syncEngine.restoreBlocked,true);
 console.log('PASS notification after commit, journal rollback, process restart and interrupted restore');
})().catch(e=>{console.error(e);process.exitCode=1});
