'use strict';
const {test,expect,gotoApp,waitServiceWorkerCacheReady}=require('./app-test');
const path=require('node:path');

async function themeSettings(page){
  await page.locator('.tab-btn[data-tab="settings"]').click();
  await page.locator('[data-settings-hub="app"]').click();
  const control=page.locator('#winterThemeSwitch');
  const details=control.locator('xpath=ancestor::details[1]');
  if(!await details.evaluate(el=>el.open))await details.locator('summary').click();
  await expect(page.locator('[data-settings-theme="winter"]')).toBeVisible();
  return control;
}

test('winter theme is opt-in, readable, offline-persistent, and restores previous light mode',async({page,appEnv})=>{
  await page.context().route('**/*',route=>route.request().url().startsWith(appEnv.url)?route.continue():route.abort());
  const errors=await gotoApp(page,appEnv.url);
  await waitServiceWorkerCacheReady(page);
  await page.context().setOffline(true);
  const root=page.locator('html');
  await expect(root).not.toHaveAttribute('data-holiday','winter');
  let winter=await themeSettings(page);
  const normal=page.locator('#themeSwitch');
  await page.locator('[data-settings-theme="light"]').click();
  await expect(root).toHaveAttribute('data-theme','light');
  await page.locator('[data-settings-theme="winter"]').click();
  await expect(winter).toBeChecked();
  await expect(root).toHaveAttribute('data-holiday','winter');
  await expect(normal).toBeDisabled();
  await expect(root).toHaveAttribute('data-theme','dark');
  expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('settings')).theme)).toBe('light');
  expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('settings')).winterThemeEnabled)).toBe(true);
  await page.reload();
  await page.waitForFunction(()=>window.__mtAppInitDone===true);
  await expect(root).toHaveAttribute('data-holiday','winter');
  await page.locator('.tab-btn[data-tab="tickets"]').click();
  await page.evaluate(()=>{
    MTTicketCompactView.setMode('compact');
    tickets=['Затишна','Казкова','Сонячна','Зимова'].map((street,i)=>({...blankTicketObject(),id:'winter-demo-'+i,date:currentTicketDate,time:'1'+(3+i)+':'+String(i*10).padStart(2,'0'),type:'Ремонт',city:'Демо-місто',street:'вул. '+street,house:String(14+i),payment:'Готівка',sum:[500,0,650,300][i],tags:[]}));renderTicketsScreen();
  });
  await expect(page.locator('.ticket-compact-card')).toHaveCount(4);
  if(process.env.MT_WINTER_SCREENSHOTS)await page.screenshot({path:path.join(process.env.MT_WINTER_SCREENSHOTS,'winter-contrast.png'),animations:'disabled'});
  for(const width of [320,360,412]){
    await page.setViewportSize({width,height:915});
    const geom=await page.evaluate(()=>{
      const b=document.querySelector('#addTicketFab').getBoundingClientRect();
      const nav=document.querySelector('nav.tabbar').getBoundingClientRect();
      const first=document.querySelector('.ticket-view-expand-btn');
      return {scroll:document.documentElement.scrollWidth,inner:innerWidth,fabRight:b.right,fabTop:b.top,fabBottom:b.bottom,navTop:nav.top,pointer:getComputedStyle(first,'::before').pointerEvents,button:first.getBoundingClientRect().height,cardSnow:getComputedStyle(first.closest('.ticket-compact-card'),'::before').pointerEvents};
    });
    expect(geom.scroll).toBe(geom.inner);expect(geom.fabRight).toBeLessThanOrEqual(width);expect(geom.fabBottom).toBeLessThanOrEqual(geom.navTop);expect(geom.button).toBeGreaterThanOrEqual(40);expect(geom.cardSnow).toBe('none');
  }
  await page.locator('.ticket-view-expand-btn').first().click();
  await expect(page.locator('.ticket-compact-expanded')).toHaveCount(1);
  await page.locator('.ticket-view-collapse-btn').click();
  await page.locator('#addTicketFab').click();
  await page.getByRole('button',{name:/Ремонт/}).last().click();
  await expect(page.locator('#screen-calculator')).toBeVisible();
  await expect(page.locator('#f_client')).toBeVisible();
  if(process.env.MT_WINTER_SCREENSHOTS)await page.screenshot({path:path.join(process.env.MT_WINTER_SCREENSHOTS,'winter-contrast-form.png'),animations:'disabled'});
  winter=await themeSettings(page);
  await page.locator('[data-settings-theme="light"]').click();
  await expect(winter).not.toBeChecked();
  await expect(root).not.toHaveAttribute('data-holiday','winter');
  await expect(root).toHaveAttribute('data-theme','light');
  await expect(normal).toBeEnabled();
  await page.reload();await page.waitForFunction(()=>window.__mtAppInitDone===true);
  await expect(root).toHaveAttribute('data-theme','light');
  await expect(root).not.toHaveAttribute('data-holiday','winter');
  expect(errors).toEqual([]);
});

test('dark default is preserved and a failed settings write leaves the existing appearance unchanged',async({page,appEnv})=>{
  await page.context().route('**/*',route=>route.request().url().startsWith(appEnv.url)?route.continue():route.abort());
  await gotoApp(page,appEnv.url);
  await waitServiceWorkerCacheReady(page);
  await page.context().setOffline(true);
  const root=page.locator('html');
  const winter=await themeSettings(page);
  const label=page.locator('[data-settings-theme="winter"]');
  await expect(root).toHaveAttribute('data-theme','dark');
  await page.evaluate(()=>{
    window.__realStorageSetItem=Storage.prototype.setItem;
    Storage.prototype.setItem=function(key,value){if(key==='settings')throw new Error('test storage failure');return window.__realStorageSetItem.call(this,key,value);};
  });
  await label.click();
  await expect(winter).not.toBeChecked();
  await expect(root).not.toHaveAttribute('data-holiday','winter');
  await page.evaluate(()=>{Storage.prototype.setItem=window.__realStorageSetItem;delete window.__realStorageSetItem;});
  await label.click();
  await expect(root).toHaveAttribute('data-holiday','winter');
  await page.locator('[data-settings-theme="dark"]').click();
  await expect(root).toHaveAttribute('data-theme','dark');
  await expect(root).not.toHaveAttribute('data-holiday','winter');
});
