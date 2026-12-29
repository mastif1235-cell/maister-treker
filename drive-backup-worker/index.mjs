import { createHash } from 'node:crypto';
import { createPersonalOauth, marker } from './personal-oauth.mjs';
const SCOPE='https://www.googleapis.com/auth/drive.file';
const DRIVE='https://www.googleapis.com/drive/v3';
const UPLOAD='https://www.googleapis.com/upload/drive/v3/files';
const CHUNK=4*1024*1024, MAX=1024**3+65536, LEGACY=220*1024*1024;
const digestPattern=/^[a-f0-9]{64}$/;
const filePattern=/^[A-Za-z0-9_-]{10,150}$/;
const sessionPattern=/^[A-Za-z0-9_.-]{10,3600}$/;
const monthPattern=/^20[0-9]{2}-(0[1-9]|1[0-2])$/;
const kind='maister-tracker-encrypted-full-v1';
const autoMarker='automatic-monthly-v1', manualMarker='manual-v1', verifiedMarker='sha256-v1';
const idDigest=id=>createHash('sha256').update(id).digest('hex');
const retentionFields='id,name,mimeType,size,sha256Checksum,parents,trashed,shared,ownedByMe,appProperties,createdTime,version,capabilities(canTrash)';
const fail=(status,code)=>{throw Object.assign(new Error(code),{status,code});};
const part=(override={})=>({redirect:'manual',signal:AbortSignal.timeout(55000),...override});
const bearer=token=>({Authorization:'Bearer '+token});
async function parse(request){
  if(!/^application\/json(?:;|$)/i.test(request.headers.get('content-type')||''))fail(400,'REQUEST');
  // Read at most one small request before parsing; all uploads use the chunk route.
  const reader=request.body?.getReader();
  if(!reader)fail(400,'REQUEST');
  let total=0;const pieces=[];
  for(;;){const {done,value}=await reader.read();if(done)break;
    total+=value.byteLength;if(total>1024){await reader.cancel();fail(413,'REQUEST');}pieces.push(value);}
  try{return JSON.parse(await new Blob(pieces).text());}catch(_e){fail(400,'REQUEST');}
}
async function token(fetcher,env){
  if(!env.DRIVE_CLIENT_ID||!env.DRIVE_CLIENT_SECRET||!env.DRIVE_REFRESH_TOKEN)fail(503,'AUTH');
  const res=await fetcher('https://oauth2.googleapis.com/token',part({
    method:'POST',body:new URLSearchParams({client_id:env.DRIVE_CLIENT_ID,client_secret:env.DRIVE_CLIENT_SECRET,
      refresh_token:env.DRIVE_REFRESH_TOKEN,grant_type:'refresh_token'})
  }));
  if(!res.ok){
    const retry=res.headers.get('Retry-After');
    const retryMs=retry&&/^\d+$/.test(retry)?Number(retry)*1000:Date.parse(retry)-Date.now();
    const throttled=res.status===429;
    if(throttled||res.status>=500||res.status===408)
      throw Object.assign(Error('temporary'),{status:throttled?429:503,code:throttled?'RATE_LIMIT':'OAUTH_UNAVAILABLE',
        retryMs:Number.isFinite(retryMs)&&retryMs>0?retryMs:60000});
    const error=await res.json().catch(()=>({}));
    if(error.error==='invalid_grant'||res.status===401)fail(401,'AUTH');
    fail(502,'OAUTH_UNAVAILABLE');
  }
  const t=await res.json().catch(()=>null);
  if(!t||typeof t.access_token!=='string'||!t.access_token||typeof t.token_type!=='string')fail(502,'OAUTH_UNAVAILABLE');
  if((t.scope!==SCOPE&&!(env.sealedExactGrant===true&&t.scope==null))||t.token_type?.toLowerCase()!=='bearer'||typeof t.access_token!=='string'||!t.access_token)fail(401,'AUTH');
  return t.access_token;
}
async function driveFolder(fetcher,id,access){
  if(!filePattern.test(id||''))fail(503,'FOLDER');
  const r=await fetcher(DRIVE+'/files/'+id+'?fields=id,mimeType,shared,ownedByMe,trashed,appProperties,capabilities(canAddChildren)',part({headers:bearer(access)}));
  if(!r.ok)fail(409,'FOLDER');
  const f=await r.json();
  if(f.appProperties?.purpose!==marker||f.id!==id||f.mimeType!=='application/vnd.google-apps.folder'||f.ownedByMe!==true||f.shared!==false||f.trashed!==false||f.capabilities?.canAddChildren!==true)fail(409,'FOLDER');
}
async function check(fetcher,folder,access,meta){
  const r=await fetcher(DRIVE+'/files/'+meta.id+'?fields=id,createdTime,size,sha256Checksum,parents,trashed,shared,ownedByMe,appProperties',part({headers:bearer(access)}));
  if(r.status===404)return {saved:false};
  if(!r.ok)fail(502,'DRIVE');
  const f=await r.json(),size=Number(f.size);
  if(typeof f.size!=='string'||!/^\d+$/.test(f.size)||f.id!==meta.id||!Array.isArray(f.parents)||!f.parents.includes(folder)||f.trashed!==false||f.shared!==false||f.ownedByMe!==true||
    f.appProperties?.kind!==kind||f.appProperties?.month!==meta.month||
    !Number.isSafeInteger(size)||size<1||size>MAX)fail(409,'UNCONFIRMED');
  if(typeof f.createdTime!=='string'||!Number.isFinite(Date.parse(f.createdTime)))fail(409,'UNCONFIRMED');
  if(f.appProperties.format==='MTB2'){
    if(typeof f.sha256Checksum!=='string'||!digestPattern.test(f.sha256Checksum)||f.appProperties.digest!==f.sha256Checksum)fail(409,'UNCONFIRMED');
    return {saved:true,format:'MTB2',when:f.createdTime,id:f.id,size,digest:f.sha256Checksum,...(f.appProperties.backupMode===autoMarker?{automatic:true}:{})};
  }
  if(f.appProperties.format!=null||f.appProperties.digest!=null)fail(409,'UNCONFIRMED');
  return {saved:true,format:'JSON',when:f.createdTime,id:f.id,size};
}
// Only copies explicitly labelled by this version, with independently verified Drive
// SHA-256 and exact size, qualify. Unknown and older versions are never relabelled.
function eligible(f,folder,confirmed=true){
  const p=f?.appProperties,size=Number(f?.size);
  return filePattern.test(f?.id||'')&&f?.parents?.length===1&&f.parents[0]===folder&&
    f.trashed===false&&f.shared===false&&f.ownedByMe===true&&f.mimeType==='application/octet-stream'&&
    p?.kind===kind&&p.backupMode===autoMarker&&p.format==='MTB2'&&p.boundId===idDigest(f.id)&&
    monthPattern.test(p.month||'')&&typeof f.name==='string'&&f.name.startsWith('master-tracker-full-'+p.month+'-')&&f.name.endsWith('.mtbackup')&&
    digestPattern.test(f.sha256Checksum||'')&&p.digest===f.sha256Checksum&&
    Number.isSafeInteger(size)&&size>0&&size<=MAX&&p.bytes===String(size)&&
    Number.isFinite(Date.parse(f.createdTime))&&/^\d+$/.test(f.version||'')&&
    (confirmed?p.verified===verifiedMarker:(p.verified===undefined||p.verified===verifiedMarker));
}
function sameCopy(a,b){
  return a.id===b.id&&a.version===b.version&&a.size===b.size&&a.sha256Checksum===b.sha256Checksum&&
    a.appProperties.month===b.appProperties.month&&a.createdTime===b.createdTime;
}
async function retentionGet(fetcher,folder,access,id,confirmed=true){
  const r=await fetcher(DRIVE+'/files/'+id+'?fields='+encodeURIComponent(retentionFields),part({headers:bearer(access)}));
  if(!r.ok)fail(409,'RETENTION');
  const f=await r.json();
  if(f.id!==id||!eligible(f,folder,confirmed))fail(409,'RETENTION');
  return f;
}
async function retentionList(fetcher,folder,access){
  const files=[],ids=new Set(),tokens=new Set();let pageToken;
  // A bounded complete search, never a partial list. One trash action maximum per request.
  for(let page=0;page<4;page++){
    const query=new URLSearchParams({corpora:'user',spaces:'drive',pageSize:'100',
      q:"'"+folder+"' in parents and trashed=false and appProperties has { key='kind' and value='"+kind+"' } and appProperties has { key='backupMode' and value='"+autoMarker+"' } and appProperties has { key='verified' and value='"+verifiedMarker+"' }",
      fields:'files('+retentionFields+'),nextPageToken,incompleteSearch',...(pageToken?{pageToken}:{})});
    const r=await fetcher(DRIVE+'/files?'+query,part({headers:bearer(access)}));
    if(!r.ok)fail(409,'RETENTION');
    const data=await r.json();
    if((data.incompleteSearch!==undefined&&data.incompleteSearch!==false)||!Array.isArray(data.files))fail(409,'RETENTION');
    for(const f of data.files){
      if(!eligible(f,folder)||ids.has(f.id))fail(409,'RETENTION');
      ids.add(f.id);files.push(f);
    }
    pageToken=data.nextPageToken;
    if(pageToken===undefined||pageToken===null||pageToken==='')return files;
    if(typeof pageToken!=='string'||pageToken.length>2048||tokens.has(pageToken))fail(409,'RETENTION');
    tokens.add(pageToken);
  }
  fail(409,'RETENTION');
}
async function retention(fetcher,folder,access,meta){
  // The client calls only AFTER its confirmed-copy state was committed locally.
  if(!filePattern.test(meta.id||'')||!monthPattern.test(meta.month||'')||!digestPattern.test(meta.digest||'')||
    !Number.isSafeInteger(meta.size)||meta.size<1||meta.size>MAX)fail(400,'REQUEST');
  let anchor=await retentionGet(fetcher,folder,access,meta.id,false);
  if(anchor.appProperties.month!==meta.month||Number(anchor.size)!==meta.size||anchor.sha256Checksum!==meta.digest)fail(409,'RETENTION');
  if(anchor.appProperties.verified!==verifiedMarker){
    // Record explicit confirmation; this is NOT a destructive operation.
    const mark=await fetcher(DRIVE+'/files/'+anchor.id+'?fields='+encodeURIComponent(retentionFields),part({
      method:'PATCH',headers:{...bearer(access),'Content-Type':'application/json'},
      body:JSON.stringify({appProperties:{verified:verifiedMarker}})}));
    if(!mark.ok)fail(409,'RETENTION');
    anchor=await mark.json();
    if(!eligible(anchor,folder)||anchor.id!==meta.id||anchor.appProperties.month!==meta.month||Number(anchor.size)!==meta.size||anchor.sha256Checksum!==meta.digest)fail(409,'RETENTION');
  }
  // A freshly checked private folder, full list and freshly checked keepers/candidate
  // precede each trash operation. Never use client-supplied deletion IDs.
  await driveFolder(fetcher,folder,access);
  const files=await retentionList(fetcher,folder,access);
  if(!files.some(f=>sameCopy(anchor,f))||files.some(f=>f.appProperties.month>meta.month))fail(409,'RETENTION');
  const months=[...new Set(files.map(f=>f.appProperties.month))].sort().reverse();
  if(months.length<4)return {complete:true,trashed:0};
  const keep=months.slice(0,3);
  const candidates=files.filter(f=>!keep.includes(f.appProperties.month)).sort((a,b)=>
    a.appProperties.month.localeCompare(b.appProperties.month)||a.createdTime.localeCompare(b.createdTime)||a.id.localeCompare(b.id));
  // Confirm one intact keeper per retained month and the anchor separately; leave any
  // duplicate files from those months intact, as the user may want that extra point.
  for(const month of keep){
    const newest=files.filter(f=>f.appProperties.month===month).sort((a,b)=>b.createdTime.localeCompare(a.createdTime)||b.id.localeCompare(a.id))[0];
    const checked=await retentionGet(fetcher,folder,access,newest.id);
    if(!sameCopy(newest,checked))fail(409,'RETENTION');
  }
  const checkedAnchor=await retentionGet(fetcher,folder,access,anchor.id);
  if(!sameCopy(anchor,checkedAnchor))fail(409,'RETENTION');
  const candidate=candidates[0],checked=await retentionGet(fetcher,folder,access,candidate.id);
  if(!sameCopy(candidate,checked)||checked.capabilities?.canTrash!==true||keep.includes(checked.appProperties.month)||checked.id===anchor.id)fail(409,'RETENTION');
  const result=await fetcher(DRIVE+'/files/'+checked.id+'?fields=id,trashed',part({
    method:'PATCH',headers:{...bearer(access),'Content-Type':'application/json'},body:JSON.stringify({trashed:true})}));
  if(!result.ok)fail(409,'RETENTION');
  const confirmation=await result.json();
  if(confirmation.id!==checked.id||confirmation.trashed!==true)fail(409,'RETENTION');
  return {complete:candidates.length===1,trashed:1};
}
async function uploadChunk(request,fetcher,personal,env){
  const id=request.headers.get('x-upload-id')||'', value=request.headers.get('x-upload-range')||'';
  const match=/^bytes (\d{1,10})-(\d{1,10})\/(\d{1,10})$/.exec(value);
  if(!sessionPattern.test(id)||!match)fail(400,'REQUEST');
  const [start,end,total]=match.slice(1).map(Number);
  const length=end-start+1;
  if(length<1||length>CHUNK||end>=total||total>MAX||(end+1!==total&&length!==CHUNK))fail(400,'REQUEST');
  if(request.headers.get('content-length')&&Number(request.headers.get('content-length'))!==length)fail(400,'REQUEST');
  const session=await personal.uploadUrl(env,id,true);
  if(session.archive?total!==session.archive.size:(total>LEGACY||start%CHUNK))fail(400,'REQUEST');
  const reader=request.body?.getReader();if(!reader)fail(400,'REQUEST');
  const bytes=new Uint8Array(length);let offset=0;
  for(;;){const {done,value:piece}=await reader.read();if(done)break;
    if(offset+piece.byteLength>length){await reader.cancel();fail(413,'REQUEST');}
    bytes.set(piece,offset);offset+=piece.byteLength;}
  if(offset!==length)fail(400,'REQUEST');
  const destination=session.location;
  const r=await fetcher(destination,part({method:'PUT',headers:{'Content-Range':value,'Content-Type':session.archive?'application/octet-stream':'application/json'},body:bytes}));
  if(r.status===308&&end+1<total){
    if(r.headers.get('range')!=='bytes=0-'+end)fail(409,'UNCONFIRMED');
    return{next:end+1};
  }
  if(!r.ok||end+1!==total)fail(502,'DRIVE');
  const f=await r.json();if(!filePattern.test(f.id||''))fail(409,'UNCONFIRMED');
  return{id:f.id};
}
export function createHandler(fetcher=fetch){
  const personal=createPersonalOauth(fetcher);
  return async (request,env)=>{
    if(!env.OAUTH_CALLBACK||!env.APP_ORIGIN)return new Response(null,{status:503});
    const oauthResponse=await personal.handle(request,env);
    if(oauthResponse)return oauthResponse;
    const origin=request.headers.get('origin');
    const cors=origin&&origin===env.APP_ORIGIN?{'Access-Control-Allow-Origin':origin}:null;
    const reply=(status,body)=>new Response(body==null?null:JSON.stringify(body),{status,headers:{
      ...cors,'Vary':'Origin','Cache-Control':'no-store','Content-Type':'application/json'
    }});
    if(!cors)return reply(403,{code:'AUTH'});
    const {pathname,search}=new URL(request.url);
    if(search||!['/verify','/allocate','/check','/begin','/chunk','/oauth/prepare','/month','/position','/retention'].includes(pathname))return reply(404,{code:'REQUEST'});
    if(request.method==='OPTIONS')return new Response(null,{status:204,headers:{...cors,'Vary':'Origin',
      'Access-Control-Allow-Methods':'POST, PUT','Access-Control-Allow-Headers':'Authorization, Content-Type, X-Upload-Id, X-Upload-Range, X-Drive-Grant','Access-Control-Max-Age':'600'}});
    if(request.method!==(pathname==='/chunk'?'PUT':'POST'))return reply(405,{code:'REQUEST'});
    {
      const raw=request.headers.get('authorization')||'';
      if(!/^Bearer [A-Za-z0-9_-]{43}$/.test(raw))return reply(401,{code:'AUTH'});
      env={...env,deviceHash:createHash('sha256').update(raw.slice(7)).digest('base64url')};
    }
    try{
      if(pathname==='/oauth/prepare')return reply(200,await personal.prepare(env));
      try{
        const grant=await personal.credentials(env,request.headers.get('x-drive-grant'));
        env={...env,DRIVE_REFRESH_TOKEN:grant.refresh,DRIVE_FOLDER_ID:grant.folder,sealedExactGrant:true};
      }catch(_){return reply(401,{code:'AUTH'});}
      if(pathname==='/chunk')return reply(200,await uploadChunk(request,fetcher,personal,env));
      if(pathname==='/position'){
        const id=request.headers.get('x-upload-id')||'';
        if(!sessionPattern.test(id))fail(400,'REQUEST');
        let session;
        try{session=await personal.uploadUrl(env,id,true);}catch{return reply(200,{expired:true});}
        if(!session.archive)fail(400,'REQUEST');
        const {size}=session.archive;
        const result=await fetcher(session.location,part({method:'PUT',headers:{'Content-Range':'bytes */'+size},body:new Uint8Array(0)}));
        if([404,410].includes(result.status))return reply(200,{expired:true});
        if(result.ok)return reply(200,{next:size});
        if(result.status!==308)fail(502,'DRIVE');
        const range=result.headers.get('range');
        if(!range)return reply(200,{next:0});
        const match=/^bytes=0-(\d{1,10})$/.exec(range);
        if(!match||Number(match[1])>=size)fail(409,'UNCONFIRMED');
        return reply(200,{next:Number(match[1])+1});
      }
      const meta=await parse(request),folder=env.DRIVE_FOLDER_ID;
      if(!meta||typeof meta!=='object')fail(400,'REQUEST');
      if((pathname==='/begin'||pathname==='/check')&&(!filePattern.test(meta.id||'')||!monthPattern.test(meta.month||'')))fail(400,'REQUEST');
      if(pathname==='/begin'&&(!Number.isSafeInteger(meta.size)||meta.size<=0||meta.size>MAX))fail(400,'REQUEST');
      const binary=meta.format==='MTB2';
      if(pathname==='/begin'&&(binary?!digestPattern.test(meta.digest):meta.size>LEGACY))fail(400,'REQUEST');
      const access=await token(fetcher,env);
      await driveFolder(fetcher,folder,access);
      if(pathname==='/verify')return reply(200,{ready:true});
      if(pathname==='/retention')return reply(200,await retention(fetcher,folder,access,meta));
      if(pathname==='/allocate'){
        const r=await fetcher(DRIVE+'/files/generateIds?count=1&space=drive',part({headers:bearer(access)}));if(!r.ok)fail(502,'DRIVE');
        const id=(await r.json()).ids?.[0];if(!filePattern.test(id||''))fail(502,'DRIVE');return reply(200,{id});
      }
      if(pathname==='/month'){
        if(!monthPattern.test(meta.month||''))fail(400,'REQUEST');
        const query=new URLSearchParams({spaces:'drive',pageSize:'1',orderBy:'createdTime desc',
          q:"'"+folder+"' in parents and trashed=false and appProperties has { key='kind' and value='"+kind+"' } and appProperties has { key='month' and value='"+meta.month+"' }",
          fields:'files(id,createdTime),nextPageToken,incompleteSearch'});
        const list=await fetcher(DRIVE+'/files?'+query,part({headers:bearer(access)}));
        if(!list.ok)fail(502,'DRIVE');
        const items=await list.json();
        if(items.incompleteSearch||!Array.isArray(items.files))fail(409,'UNCONFIRMED');
        if(!items.files.length&&!items.nextPageToken)return reply(200,{saved:false});
        const latest=items.files[0];
        if(!filePattern.test(latest?.id||'')||!Number.isFinite(Date.parse(latest.createdTime)))fail(409,'UNCONFIRMED');
        const saved=await check(fetcher,folder,access,{id:latest.id,month:meta.month});
        if(!saved.saved)fail(409,'UNCONFIRMED');
        return reply(200,{...saved,when:latest.createdTime});
      }
      if(pathname==='/check')return reply(200,await check(fetcher,folder,access,meta));
      const name='master-tracker-full-'+meta.month+'-'+new Date().toISOString().replace(/[:.]/g,'-')+(binary?'.mtbackup':'-encrypted.json');
      const r=await fetcher(UPLOAD+'?uploadType=resumable&fields=id,size',part({method:'POST',
        headers:{...bearer(access),'Content-Type':'application/json','X-Upload-Content-Type':binary?'application/octet-stream':'application/json','X-Upload-Content-Length':String(meta.size)},
        body:JSON.stringify({id:meta.id,name,parents:[folder],appProperties:{kind,month:meta.month,...(binary?{format:'MTB2',digest:meta.digest,...(meta.mode==='auto'?{backupMode:autoMarker,bytes:String(meta.size),boundId:idDigest(meta.id)}:meta.mode==='manual'?{backupMode:manualMarker}:{})}:{})}})
      }));
      if(!r.ok)fail(502,'DRIVE');
      const u=new URL(r.headers.get('location')||'');
      const session=u.searchParams.get('upload_id');
      if(u.origin!=='https://www.googleapis.com'||u.pathname!=='/upload/drive/v3/files'||!sessionPattern.test(session||''))fail(502,'DRIVE');
      return reply(200,{upload:await personal.uploadSession(env,u.href,binary?{id:meta.id,size:meta.size}:null)});
    }catch(e){return e?.status&&typeof e.code==='string'?reply(e.status,{code:e.code,...(e.retryMs?{retryMs:e.retryMs}:{})}):reply(502,{code:'DRIVE'});}
  };
}
export default{fetch:createHandler()};
