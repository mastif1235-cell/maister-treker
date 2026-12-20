'use strict';
const {test,expect,gotoApp,waitServiceWorkerCacheReady}=require('./app-test');

test.beforeEach(async({context})=>{
  await context.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/,route=>route.abort());
});

test('mobile backup settings distinguish daily photos and separate offline maps',async({page,appEnv})=>{
  await gotoApp(page,appEnv.url);
  await page.locator('.tab-btn[data-tab="settings"]').click();
  await page.getByRole('button',{name:/Дані та резервні копії/}).click();
  const full=page.locator('details').filter({has:page.locator('#exportJsonBtn')});
  if(!await full.evaluate(node=>node.open))await full.locator('summary').first().click();
  await expect(full.getByText(/Офлайн-карта до архіву не входить/)).toBeVisible();
  const monthly=page.locator('#monthlyDriveBackupSettings');
  await monthly.locator('summary').click();
  await expect(monthly.getByText(/Офлайн-карта зберігається окремо/)).toBeVisible();
  const daily=page.locator('details').filter({has:page.locator('#downloadExternalBackupNowBtn')});
  if(!await daily.evaluate(node=>node.open))await daily.locator('summary').first().click();
  await expect(page.locator('#downloadExternalBackupNowBtn')).toHaveText('Завантажити щоденну копію без фото');
  await page.evaluate(()=>{localStorage.removeItem('externalDailyBackupDate');maybeOfferExternalDailyBackup();});
  await expect(page.locator('#externalDailyBackupSaveBtn')).toHaveText('Зберегти копію без фото');
});

test('both dispatcher diagnostics confirm the live cache and reject stale or incomplete proof',async({page,appEnv})=>{
  await page.addInitScript(()=>{
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{
      writeText:async text=>{window.syntheticCopiedDiagnostics=JSON.parse(text);}
    }});
  });
  const errors=await gotoApp(page,appEnv.url);
  const cache=await waitServiceWorkerCacheReady(page);
  await page.locator('.tab-btn[data-tab="settings"]').click();
  await page.locator('[data-settings-hub="sync"]').click();
  await page.evaluate(()=>{for(let p=document.getElementById('dispatcherReportEndpoint').parentElement;p;p=p.parentElement)if(p.tagName==='DETAILS')p.open=true;});
  const copy=page.locator('[data-dispatcher-action="copyDiagnostics"]');
  await copy.click();
  await expect.poll(()=>page.evaluate(()=>window.syntheticCopiedDiagnostics?.runtime_verified)).toBe(true);
  expect(await page.evaluate(()=>window.syntheticCopiedDiagnostics.sw_cache)).toBe(cache);
  await page.locator('[data-dispatcher-action="diagnostics"]').click();
  await expect(page.locator('#dispatcherReportResult')).toContainText('"runtime_verified":true');
  await page.evaluate(()=>{
    const actual=window.fetch.bind(window);
    window.fetch=async(input,options)=>{
      const url=new URL(typeof input==='string'?input:input.url,location.href);
      if(!url.pathname.endsWith('/runtime-proof.json'))return actual(input,options);
      const proof=await (await actual(input,options)).json();
      if(window.syntheticProofMode==='old-cache')proof.cacheName='maister-treker-v1-runtime-1';
      else delete proof.assets['./app.js'];
      return new Response(JSON.stringify(proof),{headers:{'content-type':'application/json'}});
    };
  });
  for(const mode of ['old-cache','missing-hash']){
    await page.evaluate(value=>{window.syntheticProofMode=value;window.syntheticCopiedDiagnostics=null;},mode);
    await copy.click();
    await expect.poll(()=>page.evaluate(()=>window.syntheticCopiedDiagnostics?.runtime_verified)).toBe(false);
    await page.locator('[data-dispatcher-action="diagnostics"]').click();
    await expect(page.locator('#dispatcherReportResult')).toContainText('"runtime_verified":false');
  }
  expect(errors).toEqual([]);
});
