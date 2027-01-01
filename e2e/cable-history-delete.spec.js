'use strict';
const {test,expect,gotoApp,waitAppReady}=require('./app-test');
async function history(page){
  await page.locator('.tab-btn[data-tab="tools"]').click();
  await page.locator('[data-tools-action="cable-meter"]').click();
  await page.locator('#cableMeterTabHistory').click();
}
const row=(page,marks)=>page.locator('.cable-history-row').filter({hasText:marks});
async function select(page,marks){await row(page,marks).locator('input').check();}
async function confirm(page){await page.locator('#cableHistoryDelete').click();await expect(page.locator('[data-modal-confirm]')).toBeVisible();await page.locator('[data-modal-confirm]').click();}
test('delete standalone and linked measurements offline, including retained source, without changing bill or ticket',async({page,context,appEnv})=>{
  await page.setViewportSize({width:320,height:740});
  const errors=await gotoApp(page,appEnv.url);await context.setOffline(true);
  const fixture=await page.evaluate(async()=>{
    const mk=(id,start,end,paid=0)=>({id,start,end,direction:'up',kind:'Оптика',billableMeters:paid,fiberCount:1,recordedAt:'2026-12-31T12:00:00Z'});
    const linked=mk('linked',3120,3200,20),free=mk('free',5400,5510),keep=mk('keep',6000,6050);
    settings.cableMeterHistory=[{...linked,billableMeters:0},free,keep];saveSettings();
    const t={...calcState,id:'ticket-cable',type:'Ремонт',city:'Тест',street:'Тестова',house:'7',address:'Тестова 7',date:'31.12.2026',time:'13:52',payment:'Готівка',sum:200,content:'Тестова заявка',cables:[{id:'opt',label:'Оптика',meters:20,pricePerMeter:10}],cableMeasurements:[linked, mk('keep-linked',7000,7030)]};
    tickets.push(t);if(!await saveTickets())throw Error('seed');
    return {sum:t.sum,cables:t.cables,content:t.content};
  });
  await history(page);
  await expect(row(page,'5400 → 5510')).toBeVisible();
  await expect(row(page,'3120 → 3200')).toBeVisible();
  await select(page,'5400 → 5510');await select(page,'3120 → 3200');
  await expect(page.locator('#cableHistoryDelete')).toBeEnabled();
  await page.locator('#cableHistoryDelete').click();
  await page.locator('[data-modal-cancel]').click();
  await expect(row(page,'5400 → 5510')).toBeVisible();
  await expect(row(page,'3120 → 3200')).toBeVisible();
  await select(page,'5400 → 5510');await select(page,'3120 → 3200');
  await confirm(page);
  await expect(row(page,'5400 → 5510')).toHaveCount(0);
  await expect(row(page,'3120 → 3200')).toHaveCount(0);
  await expect(row(page,'6000 → 6050')).toBeVisible();
  await expect(row(page,'7000 → 7030')).toBeVisible();
  await page.reload();await waitAppReady(page);await history(page);
  await expect(row(page,'5400 → 5510')).toHaveCount(0);
  await expect(row(page,'3120 → 3200')).toHaveCount(0);
  const after=await page.evaluate(()=>({history:settings.cableMeterHistory.map(r=>r.id),ticket:tickets.find(t=>t.id==='ticket-cable')}));
  expect(after.history).toEqual(['keep']);expect(after.ticket.cableMeasurements.map(r=>r.id)).toEqual(['keep-linked']);
  expect(after.ticket).toMatchObject(fixture);expect(errors).toEqual([]);
});
test('storage failure preserves standalone measurement and refuses stale draft',async({page,appEnv})=>{
  await gotoApp(page,appEnv.url);
  await page.evaluate(()=>{settings.cableMeterHistory=[{id:'free',start:100,end:150,direction:'up',kind:'Оптика',billableMeters:0,recordedAt:'2026-12-31T12:00:00Z'}];saveSettings();});
  await history(page);
  await select(page,'100 → 150');
  await page.evaluate(()=>{window.__saveSettings=saveSettings;saveSettings=()=>false;});
  await confirm(page);await expect(row(page,'100 → 150')).toBeVisible();
  expect(await page.evaluate(()=>settings.cableMeterHistory.length)).toBe(1);
  await page.evaluate(()=>{saveSettings=window.__saveSettings;calcState.cableMeasurements=settings.cableMeterHistory.slice();});
  await select(page,'100 → 150');await page.locator('#cableHistoryDelete').click();
  await expect(page.locator('#toastRoot')).toContainText('чернетку');
  expect(await page.evaluate(()=>settings.cableMeterHistory.length)).toBe(1);
});
test('failed linked ticket write rolls back measurement and retained source',async({page,appEnv})=>{
  await gotoApp(page,appEnv.url);
  await page.evaluate(async()=>{
    const r={id:'linked-failure',start:500,end:550,direction:'up',kind:'Оптика',billableMeters:0,recordedAt:'2026-12-31T12:00:00Z'};
    settings.cableMeterHistory=[r];saveSettings();
    tickets.push({...calcState,id:'ticket-failure',type:'Ремонт',city:'Тест',street:'Тестова',house:'8',date:'31.12.2026',time:'13:52',sum:0,cableMeasurements:[r]});
    if(!await saveTickets())throw Error('seed');
  });
  await history(page);await select(page,'500 → 550');
  await page.evaluate(()=>{window.__saveTickets=saveTickets;let n=0;saveTickets=(...args)=>++n===1?Promise.resolve(false):window.__saveTickets(...args);});
  await confirm(page);
  await expect(row(page,'500 → 550')).toBeVisible();
  const result=await page.evaluate(()=>({source:settings.cableMeterHistory.map(r=>r.id),linked:tickets.find(t=>t.id==='ticket-failure').cableMeasurements.map(r=>r.id)}));
  expect(result).toEqual({source:['linked-failure'],linked:['linked-failure']});
});

