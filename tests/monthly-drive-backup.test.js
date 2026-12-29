'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {create}=require('../js/monthly-drive-backup.js');
const backup=require('../js/backup-system.js');
const origin='https://mastif1235-cell.github.io',key='K'.repeat(43),folder='folder_0123456789';
const env={APP_ORIGIN:origin,OAUTH_CALLBACK:'https://test.invalid/oauth/callback',OAUTH_RETURN:origin+'/maister-treker/index.html',DRIVE_CLIENT_ID:'test',DRIVE_CLIENT_SECRET:'test'};
const fakePayload={app:'master-tracker',backupVersion:6,tickets:[{id:'fixture'}],shifts:[{id:'shift'}],settings:{},
  networkPoints:[{id:'point',lat:48,lng:35}],photoData:{'idb:ticket':'data:image/png;base64,YQ==','idb:point':'data:image/png;base64,Yg=='}};
const kind='maister-tracker-encrypted-full-v1';
const j=(x,status=200)=>Response.json(x,{status});
async function harness(){
  const {createHandler}=await import('../drive-backup-worker/index.mjs');
  const files=new Map();let pending;let seq=0,allocated=0,chunkCalls=0,lost=false,online=true,ready=true,writeOK=true;
  let now=new Date(2026,11,19,12),state={key},data,listBehavior=null,beforeGet=null,trashError=false;
  const writes=[],remoteActions=[];
  const privateFolder={id:folder,mimeType:'application/vnd.google-apps.folder',shared:false,ownedByMe:true,trashed:false,capabilities:{canAddChildren:true},appProperties:{purpose:'mt-private-backups-v1'}};
  const remote=async(url,opts)=>{
    assert.equal(opts.redirect,'manual');
    const u=new URL(url);
    if(u.hostname==='oauth2.googleapis.com')return j({scope:'https://www.googleapis.com/auth/drive.file',token_type:'Bearer',access_token:'mock',refresh_token:'synthetic'});
    if(u.pathname==='/drive/v3/files/'+folder)return j(privateFolder);
    if(u.pathname==='/drive/v3/files'){
      const q=u.searchParams.get('q');
      if(q.includes('purpose'))return j({files:[privateFolder]});
      if(q.includes("key='verified'")){
        remoteActions.push({type:'retention-list',query:q});
        assert(q.includes("'"+folder+"' in parents")&&q.includes("value='automatic-monthly-v1'"));
        const records=[...files.values()].filter(f=>f.trashed===false&&f.parents?.includes(folder)&&f.appProperties?.kind===kind&&
          f.appProperties?.backupMode==='automatic-monthly-v1'&&f.appProperties?.verified==='sha256-v1');
        return j(listBehavior?listBehavior(records,u):{files:records,incompleteSearch:false});
      }
      return j({files:[...files.values()].filter(f=>!f.trashed&&q.includes(f.appProperties?.month)&&f.parents?.includes(folder)).slice(-1)});
    }
    if(u.pathname.endsWith('/generateIds')){allocated++;return j({ids:['backup_id_'+ ++seq]});}
    if(u.pathname=== '/upload/drive/v3/files' && opts.method==='POST'){
      const metadata=JSON.parse(opts.body);
      assert.deepEqual(metadata.parents,[folder]);assert.equal(metadata.appProperties.kind,kind);
      pending={metadata,pieces:[]};
      return new Response(null,{headers:{location:'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=test_session_987'}});
    }
    if(u.pathname=== '/upload/drive/v3/files' && opts.method==='PUT'){
      if(opts.headers['Content-Range'].startsWith('bytes */')){
        const done=pending.pieces.reduce((a,b)=>a+b.length,0);
        return new Response(null,{status:308,headers:done?{range:'bytes=0-'+(done-1)}:{}});
      }
      chunkCalls++;pending.pieces.push(Buffer.from(opts.body));
      const [,end,total]=/-(\d+)\/(\d+)/.exec(opts.headers['Content-Range']);
      if(+end+1<+total)return new Response(null,{status:308,headers:{range:'bytes=0-'+end}});
      data=Buffer.concat(pending.pieces);
      files.set(pending.metadata.id,{...pending.metadata,sha256Checksum:require("node:crypto").createHash("sha256").update(data).digest("hex"),createdTime:now.toISOString(),size:String(data.length),mimeType:pending.metadata.appProperties.format==='MTB2'?'application/octet-stream':'application/json',version:'1',capabilities:{canTrash:true},trashed:false,shared:false,ownedByMe:true});
      assert.equal(+total,data.length);
      return j({id:pending.metadata.id});
    }
    const id=u.pathname.split('/').at(-1),f=files.get(id);
    if(!f)return j({},404);
    if(opts.method==='PATCH'){
      const body=JSON.parse(opts.body);
      remoteActions.push({type:body.trashed?'trash':'mark',id,body});
      assert.equal(writes.at(-1)?.pending,null,'local confirmation before any retention PATCH');
      if(body.trashed){
        assert.deepEqual(body,{trashed:true});if(trashError)return j({},403);
        f.trashed=true;
      }else{
        assert.deepEqual(body,{appProperties:{verified:'sha256-v1'}});
        f.appProperties={...f.appProperties,...body.appProperties};
      }
      f.version=String(Number(f.version)+1);
      return j(f);
    }
    if(u.searchParams.get('fields')?.includes('version')){remoteActions.push({type:'get',id});beforeGet?.(f,remoteActions);}
    return j(f);
  };
  const handle=createHandler(remote);
  const authHeaders={origin,authorization:'Bearer '+key};
  const launch=await (await handle(new Request('https://test.invalid/oauth/prepare',{method:'POST',headers:authHeaders}),env)).json();
  const response=await handle(new Request(launch.url),env);
  const oauthState=new URL(response.headers.get('location')).searchParams.get('state');
  const done=await handle(new Request(env.OAUTH_CALLBACK+'?code=fake&state='+oauthState,{headers:{cookie:response.headers.get('set-cookie').split(';')[0]}}),env);
  assert.equal(done.status,303);
  state.grant=new URLSearchParams(new URL(done.headers.get('location')).hash.slice(1)).get('mtDriveGrant');
  const request=async(path,body,k=key,method='POST',head={})=>{
    const res=await handle(new Request('https://test.invalid'+path,{method,headers:{origin,authorization:'Bearer '+k,
      'content-type':method==='PUT'?'application/octet-stream':'application/json',...head},body:method==='PUT'?body:JSON.stringify(body)}),env);
    const json=await res.json();if(!res.ok)throw Object.assign(Error(json.code),json);
    if(path==='/chunk'&&lost){lost=false;throw Error('network lost after write');}
    return json;
  };
  const make=(archive,options={})=>create({...options,read:async()=>state,write:async s=>{if(writeOK){state=structuredClone(s);writes.push(structuredClone(s));}return writeOK;},
    ready:()=>ready,online:()=>online,clock:()=>now,request,archive});
  return{make,request,handle,files,privateFolder,change(opts){({online=online,ready=ready,writeOK=writeOK,lost=lost,now=now,state=state,listBehavior=listBehavior,beforeGet=beforeGet,trashError=trashError}=opts);},writes,remoteActions,
    get state(){return state;},get data(){return data;},get allocated(){return allocated;},get chunks(){return chunkCalls;}};
}
test('full encrypted archive reaches private Drive and decrypts, but only once in a month',async()=>{
  const h=await harness();
  const payload={...fakePayload,tickets:[{id:'fixture',note:'x'.repeat(3600000)}]};
  const envelope=await backup.encrypt(payload,'test copy local password');
  const app=h.make(async()=>new Blob([JSON.stringify(envelope)]));
  assert.equal((await app.run()).month,'2026-12');
  assert.equal(h.chunks,2);
  assert.deepEqual(await backup.decrypt(JSON.parse(h.data),'test copy local password'),payload);
  assert.equal(h.data.includes(Buffer.from('idb:point')),false);
  await app.run();assert.equal(h.allocated,1);
  h.change({now:new Date(2027,0,1,1)});await app.run();
  assert.equal(h.files.size,2);assert.equal(h.state.last.month,'2027-01');
});
test('worker confirms an upload after lost acknowledgement without a duplicate or second upload',async()=>{
  const h=await harness();let built=0;
  const newApp=()=>h.make(async()=>{built++;return new Blob(['existing encrypted bytes']);});
  h.change({lost:true});assert.equal(await newApp().run(),undefined);
  assert.equal(h.state.last,undefined);assert.equal(h.files.size,1);
  assert.equal((await newApp().run()).id,'backup_id_1');
  assert.equal(built,1);assert.equal(h.allocated,1);assert.equal(h.chunks,1);
});
test('offline, degraded storage, missing photos and failed intent writes never upload',async()=>{
  const h=await harness();const app=h.make(async()=>{throw Error('MISSING_PHOTOS');});
  h.change({online:false});await app.run();
  h.change({online:true,ready:false});await app.run();
  h.change({ready:true});await app.run();
  assert.match(app.status().notice,/фото/);assert.equal(h.allocated,0);
  h.change({writeOK:false});await h.make(async()=>new Blob(['test bytes'])).run();
  assert.equal(h.chunks,0);assert.equal(h.files.size,0);
});
test('unapproved origin, wrong device key and missing or shared folder are refused',async()=>{
  const h=await harness();
  const req=(o,k)=>new Request('https://test.invalid/verify',{method:'POST',headers:{origin:o,authorization:'Bearer '+k,'x-drive-grant':h.state.grant,'content-type':'application/json'},body:'{}'});
  assert.equal((await h.handle(req('https://other.invalid',key),env)).status,403);
  assert.equal((await h.handle(req(origin,'J'.repeat(43)),env)).status,401);
  h.privateFolder.shared=true;
  assert.equal((await h.handle(req(origin,key),env)).status,409);
  h.privateFolder.shared=false;
  delete h.privateFolder.appProperties;
  assert.equal((await h.handle(req(origin,key),env)).status,409);
});
test('after reconnect a verified file for this month suppresses another automatic upload',async()=>{
  const h=await harness();
  const file=await h.make(async()=>new Blob(['synthetic'])).run();
  h.change({state:{key,grant:h.state.grant}});
  const again=await h.make(async()=>{throw Error('must not rebuild');}).run();
  assert.equal(again.id,file.id);assert.equal(h.allocated,1);
});

