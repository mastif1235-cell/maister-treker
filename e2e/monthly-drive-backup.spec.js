'use strict';
const {test,expect,gotoApp,waitAppReady}=require('./app-test');
const pw='synthetic-backup-password';
const photo='data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const driveHost='https://maister-tracker-backup.mastif1235.workers.dev';
const id='saved_test_file_1';let key;
test('mobile settings save and confirm the real full archive against a synthetic Drive receiver',async({page,context,appEnv})=>{
  let sent,month,mode,allocations=0,retentionCalls=0;const modes=[];
  const grant='test_only_grant.123456789';
  const nonce='N'.repeat(43);
  const drain=/^https?:\/\/(?!127\.0\.0\.1|localhost)/;
  await context.route(drain,async route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.origin!==driveHost)return route.abort();
    const cors={'access-control-allow-origin':'*','access-control-allow-headers':'authorization,content-type,x-upload-id,x-upload-range,x-drive-grant','access-control-allow-methods':'POST,PUT'};
    if(req.method()==='OPTIONS')return route.fulfill({status:204,headers:cors});
    if(url.pathname==='/oauth/start')return route.fulfill({status:302,headers:{location:appEnv.url+'/index.html#nonce='+nonce+'&mtDriveGrant='+grant}});
    if(url.pathname==='/oauth/prepare'){key=req.headers().authorization.slice(7);expect(key).toMatch(/^[a-zA-Z0-9_-]{43}$/);return route.fulfill({json:{url:driveHost+'/oauth/start?ticket=fake',nonce},headers:cors});}
    expect(req.headers()['x-drive-grant']).toBe(grant);
    expect(req.headers().authorization).toBe('Bearer '+key);
    let json;
    switch(url.pathname){
      case '/month':json={saved:false};break;
      case '/verify':json={ready:true};break;
      case '/allocate':allocations++;json={id};break;
      case '/begin':({month,mode}=req.postDataJSON());modes.push(mode);json={upload:'test_upload_session'};break;
      case '/chunk':sent=req.postDataBuffer();json={id};break;
      case '/check':json={saved:!!sent,format:"MTB2",id,size:sent?.byteLength,digest:sent&&require('node:crypto').createHash('sha256').update(sent).digest('hex'),automatic:mode==='auto'};break;
      case '/retention':expect(req.postDataJSON()).toEqual({id,month,size:sent.byteLength,digest:require('node:crypto').createHash('sha256').update(sent).digest('hex')});retentionCalls++;json={complete:true,trashed:0};break;
      default:throw Error('unexpected mock route');
    }
    return route.fulfill({json,headers:cors});
  });
  // Keep the initial automatic attempt offline even after consent.
  await page.addInitScript(()=>{
    if(location.hash.includes('mtDriveGrant=')){
      Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>false});
    }
  });
  await gotoApp(page,appEnv.url);
  await page.evaluate(async({photo})=>{
    tickets=[{...blankTicketObject(),id:'monthly-ticket',date:'19.12.2026',clientName:'Synthetic Name',photos:['idb:monthly-ticket-photo']}];
    shifts=[{id:'monthly-shift',date:'19.12.2026',hours:7}];
    toolsRestoreData({networkPoints:[{id:'monthly-point',type:'Інше',name:'Synthetic Point',lat:1.125,lng:2.25,photoKeys:['idb:monthly-point-photo']}]});
    if(!await photoDbPut('idb:monthly-ticket-photo',photo)||!await photoDbPut('idb:monthly-point-photo',photo)||
      !await saveTicketsLocalOnly()||!await saveShiftsLocalOnly())throw Error('fixture failed');
  },{photo});
  const open=async()=>{
    await page.locator('.tab-btn[data-tab="settings"]').click();
    await page.getByRole('button',{name:/Дані та резервні копії/}).click();
    const data=page.locator('details').filter({has:page.locator('#exportJsonBtn')});
    if(!await data.evaluate(el=>el.open))await data.locator('summary').first().click();
    await page.locator('#monthlyDriveBackupSettings > summary').click();
  };
  await open();
  await page.evaluate(()=>{void saveBackupPasswordCredential();});
  await page.locator('#mtBackupPw1').fill(pw);
  await page.locator('#mtBackupPw2').fill(pw);
  await page.locator('#mtBackupPwOk').click();
  await expect(page.locator('#backupPasswordStatus')).toContainText('збережено на цьому пристрої');
  await page.locator('#monthlyDriveBackupEnable').click();
  await waitAppReady(page);
  await expect(page.locator('#monthlyDriveBackupStatus')).toContainText('Чекаю на інтернет');
  expect(allocations).toBe(0);
  await page.evaluate(()=>{
    document.body.classList.add('mt-session-locked');
    delete navigator.onLine;
    window.dispatchEvent(new Event('online'));
  });
  await page.waitForTimeout(350);
  expect(allocations).toBe(0);
  await page.evaluate(()=>document.body.classList.remove('mt-session-locked'));
  await expect.poll(()=>allocations).toBe(1);
  await expect(page.locator('#monthlyDriveBackupStatus')).toHaveText(/підтверджена копія: \d/);
  await expect.poll(()=>retentionCalls).toBe(1);
  expect(modes).toEqual(['auto']);
  expect(new URL(page.url()).hash).toBe('');
  expect(sent.toString()).not.toContain('Synthetic Name');
  expect(sent.toString()).not.toContain(key);
  const photoData={};
  const saved=await require('../js/backup-blocks').read(new Blob([sent]),pw,()=>true,(id,url)=>{photoData[id]=url;});
  saved.photoData=photoData;
  expect(saved.tickets[0].id).toBe('monthly-ticket');
  expect(saved.shifts[0].hours).toBe(7);
  expect(saved.networkPoints[0].id).toBe('monthly-point');
  expect(saved.photoData).toEqual({'idb:monthly-ticket-photo':photo,'idb:monthly-point-photo':photo});
  expect(month).toMatch(/^20\d{2}-\d{2}$/);
  await page.reload();await waitAppReady(page);
  await open();
  await expect(page.locator('#monthlyDriveBackupNow')).toBeVisible();
  await expect(page.locator('#monthlyDriveBackupStatus')).not.toContainText('ще немає');
  await page.waitForTimeout(2800);
  expect(allocations).toBe(1);
  await page.locator('#monthlyDriveBackupNow').click();
  await expect.poll(()=>allocations).toBe(2);
  await expect.poll(()=>modes).toEqual(['auto','manual']);
  await expect(page.locator('#monthlyDriveBackupNow')).toBeEnabled();
  expect(retentionCalls).toBe(1);
});
