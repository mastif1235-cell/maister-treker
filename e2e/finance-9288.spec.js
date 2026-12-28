'use strict';
const {test,expect,gotoApp,waitAppReady}=require('./app-test');
test.beforeEach(async({page,context,appEnv})=>{
  await context.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/,r=>r.abort());
  await gotoApp(page,appEnv.url);
});
test('F01 F02 mixed threshold and note-only edit preserve stored fee',async({page})=>{
  await page.evaluate(()=>{settings.freeRepairCallThreshold=800;});
  await page.click('#addTicketFab');await page.click('[data-type="Ремонт"]');
  await page.fill('#f_client','Тест');await page.fill('#f_callFee','300');
  await page.selectOption('#f_payment','Змішана');
  await page.evaluate(()=>document.querySelectorAll('details:has(.eq-check)').forEach(el=>el.open=true));
  for(const [i,v] of ['350,02','300,31','149,67'].entries()){
    await page.locator('.eq-check').nth(i).check();await page.locator('.eq-price').nth(i).fill(v);
  }
  await page.evaluate(()=>document.querySelector('[data-key^=eq_][data-method=card]').click());
  await page.click('#saveTicketBtn');await page.waitForFunction(()=>tickets.length===1);
  const values=()=>page.evaluate(()=>tickets.map(t=>[t.sum,t.callFee,t.cashAmount,t.cardAmount]));
  expect(await values()).toEqual([[800,0,449.98,350.02]]);
  await page.waitForTimeout(800);
  await page.evaluate(()=>{settings.freeRepairCallThreshold=900;editTicket(tickets[0].id);});
  await page.evaluate(async()=>{f_note.value='Примітка';f_note.dispatchEvent(new Event('input',{bubbles:true}));await saveTicketFromForm(new Event('submit'));});
  await page.reload();await waitAppReady(page);
  expect(await values()).toEqual([[800,0,449.98,350.02]]);
  expect(await page.evaluate(()=>tickets[0].note)).toBe('Примітка');
});
test('F07 duplicate archive, conflicting ID cancel leaves one paid job',async({page})=>{
  const load=async amount=>page.evaluate(sum=>{
    const t={id:42,date:'31.12.2026',time:'12:30',type:'Ремонт',payment:'Готівка',sum:150,content:'Тест'};
    window.result9288=handleJsonImportFile(new File([JSON.stringify({backupVersion:2,tickets:[t,{...t,id:'42',sum}]})],'v2.json'));
  },amount);
  await load(150);
  for(let i=0;i<2;i++)await page.click('[data-modal-confirm]');
  await page.evaluate(()=>window.result9288);
  await load(250);
  await page.click('[data-modal-confirm]');
  await expect(page.getByText('Конфлікт ID у копії')).toBeVisible();
  await page.click('[data-modal-cancel]');await page.evaluate(()=>window.result9288);
  await page.reload();await waitAppReady(page);
  expect(await page.evaluate(()=>tickets.map(t=>[String(t.id),t.sum]))).toEqual([['42',150]]);
});
test('F08 F09 F10 ISO, wrong day, import without value and explicit zero',async({page})=>{
  const result=await page.evaluate(async()=>{
    const text='31.12.2026 10:20 Тест\nСума 150 грн\n01.01.2027 10:21 Тест\nСума: 0 грн\n01.01.2027 11:00 Немає даних';
    await runBulkImport(text);await runBulkImport(text);
    return [tickets.map(t=>[t.time,t.sum,!!t.amountUnknown]).sort(),mtPayloadDate('2026-12-31'),shiftToSyncPayload({date:'2027-01-01'}).date,mtPayloadDate('2026-02-29')];
  });
  expect(result).toEqual([[['10:20',150,false],['10:21',0,false],['11:00',null,true]],'31.12.2026','01.01.2027','']);
});
