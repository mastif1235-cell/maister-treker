'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const read=n=>fs.readFileSync('js/'+n+'.js','utf8');
// Isolated transaction double. No data from a browser or an external service.
class Db{
  constructor(){this.rows=new Map();}
  close(){}
  transaction(){
    const rows=new Map(this.rows),pending=[];
    const tx={abort(){tx.aborted=true},objectStore:()=>store};
    const request=fn=>{const r={};pending.push(()=>{r.result=fn();r.onsuccess?.()});return r};
    const store={get:k=>request(()=>structuredClone(rows.get(k))),getAllKeys:()=>request(()=>[...rows.keys()]),
      add:(v,k)=>request(()=>{if(rows.has(k))throw Error('duplicate');rows.set(k,structuredClone(v));return k}),
      delete:k=>request(()=>rows.delete(k)),
      put:(v,k)=>request(()=>{rows.set(k,structuredClone(v));if(this.stop===k)tx.abort();return k})};
    queueMicrotask(()=>{
      try{while(pending.length&&!tx.aborted)pending.shift()()}catch{tx.abort()}
      if(tx.aborted)tx.onabort?.();else{this.rows=rows;tx.oncomplete?.()}
    });
    return tx;
  }
}
const db=new Db(),bak=new Db(),sync=new Db(),memory=new Map();
let limited=false;
const ls={getItem:k=>memory.get(k)??null,setItem:(k,v)=>{if(limited)throw Error('quota');memory.set(k,v)},removeItem:k=>memory.delete(k)};
const row={id:'demo',type:'Ремонт',date:'2026-12-27',login:'demo',password:'пароль-test-🔑',photos:['idb:photo']};
const data={app:'master-tracker',backupVersion:6,tickets:[row],shifts:[]};
const absent=v=>assert(!JSON.stringify(v).includes(row.password));
const fixture=()=>{
 const ctx=vm.createContext({crypto,TextEncoder,TextDecoder,structuredClone,queueMicrotask,localStorage:ls,
  MTSingleWriterLock:{warn:()=>true,canWrite:()=>true},mtOpenDatabase:async()=>sync,
  LNET_CONTACTS:{},showToast(){},db,bak,URL,btoa,atob,location:{href:'https://example.invalid/'},formatUaDate:()=>''});
 const run=code=>vm.runInContext(code,ctx);
 for(const n of ['subscriber-vault','ticket-storage','backup-storage','sync-journal-storage','security-qr'])run(read(n));
 run('ticketsDb=db;backupDb=bak');
 const portion=(n,a,b)=>{const s=read(n);assert(s.indexOf(a)>=0&&s.indexOf(b,s.indexOf(a))>s.indexOf(a));run(s.slice(s.indexOf(a),s.indexOf(b,s.indexOf(a))))};
 portion('ticket-editor-domain','const DRAFT_KEY','// Retain unfinished');
 portion('security-hardening','function securityStripSystemSecrets','function securitySanitizeSettingsForBackup');
 portion('backup-system','function safeLarge','function uniqueRows');
 portion('qr-share-domain','function buildDogovorText','async function showDogovor');
 return ctx;
};
(async()=>{
 let c=fixture(),v=c.MTSubscriberVault;
 db.rows.set('all',[row]);db.rows.set('ticketDraftRescueV1',{ts:1,draft:{state:row}});
 bak.rows.set('2026-12-27',data);
 for(const [k,x] of Object.entries({ticketDraft:{ts:2,state:row},deletedTickets:[row],pendingTicketsFallback:{rows:[row],changes:[{prior:row}]},autoBackupSlots:[data],tickets:[row]}))ls.setItem(k,JSON.stringify(x));
 db.stop='all';await assert.rejects(v.init(db,bak));assert.equal(db.rows.get('all')[0].password,row.password);
 db.stop=null;limited=true;await assert.rejects(v.init(db,bak));assert.equal(JSON.parse(ls.getItem('tickets'))[0].password,row.password);
 limited=false;bak.stop='2026-12-27';await assert.rejects(v.init(db,bak));
 assert.equal(bak.rows.get('2026-12-27').tickets[0].password,row.password);bak.stop=null;
 await v.init(db,bak);const original=JSON.stringify([...db.rows,...bak.rows,...memory]);absent(original);
 c=fixture();v=c.MTSubscriberVault;await v.init(db,bak);
 assert.equal(JSON.stringify([...db.rows,...bak.rows,...memory]),original);
 assert.equal((await c.ticketsDbGet())[0].password,row.password);
 assert.equal((await c.readTicketDraft()).state.password,row.password);
 assert.equal((await c.backupDbGet('2026-12-27')).tickets[0].password,row.password);
 assert.equal(v.localRead('deletedTickets',ls.getItem('deletedTickets'))[0].password,row.password);
 assert.equal(db.rows.get('__subscriberKeyV1').extractable,false);
 console.log('PASS interrupted IDB, quota, partial migration, offline reopen, idempotent retry and non-exportable key');
 await v.localWrite('pendingTicketsFallback',{rows:[row]});
 absent(ls.getItem('pendingTicketsFallback'));
 const edited={...row,password:'changed-synthetic'};
 assert(await c.ticketsDbPut([edited]));assert.equal((await c.ticketsDbGet())[0].password,edited.password);
 const contract=new URL(c.securityQrBuildContractUrl((await c.ticketsDbGet())[0]));
 assert.equal(Buffer.from(contract.hash.slice(3),'base64url').toString().split('\x1f')[2],edited.password);
 assert(c.buildDogovorText('Test','demo',edited.password,'23').includes(edited.password));
 limited=true;assert(await c.writeTicketDraft({ts:Date.now(),state:edited}));limited=false;
 assert.equal((await c.readTicketDraft()).state.password,edited.password);
 assert(!JSON.stringify([...db.rows]).includes(edited.password));
 await Promise.all([c.writeTicketDraft({state:row}),c.writeTicketDraft(null,true)]);
 assert.equal(await c.readTicketDraft(),null);
 assert(await c.backupDbPut('pre-restore-test',data));absent(bak.rows.get('pre-restore-test'));
 assert.equal((await c.backupDbGet('pre-restore-test')).tickets[0].password,row.password);
 sync.rows.set('local-recovery-v1',{kind:'restore',previous:data});
 await c.MTSyncJournalStorage.migrateRecovery();absent([...sync.rows]);
 assert.equal((await c.MTSyncJournalStorage.recovery()).previous.tickets[0].password,row.password);
 await c.MTSyncJournalStorage.finishRecovery();
 await c.MTSyncJournalStorage.beginRestore(data);absent([...sync.rows]);
 assert.equal((await c.MTSyncJournalStorage.recovery()).previous.tickets[0].password,row.password);
 await c.MTSyncJournalStorage.finishRecovery();
 await c.MTSyncJournalStorage.save({records:{}},{intent:{kind:'save',id:'one',before:[row],after:[edited]}});
 absent([...sync.rows]);assert.equal((await c.MTSyncJournalStorage.recovery()).after[0].password,edited.password);
 console.log('PASS edit, QR and contract text, fallback, cancel race, daily and restore snapshots, crash journal');
 const backup=require('../js/backup-system'),blocks=require('../js/backup-blocks'),pw='synthetic archive only';
 for(const ticket of [row,{...row,password:undefined}]){
   const legacy={...data,tickets:[ticket]};
   const contents=await backup.decrypt(await backup.encrypt(legacy,pw),pw);
   assert(await c.ticketsDbPut(contents.tickets));
   assert.equal((await c.ticketsDbGet())[0].password,ticket.password);
   const large=c.safeLarge({...legacy,backupVersion:7,extras:{deletedTickets:[row],ticketDraft:{state:row}},settings:{password:'omit',tgBotToken:'omit'}});
   assert.equal(large.settings.password,undefined);assert.equal(large.settings.tgBotToken,undefined);
   const parts=[];await blocks.pack(blocks.encode(large,async()=>'data:image/png;base64,YQ=='),pw,b=>parts.push(b));
   const file=new Blob(parts);assert(!(await file.text()).includes(row.password));
   const result=await blocks.read(file,pw,x=>backup.validatePayload(x),async(k,url)=>assert.equal(url,'data:image/png;base64,YQ=='));
   assert.equal(result.tickets[0].password,ticket.password);
   assert.equal(result.extras.ticketDraft.state.password,row.password);
   assert(await c.ticketsDbPut(result.tickets));absent(db.rows.get('all'));
 }
 console.log('PASS JSON and MTB2 round trips with and without password, encrypted bytes, photo and draft');
 const sealed=await v.seal([row],'tickets');
 sealed[0].password.data[0]^=1;await assert.rejects(v.reveal(sealed,'tickets'));
 db.rows.delete('__subscriberKeyV1');await assert.rejects(fixture().MTSubscriberVault.init(db,bak));
 console.log('PASS corrupted field and missing key rejected');
})().catch(e=>{console.error(e);process.exitCode=1});
