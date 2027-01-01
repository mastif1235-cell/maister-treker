/* Optional, locally downloaded Vosk packs. No audio leaves the device. */
(function(root){
'use strict';
const spaceHint='Бракує місця для голосового пакета. Звільніть місце на пристрої та повторіть завантаження.';
const ASSETS={"engine":[{"path":"voice-engine/v1/vosk.wasm","size":2992690,"sha256":"e2a33196eacd6cd7d863392f877b9360664d7614ce97cddf9de5b5e637e2ccf9"},{"path":"voice-engine/v1/vosk.wasm.js","size":10290,"sha256":"aed4ff5ffd57d5c8ecf46104abbaf878e17df015723b14bd5c75832ae0b64a19"},{"path":"voice-engine/v1/vosk.worker.js","size":197103,"sha256":"24c215a4e2ab2288541596f43c8fd789b4c23c9a1ebe8e09e16da871176a82eb"}],"models":{"ru-RU":[{"path":"voice-packs/v1/ru/part-00","size":8388608,"sha256":"2177f88d9d744485208b1b601ed02be73df105a816aee605d77d911ce581dae3"},{"path":"voice-packs/v1/ru/part-01","size":8388608,"sha256":"0e675609005c68967fb4c07213cdee5822d8668e0630a29d8baf0d0552e777ee"},{"path":"voice-packs/v1/ru/part-02","size":8388608,"sha256":"c181b456674b74bb52df3283d1c11e03052470f79a10a3a2a567b479578ee29b"},{"path":"voice-packs/v1/ru/part-03","size":8388608,"sha256":"7603194f64faea8b79033bdbb2d9cf9fccca9711ad3fdb753723881c66c6d641"},{"path":"voice-packs/v1/ru/part-04","size":8388608,"sha256":"ad216aa33252f73fd4bb641dc02b02163fa4e89aefc881ab04242e9988f0528d"},{"path":"voice-packs/v1/ru/part-05","size":4293538,"sha256":"9fa47b9df884f1a5a9cf60a799030d589bd7a84d3b955281789a814243b3eb0c"}],"uk-UA":[{"path":"voice-packs/v1/uk/part-00","size":8388608,"sha256":"de64e6e29ada5f3115fbddc1ebe1a3b48e5434c35da7a7f3f98adc3032e88818"},{"path":"voice-packs/v1/uk/part-01","size":8388608,"sha256":"c36b53d1f209d1c97b1a627013e0bc1958b717bc73b9f255b9dfbe5a877723d2"},{"path":"voice-packs/v1/uk/part-02","size":8388608,"sha256":"645ab6c8fee3f40bdd852913bd68c721d3aa2ec6c83c1e3ecabf26fb50a914d8"},{"path":"voice-packs/v1/uk/part-03","size":8388608,"sha256":"7db1baa9beec9a59d4b80197af80337cf3d04b7fb67f28d5737d7cbdbd9b35c2"},{"path":"voice-packs/v1/uk/part-04","size":8388608,"sha256":"6bf1ea73ecb6208ca70ba6d09020384644cc24bd1260354c76e1d5b8ee49bf36"},{"path":"voice-packs/v1/uk/part-05","size":8388608,"sha256":"601c283f7975bdbc1310842cae8e3de8e81f4a01a3434ec604f19e62722ecd1b"},{"path":"voice-packs/v1/uk/part-06","size":8388608,"sha256":"2b310bc098215e087efcc2a8c0fee2e187d84b250ace85166269d1de3e97a7a5"},{"path":"voice-packs/v1/uk/part-07","size":8388608,"sha256":"5ba9635bf701da8d31a3bad137691d111b3dd5abe98b4277b2187a16bc400474"},{"path":"voice-packs/v1/uk/part-08","size":8388608,"sha256":"301eb1208a6806cfa737e2d57f7a051a08d2c585380b2563ddbf3a657320f287"},{"path":"voice-packs/v1/uk/part-09","size":2128368,"sha256":"bfe09995e7ad1e56b8cf9281537fb7c56a0ee2be2a8f82de82051c65a89861b2"}]}};
const CACHE='mt-offline-voice-v1',BASE=new URL('./',location.href),engine=ASSETS.engine,models=ASSETS.models;
const absolute=path=>new URL(path,BASE).href;
const marker=lang=>absolute('voice-packs/v1/ready-'+lang);
const display=lang=>lang==='ru-RU'?'Російська':'Українська';
const bytes=lang=>models[lang]?.reduce((n,x)=>n+x.size,0)||0;
const supported=()=>!!(root.Worker&&root.WebAssembly&&root.caches&&root.crypto?.subtle&&navigator.mediaDevices?.getUserMedia&&(root.AudioContext||root.webkitAudioContext));
let operation=null,current=null,loaded=null,eviction=null,loadGeneration=0;
async function cachedAsset(cache,item,verify=false){
 const r=await cache.match(absolute(item.path));if(!r)return null;
 if(!verify)return r;
 const b=await r.arrayBuffer();if(b.byteLength!==item.size)return null;
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),n=>n.toString(16).padStart(2,'0')).join('');
 return hash===item.sha256?new Blob([b]):null;
}
async function available(lang){
 if(!supported()||!models[lang])return 'unavailable';
 if(operation?.lang===lang)return 'downloading';
 try{const c=await caches.open(CACHE);if(!await c.match(marker(lang)))return 'downloadable';
 for(const item of [...engine,...models[lang]])if(!await cachedAsset(c,item))return 'downloadable';
 return 'available';}catch{return 'unavailable';}
}
async function install(lang,progress=()=>{}){
 if(!supported()||!models[lang]||navigator.onLine===false||operation||current)return false;
 const controller=new AbortController();operation={lang,controller};
 try{
  const c=await caches.open(CACHE);
  const items=[...engine,...models[lang]],total=items.reduce((n,x)=>n+x.size,0);let done=0;
  const estimated=await navigator.storage?.estimate?.().catch(()=>null);
  let missing=0;for(const item of items)if(!await c.match(absolute(item.path)))missing+=item.size;
  const lowSpace=estimated?.quota!=null&&estimated.quota-(estimated.usage||0)<missing+4*1024*1024;
  let ready=!!await c.match(marker(lang));
  if(lowSpace&&!ready)throw Error(spaceHint);
  for(const item of items){
   if(controller.signal.aborted)throw Error('Скасовано');
   let verified=await cachedAsset(c,item,true);
   if(!verified){
    // Revoke stale readiness before any failure or interruption of repair.
    if(ready){await c.delete(marker(lang));ready=false;}
    // Both languages share the engine. Drop only the proven bad part so
    // neither language can use it and a successful retry restores both.
    if(engine.includes(item))await c.delete(absolute(item.path));
    if(lowSpace)throw Error(spaceHint);
    const r=await fetch(absolute(item.path)+'?mt-voice-download=1',{cache:'no-store',signal:controller.signal,redirect:'error'});
    if(!r.ok)throw Error('Не вдалося завантажити частину ('+r.status+')');
    const b=await r.arrayBuffer();
    if(b.byteLength!==item.size)throw Error('Невірний розмір пакета');
    const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),n=>n.toString(16).padStart(2,'0')).join('');
    if(hash!==item.sha256)throw Error('Перевірка цілісності не пройдена');
    const type=item.path.endsWith('.js')?'text/javascript':item.path.endsWith('.wasm')?'application/wasm':'application/octet-stream';
    const headers={'Content-Type':type};
    if(item.path.endsWith('vosk.worker.js'))headers['Content-Security-Policy']="default-src 'none'; script-src 'self' 'unsafe-eval' 'wasm-unsafe-eval'; connect-src 'self' blob:; object-src 'none'";
    await c.put(absolute(item.path),new Response(b,{headers}));
   }
   done+=item.size;progress(done,total);
  }
  if(!ready)await c.put(marker(lang),new Response('verified-v1'));
  try{await navigator.storage?.persist?.();}catch{}
  return true;
 }catch(e){progress(0,0,e?.name==='QuotaExceededError'?spaceHint:String(e?.message||'Не вдалося завантажити'));return false;}
 finally{operation=null;}
}
function unload(){
 clearTimeout(eviction);eviction=null;++loadGeneration;
 if(loaded){try{loaded.client?.terminate();loaded.client?.worker?.terminate();}catch{}if(loaded.url)URL.revokeObjectURL(loaded.url);loaded=null;}
}
function expire(){clearTimeout(eviction);eviction=setTimeout(()=>{if(!current)unload();},30000);}
async function remove(lang){
 if(operation||current||!models[lang])return false;
 if(loaded?.lang===lang)unload();
 const c=await caches.open(CACHE);await c.delete(marker(lang));for(const item of models[lang])await c.delete(absolute(item.path));
 if(!await c.match(marker('ru-RU'))&&!await c.match(marker('uk-UA')))for(const item of engine)await c.delete(absolute(item.path));
 return true;
}
async function load(lang){
 clearTimeout(eviction);
 if(loaded?.lang===lang&&loaded.client?.ready)return loaded.client;
 unload();const token=loadGeneration,record={lang,url:null,client:null};loaded=record;
 try{
  if(await available(lang)!=='available')throw Error('language-not-supported');
  const c=await caches.open(CACHE),parts=[];
  for(const item of engine)if(!await cachedAsset(c,item,true))throw Error('language-not-supported');
  for(const item of models[lang]){const b=await cachedAsset(c,item,true);if(!b)throw Error('language-not-supported');parts.push(b);}
  // The worker fetches a local Blob URL only; it never sees ticket fields.
  if(token!==loadGeneration)throw Error('aborted');record.url=URL.createObjectURL(new Blob(parts,{type:'application/gzip'}));
  const lib=await import(absolute('voice-engine/v1/vosk.wasm.js'));
  if(token!==loadGeneration)throw Error('aborted');
  const client=new lib.VoskClient({modelUrl:record.url,workerUrl:absolute('voice-engine/v1/vosk.worker.js'),wasmUrl:absolute('voice-engine/v1/vosk.wasm'),logLevel:-1});
  record.client=client;
  await new Promise((resolve,reject)=>{
   const t=setTimeout(()=>reject(Error('audio-capture')),30000);
   client.on('load',m=>{clearTimeout(t);m.result?resolve():reject(Error('language-not-supported'));});
   client.on('error',()=>{clearTimeout(t);reject(Error('audio-capture'));});
  });
  if(token!==loadGeneration)throw Error('aborted');
  return client;
 }catch(e){if(loaded===record)unload();throw e;}
}
class LocalRecognition{
 constructor(){this.processLocally=true;this.lang='ru-RU';this.interimResults=false;this.continuous=false;this.maxAlternatives=1;this.live=false;this.status='idle';this.parts=[];}
 static async available(opts){const states=await Promise.all((opts?.langs||[]).map(available));return states.length&&states.every(s=>s==='available')?'available':states.includes('unavailable')?'unavailable':states.includes('downloading')?'downloading':'downloadable';}
 static install(opts){return opts?.langs?.length===1?install(opts.langs[0]):Promise.resolve(false);}
 emit(name,arg={}){try{this['on'+name]?.(arg);}catch{}}
 results(partial=''){
  const entries=this.parts.map(text=>Object.assign([{transcript:text,confidence:1}],{isFinal:true}));
  if(partial)entries.push(Object.assign([{transcript:partial,confidence:0}],{isFinal:false}));
  this.emit('result',{results:entries,resultIndex:0});
 }
 async start(){
  if(this.live)return;
  if(current&&current!==this)current.abort();
  this.live=true;this.status='starting';current=this;this.parts=[];this.pendingChunks=0;this.finalRequested=false;this.awaitingFinal=false;this.finalTimer=null;
  try{
   const AC=root.AudioContext||root.webkitAudioContext;
   // Vosk mobile models use 16 kHz. Let Web Audio resample the microphone
   // before feeding the worker; fall back to the actual context sample rate.
   try{this.audio=new AC({sampleRate:16000});}catch{this.audio=new AC();}
   const resume=this.audio.resume();
   const stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:false});
   if(!this.live){stream.getTracks().forEach(t=>t.stop());return;}this.stream=stream;
   await resume;const client=await load(this.lang);if(!this.live)return;
   const rate=this.audio.sampleRate,rec=new client.KaldiRecognizer(rate);this.rec=rec;
   rec.on('error',()=>this.fail('audio-capture'));
   rec.on('partialresult',m=>{
    if(!this.live)return;this.pendingChunks=Math.max(0,this.pendingChunks-1);
    if(this.interimResults)this.results(String(m.result?.partial||''));
    this.flushFinal();
   });
   rec.on('result',m=>{
    if(!this.live)return;const text=String(m.result?.text||'').trim();if(text)this.parts.push(text);
    if(this.awaitingFinal){this.results();this.finish();return;}
    this.pendingChunks=Math.max(0,this.pendingChunks-1);
    if(text){this.results();if(this.live&&!this.finalRequested&&!this.interimResults&&!this.continuous){this.finish();return;}}
    this.flushFinal();
   });
   const source=this.audio.createMediaStreamSource(stream),processor=this.audio.createScriptProcessor(4096,1,1),gain=this.audio.createGain();gain.gain.value=0;
   this.source=source;this.processor=processor;this.gain=gain;this.status='listening';
   processor.onaudioprocess=e=>{if(this.live&&this.status==='listening')try{this.pendingChunks++;rec.acceptWaveform(e.inputBuffer);}catch{this.fail('audio-capture');}};
   source.connect(processor);processor.connect(gain);gain.connect(this.audio.destination);
   this.emit('audiostart');this.emit('speechstart');
  }catch(e){console.warn('MT local voice start failed',e?.name);if(this.live)this.fail(e?.name==='NotAllowedError'?'not-allowed':e?.message==='language-not-supported'?'service-not-allowed':'audio-capture');}
 }
 closeAudio(){
  try{if(this.processor){this.processor.onaudioprocess=null;this.processor.disconnect();}this.source?.disconnect();this.gain?.disconnect();}catch{}
  this.stream?.getTracks().forEach(t=>t.stop());try{this.audio?.close().catch(()=>{});}catch{}
  this.processor=this.source=this.gain=this.stream=this.audio=null;
 }
 stop(){
  if(!this.live||this.finalRequested)return;
  if(!this.rec){this.abort();return;}
  this.status='processing';this.closeAudio();this.emit('audioend');
  // A command's final result has already been emitted: do not duplicate it.
  if(!this.interimResults&&this.parts.length){this.finish();return;}
  this.finalRequested=true;this.finalTimer=setTimeout(()=>this.fail('recognition-timeout'),10000);
  this.flushFinal();
 }
 flushFinal(){
  // A segment returned by an already queued audio chunk is not the final
  // response. Wait for every chunk acknowledgement before requesting it.
  if(!this.live||!this.finalRequested||this.awaitingFinal||this.pendingChunks)return;
  this.awaitingFinal=true;
  try{this.rec.retrieveFinalResult();}catch{this.fail('audio-capture');}
 }
 fail(error){if(!this.live)return;this.emit('error',{error});this.finish();}
 abort(){this.finish();}
 finish(){
  if(!this.live)return;this.live=false;this.status='idle';clearTimeout(this.finalTimer);this.closeAudio();
  try{this.rec?.remove();}catch{}this.rec=null;
  if(current===this){current=null;if(loaded&&!loaded.client?.ready)unload();else expire();}
  this.emit('end');
 }
}
async function pickRecognition(lang,Native,quality='dictation'){
 const state=await available(lang);if(state==='available'||state==='downloading')return LocalRecognition;
 try{if(Native&&typeof Native.available==='function'&&'processLocally' in new Native()){const native=await Native.available({langs:[lang],processLocally:true,quality});if(native==='available'||native==='downloadable'||native==='downloading')return Native;}}catch{}
 return state==='downloadable'?LocalRecognition:Native;
}
function renderSettings(){
 const box=document.getElementById('mtVoicePackagesBody'),card=document.getElementById('mtVoicePackages'),status=document.getElementById('mtVoicePackageStatus');
 if(!box||!card||!status||box.dataset.bound||Object.keys(models).some(lang=>!['status','download','remove'].every(kind=>box.querySelector('[data-voice-'+kind+'="'+lang+'"]'))))return;
 box.dataset.bound='1';
 const refresh=async()=>{for(const lang of Object.keys(models)){const label=box.querySelector('[data-voice-status="'+lang+'"]'),download=box.querySelector('[data-voice-download="'+lang+'"]'),del=box.querySelector('[data-voice-remove="'+lang+'"]');const a=await available(lang);label.textContent=({available:'Встановлено',downloadable:'Не встановлено',downloading:'Завантажується',unavailable:'Пристрій не підтримує'})[a];download.disabled=!!operation||a==='available'||a==='unavailable';del.disabled=!!operation||a!=='available';}};
 card.addEventListener('toggle',()=>{if(card.open)refresh();});
 for(const lang of Object.keys(models)){
  box.querySelector('[data-voice-download="'+lang+'"]').onclick=async()=>{if(operation)return;status.textContent='Завантаження…';const p=install(lang,(done,total,error)=>{status.textContent=error||'Завантажено '+Math.round(done*100/total)+'%';});refresh();const ok=await p;if(ok)status.textContent='Пакет готовий. Можна користуватися голосом у лічильнику кабелю.';await refresh();};
  box.querySelector('[data-voice-remove="'+lang+'"]').onclick=async()=>{if(await remove(lang)){status.textContent='Пакет видалено з цього пристрою.';await refresh();}};
 }
 if(card.open)refresh();
}
root.addEventListener('pagehide',()=>{current?.abort();unload();});
document.addEventListener('visibilitychange',()=>{if(document.hidden){current?.abort();unload();}});
root.MTLocalSpeech=Object.freeze({available,install,remove,renderSettings,Recognition:LocalRecognition,pickRecognition,supported,bytes,display});
})(globalThis);
