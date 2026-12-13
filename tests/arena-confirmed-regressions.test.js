'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const core=require('../js/dispatcher-report-core.js');

(async ()=>{
  const p=await import('../js/dispatcher-report-projection.mjs');
  const t=(id,patch={})=>({id,date:'13.12.2026',time:'12:00',equipment:[],...patch});
  const records=[
    t('new-other',{type:'Інше',onuAccountingVersion:1,content:'Нова нотатка'}),
    t('old-note',{type:'Інше',content:'📋 НОТАТКА\n📅 13.12.2026 12:00\nПеревірка заявки на ремонт'}),
    t('connection',{type:'Підключення',content:'📋 ЗАЯВКА: ПІДКЛЮЧЕННЯ',equipment:[{id:'onu',checked:true}]}),
    t('repair',{type:'Ремонт',content:'📋 ЗАЯВКА: РЕМОНТ',equipment:[{id:'onu',price:100}]}),
    t('ambiguous',{type:'Імпорт',content:'Потрібна перевірка'}),
    t('contradictory',{type:'Інше',tags:['repair'],content:'📋 НОТАТКА\nСуперечливий тип'}),
  ];
  const before=JSON.stringify(records);
  const dto=await p.buildDTO(records[2],core,100);
  const result=p.localOnuStatistics(records,core);
  assert.deepEqual([result.connection,result.repair],[1,1]);
  assert.deepEqual(result.unknown.map(row=>[row.ticket_id,row.reason]),[['ambiguous','UNKNOWN_TYPE'],['contradictory','UNKNOWN_TYPE']]);
  assert.equal(JSON.stringify(records),before);
  assert.deepEqual(await p.buildDTO(records[2],core,100),dto);

  const report=vm.createContext({isTicketOnuEquipment:core.isOnuEquipment});
  for(const f of ['js/report-utils.js','js/calendar-stats-render.js'])vm.runInContext(fs.readFileSync(f,'utf8'),report);
  const paid=[{payment:'Готівка',sum:100},{payment:'Безготівка',sum:200},{payment:'Змішана',sum:300,cashAmount:125,cardAmount:175}];
  const all=[...paid,{payment:'Безкоштовно',sum:75.25},{payment:'Безкоштовно',sum:0}];
  const totals=report.calculateTicketReportTotals(all);
  assert.deepEqual(JSON.parse(JSON.stringify(totals)),{count:5,total:675.25,cashTotal:225,cardTotal:375,unallocated:75.25});
  const format=(list,totals)=>report.buildTicketReportText({list,title:'тест',full:false,totals,formatMoney:Number});
  assert.match(format(all,totals),/Різниця без рознесення за оплатою: 75,25 грн \(не підтверджує надходження\)/);
  assert.doesNotMatch(format(paid,report.calculateTicketReportTotals(paid)),/Різниця без рознесення/);

  const ctx=vm.createContext({URL,setTimeout,clearTimeout});
  vm.runInContext(fs.readFileSync('js/dispatcher-report-client.js','utf8'),ctx);
  const operations=Array.from({length:10000},(_,i)=>({id:'qa-'+i,action:'upsert',version:i+1,attempts:0,next:0,error:''}));
  const seed={operations,receipts:[{id:'qa-new',version:6},{id:'qa-0',version:6}]};
  let raw=JSON.stringify(seed),writes=0,fail=false;
  const deps={storage:{getItem:()=>raw,setItem:(_k,v)=>{writes++;if(fail)throw Error('TEST_QUOTA');raw=v;}},
    now:()=>20000,settings:()=>({dispatcherReportEnabled:false}),online:()=>false,send:()=>assert.fail('unexpected send')};
  const q=ctx.MTDispatcherReportClient.createOutbox(deps);
  assert.equal(q.enqueueUpsert({id:'qa-new'}),false);
  assert.equal(q.status().lastError,'REPORT_CAPACITY');
  assert.equal(writes,0);
  assert.deepEqual(JSON.parse(raw),seed);
  fail=true;
  assert.equal(q.enqueueUpsert({id:'qa-0'}),false);
  assert.equal(q.status().lastError,'LOCAL_QUEUE_UNAVAILABLE');
  assert.deepEqual(JSON.parse(raw),seed);
  fail=false;
  assert.equal(q.enqueueUpsert({id:'qa-1'}),true);
  const after=JSON.parse(raw);
  assert.equal(after.operations.length,10000);
  assert.equal(after.operations.find(o=>o.id==='qa-0').version,1);
  assert.deepEqual(after.receipts,seed.receipts);
  console.log('PASS historical note, ONU totals, financial gap, capacity and quota rollback');
})().catch(e=>{console.error(e);process.exitCode=1;});
