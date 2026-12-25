'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8').replace(/\r\n/g, '\n');
const source = read('js/ticket-editor-financial.js');
const editor = read('js/ticket-editor-domain.js');
const {loaded:bootModules,cached:cachedModules}=require('./helpers/startup-modules.cjs');
// Pin the published financial block after raw edit support was shared with imports.
assert.equal(crypto.createHash('sha256').update(source.slice(source.indexOf('function computeTotal(){')).trim()).digest('hex'),
  '2667dd451e2171833c50a5cfeafcd88706a2e342316986b7fee281181387b2a7');
for (const name of ['computeTotal','buildMixedPaymentItems','renderMixedPaymentItems','updateMixedPaymentVisibility']) {
  assert.equal((source.match(new RegExp('function '+name+'\\(', 'g')) || []).length, 1);
  assert.doesNotMatch(editor, new RegExp('function '+name+'\\('));
}
assert.doesNotMatch(source, /addEventListener|setInterval|setTimeout/);
const editorIndex=bootModules.indexOf('js/ticket-editor-domain.js');
const financeIndex=bootModules.indexOf('js/ticket-editor-financial.js');
assert.ok(editorIndex>=0 && editorIndex<financeIndex && financeIndex<bootModules.indexOf('js/tickets-bindings.js'));
assert.equal(cachedModules.filter(file=>file==='js/ticket-editor-financial.js').length,1);
const elements = {};
for (const id of ['f_rawSum','f_payment','f_callFee','f_tariff','calcTotal','mixedPaymentItemsWrap','mixedPaymentHint','mixedPaymentWrap']) {
  elements[id] = {value:'0', innerHTML:'', textContent:'', classList:{toggle(name,value){this[name]=value;}}};
}
for(const id of ['f_rawSum','f_callFee','f_tariff'])Object.assign(elements[id],{id,dataset:{ticketNumber:'money'},setAttribute(){}});
const context = {document:{getElementById:id=>elements[id],querySelectorAll:()=>['f_rawSum','f_callFee','f_tariff'].map(id=>elements[id])}, calcState:{baseCallFee:150,equipment:[],cables:[],additionalWork:[],presetWorks:[]},
  settings:{freeRepairCallThreshold:0}, fmtMoney:value=>String(value), escapeHtml:value=>String(value), getEffectiveType:()=> 'Ремонт'};
vm.createContext(context);
vm.runInContext(read('js/finance-utils.js'), context);
vm.runInContext(editor.slice(editor.indexOf('function ticketUsesRawEditor'),editor.indexOf('function readRawTicketText')), context);
vm.runInContext(editor.slice(editor.indexOf('const mtNumberErrors='),editor.indexOf('function mtDraftNumberInputs')),context);
vm.runInContext(editor.match(/function mtDraftNumberInputs\(\)\{[\s\S]*?\n\}/)[0]+'\n'+editor.match(/function mtInvalidTicketNumbers\(\)\{[\s\S]*?\n\}/)[0],context);
vm.runInContext(source, context);
assert.equal(elements.calcTotal.textContent, '', 'loading declarations has no initialization effects');
elements.f_callFee.value='150';
elements.f_tariff.value='100';
elements.f_payment.value='Готівка';
assert.equal(context.computeTotal(),250);
elements.f_tariff.value='12,5';assert.equal(context.computeTotal(),162.5);elements.f_tariff.value='-1';assert.ok(Number.isNaN(context.computeTotal()));elements.f_tariff.value='100';
elements.f_payment.value='Безкоштовно';
assert.equal(context.computeTotal(),0);
context.calcState.cloudImported=true;
elements.f_rawSum.value='321';
assert.equal(context.computeTotal(),321);
context.calcState.cloudImported=false;
elements.f_payment.value='Змішана';
assert.equal(context.computeTotal(),250);
assert.equal(context.calcState.cashAmount,250);
const items=context.buildMixedPaymentItems();
context.calcState.itemPayments[items[0].key]='card';
context.updateMixedPaymentVisibility();
assert.equal(context.calcState.cardAmount,items[0].amount);
assert.equal(context.calcState.cashAmount+context.calcState.cardAmount,250);
assert.equal(elements.mixedPaymentWrap.classList.hidden,false);
elements.f_payment.value='Готівка';
context.updateMixedPaymentVisibility();
assert.equal(elements.mixedPaymentWrap.classList.hidden,true);
console.log('PASS editor financial extraction: exact body, classic API/load order, totals and mixed payment');
