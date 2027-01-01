'use strict';
const target=require('../scripts/verified-runtime.cjs');
const {test,expect,gotoApp,waitAppReady,waitServiceWorkerCacheReady,createTicketViaUi}=require('./app-test');
const {startStaticServer}=require('./helpers/env');
const {execFileSync}=require('node:child_process'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),https=require('node:https');
test.use({ignoreHTTPSErrors:true,launchOptions:{...(process.env.MT_CHROME ? {executablePath:process.env.MT_CHROME} : {}),args:['--ignore-certificate-errors','--proxy-server=http://127.0.0.1:1','--disable-background-networking']}});
test.skip(!process.env.MT_68||!process.env.MT_69,'Set MT_68 and MT_69 to the two release roots');
async function fixture(context,run){
  const roots=[process.env.MT_68,process.env.MT_69,path.resolve(__dirname,'..')];
  if(process.env.MT_70)roots.push(process.env.MT_70);
  if(process.env.MT_71)roots.push(process.env.MT_71);
  const servers=await Promise.all(roots.map(startStaticServer));
  const state={release:0,fault:'',hits:0};
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'mt-geo-tls-'));
  const key=path.join(tmp,'key.pem'),cert=path.join(tmp,'cert.pem');
  // Optional, disposable localhost fixture for hosts without OpenSSL.
  if(process.env.MT_TEST_TLS_DIR){
    fs.copyFileSync(path.join(process.env.MT_TEST_TLS_DIR,'key'),key);
    fs.copyFileSync(path.join(process.env.MT_TEST_TLS_DIR,'cert'),cert);
  }else{
    execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=localhost','-addext','subjectAltName=IP:127.0.0.1','-keyout',key,'-out',cert],{stdio:'ignore'});
  }
  const server=https.createServer({key:fs.readFileSync(key),cert:fs.readFileSync(cert)},(req,res)=>{
    if(req.url==='/observer')return res.writeHead(200,{'Content-Type':'text/html'}).end('<title>Observer</title>');
    if(!req.url.startsWith('/mt/'))return res.writeHead(404).end();
    req.url=req.url.slice(3);
    if(state.offline)return res.destroy();
    const fault=state.fault;
    if(req.url==='/sw.js'&&fault==='worker'){
      state.hits++;return res.writeHead(404).end();
    }
    if(req.url==='/sw.js'&&state.suffix){
      const worker=fs.readFileSync(path.join(roots[2],'sw.js'),'utf8');
      return res.writeHead(200,{'Content-Type':'text/javascript','Cache-Control':'no-store'}).end(worker.replace(target.runtime+"'",target.runtime+"-"+state.suffix+"'"));
    }
    const bad=req.url===(state.asset||(fault==='old'?'/app.js':'/js/offline-map-download-core.js'))&&fault;
    const upstreamURL=servers[state.release].url;
    if(bad){
      state.hits++;
      if(fault==='old')return res.writeHead(200,{'Content-Type':'text/javascript'}).end(fs.readFileSync(path.join(roots[0],'app.js')));
      if(fault==='404')return res.writeHead(404).end();
      if(fault==='cut'){res.writeHead(200,{'Content-Type':'text/javascript','Content-Length':9000});res.write('x');return setImmediate(()=>res.destroy());}
      const body=fs.readFileSync(path.join(roots[state.release],req.url));
      res.setHeader('Content-Type',fault==='mime'?'text/plain':'text/javascript');
      return res.end(fault==='html'?'<html>error</html>':fault==='mime'?body:Buffer.concat([body,Buffer.from('!')]));
    }
    const upstream=http.get(upstreamURL+req.url,source=>{res.writeHead(source.statusCode,source.headers);source.pipe(res);});
    upstream.on('error',()=>res.destroy());
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try{
    await context.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/,r=>r.abort());
    const origin='https://127.0.0.1:'+server.address().port;
    const observer=await context.newPage();
    await observer.goto(origin+'/observer');
    state.observer=observer;
    await run(origin+'/mt',state);
  }finally{
    server.closeAllConnections();await new Promise(done=>server.close(done));
    await Promise.all(servers.map(s=>s.close()));fs.rmSync(tmp,{recursive:true,force:true});
  }
}
const update=p=>p.evaluate(async()=>{await (await navigator.serviceWorker.getRegistration()).update();});
const editor=p=>p.click('.tab-btn[data-tab="calculator"]');
test('9288 to 9289 baseline',async({page,context})=>fixture(context,async(url,s)=>{
  await gotoApp(page,url);await waitServiceWorkerCacheReady(page);
  await editor(page);await page.evaluate(()=>window.probe=1);
  s.release=1;await update(page).catch(()=>{});
  await expect.poll(()=>page.evaluate(()=>window.MTAppRuntimeRevision).catch(()=>'' )).toBe('runtime-9289');
  await waitAppReady(page);
  const baseline=await page.evaluate(()=>({reloaded:!window.probe,editor:document.querySelector('#screen-calculator').classList.contains('active')}));
  console.log('baseline',baseline);expect(baseline).toEqual({reloaded:true,editor:false});
}));
async function activated({observer}){
  await expect.poll(()=>observer.evaluate(async()=>{
    const reg=await navigator.serviceWorker.getRegistration('/mt/');
    return [reg?.active?.state,reg?.waiting?.state||'-',(await caches.keys()).filter(k=>k.startsWith('maister-treker-'))];
  }),{timeout:45000}).toEqual(['activated','-',[target.cacheName]]);
}
const waiting=p=>expect.poll(()=>p.evaluate(async()=>{
  const reg=await navigator.serviceWorker.getRegistration();
  return [reg.waiting?.state,await caches.keys()];
}),{timeout:30000}).toEqual(['installed',expect.arrayContaining([target.cacheName])]);
const snapshot=p=>p.evaluate(async()=>{
  const draft=(await readTicketDraft())?.state;
  const photo=tickets[0].photos[0],url=await photoDbGet(photo);
  const bytes=Uint8Array.from(atob(url.split(',')[1]),c=>c.charCodeAt(0));
  return {tickets:tickets.map(t=>[t.id,t.clientName,t.photos]),photo:[photo,bytes.length,Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)))],
    orders:naryadQueue.map(n=>[n.id,n.text]),shifts:shifts.map(n=>[n.id,n.date,n.hours]),
    passports:settings.homePassports,nodes:toolsNetworkPoints.map(n=>[n.id,n.name,n.lat,n.lng]),
    note:draft?.note,cable:draft?.cablePendingMeasurements};
});
test('9289 to candidate: two clients, real photo transaction, cable draft and offline restart',async({page,context})=>fixture(context,async(url,s)=>{
  await gotoApp(page,url);await waitServiceWorkerCacheReady(page);
  await createTicketViaUi(page,'Synthetic-9290');
  const initialId=await page.evaluate(()=>tickets[0].id);
  s.release=1;await update(page).catch(()=>{});
  await expect.poll(()=>page.evaluate(()=>window.MTAppRuntimeRevision).catch(()=>'' )).toBe('runtime-9289');
  await waitAppReady(page);await waitServiceWorkerCacheReady(page);
  expect(await page.evaluate(()=>tickets.map(t=>t.id))).toEqual([initialId]);
  const reader=await context.newPage();await gotoApp(reader,url);
  expect(await reader.evaluate(()=>MTSingleWriterLock.canWrite())).toBe(false);
  await page.evaluate(()=>{
    naryadQueue=[{id:'order1',text:'Synthetic',done:false}];saveNaryadQueue();
    shifts=[{id:'shift1',date:'2026-12-26',hours:8}];persistShiftList(shifts);
    settings.homePassports=[{id:'home1',city:'Тест',street:'Нова',house:'8',note:'Synthetic'}];saveSettings();
    toolsNetworkPoints=[MTToolsCore.normalizeNetworkPoint({id:'node1',type:'Вузол',name:'Demo',city:'Тест',street:'Нова',house:'8',lat:48,lng:34})];toolsSaveNetworkPoints();
  });
  await page.click('#addTicketFab');await page.click('[data-type="Ремонт"]');
  await page.fill('#f_note','UNIQUE-DRAFT-9290');
  await page.locator('details').filter({has:page.locator('#ticketCableMeterBtn')}).locator('summary').click();
  await page.click('#ticketCableMeterBtn');await page.fill('#cableMeterStart','385');
  await page.evaluate(()=>{
    window.alive=true;
    const orig=IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put=function(...args){
      const result=orig.apply(this,args);
      if(this.name==='photos'){
        IDBObjectStore.prototype.put=orig;
        window.hold=true;
        const keep=()=>{if(window.hold)this.get('probe').onsuccess=keep;};keep();
      }
      return result;
    };
    const canvas=document.createElement('canvas');canvas.width=canvas.height=8;
    window.saving=storePhoto(canvas.toDataURL()).then(async key=>{
      if(!key)throw Error('photo failed');
      tickets[0].photos=[key];return ticketsDbPut(tickets);
    });
  });
  expect(await page.evaluate(()=>window.hold)).toBe(true);
  s.release=2;await update(page);await waiting(page);
  s.offline=true;await context.setOffline(true);
  expect(await page.evaluate(()=>[alive,hold,MTAppRuntimeRevision])).toEqual([true,true,'runtime-9289']);
  await expect(page.locator('#cableMeterStart')).toHaveValue('385');
  expect(await page.evaluate(()=>{window.hold=false;return window.saving;})).toBe(true);
  await page.click('#cableMeterAttach');
  await page.evaluate(()=>saveDraftToLocalStorage());
  const before=await snapshot(page);console.log('before',JSON.stringify(before));
  expect(before.note).toBe('UNIQUE-DRAFT-9290');expect(before.cable[0].start).toBe(385);
  for(const k of ['tickets','nodes','orders','shifts','passports'])expect(before[k]).toHaveLength(1);
  await page.close();
  expect(await reader.evaluate(()=>ticketsDbPut([]))).toBe(false);
  s.offline=false;await context.setOffline(false);await reader.close();
  await activated(s);
  const fresh=await context.newPage();
  await fresh.goto(url+'/index.html');
  await fresh.getByRole('button',{name:'Відновити',exact:true}).click({timeout:15000});
  await waitAppReady(fresh);expect(await fresh.evaluate(()=>[MTAppRuntimeRevision,MTSingleWriterLock.canWrite()])).toEqual([target.runtime,true]);
  expect(await snapshot(fresh)).toEqual(before);
  s.offline=true;await context.setOffline(true);await fresh.reload();
  await fresh.getByRole('button',{name:'Відновити',exact:true}).click({timeout:15000});
  await waitAppReady(fresh);expect(await snapshot(fresh)).toEqual(before);
  console.log('offline',JSON.stringify(await snapshot(fresh)));
}));
for(const fault of ['html','mime','corrupt','old','404','cut'])test('server rejects '+fault+' and keeps 9289 bootable',async({context,page})=>fixture(context,async(url,s)=>{
  s.release=1;await gotoApp(page,url);const old=await waitServiceWorkerCacheReady(page);
  await editor(page);await page.evaluate(()=>window.blankEditor='still open');s.release=2;
  {
    s.hits=0;s.fault=fault;
    const result=await page.evaluate(async()=>{
      const reg=await navigator.serviceWorker.getRegistration();
      const done=new Promise(resolve=>reg.onupdatefound=()=>{
        const w=reg.installing;w.onstatechange=()=>{if(['redundant','installed','activated'].includes(w.state))resolve(w.state);};
      });
      await reg.update();return done;
    });
    console.log(fault,s.hits,result);
    expect(result).toBe('redundant');expect(s.hits).toBeGreaterThan(0);
    expect(await page.evaluate(async()=>(await caches.keys()).filter(k=>k.startsWith('maister-treker-')))).toEqual([old]);
    s.offline=true;await context.setOffline(true);
    const tab=await context.newPage();await tab.goto(url+'/index.html');await waitAppReady(tab);
    expect(await tab.evaluate(()=>MTAppRuntimeRevision)).toBe('runtime-9289');
    await tab.close();s.offline=false;await context.setOffline(false);
  }
  if(fault!=='cut')return;
  s.fault='';await update(page);await waiting(page);
  await expect(page.locator('#screen-calculator')).toBeVisible();
  expect(await page.evaluate(()=>window.blankEditor)).toBe('still open');
  s.offline=true;await context.setOffline(true);await page.goto('about:blank');await activated(s);await page.goto(url+'/index.html');await waitAppReady(page);
  expect(await page.evaluate(()=>MTAppRuntimeRevision)).toBe(target.runtime);
}));
test('OPFS read retry, query assets, offline route, IDB upgrade and writer recovery',async({page,context})=>fixture(context,async(url,s)=>{
  s.release=2;await gotoApp(page,url);await waitServiceWorkerCacheReady(page);
  const other=await context.newPage();await gotoApp(other,url);
  s.offline=true;await context.setOffline(true);
  await page.addScriptTag({url:url+'/vendor/pmtiles/pmtiles.js?map=1'});
  const {bytes}=require('../tests/helpers/offline-map-fixture').fixture({size:4096});
  const result=await page.evaluate(async data=>{
    const m=MTOfflineMap;
    await m.install(new File([Uint8Array.from(data)],'synthetic.pmtiles'));m.setMode('offline');
    const meta=localStorage.getItem(m.META_KEY);
    const get=FileSystemFileHandle.prototype.getFile;
    FileSystemFileHandle.prototype.getFile=async function(){
      FileSystemFileHandle.prototype.getFile=get;throw new DOMException('temporary','NotReadableError');
    };
    const failed=await m.installed();
    const retry=await m.archive();
    return {failed,same:localStorage.getItem(m.META_KEY)===meta,mode:m.getMode(),
      version:(await retry.archive.getHeader()).specVersion,bytes:Array.from(new Uint8Array(await retry.file.arrayBuffer()))};
  },Array.from(bytes));
  expect(result).toEqual({failed:null,same:true,mode:'offline',version:3,bytes:Array.from(bytes)});
  expect(await page.evaluate(async()=>Promise.all(['icon-192.png?x','manifest.json?x','styles.css?v=1','missing.js'].map(async file=>(await fetch(file)).status)))).toEqual([200,200,200,503]);
  await createTicketViaUi(page,'writer-9290');
  const id=await page.evaluate(()=>tickets[0].id);
  await page.close();
  expect(await other.evaluate(()=>ticketsDbPut([]))).toBe(false);
  await other.goto(url+'/tickets?offline=1');await waitAppReady(other);
  expect(await other.evaluate(()=>[MTSingleWriterLock.canWrite(),...tickets.map(t=>t.id)])).toEqual([true,id]);
  expect(await other.evaluate(()=>new Promise((resolve,reject)=>{
    const req=indexedDB.open('masterTrackerTickets',2);
    req.onblocked=()=>reject(Error('blocked'));req.onerror=()=>reject(req.error);
    req.onsuccess=async()=>{req.result.close();resolve([ticketsDb===null,(await ticketsDbRead()).status,await ticketsDbPut([])]);};
  }))).toEqual([true,'error',false]);
}));
test('9289 baseline admits fake map JS and drops OPFS metadata',async({page,context})=>fixture(context,async(url,s)=>{
  s.release=1;s.fault='html';await gotoApp(page,url);await waitServiceWorkerCacheReady(page);
  expect(await page.evaluate(async()=>(await fetch('js/offline-map-download-core.js')).text())).toBe('<html>error</html>');
  expect(s.hits).toBeGreaterThan(0);
  await page.addScriptTag({url:url+'/vendor/pmtiles/pmtiles.js'});
  const {bytes}=require('../tests/helpers/offline-map-fixture').fixture({size:4096});
  const lost=await page.evaluate(async data=>{
    await MTOfflineMap.install(new File([Uint8Array.from(data)],'baseline.pmtiles'));
    const before=MTOfflineMap.readMeta();
    FileSystemFileHandle.prototype.getFile=async()=>{throw new DOMException('temporary','NotReadableError');};
    await MTOfflineMap.installed();
    return !!before&&!MTOfflineMap.readMeta();
  },Array.from(bytes));
  expect(lost).toBe(true);
}));
test('SW script 404 via HTTPS, then Later is scoped to one waiting version',async({page,context})=>fixture(context,async(url,s)=>{
  s.release=2;await gotoApp(page,url);const old=await waitServiceWorkerCacheReady(page);
  s.fault='worker';
  await expect(update(page)).rejects.toThrow();expect(s.hits).toBeGreaterThan(0);
  expect(await waitServiceWorkerCacheReady(page)).toBe(old);
  s.fault='';await editor(page);await page.fill('#f_note','KEEP-EDITING');
  for(const version of ['next','newer']){
    s.suffix=version;await update(page);
    await expect(page.locator('#appUpdateLaterBtn')).toBeVisible();
    await page.click('#appUpdateApplyBtn');
    await expect(page.locator('#f_note')).toHaveValue('KEEP-EDITING');
    await page.click('#appUpdateLaterBtn');
    await expect(page.locator('#appUpdateLaterBtn')).toHaveCount(0);
  }
}));

