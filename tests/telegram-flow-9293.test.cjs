'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const t={id:'local',date:'2026-12-28',time:'10:00',login:'demo',password:'private-example',content:'Test\nПароль: private-example',note:'Test',masterNote:'Test',photos:[]};
const calls=[],docs=[],errors=[];
let retry=false;
const ctx=vm.createContext({tickets:[t],deletedTickets:[],APP_VERSION:'fixture',document:{addEventListener(){}},
  settings:{tgBotToken:'unused',tgBackupChatId:'unused'},Blob,FormData,URL,TextEncoder,atob,Uint8Array,
  saveTicketsLocalOnly:async()=>true,refreshTicketCardDom(){},showToast(){},setTimeout:f=>queueMicrotask(f),
  MTSafeError:{reportError(e){errors.push(e.message)}},
  fetchWithRetry:async(url,opts)=>{
    const op=url.split('/').pop();calls.push(op);
    if(typeof opts.body==='string')assert(!opts.body.includes(t.password));
    if(op==='sendDocument'||op==='editMessageMedia'){
      const text=await opts.body.get('document').text();
      docs.push({op,raw:text});
      if(retry){retry=false;return {status:429,json:async()=>({error_code:429,parameters:{retry_after:1}})};}
    }
    return {status:200,json:async()=>({ok:true,result:{message_id:calls.length}})};
  }});
const mockTransport=ctx.fetchWithRetry;
for(const name of ['photo-telegram-domain','telegram-full-snapshot','security-telegram'])
  vm.runInContext(fs.readFileSync('js/'+name+'.js','utf8'),ctx);
ctx.fetchWithRetry=mockTransport;
ctx.deleteTicketTelegramMessages=async()=>({failedIds:[],permanentIds:[]});
(async()=>{
 assert(await ctx.backupTicketToTelegram(t),errors.join(','));
 retry=true;
 assert(await ctx.backupTicketToTelegram(t),errors.join(','));
 assert((await ctx.createTelegramFullSnapshot()).ok);
 assert.deepEqual(docs.map(d=>d.op),['sendDocument','editMessageMedia','editMessageMedia','sendDocument']);
 for(const d of docs){assert(!d.raw.includes(t.password));const obj=JSON.parse(d.raw);assert.equal((obj.tickets?.[0]||obj).login,'demo');}
 assert.equal(t.password,'private-example');assert(calls.includes('pinChatMessage'));
 console.log('PASS Telegram real archive functions, mock transport:',calls.join(', '));
})().catch(e=>{console.error(errors,calls,e);process.exitCode=1});
