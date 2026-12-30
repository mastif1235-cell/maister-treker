// Local loopback only. MT_72 is an unmodified 9292 working tree.
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
const current=path.resolve(__dirname,'..'),base=path.resolve(process.env.MT_72);
let root=base,offline=false;
const types={js:'text/javascript',mjs:'text/javascript',html:'text/html',json:'application/json',png:'image/png',css:'text/css',txt:'text/plain'};
const server=http.createServer((req,res)=>{
 if(offline)return res.destroy();
 const url=new URL(req.url,'http://localhost');
 const name=url.pathname.slice(1)||'index.html';
 const file=path.resolve(root,name);
 if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return res.writeHead(404).end();
 res.writeHead(200,{'content-type':types[path.extname(file).slice(1)]||'application/octet-stream','cache-control':'no-store'});
 fs.createReadStream(file).pipe(res);
});
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const url='http://127.0.0.1:'+server.address().port+'/';
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--disable-background-networking']});
 try{
  const ctx=await browser.newContext();
  ctx.setDefaultTimeout(12000);
  await ctx.route('**/*',r=>r.request().url().startsWith(url)?r.continue():r.abort());
  async function open(){
    const p=await ctx.newPage();
    p.on('pageerror',e=>console.log('pageerror',e.name,e.message.slice(0,120)));
    await p.goto(url);
    await p.waitForFunction(()=>window.__mtAppInitDone);
    return p;
  }
  let p=await open();
  assert.equal(await p.evaluate(()=>MTAppRuntimeRevision),'runtime-9292');
  await p.waitForFunction(()=>navigator.serviceWorker.controller);
  await p.evaluate(async()=>{
    const t={...blankTicketObject(),id:'synthetic-id',date:'2026-12-29',time:'13:00',type:'Ремонт',login:'demo-user',password:'demo-secret-🔐',city:'Тест',address:'Будинок 2',photos:['idb:demo'],photo:'idb:demo',content:'Test',sum:20};
    tickets=[t];
    if(!await ticketsDbPut(tickets))throw Error('tickets');
    if(!await photoDbPut('idb:demo','data:image/png;base64,YQ=='))throw Error('photo');
    if(!await writeTicketDraft({state:{...t,password:'draft-secret'},ts:Date.now()}))throw Error('draft');
    settings.winterThemeEnabled=true;saveSettings();
    if(!await backupDbPut('2026-12-28',{app:'master-tracker',backupVersion:6,tickets,shifts:[]}))throw Error('snapshot');
    if(!saveDeletedTickets([{...t,id:'trash',deletedAt:Date.now()}]))throw Error('trash');
  });
  console.log('PASS 9292 seeded tickets, photo, draft, trash, snapshot, settings');
  root=current;
  await p.evaluate(async()=>{const r=await navigator.serviceWorker.ready;await r.update();});
  await p.waitForFunction(async()=>!!(await navigator.serviceWorker.getRegistration()).waiting);
  console.log('PASS 9293 waiting with open 9292 client');
  await p.close();
  await new Promise(r=>setTimeout(r,650));
  p=await open();
  assert.equal(await p.evaluate(()=>MTAppRuntimeRevision),'runtime-9293');
  const verify=async(expected)=>p.evaluate(async expected=>{
    const check=(x,k)=>{if(!x)throw Error(k)};
    const read=(db,s,k)=>new Promise((ok,err)=>{const r=db.transaction(s).objectStore(s).get(k);r.onsuccess=()=>ok(r.result);r.onerror=err});
    check(tickets[0]?.password===expected,'password');
    check((await ticketsDbGet())[0].password===expected,'disk');
    check(settings.winterThemeEnabled,'settings');
    check((await photoDbGet('idb:demo'))==='data:image/png;base64,YQ==','photo');
    check((await readTicketDraft())?.state.password==='draft-secret','draft');
    check((await backupDbGet('2026-12-28')).tickets[0].password==='demo-secret-🔐','snapshot');
    check(deletedTickets[0]?.password==='demo-secret-🔐','trash');
    const raw=[await read(ticketsDb,TICKETS_STORE,'all'),await read(backupDb,BACKUP_STORE,'2026-12-28'),localStorage.ticketDraft,localStorage.deletedTickets];
    check(!JSON.stringify(raw).includes('secret-🔐')&&!JSON.stringify(raw).includes('draft-secret')&&!JSON.stringify(raw).includes('edited-secret'),'plaintext');
    check((await read(ticketsDb,TICKETS_STORE,'__subscriberKeyV1')).extractable===false,'exportable');
  },expected);
  await verify('demo-secret-🔐');
  console.log('PASS upgrade and raw storage verification');
  await p.evaluate(async()=>{
    tickets[0].password='edited-secret';
    if(!await ticketsDbPut(tickets))throw Error('edit');
    await showDogovor('synthetic-id');
    if(!document.querySelector('#dogovorPasswordWarning')||!document.querySelector('.dogovor-card').textContent.includes('edited-secret'))throw Error('contract');
    closeModal();
  });
  console.log('PASS password edit and contract');
  await p.evaluate(async()=>{
    const t=tickets[0],check=(x,k)=>{if(!x)throw Error(k)};
    const write=(key,v)=>new Promise((ok,err)=>{const tx=backupDb.transaction('daily','readwrite');tx.objectStore('daily').put(v,key);tx.oncomplete=ok;tx.onabort=err});
    const id='legacy-222',legacy={tickets:[t]};
    await write(id,legacy);
    const original=IDBObjectStore.prototype.put;
    let stopped=false;
    try{
      IDBObjectStore.prototype.put=function(v,k){const req=original.call(this,v,k);if(k===id){stopped=true;this.transaction.abort()}return req};
      await MTSubscriberVault.migrate(backupDb,'daily',id,'daily:'+id).catch(()=>{});
    }finally{IDBObjectStore.prototype.put=original;}
    check(stopped&&(await mtRawBackupGet(id)).tickets[0].password===t.password,'abort rolled back');
    await MTSubscriberVault.migrate(backupDb,'daily',id,'daily:'+id);
    const raw=JSON.stringify(await mtRawBackupGet(id));
    await MTSubscriberVault.migrate(backupDb,'daily',id,'daily:'+id);
    check(raw===JSON.stringify(await mtRawBackupGet(id))&&!raw.includes(t.password)&&(await backupDbGet(id)).tickets[0].password===t.password,'resume');
    await MTSyncJournalStorage.beginRestore({tickets});
    const db=await mtOpenDatabase('maisterTrackerSync',1,()=>{});
    const record=await new Promise(ok=>{const r=db.transaction('journal').objectStore('journal').get('local-recovery-v1');r.onsuccess=()=>ok(r.result)});
    db.close();
    check(!JSON.stringify(record).includes(t.password)&&(await MTSyncJournalStorage.recovery()).previous.tickets[0].password===t.password,'journal');
    await MTSyncJournalStorage.finishRecovery();
    const old=await readTicketDraft();
    const setter=Storage.prototype.setItem;
    try{
      Storage.prototype.setItem=function(k,v){if(k==='ticketDraft')throw Error('quota');return setter.call(this,k,v)};
      check(await writeTicketDraft({...old,ts:Date.now(),state:{...old.state,password:'rescue-secret'}}),'rescue save');
    }finally{Storage.prototype.setItem=setter;}
    check((await readTicketDraft()).state.password==='rescue-secret','rescue read');
    check(!JSON.stringify((await draftRescueTransaction('readonly')).value).includes('rescue-secret'),'rescue disk');
    check(await writeTicketDraft({...old,ts:Date.now()},true),'draft restore');
  });
  console.log('PASS transaction abort, migration retry/idempotence, recovery journal, draft fallback');
  offline=true;await ctx.setOffline(true);
  await p.reload();await p.waitForFunction(()=>window.__mtAppInitDone);
  await verify('edited-secret');
  console.log('PASS offline reload');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>server.close());
