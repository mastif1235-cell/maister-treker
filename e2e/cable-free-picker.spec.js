'use strict';
const {test,expect,gotoApp}=require('./app-test');
const seed=()=>[
  {id:'free-a',start:3120,end:3040,direction:'down',kind:'Оптика',fiberCount:1,billableMeters:0,recordedAt:'2026-12-29T11:25:00Z'},
  {id:'free-b',start:540,end:350,direction:'down',kind:'Оптика',fiberCount:2,billableMeters:0,recordedAt:'2026-12-24T21:44:00Z'},
  ...Array.from({length:18},(_,i)=>({id:'extra-'+i,start:100+i,end:400+i,direction:'up',kind:'Оптика',fiberCount:4,billableMeters:0,recordedAt:'2026-12-23T11:25:00Z'}))
];
test('free cable picker from new ticket: search, multiple selection, no duplicate accounting',async({page,appEnv,context})=>{
  await page.setViewportSize({width:320,height:740});
  const errors=await gotoApp(page,appEnv.url);
  await page.evaluate(rows=>{settings.cableMeterHistory=rows;saveSettings();},seed());
  await context.setOffline(true);
  await page.locator('#addTicketFab').click();await page.locator('[data-type="Ремонт"]').click();
  await page.locator('#f_city').fill('Тест');await page.locator('#f_street').fill('Тестова');await page.locator('#f_house').fill('14');await page.locator('#f_payment').selectOption('Безкоштовно');
  const details=page.locator('details').filter({has:page.locator('#ticketCableMeterBtn')});
  await details.locator('summary').click();await page.locator('#ticketCableMeterBtn').click();
  const picker=page.locator('#cableFromHistory');
  await picker.click();await expect(page.locator('#cableFreeRows label')).toHaveCount(8);
  await page.locator('#cableFreeQuery').fill('3120');await page.locator('[data-free-cable-id="free-a"]').check();
  await page.locator('#cableFreeQuery').fill('540');await page.locator('[data-free-cable-id="free-b"]').check();
  await expect(page.locator('#cableFreeCount')).toHaveText('Вибрано: 2');
  await expect(page.locator('#cableFreeCalc')).toBeDisabled();
  const [panel,calc]=await page.evaluate(()=>[document.querySelector('.cable-free-picker').getBoundingClientRect().toJSON(),document.querySelector('#cableMeterCalcScreen>.cable-meter-block:nth-of-type(2)').getBoundingClientRect().toJSON()]);
  expect(calc.y-panel.bottom).toBeGreaterThanOrEqual(8);
  await page.locator('#cableFreeAdd').click();
  await expect(page.locator('#ticketCableMeasurements')).toContainText('3120 → 3040');
  await expect(page.locator('#ticketCableMeasurements')).toContainText('540 → 350');
  await page.locator('#ticketCableMeterBtn').click();await picker.click();await page.locator('#cableFreeQuery').fill('3120');
  await expect(page.locator('#cableFreeRows')).toContainText('Немає вільних замірів');
  await page.locator('#modalCloseBtn').click();
  await page.locator('#saveTicketBtn').click();await expect(page.locator('#screen-tickets')).toBeVisible({timeout:20000});
  const saved=await page.evaluate(()=>tickets.find(t=>t.street==='Тестова'&&t.house==='14'));
  expect(saved.cableMeasurements.map(r=>[r.id,r.meters,r.billableMeters])).toEqual([['free-a',80,0],['free-b',190,0]]);
  expect(saved.sum).toBe(0);expect(errors).toEqual([]);
});
test('from general cable history bind free measurements to a saved ticket by address',async({page,appEnv,context})=>{
  await page.setViewportSize({width:360,height:780});const errors=await gotoApp(page,appEnv.url);
  await page.evaluate(rows=>{settings.cableMeterHistory=rows;saveSettings();},seed());
  await page.locator('#addTicketFab').click();await page.locator('[data-type="Ремонт"]').click();
  await page.locator('#f_city').fill('Тест');await page.locator('#f_street').fill('Тестова');await page.locator('#f_house').fill('42');await page.locator('#f_payment').selectOption('Безкоштовно');
  await page.locator('#saveTicketBtn').click();await expect(page.locator('#screen-tickets')).toBeVisible({timeout:20000});
  await context.setOffline(true);
  await page.locator('.tab-btn[data-tab="tools"]').click();await page.locator('[data-tools-action="cable-meter"]').click();await page.locator('#cableMeterTabHistory').click();
  await page.locator('#cableMeterHistory label').filter({hasText:'3120'}).locator('input').check();
  await page.locator('#cableMeterHistory label').filter({hasText:'540 → 350'}).locator('input').check();
  await page.locator('#cableHistoryBind').click();await page.locator('#cableMeterTicketQuery').fill('Тестова 42');
  await page.locator('#cableMeterTicketChoices button').filter({hasText:'Тестова 42'}).first().click();
  await expect(page.locator('#ticketCableMeasurements')).toContainText('3120 → 3040');
  await expect(page.locator('#ticketCableMeasurements')).toContainText('540 → 350');
  await page.locator('#saveTicketBtn').click();await expect(page.locator('#screen-tickets')).toBeVisible({timeout:20000});
  const saved=await page.evaluate(()=>tickets.find(t=>t.street==='Тестова'&&t.house==='42'));
  expect(saved.cableMeasurements.map(r=>[r.id,r.meters,r.billableMeters])).toEqual([['free-a',80,0],['free-b',190,0]]);
  expect(saved.sum).toBe(0);expect(errors).toEqual([]);
});

