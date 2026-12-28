'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const c={isSameMonth:(d)=>d.endsWith('12.2026')};
for(const file of ['finance-utils','report-utils','shift-utils','dispatcher-report-core']){
  vm.runInNewContext(fs.readFileSync('js/'+file+'.js','utf8'),c);
}
const total=x=>c.calculateTicketTotal(x).total;
for(const payment of ['Готівка','Безготівка','Змішана']){
  for(const [price,expected] of [[63.92,1099.99],[63.93,800],[63.94,800.01]]){
    const equipment=[736.06,0.01,price].map(price=>({price}));
    assert.equal(total({type:'Ремонт',baseCallFee:300,freeRepairCallThreshold:800,equipment,payment}),expected);
  }
}
assert.equal(total({equipment:[{qty:2,price:100}]}),200);
assert.equal(total({equipment:[{qty:2,price:100,priceBasis:'batch'}]}),100);
assert.equal(total({type:'Підключення',equipment:[{id:'onu',qty:2,price:100}]}),0);
assert.equal(total({cables:[{meters:15,pricePerMeter:10}],cableMeasurements:[{meters:115,billableMeters:15}]}),150);
assert.equal(total({cables:[{meters:115,pricePerMeter:0}]}),0);
assert.equal(total({cables:[{meters:1.15,pricePerMeter:16.90}]}),19.44);
assert.equal(total({presetWorks:[{qty:1.005,price:1}]}),1.01);
assert.equal(total({additionalWork:Array(10000).fill({sum:0.01})}),100);
for(const s of ['1e3','-1','Infinity','NaN','100000000.01','9007199254740991'])assert.ok(Number.isNaN(c.parseTicketNumber(s)));
assert.ok(Number.isNaN(total({cables:[{meters:100000000,pricePerMeter:100000000}]})));
const historical=[{date:'31.12.2026',hours:7.5,hourlyRate:150},{date:'01.01.2027',hours:10}];
assert.equal(c.calculateShiftMonthStats(historical,0,180).salary,1125);
assert.equal(c.calculateShiftMonthStats([{date:'31.12.2026',hours:7.5}],0,180).salary,1350);
assert.equal(c.calculateShiftEarnings(2.5,270.27),675.68);
assert.equal(c.calculateShiftEarnings(.5,100.03),50.02);
assert.equal(c.calculateShiftMonthStats([.5,.5].map(hours=>({date:'31.12.2026',hours})),0,100.03).salary,100.03);
assert.equal(c.calculateTicketReportTotals([{sum:'12,50'},{sum:.01}]).total,12.51);
let seed=9288;
const pick=n=>(seed=(Math.imul(seed,1664525)+1013904223)>>>0)%n;
for(let i=0;i<10000;i++){
  const q=pick(500000),p=pick(100000);
  const expected=Number((BigInt(q)*BigInt(p)+500n)/1000n)/100;
  assert.equal(total({cables:[{meters:q/1000,pricePerMeter:p/100}]}),expected);
  assert.equal(c.MTDispatcherReportCore.lineAmount(q/1000,p/100),expected);
}
console.log('PASS finance 9288 thresholds, archived pay, bounds, 10000 BigInt cross-checks');
