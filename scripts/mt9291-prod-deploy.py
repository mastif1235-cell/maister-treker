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
upload(before,"/tmp/mt9291-final.mjs",False)
if names(settings())!=bindings: raise RuntimeError("Binding mismatch after removal")
print("Production exact candidate deployed; probe removed and directory writes enabled")
