'use strict';
/* v91.66: браузерні екрани 📡 Пінг і ⚡ Speedtest.
   v91.68: пінг-пресети працюють у режимі «Нагляд» — безперервні HTTPS-проби
   (~1/с) з live-журналом і статистикою; разові перевірки (Globalping, локальні)
   збережені як були.
   Зовнішні виклики мокаються (Globalping, Cloudflare-движок не запускаємо:
   реальний трафік у CI неприпустимий) — перевіряємо навігацію, запуск,
   зупинку, людські повідомлення про помилки і сумісність зі старими Tools. */
const fs = require('node:fs');
const path = require('node:path');
const {test, expect, gotoApp, waitServiceWorkerCacheReady} = require('./app-test');

const GP_JSON = {id:'m-e2e'};
const GP_DONE = {status:'done',results:[
  {probe:{country:'UA',city:'Kyiv',network:'Kyivstar'},result:{status:'done',stats:{min:17,avg:18,max:20,loss:0}}},
  {probe:{country:'PL',city:'Warsaw',network:'Orange'},result:{status:'done',stats:{min:29,avg:31,max:35,loss:0}}}
]};

async function openTools(page, appEnv){
  await gotoApp(page, appEnv.url);
  await page.click('.tab-btn[data-tab="tools"]');
  await expect(page.locator('#toolsScreenRoot')).toBeVisible();
}

test('v91.67: наявні обидва екрани в меню Інструментів, навігація туди-назад', async ({page, context, appEnv}) => {
  await openTools(page, appEnv);
  await expect(page.locator('[data-tools-view="ping"]')).toBeVisible();
  await expect(page.locator('[data-tools-view="speedtest"]')).toBeVisible();
  /* Пінг: відкрився свій екран, назад повертає в меню */
  await page.click('[data-tools-view="ping"]');
  await expect(page.locator('#toolsPingTarget')).toBeVisible();
  await expect(page.locator('#toolsScreenRoot')).toContainText('Ціль перевірки');
  await page.locator('[data-app-back]').first().click();
  await expect(page.locator('[data-tools-view="speedtest"]')).toBeVisible();
  /* Speedtest: свій екран, спидометр намальований */
  await page.click('[data-tools-view="speedtest"]');
  await expect(page.locator('.tools-speed-dial')).toBeVisible();
  await expect(page.locator('#toolsScreenRoot')).toContainText('Мбіт/с');
  await page.locator('[data-app-back]').first().click();
  await expect(page.locator('[data-tools-view="ping"]')).toBeVisible();
});

test('v91.67: пінг публічної цілі йде в Globalping і показує реальні відповіді зондів', async ({page, context, appEnv}) => {
  await openTools(page, appEnv);
  let measurements = 0;
  await context.route('**/api.globalping.org/v1/measurements**', route => {
    const url = route.request().url();
    if (route.request().method() === 'POST') { measurements++; return route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(GP_JSON)}); }
    return route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(GP_DONE)});
  });
  await page.click('[data-tools-view="ping"]');
  await page.fill('#toolsPingTarget', 'example.com');
  await page.click('[data-tools-action="ping-start"]');
  await expect(page.locator('#toolsPingResults')).toContainText('Україна', {timeout: 10000});
  await expect(page.locator('#toolsPingResults')).toContainText('18 мс');
  await expect(page.locator('#toolsPingResults')).toContainText('не з цього телефону');
  expect(measurements).toBe(1);
});

