require('./guard.cjs')
const fs=require('fs'),path=require('path'),Module=require('module'),check=(k,ok,data)=>console.log(ok?'PASS':'FAIL',k,JSON.stringify(data))
async function main(){
const f=path.resolve('tests/monthly-drive-backup.test.js'),m=new Module(f)
m.filename=f;m.paths=Module._nodeModulePaths(path.dirname(f))
m._compile(fs.readFileSync(f,'utf8').split("\ntest('full encrypted")[0].replace('return{make,request,handle,files','return{remote,make,request,handle,files')+'\nmodule.exports={harness,origin,key,env}',f)
const {harness,origin,key,env}=m.exports,h=await harness(),{createHandler}=await import(require('node:url').pathToFileURL(path.resolve('drive-backup-worker/index.mjs')).href)
for(const status of [400,401,403,404,409,429,500,503,'bad','valid']){
 let downstream=0
 const handler=createHandler(async(u,opt)=>{if(String(u).includes('oauth2.googleapis.com')&&status!=='valid')return status==='bad'?new Response('{'):Response.json({error:'invalid_grant'},{status});downstream++;return h.remote(u,opt)})
 const res=await handler(new Request('https://local.invalid/verify',{method:'POST',headers:{origin,authorization:'Bearer '+key,'x-drive-grant':h.state.grant,'content-type':'application/json'},body:'{}'}),env)
 const result=await res.json()
 if(status===429||status===503)check('classify-'+status,result.code!=='AUTH',{http:res.status,reason:result.code});check('refresh-'+status,status==='valid'?result.ready===true:!res.ok&&!downstream&&!result.ready,{http:res.status,downstream,reason:result.code})
}
const {createServer,createDevice}=require(process.cwd()+'/tests/helpers/sync-gas-harness')
const s=createServer(),d=await createDevice({server:s}),sh={id:'shift001',date:'31.12.2026',hours:8,coworker:'Test'}
const db=s.context.SpreadsheetApp.openById('harness-shifts-workbook-id-1234567890')
s.context.refreshShiftReport_=()=>{}
const call=s.call;s.call=(m,...a)=>{let v=call(m,...a);if(m==='POST')throw Error('lost');return v}
let before=[]
for(const after of [[sh],[{...sh,date:'01.01.2027',hours:9}],[]]){
await d.engine.recordDiff('shift',before,after);await d.flush()
const rows=s.context.syncGetCanonicalShiftSheet_(db).rows.slice(1)
check('shift-lost-'+d.sendLog.length,rows.length===after.length&&(!after.length||Number(rows[0][2])===after[0].hours)&&d.engine.pendingCount()===0,{rows:rows.length,hours:rows[0]?.[2],pending:d.engine.pendingCount(),result:d.sendLog.at(-1)?.outcome})
before=after
}
}
main().catch(e=>{console.error(e);process.exitCode=1})
