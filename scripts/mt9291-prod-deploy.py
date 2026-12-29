import hashlib,json,os,secrets,subprocess,time,urllib.request,urllib.error,pathlib
ACCOUNT="a1e94c2f68447a4f7874830c42a513e8"
NAME="maister-tracker-mcp"
KV_ID="92d0c3a4de3240b7a0d15949fde31d31"
BASE=f"https://api.cloudflare.com/client/v4/accounts/{ACCOUNT}/workers/scripts/{NAME}"
TOKEN=os.environ.get("CF_DEPLOY_TOKEN","")
if not TOKEN: raise SystemExit("Scoped deployment token unavailable")
def api(method,url,body=None,ctype=None):
    headers={"Authorization":"Bearer "+TOKEN}
    if ctype: headers["Content-Type"]=ctype
    try:
        with urllib.request.urlopen(urllib.request.Request(url,data=body,headers=headers,method=method),timeout=45) as r: raw=json.load(r)
    except urllib.error.HTTPError as e:
        try: codes=[v.get("code") for v in json.load(e).get("errors",[])]
        except Exception: codes=[]
        raise RuntimeError(f"Cloudflare {method} HTTP {e.code}, error codes {codes}") from None
    if not raw.get("success"): raise RuntimeError("Cloudflare request returned failure")
    return raw["result"]
def settings():
    v=api("GET",BASE+"/settings")
    if not isinstance(v.get("bindings"),list): raise RuntimeError("No binding inventory")
    return v
def names(v): return {(x["name"],x["type"]) for x in v["bindings"]}
def upload(v,path,first):
    meta={"main_module":"worker.mjs","keep_bindings":sorted({x["type"] for x in v["bindings"]}|{"secret_text"})}
    for k in ("compatibility_date","compatibility_flags","usage_model","limits","placement","logpush","observability","tail_consumers","streaming_tail_consumers"):
        if v.get(k) is not None: meta[k]=v[k]
    if meta.get("compatibility_date")!="2026-09-01": raise RuntimeError("Unexpected compatibility date")
    if first:
        meta["bindings"]=[{"type":"durable_object_namespace","name":"MT_DIRECTORY","class_name":"DirectoryCoordinator"}]
        meta["migrations"]={"new_tag":"mt-directory-v1","new_sqlite_classes":["DirectoryCoordinator"]}
    boundary="mt9291-"+secrets.token_hex(16)
    b=b""
    for field,filename,ctype,value in [("metadata",None,"application/json",json.dumps(meta).encode()),("worker.mjs","worker.mjs","application/javascript+module",pathlib.Path(path).read_bytes())]:
        b+=("--"+boundary+"\r\nContent-Disposition: form-data; name=\""+field+"\""+("; filename=\""+filename+"\"" if filename else "")+"\r\nContent-Type: "+ctype+"\r\n\r\n").encode()+value+b"\r\n"
    b+=("--"+boundary+"--\r\n").encode()
    api("PUT",BASE,b,"multipart/form-data; boundary="+boundary)
def req(path,key=None):
    headers={"Authorization":"Bearer "+key} if key else {}
    url="https://"+NAME+".mastif1235.workers.dev"+path
    with urllib.request.urlopen(urllib.request.Request(url,headers=headers),timeout=40) as r: return json.load(r)
before=settings()
bindings=names(before)
print("Existing binding count:",len(bindings))
kv=[x for x in before["bindings"] if x["name"]=="MT_SNAPSHOT_KV" and x["type"]=="kv_namespace"]
if len(kv)!=1 or kv[0].get("namespace_id")!=KV_ID or ('MT_DIRECTORY','durable_object_namespace') not in bindings:
    raise RuntimeError("Unexpected production namespace or existing migration; stopped")
