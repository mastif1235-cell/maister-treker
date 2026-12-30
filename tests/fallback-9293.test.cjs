'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync('js/ticket-state-storage.js','utf8');
(async()=>{
 for(const api of ['saveTickets','saveTicketsLocalOnly'])for(const mode of ['throw','reject']){
   let started=false,finished=false;
   const gate=Promise.withResolvers();
   const c=vm.createContext({tickets:[{id:'demo',password:'synthetic'}],ticketsRevision:0,
     syncTicketsSnapshot:[],syncEngine:null,showToast(){},
     MTSubscriberVault:{async localWrite(key){
       assert.equal(key,'pendingTicketsFallback');started=true;
       await gate.promise;finished=true;
     }}});
   vm.runInContext(source,c);
   c.ticketsStorePersistSafely=()=>{if(mode==='throw')throw Error('stop');return Promise.reject(Error('stop'))};
   let done=false;
   const pending=c[api]().then(result=>{done=true;return result});
   await new Promise(r=>setImmediate(r));
   assert(started);assert(!done);
   gate.resolve();
   assert.equal(await pending,false);
   assert(finished);
 }
 console.log('PASS both save paths await emergency storage on synchronous and asynchronous errors');
})().catch(e=>{console.error(e);process.exitCode=1});
