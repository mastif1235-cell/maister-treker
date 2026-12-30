'use strict';
const {test,expect,gotoApp,waitServiceWorkerCacheReady}=require('./app-test');
const http=require('node:http');
const {fixture}=require('../tests/helpers/offline-map-fixture');
// Keep the shipped HTML, boot bundles and service worker byte-for-byte intact.
// Only the map catalog/provider are substituted at the browser boundary, and
// the fixture server forwards the app's static files on the same origin.
async function provider(page,appEnv,fixtureOptions={}){
  const data=fixture(fixtureOptions),requests=[];let manifest={...data.manifest},mode='normal',signatures=0;
  const server=http.createServer((req,res)=>{
    const cors={'Access-Control-Allow-Origin':'*','Access-Control-Expose-Headers':'ETag, Content-Range, Content-Length, Last-Modified','Cache-Control':'no-store'};
    if(req.method==='OPTIONS'){res.writeHead(204,{...cors,'Access-Control-Allow-Methods':'GET, HEAD','Access-Control-Allow-Headers':'Authorization, Range, If-Match, If-Unmodified-Since'}).end();return;}
    if(!req.url.startsWith('/__map-fixture/')){
      const upstream=http.request(appEnv.url,{method:req.method,path:req.url,headers:req.headers},response=>{
        res.writeHead(response.statusCode,response.headers);
        response.pipe(res);
      });
      upstream.on('error',()=>res.destroy());
      res.on('close',()=>upstream.destroy());
      req.pipe(upstream);
      return;
    }
    if(req.url==='/__map-fixture/manifest.json'){res.writeHead(200,{...cors,'Content-Type':'application/json'}).end(JSON.stringify(manifest));return;}
    const requested=new URL(req.url,'http://localhost');
    if(requested.pathname==='/__map-fixture/sign'){
      // TEST ONLY entitlement mock, not a production signer/auth mechanism.
      if(req.headers.authorization!=='Bearer test-authorized-user'){res.writeHead(401,cors).end();return;}
      const mapId=requested.searchParams.get('mapId'),version=requested.searchParams.get('version');
      if(mapId!==manifest.id||version!==manifest.version){res.writeHead(403,cors).end();return;}
      res.writeHead(200,{...cors,'Content-Type':'application/json'}).end(JSON.stringify({mapId,version,downloadId:manifest.downloadId,sha256:manifest.sha256,size:manifest.size,url:`${url}/__map-fixture/fixture.pmtiles?X-Amz-Signature=mock-${++signatures}`,expiresAt:new Date(Date.now()+(['network-expired','network-failure'].includes(mode)?20000:600000)).toISOString(),etag:'"fixture-v1"'}));return;
    }
    if(requested.pathname!=='/__map-fixture/fixture.pmtiles'||!requested.searchParams.has('X-Amz-Signature')){res.writeHead(403,cors).end();return;}
    const range=req.headers.range,start=range?Number(/^bytes=(\d+)-$/.exec(range)?.[1]):0;
    requests.push({range,start,ifMatch:req.headers['if-match'],signature:requested.searchParams.get('X-Amz-Signature')});
    // A truncated body gives the worker a DOWNLOAD_NETWORK just like a
    // request masked by CORS. Send valid headers first, so the browser cannot
    // transparently retry the GET as a closed idle connection.
    if(mode==='network-expired'||mode==='network-failure'){
      if(mode==='network-expired')mode='normal';
      res.writeHead(206,{...cors,Connection:'close',ETag:'"fixture-v1"','Content-Length':data.bytes.length-start,
        'Content-Range':`bytes ${start}-${data.bytes.length-1}/${data.bytes.length}`});
      res.flushHeaders();res.end();
      return;
    }
    if(mode==='expired'||mode==='403'){if(mode==='expired')mode='normal';res.writeHead(403,cors).end();return;}
    const status=range&&mode!=='200'?206:200,at=status===206?start:0;
    res.writeHead(status,{...cors,'ETag':mode==='etag'?'"other"':'"fixture-v1"','Content-Length':data.bytes.length-at,'Content-Type':'application/octet-stream',...(status===206?{'Content-Range':`bytes ${mode==='range'?start+1:start}-${data.bytes.length-1}/${data.bytes.length}`}:{})});
    let position=at;
    const timer=setInterval(()=>{
      if(position>=data.bytes.length){clearInterval(timer);res.end();return;}
      const end=Math.min(position+32768,data.bytes.length);res.write(data.bytes.subarray(position,end));position=end;
    },35);
    res.on('close',()=>clearInterval(timer));
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const url=`http://127.0.0.1:${server.address().port}`;
  const catalog={id:manifest.id,title:'Дніпропетровська область',size:manifest.size,manifestUrl:url+'/__map-fixture/manifest.json'};
  await installMapFixture(page,url,catalog);
  return {requests,url,manifest:()=>manifest,setManifest:value=>{manifest={...manifest,...value};},setMode:value=>{mode=value;},close:()=>new Promise(resolve=>{server.closeAllConnections();server.close(resolve);})};
}
async function installMapFixture(page,origin,catalog){
  await page.addInitScript(({origin,catalog})=>{
    if(location.origin!==origin)return;
    // The production boot bundle writes this global, so set the fixture value
    // before startup and return it when the real downloader reads the catalog.
    Object.defineProperty(window,'MTOfflineMapCatalog',{get:()=>catalog?[catalog]:[],set(){}});
    if(!catalog?.manifestUrl)return;
    window.getOfflineMapDownloadUrl=async(mapId,version,{signal})=>{
      const response=await fetch('/__map-fixture/sign?'+new URLSearchParams({mapId,version}),{
        headers:{Authorization:'Bearer test-authorized-user'},credentials:'omit',cache:'no-store',redirect:'error',signal
      });
      if(!response.ok)throw new Error('Not authorized');
      return response.json();
    };
  },{origin,catalog});
}
async function open(page){
  await page.click('.tab-btn[data-tab="settings"]');
  if(await page.locator('#settingsHubBackBtn').isVisible())await page.locator('#settingsHubBackBtn').click();
  await page.locator('[data-settings-hub="maps"]').click();
  await page.locator('#settingsHubContent details').filter({has:page.locator('#openOfflineMapSettingsBtn')}).locator('summary').click();
  await page.locator('#openOfflineMapSettingsBtn').click();await expect(page.locator('#toolsOfflineDownloadCard')).toBeVisible();
}
const click=(page,action)=>page.locator(`#toolsOfflineDownloadCard [data-tools-action="offline-download-${action}"]`).click();
test('offline address detail: actual audited Dnipro Z15 tile renders house numbers and local streets at Z16–18',async({page,appEnv,context})=>{
  const p=await provider(page,appEnv,{addressDetail:true});
  try{
    await page.setViewportSize({width:390,height:844});await gotoApp(page,p.url);await open(page);
    await page.waitForFunction(()=>MTOfflineDownloader.snapshot().manifest!==null);
    await click(page,'start');await waitReady(page);await page.locator('[data-tools-action="open-offline-map"]').click();
    await page.waitForFunction(()=>MTToolsMapLibreAdapter.getMap().getSource('mt-offline'));
    await context.setOffline(true);
    for(const zoom of [16,17,18]){
      await page.evaluate(({zoom,center})=>MTToolsMapLibreAdapter.getMap().jumpTo({center,zoom}),{zoom,center:require('../tests/fixtures/dnipro-address-tile.json').viewCenter});
      await page.waitForFunction(()=>{
        const map=MTToolsMapLibreAdapter.getMap();return map.isStyleLoaded()&&map.queryRenderedFeatures({layers:['mt-offline-house-numbers']}).length>0&&map.queryRenderedFeatures({layers:['mt-offline-road-labels-local']}).length>0;
      },null,{timeout:30000}).catch(async error=>{
        console.log('ADDRESS_RENDER_DIAGNOSTIC',await page.evaluate(()=>{const m=MTToolsMapLibreAdapter.getMap();return{loaded:m.isStyleLoaded(),zoom:m.getZoom(),status:document.getElementById('toolsMapStatus').textContent,layers:m.getStyle().layers.map(l=>l.id),sourceAddresses:m.querySourceFeatures('mt-offline',{sourceLayer:'buildings'}).filter(f=>f.properties.addr_housenumber).length,renderedHouses:m.queryRenderedFeatures({layers:['mt-offline-house-numbers']}).length,renderedRoads:m.queryRenderedFeatures({layers:['mt-offline-road-labels-local']}).length};}));
        throw error;
      });
      const rendered=await page.evaluate(()=>{
        const m=MTToolsMapLibreAdapter.getMap();return{houses:m.queryRenderedFeatures({layers:['mt-offline-house-numbers']}).map(f=>f.properties),streets:m.queryRenderedFeatures({layers:['mt-offline-road-labels-local']}).map(f=>f.properties)};
      });
      expect(rendered.houses.every(p=>p.kind==='address'&&p.addr_housenumber)).toBe(true);
      expect(rendered.streets.every(p=>p['name:uk']||p.name||p['name:en'])).toBe(true);
      await expect(page.locator('#toolsOfflineMapCompactStatus')).toHaveCount(0);await expect(page.locator('#toolsOfflineDownloadCard')).toHaveCount(0);
      await page.locator('#toolsScreenRoot').screenshot({path:test.info().outputPath(`dnipro-real-addresses-z${zoom}.png`)});
    }
    await open(page);await expect(page.locator('#toolsOfflineDownloadCard')).toContainText('✅ Офлайн-карта готова');
    await expect(page.locator('#toolsOfflineDownloadCard')).toContainText('Версія: 2026-09-30');
  }finally{await p.close();}
});
async function waitReady(page){await page.waitForFunction(()=>MTOfflineDownloader.snapshot().phase==='ready'&&!MTOfflineDownloader.snapshot().busy,null,{timeout:30000});await expect(page.locator('#toolsOfflineDownloadCard')).toContainText('✅ Офлайн-карта готова');}
async function confirmDelete(page,action){
  await click(page,action);await page.locator('#modalRoot').getByRole('button',{name:'Видалити',exact:true}).click();
}
for(const width of [320,360,390])test(`offline-map ${width}px: stream, stop, reload, Range resume, offline MapLibre, delete`,async({page,context,appEnv})=>{
  const p=await provider(page,appEnv);
  try{
    await page.setViewportSize({width,height:844});const errors=await gotoApp(page,p.url);await waitServiceWorkerCacheReady(page);
    await page.evaluate(()=>{toolsNetworkPoints=[MTToolsCore.normalizeNetworkPoint({id:'offline-marker',name:'Офлайн-точка',type:'FOB',city:'Дніпро',lat:48.5,lng:34.5})];toolsSaveNetworkPoints();});await open(page);
    await expect(page.locator('#toolsOfflineDownloadCard')).toContainText('Дніпропетровська область');
    await page.waitForFunction(()=>MTOfflineDownloader.snapshot().manifest!==null);
    await click(page,'start');
    await page.waitForFunction(()=>MTOfflineMap.readJournal()?.downloadedBytes>0);
    await expect(page.locator('#toolsOfflineDownloadBytes')).toContainText('%');await click(page,'stop');
    await expect(page.locator('#toolsOfflineDownloadCard')).toContainText('Завантаження призупинено');
    const journal=await page.evaluate(()=>MTOfflineMap.readJournal());expect(journal.downloadedBytes).toBeGreaterThan(0);expect(journal.downloadedBytes).toBeLessThan(journal.totalSize);expect(journal.completed).toBe(false);
    const rawJournal=await page.evaluate(()=>localStorage.getItem(MTOfflineMap.JOURNAL_KEY));expect(rawJournal).not.toContain('X-Amz');expect(rawJournal).not.toContain('test-authorized-user');expect(journal.url).toBeUndefined();
    // Progress must not remount the map. A DOM sentinel survives chunks/stop.
    await page.evaluate(()=>document.getElementById('toolsOfflineSelectMap').dataset.sentinel='kept');
    await page.reload();await page.waitForFunction(()=>window.__mtAppInitDone===true);await open(page);
    await expect(page.locator('#toolsOfflineDownloadCard')).toContainText('Продовжити');
    const resume=await page.evaluate(()=>MTOfflineMap.readJournal());expect(resume.downloadedBytes).toBe(journal.downloadedBytes);
    await page.evaluate(()=>document.getElementById('toolsOfflineSelectMap').dataset.sentinel='kept');
    await click(page,'start');await waitReady(page);
    expect(p.requests.at(-1).range).toBe(`bytes=${resume.downloadedBytes}-`);expect(p.requests.at(-1).ifMatch).toBe('"fixture-v1"');
    expect(p.requests.at(-1).signature).not.toBe(p.requests[0].signature);
    expect(await page.locator('#toolsOfflineSelectMap').getAttribute('data-sentinel')).toBe('kept');
    const meta=await page.evaluate(()=>MTOfflineMap.readMeta());expect(meta.completed).toBe(true);expect(meta.sha256).toBe(p.manifest().sha256);
    await expect(page.locator('#toolsOfflineDownloadCard')).toContainText(`Версія: ${meta.version}`);
    await page.locator('#toolsOfflineDownloadCard').screenshot({path:test.info().outputPath(`offline-map-${width}.png`)});
    const cached=await page.evaluate(async()=>{const urls=(await Promise.all((await caches.keys()).map(async key=>(await (await caches.open(key)).keys()).map(r=>r.url)))).flat();return urls.filter(url=>new URL(url).pathname.endsWith('.pmtiles')||url.includes('X-Amz-Signature')||url.includes('/manifest.json')&&!url.endsWith(location.origin+'/manifest.json'));});expect(cached).toEqual([]);
    await context.setOffline(true);await page.reload();await page.waitForFunction(()=>window.__mtAppInitDone===true);await open(page);
    await page.locator('#toolsOfflineDownloadCard [data-tools-action="open-offline-map"]').click();
    await page.waitForFunction(()=>window.MTToolsMapLibreAdapter?.getMap()?.getStyle()?.sources?.['mt-offline']?.url?.startsWith('pmtiles://'));
    await page.waitForFunction(()=>MTToolsMapLibreAdapter.getMap().getStyle()?.sources?.['mt-objects']?.data?.features?.some(f=>f.properties.label==='Офлайн-точка'),null,{timeout:15000});
    expect(await page.evaluate(()=>MTToolsMapLibreAdapter.getMap().getMaxZoom())).toBe(18);
    await page.evaluate(()=>MTToolsMapLibreAdapter.getMap().jumpTo({center:[34.5,48.5],zoom:19}));
    await page.waitForFunction(()=>MTToolsMapLibreAdapter.getMap().getZoom()===18);
    await expect(page.locator('.maplibregl-ctrl-attrib')).toContainText('OpenStreetMap');
    await expect(page.locator('#toolsOfflineDownloadCard')).toHaveCount(0);
    await expect(page.locator('#toolsOfflineMapCompactStatus')).toHaveCount(0);
    await page.locator('#toolsScreenRoot').screenshot({path:test.info().outputPath(`offline-map-no-install-status-${width}.png`)});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await open(page);
    const buttonHeights=await page.locator('#toolsOfflineDownloadCard .btn').evaluateAll(buttons=>buttons.map(b=>b.getBoundingClientRect().height));expect(buttonHeights.every(h=>h>=44)).toBe(true);
    await confirmDelete(page,'delete');await expect(page.locator('#toolsOfflineDownloadCard')).not.toContainText('✅ Офлайн-карта готова');
    expect(await page.evaluate(async()=>{const dir=await (await navigator.storage.getDirectory()).getDirectoryHandle(MTOfflineMap.DIRECTORY);return {files:Array.fromAsync?await Array.fromAsync(dir.keys()):await (async()=>{const files=[];for await(const name of dir.keys())files.push(name);return files;})(),meta:MTOfflineMap.readMeta(),journal:MTOfflineMap.readJournal()};})).toEqual({files:[],meta:null,journal:null});
    expect(errors).toEqual([]);
  }finally{await p.close();}
});
test('offline-map: interrupted page reload resumes only the last flushed checkpoint, not a crash tail',async({page,appEnv})=>{
  const p=await provider(page,appEnv);
  try{
    await gotoApp(page,p.url);await open(page);await click(page,'start');await page.waitForFunction(()=>MTOfflineMap.readJournal()?.downloadedBytes>0);
    await page.reload();await page.waitForFunction(()=>window.__mtAppInitDone===true);await open(page);
    const checkpoint=await page.evaluate(async()=>{
      const j=MTOfflineMap.readJournal(),dir=await (await navigator.storage.getDirectory()).getDirectoryHandle(MTOfflineMap.DIRECTORY),file=await dir.getFileHandle(j.targetSlot);
      const writable=await file.createWritable({keepExistingData:true});await writable.write({type:'write',position:j.downloadedBytes,data:new Uint8Array(17).fill(123)});await writable.close();return j.downloadedBytes;
    });
    await click(page,'start');await waitReady(page);expect(p.requests.at(-1).range).toBe(`bytes=${checkpoint}-`);
    expect(await page.evaluate(()=>MTOfflineMap.readMeta().sha256)).toBe(p.manifest().sha256);
  }finally{await p.close();}
});
test('offline-map: failed update preserves active slot; success switches A/B and deletes old; manual import survives',async({page,appEnv})=>{
  const p=await provider(page,appEnv);
  try{
    await gotoApp(page,p.url);await open(page);await click(page,'start');await waitReady(page);
    const old=await page.evaluate(()=>MTOfflineMap.readMeta());
    p.setManifest({version:'2026-10-01',sha256:'a'.repeat(64)});await click(page,'start');
    await expect(page.locator('#toolsOfflineDownloadCard')).toContainText('Не вдалося перевірити офлайн-карту',{timeout:30000});
    expect(await page.evaluate(()=>MTOfflineMap.readMeta())).toEqual(old);
    await confirmDelete(page,'discard');p.setManifest({sha256:old.sha256});await click(page,'start');await waitReady(page);
    const updated=await page.evaluate(()=>MTOfflineMap.readMeta());expect(updated.activeSlot).not.toBe(old.activeSlot);expect(updated.version).toBe('2026-10-01');
    expect(await page.evaluate(async name=>{const dir=await (await navigator.storage.getDirectory()).getDirectoryHandle(MTOfflineMap.DIRECTORY);try{await dir.getFileHandle(name);return true;}catch(_e){return false;}},old.activeSlot)).toBe(false);
    // Existing import owner/API installs the same valid local PMTiles file.
    const imported=await page.evaluate(async()=>{await MTMapAssets.loadPmtiles();const {file}=await MTOfflineMap.installed();return MTOfflineMap.install(file,null,{areaId:'legacy-area'});});expect(imported.areaId).toBe('legacy-area');
  }finally{await p.close();}
});
test('offline-map: unsafe resume responses never append; missing network preserves partial',async({page,context,appEnv})=>{
  const p=await provider(page,appEnv);
  try{
    await gotoApp(page,p.url);await open(page);await click(page,'start');await page.waitForFunction(()=>MTOfflineMap.readJournal()?.downloadedBytes>0);await click(page,'stop');
    await page.waitForFunction(()=>!MTOfflineDownloader.snapshot().busy);
    const start=await page.evaluate(()=>MTOfflineMap.readJournal().downloadedBytes);
    for(const mode of ['200','range','etag']){
      p.setMode(mode);await click(page,'start');await page.waitForFunction(()=>!MTOfflineDownloader.snapshot().busy);
      expect(await page.evaluate(()=>MTOfflineMap.readJournal().downloadedBytes)).toBe(start);expect(await page.evaluate(()=>MTOfflineMap.readMeta())).toBe(null);
    }
    p.setMode('normal');await click(page,'start');await page.waitForFunction(value=>MTOfflineMap.readJournal()?.downloadedBytes>value,start);await context.setOffline(true);
    await expect(page.locator('#toolsOfflineDownloadCard')).toContainText('Завантаження призупинено',{timeout:30000});
    expect(await page.evaluate(()=>MTOfflineMap.readJournal().downloadedBytes)).toBeGreaterThan(start);
  }finally{await p.close();}
});
test('offline-map: unconfigured hosting is honest and download is disabled',async({page,appEnv})=>{
  await installMapFixture(page,appEnv.url,{id:'dnipro-oblast',title:'Дніпропетровська область',size:114207260,manifestUrl:''});
  await gotoApp(page,appEnv.url);await open(page);await expect(page.locator('#toolsOfflineDownloadCard')).toContainText('Завантаження ще не налаштовано');await expect(page.locator('[data-tools-action="offline-download-start"]')).toBeDisabled();
});
test('offline-map: expired signed GET renews with fresh signature and same Range; repeated 403 pauses, never broken',async({page,appEnv})=>{
  const p=await provider(page,appEnv);
  try{
    expect((await fetch(p.url+'/__map-fixture/sign?mapId=dnipro-oblast&version=2026-09-30')).status).toBe(401);
    expect((await fetch(p.url+'/__map-fixture/fixture.pmtiles')).status).toBe(403);
    await gotoApp(page,p.url);await open(page);await click(page,'start');await page.waitForFunction(()=>MTOfflineMap.readJournal()?.downloadedBytes>0);await click(page,'stop');await page.waitForFunction(()=>!MTOfflineDownloader.snapshot().busy);
    const checkpoint=await page.evaluate(()=>MTOfflineMap.readJournal().downloadedBytes);
    p.setMode('403');const before=p.requests.length;await click(page,'start');await page.waitForFunction(()=>!MTOfflineDownloader.snapshot().busy);
    expect(p.requests.length-before).toBe(2);expect(await page.evaluate(()=>MTOfflineMap.readJournal().broken)).toBe(false);expect(await page.evaluate(()=>MTOfflineMap.readJournal().downloadedBytes)).toBe(checkpoint);
    p.setMode('expired');await click(page,'start');await waitReady(page);
    const [expired,fresh]=p.requests.slice(-2);expect(expired.range).toBe(`bytes=${checkpoint}-`);expect(fresh.range).toBe(expired.range);expect(fresh.ifMatch).toBe('"fixture-v1"');expect(fresh.signature).not.toBe(expired.signature);
    expect(await page.evaluate(()=>MTOfflineMap.readMeta().sha256)).toBe(p.manifest().sha256);
  }finally{await p.close();}
});
test('offline-map: near-expiry fetch failure renews once; second failure pauses safely',async({page,appEnv})=>{
  const p=await provider(page,appEnv);
  try{
    await gotoApp(page,p.url);await open(page);await click(page,'start');await page.waitForFunction(()=>MTOfflineMap.readJournal()?.downloadedBytes>0);await click(page,'stop');await page.waitForFunction(()=>!MTOfflineDownloader.snapshot().busy);
    const checkpoint=await page.evaluate(()=>MTOfflineMap.readJournal().downloadedBytes);
    p.setMode('network-failure');const before=p.requests.length;await click(page,'start');await page.waitForFunction(()=>!MTOfflineDownloader.snapshot().busy);
    expect(p.requests.length-before).toBe(2);expect(await page.evaluate(()=>MTOfflineMap.readJournal().broken)).toBe(false);expect(await page.evaluate(()=>MTOfflineMap.readJournal().downloadedBytes)).toBe(checkpoint);
    p.setMode('network-expired');await click(page,'start');await waitReady(page);
    const [expired,fresh]=p.requests.slice(-2);expect(expired.range).toBe(`bytes=${checkpoint}-`);expect(fresh.range).toBe(expired.range);expect(fresh.ifMatch).toBe('"fixture-v1"');expect(fresh.signature).not.toBe(expired.signature);
  }finally{await p.close();}
});

test('cold offline start opens downloaded vector map without warmed HTTP cache',async({page,context,appEnv})=>{
  await page.setViewportSize({width:390,height:844});
  const data=fixture({addressDetail:true});
  const initialSession=await context.newCDPSession(page);
  await initialSession.send('Network.enable');
  await initialSession.send('Network.setCacheDisabled',{cacheDisabled:true});
  // Verify install-time cache before any app code can lazily fetch the modules.
  require('node:fs').writeFileSync(require('node:path').join(appEnv.dir,'cache-bootstrap.html'),'<!doctype html><title>Cache bootstrap</title>');
  await page.goto(appEnv.url+'/cache-bootstrap.html');
  await page.evaluate(async()=>{await navigator.serviceWorker.register('./sw.js');await navigator.serviceWorker.ready;});
  expect(await page.evaluate(async()=>{
    const files=['./js/map-marker-renderer.js','./js/offline-map-download-core.js'];
    return (await Promise.all(files.map(async file=>(await caches.match(file))?null:file))).filter(Boolean);
  })).toEqual([]);
  await gotoApp(page,appEnv.url);
  await waitServiceWorkerCacheReady(page);
  await page.evaluate(async encoded=>{
    const bytes=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
    await MTMapAssets.loadPmtiles();
    await MTOfflineMap.install(new File([Uint8Array.from(bytes)],'test.pmtiles'),null,{areaId:'test-dnipro'});
    toolsNetworkPoints=[MTToolsCore.normalizeNetworkPoint({id:'cold-map-point',name:'Тестова точка',type:'FOB',city:'Дніпро',lat:48.45,lng:34.98})];
    toolsSaveNetworkPoints();
  },data.bytes.toString('base64'));
  // Do not open either map screen before switching off the network.
  await context.setOffline(true);
  await page.close();
  const cold=await context.newPage();
  await cold.setViewportSize({width:390,height:844});
  const session=await context.newCDPSession(cold);
  await session.send('Network.enable');
  await session.send('Network.setCacheDisabled',{cacheDisabled:true});
  // A new CDP session can reset the renderer's online flag while requests
  // remain blocked by the context. Verify both signals before opening the map.
  await session.send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
  await cold.goto(appEnv.url+'/index.html',{waitUntil:'domcontentloaded'});
  await cold.waitForFunction(()=>window.__mtAppInitDone===true,null,{timeout:15000});
  expect(await cold.evaluate(()=>navigator.onLine)).toBe(false);
  await cold.evaluate(()=>{MTOfflineMap.setMode('offline');});
  await cold.click('.tab-btn[data-tab="tools"]');
  await cold.locator('[data-tools-view="map"]').click({timeout:4500});
  try{
    await cold.waitForFunction(()=>window.MTToolsMapLibreAdapter?.getMap()?.getSource('mt-offline'),null,{timeout:6500});
  }catch(error){
    console.log('COLD_OFFLINE_MAP:',await cold.locator('#toolsMapStatus').textContent());
    throw error;
  }
  await cold.evaluate(center=>MTToolsMapLibreAdapter.getMap().jumpTo({center,zoom:17}),require('../tests/fixtures/dnipro-address-tile.json').viewCenter);
  await cold.waitForFunction(()=>{
    const map=MTToolsMapLibreAdapter.getMap();
    return map.isStyleLoaded()&&map.queryRenderedFeatures({layers:['mt-offline-house-numbers']}).length>0&&map.queryRenderedFeatures({layers:['mt-offline-road-labels-local']}).length>0;
  },null,{timeout:15000});
  await cold.waitForFunction(()=>MTToolsMapLibreAdapter.getMap().getStyle().sources['mt-objects']?.data?.features?.some(f=>f.properties.label==='Тестова точка'));
});
