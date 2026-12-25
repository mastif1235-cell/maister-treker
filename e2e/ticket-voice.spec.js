'use strict';
const {test,expect,gotoApp,waitServiceWorkerCacheReady}=require('./app-test');
async function useDirectory(page){
  await page.addInitScript(()=>{
    if(!localStorage.getItem('settings'))localStorage.setItem('settings',JSON.stringify({
      cities:['Дніпро','Таромське'],streets:{'Дніпро':['Вул. Тестова'],'Таромське':['Вул. Тестовя']}
    }));
  });
}
// Explicit opt-in in an isolated browser fixture; production has no user toggle.
async function voice(page){
  await page.evaluate(()=>sessionStorage.setItem("mtTicketVoiceDevTest","1"));
  await page.locator('#addTicketFab').click();
  await expect(page.getByRole('heading',{name:'Оберіть тип заявки'})).toBeVisible();
  for(const label of ['Підключення','Ремонт','Інше'])await expect(page.locator('[data-type="'+label+'"].ticket-type-pick-btn')).toBeVisible();
  await page.locator('#voiceTicketFab').click();
}
test('voice menu fills exact existing street, MAC and name without saving',async({page,appEnv})=>{
  await page.setViewportSize({width:320,height:720});
  await useDirectory(page);
  await page.addInitScript(()=>{
    window.fakeVoice={starts:0,local:false};
    class FakeSpeech {
      static async available(){return 'available';}
      processLocally=false;
      start(){
        window.fakeVoice.starts++;window.fakeVoice.local=this.processLocally;
        setTimeout(()=>{
          this.onstart?.();
          this.onresult?.({results:[Object.assign([{transcript:'Ремонт. Місто Дніпро, вулиця Тестова, будинок 12, квартира 7, ПІБ Тестовий Іван, мак ей бі сі ді і еф 1 2 3 4 5 6, оплата готівкою'}],{isFinal:true})]});
          this.onend?.();
        },15);
      }
      abort(){}
    }
    Object.defineProperty(window,'SpeechRecognition',{value:FakeSpeech});
  });
  const errors=await gotoApp(page,appEnv.url);
  await expect(page.locator('#voiceTicketFab')).toHaveCount(0);
  const baseline=await page.evaluate(()=>({size:tickets.length,book:JSON.stringify(settings.addressBook)}));
  await voice(page);
  await page.locator('#ticketVoiceRecord').click();
  await expect(page.locator('#ticketVoiceText')).toHaveValue(/Ремонт/);
  await page.locator('#ticketVoiceApply').click();
  await expect(page.locator('#ticketVoiceMain')).toHaveCount(0);
  expect(await page.evaluate(()=>window.fakeVoice.local)).toBe(true);
  await expect(page.locator('#f_city')).toHaveValue('Дніпро');
  await expect(page.locator('#f_street')).toHaveValue('Вул. Тестова');
  await expect(page.locator('#f_house')).toHaveValue('12');
  await expect(page.locator('#f_apartment')).toHaveValue('7');
  await expect(page.locator('#f_client')).toHaveValue('Тестовий Іван');
  await expect(page.locator('#f_mac')).toHaveValue('ABCDEF123456');
  expect(await page.evaluate(()=>({size:tickets.length,book:JSON.stringify(settings.addressBook)}))).toEqual(baseline);
  expect(errors).toEqual([]);
});
test('a one-letter mistake never creates a street: user selects a match in the same city',async({page,appEnv})=>{
  await useDirectory(page);
  await page.addInitScript(()=>{
    window.voiceStarted=0;
    class FakeSpeech {static async available(){return 'unavailable';} processLocally=false;start(){window.voiceStarted++;}abort(){}}
    Object.defineProperty(window,'SpeechRecognition',{value:FakeSpeech});
  });
  await gotoApp(page,appEnv.url);await voice(page);
  const before=await page.evaluate(()=>JSON.stringify(settings.addressBook));
  await page.locator('#ticketVoiceRecord').click();
  await expect(page.locator('#ticketVoiceStatus')).toContainText('Завантажте мовний пакет у Налаштування');
  expect(await page.evaluate(()=>window.voiceStarted)).toBe(0);
  await page.locator('#ticketVoiceText').fill('Ремонт, місто Дніпро, вулиця Тестовя, будинок 12, оплата готівкою');
  await page.context().setOffline(true);
  await page.locator('#ticketVoiceApply').click();
  await expect(page.locator('#f_street')).toHaveValue('');
  await expect(page.locator('#f_house')).toHaveValue('12');
  await page.locator('#f_street').fill('Тестовкя');
  await page.locator('#f_house').focus();
  await page.locator('#saveTicketBtn').click();
  await expect(page.locator('#toastRoot')).toContainText('оберіть відомі місто й вулицю');
  expect(await page.evaluate(()=>tickets.length)).toBe(0);
  expect(await page.evaluate(()=>JSON.stringify(settings.addressBook))).toBe(before);
  await page.locator('#f_street').fill('Вул. Тестова');
  await page.getByRole('option',{name:'Вул. Тестова',exact:true}).click();
  await page.locator('#saveTicketBtn').click();
  await expect.poll(()=>page.evaluate(()=>tickets.length)).toBe(1);
  expect(await page.evaluate(()=>[tickets[0].street,tickets[0]._voiceDirectoryOnly])).toEqual(['Вул. Тестова',undefined]);
  expect(await page.evaluate(()=>JSON.stringify(settings.addressBook))).toBe(before);
});

