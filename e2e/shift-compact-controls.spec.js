'use strict';
const {test,expect,gotoApp,waitServiceWorkerCacheReady}=require('./app-test');

for(const width of [320,360,412]){
  test('shift dates and seven equal hour presets at '+width+'px in all themes',async({page,appEnv})=>{
    await page.setViewportSize({width,height:850});
    await gotoApp(page,appEnv.url);
    await waitServiceWorkerCacheReady(page);
    await page.context().setOffline(true);
    await page.locator('.tab-btn[data-tab="shifts"]').click();
    for(const theme of ['light','dark','winter']){
      await page.evaluate(t=>{
        settings.theme=t==='light'?'light':'dark';
        settings.winterThemeEnabled=t==='winter';
        applyTheme();
        currentShiftDate='31.12.2026';
        renderShiftsScreen();
      },theme);
      const presets=page.locator('.shift-hours-grid>.hq-btn');
      await expect(presets).toHaveCount(7);
      const rects=await presets.evaluateAll(nodes=>nodes.map(el=>{
        const {top,left,right,width,height}=el.getBoundingClientRect();
        return {top,left,right,width,height,fit:el.scrollWidth<=el.clientWidth+1,text:el.textContent};
      }));
      expect(rects.map(r=>r.text)).toEqual(['7','7.5','8','8.5','9','9.5','10']);
      expect(rects.every(r=>r.top===rects[0].top&&Math.abs(r.width-rects[0].width)<1&&r.height===rects[0].height&&r.fit&&r.left>=0&&r.right<=width)).toBe(true);
      for(const value of ['7','7.5','8','8.5','9','9.5','10']){
        await presets.filter({hasText:new RegExp('^'+value.replace('.','\\.')+'$')}).click();
        await expect(page.locator('#shiftHours')).toHaveValue(value);
      }
      const date=page.locator('#shiftCalendarToggleBtn');
      await expect(date).toHaveText('31.12.2026');
      await expect(page.locator('#screen-shifts .datenav > button')).toHaveCount(3);
      await expect(date).toHaveAttribute('aria-expanded','false');
      await date.click();
      await expect(date).toHaveAttribute('aria-expanded','true');
      await expect(page.locator('#shiftCalMonthLabel')).toHaveText('Грудень 2026');
      await page.locator('#shiftCalNextMonth').click();
      await page.locator('#shiftCalGrid [data-date="01.01.2027"]').click();
      await expect(date).toHaveText('01.01.2027');
      await expect(date).toHaveAttribute('aria-expanded','false');
      await expect(page.locator('#shiftCalendarPanel')).toBeHidden();
      await page.locator('#prevShiftDayBtn').click();
      await expect(date).toHaveText('31.12.2026');
      await page.locator('#nextShiftDayBtn').click();
      await expect(date).toHaveText('01.01.2027');
    }
  });
}
