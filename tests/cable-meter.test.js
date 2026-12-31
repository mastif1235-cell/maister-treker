'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
require('../js/ticket-form-domain.js');
const m=globalThis.MTCableMeter;
test('planned marks and measured length in both directions, remaining and overshoot',()=>{
  assert.equal(m.calculate({start:'1030',plan:'200',direction:'up'}).target,1230);
  assert.equal(m.calculate({start:'1030',plan:'200',direction:'down'}).target,830);
  assert.equal(m.calculate({start:'1030',end:'1110',plan:'200'}).remaining,120);
  assert.equal(m.calculate({start:'1030',end:'810',plan:'200'}).over,20);
  assert.equal(m.calculate({start:'1030',end:'810'}).actual,220);
  assert.equal(m.calculate({start:'0',end:'12,3'}).actual,12.3);
  assert.equal(m.calculate({start:'13,4',end:'13,1'}).actual,0.3);
  assert.equal(m.calculate({start:'1030',end:'810',direction:'up'}).error,'direction');
  assert.equal(m.calculate({start:'50',plan:'100',direction:'down'}).error,'negative');
  assert.equal(m.calculate({start:'3e2',end:'310'}).error,'invalid');
  assert.equal(m.calculate({start:'',end:'3'}).error,'start');
  assert.equal(m.calculate({start:'30',plan:'200'}).target,null);
});
test('measurements preserve direction and quantity; normal material and money unchanged',async()=>{
  const t={id:'demo-1',type:'Ремонт',date:'24.12.2026',time:'12:00',city:'Тест',street:'Тестова',house:'1',address:'Тестова 1',content:'Ремонт',sum:300,payment:'Готівка',equipment:[],cables:[{id:'optic',label:'Оптика',meters:20,pricePerMeter:15}],presetWorks:[],additionalWork:[]};
  const {projectTicket}=await import('../js/dispatcher-report-projection.mjs'),core=require('../js/dispatcher-report-core.js'),before=projectTicket(t,core,10);
  const row={id:'m-1',start:100,end:80,direction:'down',meters:900,kind:'Оптика'};
  assert.equal(m.add(t,row),true);assert.equal(m.add(t,row),false);assert.equal(m.records(t)[0].meters,20);assert.equal(t.cables[0].meters,20);assert.equal(t.sum,300);
  assert.deepEqual(projectTicket(t,core,10),before);
  const src=fs.readFileSync('app.js','utf8'),part=src.slice(src.indexOf('function ticketToSyncPayload('),src.indexOf('function shiftToSyncPayload('));
  const ctx={MTCableMeter:m};ctx.globalThis=ctx;vm.runInNewContext(part,ctx);
  const payload=ctx.ticketToSyncPayload(t);
  assert.deepEqual(JSON.parse(payload.fullDataJson).cableMeasurements,m.records(t));
  assert.equal(m.records(JSON.parse(JSON.stringify(t)))[0].meters,20);
});
test('screenshot example and free/paid split; only explicitly selected paid metres added',()=>{
  const r=m.calculate({start:'1412',end:'1468'});assert.equal(r.actual,56);assert.equal(r.direction,'up');
  assert.deepEqual(m.billing(56,'none'),{ok:true,paid:0,free:56});
  assert.deepEqual(m.billing(56,'freeLimit','6'),{ok:true,paid:50,free:6});
  assert.deepEqual(m.billing(56,'freeLimit','100'),{ok:true,paid:0,free:56});
  assert.equal(m.billing(56,'manual','57').ok,false);
  assert.deepEqual(m.billing(56,'all'),{ok:true,paid:56,free:0});
  const t={cables:[{label:'Оптика',meters:10,pricePerMeter:5}],payment:'Готівка'};
  assert.equal(m.addWithBilling(t,{id:'a',start:1412,end:1468,direction:'up',kind:'Оптика',billableMeters:0}).ok,true);
  assert.equal(t.cables[0].meters,10);
  assert.equal(m.addWithBilling(t,{id:'b',start:1412,end:1468,direction:'up',kind:'Оптика',billableMeters:50},'append').ok,true);
  assert.equal(t.cables[0].meters,60);assert.equal(t.cables[0].pricePerMeter,5);
  assert.equal(m.addWithBilling(t,{id:'b',start:1412,end:1468,direction:'up',kind:'Оптика',billableMeters:50}).ok,false);
  assert.equal(t.cables[0].meters,60);assert.equal(m.records(t)[0].billableMeters,0);assert.equal(m.records(t)[1].billableMeters,50);
});
test('offline voice recognises only unambiguous single numeric marks and commands',()=>{
  for(const [str,n] of [['254',254],['метка 254',254],['мітка двісті п’ятдесят чотири',254],['двести пятьдесят четыре',254],['дві тисячі сорок',2040],['две тысячи сорок',2040],['2 440',2440],['254,3',254.3],['нуль',0],['п’ять тисяч шістсот сімдесят вісім',5678]])assert.deepEqual(m.voiceCommand(str),{type:'mark',mark:n},str);
  for(const str of ['254 или 255','не 254','500 300','сто сто','двести сто','дві тисячі три тисячі','две тысячи двадцать десять','255 метра или 256','позвони диспетчеру','сохрани заявку'])assert.equal(m.voiceCommand(str),null,str);
  assert.deepEqual(m.voiceCommand('Какая последняя метка?'),{type:'target'});
  assert.deepEqual(m.voiceCommand('сколько осталось'),{type:'remaining'});
  assert.deepEqual(m.voiceCommand('стоп'),{type:'stop'});
  const r=m.calculate({start:200,plan:89,direction:'up',end:254});
  assert.equal(m.voiceReply(r,'ru-RU'),'Метка 254. Осталось 35 метров.');
  assert.equal(m.voiceReply(r,'uk-UA','target'),'Кінцева мітка: 289.');
  assert.match(m.voiceReply(m.calculate({start:200,plan:89,direction:'up',end:300}),'ru-RU'),/Превышение: 11/);
});
test('history contains all standalone and linked measurements, avoids duplicates, shares only selected fields',()=>{
  const r=(id,start,end)=>({id,start,end,direction:'up',recordedAt:'2026-12-24T12:00:00Z',billableMeters:0});
  const standalone=[r('a',10,20),r('b',100,150),...Array.from({length:60},(_,i)=>r('x'+i,0,1))];
  const ticket={id:'ticket',address:'Тестова 14',phone:'SECRET_PHONE',cableMeasurements:[r('b',100,150)]};
  const rows=m.historyRows(standalone,[ticket],t=>t.address);
  assert.equal(rows.length,62);assert.equal(rows.filter(x=>x.id==='b').length,1);
  assert.equal(rows.find(x=>x.id==='b').address,'Тестова 14');
  const selected=m.historyText(rows.filter(x=>x.id==='a'||x.id==='b'));
  assert.match(selected,/Разом фактично: 60 м/);assert.match(selected,/Тестова 14/);assert.doesNotMatch(selected,/SECRET_PHONE/);
  assert.doesNotMatch(m.historyText(rows.filter(x=>x.id==='a')),/Тестова 14/);
});

