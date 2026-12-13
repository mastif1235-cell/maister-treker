'use strict';
const {test,expect,gotoApp,waitServiceWorkerCacheReady}=require('./app-test');

test.beforeEach(async({page,appEnv})=>{
  await gotoApp(page,appEnv.url);
  await waitServiceWorkerCacheReady(page);
  await page.context().setOffline(true);
});

test('calculator fields have accessible names and other note stays out of ONU review',async({page})=>{
  await page.click('.tab-btn[data-tab="calculator"]');
  for(const [selector,name] of [
    ['#f_type',/^Тип роботи/],['#f_city','Місто'],['#f_street','Вулиця'],
    ['#f_house','Будинок'],['#f_apartment','Квартира'],['#f_phone','Телефон'],
    ['#f_mac','MAC-адреса ONU'],['#f_dateNative','Вибрати дату заявки'],
    ['#f_signalPreset','Сигнал ONU, dBm'],['#f_time','Час'],
    ['#f_callFee',/грн/],['#f_masterNote',/Примітка майстра/],['#f_note',/відображається в заявці/]
  ])await expect(page.locator(selector)).toHaveAccessibleName(name);
  for(const [selector,name] of [['.eq-price',/Ціна обладнання/],['.cab-meters',/Довжина кабелю/],['.aw-desc',/Опис додаткової роботи/]]){
    const field=page.locator(selector).first();
    await expect(field).toHaveAttribute('aria-label',name);
  }
  await page.selectOption('#f_type','Інше');
  await expect(page.locator('#f_otherNote')).toHaveAccessibleName('Текст нотатки');
  await page.fill('#f_otherNote','QA synthetic note');
  await page.click('#saveTicketBtn');
  await expect(page.locator('#screen-tickets')).toBeVisible();
  expect(await page.evaluate(async()=>{
    const {localOnuStatistics}=await import('/js/dispatcher-report-projection.mjs');
    const row=(await ticketsDbGet()).find(t=>t.otherNote==='QA synthetic note');
    return [row.type,localOnuStatistics([row],MTDispatcherReportCore).unknown.length];
  })).toEqual(['Інше',0]);
});

for(const [code,error] of [
  ['REPORT_CAPACITY','Черга Таблиці Д заповнена'],
  ['LOCAL_QUEUE_UNAVAILABLE','Локальне сховище не записало зміну'],
]){
  test('ticket remains saved with the queue warning '+code,async({page})=>{
    await page.evaluate(code=>{
      window.MTDispatcherReport={enqueueUpsert:()=>false,status:()=>({lastError:code})};
    },code);
    await page.click('.tab-btn[data-tab="calculator"]');
    await page.fill('#f_client','QA synthetic');
    await page.selectOption('#f_payment','Готівка');
    await page.click('#saveTicketBtn');
    await expect(page.locator('#toastRoot')).toContainText(error);
    expect(await page.evaluate(async()=>(await ticketsDbGet()).length)).toBe(1);
  });
}

test('contract actions explain password handling without altering QR contents',async({page})=>{
  for(const password of ['qa-password','']){
    const before=await page.evaluate(async password=>{
      tickets=[{id:'qa-contract',type:'Підключення',date:'13.12.2026',city:'QA',login:'qa-user',password}];
      return securityQrBuildContractUrl({address:'QA',login:'qa-user',password,number:'',date:'13.12.2026'});
    },password);
    await page.evaluate(async()=>{await showDogovor('qa-contract');});
    const warning=page.locator('#dogovorPasswordWarning');
    await expect(page.locator('#copyDogovorBtn')).toBeVisible();
    if(password){
      await expect(warning).toContainText('Договір містить пароль абонента');
      for(const id of ['copyDogovorBtn','shareDogovorBtn','printDogovorPdfBtn'])await expect(page.locator('#'+id)).toHaveAccessibleDescription(/передавайте їх лише цьому абонентові/);
    }else await expect(warning).toHaveCount(0);
    expect(await page.evaluate(password=>securityQrBuildContractUrl({address:'QA',login:'qa-user',password,number:'',date:'13.12.2026'}),password)).toBe(before);
    await page.click('#modalCloseBtn');
  }
});
