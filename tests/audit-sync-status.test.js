'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const read=n=>fs.readFileSync(n,'utf8');
function section(file,start,end){const s=read(file),a=s.indexOf(start),b=s.indexOf(end,a);assert.ok(a>=0&&b>a);return s.slice(a,b);}
const retry=section('js/tickets-domain.js','async function retrySyncQueue()','function ticketFromConflictServer(');
const send=section('app.js','async function sendShiftsToCloud()','/* ---------- 3.');
const save=section('js/storage-orchestration.js','async function saveShiftList(rows)','function saveShiftsLocalOnly()');
function context(){
 const messages=[],button={textContent:'Повторити',disabled:false};
 const c=vm.createContext({messages,tickets:[],shifts:[],shiftsRevision:0,syncShiftsSnapshot:[],
  document:{getElementById:()=>button},settings:{shiftsScriptUrl:'synthetic'},getScriptUrl:()=> 'synthetic',
  showToast:s=>messages.push(s),renderSyncQueueBanner(){},renderTicketsScreen(){},renderShiftsScreen(){}});
 vm.runInContext(retry+send+save,c);return c;
}
(async()=>{
 let disk=[],c=context();
 c.persistShiftList=rows=>{disk=structuredClone(rows);return 'main';};
 c.syncEngine={recordDiff:async()=>{throw Error('synthetic journal failure');},pendingCount:()=>0,flush:()=>{throw Error('unexpected flush');}};
 const result=await c.saveShiftList([{id:'fake-shift',date:'01.01.2027',hours:2}]);
 assert.equal(result.local,'main');assert.equal(result.queued,false);assert.equal(disk.length,1);
 c=context();c.shifts=structuredClone(disk);
 c.syncEngine={pendingCount:()=>0,flush:()=>{throw Error('unexpected flush');}};
 await c.sendShiftsToCloud();await c.retrySyncQueue();
 assert.equal(c.messages.length,2);assert.ok(c.messages.every(s=>s.includes('доставку змін не підтверджено')));
 assert.equal(c.shifts[0].id,'fake-shift');
 c.tickets=[{id:'fake-ticket',localJournalMissing:true}];
 c.syncEngine={pendingCount:()=>1,flush:async()=>true};
 await c.retrySyncQueue();
 assert.match(c.messages.at(-1),/не підтверджено/);
 assert.equal(c.tickets.length,1);
 console.log('PASS synthetic journal failure, restart, empty manual queues and unconfirmed status');
})().catch(e=>{console.error(e);process.exitCode=1;});
