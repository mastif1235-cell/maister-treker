'use strict';
// Run from the new checkout, passing a local v92.37 runtime-9192 checkout.
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),assert=require('node:assert/strict');
const old=path.resolve(process.argv[2]),current=process.cwd();
const read=(root,name)=>fs.readFileSync(path.join(root,name),'utf8');
const harness=root=>require(path.join(root,'tests/helpers/sync-gas-harness.js'));
function wire(device,root){
 const app=read(root,'app.js');
 vm.runInContext(app.slice(app.indexOf('function ticketToSyncPayload('),app.indexOf('function shiftToSyncPayload(')),device.ctx);
 vm.runInContext(read(root,'js/app-format-utils.js'),device.ctx);
 device.engine.payload=(_,t)=>device.ctx.ticketToSyncPayload(t);
}
(async()=>{
 assert.match(read(old,'sw.js'),/runtime-9192/);
 const server=harness(current).createServer();
 const first=await harness(old).createDevice({server,online:false});
 wire(first,old);
 const ticket={id:'mock-9201',date:'18.12.2026',time:'10:00',type:'Ремонт',content:'TEST-ONLY',login:'FAKE-LOGIN-9201',masterNote:'FAKE-NOTE-9201',note:'TEST-PUBLIC'};
 await first.addTicket(ticket);
 assert.equal(first.isSynced('ticket',ticket.id),false);
 assert.ok(JSON.stringify(first.journal()).includes(ticket.login));
 const state=JSON.parse(JSON.stringify({tickets:first.ctx.tickets,journal:first.journal()}));
 const next=await harness(current).createDevice({server,online:false,...state});
 wire(next,current);
 assert.equal(next.isSynced('ticket',ticket.id),false);
 assert.equal(server.requests.length,0);
 assert.deepEqual(JSON.parse(JSON.stringify(next.ctx.tickets)),state.tickets);
 next.setOnline(true);
 await next.flush();
 assert.ok(next.isSynced('ticket',ticket.id));
 assert.equal(server.ticketRow(ticket.id).content,ticket.content);
 assert.equal(JSON.parse(server.ticketRow(ticket.id).fullDataJson).note,ticket.note);
 for(const key of ['login','masterNote']){
   assert.equal(next.ticket(ticket.id)[key],ticket[key]);
   assert.ok(!JSON.stringify(server.requests).includes(ticket[key]));
 }
 const count=server.requests.length;
 await next.flush();
 assert.equal(server.requests.length,count);
 console.log('PASS offline journal upgrade, local fields, mock delivery and no repeated write');
})().catch(e=>{console.error(e);process.exitCode=1;});