// Validate all release URLs, not just a minimum entry count or the cache name.
async function checkRelease(page,root,revision){
  const worker=fs.readFileSync(path.join(root,'sw.js'),'utf8');
  const assets=Array.from(worker.split('];')[0].matchAll(/'(\.\/[^']*)'/g),m=>m[1]);
  const cacheName='maister-treker-v9128-'+revision;
  const info=await page.evaluate(async({assets,cacheName})=>{
    const names=(await caches.keys()).filter(k=>k.startsWith('maister-treker-'));
    if(!names.includes(cacheName))return {names};
    const cache=await caches.open(cacheName);
    const keys=new Set((await cache.keys()).map(req=>req.url));
    const missing=assets.filter(asset=>!keys.has(new URL(asset,document.baseURI).href));
    const projection=await import('./js/dispatcher-report-projection.mjs');
    return {names,count:keys.size,missing,revision:MTAppRuntimeRevision,dto:typeof projection.buildDTO};
  },{assets,cacheName});
  expect(info).toEqual({names:[cacheName],count:assets.length,missing:[],revision,dto:'function'});
  console.log('Offline cache',revision,info.count,'/',assets.length,'projection OK');
}
async function exportWithWorker(page){
  await page.evaluate(()=>Object.defineProperty(FileSystemFileHandle.prototype,'createWritable',{value:undefined}));
  await page.click('.tab-btn[data-tab="settings"]');
  await (await page.evaluate(()=>MTAppRuntimeRevision)==='runtime-9289'?page.getByRole('button',{name:/Дані та резервні копії/}):page.locator('[data-settings-hub="data"]')).click();
  const data=page.locator('details').filter({has:page.locator('#exportJsonBtn')});
  if(!await data.evaluate(el=>el.open))await data.locator('summary').first().click();
  await page.click('#largeBackup summary');
  const started=page.waitForEvent('worker',{predicate:w=>w.url().endsWith('/js/backup-writer.js'),timeout:30000});
  await page.click('#largeSave');
  for(const id of ['#mtBackupPw1','#mtBackupPw2'])await page.fill(id,'synthetic-archive-pass');
  await page.click('#mtBackupPwOk');
  await started;
  await expect(page.locator('#largeStatus')).toContainText('підготовлено',{timeout:30000});
  expect(await page.evaluate(async()=>{
    const dir=await (await navigator.storage.getDirectory()).getDirectoryHandle('mt-backup-v2');
    return (await (await dir.getFileHandle('local.mtbackup')).getFile()).slice(0,8).text();
  })).toBe('MTBACK02');
  console.log('Offline MTB2 via backup-writer.js, header MTBACK02, verified by app');
}
for(const [asset,fault] of [
  ['/js/backup-writer.js','404'],['/js/backup-writer.js','corrupt'],
  ['/js/dispatcher-report-projection.mjs','404'],['/mcp/src/ask/physical-consumption.js','corrupt']
])test('required dynamic '+asset+' '+fault+' rejects install and recovers',async({page,context})=>fixture(context,async(url,s)=>{
  s.release=1;await gotoApp(page,url);await waitServiceWorkerCacheReady(page);
  s.release=2;s.asset=asset;s.fault=fault;
  const state=await page.evaluate(async()=>{
    const reg=await navigator.serviceWorker.getRegistration();
    const outcome=new Promise(resolve=>reg.onupdatefound=()=>{
      const worker=reg.installing;
      worker.onstatechange=()=>{
        if(['redundant','installed','activated'].includes(worker.state))resolve(worker.state);
      };
    });
    await reg.update();return outcome;
  });
  console.log(asset,fault,'hits',s.hits,'install',state);
  expect(s.hits).toBeGreaterThan(0);expect(state).toBe('redundant');
  s.offline=true;await context.setOffline(true);await page.reload();await waitAppReady(page);
  await checkRelease(page,process.env.MT_69,'runtime-9289');
  if(asset.endsWith('backup-writer.js'))await exportWithWorker(page);
  s.fault='';s.offline=false;await context.setOffline(false);
  await update(page);await waiting(page);
  await page.goto('about:blank');await activated(s);
  s.offline=true;await context.setOffline(true);
  await page.goto(url+'/index.html');await waitAppReady(page);
  await checkRelease(page,path.resolve(__dirname,'..'),target.runtime);
  if(asset.endsWith('backup-writer.js'))await exportWithWorker(page);
}));