test('empty mic gives a useful message and the private example button opens a draft',async({page,appEnv})=>{
  await useDirectory(page);
  await page.addInitScript(()=>{
    sessionStorage.setItem('mtVoiceTest','1');
    class FakeSpeech {
      processLocally=false;
      static async available(){return 'available';}
      start(){setTimeout(()=>{this.onstart?.();this.onend?.();},5);}
      abort(){}
    }
    Object.defineProperty(window,'SpeechRecognition',{value:FakeSpeech});
  });
  await gotoApp(page,appEnv.url);await voice(page);
  await page.locator('#ticketVoiceRecord').click();
  await expect(page.locator('#ticketVoiceStatus')).toContainText('не повернув текст');
  await expect(page.locator('#ticketVoiceText')).toHaveValue('');
  await page.locator('#ticketVoiceApply').click();
  await expect(page.locator('#ticketVoiceStatus')).toContainText('Немає тексту');
  await page.locator('#ticketVoiceGear').click();
  await page.locator('#ticketVoiceExample').click();
  await expect(page.locator('#ticketVoicePreview')).toContainText('Пайка оптичного кабелю');
  await page.locator('#ticketVoiceApply').click();
  await expect(page.locator('#f_mac')).toHaveValue('AA1234567890');
  await expect(page.locator('#f_street')).toHaveValue('Вул. Тестова');
  await expect(page.locator('#f_house')).toHaveValue('7');
  await expect(page.locator('#f_type')).toHaveValue('Ремонт');
  expect(await page.evaluate(()=>calcState.equipment.filter(x=>x.checked).map(e=>e.id))).toEqual(['onu']);
  expect(await page.evaluate(()=>calcState.presetWorks.filter(w=>w.checked).map(w=>[w.id,w.price,w.qty]))).toEqual([['optic_splice',100,1]]);
  expect(await page.evaluate(()=>tickets.length)).toBe(0);
});

