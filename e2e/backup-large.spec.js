'use strict';
const fs=require('node:fs/promises');
const {test,expect,gotoApp,waitAppReady}=require('./app-test');
const pw='synthetic-archive-pass';
const photoA='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMBAFDv8l8AAAAASUVORK5CYII=';
const photoB='data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
async function toolsData(page){
  await page.locator('.tab-btn[data-tab="settings"]').click();
  await page.locator('[data-settings-hub="data"]').click();
  const data=page.locator('details').filter({has:page.locator('#exportJsonBtn')});
  if(!await data.evaluate(el=>el.open))await data.locator('summary').first().click();
}
test('v2 offline export, isolation and verification',async({page,context,browser,appEnv})=>{
  const requests=[];
  function filter(route){const request=route.request();requests.push(request.method());return route.abort();}
  const external=/^https?:\/\/(?!127\.0\.0\.1|localhost)/;
  await context.route(external,filter);
  await gotoApp(page,appEnv.url);
  const original=await page.evaluate(async({photoA,photoB})=>{
    const t={...blankTicketObject(),id:'backup-demo-ticket',date:'17.12.2026',type:'Ремонт',city:'Тестове',street:'Тестова',house:'3',clientName:'Тестовий абонент',
      login:'synthetic-local-subscriber',masterNote:'synthetic-local-note',photos:['idb:backup-a'],networkPointIds:['backup-demo-point']};
    const shift={id:'backup-demo-shift',date:'17.12.2026',hours:7,coworker:'Сам'};
    if(!await photoDbPut('idb:backup-a',photoA)||!await photoDbPut('idb:backup-b',photoB))throw Error('photo fixture');
    toolsRestoreData({networkPoints:[{id:'backup-demo-point',type:'Інше',name:'Тестова точка',lat:1.125,lng:2.25,photoKeys:['idb:backup-b']}]});
    tickets=[t];shifts=[shift];
    if(!await saveTicketsLocalOnly()||!await saveShiftsLocalOnly())throw Error('record fixture');
    settings.tgShiftsMsgChat='synthetic-chat-binding';settings.hourlyRate=154;settings.tgBotToken='synthetic-system-secret';saveSettings();
    const queued=syncEngine.core.enqueue(syncEngine.state,{entity:'ticket',id:t.id,payload:{content:'pending synthetic change'}},()=>crypto.randomUUID());
    await syncEngine.replaceState(queued,syncEngine.state);
    await MTDispatcherReport.submit(t.id,'upsert');
    deletedTickets=[{...t,id:'trash',deletedAt:Date.now()}];naryadQueue=[{id:'job',text:'demo'}];
    localStorage.setItem('ticketDraft',JSON.stringify({state:{clientName:'draft',apiKey:'synthetic-system-secret'},originalPhotoKeys:[]}));
    localStorage.setItem('mtToolsCalculatorDraftV1',JSON.stringify({state:{clientName:'toolsdraft'}}));
    return {ids:Object.keys(queued.records),point:toolsExportData().networkPoints[0].id};
  },{photoA,photoB});
  await toolsData(page);
  await page.evaluate(()=>{Object.defineProperty(FileSystemFileHandle.prototype,'createWritable',{value:undefined});});
  await page.click('#largeBackup summary');
  await page.click('#largeSave');
  await page.fill('#mtBackupPw1',pw);await page.fill('#mtBackupPw2',pw);await page.click('#mtBackupPwOk');
  await expect(page.locator('#largeStatus')).toContainText('підготовлено');
  const event=page.waitForEvent('download');
  await page.click('#largeDownload');
  const encrypted=await fs.readFile(await (await event).path());
  expect(encrypted.subarray(0,8).toString()).toBe('MTBACK02');
  const file={name:'archive.mtbackup',mimeType:'application/octet-stream',buffer:encrypted};
  const B=require('../js/backup-blocks');
  const data=await B.read(new Blob([encrypted]),pw,()=>true);
  expect(JSON.stringify(data)).not.toContain('synthetic-chat-binding');
  expect(JSON.stringify(data)).not.toContain('synthetic-system-secret');
  expect(data.extras.deletedTickets[0].id).toBe('trash');
  expect(data.extras.naryadQueue[0].id).toBe('job');
  await page.click('#largeVerify');await page.locator('#largeOpen').setInputFiles(file);
  await page.fill('#mtBackupPw1',pw);await page.click('#mtBackupPwOk');
  await expect(page.locator('#largeStatus')).toContainText('Перевірено');
  for(const crash of [false,true,'rescue','previous']){
    const dest=await browser.newContext();await dest.route(external,filter);
    const p=await dest.newPage();
    await gotoApp(p,appEnv.url);await toolsData(p);
    await p.click('#largeBackup summary');
    await p.evaluate(async crash=>{
      tickets=[{...blankTicketObject(),id:'original',date:'01.12.2026'}];
      await saveTicketsLocalOnly();
      naryadQueue=[{id:'original-job'}];
      localStorage.setItem('naryadQueue',JSON.stringify(naryadQueue));
      if(crash==='previous')await writeTicketDraft({ts:1,state:{clientName:'before'}});
      if(typeof crash==='string'){
        const set=Storage.prototype.setItem;
        Storage.prototype.setItem=function(k,v){
          if(k==='ticketDraft')throw new DOMException('quota','QuotaExceededError');
          return set.call(this,k,v);
        };
      }
      if(crash)syncEngine.replaceState=()=>{window.stopBeforeJournal=true;return new Promise(()=>{});};
    },crash);
    await p.click('#largeRestore');await p.locator('#largeOpen').setInputFiles(file);
    await p.fill('#mtBackupPw1',pw);await p.click('#mtBackupPwOk');
    await p.click('[data-modal-confirm]');await p.getByRole('button',{name:'Відновити',exact:true}).click({timeout:6000});
    if(crash){
      await p.waitForFunction(()=>window.stopBeforeJournal,null,{timeout:7000});
      const session=await dest.newCDPSession(p),dead=p.waitForEvent('crash');
      void session.send('Page.crash').catch(()=>{});await dead;await p.close();
      const q=await dest.newPage();
      if(crash==='previous'){
        await q.goto(appEnv.url+'/index.html');await q.waitForSelector('[data-modal-cancel]');
        expect(await q.evaluate(async()=>(await readTicketDraft()).state.clientName)).toBe('before');
        await q.click('[data-modal-cancel]');await waitAppReady(q);
      }else await gotoApp(q,appEnv.url);
      expect(await q.evaluate(()=>readTicketDraft())).toBeNull();
      expect(await q.evaluate(async()=>[tickets.map(t=>t.id),naryadQueue.map(n=>n.id),!!await MTSyncJournalStorage.recovery(),localStorage.getItem('ticketDraft'),await photoDbGet('idb:backup-a')])).toEqual([['original'],['original-job'],false,null,null]);
    }else{
      await expect(p.locator('#largeStatus')).toContainText('Відновлено');
      const result=await p.evaluate(async()=>{
        let sent=0;
        syncEngine.transport.send=async()=>{sent++;throw Error('unexpected send')};
        await syncEngine.flush();
        const paused=syncEngine.state.restorePaused;
        syncEngine.transport.verifyStrict=async()=>({status:'unknown'});
        await syncEngine.resumeRestoredQueue();await syncEngine.flush();
        return [tickets[0].id,shifts[0].hours,toolsExportData().networkPoints[0].id,
          await photoDbGet('idb:backup-a'),await photoDbGet('idb:backup-b'),
          deletedTickets[0].id,naryadQueue[0].id,JSON.parse(localStorage.ticketDraft).state.clientName,
          JSON.parse(localStorage.mtToolsCalculatorDraftV1).state.clientName,paused,sent,syncEngine.pendingCount()];
      });
      expect(result).toEqual(['backup-demo-ticket',7,'backup-demo-point',photoA,photoB,'trash','job','draft','toolsdraft',true,0,1]);
    }
    await dest.close();
  }
  await page.evaluate(()=>{const get=photoDbGet;photoDbGet=async k=>{tickets[0].clientName='Edited';return get(k)};});
  await page.click('#largeSave');await page.fill('#mtBackupPw1',pw);await page.fill('#mtBackupPw2',pw);await page.click('#mtBackupPwOk');
  await expect(page.locator('#largeStatus')).toContainText('Дані змінено');
  await page.evaluate(()=>{navigator.storage.estimate=async()=>({usage:1,quota:10});});
  await page.click('#largeSave');await page.fill('#mtBackupPw1',pw);await page.fill('#mtBackupPw2',pw);await page.click('#mtBackupPwOk');
  await expect(page.locator('#largeStatus')).toContainText('Бракує місця');
});
