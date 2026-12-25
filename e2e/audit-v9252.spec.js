'use strict';
const {test,expect,gotoApp,waitAppReady}=require('./app-test');
const localOnly=async context=>context.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/,r=>r.abort());
test('decimal comma is preserved on real keyboard input; invalid values cannot save',async({page,context,appEnv})=>{
  await localOnly(context);await gotoApp(page,appEnv.url);
  await page.locator('#addTicketFab').click();await page.locator('[data-type="Ремонт"]').click();
  await page.locator('#f_client').fill('Synthetic money');
  await page.locator('#f_payment').selectOption('Готівка');
  await page.locator('details').filter({has:page.locator('#ticketCableMeterBtn')}).locator('summary').click();
  const meters=page.locator('.cab-meters').first(),price=page.locator('.cab-price').first();
  await meters.fill('');await meters.pressSequentially('12,5');await price.fill('7');
  expect(await meters.inputValue()).toBe('12,5');
  expect(await page.evaluate(()=>calcState.cables[0].meters)).toBe(12.5);
  await price.fill('-7');await page.locator('#saveTicketBtn').click();
  await expect(price).toHaveAttribute('aria-invalid','true');expect(await page.evaluate(()=>tickets.length)).toBe(0);
  await price.fill('7');await page.locator('#saveTicketBtn').click();
  await expect(page.locator('#screen-tickets')).toBeVisible();
  const t=await page.evaluate(()=>tickets[0]);expect(t.cables[0].meters).toBe(12.5);expect(t.cables[0].pricePerMeter).toBe(7);
});
test('quota failure saves emergency draft in IDB, restore and discard do not resurrect',async({page,context,appEnv})=>{
  await localOnly(context); await gotoApp(page,appEnv.url);
  await page.click('.tab-btn[data-tab="calculator"]');
  await page.evaluate(()=>{
    const orig=Storage.prototype.setItem;Storage.prototype.setItem=function(key,value){if(key==='ticketDraft')throw new DOMException('test quota','QuotaExceededError');return orig.call(this,key,value);};
  });
  await page.fill('#f_client','Synthetic quota recovery');
  await expect.poll(()=>page.evaluate(async()=> (await readTicketDraft())?.state.clientName)).toBe('Synthetic quota recovery');
  expect(await page.evaluate(()=>localStorage.getItem('ticketDraft'))).toBeNull();
  await page.reload();await page.locator('[data-modal-confirm]').click();await waitAppReady(page);
  await expect(page.locator('#f_client')).toHaveValue('Synthetic quota recovery');
  await page.reload();await page.locator('[data-modal-cancel]').click();await waitAppReady(page);
  expect(await page.evaluate(async()=>await readTicketDraft())).toBeNull();
  await page.reload();await waitAppReady(page);
  expect(await page.evaluate(async()=>await readTicketDraft())).toBeNull();
});
test('failed paid attach to raw restored ticket leaves active clean editor unchanged',async({page,context,appEnv})=>{
  await localOnly(context);await gotoApp(page,appEnv.url);
  await page.evaluate(()=>{
    const a={...blankCalcState(),id:'synthetic-a',type:'Ремонт',date:'24.12.2026',time:'10:00',city:'Test',street:'Alpha',house:'1',address:'Alpha 1'};
    const b={...blankCalcState(),id:'synthetic-b',type:'Ремонт',date:'24.12.2026',time:'11:00',city:'Test',street:'Beta',house:'2',address:'Beta 2',cloudImported:true};
    tickets=[a,b]; loadTicketIntoForm(a); editingTicketId=a.id;formTouchedByUser=false;
    mtOpenCableMeter(false);
  });
  await page.fill('#cableMeterStart','385');await page.fill('#cableMeterEnd','500');
  await page.selectOption('#cableMeterBilling','all');await page.click('#cableMeterAttach');
  await page.locator('#cableMeterTicketChoices button').filter({hasText:'Beta'}).click();
  expect(await page.evaluate(()=>editingTicketId)).toBe('synthetic-a');
  expect(await page.evaluate(()=>calcState.address)).toBe('Alpha 1');
});
test('history index built once per opening; filtering and paging do not scan all tickets again',async({page,context,appEnv})=>{
  await localOnly(context);await gotoApp(page,appEnv.url);
  await page.evaluate(()=>{
    const original=globalThis.MTCableMeter;window.auditHistoryScanCount=0;
    globalThis.MTCableMeter={...original,historyRows(...args){window.auditHistoryScanCount++;return original.historyRows(...args);}};
    settings.cableMeterHistory=Array.from({length:1000},(_,i)=>({id:'test-history-'+i,start:i,end:i+10,direction:'up',kind:'Оптика',fiberCount:1,billableMeters:0,recordedAt:'2026-12-25T10:00:00Z'}));
  });
  await page.click('.tab-btn[data-tab="tools"]');await page.click('[data-tools-action="cable-meter"]');
  expect(await page.evaluate(()=>window.auditHistoryScanCount)).toBe(0);
  await page.click('#cableMeterTabHistory');
  await page.fill('#cableMeterHistoryQuery','Оптика');await page.fill('#cableMeterHistoryQuery','Оптика 1');await page.fill('#cableMeterHistoryQuery','Оптика');
  await page.selectOption('#cableMeterHistorySort','meters');await page.click('#cableMeterHistoryMore');
  expect(await page.evaluate(()=>window.auditHistoryScanCount)).toBe(1);
});
