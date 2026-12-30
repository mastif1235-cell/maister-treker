require('./guard.cjs')
const fs=require('fs'),vm=require('vm'),path=require('path'),read=f=>fs.readFileSync(f,'utf8'),load=n=>require(process.cwd()+'/js/'+n),check=(k,ok,data)=>console.log(ok?'PASS':'FAIL',k,JSON.stringify(data))
function harness(file,code){
 const f=path.resolve('tests/'+file+'.test.js')
 return Function('require','__dirname','check',read(f).split('(async()=>{')[0]+code)(require('module').createRequire(f),path.dirname(f),check)
}
async function run(){
for(const why of ['message is not modified','rate limited','server error','message to edit not found','lost','long']){
 let warnings=[];let live=why==='message to edit not found'||why==='lost'||why==='long'?[]:['old'],calls=0
 const c={showToast:m=>warnings.push(m),settings:{tgBotToken:'dummy',tgMyChatId:'1',tgShiftsMsgMonth:'12',tgShiftsMsgId:why.includes('not found')?88:live.length},localMonthKey:()=> '12',saveSettings(){},fetch:async(u,o)=>{
 calls++;if(u.endsWith('editMessageText'))return Response.json({ok:false,description:why},{status:why==='rate limited'?429:why==='server error'?503:400})
 live.push(JSON.parse(o.body).text);if(why==='lost'&&calls===1)throw Error('lost');return Response.json({ok:true,result:{message_id:live.length,chat:{id:1}}})
 }}
 vm.runInNewContext(read('js/shifts-domain.js').match(/let shiftsTelegramSyncBusy[\s\S]*?(?=async function shareMonthShifts)/)[0],c)
 c.buildCurrentMonthShiftsTelegramText=()=> 'y'.repeat(why==='long'?4200:30)
 await c.syncShiftsMonthlyTelegramMessage();if(why==='lost')await c.syncShiftsMonthlyTelegramMessage()
 check('shifts-'+why,why==='long'?calls===0&&warnings.some(m=>m.includes('завеликий')):live.length===1,{calls,messages:live.map(x=>x.length)})
}
for(const mode of ['partial','lost','rejected','double','long','mixed','ok']){
 let log=[],sent=[],store=new Map(),attempts=0
 const c={tickets:[{id:1,content:'x'.repeat(mode==='long'?4100:32)}],dispatcherForwardText:s=>s,settings:{tgBotToken:'test',tgMyChatId:'1',tgDispatchers:[{chatId:'1'}]},navigator:{onLine:true},MTSingleWriterLock:{warn:()=>true,canWrite:()=>true},localMonthKey:()=> '2027-01',localStorage:{getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},showToast:m=>log.push(m),fetch:async(u,o)=>{
 attempts++;const {chat_id:id,text}=JSON.parse(o.body)
 if(mode==='partial')return Response.json({ok:true})
 if(mode==='rejected'||id==='2')return Response.json({ok:false,description:'invalid chat'},{status:400})
 sent.push([id,text.length]);if(mode==='lost')throw Error('lost')
 return Response.json({ok:true,result:{message_id:sent.length,chat:{id}}})
 }}
 vm.runInNewContext(read('js/photo-telegram-domain.js'),c);require('../helpers/load-telegram-security.cjs')(c);c.buildMonthlyTelegramReport=async()=> 'report'
 if(['double','long','mixed'].includes(mode)){
 const jobs=[];if(mode==='mixed')c.chooseDispatcherAndSend=f=>jobs.push(f(['1','2']))
 for(let i=0;i<(mode==='long'?1:2);i++)await c.sendTicketToDispatcher(1)
 await Promise.all(jobs);await new Promise(setImmediate)
 check('dispatcher-'+mode,mode==='long'?!attempts&&log.some(m=>m.includes('завеликий')):sent.length===1,{attempts,sent,last:log.at(-1)})
 }else{
 await c.mtMonthlySend(false);await c.mtMonthlySend(false)
 let marker=store.get('mtMonthlyAttempt:2027-01')||'-'
 check('monthly-'+mode,mode==='ok'?marker==='sent'&&sent.length===1:mode==='rejected'?marker==='-':marker==='pending'&&attempts===1,{marker,sent,attempts})
 }
 checkRate(c,mode)
}
function checkRate(c,m){if(m==='ok'){let delay=c.telegramRetryAfterMs(null,{parameters:{retry_after:120}});check('tg-delay',delay>=120000,{delay})}}
await harness('telegram-photo-dedup',`return (async()=>{
for(const mode of ['offline','json','online']){
const ticket={...TICKET_BASE,id:'mock',photos:[]}, {world,context:c}=makeWorld({ticket}),real=c.fetch
let first=true;c.fetch=async(u,o)=>{const r=await real(u,o);if(first&&u.endsWith('sendDocument')){first=false;if(mode==='json')return {json:async()=>{throw SyntaxError()}};c.navigator.onLine=mode!=='offline';throw Error('lost')}return r}
await c.backupTicketToTelegramNow(ticket)
const phase=[ticket.tgBackupPending,ticket.tgBackupAmbiguous];c.navigator.onLine=true
if(ticket.tgBackupPending)await c.retryPendingTelegramBackups()
const counts=summarize(world.live)
check('archive-'+mode,phase[1]===true&&counts.json===1,{phase,counts})
}})()`)
await harness('dispatcher-per-item',`return (async()=>{
for(const n of [100,1000]){
 let q=reset();tickets.length=0;for(let i=0;i<n;i++){const t={id:'synthetic-'+i};tickets.push(t);q.enqueueUpsert(t)}
 mode='lost';await q.flush();let before=[rows.length,read().operations.length];mode=''
 q=c.MTDispatcherReportClient.createOutbox(deps);q.connectionReady();for(let i=0;i<60&&q.status().unresolved;i++){clock+=130000;await q.flush()}
 check('D-'+n,rows.length===n&&new Set(rows.map(x=>x.ticket_id)).size===n&&!q.status().unresolved,{before,rows:rows.length,unique:new Set(rows.map(x=>x.ticket_id)).size,remaining:q.status().unresolved,error:q.status().lastError})
}})()`)
}
run().catch(e=>{console.error(e);process.exitCode=1})
