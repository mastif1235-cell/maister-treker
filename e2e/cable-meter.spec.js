'use strict';
const {test,expect,gotoApp}=require('./app-test');
test('offline cable meter planning, actual marks in draft and history, attach second measurement to saved ticket',async({page,appEnv,context})=>{
  await page.setViewportSize({width:390,height:780});
  const errors=await gotoApp(page,appEnv.url);
  await context.setOffline(true);
  await page.locator('#addTicketFab').click();await page.locator('[data-type="Ремонт"]').click();
  await page.locator('#f_city').fill('Тестове місто');await page.locator('#f_street').fill('Тестова');await page.locator('#f_house').fill('14');await page.locator('#f_payment').selectOption('Безкоштовно');
  await page.locator('details').filter({has:page.locator('#ticketCableMeterBtn')}).locator('summary').click();
  await page.locator('#ticketCableMeterBtn').click();
  await expect(page.locator('#cableMeterModeActual')).toBeVisible();await expect(page.locator('#cableMeterModePlan')).toBeVisible();await page.locator('#cableMeterModePlan').click();await expect(page.locator('#cableMeterModePlan')).toHaveAttribute('aria-pressed','true');
  const [startBox,arrowBox,planBox]=await page.evaluate(()=>['#cableMeterStart','#cableMeterDirectionUp','#cableMeterPlan'].map(s=>document.querySelector(s).getBoundingClientRect().toJSON()));
  expect(Math.abs(startBox.y-planBox.y)).toBeLessThan(2);expect(Math.abs(startBox.y-arrowBox.y)).toBeLessThan(2);expect(arrowBox.x).toBeGreaterThan(startBox.x+startBox.width-1);expect(planBox.x).toBeGreaterThan(arrowBox.x+arrowBox.width-1);
  await page.locator('#cableMeterStart').fill('2040');await page.locator('#cableMeterPlan').fill('400');await expect(page.locator('#cableMeterDirectionUp')).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('#cableMeterResult')).toContainText('2440');
  await page.locator('#cableMeterDirectionDown').click();await expect(page.locator('#cableMeterResult')).toContainText('1640');
  await page.locator('#cableMeterDirectionUp').click();await expect(page.locator('#cableMeterResult')).toContainText('2440');

  await page.locator('#cableMeterStart').fill('1030');
  await page.locator('#cableMeterDirectionDown').click();await expect(page.locator('#cableMeterDirectionDown')).toHaveAttribute('aria-pressed','true');
  await page.locator('#cableMeterPlan').fill('200');
  await expect(page.locator('#cableMeterResult')).toContainText('830');
  await expect(page.locator('#cableMeterEnd')).toBeHidden();
  await expect(page.locator('#cableMeterAttach')).toBeDisabled();
  await page.locator('#cableMeterProgressToggle').click();
  await page.locator('#cableMeterEnd').fill('930');
  await expect(page.locator('#cableMeterResult')).toContainText('Розмотано: 100 м');
  await expect(page.locator('#cableMeterResult')).toContainText('Залишилось: 100 м');
  await page.locator('#cableMeterProgressToggle').click();
  await expect(page.locator('#cableMeterEnd')).toBeHidden();
  await expect(page.locator('#cableMeterAttach')).toBeDisabled();
  await page.locator('#cableMeterProgressToggle').click();
  await page.locator('#cableMeterAttach').click();
  await expect(page.locator('#ticketCableMeasurements')).toContainText('1030 → 930');
  await page.locator('#saveTicketBtn').click();await expect(page.locator('#screen-tickets')).toBeVisible({timeout:20000});
  const first=await page.evaluate(()=>tickets.find(t=>t.street==='Тестова'&&t.house==='14'));expect(first.cableMeasurements[0].meters).toBe(100);expect(first.cables).toEqual([]);expect(first.sum).toBe(0);
  await page.reload();await page.waitForFunction(()=>window.__mtAppInitDone===true);
  await page.locator('.tab-btn[data-tab="tools"]').click();await page.locator('[data-tools-action="cable-meter"]').click();
  await page.locator('#cableMeterTabHistory').click();
  await expect(page.locator('#cableMeterHistory')).toContainText('1030 → 930');
  await expect(page.locator('#cableMeterCalcScreen')).toBeHidden();await page.locator('#cableMeterTabCalc').click();
  await page.locator('#cableMeterStart').fill('20');await page.locator('#cableMeterEnd').fill('65');await expect(page.locator('#cableMeterResult')).toContainText('45 м');
  await page.locator('#cableMeterAttach').click();await page.locator('#cableMeterTicketQuery').fill('Тестова 14');await page.locator('#cableMeterTicketChoices button').filter({hasText:'Тестова 14'}).first().click();
  await expect(page.locator('#screen-calculator')).toBeVisible();await expect(page.locator('#ticketCableMeasurements')).toContainText('20 → 65');
  await page.locator('#saveTicketBtn').click();await expect(page.locator('#screen-tickets')).toBeVisible({timeout:20000});
  const second=await page.evaluate(id=>tickets.find(t=>t.id===id),first.id);expect(second.cableMeasurements).toHaveLength(2);expect(second.cables).toEqual([]);expect(second.sum).toBe(0);expect(errors).toEqual([]);
});

