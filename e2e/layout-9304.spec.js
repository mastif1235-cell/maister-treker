'use strict';
const {test,expect,gotoApp}=require('./app-test');
for(const engine of ['maplibre','leaflet'])test(`attribution and ruler ${engine}`,async({page,appEnv})=>{
 const errors=await gotoApp(page,appEnv.url);
 if(engine==='leaflet')await page.evaluate(()=>history.replaceState(null,'','?mapEngine=leaflet'));
 await page.evaluate(()=>{tickets=[{id:'ruler-house',city:'Тест',street:'Тестова',house:'1',address:'Тестова 1',geoLat:48.45,geoLng:35.05,signal:'-23',content:'Тест',sum:0,date:'05.10.2026'}];});
 await page.click('.tab-btn[data-tab="tools"]');await page.locator('[data-tools-view="map"]').click();
 const toggle=page.locator('[data-ruler="toggle"]');await expect(toggle).toBeVisible();expect(await page.evaluate(()=>!!window.MTToolsMapLibreAdapter?.isMounted?.())).toBe(engine==='maplibre');
 // The toolbar is mounted before the first map style and camera finish loading.
 if(engine==='maplibre')await expect.poll(()=>page.evaluate(()=>{
   const map=window.MTToolsMapLibreAdapter?.getMap();
   return !!map?.getLayer('mt-objects')&&!map.isMoving()&&!!MTToolsMapRulerController();
 })).toBe(true);
 const before=await page.evaluate(()=>JSON.stringify({tickets,points:toolsNetworkPoints}));
 await toggle.click();await matrix(page,engine,async()=>{
  const v=await page.evaluate(()=>{
   const a=document.querySelector('.maplibregl-ctrl-attrib,.leaflet-control-attribution');
   const r=a.getBoundingClientRect(),buttons=[...document.querySelectorAll('[data-ruler=panel] button')].map(e=>e.getBoundingClientRect());
   return {visible:r.width>0&&r.height>0,buttons:buttons.length,overlap:buttons.some(b=>b.right>r.left&&b.left<r.right&&b.top<r.bottom&&b.bottom>r.top),y:[r.top,...buttons.map(b=>b.bottom)]};
  });
  console.log(engine,v);expect.soft(v).toMatchObject({visible:true,buttons:3,overlap:false});
 });
});
async function matrix(page,name,run){
 for(const width of [320,360,412])for(const theme of ['light','dark','winter']){
  await page.setViewportSize({width,height:810});await page.evaluate(t=>{settings.theme=t==='light'?'light':'dark';settings.winterThemeEnabled=t==='winter';applyTheme()},theme);
  await page.waitForTimeout(320);console.log(width,theme);await run();
  if(process.env.MT_VISUAL_SCREENSHOTS)await page.screenshot({path:process.env.MT_VISUAL_SCREENSHOTS+'/'+name+width+theme+'.png'});
 }
}
test('settings action pairs equal',async({page,appEnv})=>{
 await gotoApp(page,appEnv.url);await page.click('[data-tab=settings]');
 for(const key of ['sync','maintenance']){
  await page.click('[data-settings-hub="'+key+'"]');await page.evaluate(()=>document.querySelectorAll('#settingsHubContent details').forEach(d=>d.open=true));
  const pairs=key==='sync'?[['sendAllBtn','restoreCloudBtn'],['sendShiftsAllBtn','restoreShiftsCloudBtn']]:[['exportBtn','importBtn'],['repairTicketsBtn','dedupTicketsBtn']];
  await matrix(page,key,async()=>{
   for(const pair of pairs){
    const dims=await page.evaluate(ids=>ids.map(id=>{const e=document.getElementById(id),r=e.getBoundingClientRect();return [r.width,r.height,r.y,e.scrollWidth-e.clientWidth]}),pair);
    console.log(pair,dims);expect.soft(dims[0][0]).toBeGreaterThan(0);expect.soft(dims[0]).toEqual(dims[1]);
   }
  });
  await page.click('#settingsHubBackBtn');await page.waitForFunction(()=>!history.state?.mtSettingsHub);
 }
});
