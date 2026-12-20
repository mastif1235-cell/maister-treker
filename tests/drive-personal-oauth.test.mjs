import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createPersonalOauth } from '../drive-backup-worker/personal-oauth.mjs';
const expectedScope = 'https://www.googleapis.com/auth/drive.file';
const env = {
  deviceHash:randomBytes(32).toString('base64url'),
  OAUTH_CALLBACK:'https://test.example.com/oauth/callback',
  OAUTH_RETURN:'https://app.example.com/connect.html',
  APP_ORIGIN:'https://app.example.com',
  DRIVE_CLIENT_ID:'synthetic-client',
  DRIVE_CLIENT_SECRET:'synthetic-secret'
};
const folder = {appProperties:{purpose:'mt-private-backups-v1'},capabilities:{canAddChildren:true},id:'synthetic-folder',mimeType:'application/vnd.google-apps.folder',shared:false,ownedByMe:true,trashed:false};
async function start(handler){
  const launch=await handler.prepare(env);
  const step=await handler.handle(new Request(launch.url),env);
  assert.equal(step.status,302);
  const loc=new URL(step.headers.get('location'));
  assert.equal(loc.origin,'https://accounts.google.com');
  assert.equal(loc.searchParams.get('scope'),expectedScope);
  assert.equal(loc.searchParams.get('access_type'),'offline');
  assert.equal(loc.searchParams.get('code_challenge_method'),'S256');
  const cookies=step.headers.get('set-cookie');
  assert.match(cookies,/Secure; HttpOnly; SameSite=Lax/);
  const after=(state=loc.searchParams.get('state'),cookie=cookies.split(';')[0])=>new Request(env.OAUTH_CALLBACK+'?code=synthetic-code&state='+state,{headers:{cookie}});
  return {after,loc};
}
test('complete personal consent returns only a sealed, account-specific grant', async()=>{
  const steps=[];
  const api=createPersonalOauth(async (url,opts)=>{
    assert.equal(opts.redirect,'manual');
    steps.push(url);
    if(url.endsWith('/token')){
      assert.equal(opts.body.get('code'),'synthetic-code');
      assert.ok(opts.body.get('code_verifier').length>=43);
      assert.equal(opts.body.get('redirect_uri'),env.OAUTH_CALLBACK);
      return Response.json({scope:expectedScope,token_type:'Bearer',access_token:'synthetic-access',refresh_token:'synthetic-refresh'});
    }
    assert.equal(opts.headers.Authorization,'Bearer synthetic-access');
    if(!opts.method)return Response.json({files:[]});
    assert.equal(JSON.parse(opts.body).name,'Майстер-Трекер · Резервні копії');
    return Response.json(folder);
  });
  const {after}=await start(api);
  const done=await api.handle(after(),env); assert.equal(done.status,303);
  const next=new URL(done.headers.get('location'));
  assert.equal(next.origin,env.APP_ORIGIN);
  assert.equal(next.pathname,'/connect.html');
  const grant=new URLSearchParams(next.hash.slice(1)).get('mtDriveGrant');
  assert.ok(grant);
  assert.doesNotMatch(next.href,/synthetic-(secret|refresh|access|code)/);
  assert.deepEqual(await api.credentials(env,grant),{refresh:'synthetic-refresh',folder:folder.id});
  await assert.rejects(()=>api.credentials({...env,DRIVE_CLIENT_ID:'different-app'},grant));
  await assert.rejects(()=>api.credentials({...env,deviceHash:randomBytes(32).toString('base64url')},grant));
  assert.equal(steps.length,3);
});
test('wrong state and missing cookie cannot reach Google', async()=>{
  const api=createPersonalOauth(async()=>{assert.fail('unexpected fetch');});
  const {after}=await start(api);
  assert.equal((await api.handle(after('wrong-state'),env)).status,400);
  assert.equal((await api.handle(after(undefined,''),env)).status,400);
  assert.equal((await api.handle(new Request('https://test.example.com/oauth/start?ticket=garbage'),env)).status,400);
  await assert.rejects(()=>api.prepare({...env,OAUTH_RETURN:'https://unrelated.example.com/'}));
});
test('rejects broad scope and folders with shared access', async()=>{
  for(const broad of [true,false]){
    let calls=0;
    const api=createPersonalOauth(async(url)=>{
      calls++;
      return url.endsWith('/token')?Response.json({scope:broad?'https://www.googleapis.com/auth/drive':expectedScope,
        token_type:'Bearer',access_token:'synthetic-access',refresh_token:'synthetic-refresh'})
        :Response.json({files:[{...folder,shared:true}]});
    });
    const {after}=await start(api);
    const r=await api.handle(after(),env);
    assert.equal(r.status,broad?401:502);
    assert.equal(r.headers.has('location'),false);
    assert.equal(calls,broad?1:2);
  }
});

test('reuses only a single marked private folder and fails closed on an ambiguous result',async()=>{
  for(const files of [[folder],[folder,folder],[{...folder,appProperties:{}}],[{...folder,trashed:true}]]){
    let creates=0;
    const api=createPersonalOauth(async(url,opts)=>{
      if(url.endsWith('/token'))return Response.json({scope:expectedScope,token_type:'Bearer',access_token:'mock',refresh_token:'synthetic'});
      if(opts.method==='POST')creates++;
      assert.match(new URL(url).searchParams.get('q'),/mt-private-backups-v1/);
      return Response.json({files});
    });
    const {after}=await start(api);
    const result=await api.handle(after(),env);
    assert.equal(result.status,files.length===1&&files[0]===folder?303:502);
    assert.equal(creates,0);
  }
});