test('two marks default: 1412 to 1468 = 56; free and partial paid meters are separate',async({page,appEnv})=>{
  await page.setViewportSize({width:390,height:780});
  await gotoApp(page,appEnv.url);
  await page.locator('#addTicketFab').click();await page.locator('[data-type="Підключення"]').click();
  await page.locator('#f_city').fill('Тестове місто');await page.locator('#f_street').fill('Тестова');await page.locator('#f_house').fill('42');await page.locator('#f_payment').selectOption('Готівка');
  await page.locator('details').filter({has:page.locator('#ticketCableMeterBtn')}).locator('summary').click();
  await page.locator('#ticketCableMeterBtn').click();
  await expect(page.locator('#cableMeterPlanFields')).toBeHidden();
  await expect(page.locator('#cableMeterPlan')).toBeHidden();
  await expect(page.locator('#cableMeterDirectionUp')).toBeHidden();
  const [start,end]=await page.evaluate(()=>['#cableMeterStart','#cableMeterEnd'].map(s=>document.querySelector(s).getBoundingClientRect().toJSON()));
  expect(Math.abs(start.y-end.y)).toBeLessThan(2);expect(end.x).toBeGreaterThan(start.x+start.width-1);
  await expect(page.locator('#cableMeterProgressToggle')).toBeHidden();
  await page.locator('#cableMeterStart').fill('1412');await page.locator('#cableMeterEnd').fill('1468');
  await expect(page.locator('#cableMeterResult')).toContainText('Розмотано: 56 м');
  await expect(page.locator('#cableMeterBillingResult')).toContainText('до оплати 0 м');
  await page.locator('#cableMeterKind').selectOption({label:'Оптика'});
  await page.locator('#cableMeterAttach').click();
  await expect(page.locator('#ticketCableMeasurements')).toContainText('до оплати 0 м');
  expect(await page.evaluate(()=>calcState.cables.find(c=>c.label==='Оптика').meters)).toBe(0);
  await page.locator('#ticketCableMeterBtn').click();
  await page.locator('#cableMeterStart').fill('1468');await page.locator('#cableMeterEnd').fill('1524');
  await page.locator('#cableMeterKind').selectOption({label:'Оптика'});await page.locator('#cableMeterFibers').selectOption('12');
  await page.locator('#cableMeterBilling').selectOption('freeLimit');
  await page.locator('#cableMeterBillingAmount').fill('6');
  await expect(page.locator('#cableMeterBillingResult')).toContainText('до оплати 50 м');
  await page.locator('#cableMeterAttach').click();
  expect(await page.evaluate(()=>calcState.cables.find(c=>c.label==='Оптика').meters)).toBe(50);
  await page.locator('#saveTicketBtn').click();await expect(page.locator('#screen-tickets')).toBeVisible({timeout:20000});
  const t=await page.evaluate(()=>tickets.find(t=>t.house==='42'));
  expect(t.cableMeasurements.map(m=>[m.meters,m.billableMeters])).toEqual([[56,0],[56,50]]);
  expect(t.cables.find(c=>c.label==='Оптика').meters).toBe(50);expect(t.cableMeasurements[1].fiberCount).toBe(12);
});

