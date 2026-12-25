'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const ctx=vm.createContext({});
for(const f of ['finance-utils','ticket-form-domain','core-utils','shift-utils'])vm.runInContext(fs.readFileSync('js/'+f+'.js','utf8'),ctx);
const state={cables:[{id:'c',meters:12.5,pricePerMeter:7.25}]};
assert.equal(ctx.calculateTicketTotal(state).total,90.63);
assert.equal(ctx.buildMixedPaymentItemsFromTicket(state)[0].amount,90.63);
const restore=require('../js/restore-from-sheets');
for(const sum of ['12,5','12.5','garbage','-1','12,']){
  const row={id:'t',date:'18.12.2026',sum};
  for(const item of [row,{...row,sum:1,fullDataJson:JSON.stringify({sum})}]){
    const result=restore.cloudTicketToLocal(item);
    if(['12.5','12,5'].includes(sum))assert.equal(result.ticket.sum,12.5);
    else assert.equal(result.reason,'INVALID_NUMBER');
  }
}
console.log('PASS 9253 decimal imports and cent totals');
const meter=ctx.MTCableMeter;
const row=i=>({id:'m'+i,start:i+1,end:i+2,direction:'up',kind:'Оптика',billableMeters:0});
const t={cableMeasurements:Array.from({length:49},(_,i)=>row(i)),cablePendingMeasurements:[row(49)]};
assert.equal(meter.add(t,row(50)),false);
assert.equal(meter.completePending(t,row(49),'record').ok,true);
assert.equal(meter.records(t).length,50);
assert.equal(meter.pendingRecords(t).length,0);
assert.equal(meter.add(t,row(50)),false);
const invalid=[{id:'a',date:''},{id:'b',date:'31.02.2026'}];
assert.equal(ctx.sortShiftsByDateDesc(invalid)[0].id,'b');
const prices=require('../js/pricing/pricing-storage.js');
assert.equal(prices.normalizeAmount('7,5'),7.5);
assert.equal(prices.normalizeAmount('7,'),null);
