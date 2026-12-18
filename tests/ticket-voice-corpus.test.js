'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
require('../js/ticket-voice.js');
const {draftFromLocalText}=globalThis.MTTicketVoice;

const locations=[
  ['Таромське','Таромское','Вул. Тестова','Тестовая','7','15'],
  ['Дніпро','Днепр','Вулиця Сонячна','Солнечная','12','17'],
  ['Тестоград','Тестоград','Вулиця Вигадана','Выдуманная','19','4'],
  ['Зразкове','Образцовое','Вул. Лісова','Лесная','24','2'],
  ['Умовне','Условное','Вул. Польова','Полевая','15','25'],
  ['Дослідне','Опытное','Вул. Нова','Новая','4','12'],
].map(([name,city,street,road,house,flat],i)=>({name,city,street,road,house,flat,id:'c'+i}));
const book={
  cities:locations.map(x=>({id:x.id,name:x.name,aliases:[x.city],active:true})),
  streets:locations.map((x,i)=>({id:'s'+i,cityId:x.id,name:x.street,aliases:[x.road],active:true}))
};
const work=[{id:'optic_splice',label:'Пайка оптичного кабелю',price:100},{id:'rj45_redo',label:'Переобжати конектор RJ-45',price:50}];
const devices=[{id:'onu',label:'ONU',price:800},{id:'router',label:'Роутер',price:600}];
const cables=[{id:'optic',label:'Оптика',pricePerMeter:9},{id:'utp',label:'UTP',pricePerMeter:7}];
const names=['Зразковий Іван Петрович','Марія Андріївна Дубова','Олег Сергійович Прикладов','Соколова Анна Миколаївна','Петренко Юрій Іванович','Коваль-Лісова Ірина Павлівна'];

