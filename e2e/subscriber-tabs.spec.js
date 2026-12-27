'use strict';
const {test,expect,gotoApp,waitServiceWorkerCacheReady}=require('./app-test');
test('subscriber opens tickets first, each tab preserves its functions and cards expand offline',async({page,appEnv})=>{
  await page.setViewportSize({width:320,height:740});
  const errors=await gotoApp(page,appEnv.url);
  await waitServiceWorkerCacheReady(page);
  await page.evaluate(async()=>{
    const base={city:'Дніпро',street:'вул. Тестова довга назва',house:'12',apartment:'',address:'вул. Тестова довга назва 12',clientName:'Тестовий абонент',phone:'(050)000-00-00',extraPhones:['(097)000-00-00'],contractNumber:'DEMO123',login:'DEMO',password:'test-only',abonentNote:'Тестова примітка',geoLat:48.14,geoLng:35.12,sum:300,date:currentTicketDate,type:'Ремонт',content:'Тестовий ремонт'};
    tickets=Array.from({length:6},(_,i)=>Object.assign(blankTicketObject(),base,{id:'subscriber-demo-'+i,time:'10:0'+i,type:i===0?'Інше':'Ремонт',otherNote:i===0?'Тестове інше':'',sum:300+i}));
    await saveTicketsLocalOnly();renderTicketsScreen();
    addrNavState={level:'tickets',city:base.city,street:base.street,house:base.house,apartment:'(без кв.)'};renderAddressNav();
  });
  const profile=page.locator('.abonent-profile');
  await expect(profile).toBeVisible();
  for(const width of [320,412]){
    await page.setViewportSize({width,height:740});
    const phones=profile.locator('.abonent-profile-card .abonent-phone');
    await expect(phones).toHaveCount(2);
    await expect(phones.nth(0)).toHaveAttribute('href','tel:(050)000-00-00');
    await expect(phones.nth(1)).toHaveAttribute('href','tel:(097)000-00-00');
    await expect.poll(()=>phones.evaluateAll(els=>els.every(e=>e.getBoundingClientRect().height>=43.9 && e.getBoundingClientRect().right<=e.closest('.abonent-profile-card').getBoundingClientRect().right+0.1))).toBe(true);
  }
  await page.setViewportSize({width:320,height:740});
  await expect(profile.getByRole('tab',{name:'Заявки 6'})).toHaveAttribute('aria-selected','true');
  await expect(profile.locator('[data-abonent-panel="data"]')).toBeHidden();
  await expect(profile.locator('.ticket-card')).toHaveCount(6);
  const ticket=profile.locator('.ticket-card').first();
  await expect(ticket.locator('.edit-ticket-btn')).toBeHidden();
  await expect(ticket.locator('.tc-head')).toHaveCount(0);
  await ticket.locator('.abonent-ticket-summary').click();
  await expect(ticket.locator('.edit-ticket-btn')).toBeVisible();
  for(const name of ['.jump-to-date-btn','.share-ticket-btn','.tg-dispatcher-btn','.copy-ticket-btn','.delete-ticket-btn','.view-full-ticket-btn'])await expect(ticket.locator(name)).toBeVisible();
  await ticket.locator('.abonent-ticket-summary').click();
  await expect(ticket.locator('.edit-ticket-btn')).toBeHidden();
  await expect(profile.locator('.abonent-new-ticket-btn')).toBeVisible();
  await profile.getByRole('tab',{name:'Дані',exact:true}).click();
  await expect(profile.locator('[data-abonent-panel="data"]')).toBeVisible();
  await expect(profile.locator('[data-abonent-panel="tickets"]')).toBeHidden();
  for(const name of ['.mt-reveal','.abonent-note-edit-btn','.contract-ticket-btn','.abonent-geo-edit-btn','.abonent-map-point-btn'])await expect(profile.locator(name)).toBeVisible();
  for(const width of [320,360,412]){
    await page.setViewportSize({width,height:740});
    const buttons=profile.locator('.abonent-action-grid>.btn');
    await expect(buttons).toHaveCount(4);
    expect(await buttons.evaluateAll(els=>{
      const r=els.map(e=>e.getBoundingClientRect()),w=r[0].width,h=r[0].height;
      return r.every(x=>Math.abs(x.width-w)<1&&Math.abs(x.height-h)<1&&x.height>=48)&&Math.abs(r[0].top-r[1].top)<1&&Math.abs(r[2].top-r[3].top)<1&&els.every(e=>e.scrollWidth<=e.clientWidth+1);
    })).toBe(true);
  }
  await expect(profile.locator('[data-abonent-panel="data"]')).toContainText('DEMO123');
  await expect(profile.locator('[data-abonent-panel="data"] a[href^="tel:"]')).toHaveCount(0);
  await expect(profile.locator('.abonent-profile-card .abonent-phone')).toHaveCount(2);
  await profile.getByRole('tab',{name:'Діагностика'}).click();
  await expect(profile.locator('.abonent-diagnostics-btn')).toBeVisible();
  await profile.getByRole('tab',{name:'Фото'}).click();
  await expect(profile.locator('[data-abonent-panel="photos"]')).toBeVisible();
  await profile.getByRole('tab',{name:'Заявки 6'}).click();
  await expect(profile.locator('.ticket-card').first()).toBeVisible();
  expect(await profile.evaluate(el=>({width:el.scrollWidth<=el.clientWidth,buttons:[...el.querySelectorAll('.abonent-tab,.abonent-new-ticket-btn')].every(b=>b.getBoundingClientRect().height>=44)}))).toEqual({width:true,buttons:true});
  expect(errors).toEqual([]);
});