test('offline voice loop uses local pack and local voice, replies then listens, never saves automatically',async({page,appEnv,context})=>{
  await page.addInitScript(()=>{
    const mock=window.cableVoiceMock={starts:0,aborts:0,utterances:[],localChecks:[],overlap:false,availability:'available',recognition:null,speaking:false,listening:false};
    class Rec {
      constructor(){this.processLocally=false;}
      static async available(opts){mock.localChecks.push(opts);return mock.availability;}
      start(){if(!this.processLocally||mock.speaking)mock.overlap=true;mock.recognition=this;mock.listening=true;mock.starts++;setTimeout(()=>this.onaudiostart?.(),0);}
      stop(){mock.listening=false;setTimeout(()=>this.onend?.(),0);}
      abort(){mock.listening=false;mock.aborts++;}
    }
    class U {constructor(text){this.text=text;}}
    const synth={getVoices:()=>[{lang:'ru-RU',localService:true},{lang:'uk-UA',localService:false}],speak(u){if(mock.listening||!u.voice?.localService)mock.overlap=true;mock.speaking=true;mock.utterances.push(u.text);setTimeout(()=>{mock.speaking=false;u.onend?.();},50)},cancel(){mock.speaking=false}};
    Object.defineProperties(window,{SpeechRecognition:{value:Rec,configurable:true},webkitSpeechRecognition:{value:Rec,configurable:true},speechSynthesis:{value:synth,configurable:true},SpeechSynthesisUtterance:{value:U,configurable:true}});
    mock.emit=text=>{const result=[{transcript:text}];result.isFinal=true;mock.recognition.onresult?.({results:[result]});};
  });
  await page.setViewportSize({width:390,height:780});await gotoApp(page,appEnv.url);await context.setOffline(true);
  await page.locator('.tab-btn[data-tab="tools"]').click();await page.locator('[data-tools-action="cable-meter"]').click();
  await page.locator('#cableMeterModePlan').click();await page.locator('#cableMeterStart').fill('200');await page.locator('#cableMeterPlan').fill('89');
  await page.locator('#cableMeterVoiceStart').click();
  await expect(page.locator('#cableMeterVoiceStatus')).toContainText('Слухаю');
  await page.evaluate(()=>window.cableVoiceMock.emit('двести пятьдесят четыре'));
  await expect(page.locator('#cableMeterEnd')).toHaveValue('254');await expect(page.locator('#cableMeterResult')).toContainText('Залишилось: 35 м');
  await expect.poll(()=>page.evaluate(()=>window.cableVoiceMock.utterances[0])).toBe('Метка 254. Осталось 35 метров.');
  await expect.poll(()=>page.evaluate(()=>window.cableVoiceMock.starts)).toBe(2);
  await page.evaluate(()=>window.cableVoiceMock.emit('какая последняя метка'));
  await expect.poll(()=>page.evaluate(()=>window.cableVoiceMock.utterances[1])).toBe('Конечная метка: 289.');
  await expect.poll(()=>page.evaluate(()=>window.cableVoiceMock.starts)).toBe(3);
  await page.evaluate(()=>window.cableVoiceMock.emit('254 или 255'));
  await expect.poll(()=>page.evaluate(()=>window.cableVoiceMock.utterances[2])).toContain('Не распознал');
  await expect(page.locator('#cableMeterEnd')).toHaveValue('254');
  await expect.poll(()=>page.evaluate(()=>window.cableVoiceMock.starts)).toBe(4);
  await page.locator('#modalCloseBtn').click();await expect.poll(()=>page.evaluate(()=>window.cableVoiceMock.aborts)).toBe(1);
  const m=await page.evaluate(()=>({starts:window.cableVoiceMock.starts,checks:window.cableVoiceMock.localChecks,overlap:window.cableVoiceMock.overlap,tickets:tickets.length}));
  expect(m.overlap).toBe(false);expect(m.checks[0].processLocally).toBe(true);expect(m.tickets).toBe(0);
  await page.locator('[data-tools-action="cable-meter"]').click();await page.locator('#cableMeterModePlan').click();await page.locator('#cableMeterStart').fill('200');await page.locator('#cableMeterPlan').fill('89');
  await page.evaluate(()=>window.cableVoiceMock.availability='unavailable');await page.locator('#cableMeterVoiceStart').click();
  await expect(page.locator('#cableMeterVoiceStatus')).toContainText('Мовний пакет ще не встановлено');expect(await page.evaluate(()=>window.cableVoiceMock.starts)).toBe(4);
});

