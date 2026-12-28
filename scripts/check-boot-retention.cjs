'use strict';
// Read-only. Never remove runtime assets from a build or a user's cache.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const bundle=/^boot-[0-9a-f]{16}\.js$/;
function plan(names,required,texts){
  const keep=new Set(required);
  for(const text of texts)for(const match of text.matchAll(/boot-[0-9a-f]{16}\.js/g))keep.add(match[0]);
  for(const name of keep)assert(names.includes(name),'missing '+name);
  return names.filter(n=>bundle.test(n)&&!keep.has(n)).sort();
}
function* sources(dir){
  for(const item of fs.readdirSync(dir,{withFileTypes:true})){
    if(['.git','node_modules','playwright-report','test-results'].includes(item.name))continue;
    const file=path.join(dir,item.name);
    if(item.isDirectory())yield* sources(file);
    else if(item.isFile()&&(!item.name.includes('.')||/\.(html?|json|webmanifest|[cm]?js|css|ts|ya?ml|md|txt|gs|toml|sh)$/i.test(file)))
      yield fs.readFileSync(file,'utf8');
  }
}
function inspect(){
  const names=fs.readdirSync('js').filter(n=>bundle.test(n)).sort();
  const pins=require('./boot-rollback.json');
  const current=require('./build-startup.cjs')().output.map(n=>path.basename(n)).filter(n=>bundle.test(n)).sort();
  assert(current.length&&Object.keys(pins).length>=2,'rollback manifests required');
  for(const file of ['index.html','sw.js']){
    const refs=fs.readFileSync(file,'utf8').match(/boot-[a-f0-9]{16}\.js/g)||[];
    assert.deepEqual([...new Set(refs)].sort(),current,file);
  }
  for(const group of Object.values(pins))assert(group.length&&group.every(n=>bundle.test(n)));
  for(const name of names){
    const file=path.join('js',name);
    assert(fs.lstatSync(file).isFile(),file);
    const hash=crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
    assert.equal(name,'boot-'+hash.slice(0,16)+'.js');
  }
  const candidates=plan(names,[...current,...Object.values(pins).flat()],sources('.'));
  return {current,retained:names.filter(n=>!candidates.includes(n)),candidates};
}
module.exports={plan,inspect};
if(require.main===module)console.log(JSON.stringify(inspect(),null,2));