# This version blocks live directory writes until the verified baseline has seeded SQLite.
wrapper="""import app from './src/index.js';
import {DirectoryCoordinator as CandidateDirectoryCoordinator} from './src/data/directory.js';
export class DirectoryCoordinator extends CandidateDirectoryCoordinator {
 async fetch(req){if(new URL(req.url).pathname!=='/diagnostic')return super.fetch(req);const d={legacyBound:!!this.legacy,parts:null,legacyRead:false,legacyMatches:false};try{const p=await this.storage.get('parts');d.parts=p===undefined?'undefined':p===null?'null':typeof p==='number'?p:'unexpected';}catch{d.storageReadFailed=true}try{const v=await this.legacy?.get('mt:directory:v1');d.legacyRead=typeof v==='string';d.legacyMatches=d.legacyRead&&await hash(v)===EXPECT;}catch{d.legacyReadFailed=true}return Response.json(d)}
}
import {coordinatedDirectory,sanitizeDirectory} from './src/data/directory.js';
const hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),x=>x.toString(16).padStart(2,'0')).join('');
const EXPECT='386ec148fe398ccd447ad516fffcfc85665426c6425160ad51e1df2af55cb4c5';
const canonical=data=>JSON.stringify({cities:data.cities.map(x=>({id:x.id,name:x.name,aliases:x.aliases,active:x.active,updatedAt:x.updatedAt})).sort((a,b)=>a.id.localeCompare(b.id)),streets:data.streets.map(x=>({id:x.id,cityId:x.cityId,name:x.name,aliases:x.aliases,active:x.active,updatedAt:x.updatedAt})).sort((a,b)=>a.id.localeCompare(b.id))});
export default {...app,async fetch(req,env,ctx){
 const path=new URL(req.url).pathname;
 if(path==='/directory'&&req.method==='POST')return Response.json({ok:false,error:'migration_pending'},{status:503,headers:{'Access-Control-Allow-Origin':'https://mastif1235-cell.github.io','Cache-Control':'no-store'}});
 if(path!=='/')return app.fetch(req,env,ctx);
 const key=(req.headers.get('authorization')||'').replace(/^Bearer /,'');
 if(await hash(key)!=='9239f68efe8b9ff24dd341341f48ea8d9ab368b56fb3e0bec95f8a44493b059c')return app.fetch(req,env,ctx);
 const stop=code=>Response.json({ok:false,code},{status:409,headers:{'Cache-Control':'no-store'}});
 try{
 const original=await env.MT_SNAPSHOT_KV.get('mt:directory:v1');
 if(!original||await hash(original)!==EXPECT)return stop('BASELINE_MISMATCH');
 const envelope=JSON.parse(original),data=envelope.data;
 if(envelope.v!==1||!data||data.cities.length!==42||data.streets.length!==279)return stop('COUNTS_MISMATCH');
 const payload={v:1,cities:data.cities,streets:data.streets};
 const sanitized=sanitizeDirectory(payload);
 if(!sanitized.ok||sanitized.dropped!==0||canonical(sanitized.data)!==canonical(data))return stop('INVALID_BASELINE');
 const dir=coordinatedDirectory(env);
 const before=await dir.get();
 if(!before.available||canonical(before.data)!==canonical(data)){
  const d={ok:false,code:'PRESEED_MISMATCH',beforeAvailable:!!before.available,beforeCode:before.code||before.reason||null,cities:before.data?.cities?.length??null,streets:before.data?.streets?.length??null,bindingPresent:!!env.MT_DIRECTORY};
  try{const stub=env.MT_DIRECTORY.get(env.MT_DIRECTORY.idFromName('mt:directory:v1'));const resp=await stub.fetch('https://directory.internal/diagnostic');d.diagnosticStatus=resp.status; if(resp.ok)d.diagnostic=await resp.json()}catch(e){d.stubErrorName=e?.name||'Error';d.stubErrorClass=/not found|unknown|not registered/i.test(e?.message||'')?'missing':/not a function/i.test(e?.message||'')?'type':/binding|namespace/i.test(e?.message||'')?'binding':'other'}
  return Response.json(d,{status:409,headers:{'Cache-Control':'no-store'}})
 }
 const receipt=await dir.put(payload);
 if(!receipt.ok||receipt.contract!==2||receipt.cities!==42||receipt.streets!==279)return stop('WRONG_RECEIPT');
 const after=await dir.get();
 const old=await env.MT_SNAPSHOT_KV.get('mt:directory:v1');
 if(!after.available||canonical(after.data)!==canonical(data)||!old||await hash(old)!==EXPECT)return stop('POSTSEED_MISMATCH');
 return Response.json({ok:true,cities:42,streets:279,verifiedIds:321,baselineSha256:EXPECT,canonicalSha256:await hash(canonical(after.data)),legacyUnchanged:true},{headers:{'Cache-Control':'no-store'}});
 }catch(_){return stop('MIGRATION_ERROR')}
}};
"""
entry=pathlib.Path("mcp/.mt9291-probe.mjs");entry.write_text(wrapper)
try: subprocess.run(["npx","--yes","esbuild@0.25.12",entry.name,"--bundle","--format=esm","--platform=browser","--target=es2022","--external:cloudflare:*","--external:node:*","--outfile=/tmp/mt9291-probe.mjs"],cwd="mcp",check=True)
finally: entry.unlink(missing_ok=True)
upload(before,"/tmp/mt9291-probe.mjs",False)
expect=bindings
if names(settings())!=expect: raise RuntimeError("Bindings mismatch after migration; blocked")
print("Production read-only diagnostic version; all bindings preserved; writes remain paused.")
