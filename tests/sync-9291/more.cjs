require('./guard.cjs')
const load=n=>require(process.cwd()+'/js/'+n),check=(k,ok,data)=>console.log(ok?'PASS':'FAIL',k,JSON.stringify(data))
async function main(){
const {createDirectoryStore}=await import(require('node:url').pathToFileURL(process.cwd()+'/mcp/src/data/directory.js').href)
const book=name=>({v:1,cities:[{id:crypto.randomUUID(),name}],streets:[]})
for(const scenario of ['read-error','concurrent','dropped','dirty','quota','long']){
 let value=null,failed=false,local=null,A=book('Alpha'),B=book('Beta'),timer=null
 const kv={get:async()=>{if(failed)throw Error('read');return value},put:async(k,v)=>{value=v}}
 const a=createDirectoryStore({kv}),b=createDirectoryStore({kv})
 if(scenario==='read-error'||scenario==='concurrent'){
 let results
 if(scenario==='read-error'){await a.put(A);failed=true;results=[await b.put(B)]}
 else results=await Promise.all([a.put(A),b.put(B)])
 const names=JSON.parse(value).data.cities.map(i=>i.name)
 check('kv-'+scenario,names.length===2||results.some(x=>!x.ok),{names,acks:results.map(x=>x.ok)});continue
 }
 let gate=Promise.withResolvers(),calls=0
 if(scenario==='dropped')A.cities[0].id='legacy'
 if(scenario==='long')A=load('address-book').validate(load('address-book').fromLegacy({cities:['Z'.repeat(150)],streets:{}}))
 const s=load('address-book-sync').createSyncer({getBook:()=>A,getConfig:()=>({ready:true,backendUrl:'https://test.invalid',bearer:'dummy'}),storage:{getItem:()=>local,setItem:(k,v)=>{if(scenario==='quota')throw Error('quota');local=v}},fetchImpl:async(u,o)=>{calls++;await gate.promise;return Response.json(await a.put(JSON.parse(o.body)))},setTimer:(f,t)=>{if(t===2500)timer=f;return t},clearTimer:()=>{}})
 const start=s.flush();if(scenario==='dirty'){A=B;s.schedule();timer()}
 gate.resolve();const result=await start;await new Promise(setImmediate)
 const remote=(JSON.parse(value)?.data.cities||[]).map(x=>x.name)
 check('directory-'+scenario,scenario==='long'?remote[0]?.length===150:scenario==='dropped'?s.status().pending:scenario==='dirty'?remote.includes('Beta'):!result.ok||!s.status().pending,{remote:remote.map(s=>s.length>20?s.length:s),calls,ok:result.ok,pending:s.status().pending})
}
const {create}=load('monthly-drive-backup'),file=new Blob([Buffer.alloc(8388611,1)]),digest=require('crypto').createHash('sha256').update(Buffer.from(await file.arrayBuffer())).digest('hex')
for(const fault of ['chunk1','chunk2','chunk3','save','expired','auth','corrupt','monthPartial','checkFalse','manualOld','race','rollover']){
 let state={key:'test',grant:'dummy'},id='file_test_0001',remote=Buffer.alloc(0),alloc=0,n=0,offsets=[],now=new Date(2026,11,31,23,55),cut=false,files=0,archives=0
 const opt={binary:true,clock:()=>now,online:()=>true,ready:()=>true,read:async()=>structuredClone(state),write:async s=>{if(fault==='save'&&s.last&&!cut){cut=true;return false}state=structuredClone(s);return true},resume:async()=>file,archive:async()=>{archives++;return archives>1&&fault==='manualOld'?new Blob(['new version']):file},request:async(p,m,k,v,h)=>{
 if(fault==='auth')throw Object.assign(Error(),{code:'AUTH'})
 if(p==='/month')return fault==='monthPartial'?{saved:true,id,automatic:true,when:now.toISOString()}:{saved:false}
 if(p==='/allocate'){alloc++;id='file_test_000'+alloc;return {id}}
 if(p==='/begin'){remote=Buffer.alloc(0);return {upload:'session_0001'}}
 if(p==='/position')return fault==='expired'?{expired:true}:{next:remote.length}
 if(p==='/retention')return {complete:true,trashed:0}
 if(p==='/chunk'){
 offsets.push(h['X-Upload-Range']);n++;remote=Buffer.concat([remote,Buffer.from(await m.arrayBuffer())])
 if(remote.length===file.size)files++
 if(fault==='chunk'+n||(fault==='expired'||fault==='rollover')&&n===1||fault==='manualOld'&&n===3)throw Error('lost')
 return {next:remote.length,id}
 }
 if(p==='/check')return {format:'MTB2',when:now.toISOString(),saved:fault==='checkFalse'?'false':remote.length===file.size,id,size:file.size,digest:fault==='corrupt'?'0'.repeat(64):digest}
 throw Error('unexpected')
 }}
 const one=create(opt);if(fault==='race')await Promise.all([one.run(),one.run({manual:true})]);else await one.run()
 const first=[!!state.pending,!!state.last,files]
 if(fault==='rollover')now=new Date(2027,0,1,0,10)
 if(fault==='manualOld')now=new Date(2026,11,31,23,59)
 if(!state.last&&fault!=='auth'&&fault!=='corrupt')await create(opt).run({manual:fault==='manualOld'})
 const ok=['auth','corrupt','monthPartial','checkFalse'].includes(fault)?!state.last:fault==='manualOld'?archives===2:fault==='rollover'?state.last?.month==='2027-01'&&alloc===2:!!state.last&&files===1&&alloc===1&&remote.equals(Buffer.alloc(file.size,1))
 check('drive-'+fault,ok,{first,alloc,files,archives,offsets,last:state.last?.month,when:state.last?.when})
}
}
main().catch(e=>{console.error(e);process.exitCode=1})
