const fs=require('fs'),{createRequire}=require('module'),path=require('path')
function fixture(name,ranges,end){
const f=path.resolve('tests/dispatcher-report-'+name+'.test.js'),lines=fs.readFileSync(f,'utf8').split('\n')
return Function('require',ranges.map(([a,b])=>lines.slice(a-1,b).join('\n')).join('\n')+'\n'+end)(createRequire(f))}
let server=fixture('gas',[[1,23],[157,165]],`
let visible=[],breakView=false
Object.assign(c.SpreadsheetApp,spreadsheetAppMock())
c.reportRender_=(_,rs)=>{
const m=renderSheet()
if(breakView)throw Error('REPORT_LAYOUT_CONFLICT')
actualRender(m.ss,rs)
visible=m.calls.find(v=>v.method==='setRichTextValues').args[0].flat().map(v=>v.text)
}
return {direct,make(id,v,date,comment){let d={...dto(id,v),work_date:date,dispatcher_comment:comment};d.source_hash=c.reportHash_(d);return d},fail(x){breakView=x},read:()=>[rows.map(x=>[x.ticket_id,x.work_date]),visible]}`)
let harness=fixture('pwa',[[1,14]],'return harness')
;(async()=>{
const old=server.make('old-id',1,'2026-12-31','OLDDEC')
console.log('dec',server.direct('report_sync_all',{tickets:[old],rebuild:true}),server.read())
const h=harness();h.tickets.splice(1);h.deps.dto=async(t,v)=>server.make(t.id,v,'2027-01-01','NEWJAN')
let req;h.deps.send=async(_,r)=>{req=r;let a=server.direct(r.action,r,r.request_id);console.log('ack',r.rebuild,a);return a}
server.fail(true);h.q.fullSync();await h.q.flush()
console.log('failed view',h.q.delivery('test-0'),h.q.status().pending,server.read())
const assert=require('node:assert/strict')
assert.equal(h.q.delivery('test-0').visible,false)
assert(!server.read()[1].join('').includes('NEWJAN'))
server.fail(false)
const replay=server.direct(req.action,req,req.request_id)
assert.equal(replay.ok,true);assert.equal(replay.view_request,undefined)
const next=harness(JSON.parse(h.raw()))
let n=0
next.deps.send=async(_,r)=>{
  assert.equal(r.action,'report_rebuild')
  n++
  return server.direct(r.action,r,'view-only-'+n)
}
await next.q.flush();assert.equal(n,0)
next.tick();next.deps.requestId=()=> 'view-only-'+(n+1)
await next.q.flush()
assert.equal(next.q.delivery('test-0').visible,true)
const migrated=harness({...JSON.parse(h.raw()),receipts:[{id:'old-id',version:1}]})
migrated.deps.requestId=()=> 'history-check-001'
migrated.deps.send=async(_,r)=>{
  assert.equal(r.action,'report_rebuild')
  assert(!r.tickets&&!r.deletes)
  return server.direct(r.action,r,r.request_id)
}
await migrated.q.flush()
assert.equal(migrated.q.delivery('old-id').visible,true)
assert.equal(migrated.q.status().legacyView,0)
const [rows,cells]=server.read()
assert.equal(rows.length,2)
for(const label of ['NEWJAN','OLDDEC','01.01.2027','31.12.2026'])assert.equal(cells.filter(x=>x.includes(label)).length,1)
assert.equal(cells.filter(x=>x.includes('1 нарядів · 0 грн')).length,2)
console.log('recovered',rows,cells)
})().catch(e=>{console.error(e);process.exitCode=1})
