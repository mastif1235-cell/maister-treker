'use strict';
const {test,expect,gotoApp}=require('./app-test');
test('monthly offline, delivery ambiguity, rejection, redaction, precise hours',async({page,appEnv,context})=>{
 await gotoApp(page,appEnv.url);await context.setOffline(true);
 await page.setViewportSize({width:320,height:760});await page.click('[data-tab="shifts"]');
 await page.evaluate(async()=>{
  settings.tgBotToken='mock';settings.tgMyChatId='123';settings.hourlyRate=100;
  window.calls=[];window.notes=[];window.showToast=t=>notes.push(t);
  window.fetch=async(u,o)=>{calls.push(JSON.parse(o.body));if(!navigator.onLine)throw Error('offline');return Response.json({ok:true,result:{message_id:50,chat:{id:123}}})};
  shifts=[{id:'x',date:currentShiftDate,hours:7.5,coworker:'Сам'}];renderShiftsScreen();
  await syncShiftsMonthlyTelegramMessage()
 });
 await expect.soft(page.locator('.ychart-val').filter({hasText:'7,5'})).toHaveCount(1);
 expect.soft(await page.evaluate(()=>calls.length)).toBe(0);
 await context.setOffline(false);await page.waitForTimeout(650);
 console.log('reports',await page.evaluate(()=>calls.map(c=>c.text?.split('\n')[0])));expect.soft(await page.evaluate(()=>calls.filter(c=>c.chat_id==='123'&&c.text.startsWith('🕒 ЗМІНИ')).length)).toBe(1);
 expect.soft(await page.evaluate(()=>localStorage.getItem('mtShiftTelegram:'+localMonthKey(new Date())+':123'))).toBe('50');
 const result=await page.evaluate(async()=>{
  const a={tgShiftsMsgChat:'123',tgShiftsMsgMonth:'2026-12',tgShiftsMsgId:88};
  const clean=securitySanitizeSettingsForBackup(a);
  const merged=securityMergeImportedSettings({...a,tgShiftsMsgChat:'999'},a);
  settings.tgMyChatId='345';notes=[];window.fetch=async()=>Response.json({ok:false},{status:403});
  await syncShiftsMonthlyTelegramMessage();const rejected=notes.slice();
  settings.tgMyChatId='456';let count=0;window.fetch=async()=>{count++;throw Error('lost')};
  await syncShiftsMonthlyTelegramMessage();await syncShiftsMonthlyTelegramMessage();
  shifts=Array.from({length:25},(_,i)=>({id:String(i),date:currentShiftDate,hours:i===24?9.5:7.5,coworker:'Сам'}));renderShiftsScreen();
  return {count,rejected,clean:clean.tgShiftsMsgChat,link:merged.tgShiftsMsgChat,report:buildShiftMonthReport(),salary:calculateShiftMonthStats(shifts,statsViewDate,100).salary};
 });
 expect.soft(result.count).toBe(1);expect.soft(result.rejected.join(' ')).toContain('Telegram');
 expect.soft(result.clean).toBeFalsy();expect.soft(result.link).toBe('123');expect.soft(result.report).toContain('189,5');expect(result.salary).toBe(18950);
 const label=page.locator('.ychart-val').filter({hasText:'189,5'});await expect(label).toHaveCount(1);
 expect(await label.evaluate(el=>el.getBoundingClientRect().width<=el.parentElement.clientWidth+1)).toBeTruthy();
 if(process.env.MT_VISUAL_SCREENSHOTS)await page.screenshot({path:process.env.MT_VISUAL_SCREENSHOTS+'/hours.png'});
});
test('22.5 hours and manual decision after lost monthly ACK',async({page,appEnv})=>{
 await gotoApp(page,appEnv.url);
 await page.setViewportSize({width:320,height:740});await page.click('[data-tab="shifts"]');
 await page.evaluate(async()=>{
  settings.tgBotToken='mock';settings.tgMyChatId='456';window.sends=0;
  shifts=[1,2,3].map(id=>({id:String(id),date:currentShiftDate,hours:7.5,coworker:'Сам'}));renderShiftsScreen();
  window.fetch=async()=>{sends++;throw Error('lost ACK')};
  await syncShiftsMonthlyTelegramMessage();await mtResumeOfflineShifts();
  window.confirmations=0;openConfirmModal=async()=>++confirmations===2;
  await sendShiftsReportToTelegram();
 });
 await expect(page.locator('#shiftStatGrid')).toContainText('22,5');
 await expect(page.locator('.ychart-val').filter({hasText:'22,5'})).toHaveCount(1);
 expect(await page.evaluate(()=>[sends,confirmations,buildCurrentMonthShiftsTelegramText().includes('22,5')])).toEqual([1,1,true]);
 expect(await page.evaluate(async()=>{
   window.fetch=async()=>{sends++;return Response.json({ok:true,result:{message_id:123,chat:{id:456}}})};
   await sendShiftsReportToTelegram();return [sends,confirmations,settings.tgShiftsMsgId];
 })).toEqual([2,2,123]);
});
