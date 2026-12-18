'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
require('../js/ticket-voice.js');
const {parse}=globalThis.MTTicketVoice;
test('Ukrainian field dictation splits address, formats number, decimal and payment',()=>{
  assert.deepEqual(parse('Ремонт. Місто Дніпро, вулиця Тестова 12, квартира 7, клієнт Іван, телефон +380 67 123 45 67, сигнал мінус 23,5, оплата готівкою, виїзд 0 грн, тариф 100 грн.'),
    {fields:{type:'Ремонт',city:'Дніпро',street:'Тестова',house:'12',apartment:'7',clientName:'Іван',phone:'(067)123-45-67',signal:'-23.5',payment:'Готівка',callFee:0,tariff:100},unresolved:[],privateBlocked:false});
});
test('Russian voice fields and mixed Cyrillic MAC, without punctuation between labels',()=>{
  const {fields,unresolved}=parse('Подключение город Днепр улица Тестовая дом 12 квартира 7 оплата картой мак АА:12:34:56:78:90');
  assert.deepEqual(fields,{type:'Підключення',city:'Днепр',street:'Тестовая',house:'12',apartment:'7',payment:'Безготівка',macAddress:'AA1234567890'});
  assert.deepEqual(unresolved,[]);
});
test('Contradictions, invalid values and payments with ambiguous amount are not invented',()=>{
  const r=parse('Ремонт, місто А, місто Б, місто В, телефон 067 123, дата 31.02.2026, время 25:30, сума 800');
  assert.deepEqual(r.fields,{type:'Ремонт'});
  assert.deepEqual(r.unresolved,['Місто','Телефон','Дата','Час','сума']);
});
test('Explicit private credentials prevent conversion, even after a normal note',()=>{
  const r=parse('Ремонт, вулиця Тестова 12, коментар прозвонити, пароль 123');
  assert.equal(r.privateBlocked,true);
  assert.deepEqual(r.fields,{});
});
test('City aliases and street names resolve only to active entries in that city',()=>{
  const {resolveAddress}=globalThis.MTTicketVoice;
  const book={cities:[
    {id:'dn',name:'Дніпро',aliases:['Днепр'],active:true},
    {id:'to',name:'Таромське',aliases:[],active:true}
  ],streets:[
    {id:'d',cityId:'dn',name:'Вул. Тестова',active:true},
    {id:'x',cityId:'dn',name:'Тестівка',active:false},
    {id:'t',cityId:'to',name:'Тестова',active:true}
  ]};
  const exact=resolveAddress({city:'днепр',street:'Тестова'},book);
  assert.equal(exact.city.item.id,'dn');assert.equal(exact.street.item.id,'d');
  const typo=resolveAddress({city:'Дніпро',street:'Тестовя'},book);
  assert.equal(typo.street.item,null);assert.deepEqual(typo.street.options.map(o=>o.id),['d']);
  const confirmed=resolveAddress({city:'Дніпро',street:'Тестовя'},book,{street:'d'});
  assert.equal(confirmed.street.item.name,'Вул. Тестова');
  assert.equal(resolveAddress({city:'Дніпро',street:'Тестовя'},book,{street:'t'}).street.item,null);
});
test('MAC can be spelled letter by letter, and a full name fills one field',()=>{
  const r=parse('Ремонт ФИО Іваненко Іван Іванович, мак адреса ей бі сі ді і еф 1 2 3 4 5 6');
  assert.equal(r.fields.clientName,'Іваненко Іван Іванович');
  assert.equal(r.fields.macAddress,'ABCDEF123456');
});
test('A normal note keeps words such as cable and address labels inside the sentence',()=>{
  const r=parse('Ремонт, коментар замінити кабель до роутера і перевірити сигнал');
  assert.equal(r.fields.note,'замінити кабель до роутера і перевірити сигнал');
  assert.equal(r.fields.signal,undefined);
});

