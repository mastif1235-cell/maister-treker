// Test-only rehearsal. Never read production stores or enable a migration.
'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync('js/backup-system.js','utf8');
function device(){
 const ctx=vm.createContext({module:{exports:{}},TextEncoder,TextDecoder,btoa,atob,crypto:globalThis.crypto});
 vm.runInContext(source,ctx);return Object.assign(ctx.module.exports,{parse:vm.runInContext('JSON.parse',ctx)});
}
(async()=>{
 const data={app:'master-tracker',tickets:[{id:'1',note:'TEST-ONLY',photos:['idb:demo'],geoRecordedAt:1800000000000,geoAccuracy:8,geoSource:'gps'}],
   shifts:[{id:'2',hours:7}],photoData:{'idb:demo':'data:image/png;base64,QUJD'},draft:{note:'DRAFT-ONLY'},
   networkPoints:[{id:'fake',lat:10,lng:10}],syncJournal:{records:{}}};
 const pass='synthetic recovery test';let original=JSON.stringify(data);
 const vault=device(),fresh=device();
 const envelope=await vault.encrypt(vault.parse(original),pass);
 const disk=JSON.stringify(envelope);
 for(const s of ['TEST-ONLY','DRAFT-ONLY','data:image/png',pass])assert(!disk.includes(s));
 const active={slot:'source'},slots={source:original,staged:disk};
 async function promote(password,interrupt){
  const restored=await fresh.decrypt(fresh.parse(slots.staged),password);
  assert.deepEqual(JSON.parse(JSON.stringify(restored)),data);
  if(interrupt)throw Error('interrupted');
  active.slot='staged';
 }
 await assert.rejects(promote('incorrect',false));assert.equal(active.slot,'source');
 await assert.rejects(promote(pass,true),/interrupted/);assert.equal(slots[active.slot],original);
 slots.staged=disk.slice(0,-20);await assert.rejects(promote(pass,false));assert.equal(active.slot,'source');
 slots.staged=disk;await promote(pass,false);assert.equal(active.slot,'staged');
})().catch(e=>{console.error(e);process.exitCode=1;});
