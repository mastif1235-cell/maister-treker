'use strict';
// Run from repository root. No real storage or network. Times exclude DOM/layout.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const {createDevice,createServer,blankTicketObject}=require('../tests/helpers/sync-gas-harness.js');
const read=f=>fs.readFileSync(f,'utf8');
const N=7000,server=createServer();
function fixture(i){
 const n=String(i).padStart(6,'0');
 return {...blankTicketObject(),id:'test-'+n,date:'18.12.'+(2020+i%7),time:'12:34',type:'Ремонт',city:'Тестове',
 address:'Тестова '+i,clientName:'Абонент '+n,phone:'00000'+n,macAddress:'02:00:00:'+n.match(/../g).join(':'),
 content:'Тестове місто, Тестова '+i+' Ремонт кабелю, заміна ONU. Код '+n,signal:'-21',sum:123,
 login:'fake'+n,masterNote:'private'+n,note:'Перевірено',tags:['тест'],equipment:[{name:'ONU',qty:1}],payment:'Готівка'};
}
async function timed(name,fn,count=1){
 const ms=[];
 for(let i=0;i<count;i++){const t=performance.now();await fn(i);ms.push(Math.round(performance.now()-t));}
 console.log(name,ms,'median ms',ms.slice().sort((a,b)=>a-b)[count>>1]);
}
(async()=>{
 let db=Array.from({length:N},(_,i)=>fixture(i));
 const d=await createDevice({server,online:false,modules:['backup']}),c=d.ctx;
 const run=src=>vm.runInContext(src,c);
 Object.assign(c,{ticketsRevision:0,ticketsDbRead:async()=>({status:'ok',value:structuredClone(db)}),
 ticketsDbPut:async rows=>{db=structuredClone(rows);return true;},collectLocalPhotoData:async()=>d.intoRealm({photoData:{},missingPhotos:0})});
 c.MTSafeError.reportError=e=>{throw e;};
 const app=read('app.js');
 run(app.slice(app.indexOf('function ticketToSyncPayload('),app.indexOf('function shiftToSyncPayload(')));
 for(const f of ['core-utils','data-utils','ticket-form-domain','ticket-state-storage','tickets-domain'])run(read('js/'+f+'.js'));
 let calls=0;
 d.engine.payload=(entity,t)=>{calls++;return c.ticketToSyncPayload(t);};
 await timed('load+snapshot',async()=>{await c.loadTicketsFromIdb();run('syncTicketsSnapshot=JSON.parse(JSON.stringify(tickets))');assert.equal(c.tickets.length,N);},3);
 const get=c.document.getElementById;
 c.document.getElementById=()=>({});
 Object.assign(c,{activeFilterTags:new Set(),TICKET_LIST_PAGE_SIZE:100,ticketListRenderSignature:'',ticketListRenderLimit:100,currentTicketDate:'',renderTicketCard(){},buildShowMoreTicketsButton:()=>'',MTTicketCompactView:{updateModeButton(){},renderItem(t){hits.push(t.id);return '';}}});
 let hits;
 for(const q of ['Абонент 006999','00000006999','02:00:00:00:69:99','Тестове']){
  await timed('search '+q,()=>{hits=[];c.searchQuery=q;c.renderMainTicketList();if(q==='Тестове')assert.equal(hits.length,100);else assert.deepEqual(hits,['test-006999']);},3);
 }
 c.document.getElementById=get;
 await timed('save one',async i=>{c.tickets[0].note='edit'+i;assert.equal(await c.saveTickets(),true);assert.equal(db[0].note,'edit'+i);},5);
 console.log('payload calls',calls);assert.equal(calls,10);
 assert.equal(d.engine.pendingCount(),1);
 await timed('private edit',async()=>{c.tickets[5].login='fake-edit';assert.ok(await c.saveTickets());assert.equal(d.engine.pendingCount(),1);});
 await timed('encrypted export',async()=>{await c.exportJsonBackup();assert.equal(d.downloads.length,1);});
 const fresh=await createDevice({server,online:false,modules:['backup']});
 await timed('decrypt+restore',async()=>{
  const data=await fresh.ctx.MTBackupSystem.decrypt(fresh.intoRealm(JSON.parse(d.downloads[0])),'harness-backup-password');
  assert.ok(await fresh.restoreFileBackup(data));
 });
 assert.equal(fresh.ctx.tickets.length,N);
 assert.deepEqual(Array.from(fresh.ctx.tickets,t=>[t.id,t.note,t.login,t.masterNote]),db.map(t=>[t.id,t.note,t.login,t.masterNote]));
 for(const n of [100,300,600,7000]){
  const batch=await createDevice({server,online:false});
  batch.engine.payload=d.engine.payload;
  await timed('queue '+n,()=>batch.engine.recordDiff('ticket',[],db.slice(0,n)));
  assert.equal(batch.engine.pendingCount(),n);
  if(n===N){
   const journal=batch.journal();
   console.log('journal bytes',Buffer.byteLength(JSON.stringify(journal)));
   const reopened=await createDevice({server,online:false,journal});
   await timed('pending count',()=>assert.equal(reopened.engine.pendingCount(),N),3);
   reopened.engine.payload=d.engine.payload;
   await timed('update queued item',()=>reopened.engine.recordDiff('ticket',[db[3]],[{...db[3],note:'updated'}]));
   assert.equal(reopened.engine.pendingCount(),N);
   assert.equal(JSON.parse(reopened.record('ticket',db[3].id).head.body.fullDataJson).note,'updated');
   assert.equal(reopened.storage.saves(),1);
  }
 }
 assert.equal(server.requests.length,0);
 console.log('PASS',N);
})().catch(e=>{console.error(e);process.exitCode=1;});
