'use strict';
const {test,expect,gotoApp,waitAppReady}=require('./app-test');
test('draft survives renderer crash and hidden flush; discarded and saved drafts stay gone',async({page,context,appEnv})=>{
  await context.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/,r=>r.abort());
  await gotoApp(page,appEnv.url);
  await page.click('.tab-btn[data-tab="calculator"]');
  await page.fill('#f_client','Synthetic Debounce');
  const draft=p=>p.evaluate(()=>JSON.parse(localStorage.getItem('ticketDraft'))?.state.clientName);
  await expect.poll(()=>draft(page),{timeout:2500}).toBe('Synthetic Debounce');
  const session=await context.newCDPSession(page);
  const crashed=page.waitForEvent('crash');
  void session.send('Page.crash').catch(()=>{});
  await crashed;await page.close();
  const p=await context.newPage();
  await p.goto(appEnv.url+'/index.html');
  await p.locator('[data-modal-confirm]').click();
  await waitAppReady(p);await expect(p.locator('#f_client')).toHaveValue('Synthetic Debounce');
  await p.evaluate(()=>{
    const f=document.querySelector('#f_client');
    f.value='Synthetic Hidden';f.dispatchEvent(new Event('input',{bubbles:true}));
    Object.defineProperty(document,'hidden',{value:true,configurable:true});
    document.dispatchEvent(new Event('visibilitychange'));
    delete document.hidden;
  });
  expect(await draft(p)).toBe('Synthetic Hidden');
  await p.reload();await p.locator('[data-modal-cancel]').click();await waitAppReady(p);
  await p.waitForTimeout(500);expect(await draft(p)).toBeUndefined();
  await p.click('.tab-btn[data-tab="calculator"]');
  await p.fill('#f_client','Synthetic Saved');
  await p.selectOption('#f_payment','Готівка');
  await p.evaluate(()=>dispatchEvent(new Event('pagehide')));
  expect(await draft(p)).toBe('Synthetic Saved');
  await p.click('#saveTicketBtn');await expect(p.locator('#screen-tickets')).toBeVisible();
  await p.waitForTimeout(500);expect(await draft(p)).toBeUndefined();
  await p.reload();await waitAppReady(p);expect(await draft(p)).toBeUndefined();
});

test('aborted IndexedDB transaction recovers the second ticket over an existing database on restart',async({page,context,appEnv})=>{
  await context.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/,r=>r.abort());
  await gotoApp(page,appEnv.url);
  const add=async name=>{
    await page.click('.tab-btn[data-tab="calculator"]');
    await page.fill('#f_client',name);
    await page.selectOption('#f_payment','Готівка');
    await page.click('#saveTicketBtn');
    await expect(page.locator('#screen-tickets')).toBeVisible();
  };
  await add('Synthetic Primary');
  const ids=()=>page.evaluate(async()=> (await ticketsDbRead()).value.map(t=>t.id));
  const first=await ids();expect(first).toHaveLength(1);
  await page.evaluate(()=>{
    const put=IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put=function(...args){
      const req=put.apply(this,args);
      if(this.transaction.db.name===ticketsDb.name&&this.name===TICKETS_STORE)this.transaction.abort();
      return req;
    };
  });
  await add('Synthetic Rescue');
  expect(await ids()).toEqual(first);
  const expected=await page.evaluate(()=>JSON.parse(localStorage.getItem('pendingTicketsFallback')).rows.map(t=>t.id));
  expect(new Set(expected).size).toBe(2);
  for(let i=0;i<2;i++){
    await page.reload();await waitAppReady(page);
    expect((await ids()).sort()).toEqual([...expected].sort());
    expect(await page.evaluate(()=>tickets.map(t=>t.id).sort())).toEqual([...expected].sort());
    expect(await page.evaluate(()=>localStorage.getItem('pendingTicketsFallback'))).toBeNull();
    expect(await page.evaluate(async()=>!!await MTSyncJournalStorage.recovery())).toBe(false);
  }
});

test('a draft edited after the save boundary survives recovery of the previous edit',async({page,appEnv,context})=>{
  await context.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/,r=>r.abort());
  await gotoApp(page,appEnv.url);
  await page.evaluate(async()=>{
    tickets=[{...blankTicketObject(),id:'synthetic',date:'31.12.2026',clientName:'Before',payment:'Готівка'}];
    await saveTicketsLocalOnly();
    syncTicketsSnapshot=structuredClone(tickets);
    editTicket('synthetic');
    ticketsDbPut=()=>{window.atBoundary=true;return new Promise(()=>{});};
  });
  await page.fill('#f_client','Saved version');
  await page.click('#saveTicketBtn');
  await page.waitForFunction(()=>window.atBoundary);
  await page.fill('#f_client','Later unsaved edit');
  await page.reload({waitUntil:'domcontentloaded'});
  await page.locator('[data-modal-confirm]').click({timeout:8000});
  await waitAppReady(page);
  await expect(page.locator('#f_client')).toHaveValue('Later unsaved edit');
  expect(await page.evaluate(async()=> (await ticketsDbRead()).value.map(t=>t.clientName))).toEqual(['Saved version']);
});
