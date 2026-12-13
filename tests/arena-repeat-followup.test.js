'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const read=path=>fs.readFileSync(path,'utf8');
const fields={f_rawSum:{},f_rawContent:{}};
let nextChoice,opened=0;
const ctx={
  document:{getElementById:id=>fields[id]},closeModal(){},
  openModal(_title,_html,opts){
    opened++;
    if(!nextChoice)return opts.onClose();
    const buttons=new Map();
    opts.onOpen({querySelector(id){const b={};buttons.set(id,b);return b;}});
    buttons.get(nextChoice).onclick();
  }
};
vm.createContext(ctx);
const editor=read('js/ticket-editor-domain.js');
vm.runInContext(editor.slice(0,editor.indexOf('function hasUnsavedChanges')),ctx);
for(const path of ['js/report-utils.js','js/calendar-stats-render.js'])vm.runInContext(read(path),ctx);
(async()=>{
  const check=async(state,choice)=>{ctx.calcState={type:'Імпорт',...state};nextChoice=choice;return ctx.reconcileImportedTicketAmount();};
  const original='Вигаданий опис\r\nВСЬОГО: 1 240,75 грн\r\nПримітка';
  const base={content:original,sum:1240.75,_origContent:original,_origSum:1240.75};
  assert(await check({...base,sum:1250.30},'[data-import-number]'));
  assert.equal(ctx.calcState.content,'Вигаданий опис\r\nВСЬОГО: 1250,30 грн\r\nПримітка');
  assert(await check({...base,content:original.replace('1 240,75','1 210.40')},'[data-import-text]'));
  assert.equal(ctx.calcState.sum,1210.4);
  assert.equal(await check({...base,sum:40}),false);
  assert.equal(ctx.calcState.content,original);
  assert(await check({...base,content:original+'\nСума: 13 грн',sum:40}));
  assert(await check({...base,_origSum:10,sum:10,content:original+'\nНова примітка'}));
  assert(await check({...base,type:'Ремонт',sum:40}));
  assert.equal(opened,3);
  assert.equal(ctx.reportPeriodLabel('day','10.06.2026'),'10 червня 2026');
  const rows=Array.from({length:10},(_,i)=>({ticket_id:'id-'+i,date:'10.06.2026',time:'12:00',reason:'UNKNOWN_TYPE'}));
  const review=ctx.buildOnuReviewText(rows,8);
  assert.match(review,/Потребують перевірки \(10\)/);
  assert.match(review,/Показано 8 із 10/);
  assert.doesNotMatch(review,/id-8/);
  assert.match(ctx.buildOnuReviewText(rows),/id-9/);
  assert.equal(rows.length,10);
  console.log('PASS import amount decisions, legacy and ambiguous text, June label, bounded ONU presentation');
})().catch(error=>{console.error(error);process.exitCode=1;});
