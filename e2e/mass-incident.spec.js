'use strict';
const {test,expect,gotoApp}=require('./app-test');
async function fixtureDirectory(page){
  await page.addInitScript(()=>{if(!localStorage.getItem('settings'))localStorage.setItem('settings',JSON.stringify({cities:['Тестове селище','Тестова Балка','Інше місто'],streets:{'Тестове селище':['Центральна','Садова'],'Тестова Балка':['Привокзальна','Зелена'],'Інше місто':['Вишнева']}}));});
}
test('new incident, search by second address, offline edit, one ticket',async({page,appEnv,context})=>{
  await page.setViewportSize({width:390,height:780});
  await fixtureDirectory(page);
  const errors=await gotoApp(page,appEnv.url);
  await page.locator('#addTicketFab').click();
  await page.locator('[data-type="Масова аварія"]').click();
  await expect(page.locator('#incidentWrap')).toBeVisible();
  await expect(page.locator('#otherNoteWrap')).toBeHidden();
  await page.locator('#incidentCity').fill('Тестове селище');
  for(const [street,house] of [['Центральна','83'],['Садова','12А']]){
    await page.locator('#incidentShowAdd').click();
    await page.locator('#incidentStreet').fill(street);
    await page.locator('#incidentHouse').fill(house);
    await page.locator('#incidentAddManual').click();
  }
  await page.getByRole('button',{name:'Центральна 83: ⏳ Очікує'}).click();
  await expect(page.locator('#incidentProgress')).toHaveText('1 / 2 відновлено');
  await page.locator('#incidentCause').fill('Обрив магістралі');
  await page.locator('#incidentWork').fill('Переключили на вільне волокно');
  await page.locator('#saveTicketBtn').click();
  await expect(page.locator('#screen-tickets')).toBeVisible({timeout:20000});
  const stored=await page.evaluate(()=>tickets.filter(t=>MTTicketIncident.is(t)));
  expect(stored).toHaveLength(1);expect(stored[0].massIncident.rows).toHaveLength(2);
  await page.locator('#searchInput').fill('Садова 12А');
  await expect(page.locator('#ticketList .ticket-card').filter({hasText:'Масова аварія'})).toHaveCount(1);
  await context.setOffline(true);await page.reload();await page.waitForFunction(()=>window.__mtAppInitDone===true);
  await page.locator('#searchInput').fill('Садова 12А');
  await page.locator('#ticketList .ticket-card').filter({hasText:'Масова аварія'}).locator('.edit-ticket-btn').click();
  await expect(page.locator('#incidentProgress')).toHaveText('1 / 2 відновлено');
  await page.getByRole('button',{name:'Садова 12А: ⏳ Очікує'}).click();
  await page.locator('#saveTicketBtn').click();
  await expect(page.locator('#screen-tickets')).toBeVisible({timeout:20000});
  const next=await page.evaluate(()=>tickets.filter(t=>MTTicketIncident.is(t)));
  expect(next).toHaveLength(1);expect(next[0].id).toBe(stored[0].id);expect(next[0].massIncident.rows.every(r=>r.done)).toBe(true);expect(errors).toEqual([]);
});
test('ordinary Other form and dispatcher note stay unchanged',async({page,appEnv})=>{
  await gotoApp(page,appEnv.url);
  await page.locator('#addTicketFab').click();await page.locator('[data-type="Інше"]').click();
  await expect(page.locator('#incidentWrap')).toBeHidden();await expect(page.locator('#otherNoteWrap')).toBeVisible();
  await page.locator('#f_otherNote').fill('Звичайна тестова примітка');await page.locator('#saveTicketBtn').click();
  await expect(page.locator('#screen-tickets')).toBeVisible({timeout:20000});
  const t=await page.evaluate(()=>tickets.find(t=>t.otherNote==='Звичайна тестова примітка'));expect(t.type).toBe('Інше');expect(t.massIncident).toBeUndefined();
});
test('manual row and later linked ordinary ticket stay one address; no source mutation',async({page,appEnv})=>{
  await fixtureDirectory(page);
  await gotoApp(page,appEnv.url);
  await page.locator('#addTicketFab').click();await page.locator('[data-type="Ремонт"]').click();
  await page.locator('#f_city').fill('Тестове селище');await page.locator('#f_street').fill('Центральна');await page.locator('#f_house').fill('83');await page.locator('#f_payment').selectOption('Безкоштовно');
  await page.locator('#saveTicketBtn').click();await expect(page.locator('#screen-tickets')).toBeVisible({timeout:20000});
  const original=await page.evaluate(()=>{let t=tickets.find(t=>t.street==='Центральна'&&t.house==='83');return {id:t.id,content:t.content,type:t.type,sum:t.sum}});
  await page.locator('#addTicketFab').click();await page.locator('[data-type="Масова аварія"]').click();await page.locator('#incidentCity').fill('Тестове селище');
  await page.locator('#incidentShowAdd').click();await page.locator('#incidentStreet').fill('Центральна');await page.locator('#incidentHouse').fill('83');await page.locator('#incidentAddManual').click();
  await page.getByRole('button',{name:'Центральна 83: ⏳ Очікує'}).click();
  await page.locator('#incidentWrap summary').click();await page.locator('#incidentLinkSearch').fill('Центральна');
  await page.locator('#incidentChoices button').first().click();
  await expect(page.locator('#incidentProgress')).toHaveText('1 / 1 відновлено');await expect(page.locator('#incidentRows')).toContainText('Прив’язано заявок: 1');
  await page.locator('#saveTicketBtn').click();await expect(page.locator('#screen-tickets')).toBeVisible({timeout:20000});
  const current=await page.evaluate(id=>{const t=tickets.find(t=>t.id===id),a=tickets.find(t=>MTTicketIncident.is(t));return {original:{id:t.id,content:t.content,type:t.type,sum:t.sum},rows:a.massIncident.rows,total:tickets.length}},original.id);
  expect(current.original).toEqual(original);expect(current.rows).toHaveLength(1);expect(current.rows[0].ticketIds).toEqual([String(original.id)]);
});

