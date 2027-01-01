'use strict';
const {test,expect,gotoApp,waitAppReady}=require('./app-test');
for(const edge of ['journal','local','cleanup','draft','queue',0,1,2,3,4,5,6]){
 test('durable ticket delivery after stop at '+edge,async({page,appEnv,context})=>{
  await context.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/,r=>r.abort());
  await gotoApp(page,appEnv.url);await context.setOffline(true);
  await page.click('[data-tab="calculator"]');await page.fill('#f_client','Boundary');await page.selectOption('#f_payment','Готівка');
  await page.evaluate(edge=>{
   settings.tgBotToken='fake-only';settings.tgBackupChatId='999999';
   const block=()=>{window.stopped=true;return new Promise(()=>{})};
   if(edge==='journal')ticketsDbPut=block;
   if(edge==='local')ticketCommitCleanup=block;
   if(edge==='cleanup')clearDraft=block;
   if(edge==='draft'){const old=clearDraft;clearDraft=async()=>{await old();return block()}}
   if(edge==='queue'){const old=MTSyncJournalStorage.changeReportIntent;MTSyncJournalStorage.changeReportIntent=(a,b)=>b?block():old(a,b)}
   if(typeof edge==='number'){const old=ticketsDbPut;ticketsDbPut=async(...args)=>{const result=await old(...args);setTimeout(()=>location.reload(),edge);return result}}
  },edge);
  if(typeof edge==='number'){
   await Promise.all([page.waitForEvent('framenavigated',f=>f===page.mainFrame()),page.click('#saveTicketBtn')]);
  }else{
   await page.click('#saveTicketBtn');await page.waitForFunction(()=>window.stopped,null,{timeout:6500});
   await page.reload({waitUntil:'domcontentloaded'});
  }
  await page.waitForFunction(()=>window.__mtAppInitDone||document.querySelector('[data-modal-confirm]'),null,{timeout:9000});
  await page.waitForTimeout(550);
  const inspect=()=>page.evaluate(async()=>({count:tickets.length,pending:tickets[0]?.tgBackupPending===true,draft:!!await readTicketDraft(),ops:JSON.parse(localStorage.mtDispatcherReportOutboxV1||'{}').operations?.map(x=>[x.id,x.version,x.action])||[],id:tickets[0]?.id}));
  const status=await inspect();console.log(edge,status);expect(status.count).toBe(1);expect.soft(status.pending).toBeTruthy();expect.soft(status.draft).toBeFalsy();expect(status.ops).toEqual([[status.id,expect.any(Number),'upsert']]);
  await page.reload();await waitAppReady(page);await page.waitForTimeout(400);expect((await inspect()).ops).toEqual(status.ops)
 })
}
