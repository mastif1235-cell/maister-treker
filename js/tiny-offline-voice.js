/* Optional, verified TinyASR pack. Only the cable meter opts in. No audio leaves the device. */
(function(root){
'use strict';
const spaceHint='Бракує місця для голосового пакета. Звільніть місце на пристрої та повторіть завантаження.';
const ASSETS=[{"path":"voice-engine/tiny-v1/worker.js","size":2193,"sha256":"ab87b509c3292065a5025cfafbd8a30565c3f4dcd753d3336db1909b9c3f1365"},{"path":"voice-packs/tiny-v1/tinyasr.wasm","size":885977,"sha256":"feaf674f85b66ff80243397f3c10f103d5eef92ffae277490601ea45af2eb0e7"},{"path":"voice-packs/tiny-v1/model-00.part","size":4194304,"sha256":"17868f3f68a3f1474ac953bebf8dce45a32bd10f70a44a21bc25d76f2baba2a7"},{"path":"voice-packs/tiny-v1/model-01.part","size":4194304,"sha256":"72ce595f40173d5de47acd371fb2124153b29588482b3b7837ab951c77138251"},{"path":"voice-packs/tiny-v1/model-02.part","size":4194304,"sha256":"c7eb804c884117ede5639603716f8fac44a6962a55c3823f0ea421c66464ea55"},{"path":"voice-packs/tiny-v1/model-03.part","size":4194304,"sha256":"63b655324ea6de811982ac449f67808182b95fe1d98ba56a4ed6a929e9293424"},{"path":"voice-packs/tiny-v1/model-04.part","size":4194304,"sha256":"03c83a963c6bf10c023b3282674fca3d610fbfc171c9fdb50bff6583b73b0a48"},{"path":"voice-packs/tiny-v1/model-05.part","size":4194304,"sha256":"2044f73ab7e6ec1011f742363d250f9e5b9e898aef086bfa090660766c525532"},{"path":"voice-packs/tiny-v1/model-06.part","size":4194304,"sha256":"0f5dafcb56eca015202b57030eb0b94934532856f1db4f1691260ec93a5f72c2"},{"path":"voice-packs/tiny-v1/model-07.part","size":4040807,"sha256":"8acd952ed2ef82b08c964436db6acd6e89d94735ac65baff645ad655735f595f"},{"path":"voice-packs/tiny-v1/silero-vad.gz","size":1936861,"sha256":"4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13"}];
const CACHE='mt-tiny-voice-v1',BASE=new URL('./',location.href);
const absolute=p=>new URL(p,BASE).href,marker=absolute('voice-packs/tiny-v1/ready');
const supported=()=>!!(root.Worker&&root.WebAssembly&&root.DecompressionStream&&root.caches&&root.crypto?.subtle&&navigator.mediaDevices?.getUserMedia&&(root.AudioContext||root.webkitAudioContext));
const bytes=()=>ASSETS.reduce((n,a)=>n+a.size,0);
let operation=null,active=null,loaded=null,serial=0,eviction=null;
async function verified(cache,item){
 const r=await cache.match(absolute(item.path));if(!r)return null;
 const b=await r.arrayBuffer();if(b.byteLength!==item.size)return null;
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),n=>n.toString(16).padStart(2,'0')).join('');
 return hash===item.sha256?b:null;
}
async function available(){
 if(!supported())return 'unavailable';if(operation)return 'downloading';
 try{const c=await caches.open(CACHE);if(!await c.match(marker))return 'downloadable';
 for(const a of ASSETS)if(!await c.match(absolute(a.path)))return 'downloadable';
 return 'available';}catch{return 'unavailable';}
}
async function install(progress=()=>{}){
 if(!supported()||operation||active||navigator.onLine===false)return false;
 const ctrl=new AbortController();operation=ctrl;unload();let c;
 try{
  c=await caches.open(CACHE);let done=0;
  const estimate=await navigator.storage?.estimate?.().catch(()=>null);let missing=0;
  for(const a of ASSETS)if(!await c.match(absolute(a.path)))missing+=a.size;
  const lowSpace=estimate?.quota!=null&&estimate.quota-(estimate.usage||0)<missing+4*1024*1024;
  let ready=!!await c.match(marker);
  if(lowSpace&&!ready)throw Error(spaceHint);
  for(const a of ASSETS){
   if(ctrl.signal.aborted)throw Error('Скасовано');
   if(!await verified(c,a)){
    // Revoke stale readiness before any failure or interruption of repair.
    if(ready){await c.delete(marker);ready=false;}
    if(lowSpace)throw Error(spaceHint);
    const r=await fetch(absolute(a.path)+'?mt-voice-download=1',{cache:'no-store',signal:ctrl.signal,redirect:'error'});
    if(!r.ok)throw Error('Не вдалося завантажити частину ('+r.status+')');
    const b=await r.arrayBuffer();if(b.byteLength!==a.size)throw Error('Невірний розмір пакета');
    const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),n=>n.toString(16).padStart(2,'0')).join('');
    if(hash!==a.sha256)throw Error('Перевірка цілісності не пройдена');
    const worker=a.path.endsWith('.js'),headers={'Content-Type':worker?'text/javascript':a.path.endsWith('.wasm')?'application/wasm':'application/octet-stream'};
    if(worker)headers['Content-Security-Policy']="default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'none'; object-src 'none'";
    await c.put(absolute(a.path),new Response(b,{headers}));
   }
   done+=a.size;progress(done,bytes());
  }
  if(ctrl.signal.aborted)throw Error('Скасовано');
  if(!ready)await c.put(marker,new Response('verified-tiny-v1'));
  try{await navigator.storage?.persist?.();}catch{}return true;
 }catch(e){progress(0,0,e?.name==='QuotaExceededError'?spaceHint:String(e?.message||'Не вдалося завантажити'));return false;}
 finally{if(operation===ctrl)operation=null;}
}
function unload(){
 clearTimeout(eviction);eviction=null;const record=loaded;loaded=null;
 if(!record)return;try{record.worker?.terminate();}catch{}
 if(record.pending){const p=record.pending;record.pending=null;clearTimeout(p.timer);p.reject(Error('aborted'));}
}
function request(record,msg,transfer=[]){
 if(loaded!==record||record.pending)return Promise.reject(Error('worker busy'));
 return new Promise((resolve,reject)=>{
  const id=++serial,timer=setTimeout(()=>{if(loaded===record)unload();},45000);
  record.pending={id,resolve,reject,timer};
  try{record.worker.postMessage({...msg,id},transfer);}catch(e){clearTimeout(timer);record.pending=null;reject(e);unload();}
 });
}
async function load(){
 clearTimeout(eviction);if(loaded?.ready)return loaded;
 unload();const record={worker:null,pending:null,ready:false};loaded=record;
 try{
  if(await available()!=='available')throw Error('language-not-supported');
  const c=await caches.open(CACHE),parts=[];
  for(const a of ASSETS){
   if(loaded!==record)throw Error('aborted');
   const b=await verified(c,a);
   if(!b){await c.delete(marker);throw Error('language-not-supported');}
   if(a.path!=='voice-engine/tiny-v1/worker.js')parts.push(b);
  }
  if(loaded!==record)throw Error('aborted');
  record.worker=new Worker(absolute('voice-engine/tiny-v1/worker.js'));
  record.worker.onmessage=({data})=>{const p=record.pending;if(loaded!==record||!p||data.id!==p.id)return;record.pending=null;clearTimeout(p.timer);data.error?p.reject(Error(data.error)):p.resolve(data);};
  record.worker.onerror=()=>{if(loaded===record)unload();};
  const wasm=parts[0],vad=parts.at(-1),model=parts.slice(1,-1);
  await request(record,{wasm,model,vad},parts);
  if(loaded!==record)throw Error('aborted');record.ready=true;return record;
 }catch(e){if(loaded===record)unload();throw e;}
}
async function remove(){
 if(operation||active)return false;unload();
 try{await caches.delete(CACHE);return true;}catch{return false;}
}
// Convert AudioContext samples to 16 kHz. The common Android path already
// provides 16 kHz; the fallback resamples actual context rate explicitly.
function resample(audio,rate){
 if(rate===16000)return audio;
 if(!Number.isFinite(rate)||rate<8000||rate>192000)throw Error('sample rate');
 const ratio=rate/16000,n=Math.floor(audio.length/ratio),out=new Float32Array(n);
 for(let i=0;i<n;i++){
  const x=i*ratio,j=Math.floor(x),f=x-j;out[i]=(audio[j]||0)*(1-f)+(audio[Math.min(j+1,audio.length-1)]||0)*f;
 }
 return out;
}
class Recognition{
 constructor(){this.processLocally=true;this.lang='ru-RU';this.interimResults=false;this.continuous=false;this.live=false;this.status='idle';this.chunks=[];}
 static available(){return available();}
 static install(){return install();}
 emit(name,arg={}){try{this['on'+name]?.(arg);}catch{}}
 async start(){
  if(this.live)return;if(active&&active!==this)active.abort();
  active=this;this.live=true;this.status='starting';this.chunks=[];this.samples=0;this.voiced=0;this.quiet=0;
  try{
   const AC=root.AudioContext||root.webkitAudioContext;
   try{this.audio=new AC({sampleRate:16000});}catch{this.audio=new AC();}
   const resumed=this.audio.resume();
   const stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:false});
   if(!this.live){stream.getTracks().forEach(t=>t.stop());return;}this.stream=stream;await resumed;
   const record=await load();if(!this.live)return;
   this.record=record;this.rate=this.audio.sampleRate;
   this.source=this.audio.createMediaStreamSource(stream);this.processor=this.audio.createScriptProcessor(2048,1,1);this.gain=this.audio.createGain();this.gain.gain.value=0;
   this.status='listening';
   this.processor.onaudioprocess=e=>{
    if(!this.live||this.status!=='listening')return;
    const a=e.inputBuffer.getChannelData(0).slice();this.chunks.push(a);this.samples+=a.length;
    let sum=0;for(const x of a)sum+=x*x;const rms=Math.sqrt(sum/a.length);
    if(rms>=0.012){this.voiced+=a.length;this.quiet=0;}else this.quiet+=a.length;
    if(this.samples>=this.rate*7||(this.voiced>=this.rate*0.15&&this.quiet>=this.rate*1.0))this.stop();
   };
   this.source.connect(this.processor);this.processor.connect(this.gain);this.gain.connect(this.audio.destination);
   this.timer=setTimeout(()=>this.stop(),7500);
   this.emit('audiostart');this.emit('speechstart');
  }catch(e){if(this.live)this.fail(e?.name==='NotAllowedError'?'not-allowed':e?.message==='language-not-supported'?'service-not-allowed':'audio-capture');}
 }
 closeAudio(){
  clearTimeout(this.timer);this.timer=null;
  try{if(this.processor){this.processor.onaudioprocess=null;this.processor.disconnect();}this.source?.disconnect();this.gain?.disconnect();}catch{}
  this.stream?.getTracks().forEach(t=>t.stop());try{this.audio?.close().catch(()=>{});}catch{}
  this.processor=this.source=this.gain=this.stream=this.audio=null;
 }
 async stop(){
  if(!this.live||this.status==='processing')return;
  if(this.status!=='listening'){this.abort();return;}
  this.status='processing';this.closeAudio();this.emit('audioend');
  const raw=new Float32Array(this.samples);let at=0;for(const a of this.chunks){raw.set(a,at);at+=a.length;}this.chunks=[];
  try{
   const audio=resample(raw,this.rate);if(audio.length<1600){this.fail('no-speech');return;}
   const r=await request(this.record,{lang:this.lang==='uk-UA'?'uk':'ru',audio},[audio.buffer]);
   if(!this.live)return;const text=String(r.text||'').trim();
   if(!text){this.fail('no-speech');return;}
   this.emit('result',{resultIndex:0,results:[Object.assign([{transcript:text,confidence:1}],{isFinal:true})]});
   this.finish();
  }catch{if(this.live){unload();this.fail('audio-capture');}}
 }
 fail(error){if(!this.live)return;this.emit('error',{error});this.finish();}
 abort(){if(this.live){if(this.status!=='listening')unload();this.finish();}}
 finish(){
  if(!this.live)return;this.live=false;this.status='idle';this.closeAudio();this.chunks=[];
  if(active===this){active=null;clearTimeout(eviction);eviction=setTimeout(()=>{if(!active)unload();},90000);}
  this.emit('end');
 }
}
function renderSettings(){
 const card=document.getElementById('mtTinyVoicePackage'),box=document.getElementById('mtVoicePackages');
 if(!card||!box||card.dataset.bound)return;card.dataset.bound='1';
 const status=card.querySelector('[data-tiny-status]'),download=card.querySelector('[data-tiny-download]'),del=card.querySelector('[data-tiny-remove]');
 const refresh=async()=>{const a=await available();status.textContent=({available:'Встановлено',downloadable:'Не встановлено',downloading:'Завантажується',unavailable:'Пристрій не підтримує'})[a];download.disabled=!!operation||a==='available'||a==='unavailable';del.disabled=!!operation||a!=='available';};
 const progress=card.querySelector('[data-tiny-progress]');
 download.onclick=async()=>{if(operation)return;if(navigator.onLine===false){progress.textContent='Для завантаження потрібен інтернет.';return;}progress.textContent='Завантаження…';const p=install((done,total,error)=>{progress.textContent=error||'Завантажено '+Math.round(done*100/total)+'%';});refresh();const ok=await p;if(ok)progress.textContent='TinyASR готовий. Можна користуватися голосом офлайн.';else if(progress.textContent==='Завантаження…')progress.textContent='Пакет не встановлено. Повторіть пізніше.';await refresh();};
 del.onclick=async()=>{if(await remove()){progress.textContent='Пакет видалено з цього пристрою.';await refresh();}};
 box.addEventListener('toggle',()=>{if(box.open)refresh();});if(box.open)refresh();
}
root.addEventListener('pagehide',()=>{operation?.abort();active?.abort();unload();});
document.addEventListener('visibilitychange',()=>{if(document.hidden){active?.abort();unload();}});
root.MTTinySpeech=Object.freeze({available,install,remove,renderSettings,Recognition,supported,bytes});
})(globalThis);
