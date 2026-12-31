const CACHE_NAME = 'maister-treker-v9128-runtime-9302';
const CORE_ASSETS = [
  './',
  './js/dispatcher-report-projection.mjs',
  './mcp/src/ask/work-events.js',
  './mcp/src/ask/work-reconciliation.js',
  './mcp/src/ask/physical-consumption.js',
  './mcp/src/gas/mappers.js',
  './js/backup-writer.js',
  './js/offline-map-download-worker.js',
  './index.html',
  './js/ticket-voice.js',
  './lnet-card.html',
  './dogovor-secure.html',
  './d.html',
  './d.js',
  './dogovor-secure.js',
  './styles.css',
  './qrcode.js',
  './vendor/leaflet/leaflet.css',
  './vendor/leaflet/leaflet.js',
  './vendor/leaflet/images/layers.png',
  './vendor/leaflet/images/layers-2x.png',
  './vendor/leaflet/images/marker-icon.png',
  './vendor/leaflet/images/marker-icon-2x.png',
  './vendor/leaflet/images/marker-shadow.png',
  './vendor/maplibre/maplibre-gl.css',
  './vendor/maplibre/maplibre-gl.mjs',
  './vendor/maplibre/maplibre-gl-shared.mjs',
  './vendor/maplibre/maplibre-gl-worker.mjs',
  './vendor/maplibre/LICENSE.txt',
  './vendor/pmtiles/pmtiles.js',
  './vendor/pmtiles/LICENSE.txt',
  './js/tools-map-maplibre.js',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './assets/logo-tab-sprite.png',
  './js/map-marker-renderer.js',
  './js/offline-map-download-core.js',
  './js/offline-map-sha256.js',
  './js/core-utils.js',
  './js/early-biometric.js',
  './js/dispatcher-telemetry.js',
  './js/dispatcher-report-core.js',
  './js/dispatcher-report-client.js',
  './js/boot-111c4ca61e5b4808.js',
  './js/boot-454aeffcb28e1aba.js',
  './js/tickets-render.js',
  './js/tickets-compact-view.js',
  './js/boot-00eb82725a04f1f9.js',
  './js/app-lock-core.js',
  './js/single-writer-lock.js',
  './app.js',
  './js/runtime-guard.js',
  './js/ui-orchestration.js',
  './js/storage-orchestration.js',
  './js/boot-dece7a3ec77bea0c.js',
  './js/share-domain.js',
  './js/boot-88ef4bed8ab61a9f.js',
  './js/ticket-address-domain.js',
  './js/ticket-profile-editor.js',
  './js/boot-340de6a5ad92eebb.js',
  './js/security-hardening.js',
  './js/security-lock.js',
  './js/security-qr.js',
  './js/security-telegram.js',
  './js/security-runtime-v65-9.js',
  './js/telegram-backup-reliability-v65-13.js',
  './js/security-dom-final-v65-18.js',
  './js/backup-blocks.js',
  './js/backup-system.js',
  './js/monthly-drive-backup.js',
  './js/restore-from-sheets.js',
  './js/security-audit-fixes-v65-18-9.js',
  './js/boot-42acc0a61e15dbae.js',
  './js/boot-b5c4c0b4552e2e78.js'
];

/* Мінімум, без якого неможливо навіть ПРОВЕСТИ перевірку повноти (нижче):
   якщо ці файли не прекешувалися, index.html не зчитати зі свіжого кешу.
   Повний же набір «без чого index.html не здатен запустити застосунок
   офлайн» виводиться автоматично з самого index.html — div MT_BOOT_RUNTIME.
   Якщо будь-який із цих файлів недоступний — інсталяція нового кешу МАЄ
   зірватися: тоді браузер лишиться на старому, повному й робочому наборі
   (best-effort кеш із дірками гірший за відсутність оновлення). Решту
   активів добираємо окремо. */