test('optional fiber counts survive normalization without changing lengths, billing or old records',()=>{
  const base={id:'f',start:100,end:156,direction:'up',billableMeters:12,kind:'Оптика'};
  assert.equal(m.fiberCount(''),null);assert.equal(m.fiberCount('12'),12);assert.equal(m.fiberCount('0'),NaN);
  assert.equal(m.fiberCount('2.5'),NaN);assert.equal(m.fiberCount('10000'),NaN);
  const r=m.records({cableMeasurements:[{...base,fiberCount:12}]})[0];
  assert.equal(r.fiberCount,12);assert.equal(r.meters,56);assert.equal(r.billableMeters,12);
  assert.match(m.description(r),/12 волокон/);
  assert.equal(Object.hasOwn(m.records({cableMeasurements:[base]})[0],'fiberCount'),false);
});

test('short spoken cable marks use grouped digits in Russian and Ukrainian, rejecting ambiguous phrases',()=>{
  const cases=[
    ['пятнадцать двадцать пять',1525],['метка пятнадцать двадцать пять',1525],['п’ятнадцять двадцять п’ять',1525],
    ['тринадцать пятьсот пятнадцать',13515],['сто тридцать пять пятнадцать',13515],['тринадцать пять пятнадцать',13515],
    ['тринадцять п’ятсот п’ятнадцять',13515],['тринадцать тысяч пятьсот пятнадцать',13515],
    ['один пять два пять',1525],['один три пять один пять',13515],['один три пять ноль пять',13505],
    ['15 25',1525],['13 515',13515],['135 15',13515],['15 двадцать пять',1525],['две тысячи двадцать пять',2025],
    ['пятнадцать ноль пять',1505],['двенадцать ноль ноль',1200],['двадцать десять',2010],
    ['один тридцать восемь',138],['сто двадцать пять двадцать пять',12525],['0 0 1 5',15],['1 5 2 5',1525]
  ];
  for(const [phrase,mark] of cases)assert.deepEqual(m.voiceCommand(phrase),{type:'mark',mark},phrase);
  for(const phrase of ['пятнадцать или двадцать пять','пять метров и пятнадцать','не пятнадцать двадцать пять','500 300','сто сто','один два пятьдесят шестьдесят','два раза пять','две тысячи двадцать десять'])assert.equal(m.voiceCommand(phrase),null,phrase);
});

