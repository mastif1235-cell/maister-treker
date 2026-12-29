require('./guard.cjs')
const vm=require('vm'),fs=require('fs'),load=n=>require(process.cwd()+'/js/'+n),src=n=>fs.readFileSync('js/'+n+'.js','utf8'),{createDevice,createServer}=require(process.cwd()+'/tests/helpers/sync-gas-harness')
const check=(label,b,detail)=>console.log(b?'PASS':'FAIL',label,JSON.stringify(detail))
const core=load('sync-engine-core'),{Engine}=load('sync-engine-runtime'),T=load('sync-transport'),row={id:'case01',date:'31.12.2026',time:'23:59',content:'old',sum:10,tags:[]}
async function run(){
for(const fault of ['normal','lost','row-before-state','offline']){
 const server=createServer(),call=server.call
 if(fault==='row-before-state'){const write=server.context.syncWriteEntityState_;server.context.syncWriteEntityState_=function(...a){server.context.syncWriteEntityState_=write;throw Error('STOP')}}
 server.call=(m,...a)=>{const r=call(m,...a);if(m==='POST'&&fault==='lost')throw Error('lost');return r}
 const d=await createDevice({server});d.setOnline(fault!=='offline');await d.addTicket(row)
 const phase=[server.ticketIds().length,d.engine.pendingCount()]
 d.setOnline(true);await d.flush()
 const count=server.ticketIds().length
 check('gas-'+fault,count===1&&server.state('ticket',row.id).revision===1&&!d.engine.pendingCount(),{phase,count,ops:d.sendLog})
 await d.editTicket(row.id,{date:'01.01.2027',content:'new'})
 const r=server.ticketRow(row.id);d.ctx.tickets=[];await d.saveTickets()
 check('crud-'+fault,r?.date==='01.01.2027'&&r.content==='new'&&!server.ticketIds().length&&server.state('ticket',row.id).tombstone,{date:r?.date,rows:server.ticketIds().length,tombstone:server.state('ticket',row.id).tombstone})
}
async function setup(fetch){
 let on=false,db={records:{}},timers=[]
 const e=new Engine({core,storage:{load:async()=>structuredClone(db),save:async s=>{db=structuredClone(s)}},online:()=>on,payload:(_,x)=>x,transport:T.create({url:()=> 'https://fixture.invalid',secret:()=> 'S'.repeat(40),random:()=>crypto.randomUUID(),fetch,verifyDelays:[0],postTimeoutMs:80}),setTimeout:(f,t)=>{timers.push(t);return timers.length},clearTimeout:()=>{}})
 await e.init();await e.recordDiff('ticket',[],[row]);on=true;return {e,timers,p:()=>core.pending(db).length,tail:()=>!!db.records['ticket:case01']?.tail}
}
for(const code of [400,401,403,404,409,429,500,503,'badJSON','timeout','partial','wrong','tail']){
 let calls=0,gate=Promise.withResolvers(),started=Promise.withResolvers()
 const {e,timers,p,tail}=await setup(async(u,o)=>{
 calls++;if(code==='timeout')return new Promise(()=>{})
 if(code==='badJSON')return new Response('{')
 if(code==='partial')return Response.json({status:'ok'})
 if(['wrong','tail'].includes(code)){started.resolve();await gate.promise;return Response.json({status:'ok',outcome:'APPLIED',id:'other',requestId:'other',state:{revision:code==='tail'?2:1,fingerprint:'wrong'}})}
 return Response.json({status:'error',code:'HTTP_'+code},{status:code,headers:{'Retry-After':'120'}})
 })
 const a=e.flush(),b=e.flush()
 if(code==='tail'){await started.promise;await e.recordDiff('ticket',[row],[{...row,content:'new'}])}
 gate.resolve()
 await a;check('ack-'+code,p()===1&&a===b&&(code!=='tail'||tail()),{calls,remote:0,pending:p(),tail:tail(),timers})
 if(code===429||code===401){for(let i=0;i<6;i++)await e.flush();check('delay-'+code,code===429?timers[0]>=120000:!timers.length,{timers,calls})}
}
for(const n of [100,1000]){
 let online=false,db,remote=new Map(),max=0,active=0
 const e=new Engine({core,concurrency:3,online:()=>online,payload:(_,x)=>x,storage:{load:async()=>({records:{}}),save:async s=>{db=s}},transport:{send:async m=>{max=Math.max(max,++active);await new Promise(setImmediate);active--;remote.set(m.id,(remote.get(m.id)||0)+1);return {ok:true,confirmed:true,state:{revision:1}}}}})
 await e.init();await e.recordDiff('ticket',[],Array.from({length:n},(_,i)=>({...row,id:'q'+i})));const before=core.pending(db).length;online=true;await Promise.all([e.flush(),e.flush()])
 check('scale-'+n,before===n&&remote.size===n&&Math.max(...remote.values())===1&&!core.pending(db).length&&max<=3,{before,unique:remote.size,max,pending:core.pending(db).length})
}
}
run().catch(e=>{console.error(e);process.exitCode=1})