test('one mic waits for real audio, with online mode and language saved under the gear',async({page,appEnv})=>{
  await page.setViewportSize({width:320,height:660});
  await page.addInitScript(()=>{
    window.fakeStart=null;
    class FakeSpeech {
      static async available(){return 'unavailable';}
      processLocally=false;
      start(){window.fakeStart=this;this.onstart?.();}
      stop(){this.onaudioend?.();}
      abort(){}
    }
    Object.defineProperty(window,'SpeechRecognition',{value:FakeSpeech});
  });
  await gotoApp(page,appEnv.url);await voice(page);
  await expect(page.locator('#ticketVoiceSettings')).toBeHidden();
  await expect(page.locator('#ticketVoiceRecord')).toBeVisible();
  expect(await page.evaluate(()=>window.fakeStart)).toBeNull();
  await page.locator('#ticketVoiceGear').click();
  await page.locator('#ticketVoiceLang').selectOption('ru-RU');
  await page.locator('#ticketVoiceMode').selectOption('online');
  await expect(page.locator('#ticketVoiceModeHelp')).toContainText('Аудіо може передаватися');
  await page.locator('#ticketVoiceSaveSettings').click();
  await expect(page.locator('#ticketVoiceSettings')).toBeHidden();
  await page.locator('#modalCloseBtn').click();
  await page.reload();await page.waitForFunction(()=>window.__mtAppInitDone===true);await voice(page);
  await expect(page.locator('#ticketVoiceSettings')).toBeHidden();
  await page.locator('#ticketVoiceRecord').click();
  await expect(page.locator('#ticketVoiceStatus')).toContainText('ще не слухає');
  expect(await page.evaluate(()=>[window.fakeStart.lang,window.fakeStart.processLocally])).toEqual(['ru-RU',false]);
  await page.evaluate(()=>window.fakeStart.onaudiostart());
  await expect(page.locator('#ticketVoiceRecord')).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('#ticketVoiceStatus')).toContainText('Говоріть');
  await page.locator('#ticketVoiceRecord').click();
  await expect(page.locator('#ticketVoiceStatus')).toContainText('Розпізнаю текст');
  await page.evaluate(()=>{
    window.fakeStart.onresult({results:[[{transcript:'Ремонт, ФИО Иван Тестовый'}]]});
    window.fakeStart.onend();
  });
  await expect(page.locator('#ticketVoiceText')).toHaveValue('Ремонт, ФИО Иван Тестовый');
  await expect(page.locator('#ticketVoiceRecord')).toHaveAttribute('aria-pressed','false');
});


test('unclear type and address remain editable in the normal form with no extra dialog',async({page,appEnv})=>{
  await useDirectory(page);await gotoApp(page,appEnv.url);await voice(page);
  await page.locator('#ticketVoiceText').fill('Дніпро, вулиця Невідома 32, ПІБ Іван Тестовий, оплата готівкою');
  await page.locator('#ticketVoiceApply').click();
  await expect(page.locator('#ticketVoiceMain')).toHaveCount(0);
  await expect(page.locator('#f_type')).toHaveValue('');
  expect(await page.evaluate(()=>calcState.equipment.filter(w=>w.checked))).toEqual([]);
  await expect(page.locator('#f_house')).toHaveValue('');
  await expect(page.locator('#f_street')).toHaveValue('');
  await expect(page.locator('#voiceDraftReview')).toContainText('Тип роботи');
  await page.locator('#saveTicketBtn').click();
  await expect(page.locator('#toastRoot')).toContainText('Оберіть тип роботи');
  await page.locator('#f_type').selectOption('Ремонт');
  await page.locator('#f_street').fill('Невідома');
  await page.locator('#f_house').focus();
  await page.locator('#saveTicketBtn').click();
  await expect(page.locator('#toastRoot')).toContainText('оберіть відомі місто й вулицю');
  expect(await page.evaluate(()=>tickets.length)).toBe(0);
});

test('natural corrected speech fills repair, router price and splice without adding ONU',async({page,appEnv})=>{
  await useDirectory(page);
  await gotoApp(page,appEnv.url);await voice(page);
  await page.locator('#ticketVoiceText').fill('Квартира сім, улица тестова, город Днепр, номер дома 7, нет, 12, ремонт, роутер за 2300, пайка оптики');
  await page.locator('#ticketVoiceApply').click();
  await expect(page.locator('#f_type')).toHaveValue('Ремонт');
  await expect(page.locator('#f_city')).toHaveValue('Дніпро');
  await expect(page.locator('#f_street')).toHaveValue('Вул. Тестова');
  await expect(page.locator('#f_house')).toHaveValue('12');
  await expect(page.locator('#f_apartment')).toHaveValue('7');
  expect(await page.evaluate(()=>calcState.equipment.filter(e=>e.checked).map(e=>[e.id,e.price]))).toEqual([['router',2300]]);
  expect(await page.evaluate(()=>calcState.presetWorks.filter(e=>e.checked).map(e=>e.id))).toEqual(['optic_splice']);
  expect(await page.evaluate(()=>tickets.length)).toBe(0);
});

