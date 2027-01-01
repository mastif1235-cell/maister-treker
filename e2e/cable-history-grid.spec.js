'use strict';
const {test,expect,gotoApp}=require('./app-test');

const ids=['cableMeterHistoryAll','cableMeterHistoryNone','cableMeterHistoryShare','cableMeterHistoryCopy','cableHistoryBind','cableHistoryDelete'];

async function assertGeometry(page){
  const cells=await page.evaluate(ids=>ids.map(id=>{
    const el=document.getElementById(id),r=el.getBoundingClientRect(),s=getComputedStyle(el);
    return {id,x:r.x,y:r.y,w:r.width,h:r.height,right:r.right,bottom:r.bottom,font:s.fontSize,padding:s.padding,radius:s.borderRadius,overflow:el.scrollWidth>el.clientWidth+1||el.scrollHeight>el.clientHeight+1};
  }),ids);
  const first=cells[0],gap=cells[1].x-first.right;
  for(const [i,c] of cells.entries()){
    expect(Math.abs(c.w-first.w),c.id+' width').toBeLessThan(1);
    expect(Math.abs(c.h-first.h),c.id+' height').toBeLessThan(1);
    expect(c.h).toBeGreaterThanOrEqual(44);
    expect(c.font).toBe(first.font);
    expect(c.padding).toBe(first.padding);
    expect(c.radius).toBe(first.radius);
    expect(c.overflow).toBe(false);
    expect(Math.abs(c.x-cells[i%2].x)).toBeLessThan(1);
    if(i%2)expect(Math.abs(c.y-cells[i-1].y),c.id+' row alignment').toBeLessThan(1);
    if(i>=2)expect(Math.abs(c.y-cells[i-2].bottom-gap),c.id+' row gap').toBeLessThan(1);
  }
  expect(first.x).toBeGreaterThanOrEqual(0);
  expect(cells[1].right).toBeLessThanOrEqual(page.viewportSize().width);
}

test('all six actual cable history actions form a compact symmetric grid',async({page,context,appEnv},testInfo)=>{
  await context.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/,r=>r.abort());
  const errors=await gotoApp(page,appEnv.url);
  await context.setOffline(true);
  await page.evaluate(()=>{
    settings.cableMeterHistory=[{id:'free-layout',start:5400,end:5510,direction:'up',kind:'Оптика',fiberCount:1,billableMeters:0,recordedAt:'2026-12-31T12:00:00Z'}];
    saveSettings();
  });
  await page.locator('.tab-btn[data-tab="tools"]').click();
  await page.locator('[data-tools-action="cable-meter"]').click();
  await page.locator('#cableMeterTabHistory').click();
  for(const theme of ['winter','dark','light']){
    await page.evaluate(t=>{settings.theme=t==='light'?'light':'dark';settings.winterThemeEnabled=t==='winter';applyTheme();},theme);
    for(const width of [360,320,412]){
      await page.setViewportSize({width,height:915});
      await page.locator('#cableMeterHistoryNone').click();
      await expect(page.locator('#cableHistoryBind')).toBeDisabled();
      await expect(page.locator('#cableHistoryDelete')).toBeDisabled();
      await assertGeometry(page);
      await page.locator('#cableMeterHistoryAll').click();
      await expect(page.locator('#cableHistoryBind')).toBeEnabled();
      await expect(page.locator('#cableHistoryDelete')).toBeEnabled();
      await assertGeometry(page);
      if(theme==='winter'&&width===360){
        const box=await page.locator('#cableMeterHistoryCount').locator('..').boundingBox();
        await page.screenshot({path:testInfo.outputPath('winter-360.png')});
      }
    }
  }
  expect(errors).toEqual([]);
});
