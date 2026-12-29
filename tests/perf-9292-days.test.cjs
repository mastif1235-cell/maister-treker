const fs=require('fs'),vm=require('vm'),assert=require('assert/strict');
const ctx=vm.createContext({tickets:[]});
for(const file of ['core-utils','tickets-domain'])vm.runInContext(fs.readFileSync('js/'+file+'.js','utf8'),ctx);
const orig=ctx.parseDateStrict;let reads=0;ctx.parseDateStrict=d=>{reads++;return orig(d)};
for(const n of [700,5000,10000]){
 ctx.tickets=Array.from({length:n},(_,i)=>({id:String(i),time:i%2?'12:00':'10:00',date:i<100?(i%2?'2026-12-29':'29.12.2026'):i===101?'bad':'28.12.2026'}));
 const rows=ctx.ticketsForDate('29.12.2026');
 for(const k of [20,100]){
  const list=rows.slice(0,k);reads=0;
  const num=ctx.mtDailyNumbers(list,rows);
  assert.deepEqual(list.map(num),Array.from({length:k},(_,i)=>i+1));assert.ok(reads<=2*k+1);
 }
 const subset=[ctx.tickets[98],ctx.tickets[101],ctx.tickets[100],ctx.tickets[3]];
 reads=0;const nums=subset.map(ctx.mtDailyNumbers(subset,null));assert.ok(reads<=n+8);
 assert.deepEqual(nums,subset.map(t=>ctx.getDailyTicketNumber(t)));
 ctx.tickets[98].date='28.12.2026';ctx.tickets.splice(0,1);
 assert.deepEqual(subset.map(ctx.mtDailyNumbers(subset,null)),subset.map(t=>ctx.getDailyTicketNumber(t)));
}
