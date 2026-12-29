const {Miniflare}=require('miniflare'),fs=require('node:fs'),assert=require('node:assert/strict')
const root=fs.mkdtempSync('/tmp/mt-local-do-')
const source=fs.readFileSync('mcp/src/data/directory.js','utf8')
const mk=()=>new Miniflare({modules:true,compatibilityDate:'2025-09-01',script:source.replaceAll('export const ','const ')+`
export default {async fetch(request,env){
 const store=coordinatedDirectory(env);
 return Response.json(request.method==='POST'?await store.put(await request.json()):await store.get())
}}`,kvNamespaces:['MT_SNAPSHOT_KV'],kvPersist:root+'/kv',durableObjects:{MT_DIRECTORY:{className:'DirectoryCoordinator',useSQLite:true}},durableObjectsPersist:root+'/db',outboundService:()=>new Response(null,{status:403})})
async function run(){
 let mf=mk()
 try{
 const url='http://test.local/book',book=i=>({v:1,cities:[{name:'City'+i,id:crypto.randomUUID(),active:true,aliases:[],updatedAt:'2026-12-01'}],streets:[]})
 const kv=await mf.getKVNamespace('MT_SNAPSHOT_KV')
 const seed=JSON.stringify({v:1,savedAt:1,data:book(0)})
 const submit=b=>mf.dispatchFetch(url,{method:'POST',body:JSON.stringify(b)}).then(r=>r.json())
 await kv.put('mt:directory:v1','{')
 assert.equal((await submit(book(999))).ok,false)
 console.log('PASS malformed baseline refused')
 await kv.put('mt:directory:v1',seed)
 const results=await Promise.all(Array.from({length:12},(_,i)=>submit(book(i+1))))
 assert.equal(results.filter(x=>x.ok).length,12)
 const bulk=book(13);for(let i=14;i<350;i++)bulk.cities.push(...book(i).cities)
 assert.equal((await submit(bulk)).cities,350)
 assert.equal(await kv.get('mt:directory:v1'),seed)
 console.log('PASS 12 concurrent requests + bootstrap + multi-part commit; source KV unchanged')
 await mf.dispose();mf=mk()
 const saved=await (await mf.dispatchFetch(url)).json()
 assert.equal(new Set(saved.data.cities.map(x=>x.name)).size,350)
 console.log('PASS SQLite restart; 350 distinct cities after process replacement')
 }finally{await mf.dispose();fs.rmSync(root,{recursive:true,force:true})}
}
run().catch(e=>{console.error(e);process.exitCode=1})
