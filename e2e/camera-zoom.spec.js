'use strict';
const {test,expect,gotoApp,waitServiceWorkerCacheReady}=require('./app-test');

async function prepare(page, appEnv, mode='supported', portrait=true, {preferred=false, stored=null, absent=false}={}) {
  await page.setViewportSize({width:360,height:640});
  await page.addInitScript(({mode,portrait,preferred,stored,absent})=>{
    if(stored) localStorage.setItem('mt-camera-confirmed-color-v1',stored);
    Object.defineProperty(navigator,'userAgentData',{value:{
      platform:'Android',
      async getHighEntropyValues(){return {model:preferred?'Armor 29 Ultra':'Armor 29'};}
    }});
    const devices=[
      {kind:'videoinput',deviceId:'other',label:'camera 3, facing back'},
      {kind:'videoinput',deviceId:'mono',label:'camera 2, facing back'},
      ...(!absent?[{kind:'videoinput',deviceId:'color',label:'camera 0, facing back'}]:[]),
      {kind:'videoinput',deviceId:'front',label:'Front Camera'},
    ];
    window.cameraTracks=[];
    window.cameraRequests=[];
    Object.defineProperty(navigator.mediaDevices,'enumerateDevices',{value:async()=>devices});
    Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:async constraints=>{
      window.cameraRequests.push(constraints);
      if(mode==='denied')throw new DOMException('Test refusal','NotAllowedError');
      const id=constraints.video.deviceId?.exact||'mono';
      if(id==='missing') throw new DOMException('Missing lens','OverconstrainedError');
      const canvas=document.createElement('canvas');
      canvas.width=portrait?480:640;
      canvas.height=portrait?640:480;
      const context=canvas.getContext('2d');
      context.fillStyle=id==='mono'?'#888':'#dc4816';
      const stream=canvas.captureStream(12),track=stream.getVideoTracks()[0];
      window.cameraTracks.push(track);
      const frames=setInterval(()=>{context.fillRect(0,0,canvas.width,canvas.height);},50);
      const stop=track.stop.bind(track);
      track.stop=()=>{clearInterval(frames);stop();};
      let zoom=1;
      track.getCapabilities=()=>mode==='unsupported'&&id==='color'?{}:{zoom:{min:1,max:4,step:0.1}};
      track.getSettings=()=>({zoom,deviceId:id,facingMode:'environment'});
      track.applyConstraints=async constraints=>{if(mode!=='ignored')zoom=constraints.advanced[0].zoom;};
      if(mode==='pending')return new Promise(resolve=>{window.resolveCamera=()=>resolve(stream);});
      return stream;
    }});
  },{mode,portrait,preferred,stored,absent});
  await gotoApp(page,appEnv.url);
  await waitServiceWorkerCacheReady(page);
  await page.context().setOffline(true);
  await page.click('.tab-btn[data-tab="calculator"]');
  await page.fill('#f_client','QA Camera');
  await page.fill('#f_note','QA draft');
}

async function selectColor(page){
  await page.click('#photoCameraBtn');
  await expect(page.locator('#cameraZoomShot')).toBeEnabled();
  await page.locator('#cameraOptions summary').click();
  await expect(page.locator('#cameraLens option')).toHaveCount(3);
  await expect(page.locator('#cameraLens')).toHaveValue('1');
  expect(await page.evaluate(()=>cameraRequests.length)).toBeGreaterThanOrEqual(1);
  expect(await page.evaluate(()=>cameraRequests.at(-1).video.deviceId)).toBeUndefined();
  await page.locator('#cameraLens').selectOption({label:'camera 0, facing back'});
  await expect(page.locator('#cameraZoomShot')).toBeEnabled();
  expect(await page.evaluate(()=>[cameraTracks[0].readyState,cameraRequests.at(-1).video.deviceId.exact])).toEqual(['ended','color']);
}

async function cameraGeometry(page) {
  const shot=page.locator('#cameraZoomShot'),close=page.locator('#cameraZoomClose');
  const a=await shot.boundingBox(),b=await close.boundingBox();
  expect(Math.abs(a.width-b.width)).toBeLessThan(1);
  expect(a.height).toBe(b.height);
  expect(a.y).toBe(b.y);
  expect(a.y+a.height).toBeLessThanOrEqual(640);
  expect(await page.locator('#cameraZoomDialog').evaluate(el=>el.scrollHeight-el.clientHeight)).toBeLessThanOrEqual(1);
}

async function geometry(page,count){
  await expect(page.locator('#ticketPhotoCount')).toHaveText(count+'/3');
  await expect(page.locator('#screen-calculator .ticket-photo-actions button')).toHaveText(['Камера','Галерея']);
  const a=await page.locator('#photoCameraBtn').boundingBox(), b=await page.locator('#photoGalleryBtn').boundingBox();
  expect(Math.abs(a.width-b.width)).toBeLessThan(1);
  expect(a.height).toBe(b.height);
  expect(a.y).toBe(b.y);
}

