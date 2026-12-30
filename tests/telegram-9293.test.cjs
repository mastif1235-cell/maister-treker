const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const ticket={id:'demo',password:'synthetic-primary',login:'synthetic',masterNote:'private\nPassword: synthetic-text',content:'test',photos:['idb:fake'],note:'copy synthetic-primary',nested:{password:'synthetic-primary'}};
const ctx=vm.createContext({document:{addEventListener(){}},tickets:[ticket],deletedTickets:[],APP_VERSION:'test',FormData,Blob,settings:{tgBotToken:'synthetic'},buildTelegramBackupText(){},telegramBackupFetchJson:async(url,opts)=>{check(JSON.parse(await opts.body.get('document').text()));return {ok:true}}});
const read=n=>fs.readFileSync('js/'+n+'.js','utf8');
const check=o=>{assert.equal(o.password,undefined);assert(!JSON.stringify(o).includes('synthetic-primary'));assert(!JSON.stringify(o).includes('synthetic-text'));assert.equal(o.login,ticket.login)};
const domain=read('photo-telegram-domain');
assert(domain.includes('const jsonTicket = securityTelegramSanitizeTicketForArchive(t)'));
vm.runInContext(domain.slice(domain.indexOf('async function editTelegramBackupDocumentMessage'),domain.indexOf('const telegramBackupQueues')),ctx);
for(const n of ['security-telegram','telegram-full-snapshot'])vm.runInContext(read(n),ctx);
(async()=>{
 check(ctx.securityTelegramSanitizeTicketForArchive(ticket));
 check(ctx.buildFullSnapshotObject(1).tickets[0]);
 assert(!ctx.buildTelegramBackupText(ticket).includes('synthetic-'));
 for(const op of ['sendDocument','editMessageMedia','sendDocument']){
   const body=new FormData();body.append('document',new Blob([JSON.stringify(ticket)]),'ticket-demo.json');
   await ctx.telegramBackupFetchJson('https://api.telegram.org/botfake/'+op,{body},ticket);
 }
 await ctx.editTelegramBackupDocumentMessage(ticket,'demo',1,new Blob([JSON.stringify(ticket)]),'ticket-demo.json');
 assert.equal(ticket.password,'synthetic-primary');
 console.log('PASS new, replace, retry, snapshot, text, unchanged source');
})().catch(e=>{console.error(e);process.exitCode=1});
