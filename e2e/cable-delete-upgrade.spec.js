'use strict';
const target=require('../scripts/verified-runtime.cjs');
const {test,expect,gotoApp,waitAppReady,waitServiceWorkerCacheReady}=require('./app-test');
const {startStaticServer}=require('./helpers/env');
const https=require('node:https'),http=require('node:http'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{execFileSync}=require('node:child_process');
test.use({ignoreHTTPSErrors:true,launchOptions:{args:['--ignore-certificate-errors','--disable-background-networking']}});
for(const source of ['9300','9302']){
test(source+' to candidate: preserved Vosk, pending mark and linked cable deletion through offline restart',async({context})=>{
 test.skip(!process.env['MT_'+source],'Set MT_'+source);
 const old=await startStaticServer(process.env['MT_'+source]),next=await startStaticServer(path.resolve(__dirname,'..'));
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'mt-pending-cable-tls-')),key=path.join(tmp,'key.pem'),cert=path.join(tmp,'cert.pem');
 execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=localhost','-addext','subjectAltName=IP:127.0.0.1','-keyout',key,'-out',cert],{stdio:'ignore'});
 let current=old.url,offline=false;
 const server=https.createServer({key:fs.readFileSync(key),cert:fs.readFileSync(cert)},(q,r)=>{
  if(q.url==='/observer')return r.end('<title>observer</title>');
  if(offline)return r.destroy();
  if(!q.url.startsWith('/mt/'))return r.writeHead(404).end();
  http.get(current+q.url.slice(3),up=>{r.writeHead(up.statusCode,up.headers);up.pipe(r)}).on('error',()=>r.destroy());
 });
 await new Promise(res=>server.listen(0,'127.0.0.1',res));
 try{
  await context.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/,r=>r.abort());
  const origin='https://127.0.0.1:'+server.address().port,url=origin+'/mt';
  const observer=await context.newPage();await observer.goto(origin+'/observer');
  const p=await context.newPage();await gotoApp(p,url);await waitServiceWorkerCacheReady(p);
  expect(await p.evaluate(()=>MTAppRuntimeRevision)).toBe('runtime-'+source);
  expect(await p.evaluate(()=>MTLocalSpeech.install('ru-RU'))).toBe(true);
  const before=await p.evaluate(()=>{
   settings.cableMeterHistory=[{id:'free-a',start:3120,end:3040,direction:'down',kind:'Оптика',fiberCount:1,billableMeters:0,recordedAt:'2026-12-29T11:25:00Z'},{id:'free-b',start:540,end:350,direction:'down',kind:'Оптика',fiberCount:2,billableMeters:0,recordedAt:'2026-12-24T21:44:00Z'}];saveSettings();
   return MTCableMeter.records({cableMeasurements:settings.cableMeterHistory});
  });
  await p.locator('#addTicketFab').click();await p.locator('[data-type="Ремонт"]').click();
  for(const [id,value] of [['f_city','Тест'],['f_street','Тестова'],['f_house','42']])await p.locator('#'+id).fill(value);
  await p.locator('#f_payment').selectOption('Безкоштовно');await p.locator('#saveTicketBtn').click();await expect(p.locator('#screen-tickets')).toBeVisible();
  const id=await p.evaluate(()=>tickets.find(t=>t.street==='Тестова'&&t.house==='42').id);
  current=next.url;await p.evaluate(async()=>{await (await navigator.serviceWorker.getRegistration()).update();});
  await expect.poll(()=>p.evaluate(async()=>!!(await navigator.serviceWorker.getRegistration()).waiting),{timeout:30000}).toBe(true);
  await p.goto('about:blank');
  await expect.poll(()=>observer.evaluate(async({target,source})=>{const r=await navigator.serviceWorker.getRegistration('/mt/');const keys=await caches.keys();return [r?.active?.state,r?.waiting?.state||'-',keys.includes(target.cacheName),keys.includes('maister-treker-v9128-runtime-'+source),keys.includes('mt-offline-voice-v1')]},{target,source:source}),{timeout:45000}).toEqual(['activated','-',true,false,true]);
  offline=true;await context.setOffline(true);
  const fresh=await context.newPage();await fresh.goto(url+'/index.html');await waitAppReady(fresh);
  expect(await fresh.evaluate(()=>MTAppRuntimeRevision)).toBe(target.runtime);
  expect(await fresh.evaluate(()=>MTLocalSpeech.available('ru-RU'))).toBe('available');
  expect(await fresh.evaluate(()=>MTTinySpeech.available())).toBe('downloadable');
  expect(await fresh.evaluate(()=>settings.cableMeterPendingHistory)).toEqual([]);
  expect(await fresh.evaluate(()=>MTCableMeter.records({cableMeasurements:settings.cableMeterHistory}))).toEqual(before);
  expect(await fresh.evaluate(id=>tickets.some(t=>t.id===id),id)).toBe(true);
  await fresh.locator('.tab-btn[data-tab="tools"]').click();await fresh.locator('[data-tools-action="cable-meter"]').click();await fresh.locator('#cableMeterTabHistory').click();
  await fresh.locator('#cableMeterHistory label').filter({hasText:'3120'}).locator('input').check();await fresh.locator('#cableHistoryBind').click();await fresh.locator('#cableMeterTicketQuery').fill('Тестова 42');await fresh.locator('#cableMeterTicketChoices button').filter({hasText:'Тестова 42'}).first().click();await fresh.locator('#saveTicketBtn').click();await expect(fresh.locator('#screen-tickets')).toBeVisible();await fresh.reload();await waitAppReady(fresh);
  expect((await fresh.evaluate(id=>MTCableMeter.records(tickets.find(t=>t.id===id)),id)).map(x=>[x.id,x.meters,x.billableMeters])).toEqual([['free-a',80,0]]);
  expect(await fresh.evaluate(()=>settings.cableMeterHistory.length)).toBe(2);
  await fresh.locator('.tab-btn[data-tab="tools"]').click();await fresh.locator('[data-tools-action="cable-meter"]').click();
  await fresh.locator('#cableMeterStart').fill('385');await fresh.locator('#cableMeterSaveHistory').click();
  await fresh.reload();await waitAppReady(fresh);
  expect(await fresh.evaluate(()=>settings.cableMeterPendingHistory[0].start)).toBe(385);
  await fresh.locator('.tab-btn[data-tab="tools"]').click();await fresh.locator('[data-tools-action="cable-meter"]').click();await fresh.locator('#cableMeterTabHistory').click();
  await fresh.locator('#cableMeterHistory label').filter({hasText:'3120'}).locator('input').check();
  await fresh.locator('#cableHistoryDelete').click();await fresh.locator('[data-modal-confirm]').click();
  await expect(fresh.locator('#cableMeterHistory label').filter({hasText:'3120'})).toHaveCount(0);
  await fresh.reload();await waitAppReady(fresh);
  expect(await fresh.evaluate(id=>MTCableMeter.records(tickets.find(t=>t.id===id)),id)).toEqual([]);
  expect(await fresh.evaluate(()=>settings.cableMeterHistory.map(r=>r.id))).toEqual(['free-b']);
  expect(await fresh.evaluate(()=>settings.cableMeterPendingHistory[0].start)).toBe(385);

 }finally{server.closeAllConnections();await new Promise(res=>server.close(res));await old.close();await next.close();fs.rmSync(tmp,{recursive:true,force:true});}
});
}