test('incident autocomplete uses canonical city and city-scoped street offline without directory writes',async({page,appEnv,context})=>{
  await page.setViewportSize({width:390,height:780});
  await fixtureDirectory(page);await gotoApp(page,appEnv.url);
  const dir=await page.evaluate(()=>JSON.stringify(settings.addressBook));
  await context.setOffline(true);
  await page.locator('#addTicketFab').click();await page.locator('[data-type="Масова аварія"]').click();
  await page.locator('#incidentCity').fill('тестова б');
  await expect(page.locator('#incidentCitySuggestions')).toBeVisible();
  await page.locator('#incidentCitySuggestions').getByRole('option',{name:'Тестова Балка'}).click();
  await expect(page.locator('#incidentCity')).toHaveValue('Тестова Балка');
  await page.locator('#incidentShowAdd').click();
  await page.locator('#incidentStreet').fill('при');
  await expect(page.locator('#incidentStreetSuggestions').getByRole('option',{name:'Привокзальна'})).toBeVisible();
  await expect(page.locator('#incidentStreetSuggestions').getByRole('option',{name:'Вишнева'})).toHaveCount(0);
  await page.locator('#incidentStreetSuggestions').getByRole('option',{name:'Привокзальна'}).click();
  await expect(page.locator('#incidentStreet')).toHaveValue('Привокзальна');
  await page.locator('#incidentHouse').fill('12');
  await page.locator('#incidentAddManual').click();
  await expect(page.locator('#incidentRows')).toContainText('Привокзальна 12');
  await page.locator('#saveTicketBtn').click();await expect(page.locator('#screen-tickets')).toBeVisible({timeout:20000});
  const saved=await page.evaluate(()=>({book:JSON.stringify(settings.addressBook),record:tickets.find(t=>MTTicketIncident.is(t))}));
  expect(saved.book).toEqual(dir);expect(saved.record.massIncident.city).toBe('Тестова Балка');expect(saved.record.massIncident.rows[0].street).toBe('Привокзальна');
});
