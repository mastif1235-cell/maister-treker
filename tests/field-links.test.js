const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),test=require('node:test');
const read=n=>fs.readFileSync('js/'+n+'.js','utf8');
test('unassigned history remains separate and private houses stay private',()=>{
 const a={city:'Тест',street:'Поле',house:'1',geoLat:48,geoLng:35},tickets=[{...a,id:'a'},{...a,id:'b',apartment:'1'},{...a,id:'c',street:'Інша'}];
 const c=vm.createContext({tickets,settings:{},ticketSortKey:t=>t.id,MTToolsCore:require('../js/tools-core')});
 vm.runInContext(read('address-render'),c);
 const markers=c.mtCompassMapObjects(tickets,[],[],null);
 assert.equal(markers.length,2);assert.equal(markers.find(m=>m.passport).profiles.length,2);
 assert.equal(c.mtHomeApartmentTickets({...a,apartment:'(без кв.)'}).map(t=>t.id).join(),'a');
 assert.equal(c.mtHomeApartmentTickets({...a,apartment:'1'}).map(t=>t.id).join(),'b');
});
test('node deletion and address change are explicit',()=>{
 assert.match(read('tools-network-points'),/subscriberCount/);
 assert.match(read('tools-network-points'),/finally.*disabled=false/);
 assert.match(read('ticket-profile-editor'),/nodeDecision/);
});
test('one map render resolves repeated street only once and preserves ambiguous aliases',()=>{
 let calls=0;
 const c=vm.createContext({ticketSortKey:t=>t.id,MTToolsCore:require('../js/tools-core'),MTTicketAddressLink:{linkResolution(){calls++;return {cityId:'a',streetId:'b'}}}});
 vm.runInContext(read('address-render'),c);
 const list=Array.from({length:100},(_,i)=>({id:String(i),city:'Тест',street:'Поле',house:String(i),apartment:'1',geoLat:48,geoLng:35}));
 const rows=list.map(a=>({...a,street:'Степ',updatedAt:'2026',geoLat:49,entrances:'',access:'',entry:'',note:'',point:''}));
 const map=c.mtCompassMapObjects(list,[],[...rows,{...rows[0],street:'Поля'}],{});
 assert.equal(map.length,100);assert.equal(map.find(h=>h.house==='0').lat,48);
 assert.equal(map.filter(h=>h.lat===49).length,99);assert.equal(calls,3);
});
test('save progress and breadcrumbs are wired',()=>{
 for(const file of ['ticket-address-domain','tools-network-points'])assert.match(read(file),/saveButton.textContent='Зберігаю…'/);
 assert.match(read('ticket-address-domain'),/restoreAncestor/);
 assert.doesNotMatch(read('ticket-address-domain'),/abonent-back-map-btn/);
});
test('switchTab owns map rendering',()=>{
 assert.doesNotMatch(read('tools-domain'),/switchTab\('tools'\);renderToolsScreen\('map'\);/);
 assert.match(read('ui-orchestration'),/tab==='tools'.*renderToolsScreen\(\)/);
});
