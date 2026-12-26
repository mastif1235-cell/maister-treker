'use strict';
const {test,expect,gotoApp,waitServiceWorkerCacheReady,waitAppReady}=require('./app-test');
test('mass incident appears once at each indicated address, not in unrelated apartment or profile edits',async({page,appEnv,context})=>{
 await page.addInitScript(()=>{if(!localStorage.getItem('settings'))localStorage.setItem('settings',JSON.stringify({cities:['Дніпро'],streets:{'Дніпро':['Вул Тестова']}}));});
 const errors=await gotoApp(page,appEnv.url);
 await waitServiceWorkerCacheReady(page);
 await page.evaluate(async()=>{
   const base={city:'Дніпро',street:'Вул Тестова',address:'Вул Тестова 12',clientName:'Тестовий абонент',phone:'(050)000-00-00',type:'Ремонт',sum:400,date:currentTicketDate,time:'10:00',content:'Тестова заявка'};
   tickets=[
    Object.assign(blankTicketObject(),base,{id:'ordinary-12',house:'12',apartment:''}),
    Object.assign(blankTicketObject(),base,{id:'ordinary-12-apt2',house:'12',apartment:'2'}),
    Object.assign(blankTicketObject(),base,{id:'ordinary-14',house:'14',apartment:''})
   ];
   await saveTicketsLocalOnly();renderTicketsScreen();
 });
 await page.locator('#addTicketFab').click();
 await page.locator('[data-type="Масова аварія"]').click();
 await page.locator('#incidentCity').fill('Дніпро');
 for(const house of ['12','13']){
   await page.locator('#incidentShowAdd').click();
   await page.locator('#incidentStreet').fill('Вул Тестова');
   await page.locator('#incidentHouse').fill(house);
   await page.locator('#incidentAddManual').click();
 }
 await page.locator('#saveTicketBtn').click();
 await expect(page.locator('#screen-tickets')).toBeVisible({timeout:20000});
 const incident=await page.evaluate(()=>tickets.find(t=>MTTicketIncident.is(t)));
 expect(incident.massIncident.rows.map(r=>r.house)).toEqual(['12','13']);
 const profile=page.locator('.abonent-profile');
 await page.locator('#ticketList .ticket-card[data-id="ordinary-12"] .goto-profile-btn').click();
 await expect(profile.getByRole('tab',{name:'Заявки 2'})).toBeVisible();
 await expect(profile.locator('.ticket-card').filter({hasText:'Масова аварія'})).toHaveCount(1);
 await profile.locator('.ticket-card').filter({hasText:'Масова аварія'}).locator('.abonent-ticket-summary').click();
 await expect(profile.locator('.ticket-card').filter({hasText:'Масова аварія'})).toContainText('Вул Тестова 13');
 expect(await profile.locator('.abonent-edit-btn').evaluate(el=>JSON.parse(el.dataset.profile).ids)).toEqual(['ordinary-12']);
 await page.locator('#modalCloseBtn').click();
 await page.locator('#ticketList .ticket-card[data-id="ordinary-12-apt2"] .goto-profile-btn').click();
 await expect(profile.getByRole('tab',{name:'Заявки 1'})).toBeVisible();
 await expect(profile.locator('.ticket-card').filter({hasText:'Масова аварія'})).toHaveCount(0);
 await page.locator('#modalCloseBtn').click();
 await page.locator('#ticketList .ticket-card[data-id="ordinary-14"] .goto-profile-btn').click();
 await expect(profile.getByRole('tab',{name:'Заявки 1'})).toBeVisible();
 await expect(profile.locator('.ticket-card').filter({hasText:'Масова аварія'})).toHaveCount(0);
 await page.locator('#modalCloseBtn').click();
 await page.evaluate(()=>openAddressNavigator());
 await page.locator('.addr-nav-city-btn').filter({hasText:'Дніпро'}).click();
 await page.locator('.addr-nav-street-btn').filter({hasText:'Вул Тестова'}).click();
 await page.locator('.addr-nav-house-btn[data-house="13"]').click();
 await expect(profile.getByRole('tab',{name:'Заявки 1'})).toBeVisible();
 await expect(profile.locator('.abonent-address')).toContainText('13');
 await expect(profile.locator('.abonent-edit-btn')).toHaveCount(0);
 await expect(profile.locator('.ticket-card').filter({hasText:'Масова аварія'})).toHaveCount(1);
 const prefill=await profile.locator('.abonent-new-ticket-btn').evaluate(el=>JSON.parse(el.dataset.prefill));
 expect(prefill.house).toBe('13');
 await page.locator('#modalCloseBtn').click();
 expect(await page.evaluate(()=>tickets.filter(t=>MTTicketIncident.is(t)).length)).toBe(1);
 await context.setOffline(true);
 await page.reload();await waitAppReady(page);
 await page.evaluate(()=>goToTicketProfile('ordinary-12'));
 await expect(profile.getByRole('tab',{name:'Заявки 2'})).toBeVisible();
 expect(await page.evaluate(()=>tickets.filter(t=>MTTicketIncident.is(t)).length)).toBe(1);
 expect(errors).toEqual([]);
});
