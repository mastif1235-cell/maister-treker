'use strict';
const {test,expect,gotoApp,waitServiceWorkerCacheReady}=require('./app-test');

test('both icon sets and unchanged manifest identity survive offline',async({page,context,appEnv})=>{
 await context.route('**/*',route=>route.request().url().startsWith(appEnv.url)?route.continue():route.abort());
 const errors=await gotoApp(page,appEnv.url);
 const cacheName=await waitServiceWorkerCacheReady(page);
 await context.setOffline(true);
 await page.reload();
 await page.waitForFunction(()=>window.__mtAppInitDone===true);
 const result=await page.evaluate(async(cacheName)=>{
  const cache=await caches.open(cacheName);
  const manifest=await (await cache.match(new URL('manifest.json',location.href))).json();
  const icons=await Promise.all(['icon-192.png','icon-512.png','icon-winter-2027-192.png','icon-winter-2027-512.png'].map(async name=>{
   const response=await cache.match(new URL(name,location.href));
   return {name,ok:!!response,bytes:response?(await response.arrayBuffer()).byteLength:0};
  }));
  return {manifest,icons,controlled:!!navigator.serviceWorker.controller};
 },cacheName);
 expect(result.controlled).toBeTruthy();
 expect(result.manifest.start_url).toBe('./index.html');
 expect(result.manifest.scope).toBe('./');
 expect(result.manifest.icons.map(i=>i.src)).toEqual(require('../manifest.json').icons.map(i=>i.src));
 for(const icon of result.icons){expect(icon.ok,icon.name).toBeTruthy();expect(icon.bytes).toBeGreaterThan(1000);}
 expect(errors).toEqual([]);
});
