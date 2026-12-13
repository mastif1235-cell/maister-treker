'use strict';
const {test,expect,gotoApp,waitServiceWorkerCacheReady}=require('./app-test');

test.beforeEach(async({page,appEnv})=>{
  await gotoApp(page,appEnv.url);
  await waitServiceWorkerCacheReady(page);
  await page.context().setOffline(true);
});

test('import editor reconciles an explicit amount before writing',async({page})=>{
  await page.evaluate(async()=>{
    await runBulkImport('10.06.2026 12:00 Synthetic\nСума: 660');
    currentTicketDate='10.06.2026';
    renderTicketsScreen();
  });
  await page.locator('.edit-ticket-btn').click();
  await page.locator('#f_rawSum').fill('667.50');
  await page.click('#saveTicketBtn');
  await expect(page.getByRole('dialog',{name:'Узгодити суму імпортованої заявки'})).toBeVisible();
  await page.getByRole('button',{name:'Скасувати збереження'}).click();
  expect(await page.evaluate(async()=>(await ticketsDbGet())[0].sum)).toBe(660);
  await page.click('#saveTicketBtn');
  await page.getByRole('button',{name:/Взяти з поля й оновити текст/}).click();
  await expect(page.locator('#screen-tickets')).toBeVisible();
  expect(await page.evaluate(async()=>{
    const t=(await ticketsDbGet())[0];
    return [t.type,t.sum,t.content.includes('Сума: 667,50')];
  })).toEqual(['Імпорт',667.5,true]);
});

test('IndexedDB recovers a report intent after an offline page restart',async({page})=>{
  const id=await page.evaluate(async()=>{
    await runBulkImport('10.06.2026 12:00 Synthetic\nСума: 660');
    const id=tickets[0].id;
    const original=Storage.prototype.setItem;
    Storage.prototype.setItem=function(key,value){
      if(key==='mtDispatcherReportOutboxV1')throw new DOMException('QA quota','QuotaExceededError');
      return original.call(this,key,value);
    };
    return id;
  });
  await page.evaluate(()=>{
    currentTicketDate='10.06.2026';
    renderTicketsScreen();
  });
  await page.locator('.edit-ticket-btn').click();
  await page.locator('#f_note').fill('Synthetic local edit');
  await page.click('#saveTicketBtn');
  await expect(page.locator('#toastRoot')).toContainText('збережено окремо');
  const journal=await page.evaluate(()=>MTSyncJournalStorage.loadReportIntents());
  expect(journal.some(row=>row.id===id&&row.action==='upsert')).toBe(true);
  await page.reload();
  await page.waitForFunction(()=>window.__mtAppInitDone===true);
  await page.evaluate(()=>MTDispatcherReport.recoverIntents());
  expect(await page.evaluate(async id=>({
    journal:(await MTSyncJournalStorage.loadReportIntents()).length,
    queued:JSON.parse(localStorage.getItem('mtDispatcherReportOutboxV1')).operations.some(op=>op.id===id),
    local:(await ticketsDbGet()).find(t=>t.id===id).note
  }),id)).toEqual({journal:0,queued:true,local:'Synthetic local edit'});
});

test('labels and closed historical ONU action are present in settings DOM',async({page})=>{
  await page.locator('.tab-btn[data-tab="settings"]').click();
  await page.locator('[data-settings-hub="address"]').click();
  await page.locator('#settingsHubContent summary').filter({hasText:/Вулиці/}).click();
  await expect(page.locator('#streetMgmtCitySelect')).toHaveAccessibleName('Місто');
  await page.locator('#settingsHubBackBtn').click();
  await page.locator('[data-settings-hub="data"]').click();
  await page.locator('#settingsHubContent summary').filter({hasText:/Супутникова карта/}).click();
  await expect(page.locator('#mapTilerKeyInput')).toHaveAccessibleName('MapTiler API key');
  await page.locator('#settingsHubBackBtn').click();
  await page.locator('[data-settings-hub="sync"]').click();
  await page.locator('#settingsHubContent summary').filter({hasText:/Звіт диспетчеру/}).click();
  const historical=page.locator('[data-dispatcher-action="historicalOnuCorrection"]');
  expect(await historical.evaluate(button=>button.closest('details').open)).toBe(false);
});

test('deletion warns when neither dispatcher store can record the change',async({page})=>{
  const id=await page.evaluate(async()=>{
    await runBulkImport('10.06.2026 12:00 Synthetic\nСума: 660');
    const id=tickets[0].id;
    currentTicketDate='10.06.2026';
    renderTicketsScreen();
    const original=Storage.prototype.setItem;
    Storage.prototype.setItem=function(key,value){
      if(key==='mtDispatcherReportOutboxV1')throw new DOMException('QA quota','QuotaExceededError');
      return original.call(this,key,value);
    };
    MTSyncJournalStorage.changeReportIntent=async()=>{throw new DOMException('QA quota','QuotaExceededError');};
    return id;
  });
  await page.locator('.delete-ticket-btn').click();
  await page.locator('[data-modal-confirm]').click();
  await expect(page.locator('#toastRoot')).toContainText('до закриття застосунку');
  expect(await page.evaluate(async id=>({
    exists:(await ticketsDbGet()).some(t=>t.id===id),
    inTrash:deletedTickets.some(t=>t.id===id),
    status:MTDispatcherReport.delivery(id).code
  }),id)).toEqual({exists:false,inTrash:true,status:'REPORT_INTENT_NOT_SAVED'});
});

test('ONU review shows eight rows and both copies include their stated scope',async({page})=>{
  await page.evaluate(()=>{
    tickets=Array.from({length:10},(_,i)=>({
      id:'onu-review-'+i,type:'Невідомий',sum:0,date:'10.06.2026',time:'12:0'+i
    }));
    currentTicketDate='10.06.2026';
    const copies=[];
    Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>copies.push(text)}});
    window.testReportCopies=copies;
  });
  await page.locator('#reportToggleBtn').click();
  await expect(page.locator('#reportOutput > .report-text')).toContainText('Показано 8 із 10');
  await page.locator('#copyReportBtn').click();
  await page.getByText('Усі позиції для перевірки ONU (10)').click();
  await expect(page.locator('#reportOutput details .report-text')).toContainText('onu-review-9');
  await page.getByRole('button',{name:'Копіювати звіт з усім переліком ONU'}).click();
  const copies=await page.evaluate(()=>window.testReportCopies);
  expect(copies[0]).not.toContain('ID onu-review-9');
  expect(copies[1]).toContain('ID onu-review-9');
  expect(copies.every(txt=>txt.includes('Заявок: 10'))).toBe(true);
});