const {draftFromText,resolveAddress}=globalThis.MTTicketVoice;
const directory={cities:[{id:'d',name:'Дніпро',aliases:['Днепр'],active:true},
  {id:'t',name:'Таромське',active:true}],streets:[
  {id:'dv',cityId:'d',name:'Вулиця Тестова',active:true},
  {id:'tv',cityId:'t',name:'Вулиця Тестава',active:true}
]};
const list=[{id:'optic_splice',label:'Пайка оптичного кабелю',price:135}];
test('the exact phone example fills repair, known city/street, house and leaves replacement as a note',()=>{
  for(const input of ['Дніпро\nвулиця тестава 7\nзаміна анушки ремонт','Дніпро вулиця тестава 7 заміна анушки ремонт']){
    const p=draftFromText(input,directory,list);
    assert.equal(p.fields.type,'Ремонт');
    assert.equal(p.fields.house,'7');
    assert.equal(p.fields.note,'заміна анушки');
    assert.deepEqual(p.unresolved,[]);
    assert.equal(resolveAddress(p.fields,directory,{},true).street.item.id,'dv');
  }
});
test('explicit splice selects the catalog ID only; negated or commented splice does not',()=>{
  const p=draftFromText('Дніпро, вулиця тестава 7, пайка оптики, робота ремонт, ФИО Іван Тестовий',directory,list);
  assert.deepEqual(p.workIds,['optic_splice']);
  assert.equal(p.fields.type,'Ремонт');
  assert.equal(p.fields.house,'7');
  assert.equal(p.fields.clientName,'Іван Тестовий');
  for(const tail of ['пайка оптики не робилась','коментар пайка оптики','коментар пайка оптики не робилась']){
    const r=draftFromText('Ремонт, Дніпро, вулиця Тестова 7, '+tail,directory,list);
    assert.deepEqual(r.workIds,[]);
    assert.equal(r.fields.house,'7');
  }
  const noCatalog=draftFromText('Ремонт, Дніпро, вулиця Тестова 7, пайка оптики',directory,[]);
  assert.equal(noCatalog.fields.note,'пайка оптики');
  assert.deepEqual(noCatalog.workIds,[]);
});
test('ambiguous corrections and types are not guessed; credentials are still blocked',()=>{
  const b={...directory,streets:[...directory.streets,{id:'other',cityId:'d',name:'Вулиця Тестоваа',active:true}]};
  // Both official names are one edit from this transcript.
  assert.equal(resolveAddress({city:'Дніпро',street:'ТестовааА'},b,{},true).street.item.id,'other');
  assert.equal(resolveAddress({city:'Дніпро',street:'ТестоваБ'},b,{},true).street.item,null);
  assert.equal(draftFromText('Підключення, Дніпро, вулиця Тестова 7, ремонт',directory,list).fields.type,undefined);
  assert.equal(draftFromText('Дніпро, вулиця Тестова 7, пайка оптики, пароль Тест',directory,list).privateBlocked,true);
});
test('run-together Russian speech, corrected house, equipment price and work',()=>{
 const equipment=[{id:'router',label:'Роутер',price:600},{id:'onu',label:'ONU',price:800}];
 const input='Днепрработа ремонт улица тестовая номер квартиры вернее номер дома 7 роутер добавляю за 2300 пайко оптики мак AA1234567890';
 const p=draftFromText(input,directory,list,equipment);
 assert.equal(p.fields.type,'Ремонт');
 assert.equal(p.fields.house,'7');
 assert.equal(p.fields.apartment,undefined);
 const address=resolveAddress(p.fields,directory,{},true);
 assert.equal(address.city.item.id,'d');
 assert.equal(address.street.item.id,'dv');
 assert.deepEqual(p.items,[{id:'router',price:2300}]);
 assert.equal(p.fields.macAddress,'AA1234567890');
 assert.deepEqual(p.workIds,['optic_splice']);
 for(const input of ['не добавляй роутер за 2300','роутер за 2300 долларов','роутер за 2300.555','роутер за 2100 або за 2300','роутер за 2100 или 2300','примерно роутер за 2100','роутер за 2100, роутер за 2300','коментар роутер за 2300']){
   assert.deepEqual(draftFromText('ремонт, '+input,directory,list,equipment).items,[],input);
 }
});
test('the exact Android transcript resolves the unlabelled street, grouped price and work',()=>{
 const equipment=[{id:'router',label:'Роутер',price:600},{id:'onu',label:'ONU',price:800}];
 const actual='Дніпро тестовая 7 ремонт пайка оптики и продажа роутера за 2 300';
 const r=draftFromText(actual,directory,list,equipment);
 assert.equal(r.fields.type,'Ремонт');
 assert.equal(r.fields.house,'7');
 assert.equal(resolveAddress(r.fields,directory,{},true).street.item.name,'Вулиця Тестова');
 assert.deepEqual(r.workIds,['optic_splice']);
 assert.deepEqual(r.items,[{id:'router',price:2300}]);
});

