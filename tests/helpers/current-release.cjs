'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {verifyReleaseIdentity}=require('../../scripts/release-identity-core.cjs');
const root=path.join(__dirname,'..','..');
function assertCurrentRelease(){
  const read=(name)=>fs.readFileSync(path.join(root,name));
  const app=read('app.js').toString(), sw=read('sw.js').toString();
  const proof=JSON.parse(read('runtime-proof.json'));
  const registry=JSON.parse(read('scripts/release-identity.json'));
  const cache=sw.match(/\bconst CACHE_NAME\s*=\s*'([^']+)'/g)||[];
  assert.equal(cache.length,1,'there is one declared service-worker cache identity');
  assert.ok(cache[0].endsWith("'"+proof.cacheName+"'"),'worker cache matches the committed proof');
  assert.match(app,/\bconst APP_VERSION = 'v\d+\.\d+ · \d{4}-\d{2}-\d{2}'/,'the app exposes a dated release version');
  const runtime=app.match(/\bMTAppRuntimeRevision\s*=\s*'([^']+)'/)?.[1];
  assert.match(runtime||'',/^runtime-\d+$/,'app exposes a runtime revision');
  for(const [asset,digest] of Object.entries(proof.assets))assert.equal(createHash('sha256').update(read(asset)).digest('hex'),digest,asset+' matches the runtime proof');
  const actual=verifyReleaseIdentity({cacheName:proof.cacheName,assets:proof.assets,identity:registry});
  assert.equal(actual.recorded,true,'release fingerprint is registered');
  assert.equal(actual.runtime,runtime,'worker/cache runtime and application runtime agree');
}
module.exports={assertCurrentRelease};
