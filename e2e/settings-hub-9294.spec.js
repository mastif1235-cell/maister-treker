'use strict';
const {test,expect,gotoApp,waitServiceWorkerCacheReady}=require('./app-test');
const keys=['data','sync','calculator','address','maps','app','security','maintenance'];
test('settings hub: eight sections, unique controls, equal actions, theme choices and return',async({page,appEnv})=>{
  await page.context().route('**/*',r=>r.request().url().startsWith(appEnv.url)?r.continue():r.abort());
  const errors=await gotoApp(page,appEnv.url);
  await waitServiceWorkerCacheReady(page);
  await page.locator('[data-tab="settings"]').click();
  await expect(page.locator('[data-settings-hub]')).toHaveCount(8);
  const expected={data:['largeRestore','restoreBackupBtn','settingsRestoreFileBtn'],sync:['aiSettingsCard'],calculator:['hourlyRateInput','pricingCard'],address:['streetMgmtCitySelect'],maps:['mapTilerKeyInput'],app:['themeSwitch','winterThemeSwitch'],security:[],maintenance:['clearAllBtn','repairTicketsBtn','dedupTicketsBtn']};
  for(const key of keys){
    await page.locator('[data-settings-hub="'+key+'"]').click();
    await expect(page.locator('#settingsHubPage')).toBeVisible();
    expect(await page.locator('#settingsHubContent > details').count()).toBeGreaterThan(0);
    for(const id of expected[key])await expect(page.locator('#settingsHubContent #'+id)).toHaveCount(1);
    await page.locator('#settingsHubBackBtn').click();
    await expect(page.locator('#settingsHubHome')).toBeVisible();
    await page.waitForFunction(()=>!history.state?.mtSettingsHub);
  }
  for(const theme of ['light','dark','winter']){
    await page.locator('[data-settings-hub="app"]').click();
    await page.locator('[data-settings-theme="'+theme+'"]').click();
    await page.locator('#settingsHubBackBtn').click();
    await page.waitForFunction(()=>!history.state?.mtSettingsHub);
    for(const width of [320,360,412]){
      await page.setViewportSize({width,height:915});
      const geometry=await page.evaluate(()=>{
        const a=document.getElementById('settingsQuickDaily').getBoundingClientRect(), b=document.getElementById('settingsQuickFull').getBoundingClientRect();
        return {dw:Math.abs(a.width-b.width),dh:Math.abs(a.height-b.height),top:Math.abs(a.top-b.top),overflow:document.documentElement.scrollWidth-innerWidth};
      });
      expect(geometry.dw).toBeLessThan(1);expect(geometry.dh).toBeLessThan(1);expect(geometry.top).toBeLessThan(1);expect(geometry.overflow).toBeLessThanOrEqual(0);
    }
  }
  await page.locator('[data-settings-hub="data"]').click();
  await page.goBack();
  await expect(page.locator('#settingsHubHome')).toBeVisible();
  await page.locator('#settingsQuickFull').click();
  await expect(page.locator('[data-copy-mode]')).toHaveCount(3);
  await page.evaluate(()=>closeModal());
  await page.locator('[data-settings-hub="data"]').click();
  await page.evaluate(()=>mtRevealSettingsControl('settingsRestoreFileBtn','data',true));
  await expect(page.locator('[data-restore-mode]')).toHaveCount(2);
  await page.evaluate(()=>closeModal());
  await page.context().setOffline(true);
  await page.reload();
  await page.waitForFunction(()=>window.__mtAppInitDone===true);
  await page.locator('[data-tab="settings"]').click();
  await expect(page.locator('[data-settings-hub]')).toHaveCount(8);
  expect(errors).toEqual([]);
});
