const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const ab=require('../js/address-book'),link=require('../js/address-book-link');
const item=(i,name)=>({id:'10000000-0000-4000-8000-'+String(i).padStart(12,'0'),name,aliases:['Стара'],active:true,createdAt:'2025-01-01',updatedAt:'2026-12-01'});
const c=item(0,'Місто'),street=i=>({...item(i,'Вулиця '+i),cityId:c.id});
const book={version:1,cities:[c],streets:[street(1),street(2)]};
for(const active of [true,false]){
  book.streets[1].active=active;
  const resolve=ab.indexedResolver(book);
  for(const s of [' Стара ','Вулиця 1','вулиця 2','Інша',''])assert.deepEqual(resolve(c.name,s),ab.resolve(book,c.name,s));
}
const t={city:c.name,street:'Стара',house:'12',apartment:'5'};
const ctx=vm.createContext({tickets:[t],settings:{addressBook:book,homePassports:[]},MTTicketAddressLink:link});
vm.runInContext(fs.readFileSync('js/address-render.js','utf8'),ctx);
const find=()=>ctx.mtHomeDirectoryEntry({...t,street:'Вулиця 1'});
assert.ok(find());assert.equal(find(),find());
book.streets[1].active=true;assert.equal(find(),null);
ctx.settings.addressBook=structuredClone(book);ctx.settings.addressBook.streets.pop();assert.ok(find());
t.apartment='';assert.equal(find(),null);
t.apartment='55';assert.ok(find());ctx.tickets.pop();assert.equal(find(),null);
