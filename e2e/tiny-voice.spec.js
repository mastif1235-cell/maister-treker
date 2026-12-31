'use strict';
const {test,expect,gotoApp,waitAppReady,waitServiceWorkerCacheReady}=require('./app-test');
const path=require('node:path');
test.use({permissions:['microphone'],launchOptions:{args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--use-file-for-fake-audio-capture='+path.resolve(__dirname,'../tests/fixtures/tinyasr-142-uk.wav'),'--disable-background-networking']}});
test('real TinyASR pack installs, survives offline reload, confirms or rejects actual Ukrainian numeric audio, Vosk remains separate',async({page,appEnv,context})=>{
 await context.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/,r=>r.abort());
 const errors=await gotoApp(page,appEnv.url);await waitServiceWorkerCacheReady(page);
 expect(await page.evaluate(()=>MTTinySpeech.available())).toBe('downloadable');
 await page.locator('.tab-btn[data-tab="settings"]').click();await page.locator('[data-settings-hub="maps"]').click();await page.locator('#mtVoicePackages summary').click();
 await page.locator('#mtCableVoiceLanguageSetting').selectOption('uk-UA');await expect(page.locator('#mtCableVoiceEngineSetting')).toHaveValue('tiny');
 await page.locator('[data-tiny-download]').click();await expect(page.locator('[data-tiny-status]')).toHaveText('Встановлено',{timeout:60000});
 expect(await page.evaluate(()=>MTTinySpeech.available())).toBe('available');
 await context.setOffline(true);await page.reload();await waitAppReady(page);
 expect(await page.evaluate(()=>MTTinySpeech.available())).toBe('available');
 await page.locator('.tab-btn[data-tab="tools"]').click();await page.locator('[data-tools-action="cable-meter"]').click();
 await page.locator('[data-cable-voice-field="cableMeterStart"]').click();
 await expect(page.locator('#cableVoiceReview')).toBeVisible({timeout:60000});
 await expect(page.locator('#cableVoiceCandidate')).toContainText('142');
 await expect(page.locator('#cableMeterStart')).toHaveValue('');
 await page.locator('#cableVoiceReject').click();await expect(page.locator('#cableMeterStart')).toHaveValue('');
 await page.locator('[data-cable-voice-field="cableMeterStart"]').click();
 await expect(page.locator('#cableVoiceReview')).toBeVisible({timeout:60000});await page.locator('#cableVoiceConfirm').click();
 await expect(page.locator('#cableMeterStart')).toHaveValue('142');
 expect(await page.evaluate(()=>settings.cableMeterHistory.length)).toBe(0);
 await page.locator('#modalCloseBtn').click();
 await page.locator('.tab-btn[data-tab="settings"]').click();await page.locator('[data-settings-hub="maps"]').click();await page.locator('#mtVoicePackages summary').click();
 await page.locator('#mtCableVoiceEngineSetting').selectOption('vosk');
 expect(await page.evaluate(()=>settings.cableMeterVoiceEngine)).toBe('vosk');
 await page.reload();await waitAppReady(page);expect(await page.evaluate(()=>settings.cableMeterVoiceEngine)).toBe('vosk');
 expect(await page.evaluate(()=>MTTinySpeech.available())).toBe('available');
 expect(await page.evaluate(()=>typeof MTLocalSpeech.Recognition)).toBe('function');
 expect(errors).toEqual([]);
});

test('TinyASR rejects a tampered download and retries, cache removal leaves Vosk intact',async({page,appEnv,context})=>{
 const fs=require('node:fs');
 const file=path.join(appEnv.dir,'voice-packs/tiny-v1/model-00.part'),original=fs.readFileSync(file),bad=Buffer.from(original);bad[0]^=1;fs.writeFileSync(file,bad);
 await context.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/,r=>r.abort());
 await gotoApp(page,appEnv.url);
 const result=await page.evaluate(async()=>{const errors=[];const ok=await MTTinySpeech.install((d,t,e)=>{if(e)errors.push(e)});return {ok,state:await MTTinySpeech.available(),errors};});
 expect(result.ok).toBe(false);expect(result.state).toBe('downloadable');expect(result.errors.join()).toContain('цілісності');
 fs.writeFileSync(file,original);
 expect(await page.evaluate(()=>MTTinySpeech.install())).toBe(true);
 // Proof of isolation: marker in the existing Vosk cache is not modified.
 await page.evaluate(async()=>{const c=await caches.open('mt-offline-voice-v1');await c.put(new URL('voice-packs/v1/ready-ru-RU',location.href).href,new Response('test marker'));});
 expect(await page.evaluate(()=>MTTinySpeech.remove())).toBe(true);
 expect(await page.evaluate(async()=>!!(await(await caches.open('mt-offline-voice-v1')).match(new URL('voice-packs/v1/ready-ru-RU',location.href).href)))).toBe(true);
 expect(await page.evaluate(()=>MTTinySpeech.available())).toBe('downloadable');
});
