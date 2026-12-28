const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),test=require('node:test');
const read=n=>fs.readFileSync('js/'+n+'.js','utf8');
test('same tab keeps history and node closes locally',()=>{
 assert.match(read('ui-orchestration'),/if\(btn.classList.contains\('active'\)\)return/);
 assert.match(read('tools-network-points'),/modalNavigationKey==='tools-nodes'\)\?closePointDetails/);
});
test('nested actions retain caller',()=>{
 const s=read('ticket-address-domain');
 for(const call of ['shareTicket','showDogovor','sendTicketToDispatcher'])assert.match(s,new RegExp(call+'[(][^;]+captureCompassAddressReturn'));
 assert.match(s,/showNaryadQueue\(viewDate,all,scroll/);
 assert.match(s,/apartmentScroll/);
 assert.match(read('ticket-editor-domain'),/listReturn/);
});
test('diagnostics restores original tab and exact profile callback',()=>{
 let called=0,tab,back;
 const s=read('tools-domain'),c=vm.createContext({appNavigationPush:(key,cb)=>back=cb,switchTab:t=>tab=t,renderToolsScreen(){},toolsLeaveDiagnostics(){},renderAddressNav(){}});
 vm.runInContext(s.slice(s.indexOf('function toolsOpenDiagnostics('),s.indexOf('function openToolsDiagnosticsFromCalculator')),c);
 c.toolsOpenDiagnostics({},'tickets',()=>{called++},'tools');back();assert.equal(tab,'tools');assert.equal(called,1);
});
