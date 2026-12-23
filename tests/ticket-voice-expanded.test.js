'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
require('../js/ticket-voice.js');
const {draftFromLocalText,parse}=globalThis.MTTicketVoice;
const samples=[
 ['Тестоград','Тестогрд','Вул. Вигадана','Вигадана','Вигодана','сто сорок три','143','Иван Петров'],
 ['Зразкове','Зразкови','Вул. Лісова','Лісова','Лісоваа','двісті п’ять','205','Петро Коваль'],
 ['Умовне','Умавне','Вул. Квіткова','Квіткова','Квіткава','триста сімнадцять','317','Олена Мельник'],
 ['Дослідне','Дослвдне','Вул. Нова','Нова','Нова','шестьсот один','601','Сергій Бондар'],
 ['Прикладове','Прикладовеа','Вул. Сонячна','Сонячна','Сонячно','двадцять чотири дріб два','24/2','Петрова Анна'],
 ['Вигадане','Вигадано','Вул. Польова','Польова','Польово','восемьдесят два','82','Марія Ткач'],
];
const book={cities:samples.map(([name],i)=>({id:'city'+i,name,active:true,aliases:[]})),streets:samples.map((s,i)=>({id:'street'+i,cityId:'city'+i,name:s[2],aliases:[s[3]],active:true}))};
const devices=[{id:'onu',label:'ONU',price:800},{id:'router',label:'Роутер',price:600}];
const d=(text,b=book)=>draftFromLocalText(text,b,[],devices,[],{safeCorrections:true});
const numbers=['0971234567','ноль девяносто семь сто двадцать три сорок пять шестьдесят семь','нуль дев’яносто сім сто двадцять три сорок п’ять шістдесят сім','плюс три восемь ноль девять семь один два три четыре пять шесть семь'];
const orders=[(x,n)=>`ремонт город ${x[0]} улица ${x[3]} дом ${x[5]} квартира семь ${x[7]} телефон ${n}`,
 (x,n)=>`${x[7]}, телефон ${n}, ремонт місто ${x[1]} вулиця ${x[3]} будинок ${x[5]} квартира 7`,
 (x,n)=>`ремонт, город ${x[0]}, улица ${x[4]}, дом ${x[5]}, квартира 7, телефон ${n}, ${x[7]}`,
 (x,n)=>`квартира семь, ${x[7]}, телефон ${n}, ремонт, місто ${x[0]}, вулиця ${x[3]}, дім ${x[5]}`];
let checked=0;
for(const [i,x] of samples.entries())for(const [j,format] of orders.entries())for(const [k,phone] of numbers.entries()){
 const text=format(x,phone);
 test(`new dictation ${i+1}.${j+1}.${k+1}`,()=>{
  const r=d(text);const got=r.fields;
  assert.deepEqual(got,{city:x[0],street:x[2],house:x[6],apartment:'7',type:'Ремонт',clientName:x[7],phone:'(097)123-45-67'},text+' '+JSON.stringify(r));
  assert.deepEqual(r.addressSelection,{city:'city'+i,street:'street'+i});
  assert.equal(r.privateBlocked,false);checked++;
 });
}
const negative=[
 ['місто Умовне, вулиця Лісова, будинок 7','street'],
 ['місто Вигадоно, вулиця Польова, будинок 7','city'], // two edits are not silently corrected
 ['місто Умавне, вулиця Квіткава, будинок 7','street'], // only one correction per address
 ['місто Тестогрд чи Умовне, вулиця Вигадана, будинок 143','city'],
 ['місто Тестоград, місто Умовне, вулиця Вигадана','city'],
 ['місто Тестоград, вулиця Вигадана або Квіткова','street'],
 ['ремонт місто Тестоград вулиця Вигадана дом сто сорок три четыре','house'],
 ['ремонт місто Тестоград вулиця Вигадана дом сто сорок три тысячи','house'],
 ['город Тестоград улица Вигадана дом 7, Иван Петров, Петро Коваль','clientName'],
 ['город Тестоград улица Вигадана дом 7, напарник Иван Петров','clientName'],
 ['город Тестоград улица Вигадана дом 7, проверил соединение','clientName'],
 ['ремонт телефон девяносто семь сто двадцать три сорок пять шестьдесят семь','phone'],
 ['ремонт телефон ноль девяносто семь сто двадцать три сорок пять шестьдесят семь или 0991234567','phone'],
];
for(const [text,field] of negative)test('safe omission '+text,()=>assert.equal(d(text).fields[field],undefined,JSON.stringify(d(text))));
test('ambiguous typo between two active streets stays unset, no other-city exact borrowing',()=>{
 const b={...book,streets:[...book.streets,{id:'other',cityId:'city0',name:'Вул. Вигодена',aliases:['Вигодена'],active:true}]};
 assert.equal(d('місто Тестоград вулиця Вигодана будинок 7',b).fields.street,undefined);
 const c={...book,streets:[...book.streets,{id:'elsewhere',cityId:'city1',name:'Вул. Вигодана',aliases:['Вигодана'],active:true}]};
 assert.equal(d('місто Тестоград вулиця Вигодана будинок 7',c).fields.street,undefined);
});
test('ambiguous typo between active cities stays unset',()=>{
 const b={...book,cities:[...book.cities,{id:'other',name:'Тестогард',active:true,aliases:[]}]};
 assert.equal(d('місто Тестогрд вулиця Вигадана будинок 7',b).fields.city,undefined);
});
test('spoken ONU aliases require a clear equipment action',()=>{
 for(const n of ['анушка','онушка','энушка','о эн у','ону'])assert.deepEqual(d('ремонт, установил '+n+' за 800').items,[{id:'onu',price:800}],n);
 for(const n of ['анушка','энушка','о эн у'])assert.deepEqual(d('ремонт, не ставил '+n).items,[],n);
});
test('phone normalizer handles form labels and grouped words; invalid numbers remain unset',()=>{
 for(const n of numbers)assert.equal(parse('ремонт, телефон '+n).fields.phone,'(097)123-45-67');
 assert.equal(parse('ремонт, телефон ноль девяносто семь сто двадцать три сорок пять').fields.phone,undefined);
});
test('casual address cue corrects one bounded typo, without requiring separate city/street labels',()=>{
 for(const text of ['ремонт адрес Тестогрд Вигадана 143 квартира 7','ремонт адрес Тестогрд улица Вигадана 143 квартира 7','ремонт адрес Тестоград Вигодана 143 квартира 7']){
  const r=d(text);assert.deepEqual(r.fields,{city:'Тестоград',street:'Вул. Вигадана',house:'143',apartment:'7',type:'Ремонт'},text+' '+JSON.stringify(r));
 }
 const unknown=d('ремонт адрес Тестоград Незнакомая 143 квартира 7');assert.equal(unknown.fields.street,undefined);assert.equal(unknown.fields.house,'143');
});