test('numeric field microphones target both modes offline before any values exist; no spoken playback required',async({page,appEnv,context})=>{
 await page.addInitScript(()=>{
  const mock=window.fieldMic={starts:0,aborts:0,r:null,checks:[]};
  class Rec{constructor(){this.processLocally=false;}static async available(opts){mock.checks.push(opts);return 'available';}start(){mock.r=this;mock.starts++;setTimeout(()=>this.onaudiostart?.(),0);}stop(){setTimeout(()=>this.onend?.(),0);}abort(){mock.aborts++;}}
  Object.defineProperties(window,{SpeechRecognition:{value:Rec,configurable:true},webkitSpeechRecognition:{value:Rec,configurable:true},speechSynthesis:{value:{getVoices:()=>[],speak(){throw Error('TTS should not be used for a field')}},configurable:true}});
  mock.emit=text=>{const result=[{transcript:text}];result.isFinal=true;mock.r.onresult?.({results:[result]});};
 });
 await page.setViewportSize({width:390,height:780});await gotoApp(page,appEnv.url);await context.setOffline(true);
 await page.locator('.tab-btn[data-tab="tools"]').click();await page.locator('[data-tools-action="cable-meter"]').click();
 const mic=key=>page.locator('[data-cable-voice-field="cableMeter'+key+'"]');
 const status=page.locator('#cableMeterVoiceStatus');
 // Neither mode asks the user to input a number before pressing the microphone.
 await expect(page.locator('#cableMeterStart')).toHaveValue('');await expect(mic('Start')).toBeVisible();await expect(mic('End')).toBeVisible();
 await page.locator('#cableMeterStart').focus();await mic('Start').click();await expect(status).toContainText('Слухаю: Початкова мітка');await expect(mic('Start')).toHaveAttribute('aria-pressed','true');
 await page.evaluate(()=>fieldMic.emit('тысяча четыреста двенадцать'));await expect(page.locator('#cableMeterStart')).toHaveValue('1412');await expect(status).toContainText('1412 м');await expect(mic('Start')).toHaveAttribute('aria-pressed','false');
 await mic('End').click();await expect(status).toContainText('Слухаю: Кінцева мітка');await page.evaluate(()=>fieldMic.emit('тысяча четыреста шестьдесят восемь'));await expect(page.locator('#cableMeterEnd')).toHaveValue('1468');await expect(page.locator('#cableMeterResult')).toContainText('56 м');
 await mic('Start').click();await expect(status).toContainText('Слухаю');await page.evaluate(()=>fieldMic.emit('пятнадцать двадцать пять'));await expect(page.locator('#cableMeterStart')).toHaveValue('1525');
 await mic('End').click();await expect(status).toContainText('Слухаю');await page.evaluate(()=>fieldMic.emit('тринадцать пятьсот пятнадцать'));await expect(page.locator('#cableMeterEnd')).toHaveValue('13515');await expect(page.locator('#cableMeterResult')).toContainText('11990 м');
 await page.locator('#cableMeterModePlan').click();await expect(mic('Plan')).toBeVisible();await expect(mic('End')).toBeHidden();
 await mic('Start').click();await expect(status).toContainText('Слухаю');await page.evaluate(()=>fieldMic.emit('двести'));await expect(page.locator('#cableMeterStart')).toHaveValue('200');
 await mic('Plan').click();await expect(status).toContainText('Слухаю: Потрібна довжина');await page.evaluate(()=>fieldMic.emit('восемьдесят девять'));await expect(page.locator('#cableMeterPlan')).toHaveValue('89');await expect(page.locator('#cableMeterResult')).toContainText('289');
 await page.locator('#cableMeterProgressToggle').click();await mic('End').click();await expect(status).toContainText('Слухаю: Поточна мітка');await page.evaluate(()=>fieldMic.emit('двести пятьдесят четыре'));await expect(page.locator('#cableMeterEnd')).toHaveValue('254');await expect(page.locator('#cableMeterResult')).toContainText('Залишилось: 35 м');
 await mic('End').click();await expect(status).toContainText('Слухаю');await page.evaluate(()=>fieldMic.emit('254 или 255'));await expect(status).toContainText('Не вдалося визначити одне число');await expect(page.locator('#cableMeterEnd')).toHaveValue('254');
 await mic('Plan').click();await expect(status).toContainText('Слухаю');await page.locator('#cableMeterModeActual').click();await expect(mic('Plan')).toBeHidden();await expect(mic('Start')).toHaveAttribute('aria-pressed','false');
 expect(await page.evaluate(()=>({local:fieldMic.checks.every(x=>x.processLocally),tickets:tickets.length,abort:fieldMic.aborts}))).toEqual({local:true,tickets:0,abort:1});
});

test('standalone history saves offline, persists after reload and shares selected or all records',async({page,appEnv,context})=>{
  await page.addInitScript(()=>{Object.defineProperty(navigator,'share',{configurable:true,value:async payload=>{window.sharedMeasurements=payload;}});});
  await gotoApp(page,appEnv.url);await context.setOffline(true);
  const open=async()=>{await page.locator('.tab-btn[data-tab="tools"]').click();await page.locator('[data-tools-action="cable-meter"]').click();};
  await open();
  await page.locator('#cableMeterStart').fill('1412');await page.locator('#cableMeterEnd').fill('1468');await page.locator('#cableMeterFibers').selectOption('12');
  await page.locator('#cableMeterSaveHistory').click();await expect(page.locator('#cableMeterSaveHistory')).toBeDisabled();
  await page.locator('#cableMeterStart').fill('100');await page.locator('#cableMeterEnd').fill('120');await page.locator('#cableMeterFibers').selectOption('1');
  await page.locator('#cableMeterSaveHistory').click();
  expect(await page.evaluate(()=>settings.cableMeterHistory.length)).toBe(2);
  await page.reload();await page.waitForFunction(()=>window.__mtAppInitDone===true);await open();
  await page.locator('#cableMeterTabHistory').click();
  await expect(page.locator('#cableMeterHistoryCount')).toContainText('Записів: 2');
  await page.locator('#cableMeterHistory label').filter({hasText:'1412'}).locator('input').check();
  await page.locator('#cableMeterHistoryShare').click();
  const first=await page.evaluate(()=>window.sharedMeasurements.text);
  expect(first).toContain('1412');expect(first).toContain('12 волокон');expect(first).not.toContain('100 → 120');expect(first).toContain('Разом фактично: 56 м');
  await page.locator('#cableMeterHistoryAll').click();await page.locator('#cableMeterHistoryShare').click();
  const all=await page.evaluate(()=>window.sharedMeasurements.text);
  expect(all).toContain('Разом фактично: 76 м');
  await page.locator('#cableMeterHistoryQuery').fill('1412');
  await expect(page.locator('#cableMeterHistoryShare')).toBeDisabled();
  await page.locator('#cableMeterHistoryAll').click();await expect(page.locator('#cableMeterHistoryPreview')).not.toHaveValue(/100 → 120/);
  expect(await page.evaluate(()=>tickets.length)).toBe(0);
  await page.locator('#cableMeterTabCalc').click();await page.locator('#cableMeterStart').fill('500');await page.locator('#cableMeterEnd').fill('550');await page.locator('#cableMeterFibers').selectOption('other');await page.locator('#cableMeterFiberOther').fill('24');await page.locator('#cableMeterSaveHistory').click();expect(await page.evaluate(()=>settings.cableMeterHistory.at(-1).fiberCount)).toBe(24);
});