const CRITICAL_CORE_ASSETS=['./','./index.html','./app.js','./styles.css','./manifest.json'];
// A release advertised as offline-capable must cache the complete map runtime,
// including static module imports and the download worker's importScripts.
const MAP_RUNTIME_ASSETS=[
  './vendor/leaflet/leaflet.css','./vendor/leaflet/leaflet.js',
  './vendor/maplibre/maplibre-gl.css','./vendor/maplibre/maplibre-gl.mjs',
  './vendor/maplibre/maplibre-gl-shared.mjs','./vendor/maplibre/maplibre-gl-worker.mjs',
  './vendor/pmtiles/pmtiles.js','./js/tools-map-maplibre.js','./js/map-marker-renderer.js',
  './js/offline-map-download-worker.js','./js/offline-map-download-core.js','./js/offline-map-sha256.js'
];

// MTB2 export needs its dedicated worker when file handles lack createWritable().
// Local reports and dispatcher DTOs import the projection and its full module tree.
// These entry points are loaded on demand and are invisible to the HTML scanner.
const REQUIRED_DYNAMIC_ASSETS=[
  './js/backup-writer.js',
  './js/dispatcher-report-projection.mjs',
  './mcp/src/ask/work-events.js',
  './mcp/src/ask/work-reconciliation.js',
  './mcp/src/ask/physical-consumption.js',
  './mcp/src/gas/mappers.js'
];

