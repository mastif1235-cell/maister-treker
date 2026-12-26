'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const c=vm.createContext({console});
for(const name of ['phone-utils','address-book','ticket-address-domain'])
  vm.runInContext(fs.readFileSync('js/'+name+'.js','utf8'),c,{filename:name});
const legacy={cities:['Дніпро','Миколаївка','Миколаївка 1','Краснопілля'],streets:{'Дніпро':['вул. Тестова','Ген. Пушкіна'],'Миколаївка 1':['Центральна'],'Краснопілля':['Банківська','Загорянська']}};
function parse(raw,config=legacy){
  const res=JSON.parse(JSON.stringify(c.naryadPrefill(raw,config)));
  assert.equal(res.masterNote,raw,'keep the exact pasted order');
  delete res.masterNote; return res;
}
for(const raw of ['0671234567','+380671234567','+380 67 123 45 67','+38 (067) 123-45-67','80671234567','067.123.45.67','067 123 45 67','067‑123‑45‑67']){
  assert.deepEqual(parse('Активація є '+raw),{phone:'(067)123-45-67'},raw);
}
assert.deepEqual(parse('0671234567 або +38 067 123 45 67'),{phone:'(067)123-45-67'},'same number, different formats');
for(const raw of ['0671234567 або 0501112233','ЛС 0671234567','ЛС 49014','1067123456789','06712\n34567']){
  assert.deepEqual(parse(raw),{},'ambiguity/identifier/incomplete '+raw);
}
assert.deepEqual(parse('+38 (067) 123-45-67 Дніпро, вул. Тестова 15Б, кв. 22\nПІБ: Іван Тестовий\nЛС 49014'),
  {phone:'(067)123-45-67',city:'Дніпро',street:'вул. Тестова',house:'15Б',apartment:'22',clientName:'Іван Тестовий'});
assert.deepEqual(parse('кв. 22; буд. 15 Б; 067.123.45.67; вул. Тестова; Дніпро'),
  {phone:'(067)123-45-67',city:'Дніпро',street:'вул. Тестова',house:'15Б',apartment:'22'});
assert.deepEqual(parse('Миколаївка 1 Центральна 2/14 067.123.45.67'),
  {phone:'(067)123-45-67',city:'Миколаївка 1',street:'Центральна',house:'2/14'});
assert.deepEqual(parse('Краснопілля вул. Загорянська 15Б активація є, но интернета нет. 0671234567'),
  {phone:'(067)123-45-67',city:'Краснопілля',street:'Загорянська',house:'15Б'});
for(const raw of ['Дніпро Тестова 12 а не 13','Дніпро Тестова 300 грн','Дніпро Тестова 12; буд. 13'])assert.deepEqual(parse(raw),{city:'Дніпро',street:'вул. Тестова'},raw);
assert.deepEqual(parse('Дніпро Тестова 067 123 45 67'),{phone:'(067)123-45-67',city:'Дніпро',street:'вул. Тестова'});
assert.deepEqual(parse('Дніпро Невідома 12 0671234567'),{phone:'(067)123-45-67',city:'Дніпро'});
assert.deepEqual(parse('Дніпро Краснопілля Банківська 2/14'),{});
assert.deepEqual(parse('Котовського 10'),{});
assert.deepEqual(parse('Дніпро Тестова 12 кв. 4 кв. 5'),{city:'Дніпро',street:'вул. Тестова',house:'12'});
const dto=(id,name,aliases=[],active=true)=>({id:'00000000-0000-4000-8000-'+String(id).padStart(12,'0'),name,aliases,active,createdAt:'2026-12-25T00:00:00Z',updatedAt:'2026-12-25T00:00:00Z'});
const city=dto(1,'Краснопілля',['Краснополье']),otherCity=dto(2,'Дніпро');
const configs={addressBook:{version:1,cities:[city,otherCity],streets:[
  {...dto(3,'Загорянська',['Загорянская']),cityId:city.id},
  {...dto(4,'Банківська',['Банковская']),cityId:city.id},
  {...dto(5,'Стара',['Застаріла'],false),cityId:city.id},
  {...dto(6,'Інша',['Загорянская']),cityId:otherCity.id}
]}};
assert.deepEqual(parse('Краснополье ул. Загорянская 15Б 0671234567',configs),{phone:'(067)123-45-67',city:'Краснопілля',street:'Загорянська',house:'15Б'});
assert.deepEqual(parse('Краснополье ул. Банковская 2/14',configs),{city:'Краснопілля',street:'Банківська',house:'2/14'});
assert.deepEqual(parse('Краснополье Застаріла 5',configs),{city:'Краснопілля'});
configs.addressBook.streets.push({...dto(7,'Друга',['Загорянская']),cityId:city.id});
assert.deepEqual(parse('Краснополье ул. Загорянская 15Б',configs),{city:'Краснопілля'},'ambiguous alias never invented');
console.log('PASS dispatcher prefill: phone, arbitrary field order, exact address, aliases, conflict handling, raw note');
