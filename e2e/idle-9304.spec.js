'use strict';
const {test,expect,gotoApp,waitAppReady,waitServiceWorkerCacheReady}=require('./app-test');
const path=require('node:path');
test.use({permissions:['microphone'],launchOptions:{args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--use-file-for-fake-audio-capture='+path.resolve(__dirname,'../tests/fixtures/tinyasr-142-ru.wav'),'--disable-background-networking']}});
test('idle worker reuses verified model, candidate remains unconfirmed',async({page,appEnv,context})=>{
 await context.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/,r=>r.abort());
 const errors=await gotoApp(page,appEnv.url);await waitServiceWorkerCacheReady(page);
 expect(await page.evaluate(async()=>{settings.cableMeterVoiceLanguage='ru-RU';saveSettings();return MTTinySpeech.install();})).toBe(true);
 await context.setOffline(true);
 await page.locator('.tab-btn[data-tab="tools"]').click();await page.locator('[data-tools-action="cable-meter"]').click();
 await page.evaluate(()=>{window.byteCount=0;window.timings=[];const orig=AudioContext.prototype.createScriptProcessor;AudioContext.prototype.createScriptProcessor=function(...a){timings.push(performance.now()-started);return orig.apply(this,a)};const f=crypto.subtle.digest.bind(crypto.subtle);crypto.subtle.digest=(a,b)=>{byteCount+=b.byteLength;return f(a,b)}});
 for(let i=0;i<2;i++){
  await page.evaluate(()=>window.started=performance.now());const t=Date.now();await page.locator('[data-cable-voice-field="cableMeterStart"]').click();
  if(!i)await expect(page.locator('#cableVoiceReview')).toBeVisible({timeout:60000});
  else await page.waitForTimeout(8000);
  const value=await page.locator('#cableVoiceCandidate').innerText();
  console.log('voice',await page.evaluate(()=>timings),i,Date.now()-t,value,await page.evaluate(()=>byteCount),await page.locator('#cableVoiceReview').isVisible());
  await expect(page.locator('#cableMeterStart')).toHaveValue('');
  await page.click('#modalCloseBtn');
  if(!i){await page.waitForTimeout(31500);await page.evaluate(()=>byteCount=0);await page.click('[data-tools-action="cable-meter"]')}
 }
 expect(await page.evaluate(()=>settings.cableMeterHistory.length)).toBe(0);
 expect(await page.evaluate(()=>byteCount)).toBeLessThan(1024*1024);
});