test('v91.67: пінг приватної адреси ніколи не доходить до Globalping, локальний пристрій перевіряється з телефону', async ({page, context, appEnv}) => {
  await openTools(page, appEnv);
  let globalpingHits = 0;
  await context.route('**/api.globalping.org/**', route => { globalpingHits++; return route.fulfill({status: 500, body: 'MUST NOT BE CALLED'}); });
  /* Реальний 192.168.x у headless-Chromium блокується LNA ще до мережевого
     стеку (route такий запит не бачить). Для інтеграційного сценарію беремо
     loopback того самого статичного сервера: 127.0.0.1 класифікується як
     private і маршрутизується в локальну перевірку так само, як 192.168.x.x,
     а відповідь сервера — це реальна відповідь пристрою в мережі. */
  const serverPort = new URL(appEnv.url).port;
  await page.click('[data-tools-view="ping"]');
  await page.fill('#toolsPingTarget', '127.0.0.1:' + serverPort);
  await page.click('[data-tools-action="ping-start"]');
  await expect(page.locator('#toolsPingResults')).toContainText('Пристрій у мережі', {timeout: 10000});
  await expect(page.locator('#toolsPingResults')).toContainText('Відгук: ~');
  expect(globalpingHits).toBe(0);
});

test('v91.67: помилка пінга (rate limit) показується людською, без технічного жаргону', async ({page, context, appEnv}) => {
  await openTools(page, appEnv);
  await context.route('**/api.globalping.org/v1/measurements**', route => route.fulfill({status: 429, contentType: 'application/json', body: '{}'}));
  await page.click('[data-tools-view="ping"]');
  await page.fill('#toolsPingTarget', 'example.com');
  await page.click('[data-tools-action="ping-start"]');
  await expect(page.locator('#toolsPingResults')).toContainText('Занадто багато перевірок', {timeout: 10000});
  const text = await page.locator('#toolsPingResults').innerText();
  expect(text).not.toMatch(/429|HTTP|ICMP|CORS/);
});

test('v91.67: некоректна ціль відхиляється одразу, без жодного запиту', async ({page, context, appEnv}) => {
  await openTools(page, appEnv);
  let anyGlobalping = 0;
  await context.route('**/api.globalping.org/**', route => { anyGlobalping++; return route.fulfill({status: 200, contentType: 'application/json', body: '{}'}); });
  await page.click('[data-tools-view="ping"]');
  await page.fill('#toolsPingTarget', 'javascript:alert(1)');
  await page.click('[data-tools-action="ping-start"]');
  await expect(page.locator('#toolsPingResults')).toContainText('Перевірку ще не запускали');
  expect(anyGlobalping).toBe(0);
});

test('v91.67: «■ Зупинити» пінга чисто скасовує перевірку', async ({page, context, appEnv}) => {
  await openTools(page, appEnv);
  await context.route('**/api.globalping.org/v1/measurements**', route => new Promise(() => {})); // вічный pending POST
  await page.click('[data-tools-view="ping"]');
  await page.fill('#toolsPingTarget', 'example.com');
  await page.click('[data-tools-action="ping-start"]');
  await expect(page.locator('[data-tools-action="ping-stop"]')).toBeVisible();
  await page.click('[data-tools-action="ping-stop"]');
  await expect(page.locator('[data-tools-action="ping-start"]')).toBeVisible();
});