test('interrupted first chunk reuses the assigned ID after reconnect and manual saves still work',async()=>{
  const h=await harness(),bytes=new Blob([new Uint8Array(5*1024*1024)]);
  h.change({lost:true});
  const app=h.make(async()=>bytes);
  await app.run();
  assert.equal(h.state.last,undefined);
  assert.equal(h.files.size,0);
  const id=h.state.pending.id;
  h.change({online:false});app.clearNotice();await app.run();
  assert.equal(h.chunks,1);
  h.change({online:true});await Promise.all([app.run(),app.run()]);
  assert.equal(h.state.last.id,id);assert.equal(h.files.size,1);
  assert.equal(h.allocated,1);assert.equal(h.state.pending,null);
  await app.run();assert.equal(h.files.size,1);
  await app.run({manual:true});assert.equal(h.files.size,2);
  await app.run();assert.equal(h.files.size,2);
});
test('locking while building the archive prevents any upload until unlock',async()=>{
  const h=await harness();
  let first=true;
  const app=h.make(async()=>{
    if(first){h.change({ready:false});first=false;}
    return new Blob(['mock ciphertext']);
  });
  await app.run();assert.equal(h.allocated,0);
  await app.run();assert.equal(h.files.size,0);
  h.change({ready:true});await app.run();
  assert.equal(h.files.size,1);
});

