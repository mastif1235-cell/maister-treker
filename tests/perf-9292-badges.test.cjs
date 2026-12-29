const vm=require('node:vm'),assert=require('node:assert/strict'),fs=require('node:fs');
const app=fs.readFileSync('app.js','utf8'),frames=[];
let banners=0;
const badge={closest:()=>({dataset:{id:'a'}})},ctx={tickets:[],requestAnimationFrame:f=>frames.push(f),
 document:{getElementById:()=>true,querySelectorAll:q=>q.includes('tickets')?[badge]:[]},
 ticketTableBadge:(t,missing)=>missing.has(t.id)?'pending':'confirmed',renderSyncQueueBanner:()=>banners++};
vm.runInNewContext(app.slice(app.indexOf('let syncIndicatorsPending'),app.indexOf('async function init()')),ctx);
for(const n of [10,100,1000]){
 for(let i=0;i<2*n;i++)ctx.scheduleSyncIndicators();
 assert.equal(frames.length,1);
 ctx.tickets=[{id:'a',localJournalMissing:true}];frames.shift()();assert.equal(badge.outerHTML,'pending');
 ctx.tickets=[];ctx.scheduleSyncIndicators();frames.shift()();assert.equal(badge.outerHTML,'confirmed');
}
assert.equal(banners,6);