test('Android transcript opens draft, preserves spoken equipment and never saves automatically',async({page,appEnv})=>{
  await useDirectory(page);await gotoApp(page,appEnv.url);await voice(page);
  const text='Дніпро тестова 7 ремонт пайка оптики плюс анушка и продажа роутера за 2 300';
  await page.locator('#ticketVoiceText').fill(text);
  await page.locator('#ticketVoiceApply').click();
  await expect(page.locator('#f_type')).toHaveValue('Ремонт');
  await expect(page.locator('#f_city')).toHaveValue('Дніпро');
  await expect(page.locator('#f_street')).toHaveValue('Вул. Тестова');
  await expect(page.locator('#f_house')).toHaveValue('7');
  expect(await page.evaluate(()=>calcState.equipment.filter(e=>e.checked).map(e=>[e.id,e.price]))).toEqual([['onu',800],['router',2300]]);
  expect(await page.evaluate(()=>calcState.presetWorks.filter(e=>e.checked).map(e=>e.id))).toEqual(['optic_splice']);
  expect(await page.evaluate(()=>tickets.length)).toBe(0);
});
test('even wholly unrecognized text opens an editable local draft with the transcript',async({page,appEnv})=>{
  await useDirectory(page);await gotoApp(page,appEnv.url);await voice(page);
  const text='Невиразний текст без полів';
  await page.locator('#ticketVoiceText').fill(text);
  await page.locator('#ticketVoiceApply').click();
  await expect(page.locator('#f_type')).toHaveValue('');
  await expect(page.locator('#voiceDraftTranscript textarea')).toBeVisible();
  await expect(page.locator('#voiceDraftTranscript textarea')).toHaveValue(text);
  expect(await page.evaluate(()=>Object.values(calcState).includes('Невиразний текст без полів'))).toBe(false);
  expect(await page.evaluate(()=>tickets.length)).toBe(0);
});

for(const [spoken,method] of [['наличка','Готівка'],['безнал','Безготівка']]){
  test('combined Android-like dictation checks both catalog options and '+spoken,async({page,appEnv})=>{
    await page.setViewportSize({width:360,height:780});
    await useDirectory(page);
    const errors=await gotoApp(page,appEnv.url);
    await voice(page);
    await page.context().setOffline(true);
    await page.locator('#ticketVoiceText').fill('Дніпро тестова 7 ремонт пайка оптики потом замена конектора и продажа роутера за 1500 '+spoken);
    await page.locator('#ticketVoiceApply').click();
    await expect(page.locator('#f_city')).toHaveValue('Дніпро');
    await expect(page.locator('#f_street')).toHaveValue('Вул. Тестова');
    await expect(page.locator('#f_house')).toHaveValue('7');
    await expect(page.locator('#f_type')).toHaveValue('Ремонт');
    await expect(page.locator('#f_payment')).toHaveValue(method);
    await expect(page.locator('#f_note')).toHaveValue('');
    await expect(page.locator('#presetWorksList input[type=checkbox]:checked')).toHaveCount(2);
    expect(await page.evaluate(()=>calcState.presetWorks.filter(w=>w.checked).map(w=>[w.id,w.price,w.qty]))).toEqual([['optic_splice',100,1],['rj45_redo',50,1]]);
    expect(await page.evaluate(()=>calcState.equipment.filter(e=>e.checked).map(e=>[e.id,e.price]))).toEqual([['router',1500]]);
    expect(await page.evaluate(()=>tickets.length)).toBe(0);
    expect(errors).toEqual([]);
  });
}

