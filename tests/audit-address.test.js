'use strict';
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const tickets=[['A','X','1','1'],['B','Q','5',''],['A','Y','2',''],['A','X','2',''],['A','X','1','2'],['A','X','1','1']].map(([city,street,house,apartment])=>({city,street,house,apartment}));
const c=vm.createContext({tickets,escapeHtml:String,addrNavSearchQuery:'',ticketApartmentKey:t=>t.apartment});
vm.runInContext(fs.readFileSync('js/address-render.js','utf8'),c);
for(const [level,field,first,second] of [['city','city','A','B'],['street','street','X','Y'],['house','house','1','2'],['profiles','apartment','1','2']]){
 c.addrNavState={level,city:'A',street:'X',house:'1'};
 c.addrProfileSummaryButtonHtml=(a,b,attrs)=>attrs;
 const html=c.addrNavResultsAreaHtml(),at=v=>html.indexOf('data-'+field+'="'+v+'"');
 assert.ok(at(first)>=0&&at(first)<at(second),level);
}
assert.equal(c.getApartmentGroupsForHouse('A','X','1').get('1').length,2);
console.log('PASS latest insertion order across city, street, house and apartment');
