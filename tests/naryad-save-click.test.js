'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const day='17.12.2026',text='Тестове ул. Макетна 12 ремонт 0001234567';
function fixture(active,done){
 const rows=Array.from({length:active+done},(_,i)=>({id:String(i+1),text:'test '+i,date:day,done:i>=active}));
 let disk=JSON.stringify(rows),fail=false,title,toast;
 const nodes={},get=id=>nodes[id]??={value:'',addEventListener(k,f){this[k]=f;}};
 const ctx={naryadQueue:rows,tickets:[],currentTicketDate:day,document:{querySelector:()=>null,querySelectorAll:()=>[],getElementById:get},
 localStorage:{setItem(k,v){assert.equal(k,'naryadQueue');if(fail)throw Error('quota');disk=v;}},
 showToast:m=>toast=m,openModal(t,html,opts){title=t;opts.onOpen?.(get('modal'));}};
 vm.createContext(ctx);
 for(const name of ['core-utils','data-utils','phone-utils','naryad-render','storage-orchestration','ticket-address-domain']){
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../js/'+name+'.js'),'utf8'),ctx,{filename:name});
 }
 function open(id){ctx.showAddNaryadModal(day,id);get('addNaryadInput').value=text;get('addNaryadDateInput').value='2026-12-17';}
 open();
 return {ctx,open,click:()=>get('addNaryadSaveBtn').click(),fail:v=>fail=v,read:()=>JSON.parse(disk),title:()=>title,error:()=>get('naryadEditorError').textContent,toast:()=>toast};
}
const a=fixture(0,0);a.click();assert.equal(a.read().length,1);assert.equal(a.title(),'Наряди від диспетчера');
const b=fixture(1,199);b.click();console.log(b.title(),b.read().length,b.toast());assert.equal(b.read().length,201);assert.equal(b.read().filter(x=>x.done).length,199);
b.open();b.click();assert.equal(b.read().length,201,'no duplicate');
const full=fixture(200,4);full.click();assert.match(full.error(),/200 активних/);assert.equal(full.read().length,204);
const last=fixture(199,7);last.click();assert.equal(last.read().filter(x=>!x.done).length,200);
const quota=fixture(0,0);quota.fail(true);quota.click();assert.equal(quota.ctx.naryadQueue.length,0);assert.match(quota.error(),/Не збережено/);assert.equal(quota.title(),'Новий наряд');
quota.fail(false);quota.click();assert.equal(quota.read().length,1);
const edit=fixture(1,0);edit.open('1');edit.fail(true);edit.click();assert.equal(edit.ctx.naryadQueue[0].text,'test 0');assert.match(edit.error(),/Не збережено/);
edit.fail(false);edit.click();assert.equal(edit.read()[0].text,text);
const match=fixture(0,0);match.ctx.tickets=[{id:'fake',phone:'0001234567'}];match.click();assert.match(match.title(),/Знайдено збіг/);
const bad=fixture(0,0);bad.ctx.findNaryadMatches=()=>{throw Error('synthetic')};bad.click();assert.equal(bad.title(),'Наряди від диспетчера');assert.equal(bad.read().length,1);
console.log('PASS naryad save, duplicate, capacity, rollback, retry, match and fallback');
