'use strict';
const {test,expect,gotoApp}=require('./app-test');

test('all delivery and photo indicators center text equally in actual mixed span/button cards',async({page,appEnv})=>{
  await gotoApp(page,appEnv.url);
  await page.context().setOffline(true);
  await page.evaluate(()=>{
    settings.scriptUrl='https://script.google.com/macros/s/test-only/exec';
    settings.tgBotToken='TEST-ONLY';settings.tgBackupChatId='TEST-ONLY';
    const t={...blankTicketObject(),id:'qa-status',date:currentTicketDate,time:'10:00',type:'Ремонт',city:'Тестове',address:'вул. Макетна 15',content:'Синтетична заявка',tgBackedUp:true};
    tickets=[t];
    window.qaStatus=(state,profile=false)=>{
      // Stub only delivery status inputs of real renderer; never transmit.
      window.isEntitySynced=()=>state==='sent';
      window.getEntityConflict=()=>state==='error'?{code:'INVALID_INPUT'}:null;
      const marker=state==='sent'?'✅':state==='error'?'❌':'⏳';
      window.MTDispatcherReport={...window.MTDispatcherReport,delivery:()=>({state,code:''}),badge:()=> 'Таблиця Д '+marker};
      t.tgBackedUp=state==='sent';
      t.tgBackupAmbiguous=state==='error';
      t.photos=state==='pending'?['idb:qa-photo']:[];
      const body=renderTicketCard(t,{workOnly:profile});
      openModal('Синтетичні статуси',profile?'<div class="abonent-profile">'+body+'</div>':body);
    };
  });
  for(const theme of ['light','dark','winter']){
    await page.evaluate(t=>{settings.theme=t==='light'?'light':'dark';settings.winterThemeEnabled=t==='winter';applyTheme();},theme);
    for(const width of [320,360,412]){
      await page.setViewportSize({width,height:740});
      for(const state of ['sent','pending','error']){
        for(const profile of [false,true]){
          await page.evaluate(([state,profile])=>qaStatus(state,profile),[state,profile]);
          const row=page.locator('#modalBody .tc-status-row');
          await expect(row).toBeVisible();
          await row.evaluate(el=>Promise.all(el.closest(".modal").getAnimations().map(a=>a.finished)));
          await expect(row).toContainText('Таблиця Д');
          await expect(row).toContainText('Telegram');
          const result=await row.evaluate(el=>{
            const badges=[...el.querySelectorAll(':scope > :is(.tc-sync-badge,.tc-photo-badge)')];
            return badges.map(b=>{
              const r=b.getBoundingClientRect(),s=getComputedStyle(b),range=document.createRange();
              range.selectNodeContents(b);
              const text=range.getBoundingClientRect();
              return {tag:b.tagName,display:s.display,items:s.alignItems,justify:s.justifyContent,height:r.height,font:s.fontSize,line:s.lineHeight,padding:s.padding,y:r.y,dy:Math.abs((text.top+text.bottom-r.top-r.bottom)/2),dx:Math.abs((text.left+text.right-r.left-r.right)/2),overflow:b.scrollWidth>b.clientWidth+1||b.scrollHeight>b.clientHeight+1};
            });
          });
          expect(result.some(b=>b.tag==='SPAN')).toBe(true);
          expect(result.some(b=>b.tag==='BUTTON')).toBe(true);
          for(const b of result){
            expect(['inline-flex','flex']).toContain(b.display);
            expect(b.items).toBe('center');
            expect(b.justify).toBe('center');
            expect(b.font).toBe(result[0].font);
            expect(b.line).toBe(result[0].line);
            expect(b.padding).toBe(result[0].padding);
            expect(b.height).toBeGreaterThanOrEqual(33.9);
            expect(b.dy).toBeLessThanOrEqual(2);
            expect(b.dx).toBeLessThanOrEqual(2);
            expect(b.overflow).toBe(false);
            for(const peer of result.filter(x=>Math.abs(x.y-b.y)<1))expect(Math.abs(peer.height-b.height)).toBeLessThan(1);
          }
          await page.locator('#modalCloseBtn').click();
        }
      }
    }
  }
});
