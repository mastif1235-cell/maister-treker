'use strict';
const {test,expect,gotoApp,waitServiceWorkerCacheReady}=require('./app-test');

test.beforeEach(async({page,appEnv})=>{
  await gotoApp(page,appEnv.url);
  await waitServiceWorkerCacheReady(page);
  await page.context().setOffline(true);
});
async function reload(page){
  await page.reload({waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.__mtAppInitDone===true);
}

test('archived lines survive editing, reload and reporting',async({page})=>{
  await page.click('.tab-btn[data-tab="calculator"]');
  await page.getByLabel('ПІБ клієнта',{exact:true}).fill('QA synthetic');
  await page.fill('#f_callFee','500');
  await page.fill('#f_tariff','0');
  await page.selectOption('#f_payment','Готівка');
  await page.click('#saveTicketBtn');
  await page.waitForSelector('#screen-tickets');
  await expect(page.locator('.tc-materials').first()).toContainText('ONU');
  await expect(page.locator('.tc-materials').first()).not.toContainText('грн');
  await page.evaluate(async()=>{
    const t=tickets[0];
    t.equipment=[{id:'qa-plug',label:'Конектор',consumption_qty:2,price:100}];
    t.cables=[{id:'qa-wire',label:'UTP',meters:12,pricePerMeter:5}];
    t.sum=660;
    await saveTicketsLocalOnly();
    editTicket(t.id);
  });
  await page.click('#saveTicketBtn');
  await page.waitForSelector('#screen-tickets');
  await reload(page);
  const result=await page.evaluate(async()=>{
    const t=tickets[0],core=MTDispatcherReportCore;
    const {buildDTO,localOnuStatistics}=await import('/js/dispatcher-report-projection.mjs');
    const dto=await buildDTO(t,core,100);
    const report=core.render([dto]).daily[dto.work_date];
    return {total:t.sum,local:buildMonthlyEquipmentLines([t],localOnuStatistics([t],core)),
      counts:report.materials.map(m=>m.quantity).sort((a,b)=>a-b),onu:report.onu_connection};
  });
  expect(result.total).toBe(660);
  expect(result.local).toContain('Конектор — 2 шт.');
  expect(result.counts).toEqual([2,12]);
  expect(result.onu).toBe(0);
});

test('a second save preserves recovered tickets and missing ACK stays unconfirmed',async({page})=>{
  await page.evaluate(async()=>{
    const record=id=>({...blankTicketObject(),id,date:'01.12.2026',time:'12:00',payment:'Готівка'});
    tickets=[record('A')];
    await saveTickets();
    const put=ticketsDbPut;
    ticketsDbPut=async()=>false;
    tickets.push(record('B'));
    await saveTickets();
    ticketsDbPut=put;
  });
  await reload(page);
  await page.evaluate(async()=>{
    tickets[0].note='QA';
    await saveTickets();
    syncEngine.storage.save=async()=>{throw Error('TEST_WRITE_FAILED');};
    tickets[0].note='offline edit';
    await saveTickets();
  });
  await reload(page);
  expect(await page.evaluate(async()=>[tickets[0].note,tickets.map(t=>t.id),
    (await ticketsDbRead()).value.map(t=>[t.id,t.note||'']),loadPendingTicketsFallback(),
    isEntitySynced('ticket','A')])).toEqual(['offline edit',['A','B'],[['A','offline edit'],['B','']],null,false]);
});

test('a second save preserves a genuinely divergent emergency version until the user decides',async({page})=>{
  const original=await page.evaluate(async()=>{
    const record=id=>({...blankTicketObject(),id,date:'01.12.2026',time:'12:00',payment:'Готівка'});
    tickets=[record('A'),record('B')];
    await saveTickets();
    const put=ticketsDbPut;
    ticketsDbPut=async()=>false;
    tickets[1].content='emergency B';
    await saveTickets();
    ticketsDbPut=put;
    const rows=(await ticketsDbRead()).value;
    rows[1].content='new primary B';
    if(!await ticketsDbPut(rows))throw Error('fixture write failed');
    return localStorage.getItem('pendingTicketsFallback');
  });
  expect(original).toBeTruthy();
  for(let i=0;i<2;i++){
    await page.reload({waitUntil:'domcontentloaded'});
    await page.getByText('Інші варіанти',{exact:true}).click({timeout:10000});
    await page.getByText('Вирішити пізніше',{exact:true}).click({timeout:10000});
    await page.waitForFunction(()=>window.__mtAppInitDone===true);
    expect(await page.evaluate(()=>localStorage.getItem('pendingTicketsFallback'))).toBe(original);
    expect(await page.evaluate(()=>loadPendingTicketsFallback().map(t=>t.id))).toEqual(['A','B']);
    expect(await page.evaluate(()=>tickets[1].content)).toBe('new primary B');
    if(!i)expect(await page.evaluate(async()=>{tickets[0].note='QA';return saveTickets()})).toBe(true);
  }
  expect(await page.evaluate(()=>tickets[0].note)).toBe('QA');
});

test('replacement failure keeps original photo, quota failure rejects enqueue',async({page})=>{
  const result=await page.evaluate(async()=>{
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=2;
    const key=await storePhoto(canvas.toDataURL());
    tickets=[{...blankTicketObject(),id:'photo',date:'01.12.2026',time:'12:00',payment:'Готівка',photos:[key],photo:key}];
    await saveTicketsLocalOnly();
    editTicket('photo');
    calcState.photos=[];
    calcState.photo=null;
    saveTickets=async()=>false;
    await saveTicketFromForm({preventDefault(){}});
    const queue=MTDispatcherReportClient.createOutbox({
      storage:{getItem:()=>null,setItem(){throw Error('TEST_QUOTA');}},
      settings:()=>({dispatcherReportEnabled:false})
    });
    return [(await ticketsDbGet())[0].photo===key,!!await photoDbGet(key),
      queue.enqueueUpsert({id:'photo'}),queue.status().lastError];
  });
  expect(result).toEqual([true,true,false,'LOCAL_QUEUE_UNAVAILABLE']);
});

test('restore requires snapshot, journal and no pending local changes',async({page})=>{
  const result=await page.evaluate(async()=>{
    const t={...blankTicketObject(),id:'A',date:'01.12.2026',time:'12:00',payment:'Готівка'};
    tickets=[t];
    await saveTicketsLocalOnly();
    openConfirmModal=async()=>true;
    const file=new File([JSON.stringify({app:'master-tracker',backupVersion:6,
      tickets:[{...t,id:'C'}],syncJournal:{records:{}}})],'qa.json');
    const put=backupDbPut,save=syncEngine.storage.save,checks=[];
    for(const mode of ['snapshot','journal','normal','pending']){
      const messages=[];
      showToast=m=>messages.push(m);
      backupDbPut=mode==='snapshot'?async()=>false:put;
      syncEngine.storage.save=mode==='journal'?async()=>{throw Error('TEST_WRITE_FAILED');}:save;
      if(mode==='pending'){tickets[0].note='pending';await saveTickets();}
      await handleJsonImportFile(file);
      checks.push([(await ticketsDbGet())[0].id,syncEngine.pendingCount(),messages.some(m=>m.includes('✅'))]);
    }
    return checks;
  });
  expect(result).toEqual([['A',0,false],['A',0,false],['C',0,true],['C',1,false]]);
  await reload(page);
  expect(await page.evaluate(()=>[tickets[0].note,syncEngine.pendingCount()])).toEqual(['pending',1]);
});

// Pause just after a durable boundary, then discard the entire document.
for(const mode of ['save','restore']){
  test('offline restart during '+mode+' keeps one consistent version',async({page})=>{
    await page.evaluate(async mode=>{
      const t={...blankTicketObject(),id:'A',clientName:'QA',date:'01.12.2026',time:'12:00',payment:'Готівка'};
      tickets=[t];
      shifts=[{id:'S1',date:t.date,hours:4,coworker:'QA'}];
      await saveTicketsLocalOnly();
      await saveShiftsLocalOnly();
      syncTicketsSnapshot=structuredClone(tickets);
      syncShiftsSnapshot=structuredClone(shifts);
      const pause=()=>{window.atBoundary=true;return new Promise(()=>{});};
      if(mode==='save'){
        editTicket('A');
        ticketsDbPut=pause;
      }else{
        openConfirmModal=async()=>true;
        saveShiftsLocalOnly=pause;
        void handleJsonImportFile(new File([JSON.stringify({app:'master-tracker',backupVersion:6,
          tickets:[{...t,id:'B'}],shifts:[{...shifts[0],id:'S2'}],syncJournal:{records:{}}})],'qa.json'));
      }
    },mode);
    if(mode==='save'){
      await page.getByLabel('ПІБ клієнта',{exact:true}).fill('QA edited');
      await page.click('#saveTicketBtn');
    }
    await page.waitForFunction(()=>window.atBoundary);
    for(let i=0;i<2;i++){
      await reload(page);
      expect(await page.evaluate(async()=>[tickets.map(t=>[t.id,t.clientName]),shifts.map(s=>s.id),
        syncEngine.pendingCount(),MTDispatcherReport.status().unresolved,!!await MTSyncJournalStorage.recovery()
      ])).toEqual(mode==='save'?[[['A','QA edited']],['S1'],1,1,false]:[[['A','QA']],['S1'],0,0,false]);
    }
  });
}
