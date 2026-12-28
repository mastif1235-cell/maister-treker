'use strict';
const {test,expect,gotoApp}=require('./app-test');
test('calculator: untouched defaults, collapsed diagnostics, and discarded location never leak into the next session',async({page,context,appEnv})=>{
  await context.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/,r=>r.abort());
  await gotoApp(page,appEnv.url);
  const tab=name=>page.locator('.tab-btn[data-tab="'+name+'"]').click();
  await tab('calculator');
  await expect(page.locator('#geoBadge')).toBeHidden();
  await tab('shifts');
  await expect(page.locator('#screen-shifts')).toBeVisible();
  await tab('calculator');
  // An actual application action fills just the location, no address text.
  await page.evaluate(()=>setGeoLink('https://maps.app.goo.gl/synthetic'));
  await expect(page.locator('#geoBadge')).toBeVisible();
  await tab('shifts');
  await expect(page.getByText('Перейти без збереження?',{exact:true})).toBeVisible();
  await page.locator('[data-modal-cancel]').click();
  await expect(page.locator('#screen-calculator')).toBeVisible();
  await expect(page.locator('#geoBadge')).toBeVisible();
  await tab('shifts');
  await page.locator('[data-modal-confirm]').click();
  await expect(page.locator('#screen-shifts')).toBeVisible();
  await tab('calculator');
  await expect(page.locator('#geoBadge')).toBeHidden();
  await expect(page.locator('#geoBtn')).toHaveText('☐ Додати геолокацію');
  await expect(page.locator('#geoLink')).not.toHaveAttribute('href',/.+/);
  await expect(page.locator('#calcDiagnosticsDetails')).not.toHaveAttribute('open','');
  expect(await page.evaluate(()=>!!(document.querySelector('#geoBadge').compareDocumentPosition(document.querySelector('#f_client')) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
  await expect(page.locator('#calcDiagnosticsBtn')).toBeHidden();
  await page.locator('#calcDiagnosticsDetails summary').click();
  await expect(page.locator('#calcDiagnosticsBtn')).toBeVisible();
  await tab('shifts');
  await expect(page.locator('#screen-shifts')).toBeVisible();
});

test('calculator: unchanged defaults do not become a dirty draft, but real edits are protected',async({page,context,appEnv})=>{
  await context.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/,r=>r.abort());
  await gotoApp(page,appEnv.url);
  const tab=name=>page.locator('.tab-btn[data-tab="'+name+'"]').click();
  await tab('calculator');
  // A browser input event with no change (autofill/focus bookkeeping) is not a modification.
  await page.evaluate(()=>document.getElementById('f_client').dispatchEvent(new Event('input',{bubbles:true})));
  expect(await page.evaluate(()=>{syncFormToState();return hasUnsavedChanges();})).toBe(false);
  await tab('tickets');
  await expect(page.locator('#screen-tickets')).toBeVisible();
  await tab('calculator');
  await page.fill('#f_client','Synthetic Person');
  await tab('shifts');
  await expect(page.getByText('Перейти без збереження?',{exact:true})).toBeVisible();
  await page.locator('[data-modal-cancel]').click();
  await expect(page.locator('#f_client')).toHaveValue('Synthetic Person');
  await page.fill('#f_client','');
  await tab('shifts');
  await expect(page.locator('#screen-shifts')).toBeVisible();
  await tab('calculator');
  await page.evaluate(async()=>{
    tickets=[{...blankTicketObject(),id:'synthetic-existing',date:'28.12.2026',clientName:'Existing person',geoLink:'https://maps.app.goo.gl/saved',payment:'Готівка'}];
    await saveTicketsLocalOnly(); editTicket('synthetic-existing');
  });
  await expect(page.locator('#geoBadge')).toBeVisible();
  await tab('tickets');
  await expect(page.locator('#screen-tickets')).toBeVisible();
  await tab('calculator');
  await expect(page.locator('#geoBadge')).toBeHidden();
  await expect(page.locator('#f_client')).toHaveValue('');
  expect(await page.evaluate(()=>tickets.find(t=>t.id==='synthetic-existing').geoLink)).toBe('https://maps.app.goo.gl/saved');
  expect(await page.evaluate(()=>editingTicketId)).toBeNull();
});

test('calculator: saved diagnostics from untouched prefills are protected on return',async({page,context,appEnv})=>{
  await context.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/,r=>r.abort());
  await gotoApp(page,appEnv.url);
  await page.evaluate(()=>startNewTicketFlow('Ремонт',{city:'Synthetic city',street:'Synthetic street',house:'1'},null));
  await page.locator('#calcDiagnosticsDetails summary').click();
  await page.locator('#calcDiagnosticsBtn').click();
  await expect(page.locator('#screen-tools')).toBeVisible();
  await page.evaluate(async()=>{
    toolsDiagnosticResult={online:true,internetStatus:'ok',summaryStatus:'ok',latencyMs:12,downloadMbps:100,uploadMbps:50};
    toolsDiagnosticRunAt=new Date();
    await toolsSaveCurrentDiagnostic();
    toolsReturnToTicket();
  });
  await expect(page.locator('#screen-calculator')).toBeVisible();
  expect(await page.evaluate(()=>{syncFormToState();return hasUnsavedChanges();})).toBe(true);
  expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('ticketDraft')).state.diagnosticHistory.length)).toBe(1);
  await page.locator('.tab-btn[data-tab="shifts"]').click();
  await expect(page.getByText('Перейти без збереження?',{exact:true})).toBeVisible();
  await page.locator('[data-modal-cancel]').click();
  expect(await page.evaluate(()=>calcState.diagnosticHistory.length)).toBe(1);
});