test('v91.68: пресет 1.1.1.1 — безперервний нагляд з телефону (HTTPS): проби >3, статистика, стоп лишає журнал, без Globalping', async ({page, context, appEnv}) => {
  await openTools(page, appEnv);
  let directHits = 0, globalpingHits = 0;
  await context.route(/^https:\/\/1\.1\.1\.1\//, route => { directHits++; return route.fulfill({status: 200, body: 'ok'}); });
  await context.route('**/api.globalping.org/**', route => { globalpingHits++; return route.fulfill({status: 500, body: 'MUST NOT BE CALLED'}); });
  await page.click('[data-tools-view="ping"]');
  await page.click('[data-ping-preset="1.1.1.1"]');
  await page.click('[data-tools-action="ping-start"]');
  /* Моніторинг: кнопка одразу «■ Зупинити», рядки журналу приходять приблизно раз на секунду */
  await expect(page.locator('[data-tools-action="ping-stop"]')).toBeVisible();
  await expect(page.locator('#toolsPingLog .tools-ping-line').first()).toContainText('Відповідь від 1.1.1.1', {timeout: 5000});
  await expect(page.locator('#toolsPingLog .tools-ping-line')).toHaveCount(4, {timeout: 8000}); // без ліміту 3-4 спроби
  await expect(page.locator('#toolsPingStats')).toContainText('Перевірок');
  await expect(page.locator('#toolsPingStats')).toContainText('Втрати');
  await expect(page.locator('#toolsPingStats')).toContainText('0%');
  expect(directHits).toBeGreaterThanOrEqual(4);
  expect(globalpingHits).toBe(0);
  /* Стоп: нові проби не починаються; журнал і статистика лишаються на екрані */
  await page.click('[data-tools-action="ping-stop"]');
  await expect(page.locator('[data-tools-action="ping-start"]')).toContainText('Почати знову');
  await page.waitForTimeout(150);
  const hitsAtStop = directHits;
  await page.waitForTimeout(2300);
  expect(directHits).toBe(hitsAtStop);
  await expect(page.locator('#toolsPingLog .tools-ping-line').first()).toContainText('Відповідь від 1.1.1.1');
  await expect(page.locator('#toolsPingStats')).toContainText('Перевірок');
});

test('v91.68: нагляд переживає збої («Немає відповіді» не зупиняє цикл), повторний старт — нова чиста сесія', async ({page, context, appEnv}) => {
  await openTools(page, appEnv);
  let hits = 0, globalpingHits = 0;
  await context.route(/^https:\/\/8\.8\.8\.8\//, route => { hits++; return hits % 2 === 0 ? route.abort('failed') : route.fulfill({status: 200, body: 'ok'}); });
  await context.route('**/api.globalping.org/**', route => { globalpingHits++; return route.fulfill({status: 500, body: 'MUST NOT BE CALLED'}); });
  await page.click('[data-tools-view="ping"]');
  await page.click('[data-ping-preset="8.8.8.8"]');
  await page.click('[data-tools-action="ping-start"]');
  await expect(page.locator('#toolsPingLog .tools-ping-line')).toHaveCount(4, {timeout: 9000});
  /* Кожна друга спроба збоїлась: рядок «Немає відповіді», цикл триває, втрати > 0 */
  await expect(page.locator('#toolsPingLog .tools-ping-fail').first()).toContainText('Немає відповіді');
  await expect(page.locator('#toolsPingLog .tools-ping-line').nth(3)).toContainText('Немає відповіді');
  const statsText = await page.locator('#toolsPingStats').innerText();
  const loss = statsText.match(/Втрати\s*(\d+(?:\.\d+)?)%/);
  expect(loss && Number(loss[1])).toBeGreaterThan(0);
  expect(globalpingHits).toBe(0);
  /* Повторний старт після стопу = нова чиста сесія: журнал порожній, статистика з нуля */
  await page.click('[data-tools-action="ping-stop"]');
  await expect(page.locator('[data-tools-action="ping-start"]')).toBeVisible();
  await page.click('[data-tools-action="ping-start"]');
  /* Нова сесія: лог починається спочатку (#1), лічильники — з нуля (стара мала ≥4) */
  await expect(page.locator('#toolsPingLog .tools-ping-line')).toHaveCount(1, {timeout: 3000});
  await expect(page.locator('#toolsPingLog .tools-ping-line').first()).toContainText('#1 ');
  const freshStats = await page.locator('#toolsPingStats').innerText();
  expect(freshStats).toMatch(/Перевірок\s*[01]\s*Успішних/);
});

test('v91.68: після нагляду разова перевірка через Globalping працює і UI не лишається в монітор-стані', async ({page, context, appEnv}) => {
  await openTools(page, appEnv);
  let directHits = 0, measurements = 0;
  await context.route(/^https:\/\/8\.8\.8\.8\//, route => { directHits++; return route.fulfill({status: 200, body: 'ok'}); });
  await context.route('**/api.globalping.org/v1/measurements**', route => {
    if (route.request().method() === 'POST') { measurements++; return route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(GP_JSON)}); }
    return route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(GP_DONE)});
  });
  await page.click('[data-tools-view="ping"]');
  /* 1) нагляд 8.8.8.8: кілька проб і Stop */
  await page.click('[data-ping-preset="8.8.8.8"]');
  await page.click('[data-tools-action="ping-start"]');
  await expect(page.locator('#toolsPingLog .tools-ping-line').first()).toContainText('Відповідь від 8.8.8.8', {timeout: 5000});
  expect(directHits).toBeGreaterThanOrEqual(1);
  expect(measurements).toBe(0);
  await page.click('[data-tools-action="ping-stop"]');
  await expect(page.locator('[data-tools-action="ping-start"]')).toContainText('Почати знову');
  /* 2) разова перевірка example.com: стара монітор-сесія не перешкоджає */
  await page.fill('#toolsPingTarget', 'example.com');
  await page.click('[data-tools-action="ping-start"]');
  await expect(page.locator('#toolsPingResults')).toContainText('не з цього телефону', {timeout: 10000});
  await expect(page.locator('#toolsPingResults')).toContainText('18 мс');
  expect(measurements).toBe(1);
  /* 3) після one-shot кнопка «Почати моніторинг», а не «Почати знову» від старого монітора */
  await expect(page.locator('[data-tools-action="ping-start"]')).toContainText('Почати моніторинг');
  const startText = await page.locator('[data-tools-action="ping-start"]').innerText();
  expect(startText).not.toContain('Почати знову');
  /* поле лишається на введеній one-shot цілі */
  await expect(page.locator('#toolsPingTarget')).toHaveValue('example.com');
});

