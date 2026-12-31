/* TinyASR local wrapper, model/wasm by Telegram Messenger (Apache-2.0), Silero VAD (MIT).
   Dedicated worker receives binary pack and PCM only; no external requests. */
'use strict';
let e,m;
const str=p=>{if(!p)return '';const a=new Uint8Array(e.memory.buffer);return new TextDecoder().decode(a.subarray(p,a.indexOf(0,p)));};
const put=a=>{const p=e.tinyasr_alloc(a.byteLength);if(!p)throw Error('allocation');new Uint8Array(e.memory.buffer,p,a.byteLength).set(a);return p;};
const unpack=async parts=>new Uint8Array(await new Response(new Blob(parts).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
self.onmessage=async({data:q})=>{
 const id=q.id;
 try{
  if(q.wasm){
   if(e)throw Error('already initialized');
   e=(await WebAssembly.instantiate(q.wasm,{env:{now:()=>performance.now()/1000}})).instance.exports;
   const model=await unpack(q.model),vad=await unpack([q.vad]);let p=0,v=0,err=0;
   try{p=put(model);v=put(vad);err=put(new Uint8Array(512));m=e.tinyasr_load(p,model.length,v,vad.length,err,512);if(!m)throw Error(str(err));}
   finally{if(p)e.tinyasr_dealloc(p,model.length);if(v)e.tinyasr_dealloc(v,vad.length);if(err)e.tinyasr_dealloc(err,512);}
   self.postMessage({id,ready:true});return;
  }
  if(!m||!['uk','ru'].includes(q.lang)||!(q.audio instanceof Float32Array)||q.audio.length>16000*9||!q.audio.length)throw Error('invalid audio');
  let l=0,err=0,f=0;
  try{
   l=put(new TextEncoder().encode(q.lang+'\0'));err=put(new Uint8Array(512));f=e.tinyasr_file_new(m,l,1,err,512);if(!f)throw Error(str(err));
   const words=[];
   function drain(){let r;while(r=e.tinyasr_file_next(f))words.push(...JSON.parse(str(r)).map(w=>w.text));}
   for(let i=0;i<q.audio.length;i+=80000){
    const a=q.audio.slice(i,i+80000),p=put(new Uint8Array(a.buffer));try{e.tinyasr_file_push(f,p,a.length);}finally{e.tinyasr_dealloc(p,a.byteLength);}drain();
   }
   e.tinyasr_file_finish(f);drain();self.postMessage({id,text:words.join(' '),mem:e.memory.buffer.byteLength});
  }finally{if(f)e.tinyasr_file_free(f);if(l)e.tinyasr_dealloc(l,3);if(err)e.tinyasr_dealloc(err,512);}
 }catch(error){self.postMessage({id,error:String(error?.message||'recognition')});}
};
