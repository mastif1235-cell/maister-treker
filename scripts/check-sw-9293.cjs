// Local simulation of release caches. No network; browser lifecycle is tested separately.
const target=require('../scripts/verified-runtime.cjs');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto');
const base=path.resolve(process.env.MT_72),candidate=path.resolve(__dirname,'..');
const store=new Map(),origin=new URL('https://example.invalid/');
class Request{constructor(asset,options){Object.assign(this,options,{asset})}}
const types={js:'text/javascript',mjs:'text/javascript',css:'text/css',json:'application/json',txt:'text/plain',html:'text/html',png:'image/png'};
function worker(root,active,fault){
 const events={};let skipped=false;
 const caches={delete:k=>Promise.resolve(store.delete(k)),keys:async()=>[...store.keys()],
   match:async(req,opts)=>store.get(opts.cacheName).get('./'+new URL(req.url||req,origin).pathname.slice(1)),
   open:async k=>{
     if(!store.has(k))store.set(k,new Map());
     const map=store.get(k);
     return {match:async id=>map.get(id),delete:async id=>map.delete(id),
       async addAll(requests){for(const r of requests)await this.add(r)},
       async add({asset,integrity}){
         if(asset===fault)throw Error('missing');
         const name=asset==='./'?'index.html':asset;
         const bytes=fs.readFileSync(path.join(root,name));
         assert.equal(integrity,'sha256-'+crypto.createHash('sha256').update(bytes).digest('base64'));
         const type=types[path.extname(name).slice(1)];
         map.set(asset,{headers:{get:()=>type},status:200,text:async()=>bytes.toString()});
       }};
   }};
 const self={addEventListener:(k,cb)=>events[k]=cb,location:origin,registration:{active},skipWaiting(){skipped=true},clients:{claim(){},matchAll:async()=>[]}};
 const env=vm.createContext({self,caches,URL,Request,console:{warn(){}},fetch:()=>{throw Error('offline')}});
 vm.runInContext(fs.readFileSync(path.join(root,'sw.js'),'utf8'),env);
 return {skipped:()=>skipped,run(type,name){
   let result;events[type]({waitUntil:p=>result=p,respondWith:p=>result=p,request:{url:new URL(name||'/',origin).href,method:'GET'}});return result;
 }};
}
(async()=>{
 const old=worker(base,false),cache='maister-treker-v9128-runtime-';
 await old.run('install');await old.run('activate');
 assert(store.has(cache+9292));
 const outputs=require('./build-startup.cjs')().groups;
 const index=outputs.findIndex(g=>g.includes('js/subscriber-vault.js'));assert(index>=0);
 const bundle='./'+require('./build-startup.cjs')().output[index];
 for(const fault of [bundle,'./js/backup-writer.js']){
   await assert.rejects(worker(candidate,true,fault).run('install'));
   assert.deepEqual([...store.keys()],[cache+9292]);
   assert((await (await old.run('fetch','app.js')).text()).includes('runtime-9292'));
 }
 const next=worker(candidate,true);
 await next.run('install');assert(!next.skipped());assert.equal(store.size,2);
 await next.run('activate');assert.deepEqual([...store.keys()],[target.cacheName]);
 assert((await (await next.run('fetch','app.js')).text()).includes(target.runtime));
 assert((await (await next.run('fetch',bundle)).text()).includes('MTSubscriberVault'));
 console.log('PASS simulated SW 9292 -> '+target.runtime+', integrity, two incomplete installs retain 9292, wait, activate, offline shell');
})().catch(e=>{console.error(e);process.exitCode=1});
