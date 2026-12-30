require('./guard.cjs')
const fs=require('fs'),vm=require('vm'),root=process.cwd(),load=n=>require(root+'/js/'+n),check=(k,ok,data)=>console.log(ok?'PASS':'FAIL',k,JSON.stringify(data))
const {createDevice,createServer}=require(root+'/tests/helpers/sync-gas-harness')
async function main(){
const m=load('ticket-form-domain'),core=load('dispatcher-report-core'),{buildDTO}=await import(require('node:url').pathToFileURL(root+'/js/dispatcher-report-projection.mjs').href)
const a={MTTicketIncident:m},s=fs.readFileSync('app.js','utf8');vm.runInNewContext(s.slice(s.indexOf('function ticketToSyncPayload('),s.indexOf('async function loadFromCloud(')),a)
let mass=m.empty();mass.city='Alpha';mass=m.add(mass,{street:'Beta',house:'9'},'link1').value
const server=createServer(),d=await createDevice({server,modules:['backup']});d.engine.payload=(e,t)=>a.ticketToSyncPayload(t)
for(const [i,extra] of [{},{type:'Інше',massIncident:mass,otherNote:m.note(mass)},{type:'Інше',networkPointIds:['node1'],otherNote:'Вузол'},{orderId:'order1'}].entries()){
const item={type:'Ремонт',id:'work-'+i,date:i%2?'01.01.2027':'31.12.2026',time:i%2?'00:01':'23:59',tags:[],sum:0,content:'old',password:'PRIVATE_1',masterNote:'PRIVATE_2',login:'PRIVATE_3',clientName:'Test Name',phone:'+380000000001',...extra}
await d.addTicket(item)
const r=server.ticketRow(item.id),dto=await buildDTO(item,core,1000),data=JSON.parse(r.fullDataJson)
check('fields-'+i,r.date===item.date&&r.time===item.time&&dto.work_date===item.date.split('.').reverse().join('-')&&!JSON.stringify(r).includes('PRIVATE_')&&!/PRIVATE_/.test(JSON.stringify(dto))&&(i!==1||data.massIncident.rows.length===1)&&(i!==2||data.networkPointIds[0]==='node1'),{date:r.date,time:r.time,report:dto.work_date,contacts:!!dto.client_phone,orderInSheet:!!data.orderId,node:data.networkPointIds.length,mass:!!data.massIncident})
}
await d.ctx.exportJsonBackup();const old=d.encrypted[0];await d.editTicket('work-0',{content:'new'})
const before=d.sendLog.length;d.ctx.openConfirmModal=async()=>false
await d.restoreFileBackup(old)
check('cancel-restore',d.ticket('work-0')?.content==='new'&&before===d.sendLog.length,{local:d.ticket('work-0')?.content,extra:d.sendLog.length-before})
d.ctx.openConfirmModal=async()=>true
const restored=await d.restoreFileBackup(old)
check('explicit-restore-no-send',restored&&before===d.sendLog.length&&server.ticketRow('work-0').content==='new',{restored,local:d.ticket('work-0')?.content,remote:server.ticketRow('work-0').content,extra:d.sendLog.length-before})
for(const date of ['2026-12-31','2027-01-01','2026-02-29']){const x=a.shiftToSyncPayload({id:'s',hours:8,date,coworker:'Test'});check('shift-'+date,x.date===(date.endsWith('29')?'':date.split('-').reverse().join('.')),{date:x.date})}
}
main().catch(e=>{console.error(e);process.exitCode=1})