for(const portrait of [true,false]){
  test('color lens, verified zoom and offline attachment '+(portrait?'portrait':'landscape'),async ({page,appEnv})=>{
    await prepare(page,appEnv,'supported',portrait,{preferred:portrait});
    await geometry(page,0);
    if(portrait){
      await page.click('#photoCameraBtn');
      await expect(page.locator('#cameraZoomShot')).toBeEnabled();
      expect(await page.evaluate(()=>[cameraTracks[0].readyState,cameraRequests.at(-1).video.deviceId.exact])).toEqual(['ended','color']);
    }else await selectColor(page);
    await cameraGeometry(page);
    expect(await page.evaluate(()=>localStorage.getItem('mt-camera-confirmed-color-v1'))).toBeNull();
    await expect(page.locator('#cameraZoomRange')).toBeVisible();
    await page.locator('#cameraZoomRange').fill('4');
    await expect(page.locator('#cameraZoomStatus')).toHaveText('Зум камери: 4×');
    await page.click('#cameraZoomShot');
    await expect(page.locator('#cameraZoomDialog')).toBeHidden();
    await geometry(page,1);
    await expect(page.locator('#f_note')).toHaveValue('QA draft');
    expect(await page.evaluate(()=>cameraTracks.every(t=>t.readyState==='ended'))).toBe(true);
    expect(await page.evaluate(()=>localStorage.getItem('mt-camera-confirmed-color-v1'))).toBe(portrait?null:'color');
    await page.click('#photoCameraBtn');
    await expect(page.locator('#cameraZoomRange')).toBeVisible();
    expect(await page.evaluate(()=>cameraRequests.at(-1).video.deviceId.exact)).toBe('color');
    await page.click('#cameraZoomClose');
    await page.selectOption('#f_payment','Готівка');
    await page.click('#saveTicketBtn');
    await expect(page.locator('#screen-tickets')).toBeVisible();
    await page.reload({waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>window.__mtAppInitDone===true);
    expect(await page.evaluate(async()=>{
      const t=tickets.find(t=>t.clientName==='QA Camera'),img=new Image();
      img.src=await photoDbGet(t.photos[0]);
      await img.decode();
      const c=document.createElement('canvas'),ctx=c.getContext('2d');ctx.drawImage(img,0,0);
      const [r,g,b]=ctx.getImageData(25,25,1,1).data;
      return [navigator.onLine,t.photos.length,img.naturalWidth,img.naturalHeight,t.note,r>g+50&&r>b+50];
    })).toEqual([false,1,portrait?480:640,portrait?640:480,'QA draft',true]);
  });
}
for(const mode of ['unsupported','ignored']){
  test('unconfirmed zoom on selected color lens: '+mode,async ({page,appEnv})=>{
    await prepare(page,appEnv,mode,true,mode==='unsupported'?{stored:'missing'}:{});
    await selectColor(page);
    await expect(page.locator('#cameraZoomStatus')).toContainText('Нативний зум для цієї камери недоступний');
    await expect(page.locator('#cameraZoomRange')).toBeHidden();
    await expect(page.locator('#cameraZoomShot')).toBeEnabled();
    await page.click('#cameraZoomClose');
    expect(await page.evaluate(()=>cameraTracks.every(t=>t.readyState==='ended'))).toBe(true);
    await expect(page.locator('#f_note')).toHaveValue('QA draft');
  });
}
for(const mode of ['denied','pending']){
  test('camera fallback: '+mode,async ({page,appEnv})=>{
    await prepare(page,appEnv,mode);
    await page.click('#photoCameraBtn');
    if(mode==='pending')await page.waitForFunction(()=>typeof window.resolveCamera==='function');
    else await expect(page.locator('#cameraZoomStatus')).toContainText('Доступ до камери не надано');
    await page.locator('#cameraOptions summary').click();
    const [chooser]=await Promise.all([page.waitForEvent('filechooser'),page.click('#cameraSystemBtn')]);
    expect(await chooser.element().getAttribute('capture')).toBe('environment');
    if(mode==='pending'){
      await page.evaluate(()=>resolveCamera());
      await page.waitForFunction(()=>cameraTracks.every(t=>t.readyState==='ended'));
    }
    await expect(page.locator('#f_note')).toHaveValue('QA draft');
    await geometry(page,0);
  });
}


test('V2 saved color selection opens directly with zoom',async ({page,appEnv})=>{
  await prepare(page,appEnv,'supported',true,{stored:'color'});
  await page.click('#photoCameraBtn');
  await expect(page.locator('#cameraZoomRange')).toBeVisible();
  expect(await page.evaluate(()=>cameraRequests.map(r=>r.video.deviceId.exact))).toEqual(['color']);
  await cameraGeometry(page);
  await page.click('#cameraZoomClose');
  expect(await page.evaluate(()=>cameraTracks[0].readyState)).toBe('ended');
});


for(const [title,config] of [
  ['exact model without camera 0', {preferred:true,absent:true}],
  ['different model with camera 0', {preferred:false}],
  ['exact model with saved manual choice of camera 2', {preferred:true,stored:'mono'}],
]){
  test('keeps camera 2 for '+title,async ({page,appEnv})=>{
    await prepare(page,appEnv,'supported',true,config);
    await page.click('#photoCameraBtn');
    await expect(page.locator('#cameraZoomRange')).toBeVisible();
    expect(await page.evaluate(()=>cameraRequests.map(r=>r.video.deviceId?.exact||'default'))).toEqual([config.stored?'mono':'default']);
    await page.click('#cameraZoomClose');
  });
}
