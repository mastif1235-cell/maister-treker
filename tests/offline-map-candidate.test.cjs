'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),crypto=require('node:crypto'),path=require('node:path');
const root=path.join(__dirname,'..'),read=p=>fs.readFileSync(path.join(root,p),'utf8');
const origin='https://candidate.invalid/';
const key=x=>new URL(typeof x==='string'?x:x.url,origin).href;
async function install(missing){
 const entries=new Map(),listeners={},state={skip:false,deleted:[]};
 const cache={async addAll(requests){if(requests.some(req=>key(req)===key(missing||'__none__')))throw Error('missing');for(const req of requests)await this.add(req);},
 async add(req){const url=key(req);if(missing&&url===key(missing))throw Error('missing');entries.set(url,{...require('./sw-response.cjs')(url),text:async()=>url===key('./index.html')?read('index.html'):'asset'});},
 async match(req){return entries.get(key(req));}};
 const ctx=vm.createContext({URL,Request:class{constructor(url){this.url=key(url);}},console:{warn(){}},self:{location:{origin:new URL(origin).origin,href:origin+'sw.js'},addEventListener:(type,cb)=>listeners[type]=cb,skipWaiting:async()=>{state.skip=true;}},caches:{open:async()=>cache,match:async(req)=>cache.match(req),delete:async name=>{state.deleted.push(name);entries.clear();}},fetch:async()=>{throw Error('network disabled');}});
 vm.runInContext(read('sw.js'),ctx);
 let done;listeners.install({waitUntil:p=>done=p});
 const required=vm.runInContext('MAP_RUNTIME_ASSETS',ctx);
 return {done,state,entries,listeners,required};
}
function status(){return{textContent:'',classList:{toggle(){},remove(){}}};}
async function leaflet(kind,attemptFailure=false){
 let calls=0,raster=0,created=0,removed=0,existing=null,win;
 const nodeStatus=status();
 const layer={on(){return this;},addTo(){return this;}};
 const pm={PMTiles:function(){},FileSource:function(){},leafletRasterLayer(){raster++;return layer;}};
 win={navigator:{onLine:false},MTOfflineMap:{getMode:()=> 'offline',archive:async()=>{calls++;assert.equal(win.pmtiles,pm);return kind===null?null:{info:{header:{tileType:kind,minLat:48,maxLat:49,minLon:34,maxLon:36,minZoom:0,maxZoom:15}},archive:{}};}},L:{latLngBounds:()=>({contains:()=>true})},document:{baseURI:origin,getElementById:()=>existing,createElement:()=>({remove(){removed++;existing=null;}}),head:{appendChild(node){existing=node;created++;queueMicrotask(()=>{if(attemptFailure&&created===1)node.onerror();else{win.pmtiles=pm;node.onload();}});}}}};
 vm.runInNewContext(read('js/tools-map.js'),{window:win,URL});
 const map={on(){},getCenter(){return{lat:48.4,lng:35};}};
 if(attemptFailure){await assert.rejects(win.MTToolsMap.addBaseLayer(map,nodeStatus,'offline'),/MAP_RUNTIME_LOAD_FAILED/);assert.equal(removed,1);assert.equal(calls,0);}
 const result=await win.MTToolsMap.addBaseLayer(map,nodeStatus,'offline');
 return {result,calls,raster,created,nodeStatus};
}
(async()=>{
 const all=await install();await all.done;assert.equal(all.state.skip,true);
 for(const asset of all.required)assert.ok(all.entries.has(key(asset)),asset);
 // Cache-only requests for both previously missing dependencies.
 for(const asset of ['./js/map-marker-renderer.js','./js/offline-map-download-core.js']){
  let response;all.listeners.fetch({request:{url:key(asset),method:'GET',cache:'default',destination:'script',mode:'same-origin'},respondWith:p=>response=p});assert.ok(await response);
  const failed=await install(asset);await assert.rejects(failed.done,/MT_BOOT_RUNTIME_INCOMPLETE/);assert.equal(failed.state.skip,false);assert.equal(failed.state.deleted.length,1);
 }
 console.log('PASS: complete map cache; cold cache-only module requests; incomplete install rejected');
 const vector=await leaflet(1);assert.equal(vector.result,null);assert.equal(vector.raster,0);assert.match(vector.nodeStatus.textContent,/MapLibre\/WebGL2/);
 const raster=await leaflet(2);assert.ok(raster.result);assert.equal(raster.raster,1);
 const none=await leaflet(null);assert.equal(none.result,null);assert.match(none.nodeStatus.textContent,/ще не завантажена/);
 const retried=await leaflet(2,true);assert.ok(retried.result);assert.equal(retried.created,2);
 console.log('PASS: lazy PMTiles load, vector fallback, raster fallback, missing archive, retry');
 const html=read('index.html'),sw=read('sw.js'),proof=JSON.parse(read('runtime-proof.json')),digest=p=>crypto.createHash('sha256').update(fs.readFileSync(path.join(root,p))).digest();
 for(const p of ['index.html','styles.css']){assert.equal(proof.assets['./'+p],digest(p).toString('hex'));assert.ok(sw.includes('sha256-'+digest(p).toString('base64')));}
 for(const p of [...html.matchAll(/src="(js\/boot-[a-f0-9]+\.js)" integrity="([^"]+)"/g)]){if(!fs.existsSync(path.join(root,p[1])))continue;assert.equal(p[2],'sha256-'+digest(p[1]).toString('base64'));assert.ok(sw.includes(p[2]));assert.ok(p[1].includes(digest(p[1]).toString('hex').slice(0,16)));}
 const identity=JSON.parse(read('scripts/release-identity.json'));assert.equal(require('../scripts/release-identity-core.cjs').verifyReleaseIdentity({cacheName:proof.cacheName,assets:proof.assets,identity}).recorded,true);
 console.log('PASS: candidate bundle hashes, SRI, SW integrity and release identity');
})().catch(error=>{console.error(error);process.exitCode=1;});