const fullWorks=[...list,{id:'rj45_redo',label:'Переобжати конектор RJ-45',price:50}];
const routerList=[{id:'router',label:'Роутер',price:600}];
test('combined spoken splice, connector replacement and payment populate catalog, not note',()=>{
 const p=draftFromText('Дніпро тестовая 7 пайка оптики потом замена конектора и продажа роутера за 1500 наличка',directory,fullWorks,routerList);
 assert.equal(p.fields.type,'Ремонт');
 assert.equal(p.fields.house,'7');
 assert.equal(p.fields.payment,'Готівка');
 assert.equal(p.fields.note,undefined);
 assert.equal(resolveAddress(p.fields,directory,{},true).street.item.id,'dv');
 assert.deepEqual(p.workIds,['optic_splice','rj45_redo']);
 assert.deepEqual(p.items,[{id:'router',price:1500}]);
 assert.deepEqual(p.unresolved,[]);
});
test('standalone casual payment, an explicit different type, and Ukrainian work phrases',()=>{
 for(const [phrase,method] of [['безнал','Безготівка'],['на картку','Безготівка'],['наличкой','Готівка'],['готівкою','Готівка']]){
   const p=draftFromText('Дніпро вулиця Тестова 7 підключення зварив волокно та переобтиснув конектор RJ-45 '+phrase,directory,fullWorks);
   assert.equal(p.fields.type,'Підключення',phrase);
   assert.equal(p.fields.payment,method,phrase);
   assert.equal(p.fields.house,'7',phrase);
   assert.deepEqual(p.workIds,['optic_splice','rj45_redo'],phrase);
 }
});
test('leave uncertain, negated or unrelated payment/work unset',()=>{
 for(const phrase of ['наличка или безнал','наличка, безнал','не наличка','оплата: наличка или безнал','коментар оплата готівкою','уточнить безнал']){
   const p=draftFromText('Ремонт, '+phrase,directory,fullWorks);
   assert.equal(p.fields.payment,undefined,phrase);
 }
 for(const phrase of ['не делал пайку оптики','без замены коннектора','коментар пайка оптики потом замена конектора','заміна конектора SC/APC']){
   const p=draftFromText(phrase,directory,fullWorks);
   assert.deepEqual(p.workIds,[],phrase);
   assert.equal(p.fields.type,undefined,phrase);
 }
 const p=draftFromText('Дніпро Тестова 7 пайка оптики',directory,fullWorks);
 assert.equal(p.fields.type,undefined);
 assert.deepEqual(p.workIds,['optic_splice']);
});

const completeEquipment=[{id:'onu',label:'ONU',price:800},...routerList];
test('loose spoken order keeps address numbers independent and adds router and ONU',()=>{
 for(const text of [
  'Квартира семь дом двенадцать город Днепр улица тестовая ремонт взял аннушку и роутер за 1500 наличка',
  'Город Днепр, и янушка улица тестовая дом двенадцать квартира 7, ремонт, поставив онушку і роутер за 1500, безнал',
  'Ремонт квартира 7, Днепр улица Тестовая, дом двенадцать, взял онушку и роутер за 1500, картой',
 ]){
   const p=draftFromText(text,directory,fullWorks,completeEquipment);
   assert.equal(p.fields.type,'Ремонт',JSON.stringify(p));
   assert.equal(p.fields.house,'12',text);
   assert.equal(p.fields.apartment,'7',text);
   assert.equal(resolveAddress(p.fields,directory,{},true).street.item?.id,'dv',text);
   assert.deepEqual(p.items.sort((a,b)=>a.id.localeCompare(b.id)),[{id:'onu',price:800},{id:'router',price:1500}],text);
   assert.equal(p.fields.payment,text.endsWith('наличка')?'Готівка':'Безготівка',text);
 }
});
test('do not guess an address conflict, bill existing ONU or downgrade a garbled price to catalog price',()=>{
 const bad=draftFromText('Дніпро вулиця Тестова квартира 7 дом 12, дом 21, встановив ONU за 800 або 900',directory,fullWorks,completeEquipment);
 assert.equal(bad.fields.house,undefined);assert.equal(bad.fields.apartment,'7');assert.deepEqual(bad.items,[]);
 for(const text of ['На месте была аннушка','мак ону AA1234567890','взял онушку с собой', 'не менял аннушку','встановив онушку за невідомою ціною','коментар заменил аннушку', 'заменил аннушку клиента']){
  assert.deepEqual(draftFromText(text,directory,fullWorks,completeEquipment).items,[],text);
 }
});

