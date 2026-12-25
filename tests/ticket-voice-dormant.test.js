'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const source=name=>fs.readFileSync(path.join(__dirname,'../js',name),'utf8');
function realm(){
 const storage=new Map(),modals=[];
 const ctx={sessionStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)},openModal:(title,html)=>modals.push({title,html}),closeModal(){}};
 vm.createContext(ctx);vm.runInContext(source('ticket-address-domain.js'),ctx);
 return {ctx,storage,modals};
}
test('normal menu hides experimental voice only; manual types and mass incident remain available',()=>{
 const {ctx,modals}=realm();
 assert.equal(ctx.mtTicketVoiceEntryEnabled(),false);
 ctx.showTicketTypePicker(()=>{},null,{voice:true});
 const html=modals.at(-1).html;
 assert.doesNotMatch(html,/voiceTicketFab|Надиктувати заявку/);
 for(const type of ['Підключення','Ремонт','Інше','Масова аварія'])assert.ok(html.includes(type));
 vm.runInContext(source('ticket-voice.js'),ctx);
 ctx.MTTicketVoice.open();
 assert.equal(modals.length,1,'direct open does not launch a voice modal in normal mode');
 assert.equal(typeof ctx.MTTicketVoice.validateDraftAddress,'function','legacy draft validator remains present');
});
test('explicit isolated dev flag exposes only the original experimental entry',()=>{
 const {ctx,storage,modals}=realm();
 storage.set('mtTicketVoiceDevTest','1');assert.equal(ctx.mtTicketVoiceEntryEnabled(),true);
 ctx.showTicketTypePicker(()=>{},null,{voice:true});assert.match(modals.at(-1).html,/id="voiceTicketFab"/);
 ctx.showTicketTypePicker(()=>{},null);assert.doesNotMatch(modals.at(-1).html,/voiceTicketFab/);
});
