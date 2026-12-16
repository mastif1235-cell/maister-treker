'use strict';
const vm=require('node:vm'),assert=require('node:assert/strict'),fs=require('node:fs');
const c=vm.createContext({console,MTTicketCompactView:{updateModeButton(){}},document:{getElementById:()=>({set textContent(s){throw Error(s);}})},showToast(){},ticketSignalMatchesQuery:()=>false});
for(const f of ['core-utils','data-utils','tickets-domain','ticket-editor-domain'])vm.runInContext(fs.readFileSync('js/'+f+'.js','utf8'),c);
(async()=>{
  const mac='AABBCCDDEEFF';
  c.tickets=[{id:1,macAddress:mac,date:'30.12.2026',type:'Ремонт',address:'A'},{id:'2',content:'🔧 MAC ONU: aa-bb-cc-dd-ee-ff',date:'01.01.2027',type:'Підключення',address:'B'},{id:'3',date:'13.07.2025',macHistory:[{macAddress:mac,date:'01.02.2025',address:'C'}]}];
  for(const q of ['aa:bb:cc:dd:ee:ff','MAC: AA-BB-CC-DD-EE-FF','aabb.ccdd.eeff','MAC AABBCCDDEEFF',mac]){
    assert.equal(c.mtFullMac(q),mac);c.searchQuery=q;assert.throws(()=>c.renderMainTicketList(),/Знайдено: 3/);
  }
  assert.equal(c.mtFullMac(mac+'7'),'');assert.equal(c.mtFullMac('serial:'+mac),'');
  c.editingTicketId='1';c.calcState={macAddress:mac};
  let confirm;c.openConfirmModal=async opts=>{confirm=opts;return false;};
  assert.equal(await c.mtCheckMacBeforeSave(),false);
  assert.match(confirm.message,/01.01.2027.*B.*Підключення/);assert.doesNotMatch(confirm.message,/30.12.2026/);
  c.openConfirmModal=async()=>true;assert.equal(await c.mtCheckMacBeforeSave(),true);
  c.calcState.macAddress='001122334455';assert.equal(await c.mtCheckMacBeforeSave(),true);
  assert.equal(c.calcState.macHistory[0].macAddress,mac);assert.equal(c.tickets[0].macAddress,mac);
  console.log('PASS MAC formats, structured and legacy data, history across years, cancel, reuse and self-exclusion');
})().catch(e=>{console.error(e);process.exitCode=1});
