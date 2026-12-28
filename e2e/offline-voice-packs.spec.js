'use strict';
const {test,expect,gotoApp,waitAppReady}=require('./app-test');
test('optional RU/UK packages from settings are verified and load without network after reload',async({page,context,appEnv})=>{
 test.setTimeout(180000);page.on('console',m=>{if(m.type()==='warning'||m.type()==='error')console.log(m.text().slice(0,300))});page.on('pageerror',e=>console.log(e.message));
 await page.addInitScript(()=>{
  const AC=window.AudioContext;let sourceContext;
  Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:async()=>{sourceContext=new AC();return sourceContext.createMediaStreamDestination().stream;},configurable:true});
  window.closeSyntheticMic=()=>sourceContext?.close();
 });
 const requested=[];await context.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/,r=>r.abort());
 page.on('request',r=>{if(/voice-(?:engine|packs)\/v1\//.test(r.url()))requested.push(r.url());});
 await gotoApp(page,appEnv.url);expect(requested).toHaveLength(0);
 await page.locator('.tab-btn[data-tab="settings"]').click();await page.getByRole('button',{name:/Голос офлайн/}).click();
 await page.locator('#mtVoicePackages summary').click();
 for(const lang of ['ru-RU','uk-UA']){
  await expect(page.locator('[data-voice-status="'+lang+'"]')).toHaveText('Не встановлено');
  await page.locator('[data-voice-download="'+lang+'"]').click();
  await expect.poll(async()=>({state:await page.locator('[data-voice-status="'+lang+'"]').innerText(),status:await page.locator('#mtVoicePackageStatus').innerText()}),{timeout:20000}).toEqual({state:'Встановлено',status:'Пакет готовий. Можна користуватися голосом у лічильнику кабелю.'});
 }
 await context.setOffline(true);await page.reload();await waitAppReady(page);
 for(const lang of ['ru-RU','uk-UA']){
  expect(await page.evaluate(lang=>MTLocalSpeech.available(lang),lang)).toBe('available');
  await page.evaluate(async lang=>{
   const Rec=await MTLocalSpeech.pickRecognition(lang,undefined);if(Rec!==MTLocalSpeech.Recognition)throw Error('wrong provider');
   await new Promise((resolve,reject)=>{const rec=new Rec();rec.lang=lang;
    const timeout=setTimeout(()=>{rec.abort();reject(Error('local model timeout'));},45000);
    rec.onaudiostart=()=>{clearTimeout(timeout);rec.abort();window.closeSyntheticMic?.();resolve();};
    rec.onerror=e=>{clearTimeout(timeout);rec.abort();reject(Error(e.error));};rec.start();
   });
  },lang);
 }
 await page.locator('.tab-btn[data-tab="settings"]').click();await page.getByRole('button',{name:/Голос офлайн/}).click();await page.locator('#mtVoicePackages summary').click();await page.locator('[data-voice-remove="uk-UA"]').click();
 await expect(page.locator('[data-voice-status="uk-UA"]')).toHaveText('Не встановлено');
 expect(await page.evaluate(()=>MTLocalSpeech.available('ru-RU'))).toBe('available');
});
