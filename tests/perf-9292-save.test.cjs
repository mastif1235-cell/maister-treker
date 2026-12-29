const vm=require('node:vm'),assert=require('node:assert/strict'),fs=require('node:fs');
const writes=[],release=[],diffs=[];
const ctx=vm.createContext({ticketsRevision:0,tickets:[{id:'a',nested:{value:0}},{id:'b',amount:1}],syncTicketsSnapshot:[],
 localStorage:{removeItem(){}},ticketsDbPut:async v=>{writes.push(v);return true},
 syncEngine:{state:{records:{}},recordDiff:(_,before,after,intent,dirty)=>{diffs.push([...dirty]);return new Promise(r=>release.push(r))}}});
vm.runInContext(fs.readFileSync('js/ticket-state-storage.js','utf8'),ctx);
(async()=>{
 const a=ctx.saveTickets('a');ctx.tickets[1].amount=2;const b=ctx.saveTickets('b');
 release.shift()();assert.ok(await a);release.shift()();assert.ok(await b);
 assert.equal(writes.length,2);assert.ok(writes.every(w=>w[1].amount===2));
 assert.notEqual(ctx.syncTicketsSnapshot,writes[1]);
 ctx.tickets[0].nested.value=3;assert.equal(writes[1][0].nested.value,0);
 const c=ctx.saveTickets('a');ctx.tickets[1].amount=4;release.shift()();assert.ok(await c);
 assert.equal(writes[2][1].amount,4);assert.equal(ctx.syncTicketsSnapshot[1].amount,2);
 const d=ctx.saveTickets('a');release.shift()();assert.ok(await d);
 assert.deepEqual(diffs.at(-1),['b']);assert.equal(writes[3][0].nested.value,3);
})().catch(e=>{console.error(e);process.exitCode=1});