test('history is a separate screen with bounded pages, fiber filter and sorting for 60 records',async({page,context,appEnv})=>{
  await page.setViewportSize({width:390,height:780});
  await gotoApp(page,appEnv.url);await context.setOffline(true);
  await page.evaluate(()=>{
    settings.cableMeterHistory=Array.from({length:60},(_,i)=>({id:'record-'+i,start:1000+i,end:1001+2*i,direction:'up',fiberCount:i%2?12:1,kind:'Оптика',billableMeters:0,recordedAt:new Date(Date.UTC(2026,11,24,8,0,i)).toISOString()}));saveSettings();
  });
  await page.locator('.tab-btn[data-tab="tools"]').click();await page.locator('[data-tools-action="cable-meter"]').click();
  await page.locator('#cableMeterStart').fill('200');await page.locator('#cableMeterEnd').fill('250');
  await page.locator('#cableMeterFibers').selectOption('other');await expect(page.locator('#cableMeterFiberOther')).toBeVisible();await expect(page.locator('#cableMeterSaveHistory')).toBeDisabled();await page.locator('#cableMeterFiberOther').fill('0');await expect(page.locator('#cableMeterSaveHistory')).toBeDisabled();await page.locator('#cableMeterFiberOther').fill('24');await expect(page.locator('#cableMeterSaveHistory')).toBeEnabled();
  await page.locator('#cableMeterFibers').selectOption('8');await expect(page.locator('#cableMeterFiberOther')).toBeHidden();await expect(page.locator('#cableMeterSaveHistory')).toBeEnabled();
  await page.locator('#cableMeterTabHistory').click();await expect(page.locator('#cableMeterCalcScreen')).toBeHidden();
  await expect(page.locator('#cableMeterHistory label')).toHaveCount(8);
  await expect(page.locator('#cableMeterHistoryPage')).toHaveText('1 / 8');await expect(page.locator('#cableMeterHistoryCount')).toContainText('Записів: 60');
  await page.locator('#cableMeterHistory label input').first().check();
  await page.locator('#cableMeterHistoryMore').click();await expect(page.locator('#cableMeterHistoryPage')).toHaveText('2 / 8');
  await page.locator('#cableMeterHistory label input').first().check();await expect(page.locator('#cableMeterHistoryCount')).toContainText('Вибрано: 2');
  await page.locator('#cableMeterHistorySort').selectOption('meters');
  await expect(page.locator('#cableMeterHistory label').first()).toContainText('60 м фактично');
  await page.locator('#cableMeterHistoryFiberFilter').selectOption('1');await expect(page.locator('#cableMeterHistoryCount')).toContainText('Записів: 30');
  await expect(page.locator('#cableMeterHistoryCount')).toContainText('Вибрано: 0');
  await page.locator('#cableMeterHistoryAll').click();await expect(page.locator('#cableMeterHistoryCount')).toContainText('Вибрано: 30');
  const preview=await page.locator('#cableMeterHistoryPreview').inputValue();expect(preview).not.toContain('12 волокон');expect(preview).toContain('1 волокон');
  await page.locator('#cableMeterTabCalc').click();await expect(page.locator('#cableMeterHistoryScreen')).toBeHidden();
  await expect(page.locator('#cableMeterStart')).toHaveValue('200');await expect(page.locator('#cableMeterFibers')).toHaveValue('8');
  const width=await page.locator('#modalBody').evaluate(el=>({client:el.clientWidth,scroll:el.scrollWidth}));expect(width.scroll).toBeLessThanOrEqual(width.client+1);
});