// The complete install gate combines the HTML shell, maps and critical lazy code.
// Other precached assets (e.g. QR sharing) remain best effort.
function mtNormalizeBootAsset(url){
  // Зовнішні (CDN/протокольні) URL не прекешируються і не можуть бути у кеші —
  // вони не роблять install неатомарним і перевірку не блокують.
  if(/^(?:[a-z][a-z0-9+.\-]*:)?\/\//i.test(url))return null;
  if(url.startsWith('/'))return url; // кореневий шлях того ж origin
  return url.startsWith('./')?url:'./'+url;
}
function mtBootAssetsFromIndex(html){
  const assets=new Set(['./','./index.html','./manifest.json']);
  for(const match of html.matchAll(/<script\b[^>]*?\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi)){
    const asset=mtNormalizeBootAsset(match[1]||match[2]||match[3]);
    if(asset)assets.add(asset);
  }
  for(const tag of html.matchAll(/<link\b[^>]*>/gi)){
    if(!/\brel\s*=\s*(?:"[^"]*stylesheet[^"]*"|'[^']*stylesheet[^']*'|[^"'>\s]*stylesheet)/i.test(tag[0]))continue;
    const href=tag[0].match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i);
    const asset=href&&mtNormalizeBootAsset(href[1]||href[2]||href[3]);
    if(asset)assets.add(asset);
  }
  return [...assets];
}
async function mtAssertBootRuntimeComplete(cache){
  const pageResponse=await cache.match('./index.html',{ignoreSearch:true});
  if(!pageResponse)throw new Error('MT_BOOT_RUNTIME_INCOMPLETE: ./index.html');
  const html=await pageResponse.text();
  const required=new Set([...mtBootAssetsFromIndex(html),...MAP_RUNTIME_ASSETS,...REQUIRED_DYNAMIC_ASSETS]);
  const missing=[];
  for(const asset of new Set([...required,...CORE_ASSETS])){
    const hit=await cache.match(asset,{ignoreSearch:true});
    if(hit&&MT_INSTALL_INTEGRITY[asset]&&mtValidType(asset,hit))continue;
    if(required.has(asset))missing.push(asset);
    else if(hit)await cache.delete(asset);
  }
  if(missing.length)throw new Error('MT_BOOT_RUNTIME_INCOMPLETE: '+missing.join(', '));
}

// Generated by scripts/build-startup.cjs. Only used during installation.
const MT_INSTALL_INTEGRITY = {
  "./": "sha256-mWjpZjDEbGnP7Egm9720avJ7cN9AHEFsYE6xKxcwVNk=",
  "./js/dispatcher-report-projection.mjs": "sha256-ym7lodpYYhZdi5NucEO3DZP9nsPGpQl3xmDS4jEfZ7g=",
  "./mcp/src/ask/work-events.js": "sha256-6rSc80NQh9JOi56Uev0QE+Bs2qjXMEVSZntggW05gnY=",
  "./mcp/src/ask/work-reconciliation.js": "sha256-TqGpQNmnP08WkZZ1LRv+LoWVIuo1jGwBC0hvEY9MjuQ=",
  "./mcp/src/ask/physical-consumption.js": "sha256-8HkWRvNgkMRe4T34rwHtjll+yWSuSePY28t5DWmEd5A=",
  "./mcp/src/gas/mappers.js": "sha256-fbdArLrks/CEcbyMbUgxcP7R/+FlkB4U4hcCZjiSgI8=",
  "./js/backup-writer.js": "sha256-JiOUtcYk91runYy+5ZwvO58bcsJTRgO4JxGLVERxvdI=",
  "./js/offline-map-download-worker.js": "sha256-rutNtickZN01xrLVQMZ/ZZt4tXauddEmxbDN+Q8J9No=",
  "./index.html": "sha256-mWjpZjDEbGnP7Egm9720avJ7cN9AHEFsYE6xKxcwVNk=",
  "./js/ticket-voice.js": "sha256-nUyXnvCO8UjqTzmQk7W76dgdYG98jI7E3UAIPZk0lQc=",
  "./lnet-card.html": "sha256-HMcZrTGqBZukL30/ALuP2haetzJMq2xEJ8d2lFuZ660=",
  "./dogovor-secure.html": "sha256-pPa6ZSHJgFcoxIcthDU9+6htOuKEfcsLx5ltEycIbS8=",
  "./d.html": "sha256-FjACn4+9RRPmfaNgSmBeuuFy+aY2I5j7kO5mbp34Df8=",
  "./d.js": "sha256-YRzEdy8QCg+JQ8leKySC4w85fCVU+oBNNM7SZPfyPs8=",
  "./dogovor-secure.js": "sha256-bExD23lLqcXKddCkyj3tXFuOIVZAEVcEPfBBydiIKSw=",
  "./styles.css": "sha256-Ad8INU+jTYphPDAcZffHmMH61vZbhRLzQhNaJ6SdqRU=",
  "./qrcode.js": "sha256-4ttYe3aIk63jfe0U6Fq7k5lacX2sMFkPw/MAwSkWqBY=",
  "./vendor/leaflet/leaflet.css": "sha256-M3v8pcq9A7OYFbJwD+vis7ft9VkhxZzUn4jssyghIwM=",
  "./vendor/leaflet/leaflet.js": "sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=",
  "./vendor/leaflet/images/layers.png": "sha256-Hbvp0CjikvNvy6j4s6KNXokydU/CIVuaxp5M3s9RB8Y=",
  "./vendor/leaflet/images/layers-2x.png": "sha256-Bm2sqFDY/77wB68AsG6sABVyje4nnFHzy2xxbffELt8=",
  "./vendor/leaflet/images/marker-icon.png": "sha256-V0w6XMqF9BFAhbaEFZbWLwDXyJLHsD8oy/owHesdxDc=",
  "./vendor/leaflet/images/marker-icon-2x.png": "sha256-ABecTB7oMNOhCEEq4NKU9Vd2z+sIXGASmjmqb8SuJSg=",
  "./vendor/leaflet/images/marker-shadow.png": "sha256-Jk9cZAM58ELdcpBiz8BMF/jqDymIK1OOOEjtjxDttNo=",
  "./vendor/maplibre/maplibre-gl.css": "sha256-ji27qzEtxXZW+7dun6UwjHXJ18e6WAin1VvNtkzIE/o=",
  "./vendor/maplibre/maplibre-gl.mjs": "sha256-bTVVVxizOEPYSvEmDnDfe4ydI9rwrKLuMCl9I39vDlU=",
  "./vendor/maplibre/maplibre-gl-shared.mjs": "sha256-ZOJP1xoo9ZeJHIubXq2WI67g4gwP+efo4/2bOUnFJAc=",
  "./vendor/maplibre/maplibre-gl-worker.mjs": "sha256-dCzlz6yetxAV4Ik+MbfCvP/cbkvRhgB6UOtyHWkxl7U=",
  "./vendor/maplibre/LICENSE.txt": "sha256-7l/AWgZ36vaWAdLH2w2ezWzCfDq8HQczvJ7TRwfPjvI=",
  "./vendor/pmtiles/pmtiles.js": "sha256-yvmBvEb2Mn7n5l1dyWTYnTimn2DtyivUxciQwhtVTGw=",
  "./vendor/pmtiles/LICENSE.txt": "sha256-A3HDjzOINff8E+1xF289khROIsi3NqMcztV62762R7M=",
  "./js/tools-map-maplibre.js": "sha256-EZn6t7V5yUrVKK5oZip3U/Ln2/rfoDC1PZXhC5UIIvA=",
  "./manifest.json": "sha256-WLQyB808f17/df/QNMsWabLS0dvqZtt0Ngt+K4dCeFw=",
  "./icon-192.png": "sha256-h4qKbYRL5ovK1QTCqAPP223snLN8Ua/pWFj43SnM1Rg=",
  "./icon-512.png": "sha256-xECODsFglr8ZXcNOQq7fEsxsVCqbh+/ommD1mj9MAcI=",
  "./assets/logo-tab-sprite.png": "sha256-cy7ipFrzBIA5rcqU7T/vTXlavs9rToflwgCsr56HaBE=",
  "./js/map-marker-renderer.js": "sha256-KCB/IbnDI6sTbvjfs77JtePoZol5OW/Fpnav1LZfKZs=",
  "./js/offline-map-download-core.js": "sha256-Y8CuyoTeLa56yPtsSpnK7M+sF0pZ3SbgpgvmdTzMhys=",
  "./js/offline-map-sha256.js": "sha256-/9KAW3T2BaL05hSRLh2Q3uav8+mFuypMFKcuqbgsAC0=",
  "./js/core-utils.js": "sha256-b+kFrAgNxviUu4OL3WXyNJ7zcfBdOZJIu/3OWkSSWug=",
  "./js/early-biometric.js": "sha256-T7C8kcBCSu4lTgcnZbCOcfiCIuL1tyvabbOd1Ga43+A=",
  "./js/dispatcher-telemetry.js": "sha256-YC0q4gU/Fp6PGSpMuulXUGT0Fi82tIichldRls6L/mY=",
  "./js/dispatcher-report-core.js": "sha256-jTXaLdiU1VJYl+TTbGYVJLkNKgWD34SbkanFR87xlvI=",
  "./js/dispatcher-report-client.js": "sha256-27PE+TQ8T0mGJh6Tos4aWen28uVPsIRwSE+wWd57zQg=",
  "./js/boot-111c4ca61e5b4808.js": "sha256-ERxMph5bSAgPI1BsgRRGU+lZm5j2imsroNJs4ptmFI4=",
  "./js/boot-454aeffcb28e1aba.js": "sha256-RUrv/LKOGro15npiiikua0MyhN7dmt3c8rnLTiMGTMw=",
  "./js/tickets-render.js": "sha256-TKFOzMUwVSRInGSrrxqpWZHkzv8lmllBwUPiJcMYu3w=",
  "./js/tickets-compact-view.js": "sha256-Ezrxsc35Lh77rMiTndFDeal1CzZ+qe0totJPkKYWyAk=",
  "./js/boot-00eb82725a04f1f9.js": "sha256-AOuCcloE8fnIocfThthDqN7gHC+Vi9CdA4PNZ/fte9w=",
  "./js/app-lock-core.js": "sha256-BBArH1JddPQigLldZopqH/GVggEEZsN+duF1ceqNvuM=",
  "./js/single-writer-lock.js": "sha256-QvAU/x9GIYYZv3cgxX8qRl5zQKMN/Zd8ojulncaluIA=",
  "./app.js": "sha256-74WXJ/aDCMzOh+mAn72NuS3NObDFNbIBZzoNs6qIBhs=",
  "./js/runtime-guard.js": "sha256-CmmW2fKWDiluBGcRyTvf0rC7lSkFcydOoxkbCzlTTYI=",
  "./js/ui-orchestration.js": "sha256-nr4p6LSSGegCZr4vyFYfkrt6i/nr49F23/9/+q+khoA=",
  "./js/storage-orchestration.js": "sha256-jAEM58KzFtymXBRgWBM46boyjxBOHkKHqVDCORY4bIk=",
  "./js/boot-dece7a3ec77bea0c.js": "sha256-3s56Psd76gydWUwc1N88ZwjCEkmAUqmTYBLpzNI8GgY=",
  "./js/share-domain.js": "sha256-ueiTWt8h23K8Mz+4vnhhmtHNBbIhF/03wlwi/Qdkk0c=",
  "./js/boot-88ef4bed8ab61a9f.js": "sha256-iO9L7Yq2Gp8FFyaLa2p0Qo5SNv2Iw2fNu7xWoM7IdJQ=",
  "./js/ticket-address-domain.js": "sha256-nTsDLoWkvqifOGEHptSwf76rKt2jAr1rqX9hmpaGAjk=",
  "./js/ticket-profile-editor.js": "sha256-VEYAJHhLbCt7nUCJBbw53wUOnJg9lvqOUFu5kakNXSc=",
  "./js/boot-340de6a5ad92eebb.js": "sha256-NA3mpa2S7rs5w6XO3JhjwIWDpkeC3e6DUkMZ3kM6gHg=",
  "./js/security-hardening.js": "sha256-Z0F5fsJsHWd0w/uiiLHbRpNDPUeZI33Ug2cfrI1hCyg=",
  "./js/security-lock.js": "sha256-T49jFhDFtXedmPGEaDu5Nd0HF513yNPXH/zRs9hwwEw=",
  "./js/security-qr.js": "sha256-q8IEVeS3mAVCXOGE2Vt03JsdcvHaE8XM6xgR+nq0Glo=",
  "./js/security-telegram.js": "sha256-xr1PuhBMmqqUfW2CHuPPDYWnTluOCpQRhbBxNuPXGug=",
  "./js/security-runtime-v65-9.js": "sha256-W1ZbTNmUN41L/BS8iXQ3EK+O9Yj+F/JlluwjWt18ltk=",
  "./js/telegram-backup-reliability-v65-13.js": "sha256-fjnn0P64tUA3cjEwTC+/8USHCIsCpMvRsU31XqTOzfU=",
  "./js/security-dom-final-v65-18.js": "sha256-eyTgNMUcFrM7385ajzxstP83cLTUNshp+AV3O6sdRiA=",
  "./js/backup-blocks.js": "sha256-aydvgm7+Lg5u3pXiNyRHq1gqK94ZEQrUXWYFSfn7BlY=",
  "./js/backup-system.js": "sha256-YaM62nu39BppiFF8KXBOQI5EX5IySxoUCK/17NpG4sA=",
  "./js/monthly-drive-backup.js": "sha256-V5GWfw7iAVlyKKkBn8BhYxHppa82D1/6vJNy9aRsBxE=",
  "./js/restore-from-sheets.js": "sha256-+Ud53T2ii5fnYLSGqBM31cSKn0XZ+GHvqvQ8zms9uE0=",
  "./js/security-audit-fixes-v65-18-9.js": "sha256-Hb/mhjYxOIjU5wPr3zd7QKSNOxERjIaahWpERMM4wwE=",
  "./js/boot-42acc0a61e15dbae.js": "sha256-QqzAph4V267LeEKwxJsTLrOvACr3gDnsZA5+llW+8lU=",
  "./js/boot-b5c4c0b4552e2e78.js": "sha256-tcTAtFUuLnhJi9sc7T+2o0hLprcpIWvw5TsCVyg16aY="
};
function mtValidType(asset,response){
  const type=(response.headers.get('content-type')||'').split(';')[0].trim().toLowerCase();
  if(response.status!==200||response.redirected)return false;
  if(/\.m?js$/.test(asset))return /^(text|application)\/(java|ecma)script$/.test(type);
  if(asset.endsWith('.css'))return type==='text/css';
  if(asset.endsWith('.json'))return ['application/json','application/manifest+json'].includes(type);
  if(asset.endsWith('.png'))return type==='image/png';
  if(asset.endsWith('.txt'))return type==='text/plain';
  return type==='text/html';
}
function mtInstallRequest(asset){
  return new Request(asset,{cache:'reload',integrity:MT_INSTALL_INTEGRITY[asset]||''});
}
function cacheCoreAssets(cache){
  const requests=CORE_ASSETS.map((asset)=>mtInstallRequest(asset));
  return cache.addAll(requests).catch(async(firstError)=>{
    // Друга спроба тим самим шляхом: ловить короткі мережеві збої.
    try{ await cache.addAll(requests); return; }
    catch(_retryError){
      // І все ще не вийшло: критичне — обов'язково; решту — що вдалося.
      for(const asset of CRITICAL_CORE_ASSETS){ await cache.add(mtInstallRequest(asset)); }
      const misses=[];
      for(const asset of CORE_ASSETS){
        if(CRITICAL_CORE_ASSETS.indexOf(asset)>=0) continue;
        try{ await cache.add(mtInstallRequest(asset)); }
        catch(_assetError){ misses.push(asset); }
      }
      if(misses.length) console.warn('Попереднє кешування пропущено (добереме фоном):',misses.join(', '));
      void firstError;
    }
  });
}

self.addEventListener('install', (e) => {
  e.waitUntil((async()=>{
    const cache=await caches.open(CACHE_NAME);
    try{
      await cacheCoreAssets(cache);
      // Атомарність активації: skipWaiting() лише після ДОКАЗАНОЇ повноти
      // обов'язкового boot runtime у НОВОМУ кеші. Хоч один відсутній
      // обов'язковий файл → install провалюється: новий SW не стає активним,
      // старий повний кеш не чіпається, поточна версія працює офлайн далі.
      await mtAssertBootRuntimeComplete(cache);
    }catch(bootError){
      // Недобудований кеш прибираємо: глобальний caches.match не зможе
      // змішати його файли з активними, і сміття не накопичується.
      // Старий активний кеш (інший CACHE_NAME) це не торкається.
      await caches.delete(CACHE_NAME).catch(()=>{});
      throw bootError;
    }
    // Installed clients may predate all update guards. Let the browser
    // drain them before activation, including other tabs and installed PWAs.
    if(!self.registration?.active)await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async()=>{
    const keys = await caches.keys();
    const stale=keys.filter((k) => k.startsWith('maister-treker-') && k !== CACHE_NAME);
    await Promise.all(stale.map((k) => caches.delete(k)));
    await self.clients.claim();
    const clients = await self.clients.matchAll({type:'window', includeUncontrolled:true});
    // upgrade:true — то було оновлення наявного встановлення, а не перший
    // запуск; сторінка використовує це для делікатної підказки перезавантаження.
    clients.forEach((client)=>client.postMessage({type:'MT_SW_ACTIVATED', cacheName:CACHE_NAME, upgrade:stale.length>0}));
  })());
});

/* ── Цілісність релізу (завершення аудиту P1) ─────────────────────────────────
   Активний CACHE_NAME — незмінний (immutable) набір. Фоновий fetch НЕ ПІДМІНЯЄ
   вже кешовані JS/CSS/HTML: пофайлова заміна створювала «франкенкеш» — свіжий
   app.js поруч зі старим tickets-domain.js усередині того самого кешу — і
   наступне завантаження збирало файли з різних релізів одразу. Тому:
     • є запис у кеші → віддаємо його, мережу для заміни не деремо взагалі;
     • запису немає («дірка» після збійного встановлення) → дістаємо з мережі й
       ДОДАЄМО у кеш — це латка, а не підміна; офлайн так і залишається робочим;
     • новий набір активується ЛИШЕ новою версією Service Worker з новим
       CACHE_NAME (install → activate), а старі кеші зникають атомарно в
       activate. Мішати версії всередині одного кешу фізично ніде. */
async function cacheShellGap(request,response){
  try{
    const cache=await caches.open(CACHE_NAME);
    if(await cache.match(request,{ignoreSearch:true}))return; // запис уже є — не чіпаємо
    await cache.put(request,response.clone());
  }catch(_putError){/* офлайн чи переповнене сховище — дірку латаємо наступного візиту */}
}

// Never search another release's cache (including a half-built install).
function mtRuntimeMatch(request){
  // One CacheStorage operation per asset, scoped to this release.
  return caches.match(request,{cacheName:CACHE_NAME,ignoreSearch:true});
}

self.addEventListener('message',event=>{
  if(event.data?.type==='MT_WAITING_VERSION'){
    event.ports[0]?.postMessage(CACHE_NAME);return;
  }
  if(event.data?.type!=='MT_RUNTIME_STATUS'||!event.ports?.[0])return;
  event.waitUntil((async()=>{
    const cache=await caches.open(CACHE_NAME),assets={};
    for(const asset of ['./index.html','./app.js','./styles.css','./js/tickets-render.js','./js/tickets-compact-view.js','./js/dispatcher-report-client.js','./js/dispatcher-report-core.js','./js/dispatcher-report-projection.mjs']){
      const response=await cache.match(asset,{ignoreSearch:true});
      assets[asset]=response?Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await response.arrayBuffer())),n=>n.toString(16).padStart(2,'0')).join(''):'MISSING';
    }
    event.ports[0].postMessage({cacheName:CACHE_NAME,assets});
  })());
});

function mtUnavailable(){return new Response('Offline',{status:503});}
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== self.location.origin) return;
  if (e.request.method !== 'GET') return;
  // Large archives live only in local file storage. No-store fetches (manifest /
  // Range downloads) must never be served from or written to the shell cache.
  if(/\.pmtiles$/i.test(url.pathname)||(e.request.cache==='no-store'&&e.request.destination===''))return;
  // Optional model assets are fetched explicitly by the package installer only.
  if(url.searchParams.get('mt-voice-download')==='1'&&(/^voice-(?:engine|packs)\/v1\//.test(url.pathname.slice(new URL('./',self.location.href).pathname.length))))return;
  // TinyASR is separately installed and survives application cache rotations.
  if(url.pathname.startsWith(new URL('voice-engine/tiny-v1/',self.location.href).pathname)){
    if(url.searchParams.get('mt-voice-download')==='1')return;
    e.respondWith((async()=>await caches.match(e.request,{cacheName:'mt-tiny-voice-v1'})||new Response('TinyASR not installed',{status:503}))());return;
  }
  if(url.pathname.startsWith(new URL('voice-packs/tiny-v1/',self.location.href).pathname))return;
  if(url.pathname.startsWith(new URL('voice-engine/v1/',self.location.href).pathname)){
    e.respondWith((async()=>await caches.match(e.request,{cacheName:'mt-offline-voice-v1'})||new Response('Voice engine not installed',{status:503}))());return;
  }
  if(url.pathname.startsWith(new URL('voice-packs/v1/',self.location.href).pathname))return;
  // The standalone public contact page must never fall back to the app shell.
  if(url.pathname===new URL('lnet-card.html',self.location.href).pathname){
    if(e.request.mode!=='navigate')e.respondWith((async()=>await mtRuntimeMatch(e.request)||fetch(e.request))().catch(mtUnavailable));
    return;
  }
  e.respondWith((async()=>{
    const navigating=e.request.mode==='navigate';
    const base=new URL('./',self.location.href);
    const asset=url.pathname.startsWith(base.pathname)?'./'+url.pathname.slice(base.pathname.length):'';
    const known=Object.hasOwn(MT_INSTALL_INTEGRITY,asset);
    const hit=known?await mtRuntimeMatch(e.request):null;
    if(hit)return hit;
    if(navigating&&!known&&!/\.[a-z0-9]+$/i.test(url.pathname)){
      const shell=await mtRuntimeMatch('./index.html');
      if(shell)return shell;
    }
    if(!known)return fetch(e.request);
    const fresh=await fetch(e.request,{cache:'no-store',integrity:MT_INSTALL_INTEGRITY[asset]});
    if(!mtValidType(asset,fresh))return mtUnavailable();
    await cacheShellGap(e.request,fresh);
    return fresh;
  })().catch(mtUnavailable));
});
