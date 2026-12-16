'use strict';
// Run: node scripts/benchmark-address-synthetic.cjs [path-to-baseline-address-render.js]
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {performance}=require('node:perf_hooks'),assert=require('node:assert/strict');
const tickets=Array.from({length:6000},(_,i)=>({
 city:'City '+(i%60),street:'Street '+(Math.floor(i/60)%25),
 house:String(Math.floor(i/1500)%4+1),apartment:String(i%30+1)
}));
const candidate=path.join(__dirname,'..','js','address-render.js');
function load(file){
 const c=vm.createContext({tickets,escapeHtml:String,ticketApartmentKey:t=>t.apartment,
  addrNavState:{level:'city'},addrNavSearchQuery:''});
 vm.runInContext(fs.readFileSync(file,'utf8'),c,{filename:file});return c;
}
const cases=[{level:'city'},{level:'street',city:'City 5'},{level:'house',city:'City 5',street:'Street 2'}];
function measure(c,state,query){
 c.addrNavState=state;c.addrNavSearchQuery=query;
 const html=c.addrNavResultsAreaHtml(),times=[];
 for(let i=0;i<5;i++){const start=performance.now();c.addrNavResultsAreaHtml();times.push(performance.now()-start);}
 times.sort((a,b)=>a-b);return {html,medianMs:Number(times[2].toFixed(2))};
}
const next=load(candidate),base=process.argv[2]?load(path.resolve(process.argv[2])):null;
for(const state of cases)for(const query of ['','1']){
 const a=measure(next,state,query),b=base?measure(base,state,query):null;
 if(b)assert.equal(a.html,b.html,'Rendering parity for '+state.level);
 console.log(JSON.stringify({level:state.level,query,tickets:tickets.length,candidateMs:a.medianMs,baselineMs:b?.medianMs??null}));
}
