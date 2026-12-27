const CACHE_NAME = 'maister-treker-v9128-runtime-9263';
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
  './icon-winter-2027-192.png',
  './icon-winter-2027-512.png',
  './assets/logo-tab-sprite.png',
  './js/map-marker-renderer.js',
  './js/offline-map-download-core.js',
  './js/offline-map-sha256.js',
  './js/core-utils.js',
  './js/early-biometric.js',
  './js/dispatcher-telemetry.js',
  './js/dispatcher-report-core.js',
  './js/dispatcher-report-client.js',
  './js/boot-2c694dd83ccf3a61.js',
  './js/boot-2d163ed0488aa919.js',
  './js/tickets-render.js',
  './js/tickets-compact-view.js',
  './js/boot-13e9e1655445bb87.js',
  './js/app-lock-core.js',
  './js/single-writer-lock.js',
  './app.js',
  './js/runtime-guard.js',
  './js/ui-orchestration.js',
  './js/storage-orchestration.js',
  './js/boot-fd453147ffac51fc.js',
  './js/share-domain.js',
  './js/boot-61d51a1600ea1c7a.js',
  './js/ticket-address-domain.js',
  './js/ticket-profile-editor.js',
  './js/boot-13a0376531caee2f.js',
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
  './js/boot-17b8fbc70fc5587a.js',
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

/* ── Атомарний boot runtime (fix v91.30, HIGH) ───────────────────────────────
   Єдине джерело істини про обов'язкові boot-файли — сам index.html у НОВОМУ
   кеші: усі його <script src> + <link rel="stylesheet"> (плюс корінь і
   manifest). Список фізично не може розсинхронізуватись: новий script у
   index.html автоматично стає обов'язковим для активації, жоден ручний
   список у SW не треба пам'ятати. Окремо перевіряємо MAP_RUNTIME_ASSETS,
   бо динамічні імпорти карти не видно в index.html, а без них офлайн-карта
   не відкриється. Інші необов'язкові ресурси можна довантажувати фоном. */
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
  const missing=[];
  for(const asset of new Set([...mtBootAssetsFromIndex(html),...MAP_RUNTIME_ASSETS])){
    try{ if(!await cache.match(asset,{ignoreSearch:true}))missing.push(asset); }
    catch(_matchError){ missing.push(asset); }
  }
  if(missing.length)throw new Error('MT_BOOT_RUNTIME_INCOMPLETE: '+missing.join(', '));
}

