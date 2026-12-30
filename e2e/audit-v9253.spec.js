'use strict';
const {test,expect,gotoApp,waitAppReady}=require('./app-test');
test.beforeEach(async({page,context,appEnv})=>{
  await context.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/,r=>r.abort());
  await gotoApp(page,appEnv.url);
  page.setDefaultTimeout(10000);
});
async function open(page,id){
  const details=page.locator('details').filter({has:page.locator(id)}).last();
  if(!await details.evaluate(el=>el.open))await details.locator('summary').first().click();
}
async function repair(page){
  await page.click('#addTicketFab');await page.click('[data-type="Ремонт"]');
  await page.fill('#f_client','Synthetic');await page.selectOption('#f_payment','Готівка');
}
test('decimal hours, pay rate and catalog prices survive editing',async({page})=>{
  await page.click('[data-tab="shifts"]');
  await page.locator('#shiftHours').pressSequentially('7,5');await page.click('#addShiftBtn');
  await expect.poll(()=>page.evaluate(()=>shifts[0]?.hours)).toBe(7.5);
  await page.click('[data-tab="settings"]');await page.click('[data-settings-hub="calculator"]');
  await open(page,'#hourlyRateInput');
  const rate=page.locator('#hourlyRateInput');
  await rate.fill('');await rate.pressSequentially('7,5');await rate.blur();
  expect(await page.evaluate(()=>settings.hourlyRate)).toBe(7.5);
  await rate.fill('7,');await rate.blur();expect(await page.evaluate(()=>settings.hourlyRate)).toBe(7.5);
  await page.click('#settingsHubBackBtn');await page.click('[data-settings-hub="calculator"]');
  for(const [name,btn,key,selector] of [['Mat','addMatBtn','materials','mat'],['Cable','addCableBtn','cableTypes','cable'],['Work','addWorkTypeBtn','workTypes','work']]){
    const id='#new'+name+'Price';await open(page,id);
    await page.fill('#new'+name+'Name','Synthetic '+name);
    const price=()=>page.evaluate(k=>{const v=settings[k].at(-1);return v.price??v.pricePerMeter;},key);
    await page.locator(id).pressSequentially('7,5');await page.click('#'+btn);expect(await price()).toBe(7.5);
    const edit=page.locator('.'+selector+'-price-inp').last();
    await edit.fill('12.5');await edit.blur();expect(await price()).toBe(12.5);
    await edit.fill('-1');await edit.blur();expect(await price()).toBe(12.5);
  }
});
test('invalid values survive toggle, type, draft and cable attachment',async({page})=>{
  await repair(page);await open(page,'#equipmentList');
  const eq=page.locator('.eq-price').first();
  await eq.fill('12,');await page.locator('.eq-check').first().check();await expect(eq).toHaveValue('12,');
  await page.selectOption('#f_type','Підключення');await page.selectOption('#f_type','Ремонт');
  await expect(eq).toHaveValue('12,');
  await page.evaluate(()=>saveDraftToLocalStorage());
  await page.reload();await page.click('[data-modal-confirm]');await waitAppReady(page);
  await expect(eq).toHaveValue('12,');await page.click('#saveTicketBtn');await expect(eq).toHaveAttribute('aria-invalid','true');
  await eq.fill('12,5');await open(page,'#presetWorksList');
  const qty=page.locator('.pw-qty').first();await qty.fill('0');await page.locator('.pw-check').first().check();
  await expect(qty).toHaveValue('0');await page.click('#saveTicketBtn');expect(await page.evaluate(()=>tickets.length)).toBe(0);
  await qty.fill('0,5');await open(page,'#cablesList');
  const optic=page.locator('.cab-row').filter({hasText:'Оптика'}).locator('.cab-price');
  await optic.fill('12,');await page.click('#ticketCableMeterBtn');await page.fill('#cableMeterStart','385');await page.fill('#cableMeterEnd','500');
  await page.selectOption('#cableMeterBilling','all');await page.click('#cableMeterAttach');
  await expect(optic).toHaveValue('12,');await page.click('#saveTicketBtn');expect(await page.evaluate(()=>tickets.length)).toBe(0);
});
test('cancel failure preserves rescue and photo until confirmed retry',async({page})=>{
  await repair(page);
  await page.evaluate(async()=>{
    const set=Storage.prototype.setItem;
    Storage.prototype.setItem=function(k,v){if(k==='ticketDraft')throw Error('quota');return set.call(this,k,v);};
    await photoDbPut('idb:test53','data:image/png;base64,AA==');calcState.photos=['idb:test53'];await saveDraftToLocalStorage();
  });
  await page.reload();await page.waitForSelector('[data-modal-cancel]');
  await page.evaluate(()=>{
    const del=IDBObjectStore.prototype.delete;
    IDBObjectStore.prototype.delete=function(k){if(k==='ticketDraftRescueV1'){IDBObjectStore.prototype.delete=del;throw Error('failure');}return del.call(this,k);};
  });
  await page.click('[data-modal-cancel]');await page.waitForSelector('[data-modal-cancel]');
  expect(await page.evaluate(async()=>[(await readTicketDraft()).state.clientName,!!await photoDbGet('idb:test53')])).toEqual(['Synthetic',true]);
  await page.click('[data-modal-cancel]');await waitAppReady(page);
  expect(await page.evaluate(()=>readTicketDraft())).toBeNull();
});
test('same totals by calendar day, week, month and year',async({page})=>{
  await page.evaluate(()=>{
    tickets=['18.12.2026','2026-12-18','31.02.2026','','18.12.26'].map((date,i)=>({id:'demo'+i,date,type:'Ремонт',payment:'Готівка',sum:10**i,time:'10:00',content:'Synthetic'}));
    currentTicketDate='18.12.2026';openReportModal();
  });
  for(const range of ['day','week','month','year']){
    await page.click('[data-rep="'+range+'"]');await expect(page.locator('#reportOutput')).toContainText('Загалом: 11 грн');
    await expect(page.locator('#reportOutput')).toContainText(/поза звітом: 3/i);
  }
});
test('10k history search, fiber filter, ordering and selection share',async({page})=>{
  await page.evaluate(()=>{
    Object.defineProperty(navigator,'share',{configurable:true,value:async p=>{window.testShared=p.text;}});
    settings.cableMeterHistory=Array.from({length:10000},(_,i)=>({id:'sample'+i,start:i,end:i+10,direction:'up',kind:'Оптика',fiberCount:i%2?12:1,billableMeters:0,recordedAt:'2026-12-25T10:00:00Z'}));
  });
  await page.click('[data-tab="tools"]');await page.click('[data-tools-action="cable-meter"]');await page.click('#cableMeterTabHistory');
  await expect(page.locator('#cableMeterHistoryCount')).toContainText('Записів: 10000');
  await page.selectOption('#cableMeterHistoryFiberFilter','12');await page.selectOption('#cableMeterHistorySort','meters');
  await page.fill('#cableMeterHistoryQuery','9999 →');
  await page.locator('#cableMeterHistory label input').check();
  await page.click('#cableMeterHistoryShare');expect(await page.evaluate(()=>window.testShared)).toContain('9999 → 10009');
  expect(await page.evaluate(()=>settings.cableMeterHistory.length)).toBe(10000);
});
test('fractional mixed payment survives a restart',async({page})=>{
  await repair(page);await open(page,'#cablesList');
  await page.locator('.cab-meters').first().fill('12,5');await page.locator('.cab-price').first().fill('7,25');
  await page.fill('#f_callFee','100,40');await page.selectOption('#f_payment','Змішана');
  await page.locator('.mixed-item-toggle[data-method=card]').first().click();await page.click('#saveTicketBtn');
  await expect(page.locator('#screen-tickets')).toBeVisible();await page.reload();await waitAppReady(page);
  expect(await page.evaluate(()=>[tickets[0].sum,tickets[0].cashAmount,tickets[0].cardAmount])).toEqual([191.03,90.63,100.4]);
});
for(const legacy of [false,true])test('duplicate catalog IDs keep invalid text on the right row, legacy='+legacy,async({page})=>{
  await repair(page);
  await page.evaluate(()=>{
    const row=calcState.equipment[0];
    calcState.equipment.push({...row,checked:true,label:'Retired variant',price:42});
    renderEquipmentList();
  });
  await open(page,'#equipmentList');
  const prices=page.locator('.eq-price');
  await prices.last().fill('42,');await page.locator('.eq-check').nth(1).click();
  await expect(prices.last()).toHaveValue('42,');await expect(prices.first()).not.toHaveValue('42,');
  await page.evaluate(async legacy=>{
    await saveDraftToLocalStorage();
    if(legacy){
      const d=await readTicketDraft();
      d.invalidNumbers=[{i:3+d.state.equipment.length-1,value:'42,'}];
      await writeTicketDraft(d);
    }
    settings.materials.reverse();saveSettings();
  },legacy);
  await page.reload();await page.click('[data-modal-confirm]');await waitAppReady(page);
  await expect(page.locator('.eq-row').filter({hasText:'Retired variant'}).locator('.eq-price')).toHaveValue('42,');
  await expect(page.locator('.eq-price[aria-invalid=true]')).toHaveCount(1);
  await page.click('#saveTicketBtn');expect(await page.evaluate(()=>tickets.length)).toBe(0);
});
