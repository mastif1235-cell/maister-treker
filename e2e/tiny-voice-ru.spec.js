'use strict';
const {test,expect,gotoApp,waitAppReady,waitServiceWorkerCacheReady}=require('./app-test');
const path=require('node:path');
test.use({permissions:['microphone'],launchOptions:{args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--use-file-for-fake-audio-capture='+path.resolve(__dirname,'../tests/fixtures/tinyasr-142-ru.wav'),'--disable-background-networking']}});
test('shared pack recognizes Russian field, stops on cancel, no automatic saving',async({page,appEnv,context})=>{
 await context.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/,r=>r.abort());
 const errors=await gotoApp(page,appEnv.url);await waitServiceWorkerCacheReady(page);
 expect(await page.evaluate(async()=>{settings.cableMeterVoiceLanguage='ru-RU';saveSettings();return MTTinySpeech.install();})).toBe(true);
 await context.setOffline(true);
 await page.locator('.tab-btn[data-tab="tools"]').click();await page.locator('[data-tools-action="cable-meter"]').click();
 await page.locator('[data-cable-voice-field="cableMeterStart"]').click();
 await expect(page.locator('#cableVoiceReview')).toBeVisible({timeout:60000});await expect(page.locator('#cableVoiceCandidate')).toContainText('142');
 await page.locator('#cableVoiceConfirm').click();await expect(page.locator('#cableMeterStart')).toHaveValue('142');
 await page.locator('[data-cable-voice-field="cableMeterEnd"]').click();await page.locator('#modalCloseBtn').click();
 await page.locator('[data-tools-action="cable-meter"]').click();await expect(page.locator('#cableVoiceReview')).toBeHidden();
 expect(await page.evaluate(()=>settings.cableMeterHistory.length)).toBe(0);expect(errors).toEqual([]);
});
