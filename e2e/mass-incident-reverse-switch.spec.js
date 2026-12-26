'use strict';
const {test,expect,gotoApp}=require('./app-test');
async function start(page,appEnv,type){
  await page.addInitScript(()=>{if(!localStorage.getItem('settings'))localStorage.setItem('settings',JSON.stringify({cities:['Тестове місто'],streets:{'Тестове місто':['Тестова']}}));});
  const errors=await gotoApp(page,appEnv.url);
  await page.locator('#addTicketFab').click();
  await page.locator('[data-type="'+type+'"]').click();
  return errors;
}
for (const ordinary of ['Підключення','Ремонт','Інше']){
  test(ordinary+' can enter empty incident and switch back without losing geo/date',async({page,appEnv,context})=>{
    const errors=await start(page,appEnv,ordinary);const type=page.locator('#f_type');
    await expect(type.locator('option[value="Масова аварія"]')).toHaveJSProperty('disabled',false);
    const [date,time]=await Promise.all(['#f_date','#f_time'].map(id=>page.locator(id).inputValue()));
    await page.evaluate(()=>setGeoLink('https://maps.google.com/?q=48.1,35.2',{lat:48.1,lng:35.2}));
    await context.setOffline(true);
    await type.selectOption('Масова аварія');
    await expect(page.locator('#incidentWrap')).toBeVisible();
    await expect(type).toBeEnabled();
    expect(await page.evaluate(()=>({type:calcState.type,incident:MTTicketIncident.is(calcState),geo:calcState.geoLink,paid:calcState.equipment.filter(e=>e.checked).length,fee:calcState.callFee,tariff:calcState.tariff}))).toEqual({type:'Інше',incident:true,geo:'https://maps.google.com/?q=48.1,35.2',paid:0,fee:0,tariff:0});
    await type.selectOption(ordinary);
    await expect(page.locator('#incidentWrap')).toBeHidden();
    await expect(page.locator('#f_date')).toHaveValue(date);
    await expect(page.locator('#f_time')).toHaveValue(time);
    expect(await page.evaluate(()=>({type:calcState.type,incident:MTTicketIncident.is(calcState),geo:calcState.geoLink}))).toEqual({type:ordinary,incident:false,geo:'https://maps.google.com/?q=48.1,35.2'});
    await expect(type.locator('option[value="Масова аварія"]')).toHaveJSProperty('disabled',false);
    await type.selectOption('Масова аварія');
    await expect(page.locator('#incidentWrap')).toBeVisible();
    expect(errors).toEqual([]);
  });
}
test('ordinary typed address moves into visible pending row and saves one incident',async({page,appEnv})=>{
  await start(page,appEnv,'Ремонт');
  await page.locator('#f_city').fill('Тестове місто');
  await page.locator('#f_street').fill('Тестова');
  await page.locator('#f_house').fill('89');
  await page.locator('#f_apartment').fill('3');
  await page.locator('#f_type').selectOption('Масова аварія');
  await expect(page.locator('#incidentCity')).toHaveValue('Тестове місто');
  await expect(page.locator('#incidentStreet')).toHaveValue('Тестова');
  await expect(page.locator('#incidentHouse')).toHaveValue('89');
  await expect(page.locator('#incidentFlat')).toHaveValue('3');
  await expect(page.locator('#f_type')).toBeDisabled();
  await page.locator('#incidentAddManual').click();
  await expect(page.locator('#incidentProgress')).toHaveText('0 / 1 відновлено');
  await page.locator('#saveTicketBtn').click();
  await expect(page.locator('#screen-tickets')).toBeVisible({timeout:20000});
  const out=await page.evaluate(()=>tickets.filter(MTTicketIncident.is));
  expect(out).toHaveLength(1);expect(out[0].massIncident.rows[0]).toMatchObject({street:'Тестова',house:'89',apartment:'3'});expect(out[0].house).toBe('');
});
test('filled ordinary subscriber/payment and saved ordinary ticket cannot silently convert',async({page,appEnv})=>{
  await start(page,appEnv,'Ремонт');
  const type=page.locator('#f_type');
  await page.locator('#f_client').fill('Вигаданий абонент');
  await type.selectOption('Масова аварія');
  await expect(type).toHaveValue('Ремонт');
  await expect(page.locator('#f_client')).toHaveValue('Вигаданий абонент');
  await page.locator('#f_payment').selectOption('Безкоштовно');
  await type.selectOption('Масова аварія');
  await expect(type).toHaveValue('Ремонт');
  await page.locator('#f_city').fill('Тестове місто');
  await page.locator('#f_street').fill('Тестова');
  await page.locator('#f_house').fill('90');
  await page.locator('#saveTicketBtn').click();
  await expect(page.locator('#screen-tickets')).toBeVisible({timeout:20000});
  await page.locator('#ticketList .ticket-card').filter({hasText:'Ремонт'}).locator('.edit-ticket-btn').click();
  await expect(type.locator('option[value="Масова аварія"]')).toHaveJSProperty('disabled',true);
  await page.evaluate(()=>{const f=document.getElementById('f_type');f.value='Масова аварія';f.dispatchEvent(new Event('change',{bubbles:true}));});
  await expect(type).toHaveValue('Ремонт');
  await expect(page.locator('#f_city')).toHaveValue('Тестове місто');
  expect(await page.evaluate(()=>MTTicketIncident.is(calcState))).toBe(false);
});