const addresses=[
  x=>`адрес ${x.city} ${x.road} ${x.house} квартира ${x.flat}`,
  x=>`квартира ${x.flat} дом ${x.house} ${x.road} улица ${x.city}`,
  x=>`місто ${x.name}, вулиця ${x.street.replace(/^вул(?:иця|\.)\s+/iu,'')}, будинок ${x.house}, кв. ${x.flat}`,
  x=>`дом ${x.house}, квартира ${x.flat}, улица ${x.road}, город ${x.city}`,
  x=>`по адресу ${x.city}, улица ${x.road}, дом ${x.house}, кв. ${x.flat}`,
  x=>`вулиця ${x.road}, місто ${x.name}, квартира ${x.flat}, будинок ${x.house}`,
];
const ways=[
  {intro:'ну, короче, ремонт',money:'наличка',item:'поставил роутер за 1 300',sum:1300,method:'Готівка',work:'пайка оптики',wid:'optic_splice',label:'ПІБ '},
  {intro:'дивись, ремонт',money:'оплата безготівкою',item:'рутер за 1 400 грн',sum:1400,method:'Безготівка',work:'зварив волокно',wid:'optic_splice',label:''},
  {intro:'значит, ремонт',money:'готівкою',item:'роутер добавляю за 1500',sum:1500,method:'Готівка',work:'замена коннектора RJ-45',wid:'rj45_redo',label:'клієнт '},
  {intro:'в общем ремонт',money:'безнал',item:'додав новий маршрутизатор за 1800',sum:1800,method:'Безготівка',work:'переобтиснув конектор RJ-45',wid:'rj45_redo',label:''},
  {intro:'смотри ремонт',money:'будет наличка',item:'поставила ещё роутер за две тысячи триста',sum:2300,method:'Готівка',work:'сварка оптики',wid:'optic_splice',label:'абонент '},
  {intro:'получается, ремонт',money:'заплатив карткою',item:'роутэр по цене 2500 грн',sum:2500,method:'Безготівка',work:'пайка оптики',wid:'optic_splice',label:''},
];
const scenarios=[];
for(const [i,x] of locations.entries()){
  for(const [j,a] of addresses.entries()){
    for(const [k,w] of ways.entries()){
      const n=names[(i+j+k)%names.length];
      const person=w.label+n;
      const order=(j+k)%4;
      const pieces=order===0?[w.intro,a(x),person,w.item,w.work,w.money]:
        order===1?[w.intro,w.money,a(x),person,w.work,w.item]:
        order===2?[person,a(x),w.intro,w.work,w.item,w.money]:
        [w.intro,w.item,w.work,person,a(x),w.money];
      const text=pieces.join(k%2?' ':'; ');
      scenarios.push({text,expected:{type:'Ремонт',city:x.name,street:x.street,house:x.house,apartment:x.flat,clientName:n,payment:w.method},item:[{id:'router',price:w.sum}],work:[w.wid]});
    }
  }
}
const probes=[
 ['смотри ремонт адрес Таромское Вигаданная 3 квартира 17 Зразковий Іван Петрович пайка оптики плюс замена коннектора будет наличка',
  {city:'Таромське',house:'3',apartment:'17',clientName:'Зразковий Іван Петрович',payment:'Готівка'},[],['optic_splice','rj45_redo']],
 ['смотри ремонт адрес Таромское Тестовая 3 квартира 17 Коваль-Лісова Ірина Павлівна, безнал', {city:'Таромське',street:'Вул. Тестова',house:'3',apartment:'17',clientName:'Коваль-Лісова Ірина Павлівна',payment:'Безготівка'},[],[]],
 ['ремонт адрес Таромское Тестовая 3 квартира 17, ПІБ: марія андріївна дубова, роутер по цене 1350.50', {clientName:'Марія Андріївна Дубова',city:'Таромське',street:'Вул. Тестова'},[{id:'router',price:1350.5}],[]],
 ['ремонт поставил роутер и аннушку по 800',{},[{id:'router',price:600},{id:'onu',price:800}],[]],
 ['ремонт роутер за 1300 или за 1400, наличка или безнал',{},[],[]],
 ['ремонт не ставил роутер, оплатив готівкою',{payment:'Готівка'},[],[]],
 ['ремонт, роутер для проверки, ПІБ',{},[],[]],
 ['ремонт, коментар роутер за 1300, клиент Петров Иван Иванович',{},[],[]],
 ['ремонт, мастер Іван Зразковий Петрович',{},[],[]],
 ['клиент не Марія Дубова, ремонт',{},[],[]],
 ['город Таромскре, улица Тестовая, дом 7', {house:'7'},[],[]],
 ['Таромське, улица Лесная, дом 7, нет, 12', {city:'Таромське',house:'12'},[],[]],
 ['Днепр, улица Солнечнпя, дом 7', {city:'Дніпро',house:'7'},[],[]],
 ['Ремонт, роутер за 1200 долларов',{},[],[]],
 ['Ремонт, роутер за 1200, роутер за 1500',{},[],[]],
 ['Тестовая улица 7 квартира 12, ремонт', {apartment:'12'},[],[]],
 ['Підключення, два ONU по 800 і 12 метрів оптики за 9', {type:'Підключення'},[],[]],
 ['Ремонт, роутер за 1500 Фамилия Имя Отчество Зразковий Іван Петрович', {clientName:'Зразковий Іван Петрович'},[{id:'router',price:1500}],[]],
 ['ПІБ Марія Дубова, ремонт, на картку',{clientName:'Марія Дубова',payment:'Безготівка'},[],[]],
 ['ремонт, не платил наличкой',{},[],[]],
 ['місто Дніпро чи Таромське, вулиця Сонячна',{},[],[]],
 ['адрес Таромское, улица Тестовая, дом 7, квартиру 15; роутер за 1300, пін не просив', {city:'Таромське',street:'Вул. Тестова',house:'7',apartment:'15'},[{id:'router',price:1300}],[]]
];
const PROTECTED=['city','street','clientName','payment'];
const summarize=(api,rows,guard=false)=>{
  const failures=[];
  for(const row of rows){
    const p=api(row.text,book,work,devices,cables);
    const actualItems=[...p.items].sort((a,b)=>a.id.localeCompare(b.id));
    const expectedItems=[...row.item].sort((a,b)=>a.id.localeCompare(b.id));
    const bad=Object.keys(row.expected).filter(k=>p.fields[k]!==row.expected[k]);
    if(guard)for(const k of PROTECTED)if(!(k in row.expected)&&p.fields[k])bad.push(k+' unexpected');
    if(JSON.stringify(actualItems)!==JSON.stringify(expectedItems))bad.push('equipment');
    if(JSON.stringify([...p.workIds].sort())!==JSON.stringify([...row.work].sort()))bad.push('work');
    if(bad.length)failures.push({text:row.text,bad,fields:p.fields,items:p.items,work:p.workIds});
  }
  return failures;
};
test('synthetic voice corpus: 216 mixed/address/name/order/price scenarios',()=>{
  assert.equal(new Set(scenarios.map(r=>r.text)).size,216);
  const bad=summarize(draftFromLocalText,scenarios);
  console.log(`Corpus full matches: ${scenarios.length-bad.length}/${scenarios.length}`);
  if(process.env.MT_VOICE_BASELINE){
    const sandbox={};vm.runInNewContext(fs.readFileSync(process.env.MT_VOICE_BASELINE,'utf8'),sandbox);
    const prior=summarize(sandbox.MTTicketVoice.draftFromLocalText,scenarios);
    console.log(`Baseline full matches: ${scenarios.length-prior.length}/${scenarios.length}`);
  }
  if(bad.length)console.log(JSON.stringify(bad.slice(0,13),null,2));
  assert.equal(bad.length,0);
});
test('synthetic voice corpus: 22 edge cases and negative controls',()=>{
  const bad=summarize(draftFromLocalText,probes.map(([text,expected,item,work])=>({text,expected,item,work})),true);
  if(bad.length)console.log(JSON.stringify(bad,null,2));
  assert.equal(bad.length,0);
});