test('120 MiB UTF-8 boundary preserves the last confirmed copy without allocating or sending',async()=>{
  const h=await harness();
  const last={month:'2026-11',id:'previous_file_id',when:'2026-11-10T00:00:00Z'};
  h.change({state:{...h.state,last}});
  const data={tickets:[{id:'уявна',note:''}]};
  const limit=120*1024*1024;
  data.tickets[0].note='x'.repeat(limit-Buffer.byteLength(JSON.stringify(data))-1);
  assert.equal(backup.validatePayload(data),true);
  data.tickets[0].note+='x';
  assert.equal(backup.validatePayload(data),true);
  data.tickets[0].note+='x';
  assert.equal(backup.validatePayload(data),false);
  const job=h.make(()=>backup.encrypt(data,'local fake password'));
  await job.run();
  assert.match(job.status().notice,/120 МіБ до шифрування/);
  assert.deepEqual(h.state.last,last);
  assert.equal(h.allocated,0);
  assert.equal(h.chunks,0);
  assert.equal(h.files.size,0);
});

test('MTB2 restart after lost chunk response resumes identical ciphertext, checks hash, same id',async()=>{
  const B=require('../js/backup-blocks');
  const out=[],h=await harness();
  const info={tickets:[{id:'T',photos:['idb:a']}]};
  const img='data:image/jpeg;base64,'+Buffer.alloc(B.BLOCK+200,7).toString('base64');
  await B.pack(B.encode(info,()=>img),'fake test only',part=>out.push(part));
  const file=new Blob(out);
  let made=0;
  const make=()=>h.make(async()=>{made++;return file;},{binary:true,resume:async()=>file});
  h.change({lost:true});await make().run();
  assert.equal(h.chunks,1);assert(h.state.pending.upload);assert(!h.state.last);
  await make().run();assert.equal(h.chunks,2);assert.equal(h.allocated,1);
  assert.equal(made,1);assert.equal(h.files.size,1);assert(h.state.last);
  assert.deepEqual(h.data,Buffer.from(await file.arrayBuffer()));
  await make().run();assert.equal(h.chunks,2);
  const f=h.files.get(h.state.last.id);
  f.sha256Checksum='0'.repeat(64);
  await assert.rejects(h.request('/check',{id:f.id,month:h.state.last.month},key,'POST',{'X-Drive-Grant':h.state.grant}),/UNCONFIRMED/);
});
test('MTB2 worker accepts 10-digit ranges and rejects sizes over the bounded envelope',async()=>{
  const h=await harness(),meta={id:'test_big_file_id',month:'2026-12',format:'MTB2',size:1024**3,digest:'a'.repeat(64)};
  const grant={'X-Drive-Grant':h.state.grant};
  const {upload}=await h.request('/begin',meta,key,'POST',grant);
  const result=await h.request('/chunk',new Uint8Array(4194304),undefined,'PUT',{
    ...grant,'X-Upload-Id':upload,'X-Upload-Range':'bytes 1002438656-1006632959/1073741824'});
  assert.equal(result.next,1006632960);
  await assert.rejects(h.request('/begin',{...meta,size:1024**3+65537},key,'POST',grant),/REQUEST/);
});

