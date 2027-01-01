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
test('encrypted export restores two kinds of photos, point links, shifts, settings and paused work in a fresh profile',async({page,context,browser,appEnv})=>{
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
    return {ids:Object.keys(queued.records),point:toolsExportData().networkPoints[0].id};
  },{photoA,photoB});
  await toolsData(page);
  await page.locator('#shareRecoveryBackupBtn').click();
  await page.locator('#mtBackupPw1').fill(pw);
  await page.locator('#mtBackupPw2').fill(pw);
  await page.locator('#mtBackupPwOk').click();
  await expect(page.locator('#saveRecoveryFileBtn')).toBeVisible();
  const downloadEvent=page.waitForEvent('download',{timeout:10000});
  await page.locator('#saveRecoveryFileBtn').click();
  const encrypted=await fs.readFile(await (await downloadEvent).path());
  expect(JSON.parse(encrypted).format).toBe('master-tracker-encrypted-backup');
  expect(encrypted.toString()).not.toContain('synthetic-local-subscriber');
  expect(await page.evaluate(async({envelope,pw})=>JSON.stringify(await MTBackupSystem.decrypt(envelope,pw)).includes('synthetic-chat-binding'),{envelope:JSON.parse(encrypted),pw})).toBe(false);
  const clean=await browser.newContext({acceptDownloads:true});
  try{
    await clean.route(external,filter);
    const dest=await clean.newPage();
    await gotoApp(dest,appEnv.url);
    await toolsData(dest);
    const load=async password=>{
      await dest.locator('#jsonImportInput').setInputFiles({name:'archive.json',mimeType:'application/json',buffer:encrypted});
      await dest.locator('#mtBackupPw1').fill(password);
      await dest.locator('#mtBackupPwOk').click();
    };
    await load('not-the-password');
    await expect(dest.locator('#toastRoot')).toContainText('Невірний пароль');
    expect(await dest.evaluate(()=>[tickets.length,shifts.length,toolsExportData().networkPoints.length])).toEqual([0,0,0]);
    await load(pw);
    await dest.getByRole('button',{name:'Відновити',exact:true}).click({timeout:10000});
    await expect(dest.locator('#backupRecoveryState')).toContainText('на паузі');
    await expect(dest.locator('#backupRecoveryState')).toContainText('1 записів для ручної звірки');
    async function check(){
      const state=await dest.evaluate(async()=>({
        tickets:tickets.map(t=>[String(t.id),t.login,t.masterNote,t.networkPointIds]),
        shift:shifts[0]?.hours,point:toolsExportData().networkPoints.map(p=>[p.id,p.lat,p.lng,p.photoKeys]),
        photos:[await photoDbGet('idb:backup-a'),await photoDbGet('idb:backup-b')],
        rate:Number(settings.hourlyRate),token:settings.tgBotToken||'',pause:syncEngine.state.restorePaused,
        ids:Object.keys(syncEngine.state.records),archive:syncEngine.state.dispatcherArchive.map(x=>x.id),
        liveDispatcher:MTDispatcherReport.status().unresolved
      }));
      expect(state).toEqual({
        tickets:[['backup-demo-ticket','synthetic-local-subscriber','synthetic-local-note',[original.point]]],
        shift:7,point:[[original.point,1.125,2.25,['idb:backup-b']]],photos:[photoA,photoB],
        rate:154,token:'',pause:true,ids:original.ids,archive:['backup-demo-ticket'],liveDispatcher:0
      });
    }
    await check();
    expect(await dest.evaluate(async()=>{
      const dims=[];
      for(const key of ['idb:backup-a','idb:backup-b']){
        const image=new Image();image.src=await photoDbGet(key);
        await image.decode();
        dims.push([image.naturalWidth,image.naturalHeight]);
      }
      return dims;
    })).toEqual([[1,1],[1,1]]);
    await dest.reload();await waitAppReady(dest);await check();
    expect(await dest.evaluate(async()=>{
      syncEngine.online=()=>true;
      syncEngine.transport={send(){throw Error('must stay paused');}};
      return await syncEngine.flush();
    })).toBe(false);
    expect(requests.filter(m=>m==='POST')).toEqual([]);
  }finally{await clean.close();}
});