test('screenshot regression: 171 existing optical metres replaced by 15 paid out of 115, correct price and defaults',async({page,appEnv,context})=>{
 await page.setViewportSize({width:390,height:780});await gotoApp(page,appEnv.url);await context.setOffline(true);
 await page.locator('#addTicketFab').click();await page.locator('[data-type="Підключення"]').click();
 await page.locator('#f_city').fill('Тест');await page.locator('#f_street').fill('Тестова');await page.locator('#f_house').fill('99');
 await page.locator('#f_payment').selectOption('Готівка');
 await page.locator('details').filter({has:page.locator('#ticketCableMeterBtn')}).locator('summary').click();
 const optical=page.locator('.cab-row').filter({hasText:'Оптика'});
 await optical.locator('.cab-meters').fill('171');await optical.locator('.cab-price').fill('10');
 await page.locator('#ticketCableMeterBtn').click();
 await expect(page.locator('#cableMeterKind')).toHaveValue('Оптика');await expect(page.locator('#cableMeterFibers')).toHaveValue('1');
 await page.locator('#cableMeterStart').fill('385');await page.locator('#cableMeterEnd').fill('500');
 await page.locator('#cableMeterBilling').selectOption('freeLimit');await page.locator('#cableMeterBillingAmount').fill('100');
 await expect(page.locator('#cableMeterBillingResult')).toContainText('Фактично 115 м · до оплати 15 м');
 await expect(page.locator('#cableMeterBillingResult')).toContainText('171 м → 15 платних м');
 await page.locator('#cableMeterAttach').click();
 await expect(optical.locator('.cab-meters')).toHaveValue('15');await expect(page.locator('#cablesSummary')).toContainText('150');
 await expect(page.locator('#ticketCableMeasurements')).toContainText('115 м фактично');await expect(page.locator('#ticketCableMeasurements')).toContainText('до оплати 15 м');
 // Reopen a previously mispriced ticket exactly like the screenshot (186, one saved 15m measurement).
 await page.evaluate(()=>{calcState.cables.find(c=>c.label==='Оптика').meters=186;renderCablesList();computeTotal();mtRenderCableMeasurements();});
 await page.locator('#ticketCableMeasurements button').filter({hasText:'оплата за мітками 15 м (зараз 186 м)'}).click();
 await page.getByRole('button',{name:'Перерахувати',exact:true}).click();
 await expect(optical.locator('.cab-meters')).toHaveValue('15');await expect(page.locator('#cablesSummary')).toContainText('150');
 await page.locator('#saveTicketBtn').click();await expect(page.locator('#screen-tickets')).toBeVisible({timeout:20000});
 const t=await page.evaluate(()=>tickets.find(t=>t.house==='99'));expect(t.cables.find(c=>c.label==='Оптика').meters).toBe(15);expect(t.cableMeasurements[0].fiberCount).toBe(1);
});

test('phone widths: symmetric direction buttons, numeric fields and history without horizontal overflow',async({page,appEnv,context})=>{
 await gotoApp(page,appEnv.url);await context.setOffline(true);
 await page.locator('.tab-btn[data-tab="tools"]').click();await page.locator('[data-tools-action="cable-meter"]').click();
 await page.locator('#cableMeterModePlan').click();await page.locator('#cableMeterStart').fill('13515');await page.locator('#cableMeterPlan').fill('400');
 const rect=id=>page.locator(id).boundingBox();
 const within=async()=>{const m=await page.locator('#modalBody').evaluate(el=>({w:el.clientWidth,s:el.scrollWidth}));expect(m.s).toBeLessThanOrEqual(m.w+1);};
 for(const width of [320,360,390,430,768]){
  await page.setViewportSize({width,height:850});
  const start=await rect('#cableMeterStart'),end=await rect('#cableMeterPlan'),up=await rect('#cableMeterDirectionUp'),down=await rect('#cableMeterDirectionDown'),mic1=await rect('[data-cable-voice-field="cableMeterStart"]'),mic2=await rect('[data-cable-voice-field="cableMeterPlan"]');
  expect(Math.abs(start.y-end.y)).toBeLessThan(2);expect(Math.abs(start.y-up.y)).toBeLessThan(2);
  expect(Math.abs(mic1.y-down.y)).toBeLessThan(2);expect(Math.abs(mic1.y-mic2.y)).toBeLessThan(2);
  expect(Math.abs(start.width-end.width)).toBeLessThan(2);expect(up.height).toBe(44);expect(down.height).toBe(44);
  expect(up.x-start.x-start.width).toBeCloseTo(8,0);expect(end.x-up.x-up.width).toBeCloseTo(8,0);await within();
  const original=[start,end,mic1,mic2];
  await page.locator('#cableMeterModeActual').click();
  await expect(page.locator('#cableMeterDirectionWrap')).not.toBeVisible();
  await expect(page.locator('#cableMeterMarks .cable-meter-direction')).toHaveCount(0);
  const actual=await Promise.all(['#cableMeterStart','#cableMeterEnd','[data-cable-voice-field="cableMeterStart"]','[data-cable-voice-field="cableMeterEnd"]'].map(rect));
  for(let i=0;i<actual.length;i++)for(const key of ['y','height'])expect(Math.abs(original[i][key]-actual[i][key]),width+'px: '+i+' '+key).toBeLessThan(1);
  expect(actual[0].x).toBeCloseTo(start.x,0);
  expect(actual[1].x+actual[1].width).toBeCloseTo(end.x+end.width,0);
  expect(actual[1].x-actual[0].x-actual[0].width).toBeCloseTo(8,0);
  expect(actual[0].width).toBeCloseTo(actual[1].width,0);
  expect(actual[0].width).toBeGreaterThan(start.width);
  for(let i=0;i<2;i++){expect(actual[i+2].x).toBeCloseTo(actual[i].x,0);expect(actual[i+2].width).toBeCloseTo(actual[i].width,0);}
  for(const box of actual)expect(box.height).toBe(44);
  expect(actual[2].y-actual[0].y-actual[0].height).toBe(4);
  expect(actual[3].y-actual[1].y-actual[1].height).toBe(4);
  await within();
  await page.locator('#cableMeterModePlan').click();
 }
 await page.setViewportSize({width:320,height:720});await page.locator('#cableMeterDirectionDown').click();await expect(page.locator('#cableMeterResult')).toContainText('13115');
 await page.locator('#cableMeterModeActual').click();await page.locator('#cableMeterEnd').fill('13500');await expect(page.locator('#cableMeterResult')).toContainText('Зменшення');await expect(page.locator('#cableMeterResult')).toContainText('15 м');await page.locator('#cableMeterEnd').fill('13530');await expect(page.locator('#cableMeterResult')).toContainText('Збільшення');await expect(page.locator('#cableMeterResult')).toContainText('15 м');await within();
 await page.locator('#cableMeterSaveHistory').click();await page.locator('#cableMeterTabHistory').click();await expect(page.locator('#cableMeterHistory')).toContainText('13515');await within();
});

