'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const core=require('../js/sync-engine-core.js');
const {createServer,createDevice}=require('./helpers/sync-gas-harness.js');
test('batch preserves sequential create, update, delete and attempted head semantics',()=>{
 const job=(id,value)=>({entity:'ticket',id,payload:{content:value}});
 const random=()=> 'synthetic-id';
 const start=core.markAttempted(core.enqueue({records:{}},job('a','before'),random),'ticket','a');
 const copy=structuredClone(start);
 const jobs=[job('a','after'),job('b','one'),job('c','three'),job('b','two'),{entity:'ticket',id:'c',delete:true}];
 const result=core.enqueueBatch(start,jobs,random);
 assert.deepEqual(result,jobs.reduce((s,j)=>core.enqueue(s,j,random),start));
 assert.deepEqual(start,copy);
 core.assertInvariants(result);
 const original=structuredClone(result);
 assert.throws(()=>core.enqueueBatch(result,[job('b','new'),job('c','rejected')],random),/TOMBSTONED/);
 assert.deepEqual(result,original);
});
test('changed IDs preserve deletes, additions, edits, ID zero and private-only changes',async()=>{
 const d=await createDevice({server:createServer(),online:false});
 const rows=[0,1,2,3].map(id=>({id,content:'base'}));
 const after=[{id:0,content:'edited'},rows[1],{...rows[2],login:'private'},{id:4,content:'new'}];
 d.engine.payload=(_,t)=>({content:t.content});
 await d.engine.recordDiff('ticket',rows,after,null,new Set(['0','2','4']));
 assert.deepEqual(Object.keys(d.journal().records).sort(),['ticket:0','ticket:3','ticket:4']);
 assert.equal(d.record('ticket',3).head.action,'deleteTicket');
 assert.equal(d.record('ticket',0).head.body.content,'edited');
 assert.equal(d.storage.saves(),1);
});
