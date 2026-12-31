'use strict';
const fs=require('node:fs/promises');
const {test,expect,gotoApp,waitAppReady}=require('./app-test');
const pw='synthetic-cable-backup';
async function openData(page){
  await page.locator('.tab-btn[data-tab="settings"]').click();
  await page.locator('[data-settings-hub="data"]').click();
  const data=page.locator('details').filter({has:page.locator('#exportJsonBtn')});
  if(!await data.evaluate(el=>el.open))await data.locator('summary').first().click();
  await page.locator('#largeBackup summary').click();
}
test('MTBACK02 keeps cable marks with ticket, full recovery and address history offline',async({page,context,browser,appEnv})=>{
  const external=/^https?:\/\/(?!127\.0\.0\.1|localhost)/;
  await context.route(external,route=>route.abort());
  await gotoApp(page,appEnv.url);
  const original=await page.evaluate(async()=>{
    const t={...blankTicketObject(),id:'cable-demo',type:'Підключення',date:'24.12.2026',time:'12:00',city:'Тестове місто',street:'Тестова',house:'42',address:'Тестова 42',payment:'Готівка',cables:[{label:'Оптика',meters:50,pricePerMeter:5}]};
    const m=MTCableMeter;
    if(!m.add(t,{id:'demo-one',start:1412,end:1468,direction:'up',billableMeters:0,kind:'Оптика',recordedAt:'2026-12-24T10:00:00Z'})||!m.add(t,{id:'demo-two',start:1524,end:1468,direction:'down',billableMeters:50,kind:'Оптика',fiberCount:12,recordedAt:'2026-12-24T11:00:00Z'}))throw Error('fixture');
    if(!m.savePending(t,{id:'demo-pending',start:385,kind:'Оптика',fiberCount:4,recordedAt:'2026-12-24T13:00:00Z'}))throw Error('pending fixture');
    tickets=[t];if(!await saveTicketsLocalOnly())throw Error('save');
    settings.cableMeterHistory=[{id:"standalone-one",start:10,end:30,direction:"up",kind:"Оптика",fiberCount:4,billableMeters:0,recordedAt:"2026-12-24T12:00:00Z"}];settings.cableMeterPendingHistory=[{id:"free-first",start:920,kind:"Оптика",fiberCount:1,recordedAt:"2026-12-24T13:00:00Z"}];saveSettings();
    return {records:m.records(t),pending:m.pendingRecords(t),cables:t.cables,history:settings.cableMeterHistory,standalonePending:settings.cableMeterPendingHistory};
  });
  await openData(page);await page.evaluate(()=>{if(window.FileSystemFileHandle)Object.defineProperty(FileSystemFileHandle.prototype,'createWritable',{value:undefined});});
  await page.click('#largeSave');await page.fill('#mtBackupPw1',pw);await page.fill('#mtBackupPw2',pw);await page.click('#mtBackupPwOk');
  await expect(page.locator('#largeStatus')).toContainText('підготовлено');
  const event=page.waitForEvent('download');await page.click('#largeDownload');
  const encrypted=await fs.readFile(await (await event).path());
  expect(encrypted.subarray(0,8).toString()).toBe('MTBACK02');expect(encrypted.toString()).not.toContain('demo-one');
  const B=require('../js/backup-blocks'),data=await B.read(new Blob([encrypted]),pw,()=>true);
  expect(data.tickets[0].cableMeasurements).toEqual(original.records);expect(data.tickets[0].cablePendingMeasurements).toEqual(original.pending);expect(data.settings.cableMeterHistory).toEqual(original.history);expect(data.settings.cableMeterPendingHistory).toEqual(original.standalonePending);
  const dest=await browser.newContext();try{
    await dest.route(external,route=>route.abort());const p=await dest.newPage();await gotoApp(p,appEnv.url);await openData(p);
    await p.click('#largeRestore');await p.locator('#largeOpen').setInputFiles({name:'archive.mtbackup',mimeType:'application/octet-stream',buffer:encrypted});
    await p.fill('#mtBackupPw1',pw);await p.click('#mtBackupPwOk');await p.click('[data-modal-confirm]');await p.getByRole('button',{name:'Відновити',exact:true}).click();
    await expect(p.locator('#largeStatus')).toContainText('Відновлено');
    const check=()=>p.evaluate(()=>({records:MTCableMeter.records(tickets[0]),pending:MTCableMeter.pendingRecords(tickets[0]),cables:tickets[0].cables,history:settings.cableMeterHistory,standalonePending:settings.cableMeterPendingHistory}));
    expect(await check()).toEqual(original);await p.reload();await waitAppReady(p);expect(await check()).toEqual(original);
    await p.locator('.tab-btn[data-tab="tools"]').click();await p.locator('[data-tools-action="cable-meter"]').click();
    await p.locator('#cableMeterTabHistory').click();await expect(p.locator('#cableMeterHistory')).toContainText('10 → 30');await expect(p.locator('#cableMeterHistory')).toContainText('4 волокон');await p.locator('#cableMeterHistoryQuery').fill('Тестова 42');
    await expect(p.locator('#cableMeterHistory')).toContainText('1412 → 1468');await expect(p.locator('#cableMeterHistory')).toContainText('1524 → 1468');
    await expect(p.locator('#cableMeterHistory')).toContainText('до оплати 50 м');
  }finally{await dest.close();}
});
