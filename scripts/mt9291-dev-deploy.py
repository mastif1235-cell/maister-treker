import hashlib,json,os,secrets,subprocess,time,urllib.request,urllib.error,pathlib
ACCOUNT="a1e94c2f68447a4f7874830c42a513e8"
NAME="maister-tracker-mcp-dev"
KV_ID="681cf3f99028458f9bf243888c59487e"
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
if len(kv)!=1 or kv[0].get("namespace_id")!=KV_ID or any(n=="MT_DIRECTORY" for n,t in bindings):
    raise RuntimeError("Unexpected dev namespace or existing migration; stopped")
# Random test-only authorization; not persisted, printed, or stored in git.
probe_token=secrets.token_urlsafe(32)
digest=hashlib.sha256(probe_token.encode()).hexdigest()
wrapper="""import app from './src/index.js';
export { DirectoryCoordinator } from './src/data/directory.js';
export default { ...app, async fetch(req,env,ctx) {
 if(new URL(req.url).pathname!=='/_mt9291_private_probe') return app.fetch(req,env,ctx);
 const key=(req.headers.get('authorization')||'').replace(/^Bearer /,'');
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(key))),x=>x.toString(16).padStart(2,'0')).join('');
 if(hash!=='__DIGEST__')return new Response('not found',{status:404});
 if(!env.MT_DIRECTORY)return Response.json({ok:false},{status:503});
 const ns=env.MT_DIRECTORY, stub=ns.get(ns.idFromName('mt:directory:v1:dev-probe:9291'));
 const mk=i=>({v:1,cities:[{id:('00000000-0000-4000-8000-0000000092'+String(i).padStart(2,'0')),name:'Synthetic '+i,aliases:[],active:true,updatedAt:'2026-12-29T00:00:00.000Z'}],streets:[]});
 const writes=await Promise.all(Array.from({length:12},(_,i)=>stub.fetch('https://directory.internal/book',{method:'POST',body:JSON.stringify(mk(i))}).then(r=>r.json())));
 const read=await stub.fetch('https://directory.internal/book').then(r=>r.json());
 const ids=new Set((read.data?.cities||[]).map(x=>x.id));
 const ok=writes.every(x=>x.ok===true)&&Array.from({length:12},(_,i)=>ids.has(('00000000-0000-4000-8000-0000000092'+String(i).padStart(2,'0')))).every(Boolean);
 return Response.json({ok,successCount:writes.filter(x=>x.ok).length,stored:Array.from({length:12},(_,i)=>ids.has(('00000000-0000-4000-8000-0000000092'+String(i).padStart(2,'0')))).filter(Boolean).length}, {status:ok?200:500});
}};
""".replace("__DIGEST__",digest)
entry=pathlib.Path("mcp/.mt9291-probe.mjs");entry.write_text(wrapper)
try:
    subprocess.run(["npx","--yes","esbuild@0.25.12",entry.name,"--bundle","--format=esm","--platform=browser","--target=es2022","--external:cloudflare:*","--external:node:*","--outfile=/tmp/mt9291-probe.mjs"],cwd="mcp",check=True)
finally: entry.unlink(missing_ok=True)
upload(before,"/tmp/mt9291-probe.mjs",True)
after=settings()
expect=bindings|{("MT_DIRECTORY","durable_object_namespace")}
if names(after)!=expect: raise RuntimeError("Bindings mismatch after migration; stop")
print("Dev migration active; bindings preserved")
try:
    for attempt in range(6):
        try:
            verdict=req("/_mt9291_private_probe",probe_token)
            if verdict.get("ok") is True and verdict.get("successCount")==12 and verdict.get("stored")==12: break
            raise RuntimeError("Probe did not prove all writes")
        except urllib.error.HTTPError as e:
            if e.code==404 and attempt<5: time.sleep(5);continue
            raise RuntimeError(f"Probe HTTP {e.code}") from None
    else: raise RuntimeError("Probe route not active")
    print("DEV durable concurrency: 12/12 preserved")
finally:
    # Always remove the temporary route even if test fails.
    upload(after,"/tmp/mt9291-final.mjs",False)
    assert names(settings())==expect,"Bindings mismatch after final code"
    print("Temporary probe removed")
for attempt in range(6):
    try:
        req("/healthz"); print("Final dev health endpoint responded"); break
    except Exception:
        if attempt==5: raise
        time.sleep(5)