test('115 actual metres, 15 paid replace stale manual 171; accumulate only measured paid and preserve independent cables',()=>{
 const t={cables:[{label:'Оптика',meters:171,pricePerMeter:10},{label:'UTP',meters:7,pricePerMeter:5}]};
 const row={id:'x',start:385,end:500,direction:'up',kind:'Оптика',billableMeters:15,fiberCount:1};
 assert.equal(m.billingTarget(t,'Оптика',15).after,15);
 assert.equal(m.addWithBilling(t,row).ok,true);
 assert.equal(t.cables[0].meters,15);assert.equal(t.cables[0].pricePerMeter,10);assert.equal(t.cables[1].meters,7);
 assert.equal(m.records(t)[0].meters,115);assert.equal(m.records(t)[0].billableMeters,15);
 assert.equal(m.addWithBilling(t,row).ok,false);
 assert.equal(m.addWithBilling(t,{...row,id:'y',start:500,end:510,billableMeters:10}).ok,true);assert.equal(t.cables[0].meters,25);
 assert.equal(m.addWithBilling(t,{...row,id:'z',start:510,end:520,billableMeters:0},'measured').ok,true);assert.equal(t.cables[0].meters,25);
 assert.equal(m.addWithBilling(t,{...row,id:'k',start:520,end:530,billableMeters:0},'record').ok,true);assert.equal(t.cables[0].meters,25);
});

