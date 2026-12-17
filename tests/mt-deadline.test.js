'use strict';
const assert=require('node:assert/strict'),api=require('../js/sync-transport');
(async()=>{
 const signals=[];
 const tr=api.create({fetch:async(_,o)=>{
  signals.push(o.signal);
  return {ok:true,json:()=>new Promise(resolve=>setTimeout(()=>resolve({status:'ok'}),90))};
 },url:()=>'https://example.test',secret:()=>'a'.repeat(40),random:()=>'x'.repeat(22),now:Date.now,postTimeoutMs:10,verifyTimeoutMs:10,verifyDelays:[0]});
 const r=await tr.send({entity:'ticket',id:'t',revision:1,action:'addTicket',body:{},requestId:'1'.repeat(24)});
 assert(!r.ok);assert.equal(signals.length,2);assert(signals.every(s=>s.aborted));
 console.log('PASS MT-05 deadline covers body and verification');
})().catch(e=>{console.error(e);process.exitCode=1});