/* Speedtest працює напряму з speed.cloudflare.com (крос-домен: SW пропускає,
   route перехоплює). Мок віддає до 2 МБ на запит — тест завершується швидко
   і вимірює реальні байти/час у браузері. */
function mockCloudflareSpeed(context){
  return Promise.all([
    context.route(/speed\.cloudflare\.com\/__down/, route => {
      const bytes = Number(new URL(route.request().url()).searchParams.get('bytes')) || 0;
      const serve = Math.min(2_000_000, bytes);
      return route.fulfill({status: 200, contentType: 'application/octet-stream', headers: {'access-control-allow-origin': '*'}, body: serve > 0 ? 'x'.repeat(serve) : ''});
    }),
    context.route(/speed\.cloudflare\.com\/__up/, route => route.fulfill({status: 200, contentType: 'text/plain', headers: {'access-control-allow-origin': '*'}, body: 'ok'}))
  ]);
}

test('v91.67: Speedtest — адаптивні потоки до speed.cloudflare.com, стадії й фінальні метрики, UI відновлюється', async ({page, context, appEnv}) => {
  await mockCloudflareSpeed(context);
  let traceRequests=0;
  await context.route(/speed\.cloudflare\.com\/cdn-cgi\/trace/,route=>{
    traceRequests++;
    return route.fulfill({status:200,contentType:'text/plain',headers:{'access-control-allow-origin':'*'},body:'ip=203.0.113.5\ncolo=KBP\nloc=UA\n'});
  });
  await openTools(page, appEnv);
  await page.click('[data-tools-view="speedtest"]');
  await page.click('[data-tools-action="speed-start"]');
  await expect(page.locator('#toolsSpeedStage')).toContainText('Завантаження', {timeout: 10000});
  await expect(page.locator('#toolsSpeedResults')).toContainText('Мбіт/с', {timeout: 30000});
  await expect(page.locator('#toolsSpeedResults')).toContainText('Відвантаження');
  await expect(page.locator('#toolsSpeedResults')).toContainText('Стабільність');
  await expect(page.locator('#toolsSpeedResults')).toContainText('Сервер: Cloudflare · Київ (KBP) · Україна · Автоматично');
  const unknownEdgeHtml=await page.evaluate(()=>toolsSpeedtestResultsHtml({result:{ok:'full',downloadMbps:1},edgeInfo:MTSpeedtestEdge.parseCloudflareTrace('colo=XYZ\nloc=UA')}));
  expect(unknownEdgeHtml).toContain('Сервер: Cloudflare · XYZ · Автоматично');
  expect(unknownEdgeHtml).not.toMatch(/Країна клієнта|Україна/);
  expect(traceRequests).toBe(1);
  await expect(page.locator('#toolsSpeedResults')).toContainText('Передано: ↓');
  const resultsText = await page.locator('#toolsSpeedResults').innerText();
  expect(resultsText).not.toMatch(/Втрати|packet loss/i);
  expect(resultsText).not.toMatch(/Не вдалося виміряти/);
  /* Повторный запуск и остановка: UI восстанавливается */
  await page.locator('#toolsSpeedResults [data-tools-action="speed-start"]').click();
  await expect.poll(()=>traceRequests).toBe(2);
  await expect(page.locator('[data-tools-action="speed-stop"]')).toBeVisible();
  await page.click('[data-tools-action="speed-stop"]');
  await expect(page.locator('[data-tools-action="speed-start"]').first()).toBeVisible();
});