test('free order fills independent address fields, both devices and payment with no automatic save',async({page,appEnv})=>{
  await page.setViewportSize({width:360,height:780});
  await useDirectory(page);await gotoApp(page,appEnv.url);await voice(page);
  await page.context().setOffline(true);
  await page.locator('#ticketVoiceText').fill('Квартира семь дом двенадцать город Днепр улица тестова ремонт пайка оптики взял аннушку и роутер за 1500 наличка');
  await page.locator('#ticketVoiceApply').click();
  await expect(page.locator('#f_city')).toHaveValue('Дніпро');
  await expect(page.locator('#f_street')).toHaveValue('Вул. Тестова');
  await expect(page.locator('#f_house')).toHaveValue('12');
  await expect(page.locator('#f_apartment')).toHaveValue('7');
  await expect(page.locator('#f_type')).toHaveValue('Ремонт');
  await expect(page.locator('#f_payment')).toHaveValue('Готівка');
  expect(await page.evaluate(()=>calcState.equipment.filter(e=>e.checked).map(e=>[e.id,e.price]))).toEqual([['onu',800],['router',1500]]);
  expect(await page.evaluate(()=>calcState.presetWorks.filter(e=>e.checked).map(e=>e.id))).toEqual(['optic_splice']);
  await page.locator('#f_type').selectOption('Підключення');
  await page.locator('#f_type').selectOption('Ремонт');
  expect(await page.evaluate(()=>calcState.equipment.filter(e=>e.checked).map(e=>e.id))).toEqual(['onu','router']);
  expect(await page.evaluate(()=>tickets.length)).toBe(0);
});

test('lazy local voice cold-loads offline, and manual flow leaves the module unloaded until opened',async({page,appEnv})=>{
  await useDirectory(page);
  const errors=await gotoApp(page,appEnv.url);
  await waitServiceWorkerCacheReady(page);
  expect(await page.evaluate(()=>typeof window.MTTicketVoice)).toBe('undefined');
  await page.context().setOffline(true);
  await page.reload();await page.waitForFunction(()=>window.__mtAppInitDone===true);
  await page.locator('#addTicketFab').click();
  await page.locator('[data-type="Ремонт"].ticket-type-pick-btn').click();
  await expect(page.locator('#f_type')).toHaveValue('Ремонт');
  expect(await page.evaluate(()=>typeof window.MTTicketVoice)).toBe('undefined');
  await page.locator('#f_note').fill('Ручна перевірка');
  await page.locator('#f_payment').selectOption('Готівка');
  await page.locator('#saveTicketBtn').click();
  await expect.poll(()=>page.evaluate(()=>tickets.length)).toBe(1);
  await voice(page);
  await page.locator('#ticketVoiceText').fill('квартира 15, Дніпро Тестова 7, ремонт, 12 м оптики по 9, безнал');
  await page.locator('#ticketVoiceApply').click();
  await expect(page.locator('#f_apartment')).toHaveValue('15');
  await expect(page.locator('#f_house')).toHaveValue('7');
  await expect(page.locator('#f_callFee')).toHaveValue('0');
  await expect(page.locator('#f_tariff')).toHaveValue('0');
  expect(await page.evaluate(()=>calcState.cables.find(c=>c.id==='optic').meters)).toBe(12);
  expect(await page.evaluate(()=>tickets.length)).toBe(1);
  expect(errors).toEqual([]);
});

test('9213: after city correction a matching street still needs a new explicit choice',async({page,appEnv})=>{
  await page.addInitScript(()=>{
    if(!localStorage.getItem('settings'))localStorage.setItem('settings',JSON.stringify({
      cities:['Дніпро','Таромське'],streets:{'Дніпро':['Вул. Тестова','Вул. Друга'],'Таромське':['Вул. Тестова','Вул. Привокзальна']}
    }));
  });
  const errors=await gotoApp(page,appEnv.url);
  const book=await page.evaluate(()=>JSON.stringify(settings.addressBook));
  await voice(page);
  await page.locator('#ticketVoiceText').fill('квартира 15 дом 7 Тестова улица Таромское ремонт, пайка оптики, роутер за 1300, наличка');
  await page.locator('#ticketVoiceApply').click();
  await expect(page.locator('#f_city')).toHaveValue('Таромське');
  await expect(page.locator('#f_street')).toHaveValue('Вул. Тестова');
  await page.locator('#f_house').fill('19');
  await page.locator('#f_city').fill('Дніпро');
  await page.getByRole('option',{name:'Дніпро',exact:true}).click();
  await expect(page.locator('#f_street')).toHaveValue('Вул. Тестова');
  await expect(page.getByRole('button',{name:'Уточнити вулицю'})).toBeVisible();
  await page.locator('#saveTicketBtn').click();
  await expect(page.locator('#toastRoot')).toContainText('оберіть відомі місто й вулицю');
  await expect.poll(()=>page.evaluate(()=>tickets.length)).toBe(0);
  await page.getByRole('button',{name:'Уточнити вулицю'}).click();
  await page.getByRole('option',{name:'Вул. Тестова',exact:true}).click();
  await page.locator('#f_type').selectOption('Підключення');
  await page.locator('#f_type').selectOption('Ремонт');
  await expect(page.locator('#f_house')).toHaveValue('19');
  await page.locator('#saveTicketBtn').click();
  await expect.poll(()=>page.evaluate(()=>tickets.length)).toBe(1);
  expect(await page.evaluate(()=>({
    linked:settings.addressBook.streets.some(s=>s.id===tickets[0].streetId&&s.cityId===tickets[0].cityId),
    city:tickets[0].city,house:tickets[0].house,
    temporary:Object.keys(tickets[0]).some(k=>k.startsWith('_voice')),
    book:JSON.stringify(settings.addressBook)
  }))).toEqual({linked:true,city:'Дніпро',house:'19',temporary:false,book});
  expect(errors).toEqual([]);
});

