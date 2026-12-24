'use strict';
const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const vm=require('node:vm');const path=require('node:path');
function make(){const s={URL,location:{href:'https://test.invalid/'},document:{addEventListener(){}},addEventListener(){},setTimeout,clearTimeout};vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../js/offline-voice.js'),'utf8'),s);return new s.MTLocalSpeech.Recognition();}
test('stop waits for all queued audio chunks and requests exactly one final result',()=>{
 const r=make();let requested=0;r.rec={retrieveFinalResult(){requested++;},remove(){}};r.live=true;r.status='listening';r.pendingChunks=3;r.interimResults=true;
 r.stop();assert.equal(r.status,'processing');assert.equal(requested,0);r.pendingChunks=1;r.flushFinal();assert.equal(requested,0);r.pendingChunks=0;r.flushFinal();r.flushFinal();assert.equal(requested,1);assert.equal(r.awaitingFinal,true);r.finish();
});
test('a stop with no queued chunks immediately finalizes',()=>{const r=make();let requested=0;r.rec={retrieveFinalResult(){requested++;},remove(){}};r.live=true;r.status='listening';r.pendingChunks=0;r.stop();assert.equal(requested,1);r.finish();});
