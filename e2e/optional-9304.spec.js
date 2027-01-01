'use strict';
const {test,expect,gotoApp}=require('./app-test');
test('quota hints for Tiny and Vosk, no automatic eviction',async({page,appEnv})=>{
 await gotoApp(page,appEnv.url);
 const data=await page.evaluate(async()=>{
  const values=[],progress=(a,b,c)=>{if(c)values.push(c)};
  const c=await caches.open('mt-offline-voice-v1');await c.put('/sentinel',new Response('stay'));
  for(const quota of [1,1e10]){
   navigator.storage.estimate=async()=>({quota,usage:0});
   if(quota>1)Cache.prototype.put=async()=>{throw new DOMException('synthetic','QuotaExceededError')};
   await MTTinySpeech.install(progress);await MTLocalSpeech.install('ru-RU',progress);
  }
  return [values,await (await c.match('/sentinel')).text()];
 });
 console.log(data);expect(data[0]).toHaveLength(4);
 for(const msg of data[0])expect(msg).toContain('Звільніть місце');
 expect(data[1]).toBe('stay');
});
test('copied diagnostics include both visibility counters and no client',async({page,appEnv})=>{
 await gotoApp(page,appEnv.url);
 await page.evaluate(()=>{
  tickets=[{id:'testonly',client:'Synthetic-Secret'}];
  Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>window.diag=text}});
  document.querySelector('[data-dispatcher-action=copyDiagnostics]').click();
 });
 await page.waitForFunction(()=>window.diag,null,{timeout:15000});
 const diag=await page.evaluate(()=>window.diag);
 expect(JSON.parse(diag).queue).toMatchObject({waiting_view:0,legacy_view:0});
 expect(diag).not.toContain('Synthetic-Secret');
});