test('9213: typo suggests a city, then only its streets, without silently choosing',async({page,appEnv})=>{
  await useDirectory(page);
  await gotoApp(page,appEnv.url);await voice(page);
  await page.locator('#ticketVoiceText').fill('город Таромскре, улица Тестовя, дом 7, ремонт, наличка');
  await page.locator('#ticketVoiceApply').click();
  await expect(page.locator('#f_city')).toHaveValue('');
  await expect(page.locator('#f_street')).toHaveValue('');
  await expect(page.locator('#f_house')).toHaveValue('7');
  await page.getByRole('button',{name:'Уточнити місто'}).click();
  await expect(page.locator('#citySuggestions [role=option]')).toHaveCount(1);
  await page.getByRole('option',{name:'Таромське',exact:true}).click();
  await expect(page.locator('#f_street')).toHaveValue('');
  await page.getByRole('button',{name:'Уточнити вулицю'}).click();
  await expect(page.locator('#streetSuggestions [role=option]')).toHaveText(['Вул. Тестовя']);
  await page.getByRole('option',{name:'Вул. Тестовя',exact:true}).click();
  await expect(page.locator('#f_street')).toHaveValue('Вул. Тестовя');
  expect(await page.evaluate(()=>tickets.length)).toBe(0);
});

test('9214: natural address, unlabelled name and router in an offline text draft',async({page,appEnv})=>{
  await useDirectory(page);
  const errors=await gotoApp(page,appEnv.url);
  await waitServiceWorkerCacheReady(page);
  await page.context().setOffline(true);
  await voice(page);
  await page.locator('#ticketVoiceText').fill('Ну, короче, ремонт адрес Днепр Тестова 3 квартира 17 Коваль-Лісова Ірина Павлівна пайка оптики плюс рутер за 2300 будет наличка');
  await page.locator('#ticketVoiceApply').click();
  await expect(page.locator('#f_city')).toHaveValue('Дніпро');
  await expect(page.locator('#f_street')).toHaveValue('Вул. Тестова');
  await expect(page.locator('#f_house')).toHaveValue('3');
  await expect(page.locator('#f_apartment')).toHaveValue('17');
  await expect(page.locator('#f_client')).toHaveValue('Коваль-Лісова Ірина Павлівна');
  await expect(page.locator('#f_payment')).toHaveValue('Готівка');
  expect(await page.evaluate(()=>calcState.equipment.filter(x=>x.checked).map(x=>[x.id,x.price]))).toEqual([['router',2300]]);
  expect(await page.evaluate(()=>calcState.presetWorks.filter(x=>x.checked).map(x=>x.id))).toEqual(['optic_splice']);
  expect(await page.evaluate(()=>tickets.length)).toBe(0);
  expect(errors).toEqual([]);
});