for(const source of ['9290','9291'])test(source+' to candidate preserves the ticket and pending journal through offline restart',async({page,context})=>{
  const baseline=source==='9290'?process.env.MT_70:process.env.MT_71;
  test.skip(!baseline,'Set the release root for '+source);
  await fixture(context,async(url,s)=>{
    s.release=source==='9290'||!process.env.MT_70?3:4;await gotoApp(page,url);await waitServiceWorkerCacheReady(page);
    await createTicketViaUi(page,'UpgradeCase');
    const inspect=p=>p.evaluate(async()=>{
      await syncEngine.write;
      return [tickets.map(t=>[t.id,t.clientName]),MTSyncEngineCore.pending(await MTSyncJournalStorage.load()).map(h=>h.requestId)];
    });
    const before=await inspect(page);
    expect(before[0]).toHaveLength(1);expect(before[1]).toHaveLength(1);
    expect(before[1][0]).toBeTruthy();
    s.release=2;await update(page);await waiting(page);
    expect(await page.evaluate(()=>MTAppRuntimeRevision)).toBe('runtime-'+source);
    await page.close();await activated(s);
    const fresh=await context.newPage();await fresh.goto(url+'/index.html');await waitAppReady(fresh);
    expect(await fresh.evaluate(()=>MTAppRuntimeRevision)).toBe(target.runtime);
    expect(await inspect(fresh)).toEqual(before);
    s.offline=true;await context.setOffline(true);await fresh.reload();await waitAppReady(fresh);
    expect(await inspect(fresh)).toEqual(before);
  });
});
