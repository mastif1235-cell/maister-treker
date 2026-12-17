'use strict';
const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict');
const lock=fs.readFileSync('js/security-lock.js','utf8');
(async()=>{
 const elements={},events={},timers=new Map(),pending=[];
 let clock=10,unlockCount=0;
 function node(id){
  const set=new Set();
  return elements[id]??={classList:{add:k=>set.add(k),remove:k=>set.delete(k),contains:k=>set.has(k)},style:{},focus(){}};
 }
 const document={hidden:false,getElementById:node,body:node('body'),addEventListener:(k,h)=>events[k]=h};
 const ctx=vm.createContext({document,Date:{now:()=>clock},crypto:globalThis.crypto,MTAppLockCore:require('../js/app-lock-core'),
  setTimeout:(fn,ms)=>{timers.set(ms,fn);return ms;},clearTimeout:k=>timers.delete(k),localStorage:{getItem(){return null},removeItem(){}},
  settings:{appLockEnabled:true,appLockPasswordVerifier:'test',appLockBiometricEnabled:true,appLockCredentialId:'AQI='},
  window:{PublicKeyCredential:{}},navigator:{credentials:{get:()=>new Promise(r=>pending.push(r))}}});
 vm.runInContext(lock,ctx);
 const hidden=()=>node('lockScreen').classList.contains('hidden');
 const change=v=>{document.hidden=v;events.visibilitychange();};
 const answer=async()=>{pending.shift()({rawId:new Uint8Array([1,2]).buffer});await new Promise(setImmediate);};
 node('draft').value='test draft';
 ctx.showLockScreen(()=>unlockCount++);
 change(true);clock+=31000;change(false);
 await answer();assert(!hidden(),'late biometric result must not reopen an expired session');
 node('lockBiometricBtn').onclick();await answer();assert(hidden());assert.equal(unlockCount,1);
 change(true);clock+=10000;change(false);assert(hidden());assert(!node('body').classList.contains('mt-background'));
 timers.get(300000)();assert(!hidden());assert.equal(node('draft').value,'test draft');
 change(true);await answer();assert(!hidden());change(false);
 ctx.securityVerifyPassword=async v=>v==='synthetic';
 node('lockPasswordInput').value='synthetic';await node('lockUnlockBtn').onclick();
 assert(hidden());assert.equal(node('lockPasswordInput').value,'');assert.equal(node('draft').value,'test draft');
})().catch(e=>{console.error(e);process.exitCode=1;});