test('compact picker has matching gaps and no horizontal overflow in 9 layouts; single load preserves marks',async({page,appEnv})=>{
  const errors=await gotoApp(page,appEnv.url);
  await page.evaluate(rows=>{settings.cableMeterHistory=rows;saveSettings();},seed());
  await page.locator('#addTicketFab').click();await page.locator('[data-type="Ремонт"]').click();
  await page.locator('details').filter({has:page.locator('#ticketCableMeterBtn')}).locator('summary').click();
  await page.locator('#ticketCableMeterBtn').click();await page.locator('#cableFromHistory').click();
  for(const width of [320,360,412])for(const theme of ['light','dark','winter']){
    await page.setViewportSize({width,height:820});
    await page.evaluate(theme=>{settings.theme=theme==='light'?'light':'dark';settings.winterThemeEnabled=theme==='winter';applyTheme()},theme);
    const g=await page.evaluate(()=>{
      const panel=document.querySelector('.cable-free-picker'),next=panel.nextElementSibling,body=document.querySelector('#modalBody');
      const [a,b]=[panel,next].map(el=>el.getBoundingClientRect());
      const buttons=[...panel.querySelectorAll('.cable-history-actions button')].map(el=>el.getBoundingClientRect());
      return {gap:b.top-a.bottom,overflow:body.scrollWidth-body.clientWidth,widthDiff:Math.abs(buttons[0].width-buttons[1].width),heightDiff:Math.abs(buttons[0].height-buttons[1].height)};
    });
    expect(g.gap).toBeGreaterThanOrEqual(8);expect(g.overflow).toBeLessThanOrEqual(1);expect(g.widthDiff).toBeLessThanOrEqual(1);expect(g.heightDiff).toBeLessThanOrEqual(1);
  }
  await page.locator('#cableFreeQuery').fill('3120');await page.locator('[data-free-cable-id="free-a"]').check();
  await page.locator('#cableFreeCalc').click();
  await expect(page.locator('#cableMeterStart')).toHaveValue('3120');await expect(page.locator('#cableMeterEnd')).toHaveValue('3040');
  await expect(page.locator('#cableMeterBilling')).toHaveValue('none');
  await page.locator('#cableFromHistory').click();await page.getByRole('button',{name:'Новий замір',exact:true}).click();
  await expect(page.locator('#cableMeterStart')).toBeEditable();await expect(page.locator('#cableMeterStart')).toHaveValue('');
  expect(errors).toEqual([]);
});
