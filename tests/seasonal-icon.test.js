'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const root=path.join(__dirname,'..');
const read=p=>fs.readFileSync(path.join(root,p));
const manifest=JSON.parse(read('manifest.json'));
assert.deepEqual(
  [manifest.name,manifest.short_name,manifest.start_url,manifest.scope,manifest.display,manifest.id],
  ['Майстер-Трекер','Трекер','./index.html','./','standalone',undefined],
  'icon changes must preserve installed PWA identity');
const ids=manifest.icons.map(i=>i.src);
assert.deepEqual(ids,['icon-192.png','icon-512.png']);
const hashes={
 'icon-192.png':'878a8a6d844be68bcad504c2a803cfdb6dec9cb37c51afe95858f8dd29ccd518',
 'icon-512.png':'c4408e0ec16096bf195dc34e42aedf12cc6c542a9b87efe89a60f59a3f4c01c2'
};
for(const [name,hash] of Object.entries(hashes))assert.equal(crypto.createHash('sha256').update(read(name)).digest('hex'),hash,'original icon stays unchanged');
const core=read('sw.js').toString().match(/const CORE_ASSETS = \[([\s\S]*?)\];/)[1];
for(const size of [192,512]){
 for(const name of [`icon-${size}.png`]){
  const png=read(name);
  assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  assert.equal(png.readUInt32BE(16),size);
  assert.equal(png.readUInt32BE(20),size);
  assert.ok(core.includes(`'./${name}'`),'original icons must be precached');
 }
 assert.ok(!fs.existsSync(path.join(root,`icon-winter-2027-${size}.png`)),'unused seasonal image removed');
 assert.ok(!core.includes(`icon-winter-2027-${size}.png`),'unused seasonal icon not precached');
 assert.equal(manifest.icons.find(i=>i.sizes===`${size}x${size}`).type,'image/png');
}
assert.ok(read('index.html').toString().includes(`rel="apple-touch-icon" href="${ids[0]}"`));
assert.ok(read('docs/SEASONAL-ICON.md').toString().includes('Не видаляти PWA'));
console.log('PASS original icon dimensions, unchanged hashes and identity; obsolete seasonal assets removed');
