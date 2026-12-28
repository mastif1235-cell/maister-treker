'use strict';
const {test,expect,gotoApp,waitServiceWorkerCacheReady}=require('./app-test');
test('dispatcher queue and checker transfer known fields and private note; save completes original row',async({page,context,appEnv})=>{
  const errors=await gotoApp(page,appEnv.url);
  await waitServiceWorkerCacheReady(page);
  await page.evaluate(()=>{
    const book=MTAddressBook.empty();
    const city=MTAddressBook.add(book,'cities','Тестове');
    MTAddressBook.add(book,'streets','вул. Макетна',city.id);
    settings.addressBook=book;Object.assign(settings,MTAddressBook.projection(book));
  });
  await context.setOffline(true);
  const raw='ПІБ: Іван Тестовий\nЛС 49014\n+38 (067) 123.45.67\nТестове, вул. Макетна 15Б, кв. 22\nПРИВАТНИЙ МАРКЕР. Синтетична заявка.';
  await page.locator('#naryadQueueBtn').click();
  await page.locator('#naryadQueueAddBtn').click();
  await page.locator('#addNaryadInput').fill(raw);
  await page.locator('#addNaryadSaveBtn').click();
  const queueId=await page.evaluate(()=>naryadQueue[0].id);
  const create=page.locator('.naryad-queue-create-btn');
  await create.click();
  await page.locator('#modalCloseBtn').click();
  expect(await page.evaluate(()=>[naryadPendingCompletionId,naryadQueue[0].done])).toEqual([null,false]);
  await create.click();
  await page.locator('.ticket-type-pick-btn[data-type="Ремонт"]').click();
  await expect(page.locator('#screen-calculator')).toBeVisible();
  for(const [id,value] of Object.entries({f_phone:'(067)123-45-67',f_city:'Тестове',f_street:'вул. Макетна',f_house:'15Б',f_apartment:'22',f_client:'Іван Тестовий',f_masterNote:raw,f_note:''}))
    await expect(page.locator('#'+id)).toHaveValue(value);
  expect(await page.evaluate(()=>[naryadPendingCompletionId,naryadQueue[0].done])).toEqual([queueId,false]);
  await page.selectOption('#f_payment','Готівка');
  await page.locator('#saveTicketBtn').click();
  await expect(page.locator('#screen-tickets')).toBeVisible();
  expect(await page.evaluate(()=>{
    const t=tickets[0],n=naryadQueue[0];
    return [t.phone,t.masterNote,t.note,t.content.includes('ПРИВАТНИЙ МАРКЕР'),n.done,n.ticketId===t.id];
  })).toEqual(['(067)123-45-67',raw,'',false,true,true]);
  if(await page.locator("#modalCloseBtn").isVisible())await page.locator("#modalCloseBtn").click();
  await page.locator('#addrNavToggleBtn').click();
  await page.locator('#openNaryadCheckerBtn').click();
  const checker='0501112233 Тестове Невідома вул. 10\nПРИВАТНИЙ МАРКЕР 2';
  await page.locator('#naryadInput').fill(checker);
  await page.locator('#naryadNewRepairBtn').click();
  await expect(page.locator('#f_phone')).toHaveValue('(050)111-22-33');
  await expect(page.locator('#f_city')).toHaveValue('Тестове');
  await expect(page.locator('#f_street')).toHaveValue('');
  await expect(page.locator('#f_house')).toHaveValue('');
  await expect(page.locator('#f_masterNote')).toHaveValue(checker);
  expect(await page.evaluate(()=>naryadPendingCompletionId)).toBeNull();
  expect(errors).toEqual([]);
});
