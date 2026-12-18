'use strict';
const {test,expect,gotoApp,waitServiceWorkerCacheReady}=require('./app-test');

test('runtime-9217 reports real cached asset hashes and executed UI revisions',async({page,appEnv})=>{
  const errors=await gotoApp(page,appEnv.url);
  await waitServiceWorkerCacheReady(page);
  const proof=await page.evaluate(async()=>{
    const runtime=await new Promise((resolve,reject)=>{
      const channel=new MessageChannel(),timer=setTimeout(()=>reject(Error('RUNTIME_STATUS_TIMEOUT')),5000);
      channel.port1.onmessage=e=>{clearTimeout(timer);channel.port1.close();resolve(e.data);};
      navigator.serviceWorker.controller.postMessage({type:'MT_RUNTIME_STATUS'},[channel.port2]);
    });
    const published=await (await fetch('./runtime-proof.json',{cache:'no-store'})).json();
    return {runtime,published,revisions:[MTTicketCompactView.runtimeRevision,MTTicketRendererRevision,MTDispatcherReportClient.runtimeRevision]};
  });
  expect(proof.runtime).toEqual(proof.published);
  expect(Object.keys(proof.runtime.assets)).toHaveLength(8);
  expect(proof.revisions).toEqual(['runtime-9217','runtime-9217','runtime-9217']);
  expect(errors).toEqual([]);
});


test('settings displays the candidate version and date offline',async({page,appEnv})=>{
  await gotoApp(page,appEnv.url);
  await waitServiceWorkerCacheReady(page);
  await page.context().setOffline(true);
  await page.reload({waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.__mtAppInitDone===true);
  await page.click('.tab-btn[data-tab="settings"]');
  await expect(page.locator('#appVersionLabel')).toBeVisible();
  await expect(page.locator('#appVersionLabel')).toHaveText('Версія застосунку: v92.40 · 2026-12-18');
  expect(await page.evaluate(()=>window.MTAppRuntimeRevision)).toBe('runtime-9217');
  await page.locator('[data-settings-hub="sync"]').click();
  const settingsReceipt=page.locator('#syncLastConfirmation');
  await settingsReceipt.locator('xpath=ancestor::details[1]/summary').click();
  await expect(settingsReceipt).toBeVisible();
  await expect(settingsReceipt).toHaveText('На цьому пристрої ще немає підтвердження від Таблиці.');
});
