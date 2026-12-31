'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),crypto=require('node:crypto');
test('TinyASR pack and worker bytes match pinned hashes, model remains optional',()=>{
 const s=fs.readFileSync('js/tiny-offline-voice.js','utf8'),assets=JSON.parse(s.match(/const ASSETS=(\[.*?\]);/)[1]);
 assert.equal(assets.length,11);
 for(const a of assets){const b=fs.readFileSync(a.path);assert.equal(b.length,a.size,a.path);assert.equal(crypto.createHash('sha256').update(b).digest('hex'),a.sha256,a.path);}
 const combined=Buffer.concat(assets.filter(a=>a.path.includes('model-')).map(a=>fs.readFileSync(a.path)));
 assert.equal(crypto.createHash('sha256').update(combined).digest('hex'),'5215d4e6c90b9c119f1267862d83833ba5b6ea9c28c5df4ebefe4265e26f2f53');
 const sw=fs.readFileSync('sw.js','utf8');for(const a of assets)assert.ok(!sw.includes("'./"+a.path+"'"),'optional asset must not be precached: '+a.path);
 const worker=fs.readFileSync('voice-engine/tiny-v1/worker.js','utf8');assert.doesNotMatch(worker,/\bfetch\s*\(|XMLHttpRequest|WebSocket|importScripts/);assert.ok(s.includes("connect-src 'none'"));
 const licenses=fs.readFileSync('voice-engine/tiny-v1/LICENSES.txt','utf8');assert.match(licenses,/Apache License/);assert.match(licenses,/Permission is hereby granted/);
});
