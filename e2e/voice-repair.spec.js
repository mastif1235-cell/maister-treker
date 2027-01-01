'use strict';
const {test,expect,gotoApp}=require('./app-test');
for(const tiny of [true,false])test((tiny?'TinyASR':'Vosk')+' invalidates only damaged readiness on 503 and quota, retries verified parts',async({page,appEnv})=>{
 test.setTimeout(180000);
 await gotoApp(page,appEnv.url);
 const result=await page.evaluate(async tiny=>{
  const api=tiny?MTTinySpeech:MTLocalSpeech,lang='ru-RU',args=tiny?[]:[lang];
  const cache=await caches.open(tiny?'mt-tiny-voice-v1':'mt-offline-voice-v1');
  const file=tiny?'voice-packs/tiny-v1/model-00.part':'voice-packs/v1/ru/part-00';
  const marker=tiny?'voice-packs/tiny-v1/ready':'voice-packs/v1/ready-'+lang;
  const errors=[],install=()=>api.install(...args,(_,__,error)=>{if(error)errors.push(error)});
  const status=async()=>[await api.available(...args),!!await cache.match(marker)];
  if(!await install())throw Error('seed '+errors);
  if(!tiny&&!await api.install('uk-UA'))throw Error('second language');
  const original=await (await cache.match(file)).arrayBuffer();
  const damaged=original.slice(0);new Uint8Array(damaged)[0]^=1;
  const corrupt=()=>cache.put(file,new Response(damaged));
  const native=window.fetch.bind(window);let fault=true,hits=0;
  window.fetch=(url,options)=>{
   if(String(url).includes(file)){hits++;if(fault)return Promise.resolve(new Response('',{status:503}));}
   return native(url,options);
  };
  const healthy=await status();await corrupt();
  const failed=await install(),after503=await status();
  const sibling=tiny?null:await api.available('uk-UA');
  fault=false;
  const repaired=await install(),afterRetry=await status();
  const verified=await (await cache.match(file)).arrayBuffer();
  const bytes=new Uint8Array(original);const restored=new Uint8Array(verified).every((x,i)=>x===bytes[i])&&verified.byteLength===original.byteLength;
  navigator.storage.estimate=async()=>({quota:1,usage:0});
  await install();const intact=await status();
  await corrupt();await install();const damagedQuota=await status();
  return {healthy,failed,after503,sibling,repaired,afterRetry,restored,intact,damagedQuota,hits,errors};
 },tiny);
 console.log(result);
 const yes=['available',true],no=['downloadable',false];
 expect(result).toMatchObject({healthy:yes,failed:false,after503:no,sibling:tiny?null:'available',repaired:true,afterRetry:yes,restored:true,intact:yes,damagedQuota:no,hits:2});
 expect(result.errors[0]).toContain('503');
 expect(result.errors.at(-1)).toContain('Бракує місця');
 await page.reload();
 await page.click('.tab-btn[data-tab="settings"]');await page.click('[data-settings-hub="maps"]');
 await page.click('#mtVoicePackages summary');
 const label=page.locator(tiny?'[data-tiny-status]':'[data-voice-status="ru-RU"]');
 const download=page.locator(tiny?'[data-tiny-download]':'[data-voice-download="ru-RU"]');
 await expect(label).toHaveText('Не встановлено');
 await expect(download).toBeEnabled();
 await download.click();
 await expect(label).toHaveText('Встановлено',{timeout:30000});
 if(!tiny)await expect(page.locator('[data-voice-status="uk-UA"]')).toHaveText('Встановлено');
});
test('shared Vosk engine failure: both languages recover without downloading either model again',async({page,appEnv})=>{
 test.setTimeout(180000);
 await gotoApp(page,appEnv.url);
 const result=await page.evaluate(async()=>{
  const api=MTLocalSpeech,ru='ru-RU',uk='uk-UA';
  if(!await api.install(ru)||!await api.install(uk))throw Error('seed');
  const cache=await caches.open('mt-offline-voice-v1'),engine='voice-engine/v1/vosk.wasm';
  await cache.put(engine,new Response('damaged'));
  const native=fetch.bind(window),downloads=[];
  window.fetch=(url,opts)=>{
   if(String(url).includes('mt-voice-download')){
    downloads.push(new URL(url).pathname.split('/').pop());
    if(downloads.length===1)return Promise.resolve(new Response('',{status:503}));
   }
   return native(url,opts);
  };
  const states=()=>Promise.all([api.available(ru),api.available(uk)]);
  const failed=await api.install(ru),broken=await states();
  const repaired=await api.install(ru);
  return {failed,broken,repaired,ready:await states(),downloads};
 });
 console.log(result);
 expect(result).toEqual({failed:false,broken:['downloadable','downloadable'],repaired:true,ready:['available','available'],downloads:['vosk.wasm','vosk.wasm']});
});
