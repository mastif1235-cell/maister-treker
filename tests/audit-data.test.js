'use strict';
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const time=require('../js/ticket-time-utils');
const row={date:'01.01.2027',time:'10:00',id:'a',sum:100,payment:'Готівка',content:'same'};
for(const diff of [{sum:250},{payment:'Безготівка'},{cashAmount:40},{id:'a'},{address:'B'},{id:''}]){
  assert.equal(time.deduplicateTickets([row,{...row,id:'b',...diff}]).tickets.length,2);
}
const c=vm.createContext({window:{},tickets:[],shifts:[],settings:{},MTTicketTime:time,showToast(){},openConfirmModal:async()=>true,renderTicketsScreen(){},saveTickets:async()=>false,blankTicketObject:()=>({}),getScriptUrl:()=>'',syncEngine:{state:{records:{}}},backupDb:{},MTBackupSystem:{validatePayload:()=>true},collectLocalPhotoData:async()=>({photoData:{},missingPhotos:0}),index:[],loadDailyBackupIndex:()=>c.index.slice(),saveDailyBackupIndex:a=>c.index=a,backupDbPut:async(k,v)=>{c.value=structuredClone(v);return true},backupDbGet:async()=>c.value});
const load=f=>vm.runInContext(fs.readFileSync('js/'+f+'.js','utf8'),c);
load('reports-domain');load('restore-from-sheets');load('core-utils');
(async()=>{
  const a='01.01.2027 09:00 '+'x'.repeat(160),b='y'.repeat(85)+' Сума: 123,45';
  const body=a+'A'+b+'\n'+a+'B'+b;
  assert.equal(await c.runBulkImport(body),null);
  assert.deepEqual(c.tickets.map(t=>t.sum),[123.45,123.45]);
  c.saveTickets=async()=>true;
  assert.equal(await c.runBulkImport(body),0);assert.equal(c.tickets.length,2);
  assert.equal(c.mtImportAmount('Сума: 1 234.5 грн'),1234.5);
  assert.equal(c.mtImportAmount('Сума: 1.234,56'),null);
  assert.equal(c.fmtMoney(123.45),'123.45 грн');
  load('finance-utils');c.normalizeOnuSignal=()=>'';
  const printed=c.buildTicketContent({type:'Ремонт',baseCallFee:0},123.45);
  const amounts=[printed,'💵 ІТОГО: 1 234,05 ₴','Итого: 12.5 UAH','ВСЬОГО: 0 грн','Сума: 1,01 грн',
    '💵 ІТОГО: 1.234,56 грн','ІТОГО:','ІТОГО: 12 грн\nСума: 13 грн','💵 ІТОГО 123 грн'];
  c.tickets=[];
  const batch=amounts.map((x,i)=>'01.01.2027 09:0'+i+'\n'+x).join('\n');
  assert.equal(await c.runBulkImport(batch),5);
  assert.deepEqual(c.tickets.map(t=>t.sum),[123.45,1234.05,12.5,0,1.01]);
  assert.equal(vm.runInContext('mtLastBulkImportStats.rejected',c),4);
  assert.equal(await c.runBulkImport(batch),0);
  const crewA={...row,connectMasters:[{name:'A',letter:'A'}]};
  let backups=0;c.backupLocalData=async()=>{backups++;return true;};
  for(const crew of [[{name:'B',letter:'B'}],['B'],[]]){
    c.tickets=[crewA,{...row,id:'b',connectMasters:crew}];
    assert.equal(time.deduplicateTickets(c.tickets).ambiguousCount,1);
    await c.dedupTickets();assert.equal(c.tickets.length,2);assert.equal(backups,0);
  }
  c.tickets=[crewA,{...crewA,id:'b',connectMasters:[{letter:'A',name:'A'}]}];
  await c.dedupTickets();assert.equal(c.tickets.length,1);assert.equal(backups,1);
  c.tickets=[row,{...row,id:'b'}];
  c.backupLocalData=async()=>false;await c.dedupTickets();assert.equal(c.tickets.length,2);
  const backup=c.MTSheetsRestoreRuntime.mtCreatePreRestoreBackup;
  const key=await backup(true);assert.equal(c.index[0].date,key);
  c.backupDbGet=async()=>({});await assert.rejects(backup(true),/READBACK/);
  c.collectLocalPhotoData=async()=>({missingPhotos:1});await assert.rejects(backup(true),/PHOTOS_MISSING/);
  load('ticket-editor-domain');c.editingTicketId='gone';let saved=false;
  c.saveDraftToLocalStorage=()=>{saved=true};assert.equal(c.mtEditingTargetPresent(),false);assert.ok(saved);
  console.log('PASS duplicate payments, snapshot verification, retry, cents, draft guard');
})().catch(e=>{console.error(e);process.exitCode=1;});