test('v91.67: Speedtest — «■ Зупинити» не записує незавершений результат і відновлює UI', async ({page, context, appEnv}) => {
  await context.route(/speed\.cloudflare\.com\/__down/, route => new Promise(() => {})); // вічний pending
  await openTools(page, appEnv);
  await page.click('[data-tools-view="speedtest"]');
  await page.click('[data-tools-action="speed-start"]');
  await expect(page.locator('[data-tools-action="speed-stop"]')).toBeVisible();
  await page.click('[data-tools-action="speed-stop"]');
  await expect(page.locator('[data-tools-action="speed-start"]')).toBeVisible();
  await expect(page.locator('#toolsSpeedResults')).toContainText('Тест ще не запускався');
  /* Догравання скасованого тесту не малює результатів */
  await expect(page.locator('#toolsSpeedResults')).not.toContainText('Мбіт/с');
});

test('v91.67: старі інструменти продовжують працювати поруч із новими', async ({page, context, appEnv}) => {
  await openTools(page, appEnv);
  /* Діагностика відкривається окремо: запуск, роутер-пресети (пін v82) на місці */
  await page.click('[data-tools-action="quick-diagnostics"]');
  await expect(page.locator('#toolsScreenRoot')).toContainText('Швидка діагностика');
  await expect(page.locator('[data-tools-action="run-diagnostics"]')).toBeVisible();
  await expect(page.locator('[data-router-ip="192.168.1.1"]')).toBeVisible();
  /* Назад — і нові екрани досі на місці */
  await page.locator('[data-app-back]').first().click();
  await expect(page.locator('[data-tools-view="ping"]')).toBeVisible();
  await page.click('[data-tools-view="speedtest"]');
  await expect(page.locator('.tools-speed-dial')).toBeVisible();
});

test('compact tools menu keeps all actions and only explains point backup inside the map',async({page,context,appEnv})=>{
  await page.setViewportSize({width:320,height:700});
  await context.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/,route=>route.abort());
  await openTools(page,appEnv);
  for(const action of ['Карта','Діагностика','Пінг','Speedtest'])await expect(page.getByRole('button',{name:action})).toBeVisible();
  await expect(page.locator('#toolsScreenRoot')).not.toContainText('Точки зберігаються');
  await page.locator('[data-tools-view="map"]').click();
  const info=page.locator('.tools-map-info');
  await expect(info).not.toHaveAttribute('open','');
  await info.locator('summary').click();
  await expect(info.getByText(/Точки зберігаються на пристрої/)).toBeVisible();
  await page.locator('[data-app-back]').first().click();
  await expect(page.locator('[data-tools-view="ping"]')).toBeVisible();
});