const hard=[
 ['квартира 4, ну значит улица Выдуманная Тестоград дом 19 ремонт, наличка',{city:'Тестоград',street:'Вулиця Вигадана',house:'19',apartment:'4',payment:'Готівка'}],
 ['Зразковий Іван Петрович. Ремонт адрес Днепр Солнечная 24 квартира 4',{clientName:'Зразковий Іван Петрович',city:'Дніпро',street:'Вулиця Сонячна',house:'24',apartment:'4'}],
 ['місто Умовне, Польова вулиця будинок двадцять п’ять, квартира два',{city:'Умовне',street:'Вул. Польова',house:'25',apartment:'2'}],
 ['адрес Таромское, дом 7, нет, 12, Тестовая улица, квартира 2',{city:'Таромське',street:'Вул. Тестова',house:'12',apartment:'2'}],
 ['Тестовая улица Таромское 7, кв. 2',{city:'Таромське',street:'Вул. Тестова',house:'7',apartment:'2'}],
 ['вулиця Лісова 8а квартира 15 місто Зразкове',{city:'Зразкове',street:'Вул. Лісова',house:'8а',apartment:'15'}],
 ['город Днепр, улица Солнечная, дом 7/2, квартира 4',{city:'Дніпро',street:'Вулиця Сонячна',house:'7/2',apartment:'4'}],
 ['місто Дослідне, вул. Нова, кв 17, буд. 7',{city:'Дослідне',street:'Вул. Нова',house:'7',apartment:'17'}],
 ['ремонт, ну полевой выезд, город Тестоград, улица Вигадана',{city:'Тестоград',street:'Вулиця Вигадана',type:'Ремонт'}],
 ['ну типа ремонт адрес Днепр солнечная 3 квартира 17, Петренко Юрій Іванович',{city:'Дніпро',street:'Вулиця Сонячна',house:'3',apartment:'17',clientName:'Петренко Юрій Іванович'}],
 ['ремонт, роутер за 2 350,50',[{id:'router',price:2350.5}]],
 ['ремонт, роутер поставил бы, наличка',{payment:'Готівка'}],
 ['ремонт, роутер за 1350 или за 1450',{}],
 ['ремонт, АНУ не ставил и роутер не ставил',{}],
 ['Ремонт, роутер по ціні 2300',[{id:'router',price:2300}]],
 ['ремонт, роутер поставил позднее',{}],
 ['Ремонт, роутер поставил за 1150',[{id:'router',price:1150}]],
 ['Ремонт, роутер установила за тисяча двісті',[{id:'router',price:1200}]],
 ['ПІБ: Олег Сергійович Прикладов; 27 метрів оптики по 9',{clientName:'Олег Сергійович Прикладов'}],
 ['клієнт Соколова Анна Миколаївна оплата на картку',{clientName:'Соколова Анна Миколаївна',payment:'Безготівка'}],
 ['Ремонт, Зразковий Іван Петрович; Коваль-Лісова Ірина Павлівна; готівка',{payment:'Готівка'}],
 ['Ремонт, клієнт не Петренко Юрій Іванович',{type:'Ремонт'}],
 ['не город Днепр, улица Солнечная, ремонт',{type:'Ремонт'}],
 ['місто Таромське, вулиця Сонячна 7',{city:'Таромське'}],
 ['короче ремонт посёлок Опытное, Новая улица, дом четыре',{city:'Дослідне',street:'Вул. Нова',house:'4'}],
 ['город Днепр, нет, город Таромское, улица Тестовая',{}],
 ['город Днепр, улица Салнечная, дом 7',{city:'Дніпро',house:'7'}],
 ['Таромське, кв. 12, вулиця Тестовя, дом 7',{city:'Таромське',house:'7',apartment:'12'}],
 ['город Таромское улица Тестовая дом 7 квартира 15 карту',{city:'Таромське',street:'Вул. Тестова',house:'7',apartment:'15',payment:'Безготівка'}],
 ['услуга, клиент Соколова Анна и сосед Прикладов Олег',{}],
 ['поставил роутер, а не ONU',[{id:'router',price:600}]],
 ['заменили роутер, потом наличными',[{id:'router',price:600}]],
];
test('synthetic voice corpus: separately authored mixed, noisy and adversarial inputs',()=>{
  const rows=hard.map(([text,o])=>({text,expected:Array.isArray(o)?{}:o,item:Array.isArray(o)?o:[],work:[]}));
  const failures=[];
  for(const r of rows){
    const parsed=draftFromLocalText(r.text,book,work,devices,cables);
    const bad=Object.keys(r.expected).filter(k=>parsed.fields[k]!==r.expected[k]);
    if(JSON.stringify(parsed.items)!==JSON.stringify(r.item))bad.push('equipment');
    for(const k of ['city','street','clientName'])if(!(k in r.expected)&&parsed.fields[k])bad.push(k+' unexpected');
    if(bad.length)failures.push({text:r.text,bad,fields:parsed.fields,items:parsed.items});
  }
  if(failures.length)console.log(JSON.stringify(failures,null,2));
  assert.equal(failures.length,0);
});

test('prices are tied to the actual purchase, never replaced by catalog on an unclear amount',()=>{
  const draft=t=>draftFromLocalText(t,book,work,devices,cables);
  for(const t of ['поставил роутер 1300 грн','роутер поставил 1300 гривен']){
    assert.deepEqual(draft(t).items,[{id:'router',price:1300}],t);
  }
  for(const t of ['поставил роутер 1300','додав роутер тисяча триста','роутер за 1300, но отказался','роутер за 1300, але клієнт відмовився','просто проверил роутер за 1300','тільки перевірив роутер за 1300']){
    assert.deepEqual(draft(t).items,[],t);
    assert.ok(draft(t).hints.includes('Роутер'),t);
  }
  const r=draft('ФИО Садовий Марко Петрович, поставил роутер за 1300');
  assert.equal(r.fields.clientName,'Садовий Марко Петрович');
  assert.deepEqual(r.items,[{id:'router',price:1300}]);
});