// Generated by scripts/build-startup.cjs. Only used during installation.
const MT_INSTALL_INTEGRITY = {
  "./": "sha256-fsNJXwM2DmLvHD81UWQN9YWPrRro00Sybl7YJ1DpPcA=",
  "./index.html": "sha256-fsNJXwM2DmLvHD81UWQN9YWPrRro00Sybl7YJ1DpPcA=",
  "./styles.css": "sha256-YvGgI4mtRth2rtLuHC7phw7E/QQBHFOJ7cqmHdiaf+8=",
  "./js/ticket-voice.js": "sha256-nUyXnvCO8UjqTzmQk7W76dgdYG98jI7E3UAIPZk0lQc=",
  "./js/core-utils.js": "sha256-b+kFrAgNxviUu4OL3WXyNJ7zcfBdOZJIu/3OWkSSWug=",
  "./js/early-biometric.js": "sha256-T7C8kcBCSu4lTgcnZbCOcfiCIuL1tyvabbOd1Ga43+A=",
  "./js/dispatcher-telemetry.js": "sha256-YC0q4gU/Fp6PGSpMuulXUGT0Fi82tIichldRls6L/mY=",
  "./js/dispatcher-report-core.js": "sha256-ctedPAmkaN1dkf1Mo3wUs+BpS56o3A4wNrotQWmUSEs=",
  "./js/dispatcher-report-client.js": "sha256-jkqrRqBNGqNmZA38Vi8l3SjveiUEIa6UmXmOnDgk0I0=",
  "./js/boot-2c694dd83ccf3a61.js": "sha256-LGlN2DzPOmFag9a/uhcAT2q0gobTlrMJL0DNfEuHh3g=",
  "./js/boot-2d163ed0488aa919.js": "sha256-LRY+0EiKqRlIHlnp8OQcteGs3I5rkMpJnoJHCbr103A=",
  "./js/tickets-render.js": "sha256-v5gMCyQn0JgS6NEeqi3GXGSK+bOyKMcE+VPZSbtqfT4=",
  "./js/tickets-compact-view.js": "sha256-U0g3WFvm0e/r2irub4iFP4GjS7K+0w6h+levtHv8wxQ=",
  "./js/boot-13e9e1655445bb87.js": "sha256-E+nhZVRFu4eDcm2rEdhARyWpV5NZArQXBxb6z0zlBCM=",
  "./js/app-lock-core.js": "sha256-BBArH1JddPQigLldZopqH/GVggEEZsN+duF1ceqNvuM=",
  "./js/single-writer-lock.js": "sha256-ZqMVBBAx3OdD7sSGgMoMDw63AAedvjvxIUe21MPrO3I=",
  "./app.js": "sha256-rYQUKGr3YGHeQQz2cbdXoSojJ/g66zTTdvitDi7xZZU=",
  "./js/runtime-guard.js": "sha256-6V7dhl7kh3IiXeyORP+u2YgrlHVV35IoZvImg7n9KqU=",
  "./js/ui-orchestration.js": "sha256-PTCALYKMIBxVQjpPxUqLquWi88r3MOlxK2UeUxtM/tA=",
  "./js/storage-orchestration.js": "sha256-0C21pqM3R4yO3C/D6otkHmDTowxCwuF/XuTkb875nJ0=",
  "./js/boot-fd453147ffac51fc.js": "sha256-/UUxR/+sUfzsA1CQXNRWp8muqNTA+V6/cDFna8qoPbU=",
  "./js/share-domain.js": "sha256-/lNrxk+URMUqhMeApjKSpPyRERGnEPADBPOk5H/CZP4=",
  "./js/boot-61d51a1600ea1c7a.js": "sha256-YdUaFgDqHHq6X0CQOfeUobcerq9Z93+YlklJpCEzmj8=",
  "./js/ticket-address-domain.js": "sha256-/EReOv+gl0IfWefEfroib1UYZKm8HAi81pQJeDbv7S8=",
  "./js/ticket-profile-editor.js": "sha256-A/2u0s1/1eOJEO0JfHpC57JPnKSAXvRmm1pau8ttP6Q=",
  "./js/boot-13a0376531caee2f.js": "sha256-E6A3ZTHK7i918Hl1e77ZZDRhkezMrqb6AWRJBFLlVAw=",
  "./js/security-hardening.js": "sha256-KrtLhaewiu2ZWf2KH8hQL2RzOIi6L/wb521i8ViIuOI=",
  "./js/security-lock.js": "sha256-T49jFhDFtXedmPGEaDu5Nd0HF513yNPXH/zRs9hwwEw=",
  "./js/security-qr.js": "sha256-q8IEVeS3mAVCXOGE2Vt03JsdcvHaE8XM6xgR+nq0Glo=",
  "./js/security-telegram.js": "sha256-g6e0GWkii6Updw8wad7sJfxBkIHahFW6PHgehdaas/s=",
  "./js/security-runtime-v65-9.js": "sha256-tVTY7TdZS1eh/pC7X+hVN8Ux8pD4f21nLMMRm2hXbbE=",
  "./js/telegram-backup-reliability-v65-13.js": "sha256-fjnn0P64tUA3cjEwTC+/8USHCIsCpMvRsU31XqTOzfU=",
  "./js/security-dom-final-v65-18.js": "sha256-D6AwhjknxMEVf4VCOPvL+JzlpfIAK8u+7K8AlPOAkz4=",
  "./js/offline-map-sha256.js": "sha256-/9KAW3T2BaL05hSRLh2Q3uav8+mFuypMFKcuqbgsAC0=",
  "./js/backup-blocks.js": "sha256-I7+oN6PQK8FIp530gsQSTbkd+ts6snsLGvSNCFQtk9k=",
  "./js/backup-system.js": "sha256-mGuRHEfUffktDhWHxx3wN6iPE7VKmDHQWdvR7AhBixI=",
  "./js/monthly-drive-backup.js": "sha256-ik4/7c/FziJInuyv7PxPIdLgnYqFsEYJJbWsBrPPKmY=",
  "./js/restore-from-sheets.js": "sha256-xFSMwHhWokiJIst6lJYo+DS1xkVxKQ4syo1vhNIwF2Q=",
  "./js/security-audit-fixes-v65-18-9.js": "sha256-Hb/mhjYxOIjU5wPr3zd7QKSNOxERjIaahWpERMM4wwE=",
  "./js/boot-17b8fbc70fc5587a.js": "sha256-F7j7xw/FWHr8Lv8l6ogISmf6rXDHNbgGeeW0f2wPDkE=",
  "./js/boot-b5c4c0b4552e2e78.js": "sha256-tcTAtFUuLnhJi9sc7T+2o0hLprcpIWvw5TsCVyg16aY="
};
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
    await self.skipWaiting();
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

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== self.location.origin) return;
  if (e.request.method !== 'GET') return;
  // Large archives live only in local file storage. No-store fetches (manifest /
  // Range downloads) must never be served from or written to the shell cache.
  if(/\.pmtiles$/i.test(url.pathname)||(e.request.cache==='no-store'&&e.request.destination===''))return;
  // Optional model assets are fetched explicitly by the package installer only.
  if(url.searchParams.get('mt-voice-download')==='1'&&(/^voice-(?:engine|packs)\/v1\//.test(url.pathname.slice(new URL('./',self.location.href).pathname.length))))return;
  if(url.pathname.startsWith(new URL('voice-engine/v1/',self.location.href).pathname)){
    e.respondWith((async()=>await caches.match(e.request,{cacheName:'mt-offline-voice-v1'})||new Response('Voice engine not installed',{status:503}))());return;
  }
  if(url.pathname.startsWith(new URL('voice-packs/v1/',self.location.href).pathname))return;
  // The standalone public contact page must never fall back to the app shell.
  if(url.pathname===new URL('lnet-card.html',self.location.href).pathname){
    if(e.request.mode!=='navigate')e.respondWith((async()=>await mtRuntimeMatch(e.request)||fetch(e.request))());
    return;
  }
  if(e.request.mode === 'navigate'){
    e.respondWith((async()=>{
      const hit=await mtRuntimeMatch(e.request)||await mtRuntimeMatch('./index.html');
      if(hit)return hit;
      const fresh=await fetch(e.request,{cache:'no-store'}).catch(()=>null);
      if(fresh&&fresh.status===200)await cacheShellGap(e.request,fresh);
      return fresh;
    })());
    return;
  }
  if(/\.(?:js|mjs|css)$/.test(url.pathname)){
    e.respondWith((async()=>{
      const hit=await mtRuntimeMatch(e.request);
      if(hit)return hit;
      const fresh=await fetch(e.request,{cache:'no-store'}).catch(()=>null);
      if(fresh&&fresh.status===200)await cacheShellGap(e.request,fresh);
      return fresh;
    })());
    return;
  }
  e.respondWith((async()=>{
    const cache=await caches.open(CACHE_NAME);
    const hit=await cache.match(e.request);
    if(hit)return hit;
    const fresh=await fetch(e.request).catch(()=>null);
    if(fresh&&fresh.status===200)await cacheShellGap(e.request,fresh);
    return fresh;
  })());
});