test('closing during mixed deletion leaves the linked mark retryable with bill intact',async({page,context,appEnv})=>{
  await gotoApp(page,appEnv.url);
  const bill=await page.evaluate(async()=>{
    const mk=(id,start,end,paid=0)=>({id,start,end,direction:'up',kind:'Оптика',billableMeters:paid,fiberCount:1,recordedAt:'2026-12-31T12:00:00Z'});
    const linked=mk('crash-linked',1000,1080,20), free=mk('crash-free',2000,2030),keep=mk('crash-keep',3000,3020);
    settings.cableMeterHistory=[{...linked,billableMeters:0},free,keep];saveSettings();
    const t={...calcState,id:'crash-ticket',type:'Ремонт',city:'Тест',street:'Тестова',house:'9',date:'31.12.2026',time:'13:52',payment:'Готівка',sum:200,cables:[{id:'opt',label:'Оптика',meters:20,pricePerMeter:10}],cableMeasurements:[linked]};
    tickets.push(t);if(!await saveTickets())throw Error('seed');
    return {sum:t.sum,cables:t.cables};
  });
  await history(page);await select(page,'1000 → 1080');await select(page,'2000 → 2030');
  await page.evaluate(()=>{saveTickets=()=>{window.__interruptedCableWrite=true;return new Promise(()=>{});};});
  await confirm(page);await expect.poll(()=>page.evaluate(()=>window.__interruptedCableWrite===true)).toBe(true);
  await page.close();
  const fresh=await context.newPage();await gotoApp(fresh,appEnv.url);await history(fresh);
  await expect(row(fresh,'2000 → 2030')).toHaveCount(0);
  await expect(row(fresh,'1000 → 1080')).toBeVisible();
  await expect(row(fresh,'3000 → 3020')).toBeVisible();
  expect(await fresh.evaluate(()=>tickets.find(t=>t.id==='crash-ticket'))).toMatchObject(bill);
  await select(fresh,'1000 → 1080');await confirm(fresh);
  await expect(row(fresh,'1000 → 1080')).toHaveCount(0);
  const result=await fresh.evaluate(()=>({source:settings.cableMeterHistory.map(r=>r.id),ticket:tickets.find(t=>t.id==='crash-ticket')}));
  expect(result.source).toEqual(['crash-keep']);expect(result.ticket.cableMeasurements).toEqual([]);expect(result.ticket).toMatchObject(bill);
});

test('linked delete survives broken list render with one durable report',async({page,context,appEnv})=>{
  await gotoApp(page,appEnv.url);await context.setOffline(true);
  const fixture=await page.evaluate(async()=>{
    const mk=(id,start,end,paid=0)=>({id,start,end,direction:'up',kind:'Оптика',billableMeters:paid,fiberCount:1,recordedAt:'2026-12-31T12:00:00Z'});
    const linked=mk('linked',3120,3200,20),free=mk('free',5400,5510),keep=mk('keep',6000,6050);
    settings.cableMeterHistory=[{...linked,billableMeters:0},free,keep];saveSettings();
    const t={...calcState,id:'ticket-cable',type:'Ремонт',city:'Тест',street:'Тестова',house:'7',address:'Тестова 7',date:'31.12.2026',time:'13:52',payment:'Готівка',sum:200,content:'Тестова заявка',cables:[{id:'opt',label:'Оптика',meters:20,pricePerMeter:10}],cableMeasurements:[linked, mk('keep-linked',7000,7030)]};
    tickets.push(t);if(!await saveTickets())throw Error('seed');
    return {sum:t.sum,cables:t.cables,content:t.content};
  });
  await history(page);

  await page.evaluate(()=>{window.notices=[];window.showToast=t=>notices.push(t);renderTicketsScreen=()=>{throw Error('synthetic render')};});
  await select(page,'3120 → 3200');await confirm(page);
  await expect.poll(()=>page.evaluate(()=>notices.join(' '))).toContain('Замірів видалено');
  expect(await page.evaluate(()=>notices.join(' '))).not.toContain('Не вдалося зберегти');
  await page.reload();await waitAppReady(page);
  expect(await page.evaluate(()=>[tickets[0].cableMeasurements.length,JSON.parse(localStorage.mtDispatcherReportOutboxV1).operations.map(x=>x.id)])).toEqual([1,['ticket-cable']]);
});