test('pending first mark survives serialization and completes once without charging until explicit billing',()=>{
 const t={id:'pending-demo',date:'24.12.2026',time:'12:00',cables:[{label:'Оптика',meters:7,pricePerMeter:10}],sum:70,payment:'Готівка'};
 const row={id:'pending-1',start:385,kind:'Оптика',fiberCount:4,recordedAt:'2026-12-24T10:00:00Z'};
 assert.equal(m.savePending(t,row),true);
 assert.deepEqual(m.pendingRecords(t),[row]);assert.equal(m.records(t).length,0);assert.equal(m.paidTotal(t,'Оптика'),0);
 assert.equal(m.historyRows([], [t],()=> 'Test').length,0);assert.equal(t.cables[0].meters,7);
 assert.equal(m.savePending(t,{...row,start:''}),false);
 assert.equal(m.savePending(t,{...row,start:0}),true);assert.equal(m.pendingRecords(t)[0].start,0);
 assert.equal(m.savePending(t,row),true);
 const restored=JSON.parse(JSON.stringify(t));
 const src=fs.readFileSync('app.js','utf8'),ctx={MTCableMeter:m};ctx.globalThis=ctx;
 vm.runInNewContext(src.slice(src.indexOf('function ticketToSyncPayload('),src.indexOf('function shiftToSyncPayload(')),ctx);
 assert.deepEqual(JSON.parse(ctx.ticketToSyncPayload(restored).fullDataJson).cablePendingMeasurements,[row]);
 const complete={...row,end:500,direction:'up',billableMeters:15};
 assert.equal(m.completePending(restored,{...complete,end:385},'measured').ok,false);assert.equal(m.pendingRecords(restored).length,1);assert.equal(restored.cables[0].meters,7);
 assert.equal(m.completePending(restored,complete,'measured').ok,true);
 assert.equal(m.pendingRecords(restored).length,0);assert.equal(m.records(restored).length,1);assert.equal(m.records(restored)[0].id,row.id);
 assert.equal(m.records(restored)[0].meters,115);assert.equal(restored.cables[0].meters,15);
 assert.equal(m.completePending(restored,complete,'append').ok,false);assert.equal(restored.cables[0].meters,15);
 assert.deepEqual(JSON.parse(ctx.ticketToSyncPayload(restored).fullDataJson).cablePendingMeasurements,[]);
});

test('batch attach validates every free measurement, preserves original ids and payment, no partial writes',()=>{
  const a={id:'free-A',start:3120,end:3040,direction:'down',kind:'Оптика',fiberCount:1,billableMeters:0,recordedAt:'2026-12-29T11:25:00Z'};
  const b={id:'free-B',start:540,end:350,direction:'down',kind:'Оптика',fiberCount:2,billableMeters:0,recordedAt:'2026-12-24T21:44:00Z'};
  const t={cables:[{label:'Оптика',meters:25}],sum:250,cableMeasurements:[],cablePendingMeasurements:[]};
  const before=JSON.stringify(t);
  const result=m.prepareFreeBatch(t,[a,b],[a.id,b.id]);
  assert.deepEqual(result.map(r=>[r.id,r.meters,r.billableMeters,r.fiberCount,r.recordedAt]),[['free-A',80,0,1,a.recordedAt],['free-B',190,0,2,b.recordedAt]]);
  for(const ids of [[a.id,'missing'],[a.id,a.id],[]])assert.equal(m.prepareFreeBatch(t,[a,b],ids),null);
  assert.equal(JSON.stringify(t),before);
  assert.equal(m.prepareFreeBatch({...t,cableMeasurements:result},[a,b],[a.id]),null);
  assert.equal(m.prepareFreeBatch({...t,cablePendingMeasurements:[a]},[a,b],[a.id]),null);
  const full={...t,cableMeasurements:Array.from({length:49},(_,i)=>({...a,id:'existing-'+i}))};
  assert.equal(m.prepareFreeBatch(full,[a,b],[a.id,b.id]),null);
  assert.equal(full.cableMeasurements.length,49);
});

test('TinyASR accepts explicit grouped word + three digits, rejects decimal/time and correction',()=>{
  for(const [raw,n] of [['Тринадцять, 515.',13515],['тринадцать, 472.',13472],['13786.',13786],['сто сорок два.',142]])assert.deepEqual(m.tinyVoiceCommand(raw),{type:'mark',mark:n},raw);
  for(const raw of ['15:25.','15, 25.','15,515','не сто, а двісті','142. 142.','13.5','оплати сто','9999999'])assert.equal(m.tinyVoiceCommand(raw),null,raw);
  assert.equal(m.tinyVoiceCommand('стоп').type,'stop');
});
