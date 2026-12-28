'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const read=name=>fs.readFileSync('js/'+name+'.js','utf8');
const core=require('../js/tools-core');
function run(c,name,start,end){
  const text=read(name),i=text.indexOf(start),j=text.indexOf(end,i);
  assert(i>=0&&j>i);
  vm.runInContext(text.slice(i,j),c);
}
test('order recovery uses the reconciled id even when the draft predates reservation or outlived a failed save',async()=>{
  for(const persisted of [true,false]){
    const c=vm.createContext({
      tickets:persisted?[{id:'T'}]:[],ticketsStorageDegraded:false,
      mtOrder:()=>({id:'N',pendingTicketId:'T'}),
      readTicketDraft:async()=>({orderId:'N',ts:1,editingTicketId:persisted?null:'T',state:persisted?{}:{id:'T'}}),
      openConfirmModal:async()=>true,formatDate(){},formatTime(){},mtDraftNumberInputs:()=>[],mtLegacyNumberKeys:()=>[],
      document:{getElementById:()=>({classList:{remove(){}}})},switchTab(){},showToast(){}
    });
    run(c,'ticket-editor-domain','function mtHasEditingId','const DAILY_MASTERS_KEY');
    c.loadTicketIntoForm=t=>{c.calcState={...t};c.editingTicketId=t.id;};
    await c.restoreDraftIfAny();
    assert.equal(c.editingTicketId??null,persisted?'T':null);
    assert.equal(c.calcState.id??null,persisted?'T':null);
    assert.equal(c.naryadPendingCompletionId,'N');
  }
});
test('plain new ticket discards both stale return targets',()=>{
  const c=vm.createContext({editReturnAddrState:{old:true},editReturnNodeState:()=>{},closeModal(){},resetCalcForm(){},formatDate(){},switchTab(){}});
  run(c,'ticket-address-domain','function startNewTicketFlow','function openAddressNavigator');
  c.startNewTicketFlow('Ремонт',{geoLat:48},null);
  assert.equal(c.editReturnAddrState,null);assert.equal(c.editReturnNodeState,null);
});
test('node storage exceptions preserve point and links and allow retry',async()=>{
  for(const fail of ['tickets','points']){
    const c=vm.createContext({MTToolsCore:core,toolsNetworkPoints:[{id:'P'}],tickets:[{networkPointIds:['P']}],
      saveTickets:async()=>{if(fail==='tickets')throw Error('test');return true;},
      toolsSaveNetworkPoints:()=>{throw Error('test');},settings:{},showToast(){},
      openModal:(_,html,o)=>o.onOpen(),document:{getElementById:id=>id.includes('Confirm')?button:{}}});
    const button={};
    run(c,'tools-network-points','async function toolsDeleteNetworkPoint','async function toolsOpenNetworkPhotoViewer');
    c.toolsConfirmDeleteNetworkPoint('P');await button.onclick({currentTarget:button});
    assert.equal(button.disabled,false);assert.equal(c.toolsNetworkPoints[0]?.id,'P');
    assert.deepEqual([...c.tickets[0].networkPointIds],['P']);
  }
});
test('MTB2 after diagnostics and discard retains shared photos, rejects broken links',async()=>{
  const blocks=require('../js/backup-blocks'),disk=new Map(),photos=new Map([['idb:a','data:image/png;base64,YQ=='],['idb:b','data:image/png;base64,Yg==']]);
  const c=vm.createContext({calcState:{city:'М',street:'А',photos:[...photos.keys()]},tickets:[{photos:['idb:b']}],toolsNetworkPoints:[],
    MTToolsCore:core,MT_TOOLS_DRAFT_KEY:'mtToolsCalculatorDraftV1',calcOriginalPhotoKeys:[],editingTicketId:null,
    localStorage:{setItem:(k,v)=>disk.set(k,v),removeItem:k=>disk.delete(k),getItem:k=>disk.get(k)},syncFormToState(){},
    document:{getElementById:()=>({classList:{toggle(){}}})},toolsSuspendTicketAddressInputs(){},toolsOpenDiagnostics(){},
    toolsLeaveDiagnostics(){},fillFormFromState(){},switchTab(){},showToast(){},deletePhotoKey:k=>photos.delete(k)});
  run(c,'tools-domain','function openToolsDiagnosticsFromCalculator','function openToolsDiagnosticsFromProfile');
  run(c,'tools-network-points','function toolsPhotoKeyStillUsed','function toolsDropDeletedNetworkPointFromDraft');
  run(c,'ticket-editor-domain','function cleanupUnsavedNewPhotos','function mtHasEditingId');
  c.openToolsDiagnosticsFromCalculator();assert(disk.size);c.toolsReturnToTicket();c.cleanupUnsavedNewPhotos();
  const data={tickets:c.tickets,extras:Object.fromEntries([...disk].map(([k,v])=>[k,JSON.parse(v)]))};
  assert.equal(disk.size,0);assert.deepEqual([...photos.keys()],['idb:b']);
  const chunks=[],pack=()=>blocks.pack(blocks.encode(data,k=>photos.get(k)),'test-only',chunk=>chunks.push(chunk));
  await pack();assert.equal(Buffer.from(chunks[0]).toString('ascii',0,8),'MTBACK02');
  photos.clear();await assert.rejects(pack(),/MISSING_PHOTOS/);
});
test('direct diagnostics return consumes its own route once and keeps the order back button',()=>{
  const stack=['ticket-editor','tools-diagnostics'];
  let hidden;
  const c=vm.createContext({calcState:{},toolsCalculatorDraft:{state:{}},toolsLeaveDiagnostics(){},fillFormFromState(){},switchTab(){},showToast(){},
    appNavigationPeek:()=>({key:stack.at(-1)}),appNavigationDrop:key=>{assert.equal(stack.pop(),key);},
    document:{getElementById:()=>({classList:{toggle:(_,value)=>hidden=value}})}});
  run(c,'tools-domain','function toolsReturnToTicket()','function toolsClearCalculatorDraft');
  c.toolsReturnToTicket();assert.deepEqual(stack,['ticket-editor']);assert.equal(hidden,false);
});
test('failed diagnostics removal must not orphan a referenced photo',()=>{
  const c=vm.createContext({toolsCalculatorDraft:{},localStorage:{removeItem(){throw Error('storage');}},
    MT_TOOLS_DRAFT_KEY:'test',calcState:{photos:['idb:a']},calcOriginalPhotoKeys:[],deletePhotoKey:()=>assert.fail('still owned'),showToast(){}});
  run(c,'tools-domain','function toolsClearCalculatorDraft','function openToolsDiagnosticsFromProfile');
  run(c,'ticket-editor-domain','function cleanupUnsavedNewPhotos','function mtHasEditingId');
  c.cleanupUnsavedNewPhotos();
});

test('diagnostic saved to a new prefilled editor is an unsaved user change after return',()=>{
  const record={timestamp:1700000000000};let saved=0;
  const c=vm.createContext({calcState:{diagnosticHistory:[]},toolsCalculatorDraft:{state:{diagnosticHistory:[record]}},toolsLeaveDiagnostics(){},fillFormFromState(){},switchTab(){},showToast(){},formTouchedByUser:false,saveDraftToLocalStorage(){saved++;},document:{getElementById:()=>({classList:{toggle(){}}})}});
  run(c,'tools-domain','function toolsReturnToTicket()','function toolsClearCalculatorDraft');
  c.toolsReturnToTicket();assert.equal(c.formTouchedByUser,true);assert.equal(saved,1);assert.equal(c.calcState.diagnosticHistory.length,1);
});
