'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const ctx={URL};
vm.runInNewContext(fs.readFileSync('js/dispatcher-report-client.js','utf8'),ctx);
const create=ctx.MTDispatcherReportClient.createOutbox;
const config={dispatcherReportEndpoint:'https://script.google.com/macros/s/synthetic/exec',dispatcherReportEnabled:false};
const primary=new Map(),journal=new Map(),tickets=new Map(),calls=[];
let primaryFails=false,journalFails=false,clock=100;
const deps={
  settings:()=>config,now:()=>clock,ticket:id=>tickets.get(id),tickets:()=>[...tickets.values()],
  storage:{getItem:k=>primary.get(k),setItem(k,v){if(primaryFails)throw Error('quota');primary.set(k,v);}},
  intentStorage:{
    async load(){if(journalFails)throw Error('IDB unavailable');return [...journal.values()];},
    async change(intent,remove){
      if(journalFails)throw Error('IDB unavailable');
      if(journal.get(intent.id)?.version>intent.version)return false;
      if(remove)journal.delete(intent.id);else journal.set(intent.id,intent);
      return true;
    }
  },
  requestId:()=> 'synthetic-request',setTimeout:()=>0,clearTimeout:()=>{},
  dto:async(t,version)=>({ticket_id:t.id,source_version:version,sum:t.sum}),
  async send(_url,r,canSend){
    assert(canSend());
    const stored=JSON.parse(primary.get('mtDispatcherReportOutboxV1'));
    assert(r.tickets.concat(r.deletes).every(o=>stored.operations.some(n=>n.id===o.ticket_id&&n.version===o.source_version)));
    calls.push(r);
    return {ok:true,items:require("./helpers/report-ack.cjs")(r),inserted:0,updated:r.tickets.length,unchanged:0,deleted:r.deletes.length};
  }
};
(async()=>{
  let q=create(deps);
  tickets.set('edited',{id:'edited',sum:12,content:'synthetic private text'});
  assert.equal((await q.submit('edited','upsert')).state,'queued');
  await q.flush();
  assert.equal(q.delivery('edited').state,'sent');
  const initial=calls[0].tickets[0].source_version;
  tickets.set('neighbor',{id:'neighbor',sum:27});
  await q.submit('neighbor','upsert');
  const previous=primary.get('mtDispatcherReportOutboxV1');
  primaryFails=true;
  tickets.set('edited',{id:'edited',sum:23});
  assert.equal((await q.submit('edited','upsert')).state,'deferred');
  assert.equal(q.delivery('edited').state,'pending');
  assert.deepEqual(Object.keys(journal.get('edited')).sort(),['action','endpoint','id','version']);
  assert.equal(primary.get('mtDispatcherReportOutboxV1'),previous);
  await q.flush();
  assert.equal(calls.length,1);
  q=create(deps);
  assert.equal(q.delivery('edited').state,'pending');
  await q.recoverIntents();
  assert.equal(q.delivery('edited').code,'REPORT_INTENT_DEFERRED');
  primaryFails=false;
  await q.retry('edited');
  assert.equal(calls.length,2);
  assert.equal(calls[1].tickets[0].sum,23);
  assert(calls[1].tickets[0].source_version>initial);
  assert.equal(q.delivery('edited').state,'sent');
  assert.equal(q.delivery('neighbor').state,'pending');
  assert.equal(journal.size,0);

  primaryFails=true;
  tickets.get('edited').sum=26;
  await q.submit('edited','upsert');
  const beforeDelete=journal.get('edited').version;
  tickets.delete('edited');
  assert.equal((await q.submit('edited','delete')).state,'deferred');
  assert.equal(journal.get('edited').action,'delete');
  assert(journal.get('edited').version>beforeDelete);
  q=create(deps);
  primaryFails=false;
  await q.retry('edited');
  assert.equal(calls[2].tickets.length,0);
  assert.equal(calls[2].deletes[0].ticket_id,'edited');
  assert.notEqual(q.delivery('edited').state,'sent');

  // Existing queue entries remain eligible once storage is healthy. No
  // superseded version may be projected or reported sent meanwhile.
  primaryFails=true;journalFails=true;
  tickets.get('neighbor').sum=40;
  assert.equal((await q.submit('neighbor','upsert')).state,'failed');
  assert.equal(q.delivery('neighbor').state,'error');
  primaryFails=false;
  await q.flush();
  assert.equal(calls.length,3);
  journalFails=false;
  await q.retry('neighbor');
  assert.equal(calls[3].tickets[0].sum,40);
  assert.equal(q.delivery('neighbor').state,'sent');

  // A duplicate journal entry left by interrupted cleanup deduplicates on
  // the durable version. Current endpoint is checked before recovery.
  journal.set('neighbor',{id:'neighbor',action:'upsert',version:calls[3].tickets[0].source_version,endpoint:config.dispatcherReportEndpoint});
  q=create(deps);
  await q.retry('neighbor');
  assert.equal(calls.length,4);
  assert.equal(journal.size,0);
  assert.equal(q.delivery('neighbor').state,'sent');
  console.log('PASS dispatcher intent recovery: quota, restart, supersession, scoped retry, unavailable journal, ACK deduplication');
})().catch(error=>{console.error(error);process.exitCode=1;});
