'use strict';
const {test,expect,gotoApp,waitServiceWorkerCacheReady}=require('./app-test');

test.beforeEach(async ({page,appEnv})=>{
  await gotoApp(page,appEnv.url);
  await waitServiceWorkerCacheReady(page);
  await page.context().setOffline(true);
});

test('bulk import validates dates and keeps raw content and amount through editing',async ({page})=>{
  const result=await page.evaluate(async ()=>{
    const text=[
      '31.01.2026 12:00 QA synthetic\nСума: 660',
      '01.02.2026 12:00 QA synthetic\nСума: 20',
      '29.02.2024 12:00 Leap',
      '29.02.2026 Non-leap',
      '31.02.2026 Impossible',
      '12.31.2026 Transposed',
      '00.01.2026 Zero day'
    ].join('\n');
    await runBulkImport(text);
    return {...mtLastBulkImportStats};
  });
  expect(result).toEqual({imported:3,duplicates:0,rejected:4});
  const original=await page.evaluate(async ()=>{
    const ticket=tickets.find(t=>t.date==='31.01.2026');
    currentTicketDate=ticket.date;
    renderTicketsScreen();
    return {id:ticket.id,content:ticket.content,sum:ticket.sum};
  });
  await page.locator('.edit-ticket-btn').click();
  await expect(page.locator('#f_type')).toHaveValue('Імпорт');
  await expect(page.locator('#importedRawWrap')).toBeVisible();
  await expect(page.locator('#f_rawContent')).toHaveValue(original.content);
  await expect(page.locator('#f_rawSum')).toHaveValue('660');
  await page.fill('#f_note','QA unrelated edit');
  await page.click('#saveTicketBtn');
  await expect(page.locator('#screen-tickets')).toBeVisible();
  expect(await page.evaluate(async id=>{
    const ticket=(await ticketsDbGet()).find(t=>t.id===id);
    return [ticket.type,ticket.content,ticket.sum,ticket.note];
  },original.id)).toEqual(['Імпорт',original.content,660,'QA unrelated edit']);

  await page.click('.tab-btn[data-tab="calculator"]');
  await expect(page.locator('#f_type')).toBeEnabled();
  await expect(page.locator('#importedRawWrap')).toBeHidden();
  await page.fill('#f_client','QA regular');
  await page.fill('#f_callFee','500');
  await page.fill('#f_tariff','0');
  await page.selectOption('#f_payment','Готівка');
  await page.click('#saveTicketBtn');
  await expect(page.locator('#screen-tickets')).toBeVisible();
  expect(await page.evaluate(async ()=>{
    const ticket=(await ticketsDbGet()).find(t=>t.clientName==='QA regular');
    return [ticket.type,ticket.sum];
  })).toEqual(['Підключення',500]);
});

test('month navigation keeps selected days and aligns the manual shift report',async ({page})=>{
  await page.evaluate(()=>{
    currentTicketDate='31.01.2026';
    currentShiftDate='31.01.2026';
    statsViewDate=new Date(2026,0,31);
    shifts=[{date:'31.01.2026',hours:3},{date:'28.02.2026',hours:7}];
    renderShiftsScreen();
  });
  await page.click('#calendarToggleBtn');
  await page.click('#calNextMonth');
  await expect(page.locator('#calMonthLabel')).toHaveText('Лютий');
  expect(await page.evaluate(()=>[calendarViewDate.getFullYear(),calendarViewDate.getMonth()])).toEqual([2026,1]);
  await page.evaluate(()=>{calendarViewDate=new Date(2026,1,28);});
  await page.click('#calPrevMonth');
  await expect(page.locator('#calMonthLabel')).toHaveText('Січень');
  expect(await page.evaluate(()=>[calendarViewDate.getFullYear(),calendarViewDate.getMonth()])).toEqual([2026,0]);

  await page.click('.tab-btn[data-tab="shifts"]');
  await page.click('#shiftCalendarToggleBtn');
  await page.click('#shiftCalNextMonth');
  await expect(page.locator('#shiftCalMonthLabel')).toHaveText('Лютий 2026');
  await page.evaluate(()=>{shiftCalendarViewDate=new Date(2026,1,28);});
  await page.click('#shiftCalPrevMonth');
  await expect(page.locator('#shiftCalMonthLabel')).toHaveText('Січень 2026');

  await page.click('#statsNextMonth');
  await expect(page.locator('#statsMonthLabel')).toHaveText('Лютий 2026');
  await page.click('#statsPrevMonth');
  await expect(page.locator('#statsMonthLabel')).toHaveText('Січень 2026');
  await page.evaluate(()=>{statsViewDate=new Date(2026,0,31);});
  await page.click('#yearChart [data-month="1"]');
  await expect(page.locator('#statsMonthLabel')).toHaveText('Лютий 2026');
  const result=await page.evaluate(()=>[currentTicketDate,currentShiftDate,buildShiftMonthReport()]);
  expect(result.slice(0,2)).toEqual(['31.01.2026','31.01.2026']);
  expect(result[2]).toContain('28.02.2026');
  expect(result[2]).not.toContain('31.01.2026');
});