const local=globalThis.MTTicketVoice.draftFromLocalText;
const localEquipment=[{id:'onu',label:'ONU',price:800},{id:'router',label:'Роутер',price:600}];
const localCables=[{id:'optic',label:'Оптика',pricePerMeter:9},{id:'utp',label:'UTP',pricePerMeter:7}];
const fieldBook={
  cities: directory.cities,
  streets: [{id:'f',cityId:'t',name:'Вул. Вигадана',active:true},...directory.streets]
};
const fieldDraft=s=>local(s,fieldBook,fullWorks,localEquipment,localCables);
test('local: whole transcript with mixed languages and two devices',()=>{
  const r=fieldDraft('Таромское, Вигадана 7 квартира 15 пайка оптики плюс анушка и роутер за 2 300 будет наличка');
  assert.deepEqual(r.fields,{city:'Таромське',street:'Вул. Вигадана',house:'7',apartment:'15',payment:'Готівка'});
  assert.deepEqual(r.work,[{id:'optic_splice',qty:1,price:135}]);
  assert.deepEqual(r.items,[{id:'onu',price:800},{id:'router',price:2300}]);
  assert.deepEqual(r.hints,[]);
});
test('local: independent numbers, correction and priced cable; street before city',()=>{
  const r=fieldDraft('квартира сім, улица Вигадана, город Таромское, дом 7, нет, 12, ремонт, 12 метрів оптики по 9 безнал');
  assert.deepEqual(r.fields,{city:'Таромське',street:'Вул. Вигадана',house:'12',apartment:'7',type:'Ремонт',payment:'Безготівка'});
  assert.deepEqual(r.cables,[{id:'optic',meters:12,pricePerMeter:9}]);
});
test('local: no guesses for known street in wrong city, typos or ambiguous city',()=>{
  for(const str of ['місто Таромське, вулиця Тестова, дім 7','місто Невідоме, вулиця Тестова, дом 7','Дніпро, вулиця Тестовя 4','місто Дніпро чи Таромське, вулиця Тестова']){
    const r=fieldDraft(str);
    assert.equal(r.fields.street,undefined,str);
    assert.ok(r.hints.includes('Вулиця'),str);
  }
});
test('local: separate quantities, unit prices and spoken thousands',()=>{
  const r=fieldDraft('ремонт, оптики 25 метров, переобжал два коннектора RJ-45, роутер за две тысячи триста, безнал');
  assert.deepEqual(r.work,[{id:'rj45_redo',qty:2,price:50}]);
  assert.deepEqual(r.items,[{id:'router',price:2300}]);
  assert.deepEqual(r.cables,[{id:'optic',meters:25,pricePerMeter:9}]);
  assert.equal(r.fields.payment,'Безготівка');
});
test('local: negation, alternative prices, ambiguous connector, plural equipment and notes do not charge',()=>{
  for(const str of [
    'ремонт, ONU не менял',
    'ремонт, не поставил аннушку',
    'ремонт, два ONU по 800',
    'ремонт, роутер за 2100 или роутер за 2300',
    'ремонт, роутер за 2100 долларов',
    'ремонт, просто коннектор',
    'ремонт, замена конектора SC/APC',
    'ремонт, коментар роутер за 2300 и пайка оптики',
    'ремонт, роутер за 2300, роутер за 2300'
  ]){
    const r=fieldDraft(str);
    assert.deepEqual([r.items,r.work,r.cables],[[],[],[]],str);
  }
  assert.equal(fieldDraft('наличка или безнал').fields.payment,undefined);
  assert.equal(fieldDraft('коментар, пароль 123').privateBlocked,true);
});