test('save one mark in a ticket, reopen offline and complete the same measurement',async({page,appEnv,context})=>{
 await page.setViewportSize({width:360,height:850});await gotoApp(page,appEnv.url);await context.setOffline(true);
 await page.locator('#addTicketFab').click();await page.locator('[data-type="Підключення"]').click();
 await page.locator('#f_city').fill('Тест');await page.locator('#f_street').fill('Тестова');await page.locator('#f_house').fill('78');await page.locator('#f_payment').selectOption('Готівка');
 const details=page.locator('details').filter({has:page.locator('#ticketCableMeterBtn')});
 await details.locator('summary').click();
 const optical=page.locator('.cab-row').filter({hasText:'Оптика'});await optical.locator('.cab-meters').fill('7');await optical.locator('.cab-price').fill('10');
 await page.locator('#ticketCableMeterBtn').click();await page.locator('#cableMeterStart').fill('385');await page.locator('#cableMeterFibers').selectOption('4');
 await expect(page.locator('#cableMeterAttach')).toHaveText('Зберегти початкову мітку');await expect(page.locator('#cableMeterBillingWrap')).toBeHidden();
 await page.locator('#cableMeterAttach').click();await expect(page.locator('#ticketCableMeasurements')).toContainText('385 м · Очікує кінцеву мітку');await expect(optical.locator('.cab-meters')).toHaveValue('7');
 await page.locator('#saveTicketBtn').click();await expect(page.locator('#screen-tickets')).toBeVisible({timeout:20000});
 const saved=await page.evaluate(()=>tickets.find(t=>t.house==='78'));expect(saved.cablePendingMeasurements).toHaveLength(1);expect(saved.cableMeasurements||[]).toHaveLength(0);expect(saved.cables.find(c=>c.label==='Оптика').meters).toBe(7);
 await page.reload();await page.waitForFunction(()=>window.__mtAppInitDone===true);
 await page.evaluate(id=>editTicket(id),saved.id);
 if(!await details.evaluate(el=>el.open))await details.locator('summary').click();
 await expect(page.locator('#ticketCableMeasurements')).toContainText('385 м · Очікує кінцеву мітку');
 await page.getByRole('button',{name:'Додати кінцеву мітку',exact:true}).click();
 await expect(page.locator('#cableMeterStart')).toHaveValue('385');await expect(page.locator('#cableMeterEnd')).toHaveValue('');await expect(page.locator('#cableMeterFibers')).toHaveValue('4');
 await page.locator('#cableMeterEnd').fill('500');await expect(page.locator('#cableMeterResult')).toContainText('115 м');await page.locator('#cableMeterBilling').selectOption('freeLimit');await page.locator('#cableMeterBillingAmount').fill('100');
 await expect(page.locator('#cableMeterBillingResult')).toContainText('до оплати 15 м');
 await page.locator('#cableMeterAttach').click();await expect(page.locator('#ticketCableMeasurements')).not.toContainText('Очікує кінцеву мітку');await expect(page.locator('#ticketCableMeasurements')).toContainText('115 м фактично');await expect(optical.locator('.cab-meters')).toHaveValue('15');
 await page.locator('#saveTicketBtn').click();await expect(page.locator('#screen-tickets')).toBeVisible({timeout:20000});
 const complete=await page.evaluate(id=>tickets.find(t=>t.id===id),saved.id);expect(complete.cablePendingMeasurements).toEqual([]);expect(complete.cableMeasurements).toHaveLength(1);expect(complete.cableMeasurements[0].id).toBe(saved.cablePendingMeasurements[0].id);expect(complete.cableMeasurements[0].meters).toBe(115);expect(complete.cables.find(c=>c.label==='Оптика').meters).toBe(15);
});