const binaryFile=new Blob(['synthetic ciphertext only']);
const binary=h=>h.make(async()=>binaryFile,{binary:true,resume:async()=>binaryFile});
const monthDate=n=>new Date(2027,n-1,10,12);
const boundId=id=>require('node:crypto').createHash('sha256').update(id).digest('hex');
const trashActions=h=>h.remoteActions.filter(a=>a.type==='trash');
async function monthCopy(h,n,manual=false){h.change({now:monthDate(n)});return binary(h).run({manual});}
async function initialThree(h){for(const n of [1,2,3])await monthCopy(h,n);}

test('retention keeps three confirmed calendar months and leaves manual, legacy, unconfirmed and unrelated files',async()=>{
  const h=await harness();
  const jan=await monthCopy(h,1),manual=await monthCopy(h,1,true);
  const first=h.files.get(jan.id);
  for(const [id,changes] of [
    ['legacy_file_001',{appProperties:{kind,month:'2026-10'}}],
    ['unknown_file_01',{appProperties:{kind,month:'2026-09',format:'MTB2',digest:first.sha256Checksum}}],
    ['unconfirmed_01',{appProperties:{...first.appProperties,month:'2026-08',verified:undefined}}],
    ['unrelated_file_1',{parents:['unrelated_folder'],appProperties:{...first.appProperties,month:'2026-07'}}],
    ['test_backup_001',{appProperties:{kind:'synthetic-test',month:'2026-06'}}]
  ])h.files.set(id,{...first,id,...changes});
  const feb=await monthCopy(h,2),mar=await monthCopy(h,3);
  assert.equal(trashActions(h).length,0);
  const apr=await monthCopy(h,4);
  assert.deepEqual(trashActions(h).map(a=>a.id),[jan.id]);
  for(const id of [manual.id,feb.id,mar.id,apr.id,'legacy_file_001','unknown_file_01','unconfirmed_01','unrelated_file_1','test_backup_001'])assert.equal(h.files.get(id).trashed,false,id);
  assert.equal(h.files.get(jan.id).trashed,true);
  assert.equal(h.state.last.id,apr.id);assert.equal(h.state.retentionPending,null);
  assert.equal(h.files.get(manual.id).appProperties.backupMode,'manual-v1');
  assert.equal(h.files.get(apr.id).appProperties.verified,'sha256-v1');
});
test('manual save never marks or trashes any file, including in a new month',async()=>{
  const h=await harness();await initialThree(h);const initial=h.remoteActions.length;
  const manual=await monthCopy(h,4,true);
  assert.equal(h.files.get(manual.id).appProperties.backupMode,'manual-v1');
  assert.equal(h.remoteActions.length,initial);assert(!h.files.get(manual.id).appProperties.verified);
  await binary(h).run();assert.equal(h.allocated,4); // existing semantics: manual suppresses auto for the month
});
test('complete pagination includes empty intermediate pages; skips duplicate protected month and moves one oldest per attempt',async()=>{
  const h=await harness();await initialThree(h);
  const first=h.files.get('backup_id_1'),dup={...first,id:'backup_duplicate_1',name:first.name,version:'1',appProperties:{...first.appProperties,boundId:boundId('backup_duplicate_1')}};
  h.files.set(dup.id,dup);
  const other=h.files.get('backup_id_3');h.files.set('backup_duplicate_3',{...other,id:'backup_duplicate_3',appProperties:{...other.appProperties,boundId:boundId('backup_duplicate_3')}});
  h.change({listBehavior:(records,u)=>!u.searchParams.has('pageToken')?{files:records.slice(0,1),nextPageToken:'one',incompleteSearch:false}:
    u.searchParams.get('pageToken')==='one'?{files:[],nextPageToken:'two',incompleteSearch:false}:{files:records.slice(1),incompleteSearch:false}});
  await monthCopy(h,4);assert.equal(trashActions(h).length,1);assert(h.state.retentionPending);
  await binary(h).run();assert.equal(trashActions(h).length,2);
  assert.equal(h.files.get(dup.id).trashed,true);assert.equal(h.files.get('backup_duplicate_3').trashed,false);
  assert.equal(h.state.retentionPending,null);assert.equal(h.allocated,4);
});
for(const [label,listBehavior] of [
  ['incomplete search',records=>({files:records,incompleteSearch:true})],
  ['repeated page token',records=>({files:[],nextPageToken:'repeat',incompleteSearch:false})],
  ['duplicate listed id',records=>({files:[...records,records[0]],incompleteSearch:false})],
  ['malformed candidate',records=>({files:records.map((f,i)=>i===0?{...f,ownedByMe:false}:f),incompleteSearch:false})],
  ['copied or forged ID',records=>({files:records.map((f,i)=>i===0?{...f,id:'different_file_id'}:f),incompleteSearch:false})],
  ['unverified hash',records=>({files:records.map((f,i)=>i===0?{...f,sha256Checksum:'0'.repeat(64)}:f),incompleteSearch:false})],
  ['missing anchor',records=>({files:records.slice(0,-1),incompleteSearch:false})]
])test('retention fails closed: '+label,async()=>{
  const h=await harness();await initialThree(h);
  h.change({listBehavior});const last=await monthCopy(h,4);
  assert(last);assert.equal(h.state.last.id,last.id);assert(h.state.retentionPending);assert.equal(trashActions(h).length,0);
  h.change({listBehavior:null});await binary(h).run();assert.equal(trashActions(h).length,1);assert.equal(h.state.retentionPending,null);assert.equal(h.allocated,4);
});
test('retention rechecks keepers and candidate before trash; a changed version or revoked permission stops action',async()=>{
  for(const mutate of [f=>{f.version='99';},f=>{f.capabilities={canTrash:false};},f=>{f.shared=true;},f=>{f.parents=['elsewhere_folder'];}]){
    const h=await harness();await initialThree(h);
    h.change({beforeGet:f=>{if(f.id==='backup_id_1')mutate(f);}});
    const last=await monthCopy(h,4);assert(last);assert.equal(trashActions(h).length,0);assert(h.state.retentionPending);
  }
});
test('trash API refusal does not demote saved backup and cleanup is independently retried',async()=>{
  const h=await harness();await initialThree(h);
  h.change({trashError:true});const last=await monthCopy(h,4);
  assert.equal(h.state.last.id,last.id);assert(h.state.retentionPending);assert.equal(h.files.get('backup_id_1').trashed,false);
  h.change({trashError:false});await binary(h).run();
  assert.equal(h.files.get('backup_id_1').trashed,true);assert.equal(h.allocated,4);assert.equal(h.state.retentionPending,null);
});
test('lost upload acknowledgement still never prunes until re-confirmed and local confirmation persisted',async()=>{
  const h=await harness();await initialThree(h);
  h.change({now:monthDate(4),lost:true});assert.equal(await binary(h).run(),undefined);assert.equal(trashActions(h).length,0);
  assert.equal(h.files.get('backup_id_4').appProperties.verified,undefined);
  h.change({writeOK:false});assert.equal(await binary(h).run(),undefined);assert.equal(trashActions(h).length,0);
  assert.equal(h.files.get('backup_id_4').appProperties.verified,undefined);
  h.change({writeOK:true});assert.equal((await binary(h).run()).id,'backup_id_4');assert.equal(trashActions(h).length,1);
  assert.equal(h.allocated,4);
});
test('retention refuses manual/legacy anchors and wrong size or digest',async()=>{
  const h=await harness();const manual=await monthCopy(h,1,true);
  const f=h.files.get(manual.id),grant={'X-Drive-Grant':h.state.grant};
  const request=(v)=>h.request('/retention',v,key,'POST',grant);
  await assert.rejects(request({id:f.id,month:'2027-01',size:Number(f.size),digest:f.sha256Checksum}),/RETENTION/);
  await monthCopy(h,2);const auto=h.files.get('backup_id_2');
  await assert.rejects(request({id:auto.id,month:'2027-02',size:Number(auto.size)+1,digest:auto.sha256Checksum}),/RETENTION/);
  await assert.rejects(request({id:auto.id,month:'2027-02',size:Number(auto.size),digest:'0'.repeat(64)}),/RETENTION/);
  assert.equal(trashActions(h).length,0);
});

for(const partial of [true,false])test('9291: manual save after lost '+(partial?'first chunk':'last ACK')+' preserves old and fresh bytes',async()=>{
  const h=await harness(),old=partial?new Blob([Buffer.alloc(4194305,3)]):binaryFile,current=new Blob(['newer bytes']);
  h.change({lost:true});
  await h.make(async()=>old,{binary:true}).run();
  const id=h.state.pending.id;
  assert.equal(h.files.size,partial?0:1);
  const last=await h.make(async()=>current,{binary:true,resume:async()=>old}).run({manual:true});
  assert.notEqual(last.id,id);
  assert.equal(h.files.get(id).size,String(old.size));
  assert.equal(h.files.get(last.id).size,String(current.size));
  assert.equal(h.chunks,partial?3:2);
  assert.equal(String(h.data),await current.text());
  assert.ok(Date.parse(last.verifiedAt)&&Date.parse(last.when));
  assert.equal(h.state.pending,null);
});
