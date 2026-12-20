'use strict';
const fs=require('node:fs'),path=require('node:path'),{createHash}=require('node:crypto');
const {test,expect,gotoApp,waitServiceWorkerCacheReady}=require('./app-test');

function releaseIdentity(dir){
  const {cacheName,assets}=JSON.parse(fs.readFileSync(path.join(dir,'runtime-proof.json'),'utf8'));
  const app=fs.readFileSync(path.join(dir,'app.js'),'utf8');
  const version=app.match(/\bAPP_VERSION\s*=\s*'([^']+)'/)?.[1];
  const runtime=cacheName.match(/\b(runtime-\d+)$/)?.[1];
  expect(runtime,'release proof has a runtime suffix').toBeTruthy();
  expect(version,'the candidate actually declares a visible version').toMatch(/^v\d+(?:\.\d+)+ · \d{4}-\d{2}-\d{2}$/);
  for(const file of Object.keys(assets)){
    expect(assets[file],file+' matches actual candidate bytes').toBe(createHash('sha256').update(fs.readFileSync(path.join(dir,file))).digest('hex'));
  }
  return {version,runtime,proof:{cacheName,assets}};
}

test('current release reports real cached asset hashes and executed UI revisions',async({page,appEnv})=>{
  const expected=releaseIdentity(appEnv.dir);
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
  expect(proof.published).toEqual(expected.proof);
  expect(proof.runtime).toEqual(proof.published);
  expect(Object.keys(proof.runtime.assets)).toEqual(expect.arrayContaining([
    './index.html','./app.js','./styles.css','./js/tickets-compact-view.js','./js/tickets-render.js','./js/dispatcher-report-client.js'
  ]));
  expect(proof.revisions).toEqual(Array(3).fill(expected.runtime));
  expect(errors).toEqual([]);
});


test('settings displays the candidate version and date offline',async({page,appEnv})=>{
  const expected=releaseIdentity(appEnv.dir);
  await gotoApp(page,appEnv.url);
  await waitServiceWorkerCacheReady(page);
  await page.context().setOffline(true);
  await page.reload({waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.__mtAppInitDone===true);
  await page.click('.tab-btn[data-tab="settings"]');
  await expect(page.locator('#appVersionLabel')).toBeVisible();
  await expect(page.locator('#appVersionLabel')).toHaveText('Версія застосунку: '+expected.version);
  expect(await page.evaluate(()=>window.MTAppRuntimeRevision)).toBe(expected.runtime);
  await page.locator('[data-settings-hub="sync"]').click();
  const settingsReceipt=page.locator('#syncLastConfirmation');
  await settingsReceipt.locator('xpath=ancestor::details[1]/summary').click();
  await expect(settingsReceipt).toBeVisible();
  await expect(settingsReceipt).toHaveText('На цьому пристрої ще немає підтвердження від Таблиці.');
});