const addressTestBook={
  cities:[{id:'t',name:'Таромське',aliases:['Таромское'],active:true},{id:'d',name:'Дніпро',aliases:['Днепр'],active:true}],
  streets:[{id:'t1',cityId:'t',name:'Вул. Тестова',aliases:['Тестовая'],active:true},
    {id:'d1',cityId:'d',name:'Вул. Тестова',aliases:['Тестовая'],active:true},
    {id:'t2',cityId:'t',name:'Вул. Привокзальна',aliases:['Привокзальная'],active:true},
    {id:'d2',cityId:'d',name:'Вул. Друга',aliases:['Другая'],active:true}]
};
const addressDraft=(s,b=addressTestBook)=>local(s,b,fullWorks,localEquipment,localCables);
test('9213: both street marker orders and city after street without commas',()=>{
  for(const text of ['Таромское, улица Тестова, дом 7, кв. 15','квартира 15 дом 7 Тестова улица Таромское ремонт','квартира 15 дом 7 улица Тестова Таромское ремонт','Місто Таромське, Тестова вулиця 7, квартира 15']){
    const r=addressDraft(text);
    assert.deepEqual(r.addressSelection,{city:'t',street:'t1'},text);
    assert.equal(r.fields.house,'7',text);
    assert.equal(r.fields.apartment,'15',text);
  }
});
test('9213: known alias with suffix and a corrected number',()=>{
  const r=addressDraft('Таромское, Привокзальная улица, дом 7, нет, 12');
  assert.deepEqual(r.addressSelection,{city:'t',street:'t2'});
  assert.equal(r.fields.house,'12');
  const other=addressDraft('город Днепр, Тестовая улица 7');
  assert.deepEqual(other.addressSelection,{city:'d',street:'d1'});
});
test('9213: unknown city does not borrow a street, queries are not selected',()=>{
  const r=addressDraft('город Таромскре, улица Тестова, дом 7');
  assert.deepEqual(r.addressSelection,{});
  assert.deepEqual(r.addressQueries,{city:'Таромскре',street:'Тестова'});
  assert.equal(r.fields.house,'7');
  for(const s of ['Тестовая улица 7','Таромское, Другая улица 7','Таромское, улица Тестовя','город Таромское, город Неизвестное, улица Тестова']){
    assert.equal(addressDraft(s).fields.street,undefined,s);
  }
  const b={...addressTestBook,streets:[...addressTestBook.streets,{id:'t3',cityId:'t',name:'Тестова',active:true}]};
  assert.equal(addressDraft('Таромское, Тестова улица 7',b).fields.street,undefined);
});

test('An unlabelled Ukrainian contact on its own line reaches the voice draft',()=>{
  const {draftFromLocalText}=globalThis.MTTicketVoice;
  for(const phone of ['067 123 45-67','+380 (67) 123-45-67','0671234567','067 123 45–67']){
    const r=draftFromLocalText(`Іваненко Іван Петрович\n${phone}\nТестава 3 квартира 17 пайка оптики\nгород Таромское`,directory,list);
    assert.equal(r.fields.phone,'(067)123-45-67');
    assert.equal(r.fields.clientName,'Іваненко Іван Петрович');
    assert.equal(r.fields.apartment,'17');
    assert.deepEqual(r.workIds,['optic_splice']);
  }
});

test('Standalone phone detection does not guess a conflicting, unrelated or partial number',()=>{
  const {draftFromLocalText}=globalThis.MTTicketVoice;
  for(const input of [
    'Ремонт\n067 123 45\nквартира 17',
    'Ремонт\n067 123 45-67\n099 123 45-67',
    'Ремонт\n067 123 45-67\nтелефон 099 123 45-67',
    'Ремонт\nномер договора:\n0671234567',
    'Ремонт\nкоментар:\n067 123 45-67',
    'Ремонт\nмак\n380671234567',
  ])assert.equal(draftFromLocalText(input,directory,list).fields.phone,undefined,input);
  for(const input of [
    'Ремонт\n067 123 45-67\nтелефон +380 67 123 45 67',
    'телефон 067 123 45-67\nнеизвестная улица',
  ])assert.equal(draftFromLocalText(input,directory,list).fields.phone,'(067)123-45-67');
});
