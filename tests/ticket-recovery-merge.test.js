'use strict';
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const src=fs.readFileSync('js/ticket-state-storage.js','utf8');
const backup=fs.readFileSync('js/backup-system.js','utf8');
const A={id:'a',content:'old'},B={id:'b',content:'new'},edit={...A,content:'edit'};
const store=new Map(),key='pendingTicketsFallback';
let disk=[A],fail=false,entry,posts=0,diffs=0,answers=[],records={};
const journal={recovery:async()=>entry,finishRecovery:async id=>{if(id===entry?.id)entry=null;},load:async()=>({records})};
async function boot(){
 const c=vm.createContext({console,window:{},TextEncoder,TextDecoder,tickets:[],ticketsRevision:0,
   MTSingleWriterLock:{warn:()=>true,canWrite:()=>true},MTSyncEngineRuntime:{uuid:()=>String(++diffs)},
   MTDispatcherReport:{submit:()=>{posts++;}},MTSyncJournalStorage:journal,
   syncEngine:{storage:journal,state:{records},recordDiff:async(e,b,a,intent)=>{if(intent)entry=structuredClone(intent);}},
   ticketsDbRead:async()=>({status:'ok',value:structuredClone(disk)}),
   ticketsDbPut:async v=>{if(fail)return false;disk=JSON.parse(JSON.stringify(v));return true;},
   syncTicketsSnapshot:[],showToast(){},loadJSON:()=>[],openConfirmModal:async()=>answers.shift()||false,
   localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)}});
 vm.runInContext(src,c);vm.runInContext(backup,c);
 await c.mtRecoverLocalWrite();await c.loadTicketsFromIdb();c.syncTicketsSnapshot=structuredClone(c.tickets);
 return c;
}
(async()=>{
 let c=await boot();fail=true;c.tickets.push(B);assert(await c.saveTickets('b'));
 assert(store.has(key));assert.deepEqual(disk,[A]);
 c=await boot();assert.deepEqual(JSON.parse(JSON.stringify(c.tickets)),[A,B]);assert(entry);assert(store.has(key));
 c.tickets[0]=edit;assert(await c.saveTickets('a'));
 fail=false;c=await boot();assert.deepEqual(disk,[edit,B]);assert(!entry&&!store.has(key));assert.equal(posts,0);
 fail=true;c.tickets=[B];await c.saveTickets();fail=false;c=await boot();assert.deepEqual(disk,[B]);
 fail=true;c.tickets=[{...B,content:'offline'}];await c.saveTickets();
 const newer={...B,content:'newer'};disk=[newer];fail=false;c=await boot();
 assert.deepEqual(disk,[newer]);assert(store.has(key));assert(entry);
 answers=[true];c=await boot();assert.deepEqual(disk,[{...B,content:'offline'}]);assert(!store.has(key));
 fail=true;c.tickets.push(A);await c.saveTickets();records={'ticket:a':{tombstone:true}};
 fail=false;c=await boot();assert.equal(c.tickets.length,1);assert(store.has(key));
 answers=[false,true];await boot();assert(!store.has(key));assert.equal(disk.length,1);
 store.set(key,JSON.stringify([B,A]));await boot();assert(store.has(key));assert.equal(disk.length,1);
 store.clear();records={};disk=[A];
 entry={kind:'save',before:[],after:[A],id:'committed',reportId:'a'};
 await boot();assert(!entry);assert.equal(posts,0);
 store.set(key,JSON.stringify([A,B]));
 entry={kind:'save',before:[A],after:[A,B],id:'legacy',reportId:'b'};
 fail=true;await boot();assert(store.has(key)&&entry);assert.deepEqual(disk,[A]);
 fail=false;await boot();assert(!entry&&!store.has(key));assert.deepEqual(disk,[A,B]);
 assert.equal(posts,0);console.log('PASS recovery, repeat failure, edits, delete, conflicts, tombstone and no replay');
})().catch(e=>{console.error(e);process.exitCode=1});
