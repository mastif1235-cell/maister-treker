'use strict';
const vm=require('vm'),fs=require('fs'),assert=require('node:assert/strict');
const tools=require('../js/tools-core');
const read=n=>fs.readFileSync('js/'+n+'.js','utf8');
(async()=>{
 const nodes={},messages=[],removed=[];
 const el=id=>nodes[id]??={value:'',addEventListener(){},classList:{remove(){}}};
 const ctx=vm.createContext({MTToolsCore:tools,settings:{},tickets:[{id:0,abonentNote:'old'}],toolsNetworkPoints:[],
  document:{getElementById:el,querySelectorAll:()=>[]},escapeHtml:String,openModal:(t,b,o)=>o.onOpen(),showToast:m=>messages.push(m),
  saveTickets:async()=>false,renderAddressNav(){},toolsSaveNetworkPoints:()=>false,deletePhotoKey:async k=>removed.push(k)});
 for(const n of ['ticket-editor-domain','tools-network-points'])vm.runInContext(read(n),ctx);
 ctx.openAbonentNoteEditModal([0],'old');el('abonentNoteEditInput').value='new';
 await el('abonentNoteSaveBtn').onclick();
 assert.equal(ctx.tickets[0].abonentNote,'old');assert.match(messages.pop(),/не підтверджено/);
 ctx.saveTickets=async()=>true;await el('abonentNoteSaveBtn').onclick();assert.equal(ctx.tickets[0].abonentNote,'new');
 const many=Array.from({length:5001},(_,i)=>({id:'p'+i,lat:10,lng:20}));
 assert.equal(tools.sanitizeNetworkPoints(many)[5000].id,'p5000');
 ctx.toolsOpenNetworkPointEditor();el('toolsPointLat').value='10';el('toolsPointLng').value='20';
 ctx.toolsStoreCompressedPhoto=async f=>f;
 const btn=el('toolsPointSaveBtn');
 el('toolsPointPhoto').files=['k',null];await btn.onclick();
 assert.deepEqual(removed,['k']);assert.equal(btn.disabled,false);
 el('toolsPointPhoto').files=['x'];await btn.onclick();assert.deepEqual(removed,['k','x']);
 assert.equal(ctx.toolsNetworkPoints.length,0);assert.equal(btn.disabled,false);
 console.log('PASS MT-01..03');
})().catch(e=>{console.error(e);process.exitCode=1});