test('history filters are equal and full width, presets exist even with empty history',async({page,appEnv,context})=>{
 await gotoApp(page,appEnv.url);await context.setOffline(true);await page.locator('.tab-btn[data-tab="tools"]').click();await page.locator('[data-tools-action="cable-meter"]').click();await page.locator('#cableMeterTabHistory').click();
 const filter=page.locator('#cableMeterHistoryFiberFilter');
 const values=()=>filter.locator('option').evaluateAll(x=>x.map(o=>o.value));
 expect(await values()).toEqual(['','1','2','4','8','12','other','unknown']);
 await filter.selectOption('8');await expect(page.locator('#cableMeterHistoryCount')).toContainText('Записів: 0');await filter.selectOption('');
 for(const width of [320,360,390,430,768]){
  await page.setViewportSize({width,height:850});
  const [q,s,f]=await Promise.all(['#cableMeterHistoryQuery','#cableMeterHistorySort','#cableMeterHistoryFiberFilter'].map(sel=>page.locator(sel).boundingBox()));
  expect(q.x).toBeCloseTo(s.x,0);expect(q.x+q.width).toBeCloseTo(f.x+f.width,0);expect(s.width).toBeCloseTo(f.width,0);expect(s.y).toBeCloseTo(f.y,0);expect(s.height).toBe(f.height);expect(f.x-s.x-s.width).toBeCloseTo(8,0);
  const m=await page.locator('#modalBody').evaluate(e=>({s:e.scrollWidth,w:e.clientWidth}));expect(m.s).toBeLessThanOrEqual(m.w+1);
 }
 await page.evaluate(()=>{settings.cableMeterHistory=[{id:'custom',start:30,end:50,direction:'up',fiberCount:24,kind:'Оптика'}];saveSettings();});
 await page.locator('#cableMeterTabCalc').click();await page.locator('#cableMeterTabHistory').click();expect(await values()).toContain('24');
 await filter.selectOption('other');await expect(page.locator('#cableMeterHistory')).toContainText('24 волокон');await filter.selectOption('1');await expect(page.locator('#cableMeterHistory')).toContainText('За вибраними фільтрами');
});

test('cable voice language is saved under settings; calculation has no language panel',async({page,appEnv,context})=>{
 await page.addInitScript(()=>{class Rec{constructor(){this.processLocally=false;}static async available(o){return 'available';}start(){window.cableChosenLanguage=this.lang;setTimeout(()=>this.onaudiostart?.(),0);}abort(){}};Object.defineProperties(window,{SpeechRecognition:{value:Rec,configurable:true},webkitSpeechRecognition:{value:Rec,configurable:true}});});
 await gotoApp(page,appEnv.url);await context.setOffline(true);
 await page.locator('.tab-btn[data-tab="settings"]').click();await page.getByRole('button',{name:/Голос офлайн/}).click();await page.locator('#mtVoicePackages summary').click();
 await expect(page.locator('#mtCableVoiceLanguageSetting')).toHaveValue('ru-RU');await page.locator('#mtCableVoiceLanguageSetting').selectOption('uk-UA');
 expect(await page.evaluate(()=>settings.cableMeterVoiceLanguage)).toBe('uk-UA');
 await page.reload();await page.waitForFunction(()=>window.__mtAppInitDone===true);
 await page.locator('.tab-btn[data-tab="tools"]').click();await page.locator('[data-tools-action="cable-meter"]').click();
 await expect(page.locator('#cableMeterVoice')).toHaveCount(0);await expect(page.locator('#cableMeterVoiceStart')).toBeHidden();
 await page.locator('[data-cable-voice-field="cableMeterStart"]').click();await expect.poll(()=>page.evaluate(()=>window.cableChosenLanguage)).toBe('uk-UA');
 await page.locator('#cableMeterModePlan').click();await expect(page.locator('#cableMeterVoiceStart')).toBeVisible();
});