test('9214: unknown street stays empty and an absent router is not guessed',async({page,appEnv})=>{
  await useDirectory(page);
  await gotoApp(page,appEnv.url);await voice(page);
  await page.locator('#ticketVoiceText').fill('смотри ремонт адрес Днепр Вигадана 3 квартира 17 Зразковий Іван Петрович пайка оптики плюс замена коннектора будет наличка');
  await page.locator('#ticketVoiceApply').click();
  await expect(page.locator('#f_city')).toHaveValue('Дніпро');
  await expect(page.locator('#f_street')).toHaveValue('');
  await expect(page.locator('#f_house')).toHaveValue('3');
  await expect(page.locator('#f_apartment')).toHaveValue('17');
  await expect(page.locator('#f_client')).toHaveValue('Зразковий Іван Петрович');
  await expect(page.getByRole('button',{name:'Уточнити вулицю'})).toBeVisible();
  expect(await page.evaluate(()=>calcState.equipment.filter(x=>x.checked))).toEqual([]);
  expect(await page.evaluate(()=>tickets.length)).toBe(0);
});

test('voice text fills a standalone phone in the offline draft without saving',async({page,appEnv})=>{
  await useDirectory(page);
  await gotoApp(page,appEnv.url);
  await voice(page);
  await page.context().setOffline(true);
  await page.locator('#ticketVoiceText').fill('Іваненко Іван Петрович\n067 123 45-67\nТестова 3 квартира 17 пайка оптики\nгород Днепр');
  await page.locator('#ticketVoiceApply').click();
  await expect(page.locator('#f_phone')).toHaveValue('(067)123-45-67');
  await expect(page.locator('#f_apartment')).toHaveValue('17');
  expect(await page.evaluate(()=>tickets.length)).toBe(0);
});

test('voice 9247: offline draft corrects a unique street typo, spoken numbers and unlabelled short name',async({page,appEnv})=>{
  await useDirectory(page);
  const errors=await gotoApp(page,appEnv.url);
  const baseline=await page.evaluate(()=>({size:tickets.length,book:JSON.stringify(settings.addressBook)}));
  await voice(page);
  await page.context().setOffline(true);
  await page.locator('#ticketVoiceText').fill('ремонт, місто Дніпро, вулиця Тистова, будинок сто сорок три дріб два, квартира сім, Іван Петров, телефон нуль дев’яносто сім сто двадцять три сорок п’ять шістдесят сім');
  await page.locator('#ticketVoiceApply').click();
  await expect(page.locator('#f_city')).toHaveValue('Дніпро');
  await expect(page.locator('#f_street')).toHaveValue('Вул. Тестова');
  await expect(page.locator('#f_house')).toHaveValue('143/2');
  await expect(page.locator('#f_apartment')).toHaveValue('7');
  await expect(page.locator('#f_client')).toHaveValue('Іван Петров');
  await expect(page.locator('#f_phone')).toHaveValue('(097)123-45-67');
  await expect(page.locator('#voiceDraftReview')).toContainText('звірте');
  expect(await page.evaluate(()=>({size:tickets.length,book:JSON.stringify(settings.addressBook)}))).toEqual(baseline);
  expect(errors).toEqual([]);
});

test('normal session intentionally hides the voice ticket but retains ordinary ticket types and cable voice', async({page,appEnv})=>{
  await gotoApp(page,appEnv.url);await waitServiceWorkerCacheReady(page);
  await page.locator('#addTicketFab').click();
  for(const type of ['Підключення','Ремонт','Інше','Масова аварія'])await expect(page.locator('[data-type="'+type+'"].ticket-type-pick-btn')).toBeVisible();
  await expect(page.locator('#voiceTicketFab')).toHaveCount(0);
  expect(await page.evaluate(()=>typeof window.MTTicketVoice)).toBe('undefined');
  await page.locator('[data-type="Ремонт"].ticket-type-pick-btn').click();
  await expect(page.locator('#f_type')).toHaveValue('Ремонт');
  await page.context().setOffline(true);await page.reload();await page.waitForFunction(()=>window.__mtAppInitDone===true);
  expect(await page.evaluate(()=>mtTicketVoiceEntryEnabled())).toBe(false);
  expect(await page.evaluate(()=>typeof window.MTLocalSpeech?.Recognition)).toBe('function');
});
