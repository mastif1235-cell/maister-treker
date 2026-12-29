require('./guard.cjs')
const fs=require('fs'),vm=require('vm'),path=require('path'),root=process.cwd(),load=n=>require(root+'/js/'+n),check=(k,ok,data)=>console.log(ok?'PASS':'FAIL',k,JSON.stringify(data))
const {createDevice,createServer,journalDouble}=require(root+'/tests/helpers/sync-gas-harness')
const row={id:'case02',date:'31.12.2026',time:'23:40',content:'old',tags:[],sum:2}
async function main(){
const f=path.resolve('tests/dispatcher-per-item.test.js')
await Function('require','check','extra',fs.readFileSync(f,'utf8').split('(async()=>{')[0]+`return (async()=>{
Object.assign(c,extra)
for(const mode of ['http503','counter','partial','empty','error']){
const q=reset();q.enqueueUpsert(tickets[0])
const send=c.MTDispatcherReportClient.createDirectSend({settings:()=>({dispatcherHmacSecret:'F'.repeat(40)}),fetch:async()=>extra.Response.json(mode==='partial'?{ok:true,items:[]}:mode==='empty'?{ok:true}:mode==='error'?{ok:false}:{ok:true,inserted:mode==='counter'?0:1,updated:0,unchanged:0,deleted:mode==='counter'?1:0},{status:mode==='http503'?503:200})})
deps.send=send
await q.flush()
const state=q.delivery(tickets[0].id).state
check('D-'+mode,state!=='sent'&&read().operations.length===1,{state,rows:rows.length,left:read().operations.length,error:q.status().lastError})
}})()`)(require('module').createRequire(f),check,{crypto,Response,MTSyncTransport:load('sync-transport'),setTimeout,clearTimeout,AbortController})
for(const action of ['edit','delete','ackCrash','badKey','duplicates']){
 const server=createServer(),d=await createDevice({server}),storage=d.storage
 if(action==='badKey')d.ctx.settings.syncHmacSecret='Z'.repeat(40)
 if(action==='duplicates')for(let i=0;i<2;i++)server.ticketSheet.rows.push([row.id,row.date,row.time,'stale',0,'','',''])
 let gate=Promise.withResolvers(),start=Promise.withResolvers(),real=d.transport.send
 d.transport.send=async m=>{const res=await real(m);start.resolve();await gate.promise;return res}
 const op=d.addTicket(row);await start.promise
 if(action==='edit'||action==='delete')await d.engine.recordDiff('ticket',[row],action==='edit'?[{...row,content:'new'}]:[])
 if(action==='ackCrash')storage.save=async()=>{throw Error('quota')}
 gate.resolve();let failed=false;try{await op}catch{failed=true}
 let observed=d
 if(action==='ackCrash'){observed=await createDevice({server,journal:storage.value()});await observed.flush()}
 const s=server.state('ticket',row.id),rows=server.ticketIds().length,pending=observed.engine.pendingCount()
 const ok=action==='badKey'?rows===0&&pending===1:action==='delete'?s.tombstone&&rows===0&&!pending:action==='edit'?rows===1&&server.ticketRow(row.id).content==='new'&&s.revision===2&&!pending:action==='duplicates'?rows===1||pending===1:failed&&rows===1&&!pending&&s.revision===1
 check('gas-'+action,ok,{failed,rows,pending,rev:s.revision,content:server.ticketRow(row.id)?.content})
}
for(const entity of ['ticket','shift']){
 let n=0,on=false,timers=[],gets=0
 const e=new (load('sync-engine-runtime').Engine)({core:load('sync-engine-core'),online:()=>on,storage:journalDouble(),payload:(_,x)=>x,transport:load('sync-transport').create({url:()=> 'https://mock.invalid',secret:()=> 'A'.repeat(40),random:()=>crypto.randomUUID(),fetch:async(u,o)=>{if(o.method==='GET')gets++;else if(++n===20)on=false;return Response.json({status:'ok',state:{}})}}),setTimeout:(f,t)=>timers.push(t)})
 await e.init();await e.recordDiff(entity,[],[entity==='ticket'?row:{id:'shift01',date:row.date,hours:8}]);on=true;await e.flush()
 check('loop-'+entity,n===1&&e.pendingCount()===1,{posts:n,gets,timers,left:e.pendingCount()})
}
}
main().catch(e=>{console.error(e);process.exitCode=1})
