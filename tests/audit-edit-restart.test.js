'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const noop=()=>{},mac='ABCDEF112233';
let disk=[],accepted=false,warnings=0;
function boot(){
 const button={disabled:false,textContent:'Save'};
 const c=vm.createContext({console,tickets:[],ticketsRevision:0,syncTicketsSnapshot:[],
  ticketsDbGet:async()=>structuredClone(disk),ticketsDbPut:async rows=>{disk=structuredClone(rows);return true},
  syncEngine:{recordDiff:async()=>{}},localStorage:{getItem:()=>null,removeItem:noop},
  document:{getElementById:()=>button},settings:{},naryadPendingCompletionId:null,
  MTSyncEngineRuntime:{uuid:()=> 'new-id'},showToast:noop,openConfirmModal:async()=>{warnings++;return accepted}});
 for(const n of ['core-utils','data-utils','ticket-state-storage','ticket-editor-domain'])
  vm.runInContext(fs.readFileSync('js/'+n+'.js','utf8'),c);
 Object.assign(c,{syncFormToState:noop,reconcileImportedTicketAmount:async()=>true,ticketUsesRawEditor:()=>true,
  clearDraft:noop,resetCalcForm:noop,backupTicketToTelegram:noop,appNavigationDrop:noop,returnAfterTicketEdit:noop,renderTicketsScreen:noop});
 return c;
}
(async()=>{
 let c=boot();
 const row={id:0,type:'Імпорт',date:'01.01.2027',time:'10:00',sum:123.45,photos:['idb:fake'],content:'fake'};
 c.tickets=[row,{...row,id:'older',macAddress:mac,date:'01.01.2026'}];
 c.editingTicketId=0;c.calcState={...row,macAddress:mac};
 const submit=()=>c.saveTicketFromForm({preventDefault:noop});
 await submit();assert.equal(disk.length,0);accepted=true;await submit();assert.equal(warnings,2);
 c=boot();await c.loadTicketsFromIdb();
 assert.equal(c.tickets.length,2);assert.equal(c.tickets[0].id,0);
 assert.equal(c.tickets[0].sum,123.45);assert.equal(c.tickets[0].photos[0],'idb:fake');
 assert.ok(c.mtMacMatches(c.tickets[0],mac));
 console.log('PASS duplicate MAC cancel, confirm, edit ID 0 and reload');
})().catch(e=>{console.error(e);process.exitCode=1});
