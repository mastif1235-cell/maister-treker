const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict');
let now=0,locks=0,out='';
const handlers={},classes=new Set(),button={dataset:{ticketKey:'1'}};
const document={body:{classList:{add:k=>classes.add(k),remove:k=>classes.delete(k),contains:k=>classes.has(k)}},
 addEventListener:(k,f)=>handlers[k]=f,getElementById:k=>k==='lockScreen'?{classList:{contains:()=>true}}:null,createElement:()=>({click(){}})};
const ctx=vm.createContext({showToast(){},window:{},settings:{appLockEnabled:true,appLockPasswordVerifier:'mock'},document,Date:{now:()=>now},setTimeout(){},clearTimeout(){},
 tickets:[{id:1,password:'SYNTH',type:'SYNTH',note:'SYNTH',sum:53}],shifts:[],fmtMoney:String,Blob:class{constructor(parts){out=parts.join('')}},URL:{createObjectURL(){},revokeObjectURL(){}}});
for(const mod of ['security-lock','reports-domain'])vm.runInContext(fs.readFileSync('js/'+mod+'.js','utf8'),ctx);
ctx.showLockScreen=()=>locks++;
handlers.click({target:{closest:()=>button}});
assert.equal(button.textContent,'SYNTH');
document.hidden=true;handlers.visibilitychange();
assert(classes.has('mt-background'));assert.equal(button.textContent,'Показати');
now=31000;document.hidden=false;handlers.visibilitychange();assert.equal(locks,1);
for(const fmt of ['md','txt']){ctx.downloadExport(fmt,true,false);assert(!out.includes('SYNTH'));assert(out.includes('53'))}
ctx.escapeHtml=String;
vm.runInContext(fs.readFileSync('js/address-render.js','utf8'),ctx);
const html=ctx.addrAbonentProfileHtml(ctx.tickets);
assert(!html.includes('SYNTH'));assert(html.includes('mt-reveal'));
const source=fs.readFileSync('js/ticket-address-domain.js','utf8');
vm.runInContext(source.slice(source.indexOf('function mtReadProfileFields(')),ctx);
assert.equal(ctx.mtReadProfileFields('{"accountTicketKey":"1"}').password,'SYNTH');
