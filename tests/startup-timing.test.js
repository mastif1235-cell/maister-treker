'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const read=file=>fs.readFileSync(file,'utf8');
test('all startup scripts use one version-scoped lookup per hit with no network or separate open',async()=>{
 const src=read('sw.js'),handlers={},hits=[];
 const cacheName=src.match(/const CACHE_NAME = '([^']+)'/)[1];
 const root='https://test.invalid/';
 const ctx={URL,Request,self:{location:{origin:new URL(root).origin,href:root+'sw.js'},addEventListener:(name,fn)=>handlers[name]=fn},
 caches:{match:async(req,opts)=>{assert.equal(opts.cacheName,cacheName);assert.equal(opts.ignoreSearch,true);hits.push(req.url);return req.url;}}};
 vm.runInNewContext(src,ctx);
 const scripts=Array.from(read('index.html').matchAll(/<script src="([^"]+)"/g),m=>m[1]);
 assert.ok(scripts.includes('app.js'));
 await Promise.all(scripts.map(async path=>{
   const request={url:root+path+'?test=1',method:'GET'};
   let response;
   handlers.fetch({request,respondWith:value=>{response=value;}});
   assert.equal(await response,request.url);
 }));
 assert.equal(hits.length,scripts.length);
});
test('release hides timings and still unlocks before opening tickets',()=>{
 assert.doesNotMatch(read('js/settings-render.js')+read('app.js'),/mtStartupSummary|До першого скрипту/);
 const app=read('app.js').split('async function init(){')[1];
 assert.ok(app.indexOf('await ensureAppUnlocked()')>=0 && app.indexOf('await ensureAppUnlocked()')<app.indexOf('await openTicketsDb()'));
});
