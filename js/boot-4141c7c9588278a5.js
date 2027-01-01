// js/safe-error.js
(function(root){
  'use strict';
  const SECRET_KEYS=/^(authorization|password|token|api[-_]?key|maptiler(?:api)?key|tgbottoken|synchmacsecret|secret)$/i;
  function redactSecrets(value){
    return String(value??'')
      .replace(/(authorization\s*[:=]\s*)(?:bearer|basic)?\s*[^\s,;]+/gi,'$1[REDACTED]')
      .replace(/\b\d{6,12}:[A-Za-z0-9_-]{20,}\b/g,'[REDACTED]')
      .replace(/([?&](?:key|token|api_key)=)[^&\s]+/gi,'$1[REDACTED]')
      .replace(/((?:maptiler|hmac|secret|password|token|api[-_ ]?key|\bkey)["'\s]*[:=]["'\s]*)[^\s,&"'}]+/gi,'$1[REDACTED]');
  }
  function normalizeError(error){
    const name=String(error?.name||'Error'),message=redactSecrets(error?.message||error||'Unknown error'),code=redactSecrets(error?.code||'');
    const cancelled=name==='AbortError'||code==='ABORT_ERR'||/cancel(?:led|ed)|скасован/i.test(message);
    const validation=!cancelled&&(/validation|schema|unsafe|invalid|corrupt|bad_/i.test(`${name} ${code} ${message}`));
    const network=!cancelled&&!validation&&(/network|fetch|timeout|offline|http[_ -]?\d|failed to connect/i.test(`${name} ${code} ${message}`));
    return{name,code,message,category:cancelled?'cancelled':validation?'validation':network?'network':'unexpected',cancelled};
  }
  function safeSerialize(value){
    try{
      const seen=new WeakSet();
      return redactSecrets(JSON.stringify(value,(key,item)=>{
        if(SECRET_KEYS.test(key))return'[REDACTED]';
        if(item&&typeof item==='object'){if(seen.has(item))return'[Circular]';seen.add(item);}
        if(item instanceof Error)return normalizeError(item);
        return item;
      }));
    }catch(_error){return'{"error":"LOGGER_SERIALIZATION_FAILED"}';}
  }
  function userSafeMessage(error,fallback='Сталася помилка. Спробуйте ще раз.'){
    const normalized=error?.category?error:normalizeError(error);
    if(normalized.cancelled)return'';
    if(normalized.category==='network')return'Немає з’єднання або сервіс тимчасово недоступний.';
    if(normalized.category==='validation')return'Дані не пройшли безпечну перевірку.';
    return fallback;
  }
  /* Кільцевий буфер останніх реальних помилок (у пам'яті, нікуди не
     записується): дає діагностиці «що впало за останні хвилини» навіть якщо
     консоль закрилась. Однакові помилки в межах 2с не дублюються. */
  const RECENT_LIMIT=25;
  const recent=[];
  let lastSignature='';
  let lastSignatureAt=0;
  function reportError(error,context={}){
    const normalized=normalizeError(error),result={...normalized,scope:String(context.scope||'app'),userMessage:userSafeMessage(normalized,context.userMessage)};
    if(normalized.cancelled)return result;
    const signature=`${result.scope}|${normalized.name}|${normalized.message}`;
    const now=Date.now();
    if(signature!==lastSignature||now-lastSignatureAt>=2000){
      lastSignature=signature;lastSignatureAt=now;
      recent.push({ts:now,scope:result.scope,category:normalized.category,message:normalized.message});
      if(recent.length>RECENT_LIMIT)recent.shift();
    }
    try{root.console?.error?.(`[MT_ERROR] ${safeSerialize({scope:result.scope,error:normalized,details:context.details||null})}`);}catch(_loggerError){}
    return result;
  }
  function recentErrors(){return recent.slice();}
  /* Останній захисний шар: будь-яка необроблена реєкція/помилка вікна
     потрапляє в той самий канал (знеособлений, без промптів), замість того
     щоб тихо зникати. preventDefault НЕ викликаємо — браузер продовжує
     писати своє повідомлення в консоль. */
  function installGlobalHandlers(){
    if(!root||typeof root.addEventListener!=='function'||root.__mtGlobalErrorHandlersInstalled)return false;
    root.__mtGlobalErrorHandlersInstalled=true;
    root.addEventListener('unhandledrejection',event=>{
      const reason=event&&event.reason;
      const isShaped=reason&&typeof reason==='object'&&typeof reason.message==='string';
      reportError(isShaped?reason:new Error(String(reason&&reason.type||'Unhandled promise rejection')),{scope:'unhandled-rejection'});
    });
    root.addEventListener('error',event=>{
      const err=event&&event.error;
      const isShaped=err&&typeof err==='object'&&typeof err.message==='string';
      reportError(isShaped?err:new Error(String((event&&event.message)||'Window error')),{scope:'window-error'});
    });
    return true;
  }
  if(typeof root.addEventListener==='function')installGlobalHandlers();
  root.MTSafeError=Object.freeze({redactSecrets,normalizeError,safeSerialize,userSafeMessage,reportError,recentErrors,installGlobalHandlers});
})(typeof window!=='undefined'?window:globalThis);

;
// js/storage-registry.js
(function(root){
  'use strict';
  const entries=Object.freeze({
    settings:{key:'settings',owner:'settings-core',persistence:'persistent',secret:true},
    ticketViewMode:{key:'mtTicketViewModeV1',owner:'tickets-compact-view',persistence:'device-local-ui',secret:false},
    dispatcherOutbox:{key:'mtDispatcherReportOutboxV1',owner:'dispatcher-report-client',persistence:'device-local-report-metadata',secret:false},
    shifts:{key:'shifts',owner:'storage-orchestration',persistence:'persistent',secret:false},
    deletedTickets:{key:'deletedTickets',owner:'tickets-domain',persistence:'persistent',secret:false},
    naryadQueue:{key:'naryadQueue',owner:'storage-orchestration',persistence:'persistent',secret:false},
    ticketDraft:{key:'ticketDraft',owner:'ticket-editor-domain',persistence:'temporary',secret:true},
    dailyMasters:{key:'dailyMastersDefault',owner:'ticket-editor-domain',persistence:'daily',secret:false},
    pendingTickets:{key:'pendingTicketsFallback',owner:'ticket-state-storage',persistence:'emergency',secret:true},
    shiftIntent:{key:'mtPendingShiftDiffV1',owner:'storage-orchestration',persistence:'emergency',secret:false},
    pendingShifts:{key:'pendingShiftsFallback',owner:'storage-orchestration',persistence:'emergency',secret:false},
    diagnostics:{key:'mtSavedDiagnosticsV1',owner:'tools-domain',persistence:'persistent',secret:true},
    networkPoints:{key:'mtNetworkPointsV1',owner:'tools-domain',persistence:'persistent',secret:true},
    toolsDraft:{key:'mtToolsCalculatorDraftV1',owner:'tools-domain',persistence:'temporary',secret:true},
    offlineAreas:{key:'mtOfflineAreasV1',owner:'tools-domain',persistence:'persistent',secret:false},
    offlineLegacyBounds:{key:'mtOfflineAreaBoundsV1',owner:'tools-domain',persistence:'legacy-read',secret:false},
    offlineMeta:{key:'mtOfflineMapMetaV1',owner:'offline-map-storage',persistence:'persistent',secret:false},
    offlineDownload:{key:'mtOfflineMapDownloadV1',owner:'offline-map-storage',persistence:'persistent',secret:false},
    offlineMode:{key:'mtOfflineMapModeV1',owner:'offline-map-storage',persistence:'persistent',secret:false},
    mapTilerKey:{key:'mt-maptiler-key-v1',owner:'maptiler-local-config',persistence:'device-secret',secret:true},
    mapLayer:{key:'mt-map-layer-v1',owner:'maptiler-local-config',persistence:'persistent',secret:false},
    writerLease:{key:'mt-single-writer-lease-v1',owner:'single-writer-lock',persistence:'lease',secret:false},
    lockThrottle:{key:'appLockThrottleV1',owner:'security-lock',persistence:'security-state',secret:false},
    dailyBackupIndex:{key:'dailyBackupIndex',owner:'local-state-storage',persistence:'persistent',secret:false},
    externalBackupDate:{key:'externalDailyBackupDate',owner:'backup-system',persistence:'daily',secret:false},
    cleanupReminder:{key:'cleanupReminderMonth',owner:'storage-orchestration',persistence:'monthly',secret:false},
    telegramMonthly:{key:'tgMonthlyReportMonth',owner:'photo-telegram-domain',persistence:'monthly',secret:false},
    syncMigration:{key:'mtSyncV3ShiftsMigrated',owner:'app',persistence:'migration-marker',secret:false}
  });
  function safeJsonGet(storage,key,fallback,validate){
    try{const raw=storage?.getItem?.(key);if(raw===null||raw===undefined)return fallback;const value=JSON.parse(raw);return(!validate||validate(value))?value:fallback;}catch(_error){return fallback;}
  }
  // Blocked open requests cannot be cancelled. Close any late connection
  // and abort a delayed upgrade rather than reviving an abandoned init.
  root.mtOpenDatabase=function(name,version,upgrade,invalidate){
    return new Promise((resolve,reject)=>{
      const req=indexedDB.open(name,version);
      let settled=false;
      const timer=setTimeout(()=>fail(new Error('IDB_TIMEOUT')),8000);
      function fail(error){
        if(settled)return;
        settled=true;clearTimeout(timer);reject(error);
      }
      req.onblocked=()=>fail(new Error('IDB_BLOCKED'));
      req.onerror=()=>fail(req.error);
      req.onupgradeneeded=()=>{
        if(settled){req.transaction.abort();return;}
        upgrade(req.result);
      };
      req.onsuccess=()=>{
        const db=req.result;
        if(settled){db.close();return;}
        settled=true;clearTimeout(timer);
        db.onversionchange=()=>{db.close();invalidate?.(db);};
        db.onclose=()=>invalidate?.(db);
        resolve(db);
      };
    });
  };
  root.MTStorageRegistry=Object.freeze({entries,key:name=>entries[name]?.key||'',safeJsonGet});
})(typeof window!=='undefined'?window:globalThis);

;
// js/app-format-utils.js
/* Pure application formatting/parsing helpers. No DOM, storage or network. */
const UA_MONTHS = ['січня','лютого','березня','квітня','травня','червня','липня','серпня','вересня','жовтня','листопада','грудня'];
function formatUaDate(d){ return `${d.getDate()} ${UA_MONTHS[d.getMonth()]} ${d.getFullYear()} р.`; }

/* Позначка «пароль є, але він лише на пристрої майстра» для стовпця нотаток.
   Підрядково сумісна: старі рядки з відкритим паролем досі парсяться, а
   маркер перетворюється на порожній пароль + ознаку passwordLocalOnly. */
const MT_PASSWORD_LOCAL_MARKER = '@local-only';
function parseBackupNote(note){
  const result={geoLink:'',masterNote:'',login:'',password:'',fullData:null};
  if(!note)return result;
  const lines=String(note).replace(/\r\n?/g,'\n').split('\n');
  const serviceSection=/^(?:Геолокація|Логін|Пароль|ПовніДаніJSON):/;
  for(let index=0;index<lines.length;index++){
    const line=lines[index];
    const master=line.match(/^Приватна примітка майстра:\s*(.*)$/);
    if(master){
      const value=[master[1]];
      while(index+1<lines.length&&!serviceSection.test(lines[index+1])) value.push(lines[++index]);
      result.masterNote=value.join('\n').trim();
      continue;
    }
    const fields=[['geoLink',/^Геолокація:\s*(.+)$/],['login',/^Логін:\s*(.+)$/],['password',/^Пароль:\s*(.+)$/]];
    let matched=false;
    for(const [key,re] of fields){const match=line.match(re);if(match){result[key]=match[1].trim();matched=true;break;}}
    if(matched)continue;
    const full=line.match(/^ПовніДаніJSON:\s*(.+)$/);if(full){try{result.fullData=JSON.parse(full[1].trim());}catch(_e){}}
  }
  // Маркер «пароль лише на пристрої» — не є паролем: поле лишаємо порожнім,
  // щоб жоден шлях злиття не записав '@local-only' у реальний пароль заявки.
  if(result.password===MT_PASSWORD_LOCAL_MARKER){ result.password=''; result.passwordLocalOnly=true; }
  return result;
}

;
// js/phone-utils.js
/*
 * Чисті утиліти українських телефонних номерів.
 *
 * Це класичний script, а не ES-модуль: глобальні імена збережені для
 * зворотної сумісності з app.js. Тут немає DOM, storage, мережі або
 * змінюваного стану застосунку.
 */

const UA_PHONE_REGEX = /(^|[^\d])((?:\+?38)?[\s(\-]*0\d{2}[\s)\-]*\d{3}[\s\-]*\d{2}[\s\-]*\d{2})(?!\d)/g;

function phoneMatches(text){
  const found=[];
  String(text||'').replace(UA_PHONE_REGEX,(_whole,_prefix,phone)=>{found.push(phone);return _whole;});
  return found;
}

function extractPhoneFromText(text){
  const matches = phoneMatches(text);
  return matches.length ? matches[0] : null;
}

function phoneDigitsToMask(raw){
  let digits = String(raw||'').replace(/\D/g,'');
  if(digits.startsWith('380') && digits.length>=12) digits = '0' + digits.slice(3);
  else if(digits.startsWith('80') && digits.length>=11) digits = '0' + digits.slice(2);
  digits = digits.slice(0,10);
  let out = '';
  if(digits.length>0) out = '(' + digits.substring(0,3);
  if(digits.length>=3) out += ')';
  if(digits.length>3) out += digits.substring(3,6);
  if(digits.length>6) out += '-' + digits.substring(6,8);
  if(digits.length>8) out += '-' + digits.substring(8,10);
  return out;
}

function normalizePhoneKey(raw){
  if(!raw) return '';
  const digits = String(raw).replace(/\D/g,'');
  if(!digits) return '';
  return digits.slice(-9);
}

function extractPhoneCandidatesFromText(text){
  const raw = String(text||'');
  const found = phoneMatches(raw);
  const keys = found.map(normalizePhoneKey).filter(Boolean);
  return [...new Set(keys)];
}

;
// js/data-utils.js
/*
 * Чисті функції нормалізації, парсингу та перетворення даних.
 *
 * Це класичний script, а не ES-модуль: глобальні імена збережені для
 * зворотної сумісності з app.js. Тут немає DOM, storage, мережі або
 * змінюваного стану застосунку.
 */

function catalogTagFor(label){ return String(label||'').trim().toLowerCase(); }

const ADDRESS_STOPWORDS = new Set(['м','місто','город','вул','вулиця','ул','улица','буд','будинок','дом','кв','квартира','б','просп','проспект','с','село','селище','смт']);

function extractAddressTokens(text){
  return String(text||'')
    .toLowerCase()
    .replace(/[.,№\/]/g,' ')
    .split(/\s+/)
    .filter(tok => tok && tok.length>1 && !ADDRESS_STOPWORDS.has(tok));
}

function ticketApartmentKey(t){ return (t.apartment||'').trim() || '(без кв.)'; }

function isoToDdmmyyyy(dateStr){
  const s = String(dateStr);
  if(s.includes('.')) return s;
  const parts = s.split('-');
  if(parts.length<3) return s;
  return `${parts[2]}.${parts[1]}.${parts[0]}`;
}

function parseCredentials(raw){
  const lines = String(raw||'').split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
  if(lines.length >= 2) return {login: lines[0], password: lines[1]};
  if(lines.length === 1){
    const parts = lines[0].split(/\s+/).filter(Boolean);
    if(parts.length >= 2) return {login: parts[0], password: parts[1]};
    return {login: parts[0]||'', password: ''};
  }
  return {login:'', password:''};
}

function parseMapsLink(text){
  if(!text) return null;
  if(typeof MTToolsCore!=='undefined'&&MTToolsCore.parseCoordinates)return MTToolsCore.parseCoordinates(text);
  return null;
}

function isGoogleMapsShortLink(text){
  try{
    const url = new URL(String(text||'').trim());
    return url.protocol === 'https:' && url.hostname.toLowerCase() === 'maps.app.goo.gl';
  }catch(_e){
    return false;
  }
}

function prepareGeoInput(text){
  const raw = String(text||'').trim();
  const parsed = parseMapsLink(raw);
  const coords = parsed ? {lat:Number(parsed.lat),lng:Number(parsed.lng)} : null;
  return {
    raw,
    coords,
    link: coords ? `https://www.google.com/maps?q=${coords.lat},${coords.lng}` : raw,
    needsPicker: !!raw && !coords
  };
}

function ticketSortKey(t){
  const raw=String(t.date??'').trim();
  const legacy=/^(\d{1,2})\s*[.\/]\s*(\d{1,2})\s*[.\/]\s*(\d{4})$/.exec(raw);
  const d=parseDateStrict(legacy?legacy[1].padStart(2,'0')+'.'+legacy[2].padStart(2,'0')+'.'+legacy[3]:raw);
  const m = String(t.time||'').match(/^(\d{1,2}):(\d{2})/);
  const minutes = m ? (Number(m[1])*60 + Number(m[2])) : 0;
  return Number.isFinite(d.getTime())?d.getTime() + minutes*60000:-9e15;
}

;
// js/map-marker-renderer.js
/* Canonical network/home marker geometry shared by Settings, MapLibre and Leaflet. */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  root.MTMapMarkerRenderer=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const CATEGORIES={
    private:{label:'Приватний будинок',icon:'🏠',color:'#3aa76d',className:'private'},
    apartment:{label:'Багатоквартирний будинок',icon:'🏢',color:'#5666d8',className:'apartment'},
    FOB:{label:'FOB',icon:'📦',color:'#e1922c',className:'fob'},
    'Муфта':{label:'Муфта',icon:'🔗',color:'#a368dc',className:'splice'},
    'Вузол':{label:'Вузол',icon:'📡',color:'#d94a4a',className:'node'},
    'Інше':{label:'Інше',icon:'📍',color:'#59636d',className:'other'},
    gps:{label:'Моє місцезнаходження',icon:'◎',color:'#2a8cff',className:'gps'}
  };
  const SHAPES=['drop','pin','badge','contrast'],SIZES={small:42,medium:48,large:56},GPS_SIZES={small:32,medium:40,large:48};
  const category=value=>CATEGORIES[value]?value:'Інше';
  function preference(value={},legacyPreset='classic'){
    const shape=SHAPES.includes(value?.shape)?value.shape:(legacyPreset==='contrast'?'contrast':'drop');
    const legacySize=legacyPreset==='compact'?'small':legacyPreset==='large'?'large':'medium';
    return{shape,size:SIZES[value?.size]?value.size:legacySize};
  }
  function descriptor(categoryValue,value={},legacyPreset='classic'){
    const key=category(categoryValue),selected=preference(value,legacyPreset),width=(key==='gps'?GPS_SIZES:SIZES)[selected.size];
    return{category:key,...CATEGORIES[key],...selected,width,height:Math.round(width*58/48),pixelRatio:2,id:`mt-object-${key}-${selected.shape}-${selected.size}`};
  }
  function baseImageData(categoryValue,shape='drop',scale=4){
    const width=48*scale,height=58*scale,data=new Uint8ClampedArray(width*height*4),color=CATEGORIES[category(categoryValue)].color;
    const rgb=[1,3,5].map(offset=>parseInt(color.slice(offset,offset+2),16));
    const paint=(x,y,value=[255,255,255])=>{if(x<0||x>=width||y<0||y>=height)return;const at=(y*width+x)*4;data[at]=value[0];data[at+1]=value[1];data[at+2]=value[2];data[at+3]=255;};
    const mask=(pixelX,pixelY,inner=false)=>{const x=pixelX/scale,y=pixelY/scale,inset=inner?5.3:0,radius=inner?(shape==='contrast'?13.4:15.5):21.4;if(shape==='badge')return(x-24)**2+(y-24)**2<=radius**2;if(shape==='contrast'){const diamond=Math.abs(x-24)+Math.abs(y-21)<=radius+5,tail=y>=25+inset/2&&y<=53-inset&&Math.abs(x-24)<=(53-y)*(inner?.28:.48);return diamond||tail;}const circle=(x-24)**2+(y-21.5)**2<=radius**2,tailEnd=shape==='pin'?55:56,tailStart=shape==='pin'?25:27,ratio=shape==='pin'?(inner?.28:.48):(inner?.43:.58);return circle||(y>=tailStart+inset/3&&y<=tailEnd-inset&&Math.abs(x-24)<=(tailEnd-y)*ratio);};
    for(let y=0;y<height;y++)for(let x=0;x<width;x++)if(mask(x+.5,y+.5,false))paint(x,y);
    for(let y=0;y<height;y++)for(let x=0;x<width;x++)if(mask(x+.5,y+.5,true))paint(x,y,rgb);
    const line=(x1,y1,x2,y2,thickness=1.35)=>{x1*=scale;y1*=scale;x2*=scale;y2*=scale;const steps=Math.max(Math.abs(x2-x1),Math.abs(y2-y1));for(let step=0;step<=steps;step++){const x=Math.round(x1+(x2-x1)*step/steps),y=Math.round(y1+(y2-y1)*step/steps),radius=Math.max(1,Math.round(thickness*scale));for(let dy=-radius;dy<=radius;dy++)for(let dx=-radius;dx<=radius;dx++)if(dx*dx+dy*dy<=radius*radius)paint(x+dx,y+dy);}};
    const dot=(x,y)=>{for(let sy=0;sy<scale;sy++)for(let sx=0;sx<scale;sx++)paint(x*scale+sx,y*scale+sy);};
    const key=category(categoryValue);
    if(key==='private'){line(14,23,24,14);line(24,14,34,23);line(17,22,17,32);line(31,22,31,32);line(17,32,31,32);}
    else if(key==='apartment'){line(17,14,31,14);line(17,14,17,32);line(31,14,31,32);line(17,32,31,32);for(const y of [19,24,29])for(const x of [21,27]){line(x,y,x+1,y,.7);}}
    else if(key==='FOB'){line(15,17,33,17);line(15,17,15,31);line(33,17,33,31);line(15,31,33,31);line(15,23,33,23,1);}
    else if(key==='Муфта'){line(15,24,33,24,1);for(let y=17;y<=31;y++)for(let x=12;x<=36;x++){const left=(x-17)**2+(y-24)**2,right=(x-31)**2+(y-24)**2;if((left>=25&&left<=43)||(right>=25&&right<=43))dot(x,y);}}
    else if(key==='Вузол'){for(let y=20;y<=28;y++)for(let x=20;x<=28;x++)if((x-24)**2+(y-24)**2<=12)dot(x,y);line(24,24,14,14,1);line(24,24,34,14,1);line(24,24,14,34,1);line(24,24,34,34,1);}
    else if(key==='gps'){for(let y=14;y<=34;y++)for(let x=14;x<=34;x++){const radius=(x-24)**2+(y-24)**2;if(radius>=70&&radius<=105)dot(x,y);}line(24,17,24,31,1);line(17,24,31,24,1);}
    else{line(24,14,24,27,1.5);for(let y=31;y<=34;y++)for(let x=22;x<=26;x++)dot(x,y);}
    return{width,height,data};
  }
  function imageData(categoryValue,value={},legacyPreset='classic'){
    const d=descriptor(categoryValue,value,legacyPreset),base=baseImageData(d.category,d.shape),sampleX=base.width/d.width,sampleY=base.height/d.height;
    const data=new Uint8ClampedArray(d.width*d.height*4);
    for(let y=0;y<d.height;y++)for(let x=0;x<d.width;x++){const x0=Math.floor(x*sampleX),x1=Math.min(base.width,Math.ceil((x+1)*sampleX)),y0=Math.floor(y*sampleY),y1=Math.min(base.height,Math.ceil((y+1)*sampleY));let alpha=0,red=0,green=0,blue=0,count=0;for(let sy=y0;sy<y1;sy++)for(let sx=x0;sx<x1;sx++){const at=(sy*base.width+sx)*4,a=base.data[at+3];alpha+=a;red+=base.data[at]*a;green+=base.data[at+1]*a;blue+=base.data[at+2]*a;count++;}const target=(y*d.width+x)*4;if(alpha){data[target]=Math.round(red/alpha);data[target+1]=Math.round(green/alpha);data[target+2]=Math.round(blue/alpha);}data[target+3]=Math.round(alpha/count);}
    return{width:d.width,height:d.height,data,descriptor:d};
  }
  // Share only the encoded pixels. Leaflet markers retain independent state.
  const pngByDocument=new WeakMap();
  function dataUrl(categoryValue,value={},legacyPreset='classic',doc=globalThis.document){
    if(!doc?.createElement)return'';
    const root=doc.documentElement;
    const key=JSON.stringify([descriptor(categoryValue,value,legacyPreset),
      root?.dataset?.theme,root?.dataset?.holiday,doc.defaultView?.devicePixelRatio||1,4]);
    let cache=pngByDocument.get(doc);
    if(!cache){cache=new Map();pngByDocument.set(doc,cache);}
    if(cache.has(key))return cache.get(key);
    const image=imageData(categoryValue,value,legacyPreset),canvas=doc.createElement('canvas');canvas.width=image.width;canvas.height=image.height;const context=canvas.getContext('2d');if(!context)return'';const pixels=context.createImageData(image.width,image.height);pixels.data.set(image.data);context.putImageData(pixels,0,0);const png=canvas.toDataURL('image/png');
    if(png&&png!=='data:,'){
      if(cache.size>=96)cache.delete(cache.keys().next().value);
      cache.set(key,png);
    }
    return png;
  }
  return{CATEGORIES,SHAPES,SIZES,GPS_SIZES,preference,descriptor,imageData,dataUrl};
});

;
// js/address-suggestions.js
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.MTAddressSuggestions=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const text=value=>String(value??'').trim(),key=value=>text(value).toLocaleLowerCase('uk').replace(/[’‘ʼ]/g,"'").replace(/[–—‑]/g,'-').replace(/\s+/g,' ');
  const unique=values=>{const found=new Map();values.forEach(value=>{const id=key(value);if(id&&!found.has(id))found.set(id,text(value));});return[...found.values()];};
  const matches=(values,query,limit=40)=>{const needle=key(query),list=unique(values);if(!needle)return list.slice(0,limit);return list.filter(value=>key(value).startsWith(needle)).concat(list.filter(value=>!key(value).startsWith(needle)&&key(value).includes(needle))).slice(0,limit);};
  function cities(settings={},tickets=[],query=''){return matches([...(Array.isArray(settings.cities)?settings.cities:[]),...(Array.isArray(tickets)?tickets.map(ticket=>ticket?.city):[])],query);}
  function streets(settings={},tickets=[],city='',query='',limit=40){const cityKey=key(city);if(!cityKey)return[];const configured=Object.entries(settings.streets||{}).filter(([name])=>key(name)===cityKey).flatMap(([,values])=>Array.isArray(values)?values:[]),used=(Array.isArray(tickets)?tickets:[]).filter(ticket=>key(ticket?.city)===cityKey).map(ticket=>ticket?.street);return matches([...configured,...used],query,limit);}
  function streetAfterCitySelection(settings={},tickets=[],city='',currentStreet=''){const current=text(currentStreet);if(!current)return'';return streets(settings,tickets,city,'',Infinity).some(value=>key(value)===key(current))?current:'';}
  return{cities,streets,matches,streetAfterCitySelection};
});

;
// js/ticket-time-utils.js
/* Ticket identity is never a clock: shared safe ordering/dedup helpers. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;root.MTTicketTime=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const MIN_TIME=Date.UTC(2000,0,1),IMPORTANT=['photos','photo','masterNote','diagnosticHistory','geoLat','geoLng','geoLink','signal','equipment','cables','presetWorks','additionalWork','macAddress','login','password','clientName','phone','abonentNote','extraPhones','note','otherNote','networkPointIds','nodeWorkPointId','nodeWorkLabel'];
  const validTime=(value,now)=>Number.isFinite(value)&&value>=MIN_TIME&&value<=now+86400000;
  function ticketCreatedAtMs(ticket,now=Date.now()){
    const explicit=Number(ticket?.createdAtMs);if(validTime(explicit,now))return explicit;
    const parsed=Date.parse(String(ticket?.createdAt||''));if(validTime(parsed,now))return parsed;
    const legacy=Number(ticket?.id);return validTime(legacy,now)?legacy:null;
  }
  const normalized=value=>String(value||'').trim().toLocaleLowerCase('uk-UA');
  function isRecentDuplicateCandidate(ticket,{city,address,now=Date.now(),windowMs=10800000}={}){const created=ticketCreatedAtMs(ticket,now);return created!==null&&now>=created&&now-created<windowMs&&normalized(ticket?.city)===normalized(city)&&normalized(ticket?.address)===normalized(address);}
  const stable=value=>{if(Array.isArray(value))return value.map(stable);if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(key=>[key,stable(value[key])]));return value;};
  function tokens(ticket){const result=[];IMPORTANT.forEach(key=>{const value=ticket?.[key];if(value===null||value===undefined||value===''||(Array.isArray(value)&&!value.length))return;result.push(`${key}:${JSON.stringify(stable(value))}`);});return new Set(result);}
  const contains=(left,right)=>[...right].every(value=>left.has(value));
  function chooseDuplicate(left,right,now=Date.now()){
    // Unknown business fields must fail closed, including future measurement formats.
    const business=t=>stable(Object.fromEntries(Object.entries(t).filter(([k])=>
      !['id','createdAt','createdAtMs','synced','syncAction',...IMPORTANT].includes(k))));
    if(JSON.stringify(business(left))!==JSON.stringify(business(right)))return {keep:null,remove:null,ambiguous:true};
    // Distinct crews and financial details can produce identical printed text.
    for(const key of ['sum','payment','cashAmount','cardAmount','itemPayments','type','city','street','house','apartment','address','contractNumber','tariff','baseCallFee','callFee','rawSum','tags','onuAccountingVersion','macHistory','connectMasters','contractNumberMastersKey']){
      if(JSON.stringify(stable(left[key]))!==JSON.stringify(stable(right[key])))return {keep:null,remove:null,ambiguous:true};
    }
    const leftTime=ticketCreatedAtMs(left,now),rightTime=ticketCreatedAtMs(right,now),leftTokens=tokens(left),rightTokens=tokens(right);
    if(leftTime!==null&&rightTime!==null&&leftTime!==rightTime){const older=leftTime<rightTime?left:right,newer=older===left?right:left,olderTokens=older===left?leftTokens:rightTokens,newerTokens=older===left?rightTokens:leftTokens;return contains(olderTokens,newerTokens)?{keep:older,remove:newer,ambiguous:false}:{keep:null,remove:null,ambiguous:true};}
    if(contains(leftTokens,rightTokens)&&!contains(rightTokens,leftTokens))return{keep:left,remove:right,ambiguous:false};
    if(contains(rightTokens,leftTokens)&&!contains(leftTokens,rightTokens))return{keep:right,remove:left,ambiguous:false};
    if(contains(leftTokens,rightTokens)&&contains(rightTokens,leftTokens)){const ordered=[left,right].sort((a,b)=>String(a?.id||'').localeCompare(String(b?.id||'')));return{keep:ordered[0],remove:ordered[1],ambiguous:false};}
    return{keep:null,remove:null,ambiguous:true};
  }
  function deduplicateTickets(items=[],now=Date.now()){
    const seen=new Map(),removed=new Set();let ambiguousCount=0;
    const counts=new Map();
    for(const row of items){const id=String(row?.id??'').trim();counts.set(id,(counts.get(id)||0)+1);}
    items.forEach(ticket=>{
      const id=String(ticket?.id??'').trim();
      if(!id||counts.get(id)!==1||!ticket.date||!ticket.time||!String(ticket.content||'').trim()){ambiguousCount++;return;}
      const key=`${ticket?.date||''}|${ticket?.time||''}|${ticket?.content||''}`,existing=seen.get(key);if(!existing){seen.set(key,ticket);return;}const choice=chooseDuplicate(existing,ticket,now);if(choice.ambiguous){ambiguousCount++;return;}removed.add(String(choice.remove.id));seen.set(key,choice.keep);});
    return{tickets:items.filter(ticket=>!removed.has(String(ticket?.id))),removedIds:[...removed],ambiguousCount};
  }
  return{ticketCreatedAtMs,isRecentDuplicateCandidate,chooseDuplicate,deduplicateTickets};
});

;
// js/settings-core.js
/* Settings defaults, migration and persistence. Loaded before app state. */
const DEFAULT_SCRIPT_URL = ''; // якщо settings.scriptUrl порожній — синхронізація вимкнена
const DEFAULT_TAGS = ['ремонт','монтаж','діагностика','підключення','перенесення','аварія'];
const DEFAULT_COWORKERS = ['Сам'];
const MAP_MARKER_CATEGORIES = Object.keys(globalThis.MTMapMarkerRenderer?.CATEGORIES||{private:1,apartment:1,FOB:1,'Муфта':1,'Вузол':1,'Інше':1});
const MAP_MARKER_SHAPES = globalThis.MTMapMarkerRenderer?.SHAPES||['drop','pin','badge','contrast'];
const MAP_MARKER_SIZES = Object.keys(globalThis.MTMapMarkerRenderer?.SIZES||{small:1,medium:1,large:1});
function normalizeMapMarkerPreferences(value,legacyPreset='classic'){
  const source=value&&typeof value==='object'?value:{};
  return Object.fromEntries(MAP_MARKER_CATEGORIES.map(category=>{
    const item=source[category]&&typeof source[category]==='object'?source[category]:{};
    const selected=globalThis.MTMapMarkerRenderer?.preference?.(item,legacyPreset);
    return[category,selected||{shape:MAP_MARKER_SHAPES.includes(item.shape)?item.shape:(legacyPreset==='contrast'?'contrast':'drop'),size:MAP_MARKER_SIZES.includes(item.size)?item.size:(legacyPreset==='compact'?'small':legacyPreset==='large'?'large':'medium')}];
  }));
}
const DEFAULT_MASTERS = [
  {name:'Женя', letter:'G'},
  {name:'Артем', letter:'V'},
  {name:'Петя', letter:'V'},
  {name:'Паша', letter:'K'}
];
const DEFAULT_MATERIALS = [
  {id:'onu',       label:'ONU',        price:800},
  {id:'router',    label:'Роутер',     price:600},
  {id:'ups',       label:'ДБЖ',        price:900},
  {id:'androidtv', label:'Android TV', price:1500},
];
const DEFAULT_WORK_TYPES = [
  {id:'router_setup',  label:'Налаштування роутера',        price:50},
  {id:'smarttv_setup', label:'Налаштування Smart TV',       price:50},
  {id:'megogo',         label:'Підключення MEGOGO',          price:50},
  {id:'optic_splice',   label:'Пайка оптичного кабелю',      price:100},
  {id:'rj45_redo',      label:'Переобжати конектор RJ-45',   price:50},
  {id:'urgent_call',    label:'Терміновий виклик',           price:400},
  {id:'camera_install', label:'Встановлення камери нагляду', price:1000},
  {id:'power_supply',   label:'Блок живлення оптичного термінала', price:250},
];
// EQUIPMENT_CONFIG тепер береться з settings.materials (редагується в Налаштуваннях)
function getEquipmentConfig(){ return (settings && settings.materials) ? settings.materials : DEFAULT_MATERIALS; }
function getWorkTypesConfig(){ return (settings && settings.workTypes) ? settings.workTypes : DEFAULT_WORK_TYPES; }

// NEW: назва тегу для матеріалу/роботи з переліку — той самий текст, що й у
// назві матеріалу/роботи, лише в нижньому регістрі (щоб виглядало як інші
// теги на кшталт 'ремонт', 'монтаж').
// NEW: додає в список тегів (Налаштування → Теги) тег для КОЖНОГО матеріалу й
// роботи з переліку, якщо такого тегу там ще нема. Викликається при
// завантаженні налаштувань і при доданні нового матеріалу/роботи — щоб теги
// завжди були в наявності, навіть якщо майстер ще жодного разу не відмічав
// цей матеріал/роботу в заявці.
function ensureCatalogTags(){
  let changed = false;
  [...getEquipmentConfig(), ...getWorkTypesConfig()].forEach(item=>{
    const tag = catalogTagFor(item.label);
    if(tag && !settings.tags.includes(tag)){ settings.tags.push(tag); changed = true; }
  });
  return changed;
}
// NEW: коли майстер відмічає/знімає позначку з матеріалу чи роботи в
// калькуляторі — відповідний тег автоматично вмикається/вимикається теж
// (наприклад, поставили галочку "Роутер" — тег "роутер" теж стає активним).
function syncCatalogTagState(label, checked){
  const tag = catalogTagFor(label);
  if(!tag) return;
  if(checked){
    if(!settings.tags.includes(tag)){ settings.tags.push(tag); saveSettings(); }
    if(!calcState.tags.includes(tag)) calcState.tags.push(tag);
  } else {
    const i = calcState.tags.indexOf(tag);
    if(i>-1) calcState.tags.splice(i,1);
  }
  // NEW: як і для прямого кліку по чипу тегу — намагаємось лише перемкнути
  // клас на вже наявній кнопці, а не перебудовувати весь innerHTML (це
  // скидало фокус і підкидало скрол сторінки вгору при кожній галочці
  // обладнання/роботи з автотегом). Повний перерендер лишається лише на
  // випадок, коли тег геть новий і кнопки для нього ще нема в DOM.
  const chip = Array.from(document.querySelectorAll('#calcTagChips [data-calctag]')).find(el=>el.dataset.calctag===tag);
  if(chip){
    chip.classList.toggle('active', calcState.tags.includes(tag));
    const summary = document.getElementById('tagsSummary');
    if(summary) summary.textContent = calcState.tags.length ? `— обрано: ${calcState.tags.length}` : '';
  } else {
    renderCalcTagChips();
  }
}

const DEFAULT_CABLE_TYPES = [
  {id:'utp',   label:'UTP',    pricePerMeter:7},
  {id:'optic', label:'Оптика', pricePerMeter:9},
];
// CABLE_TYPES_CONFIG тепер береться з settings.cableTypes (редагується в Налаштуваннях) —
// можна додати свій тип кабелю (наприклад, вуличний), а не лише UTP/Оптику
function getCableTypesConfig(){ return (settings && settings.cableTypes && settings.cableTypes.length) ? settings.cableTypes : DEFAULT_CABLE_TYPES; }

const SYNC_V66_SETTINGS_MIGRATION_VERSION = 1;

function sanitizeLegacySyncEndpoint(value){
  const raw = String(value || '').trim();
  if(!raw) return '';
  try{
    const url = new URL(raw);
    ['secret','syncSecret','syncHmacSecret','dispatcherHmacSecret'].forEach(key=>url.searchParams.delete(key));
    url.hash = '';
    return url.toString();
  }catch(e){
    return raw;
  }
}

function isReadyV66SyncEndpoint(value){
  try{
    const url = new URL(String(value || '').trim());
    return url.protocol === 'https:' && !url.search && !url.hash;
  }catch(e){
    return false;
  }
}

function migrateSyncSettingsV66(source, merged, nowIso){
  const original = source && typeof source === 'object' ? source : {};
  const target = merged && typeof merged === 'object' ? merged : {};
  const previous = target.syncV66Migration;
  const validPrevious = previous && typeof previous === 'object' &&
    Number(previous.version) === SYNC_V66_SETTINGS_MIGRATION_VERSION;

  const marker = validPrevious ? Object.assign({}, previous) : {
    version: SYNC_V66_SETTINGS_MIGRATION_VERSION,
    status: 'pending',
    legacyTicketEndpoint: sanitizeLegacySyncEndpoint(original.scriptUrl),
    legacyShiftsEndpoint: sanitizeLegacySyncEndpoint(original.shiftsScriptUrl),
    legacySecretWasPresent: !!String(original.syncSecret || ''),
    detectedAt: nowIso || new Date().toISOString(),
    completedAt: '',
    canonicalEndpoint: ''
  };

  // Keep both legacy endpoints for an explicit rollback, but remove secret
  // query parameters. Runtime v66 still has exactly one owner and uses only
  // scriptUrl; shiftsScriptUrl is compatibility evidence, not a transport.
  target.scriptUrl = sanitizeLegacySyncEndpoint(target.scriptUrl);
  target.shiftsScriptUrl = sanitizeLegacySyncEndpoint(target.shiftsScriptUrl);
  delete target.syncSecret;

  // Presence of the new HMAC value is the one-way cutover signal that cannot
  // exist in the legacy settings. Do not rewrite either endpoint automatically.
  if(marker.status !== 'complete' &&
    String(target.syncHmacSecret || '').length >= 32 &&
    isReadyV66SyncEndpoint(target.scriptUrl)){
    marker.status = 'complete';
    marker.canonicalEndpoint = target.scriptUrl;
    marker.completedAt = nowIso || new Date().toISOString();
  }

  target.syncV66Migration = marker;
  return target;
}

function mtCardUrl(value){
  if(value!==undefined && !/^https:\/\/on-b6a966\.netlify\.app\/?$/.test(value))return value;
  try{
    const url=new URL('lnet-card.html',document.baseURI);
    if(url.protocol==='https:')return url.href;
  }catch(_){}
  return value||'';
}

function loadSettings(){
  const s = loadJSON('settings', null);
  const base = {hourlyRate:150, tags:[...DEFAULT_TAGS], coworkers:[...DEFAULT_COWORKERS], cities:[], streets:{}, theme:'dark', winterThemeEnabled:false, scriptUrl:DEFAULT_SCRIPT_URL, shiftsScriptUrl:'', materials: DEFAULT_MATERIALS.map(m=>({...m})), workTypes: DEFAULT_WORK_TYPES.map(m=>({...m})), cableTypes: DEFAULT_CABLE_TYPES.map(c=>({...c})), defaultConnectFee:500, defaultRepairCallFee:300, freeRepairCallThreshold:800, defaultTariff:250, syncHmacSecret:'', dispatcherHmacSecret:'', syncResponseMode:'opaque', vizitkaUrl:mtCardUrl(), dogovorUrl:'', masters: DEFAULT_MASTERS.map(m=>({...m})), tgBotToken:'', tgBackupChatId:'', tgDispatcherChatId:'', tgDispatchers:[{name:'',chatId:''},{name:'',chatId:''}], tgMyChatId:'', quickDialContacts:[], addressNodeLinks:[],
    // NEW: захист входу — пароль зберігається як SHA-256 хеш (не відкритим
    // текстом), відбиток пальця — через WebAuthn (credential id, сам ключ
    // керується браузером/ОС, у нас лежить лише посилання на нього)
    appLockEnabled:false, appLockPasswordHash:'', appLockBiometricEnabled:false, appLockCredentialId:'', mapMarkerPreset:'classic',mapMarkerPreferences:null,cableMeterHistory:[],cableMeterPendingHistory:[],homePassports:[],cableMeterVoiceLanguage:'ru-RU',cableMeterVoiceEngine:'tiny'};
  const merged = migrateSyncSettingsV66(s, s ? Object.assign(base, s) : base);
  merged.vizitkaUrl=mtCardUrl(merged.vizitkaUrl);
  merged.winterThemeEnabled=merged.winterThemeEnabled===true;
  if(!['ru-RU','uk-UA'].includes(merged.cableMeterVoiceLanguage))merged.cableMeterVoiceLanguage='ru-RU';
  if(!['tiny','vosk'].includes(merged.cableMeterVoiceEngine))merged.cableMeterVoiceEngine='tiny';
  if(!Object.prototype.hasOwnProperty.call(merged,'addressBook'))merged.addressBook=null;
  if(typeof merged.dispatcherReportEndpoint!=='string')merged.dispatcherReportEndpoint='';
  merged.dispatcherReportEnabled=merged.dispatcherReportEnabled===true;
  if(!['classic','large','compact','contrast'].includes(merged.mapMarkerPreset))merged.mapMarkerPreset='classic';
  merged.mapMarkerPreferences=normalizeMapMarkerPreferences(merged.mapMarkerPreferences,merged.mapMarkerPreset);
  // NEW: міграція зі старих окремих налаштувань utpPriceDefault/opticPriceDefault —
  // якщо вони колись були збережені, а нового списку cableTypes ще нема, переносимо ціни
  if(s && !s.cableTypes && (s.utpPriceDefault!==undefined || s.opticPriceDefault!==undefined)){
    merged.cableTypes = [
      {id:'utp',   label:'UTP',    pricePerMeter: Number(s.utpPriceDefault)||7},
      {id:'optic', label:'Оптика', pricePerMeter: Number(s.opticPriceDefault)||9},
    ];
  }
  // NEW: міграція зі старого одного поля tgDispatcherChatId (через кому) —
  // якщо нового іменованого списку tgDispatchers ще нема, розкладаємо в перші слоти
  if(s && !s.tgDispatchers && s.tgDispatcherChatId){
    const ids = s.tgDispatcherChatId.split(',').map(x=>x.trim()).filter(Boolean);
    merged.tgDispatchers = [
      {name:'Диспетчер 1', chatId: ids[0]||''},
      {name:'Диспетчер 2', chatId: ids[1]||''},
    ];
  }
  return merged;
}

function saveSettings(){
  if(typeof MTSingleWriterLock!=='undefined'&&!MTSingleWriterLock.warn()) return false;
  if(settings.addressBook&&typeof MTAddressBook!=='undefined'){
    // Corrupt identity data must not prevent boot or unrelated settings writes.
    // Preserve it verbatim for recovery; AddressBook mutations validate/fail closed.
    try{Object.assign(settings,MTAddressBook.projection(settings.addressBook));}catch(_addressBookError){}
  }
  settings = migrateSyncSettingsV66(settings, settings);
  /* Пункт 16 (аудит v91.27): tgBotToken і syncHmacSecret не потрапляють у
     localStorage plaintext. Поки vault синхронізований — записується копія
     без секретів, а справжні значення асинхронно шифруються в IndexedDB
     (js/settings-secrets-vault.js). Якщо vault недоступний — стара
     поведінка зберігається, щоб існуючий токен не втратився. */
  if(typeof mtSettingsSecretsPreparePersist!=='function' && (settings.syncHmacSecret||settings.tgBotToken||settings.aiBearerToken||settings.dispatcherHmacSecret))return false;
  const persisted = typeof mtSettingsSecretsPreparePersist==='function' ? mtSettingsSecretsPreparePersist(settings) : settings;
  try{
    localStorage.setItem('settings', JSON.stringify(persisted));
  }catch(error){
    if(typeof showToast==='function'){
      showToast('Налаштування не збережено. Не закривайте застосунок. Спробуйте зберегти зміни ще раз.');
    }
    // Existing callers must stop before showing success or closing their editor.
    throw error;
  }
}

;
// js/address-book.js
/* Stage 2A: local directory identity. No ticket mutations, transliteration or fuzzy merges. */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.MTAddressBook=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
  const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
  const key=s=>typeof s==='string'?s.normalize('NFC').trim().replace(/\s+/g,' ').toLowerCase():'';
  function name(value){
    if(typeof value!=='string'||!value.trim()||value.length>300||/[\x00-\x1f\x7f]/.test(value))throw new Error('Некоректна назва адреси');
    return value.trim();
  }
  function uuid(){
    if(globalThis.crypto?.randomUUID)return globalThis.crypto.randomUUID();
    if(!globalThis.crypto?.getRandomValues)throw new Error('Безпечний генератор UUID недоступний');
    const bytes=globalThis.crypto.getRandomValues(new Uint8Array(16));
    bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;
    const h=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
    return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`;
  }
  function aliases(values){
    if(!Array.isArray(values)||values.length>100)throw new Error('Некоректні aliases');
    return [...new Map(values.map(v=>{const n=name(v);return [key(n),n];})).values()];
  }
  function validate(book){
    if(!book||book.version!==1||!Array.isArray(book.cities)||!Array.isArray(book.streets)||book.cities.length+book.streets.length>50000)throw new Error('Непідтримуваний або пошкоджений AddressBook');
    const ids=new Set(),cities=new Set();
    for(const [kind,items] of [['cities',book.cities],['streets',book.streets]])for(const item of items){
      if(!item||typeof item.id!=='string'||!UUID.test(item.id)||ids.has(item.id)||typeof item.active!=='boolean')throw new Error('Некоректний або повторний UUID адреси');
      name(item.name);aliases(item.aliases);
      if(typeof item.createdAt!=='string'||typeof item.updatedAt!=='string'||!Number.isFinite(Date.parse(item.createdAt))||!Number.isFinite(Date.parse(item.updatedAt)))throw new Error('Некоректна дата адреси');
      if(kind==='streets'&&!cities.has(item.cityId))throw new Error('Вулиця без міста');
      ids.add(item.id);if(kind==='cities')cities.add(item.id);
    }
    return book;
  }
  function empty(){return {version:1,cities:[],streets:[]};}
  function copy(book){return JSON.parse(JSON.stringify(validate(book)));}
  function add(book,kind,value,cityId,options={}){
    validate(book);
    if(!['cities','streets'].includes(kind))throw new Error('Некоректний тип адреси');
    if(kind==='streets'&&!book.cities.some(c=>c.id===cityId&&c.active))throw new Error('Спершу оберіть активне місто');
    return insert(book,kind,value,cityId,options,new Set([...book.cities,...book.streets].map(i=>i.id)));
  }
  function insert(book,kind,value,cityId,options,ids){
    if(ids.size>=50000)throw new Error('Довідник завеликий');
    const id=(options.uuid||uuid)();
    if(typeof id!=='string'||!UUID.test(id)||ids.has(id))throw new Error('UUID collision');
    const now=options.now||new Date().toISOString();
    const item={id,name:name(value),aliases:[],active:true,createdAt:now,updatedAt:now};
    if(kind==='streets')item.cityId=cityId;
    book[kind].push(item);ids.add(id);return item;
  }
  function update(book,kind,id,patch,now=new Date().toISOString()){
    validate(book);
    const item=book[kind]?.find(i=>i.id===id);if(!item)throw new Error('Адресу не знайдено');
    // Only editable fields. Neither identity nor parent city can be overwritten.
    const next={...item,updatedAt:now};
    if(own(patch,'name'))next.name=name(patch.name);
    if(own(patch,'aliases'))next.aliases=aliases(patch.aliases);
    if(own(patch,'active')){if(typeof patch.active!=='boolean')throw new Error('Некоректний стан');next.active=patch.active;}
    Object.assign(item,next);return item;
  }
  function matches(items,value){const k=key(value);return k?items.filter(i=>key(i.name)===k||i.aliases.some(a=>key(a)===k)):[];}
  // Owned by the caller for a single immutable view of the directory.
  function indexedResolver(book){
    validate(book);
    const citiesByName=new Map(),byCity=new Map();
    function index(table,item){
      if(!item.active)return;
      for(const name of new Set([item.name,...item.aliases].map(key))){
        if(!table.has(name))table.set(name,[]);
        table.get(name).push(item);
      }
    }
    for(const c of book.cities){
      index(citiesByName,c);
      byCity.set(c.id,new Map());
    }
    for(const st of book.streets)index(byCity.get(st.cityId),st);
    return (city,street)=>{
    if(typeof city!=='string'||typeof street!=='string'||!key(city)||!key(street)||city.length>300||street.length>300||/[\x00-\x1f\x7f]/.test(city+street))return {status:'MALFORMED'};
    const cities=citiesByName.get(key(city))||[];
    if(cities.length>1)return {status:'AMBIGUOUS'};
    if(!cities.length)return {status:'NO_MATCH'};
    const streets=byCity.get(cities[0].id).get(key(street))||[];
    if(streets.length>1)return {status:'AMBIGUOUS'};
    if(!streets.length)return {status:'NO_MATCH'};
    return {status:key(cities[0].name)===key(city)&&key(streets[0].name)===key(street)?'EXACT':'ALIAS_EXACT',cityId:cities[0].id,streetId:streets[0].id};
    };
  }
  function resolve(book,city,street){
    validate(book);
    if(typeof city!=='string'||typeof street!=='string'||!key(city)||!key(street)||city.length>300||street.length>300||/[\x00-\x1f\x7f]/.test(city+street))return {status:'MALFORMED'};
    const cities=matches(book.cities.filter(c=>c.active),city);
    if(cities.length>1)return {status:'AMBIGUOUS'};
    if(!cities.length)return {status:'NO_MATCH'};
    const streets=matches(book.streets.filter(s=>s.active&&s.cityId===cities[0].id),street);
    if(streets.length>1)return {status:'AMBIGUOUS'};
    if(!streets.length)return {status:'NO_MATCH'};
    return {status:key(cities[0].name)===key(city)&&key(streets[0].name)===key(street)?'EXACT':'ALIAS_EXACT',cityId:cities[0].id,streetId:streets[0].id};
  }
  function remember(book,city,street,options){
    // Explicit legacy directory input only; archived/ambiguous matches are not resurrected.
    const n=name(city),found=matches(book.cities,n);
    if(found.length>1)return false;
    const c=found[0]||add(book,'cities',n,null,options);
    if(!c.active||!street)return false;
    name(street);
    if(!matches(book.streets.filter(s=>s.cityId===c.id),street).length)add(book,'streets',street,c.id,options);
    return true;
  }
  function fromLegacy(settings,options){
    const book=empty();return appendLegacy(book,settings,options);
  }
  function appendLegacy(book,settings,options={}){
    validate(book);
    const ids=new Set([...book.cities,...book.streets].map(i=>i.id));
    const byName=new Map();
    for(const city of book.cities){if(!byName.has(city.name))byName.set(city.name,[]);byName.get(city.name).push(city);}
    const streetNames=new Set(book.streets.map(s=>JSON.stringify([s.cityId,s.name])));
    const cities=Array.isArray(settings?.cities)?settings.cities:[];
    const streets=settings?.streets&&typeof settings.streets==='object'&&!Array.isArray(settings.streets)?settings.streets:{};
    // Preserve distinct legacy names, including case variants, as separate candidates.
    for(const value of [...cities,...Object.keys(streets)]){
      if(typeof value!=='string'||!value.trim())continue;
      const candidates=byName.get(value.trim())||[];
      if(candidates.length>1){
        // Fail import rather than lose incoming streets or assign them to the first UUID.
        if(own(streets,value)&&Array.isArray(streets[value])&&streets[value].length)throw new Error('Неоднозначне місто у legacy backup');
        continue;
      }
      let city=candidates[0];
      if(!city){city=insert(book,'cities',value,null,options,ids);byName.set(city.name,[city]);}
      if(!city.active||!own(streets,value)||!Array.isArray(streets[value]))continue;
      for(const street of streets[value])if(typeof street==='string'&&street.trim()){
        const k=JSON.stringify([city.id,street.trim()]);
        if(!streetNames.has(k)){insert(book,'streets',street,city.id,options,ids);streetNames.add(k);}
      }
    }
    return validate(book);
  }
  function projection(book){
    validate(book);const cities=[],streets=Object.create(null);
    const activeCities=new Map(book.cities.filter(c=>c.active).map(c=>[c.id,c.name]));
    const names=new Map();
    for(const city of book.cities.filter(c=>c.active)){
      if(!names.has(city.name)){cities.push(city.name);names.set(city.name,new Set());}
    }
    for(const street of book.streets)if(street.active&&activeCities.has(street.cityId))names.get(activeCities.get(street.cityId)).add(street.name);
    for(const [n,values] of names)streets[n]=[...values];
    return {cities,streets};
  }
  function importSettings(incoming,current){
    const book=current?.addressBook?copy(current.addressBook):fromLegacy(current||{});
    if(incoming?.addressBook!=null){
      const imported=copy(incoming.addressBook);
      // Explicit backup restore owns shared UUID metadata. Retain local-only identities.
      for(const kind of ['cities','streets']){
        const byId=new Map(book[kind].map(i=>[i.id,i]));
        for(const item of imported[kind]){
          const old=byId.get(item.id);
          if(old&&kind==='streets'&&old.cityId!==item.cityId)throw new Error('UUID вулиці має інше місто');
          byId.set(item.id,item);
        }
        book[kind]=[...byId.values()];
      }
    }else appendLegacy(book,incoming||{});
    validate(book);return {addressBook:book,...projection(book)};
  }
  function duplicateCandidates(book){
    validate(book);const groups=new Map();
    for(const [kind,items] of [['cities',book.cities],['streets',book.streets]])for(const item of items.filter(i=>i.active))for(const n of new Set([item.name,...item.aliases].map(key))){
      const k=JSON.stringify([kind,item.cityId||'',n]);
      if(!groups.has(k))groups.set(k,new Set());groups.get(k).add(item.id);
    }
    return [...groups.values()].filter(g=>g.size>1).map(g=>[...g]);
  }
  return {empty,validate,copy,add,update,resolve,indexedResolver,remember,fromLegacy,projection,importSettings,duplicateCandidates};
});

;
// js/address-book-link.js
/* Stage 2B: additive ticket → AddressBook links.
   A ticket gets cityId/streetId ONLY when its own text resolves to exactly one
   directory identity (EXACT or ALIAS_EXACT). Nothing else is ever written:
   the historical city/street/house/apartment text and ticket.id stay untouched.
   Ids the local directory does not know (another device's directory) are never
   judged, never rewritten and never deleted. */
(function(root,factory){
  const book = (typeof module==='object'&&module.exports)?require('./address-book'):(root&&root.MTAddressBook);
  const api = factory(book);
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.MTTicketAddressLink=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(AB){
  'use strict';
  const LINKABLE={EXACT:true,ALIAS_EXACT:true};
  const str=value=>typeof value==='string'?value:'';
  /* The SAME shape the Worker's projection accepts (mcp/src/gas/mappers.js ident):
   a directory id is a UUID or it is not an identity at all. */
  const ID_RE=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const shape=value=>typeof value==='string'&&ID_RE.test(value)?value:null;
  function has(book,kind,id){return !!(id&&book&&Array.isArray(book[kind])&&book[kind].some(item=>item&&item.id===id));}
  /* Resolution used for linking. Any non-unique outcome gives null ids. */
  function linkResolution(book,city,street){
    if(!AB||typeof AB.resolve!=='function'||!book)return {status:'MALFORMED',cityId:null,streetId:null};
    let resolved;
    try{resolved=AB.resolve(book,city,street);}
    catch(_error){return {status:'MALFORMED',cityId:null,streetId:null};}
    if(!resolved||!LINKABLE[resolved.status])return {status:(resolved&&resolved.status)||'MALFORMED',cityId:null,streetId:null};
    return {status:resolved.status,cityId:resolved.cityId,streetId:resolved.streetId};
  }
  /* none      — no ids at all (legacy row)
     partial   — only one of the two ids is present
     foreign   — ids unknown to THIS directory (another device): leave alone
     linked    — both ids known AND the ticket text still resolves to them
     stale     — both ids known but the text resolves elsewhere/nowhere */
  function linkState(book,ticket){
    const t=ticket||{};
    const hasCity=!!str(t.cityId),hasStreet=!!str(t.streetId);
    if(!hasCity&&!hasStreet)return 'none';
    const cityId=shape(str(t.cityId)),streetId=shape(str(t.streetId));
    if(!cityId||!streetId)return 'partial';
    if(!has(book,'cities',cityId)||!has(book,'streets',streetId))return 'foreign';
    const resolved=linkResolution(book,t.city,t.street);
    return (resolved.cityId===cityId&&resolved.streetId===streetId)?'linked':'stale';
  }
  /* Same normalization as the resolver: an address is "unchanged" when only
     case, whitespace or Unicode form differs. */
  const textKey=value=>str(value).normalize('NFC').replace(/\s+/g,' ').trim().toLowerCase();
  function sameAddressText(ticket,previous){
    return textKey(ticket.city)===textKey(previous.city)&&textKey(ticket.street)===textKey(previous.street);
  }
  /* Writes the unique resolution of the ticket text, if any. */
  function resolveInto(ticket,book){
    const resolved=linkResolution(book,ticket.city,ticket.street);
    if(!resolved.cityId||!resolved.streetId)return false;
    if(ticket.cityId===resolved.cityId&&ticket.streetId===resolved.streetId)return false;
    ticket.cityId=resolved.cityId;
    ticket.streetId=resolved.streetId;
    return true;
  }
  /* Sets or clears the link of ONE ticket. Returns true when the ticket changed.
     Never touches another field, never rewrites text, never links an ambiguous
     or unknown address.
     `previous` (optional) is the stored version of the same ticket before this
     edit. With it the link follows the ADDRESS, not the directory of the day:
       • city/street text unchanged → the stored pair stays, even after a rename
         without alias, an archive, or when the ids belong to another phone's
         directory (an unrelated edit must never lose identity);
       • city/street text changed → the old pair no longer describes this ticket;
         ids this directory cannot re-validate (foreign/partial) are dropped and
         the new text is resolved like a new ticket. */
  function applyToTicket(ticket,book,previous){
    if(!ticket||typeof ticket!=='object'||Array.isArray(ticket))return false;
    const state=linkState(book,ticket);
    const hasPrevious=!!(previous&&typeof previous==='object'&&!Array.isArray(previous));
    if(hasPrevious&&sameAddressText(ticket,previous))return state==='none'?resolveInto(ticket,book):false;
    if(hasPrevious&&(state==='foreign'||state==='partial')){
      delete ticket.cityId;
      delete ticket.streetId;
      resolveInto(ticket,book);
      return true;
    }
    /* linked — already consistent; foreign — another directory's ids;
       partial — a half-written/garbage pair (imported file): all three are left
       exactly as they are, the master sees them on the check screen instead. */
    if(state==='linked'||state==='foreign'||state==='partial')return false;
    if(resolveInto(ticket,book))return true;
    /* Text no longer matches the stored link: keeping a wrong id would be worse
       than keeping none. Only ids this directory OWNS are dropped. */
    if(state==='stale'){
      let changed=false;
      if(ticket.cityId&&has(book,'cities',shape(str(ticket.cityId)))){delete ticket.cityId;changed=true;}
      if(ticket.streetId&&has(book,'streets',shape(str(ticket.streetId)))){delete ticket.streetId;changed=true;}
      return changed;
    }
    return false;
  }
  /* Canonical directory label for a LINKED ticket; null when the ticket keeps
     its own text as the source of display. */
  function labelFor(book,ticket){
    if(linkState(book,ticket)!=='linked')return null;
    const city=(book.cities||[]).find(item=>item.id===ticket.cityId);
    const street=(book.streets||[]).find(item=>item.id===ticket.streetId);
    if(!city||!street)return null;
    return [city.name,street.name].filter(Boolean).join(' · ');
  }
  /* Read-only diagnostic used by the "перевірка адрес" screen. */
  function describe(book,ticket){
    const resolved=linkResolution(book,(ticket||{}).city,(ticket||{}).street);
    return {state:linkState(book,ticket),status:resolved.status,cityId:resolved.cityId,streetId:resolved.streetId};
  }
  function forRender(book){
    let resolve;
    try{resolve=AB.indexedResolver(book);}catch(_){return ()=>null;}
    return a=>{const r=resolve(a.city,a.street);return LINKABLE[r.status]?r:null;};
  }
  return {LINKABLE,forRender,linkResolution,linkState,sameAddressText,applyToTicket,labelFor,describe};
});

;
// js/address-book-linker.js
/* Stage 2C: conservative one-shot linker for LEGACY tickets.
   Builds a plan, never applies anything by itself, never guesses:
     EXACT / ALIAS_EXACT  → one action, applied only through the UI confirm
     AMBIGUOUS            → review only (two or more candidates)
     NO_MATCH / MALFORMED → left untouched (legacy stays legacy)
     already linked       → skipped, so a second run changes nothing
   Only cityId/streetId of a ticket are ever written: no text field, no house,
   no apartment, no ticket.id, no revision, no tombstones. */
(function(root,factory){
  const link = (typeof module==='object'&&module.exports)?require('./address-book-link'):(root&&root.MTTicketAddressLink);
  const api = factory(link);
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.MTTicketAddressLinker=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(LINK){
  'use strict';
  const SAMPLE_LIMIT=20;
  const CATEGORY_ORDER=['already_linked','exact','alias_exact','ambiguous','no_match','malformed','foreign','stale'];
  function blankCounts(){
    const counts={};
    for(const key of CATEGORY_ORDER)counts[key]=0;
    counts.total=0;counts.actionable=0;
    return counts;
  }
  function sample(ticket){
    return {id:String((ticket&&ticket.id)||''),city:String((ticket&&ticket.city)||''),street:String((ticket&&ticket.street)||''),house:String((ticket&&ticket.house)||'')};
  }
  /* Deterministic category of ONE ticket. No fuzzy matching anywhere. */
  function categorize(book,ticket){
    const state=LINK.linkState(book,ticket);
    if(state==='linked')return 'already_linked';
    if(state==='foreign')return 'foreign';
    if(state==='stale')return 'stale';
    if(state==='partial')return 'malformed';
    const resolved=LINK.linkResolution(book,(ticket||{}).city,(ticket||{}).street);
    if(resolved.status==='EXACT')return 'exact';
    if(resolved.status==='ALIAS_EXACT')return 'alias_exact';
    if(resolved.status==='AMBIGUOUS')return 'ambiguous';
    if(resolved.status==='MALFORMED')return 'malformed';
    return 'no_match';
  }
  /* plan() is READ-ONLY: it inspects tickets and the directory and returns a
     description of what MAY be applied. */
  function plan(tickets,book,options){
    const list=Array.isArray(tickets)?tickets:[];
    const limit=Math.max(1,Math.min(100000,Number((options||{}).limit)||100000));
    const sampleLimit=Math.max(1,Math.min(200,Number((options||{}).sampleLimit)||SAMPLE_LIMIT));
    const counts=blankCounts();
    const actions=[];
    const review={ambiguous:[],no_match:[],malformed:[],stale:[],foreign:[]};
    for(const ticket of list){
      if(!ticket||typeof ticket!=='object')continue;
      counts.total++;
      const category=categorize(book,ticket);
      counts[category]=(counts[category]||0)+1;
      if(category==='exact'||category==='alias_exact'){
        const resolved=LINK.linkResolution(book,ticket.city,ticket.street);
        if(actions.length<limit){
          actions.push({id:String(ticket.id||''),cityId:resolved.cityId,streetId:resolved.streetId,category});
          counts.actionable++;
        }
      }else if(review[category]&&review[category].length<sampleLimit){
        review[category].push(sample(ticket));
      }
    }
    counts.reviewOnly=counts.ambiguous+counts.no_match+counts.malformed+counts.stale;
    return {counts,actions,review,generatedAt:new Date().toISOString()};
  }
  /* Applies a plan to the live array: only cityId/streetId, only the listed
     tickets, and only when the link is still valid at apply time (a ticket that
     changed in between is skipped instead of forced). Returns what changed so
     the caller can roll back when its durable write fails. */
  function apply(tickets,book,planData){
    const list=Array.isArray(tickets)?tickets:[];
    const byId=new Map(list.filter(t=>t&&typeof t==='object').map(t=>[String(t.id),t]));
    const applied=[],skipped=[];
    for(const action of ((planData&&planData.actions)||[])){
      const ticket=byId.get(String(action.id));
      if(!ticket||LINK.linkState(book,ticket)!=='none'){skipped.push(String(action.id));continue;}
      const resolved=LINK.linkResolution(book,ticket.city,ticket.street);
      if(!resolved.cityId||!resolved.streetId){skipped.push(String(action.id));continue;}
      applied.push({ticket,previous:{cityId:ticket.cityId,streetId:ticket.streetId}});
      ticket.cityId=resolved.cityId;
      ticket.streetId=resolved.streetId;
    }
    return {applied,skipped};
  }
  function rollback(applied){
    for(const entry of (applied||[])){
      const ticket=entry&&entry.ticket;
      if(!ticket)continue;
      const previous=entry.previous||{};
      if(previous.cityId===undefined)delete ticket.cityId;else ticket.cityId=previous.cityId;
      if(previous.streetId===undefined)delete ticket.streetId;else ticket.streetId=previous.streetId;
    }
  }
  return {CATEGORY_ORDER,plan,apply,rollback};
});

;
// js/address-book-sync.js
/* Stage 2D: phone AddressBook → Worker (/directory) → KV → AI.

   The local directory (settings.addressBook, Stage 2A) is the master's own
   accumulating list of cities/streets with permanent UUIDs. The AI backend
   (Cloudflare Worker) only ever saw Google Sheets rows, so aliases and streets
   without tickets were invisible to it. This module pushes a PROJECTION of the
   directory — id, cityId, name, aliases, active, updatedAt; no tickets, no
   clients — to the existing AI backend the PWA already talks to (same URL and
   bearer as /ask). The Worker stores it in KV next to the ticket snapshot and
   the READ tools resolve user text → name/alias → UUID from it.

   When: after every directory change (new street typed in the calculator,
   rename, alias, archive), debounced; at app start and when the network comes
   back if a push is still pending; and right before an AI question, so the
   assistant never answers from a directory older than the phone's. Nothing is
   pushed when AI is not configured. The last pushed fingerprint lives in
   localStorage (device-local, never in backups). */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.MTAddressBookSync=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const VERSION=1;
  const STORAGE_KEY='mt_directory_sync_v1';
  const DEBOUNCE_MS=2500;
  const MAX_ALIASES=100;
  const str=value=>typeof value==='string'?value:'';
  const byId=(a,b)=>a.id<b.id?-1:a.id>b.id?1:0;

  /* Exactly what leaves the phone. Archived entities are included (flag), so
     historical tickets stay resolvable on the AI side. */
  function projection(book){
    const cities=(book&&Array.isArray(book.cities)?book.cities:[]).filter(c=>c&&typeof c.id==='string'&&typeof c.name==='string').map(c=>({
      id:c.id,name:c.name,aliases:Array.isArray(c.aliases)?c.aliases.filter(a=>typeof a==='string').slice(0,MAX_ALIASES):[],
      active:c.active!==false,updatedAt:str(c.updatedAt)||str(c.createdAt)
    }));
    const streets=(book&&Array.isArray(book.streets)?book.streets:[]).filter(s=>s&&typeof s.id==='string'&&typeof s.cityId==='string'&&typeof s.name==='string').map(s=>({
      id:s.id,cityId:s.cityId,name:s.name,aliases:Array.isArray(s.aliases)?s.aliases.filter(a=>typeof a==='string').slice(0,MAX_ALIASES):[],
      active:s.active!==false,updatedAt:str(s.updatedAt)||str(s.createdAt)
    }));
    return {v:VERSION,cities,streets};
  }

  /* Order-independent change detector (FNV-1a over canonical JSON). Not a
     security primitive — it only decides whether a push is needed. */
  function fingerprint(payload){
    const canon=JSON.stringify({v:payload.v,cities:payload.cities.slice().sort(byId),streets:payload.streets.slice().sort(byId)});
    let hash=0x811c9dc5;
    for(let i=0;i<canon.length;i++){hash^=canon.charCodeAt(i);hash=Math.imul(hash,0x01000193)>>>0;}
    return ('00000000'+hash.toString(16)).slice(-8)+':'+canon.length;
  }

  /* deps: getBook() → settings.addressBook | null
           getConfig() → {ready:boolean, backendUrl, bearer}
           fetchImpl, storage (localStorage-like), now(), online() → boolean,
           setTimer/clearTimer (defaults: global timers), onStatus(status) */
  function createSyncer(deps){
    const storage=deps.storage||null;
    const now=deps.now||(()=>Date.now());
    const online=deps.online||(()=>true);
    const setTimer=deps.setTimer||((fn,ms)=>setTimeout(fn,ms));
    const clearTimer=deps.clearTimer||(id=>clearTimeout(id));
    const debounceMs=deps.debounceMs!=null?deps.debounceMs:DEBOUNCE_MS;
    let timer=null,inflight=null,lastError=null,receipt=null,dirty=false;

    function readState(){
      if(!storage)return {};
      try{const raw=storage.getItem(STORAGE_KEY);const parsed=raw?JSON.parse(raw):null;return parsed&&typeof parsed==='object'?parsed:{};}
      catch(_error){return {};}
    }
    function writeState(state){
      try{
        storage.setItem(STORAGE_KEY,JSON.stringify(state));
        const saved=readState();
        if(saved.fingerprint!==state.fingerprint||saved.backendUrl!==state.backendUrl)throw Error('LOCAL_ACK');
        receipt=null;return true;
      }catch(_error){receipt=state;lastError='local_receipt';return false;}
    }
    function notify(){ if(typeof deps.onStatus==='function'){try{deps.onStatus(status());}catch(_error){}} }

    function current(){
      const book=deps.getBook();
      if(!book)return null;
      const payload=projection(book);
      const valid=['cities','streets'].every(k=>Array.isArray(book[k])&&book[k].length===payload[k].length&&
        book[k].every((r,i)=>r.name.length<=300&&(!r.aliases||Array.isArray(r.aliases)&&
          r.aliases.length===payload[k][i].aliases.length&&r.aliases.every(a=>a.length<=300))));
      const extended=[...payload.cities,...payload.streets].some(r=>r.name.length>120||
        r.aliases.length>40||r.aliases.some(a=>a.length>120));
      return {payload,valid,extended,fingerprint:(extended?'v2:':'')+fingerprint(payload)};
    }

    /* pending = the phone's directory differs from what this backend received */
    function status(){
      const config=deps.getConfig()||{};
      const state=readState();
      const snapshot=current();
      const pushedHere=!!(snapshot?.valid&&state.fingerprint===snapshot.fingerprint&&state.backendUrl===config.backendUrl);
      return {
        configured:!!config.ready,
        pending:!!(snapshot&&!pushedHere),
        pushedAt:pushedHere?(state.pushedAt||null):null,
        lastPushedAt:state.pushedAt||null,
        cities:snapshot?snapshot.payload.cities.length:0,
        streets:snapshot?snapshot.payload.streets.length:0,
        inflight:!!inflight,
        lastError
      };
    }

    async function flush(options){
      const force=!!(options&&options.force);
      if(inflight){dirty=true;return inflight;}
      inflight=(async()=>{
        const config=deps.getConfig()||{};
        if(!config.ready||!config.backendUrl||!config.bearer)return {ok:false,reason:'not_configured'};
        const snapshot=current();
        if(!snapshot)return {ok:false,reason:'no_directory'};
        if(!snapshot.valid)return {ok:false,reason:'invalid_directory'};
        if(receipt&&receipt.backendUrl===config.backendUrl&&receipt.fingerprint===snapshot.fingerprint){
          if(!writeState(receipt))return {ok:false,delivered:true,reason:'local_receipt'};
          lastError=null;return {ok:true,skipped:true};
        }
        const state=readState();
        if(!force&&state.fingerprint===snapshot.fingerprint&&state.backendUrl===config.backendUrl)return {ok:true,skipped:true};
        if(!online())return {ok:false,reason:'offline'};
        const controller=typeof AbortController==='function'?new AbortController():null;
        const timeoutMs=options&&options.timeoutMs?options.timeoutMs:15000;
        const timeout=controller?setTimer(()=>controller.abort(),timeoutMs):null;
        try{
          const response=await deps.fetchImpl(config.backendUrl+'/directory',{
            method:'POST',
            headers:{'Content-Type':'application/json','Authorization':'Bearer '+config.bearer},
            body:JSON.stringify(snapshot.payload),
            signal:controller?controller.signal:undefined
          });
          let body=null;
          try{body=await response.json();}catch(_error){body=null;}
          if(!response.ok||!body||body.ok!==true){
            lastError=response.status===401?'auth':response.status===503?'unavailable':response.status===429?'rate_limit':'http_'+response.status;
            return {ok:false,reason:lastError,status:response.status};
          }
          if((snapshot.extended&&body.contract!==2)||body.dropped!==0||!Number.isSafeInteger(body.cities)||!Number.isSafeInteger(body.streets)||
             body.cities<snapshot.payload.cities.length||body.streets<snapshot.payload.streets.length){
            lastError='partial';return {ok:false,reason:lastError};
          }
          lastError=null;
          if(!writeState({fingerprint:snapshot.fingerprint,pushedAt:now(),backendUrl:config.backendUrl,cities:body.cities,streets:body.streets})){
            const pending=receipt;
            setTimer(()=>{if(receipt===pending&&writeState(pending)){lastError=null;notify();}},3000);
            return {ok:false,delivered:true,reason:lastError};
          }
          return {ok:true,cities:body.cities,streets:body.streets};
        }catch(error){
          lastError=error&&error.name==='AbortError'?'timeout':'network';
          return {ok:false,reason:lastError};
        }finally{
          if(timeout!=null)clearTimer(timeout);
        }
      })();
      try{return await inflight;}
      finally{
        inflight=null;notify();
        if(dirty){dirty=false;if(status().pending)await flush();}
      }
    }

    /* Called after every directory change: cheap fingerprint compare, then a
       debounced push (a burst of edits becomes one request). */
    function schedule(){
      const config=deps.getConfig()||{};
      if(!config.ready)return false;
      if(inflight)dirty=true;
      const snapshot=current();
      if(!snapshot)return false;
      const state=readState();
      if(state.fingerprint===snapshot.fingerprint&&state.backendUrl===config.backendUrl)return false;
      if(timer!=null)clearTimer(timer);
      timer=setTimer(()=>{timer=null;flush().catch(()=>{});},debounceMs);
      notify();
      return true;
    }

    /* App start / network back: push only when something is pending. */
    function boot(){
      const info=status();
      if(!info.configured||!info.pending)return false;
      if(timer!=null)clearTimer(timer);
      timer=setTimer(()=>{timer=null;flush().catch(()=>{});},Math.min(debounceMs,1500));
      return true;
    }

    /* Right before an AI question: bounded wait so the answer is never built
       from a directory older than the phone's; failures never block the chat. */
    async function beforeAsk(){
      const info=status();
      if(!info.configured||!info.pending)return {ok:true,skipped:true};
      if(timer!=null){clearTimer(timer);timer=null;}
      return flush({timeoutMs:6000});
    }

    return {status,flush,schedule,boot,beforeAsk,readState};
  }

  return {VERSION,STORAGE_KEY,DEBOUNCE_MS,projection,fingerprint,createSyncer};
});

/* ---- browser wiring (classic script globals; no-ops outside the PWA) ---- */
let mtDirectorySyncerInstance=null;
function mtDirectorySyncer(){
  if(mtDirectorySyncerInstance)return mtDirectorySyncerInstance;
  if(typeof window==='undefined'||typeof MTAddressBookSync==='undefined')return null;
  mtDirectorySyncerInstance=MTAddressBookSync.createSyncer({
    getBook:()=>(typeof settings!=='undefined'&&settings&&settings.addressBook)?settings.addressBook:null,
    getConfig:()=>{
      if(typeof MTAI==='undefined'||!MTAI.storage)return {ready:false};
      try{
        const ai=MTAI.storage.get();
        return {ready:MTAI.storage.isReady(),backendUrl:ai.backendUrl,bearer:MTAI.storage.bearer()};
      }catch(_error){return {ready:false};}
    },
    fetchImpl:(url,init)=>fetch(url,init),
    storage:(typeof localStorage!=='undefined')?localStorage:null,
    online:()=>(typeof navigator==='undefined'||navigator.onLine!==false),
    onStatus:()=>{ if(typeof mtAddressBookRenderSyncStatus==='function')mtAddressBookRenderSyncStatus(); }
  });
  return mtDirectorySyncerInstance;
}
function mtDirectorySyncSchedule(){ const syncer=mtDirectorySyncer(); return syncer?syncer.schedule():false; }
function mtDirectorySyncFlush(options){ const syncer=mtDirectorySyncer(); return syncer?syncer.flush(options):Promise.resolve({ok:false,reason:'unavailable'}); }
function mtDirectorySyncBoot(){ const syncer=mtDirectorySyncer(); return syncer?syncer.boot():false; }
function mtDirectorySyncBeforeAsk(){ const syncer=mtDirectorySyncer(); return syncer?syncer.beforeAsk():Promise.resolve({ok:true,skipped:true}); }
function mtDirectorySyncStatus(){ const syncer=mtDirectorySyncer(); return syncer?syncer.status():null; }
if(typeof window!=='undefined'&&typeof window.addEventListener==='function'){
  window.addEventListener('online',()=>{ try{ mtDirectorySyncBoot(); }catch(_error){} });
}

;
// js/address-book-ui.js
/* One persisted settings envelope: canonical identities + derived legacy lists.
   Never publish a new identity in memory until localStorage accepted the write. */
function mtAddressBookChange(change){
  const previous=settings;
  try{
    const book=settings.addressBook?MTAddressBook.copy(settings.addressBook):MTAddressBook.fromLegacy(settings);
    change(book);
    settings={...settings,addressBook:book,...MTAddressBook.projection(book)};
    if(saveSettings()===false)throw new Error('Інша вкладка керує записом');
    if(typeof mtAddressLinkInvalidate==='function')mtAddressLinkInvalidate();
    /* Stage 2D: the AI backend learns the change through the next debounced
       directory push (no-op when AI is not configured). */
    if(typeof mtDirectorySyncSchedule==='function'){try{mtDirectorySyncSchedule();}catch(_error){}}
    return true;
  }catch(error){
    settings=previous;
    showToast('Довідник не збережено. Перевірте вільне місце, формат даних та активну вкладку.');
    return false;
  }
}
function mtAddressBookInitialize(){
  if(settings.addressBook){try{MTAddressBook.validate(settings.addressBook);return true;}catch(_error){return false;}}
  return mtAddressBookChange(()=>{});
}
function mtAddressBookRemember(city,street){
  return mtAddressBookChange(book=>MTAddressBook.remember(book,city,street));
}
function mtAddressBookRows(kind,items){
  return items.map(item=>`<div class="row" style="gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:8px">
    <span style="flex:1;min-width:120px;overflow-wrap:anywhere">${escapeHtml(item.name)}${item.active?'':' · архів'}
      ${item.aliases.length?`<small style="display:block">Aliases: ${escapeHtml(item.aliases.join(', '))}</small>`:''}</span>
    <button type="button" class="btn btn-sm" data-address-edit="${kind}" data-address-id="${item.id}">Редагувати</button>
    <button type="button" class="btn btn-sm" data-address-toggle="${kind}" data-address-id="${item.id}">${item.active?'В архів':'Відновити'}</button>
  </div>`).join('')||'<span style="color:var(--text-faint)">Список порожній</span>';
}
function mtAddressBookRenderCities(){
  const wrap=document.getElementById('cityMgmtList');if(!wrap)return;
  try{
    const book=MTAddressBook.validate(settings.addressBook);
    wrap.innerHTML='<p style="font-size:12px">Локальний довідник. Архівування та перейменування не змінюють історичні заявки. Для другого телефону використовуйте резервну копію.</p>'+mtAddressBookRows('cities',book.cities);
    if(MTAddressBook.duplicateCandidates(book).length)wrap.insertAdjacentHTML('beforeend','<p role="status">Є збіги назв або aliases. UUID збережено окремо; автоматичного об’єднання немає.</p>');
  }catch(_error){wrap.textContent='Довідник UUID недоступний. Старі адреси та заявки збережено; перевірте резервну копію або активну вкладку.';}
  mtAddressBookRenderLinkCheck();
  mtAddressBookRenderSyncStatus();
}
/* Stage 2D: what the AI backend knows about this directory. Read-only status
   plus one explicit «send now» — the automatic push already runs after every
   change, at start-up and before an AI question. */
function mtAddressBookRenderSyncStatus(){
  const wrap=document.getElementById('addressDirectorySync');if(!wrap)return;
  const info=typeof mtDirectorySyncStatus==='function'?mtDirectorySyncStatus():null;
  if(!info){wrap.innerHTML='';return;}
  const when=info.pushedAt?new Date(info.pushedAt).toLocaleString('uk-UA'):null;
  const counts=`${info.cities} міст, ${info.streets} вулиць`;
  let text;
  if(!info.configured)text='AI-асистент не налаштований — довідник адрес на AI-бекенд не передається (це потрібно лише для питань до AI).';
  else if(info.inflight)text=`Довідник для AI: надсилається… (${counts})`;
  else if(info.pending)text=`Довідник для AI: є зміни, ще не передані (${counts}). Передасться автоматично — після змін, при старті або перед питанням до AI.`;
  else text=`Довідник для AI передано${when?' '+when:''} (${counts}). Нові вулиці й міста передаються автоматично.`;
  const error=info.lastError?`<div style="color:var(--danger,#c0392b)">Остання спроба не вдалася: ${escapeHtml(info.lastError)}.</div>`:'';
  wrap.innerHTML=`<div style="font-size:12px;color:var(--text-dim);margin-top:12px">${escapeHtml(text)}</div>${error}`+
    (info.configured?`<button type="button" class="btn btn-sm btn-ghost btn-block" id="addressDirectorySyncBtn" style="margin-top:8px;"${info.inflight?' disabled':''}>☁️ Надіслати довідник для AI зараз</button>`:'');
  const button=document.getElementById('addressDirectorySyncBtn');
  if(button)button.onclick=async()=>{
    button.disabled=true;
    let result=null;
    try{result=await mtDirectorySyncFlush({force:true});}catch(_error){result={ok:false,reason:'network'};}
    if(result&&result.ok)showToast(`Довідник передано: ${result.cities} міст, ${result.streets} вулиць`);
    else if(result?.delivered)showToast('Довідник передано. Не вдалося зберегти квитанцію на телефоні.');
    else showToast(result&&result.reason==='auth'?'AI-бекенд відхилив токен — перевірте налаштування AI':result&&result.reason==='unavailable'?'AI-бекенд без сховища довідника (KV) — оновіть Worker':'Не вдалося передати довідник — спробуйте пізніше');
    mtAddressBookRenderSyncStatus();
  };
}
function mtAddressBookRenderSelect(){
  const sel=document.getElementById('streetMgmtCitySelect');if(!sel)return;
  let cities=[];try{cities=MTAddressBook.validate(settings.addressBook).cities;}catch(_error){}
  if(!cities.some(c=>c.id===streetMgmtSelectedCity))streetMgmtSelectedCity=cities.find(c=>c.active)?.id||cities[0]?.id||'';
  sel.innerHTML=cities.length?cities.map(c=>`<option value="${c.id}" ${c.id===streetMgmtSelectedCity?'selected':''}>${escapeHtml(c.name)}${c.active?'':' · архів'} · ${c.id.slice(0,8)}</option>`).join(''):'<option value="">— спершу додайте місто —</option>';
}
function mtAddressBookRenderStreets(){
  const wrap=document.getElementById('streetMgmtList');if(!wrap)return;
  let streets=[];try{streets=MTAddressBook.validate(settings.addressBook).streets;}catch(_error){}
  wrap.innerHTML=mtAddressBookRows('streets',streets.filter(s=>s.cityId===streetMgmtSelectedCity));
}
function mtAddressBookEdit(kind,id){
  const item=settings.addressBook?.[kind]?.find(i=>i.id===id);if(!item)return;
  openModal('Адреса довідника',`<p style="overflow-wrap:anywhere">UUID: ${escapeHtml(item.id)}</p>
    <label>Назва<input id="addressBookName" maxlength="300" value="${escapeHtml(item.name)}"></label>
    <label>Aliases — одна назва на рядок<textarea id="addressBookAliases" rows="5">${escapeHtml(item.aliases.join('\n'))}</textarea></label>
    <p>Лише перевірені варіанти написання. Попередня назва не стає alias автоматично. Заявки не переписуються.</p>
    <button type="button" class="btn btn-accent" id="addressBookSave">Зберегти</button>`,{onOpen:()=>{
      document.getElementById('addressBookSave').onclick=()=>{
        const patch={name:document.getElementById('addressBookName').value,aliases:document.getElementById('addressBookAliases').value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean)};
        if(mtAddressBookChange(book=>MTAddressBook.update(book,kind,id,patch))){closeModal();renderCityMgmtList();}
      };
    }});
}
/* Stage 2B: the ONE place where a ticket gets its directory link. The card is
   saved through saveTickets() afterwards; a link is written only for a unique
   directory match, so an ambiguous or unknown address stays unlinked. */
function mtTicketAddressApply(ticket,previous){
  try{
    if(typeof MTTicketAddressLink==='undefined')return false;
    const book=settings&&settings.addressBook;
    if(!book)return false;
    return MTTicketAddressLink.applyToTicket(ticket,book,previous||null);
  }catch(_error){return false;}
}
/* Stage 2C: read-only plan + explicit confirmation. Nothing is linked until the
   master presses the button, and only EXACT/ALIAS_EXACT rows are ever proposed. */
let mtAddressLinkPlanCache=null;
function mtAddressLinkInvalidate(){mtAddressLinkPlanCache=null;}
function mtAddressBookLinkCounts(){
  if(typeof MTTicketAddressLinker==='undefined')return null;
  if(!mtAddressLinkPlanCache)return null;
  return mtAddressLinkPlanCache.counts;
}
function mtAddressBookRenderLinkCheck(){
  const wrap=document.getElementById('addressLinkCheck');if(!wrap)return;
  const rows=[
    ['Вже пов’язані з довідником','already_linked'],
    ['Точний збіг (можна пов’язати)','exact'],
    ['Збіг за псевдонімом (можна пов’язати)','alias_exact'],
    ['Неоднозначні — потрібне рішення майстра','ambiguous'],
    ['Немає в довіднику','no_match'],
    ['Помилковий або неповний адрес','malformed'],
    ['Зв’язок не підтверджується текстом (перейменування без alias або змінена адреса)','stale'],
    ['Пов’язані в іншому довіднику (не чіпаємо)','foreign']
  ];
  const counts=mtAddressBookLinkCounts();
  const list=counts?'<div style="font-size:12px;line-height:1.6;margin-top:6px;">'+rows.map(([label,key])=>`<div><span style="color:var(--text-dim)">${escapeHtml(label)}:</span> <strong>${Number(counts[key])||0}</strong></div>`).join('')+`<div style="color:var(--text-faint)">Перевірено заявок: ${Number(counts.total)||0}</div></div>`:'';
  const review=counts&&mtAddressLinkPlanCache.review.ambiguous.length?`<div style="font-size:12px;margin-top:8px;color:var(--text-dim)">Неоднозначні (перші ${mtAddressLinkPlanCache.review.ambiguous.length}): ${escapeHtml(mtAddressLinkPlanCache.review.ambiguous.map(r=>`${r.city||'—'} / ${r.street||'—'}`).join('; '))}</div>`:'';
  wrap.innerHTML=`<div style="font-size:12px;color:var(--text-dim)">Прив’язка заявок до довідника. Історичний текст заявок не змінюється, ticket.id не змінюється, неоднозначні адреси не вгадуються.</div>
    <button type="button" class="btn btn-sm btn-ghost btn-block" id="addressLinkCheckBtn" style="margin-top:8px;">🔎 Перевірити адреси заявок</button>
    ${list}${review}
    <button type="button" class="btn btn-sm btn-block${counts&&counts.actionable?' btn-accent':''}" id="addressLinkApplyBtn" style="margin-top:8px;"${counts&&counts.actionable?'':' disabled'}>Прив’язати ${counts?Number(counts.actionable)||0:0} заявок</button>`;
  document.getElementById('addressLinkCheckBtn').onclick=mtAddressBookCheckLinks;
  document.getElementById('addressLinkApplyBtn').onclick=mtAddressBookApplyLinks;
}
function mtAddressBookCheckLinks(){
  if(typeof MTTicketAddressLinker==='undefined'){showToast('Модуль прив’язки недоступний');return;}
  try{
    mtAddressLinkPlanCache=MTTicketAddressLinker.plan(tickets,settings.addressBook);
    mtAddressBookRenderLinkCheck();
    showToast(mtAddressLinkPlanCache.counts.actionable?`Можна пов’язати: ${mtAddressLinkPlanCache.counts.actionable}`:'Немає заявок для прив’язки');
  }catch(_error){
    mtAddressLinkPlanCache=null;mtAddressBookRenderLinkCheck();
    showToast('Не вдалося перевірити адреси');
  }
}
async function mtAddressBookApplyLinks(){
  if(typeof MTTicketAddressLinker==='undefined'||!mtAddressLinkPlanCache)return;
  const actionable=Number(mtAddressLinkPlanCache.counts.actionable)||0;
  if(!actionable){showToast('Немає заявок для прив’язки');return;}
  if(!await openConfirmModal({title:'Пов’язати заявки з довідником?',message:`Буде додано лише cityId/streetId до ${actionable} заявок із однозначною адресою. Текст, будинок, квартира та id заявок не змінюються. Неоднозначні адреси пропускаються. Кожна з цих заявок оновиться в Google Sheets звичайною синхронізацією.`,confirmLabel:'Прив’язати'}))return;
  const applied=MTTicketAddressLinker.apply(tickets,settings.addressBook,mtAddressLinkPlanCache);
  let saved=false;
  try{saved=(await saveTickets())!==false;}catch(_error){saved=false;}
  if(!saved){
    MTTicketAddressLinker.rollback(applied.applied);
    mtAddressLinkPlanCache=null;mtAddressBookRenderLinkCheck();
    showToast('Не вдалося зберегти — прив’язку скасовано');
    return;
  }
  mtAddressLinkPlanCache=null;mtAddressBookRenderLinkCheck();
  showToast(`Пов’язано заявок: ${applied.applied.length}`);
}
function bindAddressBookControls(){
  mtAddressBookInitialize();
  for(const element of ['cityMgmtList','streetMgmtList'])document.getElementById(element).addEventListener('click',async e=>{
    const edit=e.target.closest('[data-address-edit]');
    if(edit){mtAddressBookEdit(edit.dataset.addressEdit,edit.dataset.addressId);return;}
    const toggle=e.target.closest('[data-address-toggle]');if(!toggle)return;
    const kind=toggle.dataset.addressToggle,id=toggle.dataset.addressId,item=settings.addressBook?.[kind]?.find(i=>i.id===id);
    if(!item)return;
    if(item.active&&!await openConfirmModal({title:'Перенести адресу в архів?',message:'Історичні заявки та UUID залишаться незмінними. Адреса зникне з активного довідника; її можна відновити.',confirmLabel:'В архів'}))return;
    if(mtAddressBookChange(book=>MTAddressBook.update(book,kind,id,{active:!item.active})))renderCityMgmtList();
  });
  document.getElementById('addCityBtn').addEventListener('click',()=>{
    const input=document.getElementById('newCityInput');if(!input.value.trim())return;
    if(mtAddressBookChange(book=>MTAddressBook.remember(book,input.value,''))){input.value='';renderCityMgmtList();}
  });
  document.getElementById('newCityInput').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();document.getElementById('addCityBtn').click();}});
  document.getElementById('streetMgmtCitySelect').addEventListener('change',e=>{streetMgmtSelectedCity=e.target.value;renderStreetMgmtList();});
  document.getElementById('addStreetBtn').addEventListener('click',()=>{
    const input=document.getElementById('newStreetInput');if(!input.value.trim())return;
    if(mtAddressBookChange(book=>{
      const city=book.cities.find(c=>c.id===streetMgmtSelectedCity&&c.active);if(!city)throw new Error('Оберіть активне місто');
      // UI choice is an explicit city UUID, even if city names overlap.
      if(!book.streets.some(s=>s.cityId===city.id&&s.name===input.value.trim()))MTAddressBook.add(book,'streets',input.value,city.id);
    })){input.value='';renderCityMgmtList();}
  });
  document.getElementById('newStreetInput').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();document.getElementById('addStreetBtn').click();}});
}

;
// js/finance-utils.js
/*
 * Чисті функції фінансового представлення заявки.
 *
 * Це класичний script, а не ES-модуль: глобальні імена збережені для
 * зворотної сумісності з app.js. Тут немає DOM, storage, мережі або
 * змінюваного стану застосунку.
 */

// Input is deliberately text: type=number may drop the locale decimal comma.
function parseTicketNumber(value,kind='money'){
  const text=String(value??'').trim();
  if(!text)return kind==='quantity'?NaN:0;
  if(kind==='quantity'){const n=Number(text.replace(',','.'));return /^\d+(?:[.,]\d{1,3})?$/.test(text)&&Number.isFinite(n)&&n>0&&n<=100000000?n:NaN;}
  const pattern=kind==='meters'?/^\d+(?:[.,]\d{1,3})?$/:/^\d+(?:[.,]\d{1,2})?$/;
  const n=Number(text.replace(',','.'));
  return pattern.test(text)&&Number.isFinite(n)&&n<=100000000? n:NaN;
}
function ticketNumberValue(value,kind='money',fallback=0){
  const n=parseTicketNumber(value,kind);
  return Number.isFinite(n)?n:fallback;
}
function mtPriceInput(el,report=true){
  const n=String(el.value).trim()?parseTicketNumber(el.value):NaN;
  const ok=Number.isFinite(n);
  el.setAttribute('aria-invalid',String(!ok));
  el.setCustomValidity(ok?'':'Введіть невід’ємне число, наприклад 7,50');
  if(!ok&&report)el.reportValidity();
  return n;
}
// Bounded integer product: accepted totals <= 10^10 kopecks, numerator <= 10^13.
function mtCents(n){return Math.round(Number(n)*100);}
function mtMoney(n){return mtCents(n)/100;}
function mtSumLines(rows,amount){
  const cents=(rows||[]).reduce((n,row)=>n+mtCents(amount(row)),0);
  return Number.isSafeInteger(cents)?cents/100:NaN;
}
function mtLine(quantity,price){
  const product=Math.round(safeNonNegativeNumber(quantity)*1000)*mtCents(safeNonNegativeNumber(price));
  return Number.isSafeInteger(product)&&product<=10000000000000?Math.floor((product+500)/1000)/100:NaN;
}
function mtEquipmentAmount(ticket,e){
  return mtLine(e.priceBasis==='batch'?1:(e.qty??1),ticketEquipmentPrice(ticket,e));
}
function safeNonNegativeNumber(value,fallback=0){const number=Number(value);return Number.isFinite(number)&&number>=0?number:fallback;}
function safeWorkQuantity(value){const number=Number(value);if(!Number.isFinite(number))return 1;if(number<0)return 0;return number||1;}
// Stable catalog identity first; exact legacy label fallback, never note guessing.
function isTicketOnuEquipment(item){return item.id==='onu'||(!item.id&&/^(?:ONU|ONT|ОНУ)$/iu.test(String(item.label||'').trim()));}
function ticketEquipmentPrice(ticket,item){return ticket.type==='Підключення'&&isTicketOnuEquipment(item)?0:safeNonNegativeNumber(item.price);}

function ticketBaseCallFee(state){
  return Object.prototype.hasOwnProperty.call(state||{},'baseCallFee')
    ? safeNonNegativeNumber(state.baseCallFee)
    : safeNonNegativeNumber(state&&state.callFee);
}

function effectiveTicketCallFee(state,equipmentSum){
  if(state.preservedFee!=null)return safeNonNegativeNumber(state.preservedFee);
  const selectedEquipmentSum = equipmentSum === undefined
    ? mtSumLines(state.equipment,item=>item.checked!==false?mtEquipmentAmount(state,item):0)
    : safeNonNegativeNumber(equipmentSum);
  const threshold=safeNonNegativeNumber(state.freeRepairCallThreshold);
  return state.type==='Ремонт'&&threshold>0&&mtCents(selectedEquipmentSum)>=mtCents(threshold)
    ? 0
    : ticketBaseCallFee(state);
}

// A ticket with baseCallFee is the current persisted format: callFee is its
// already-calculated, canonical amount at save time. Presentation must not
// revive baseCallFee when a formatter is called later without the then-current
// free-call threshold. Legacy records without baseCallFee still use the old
// derived calculation when enough source data exists.
function ticketDisplayCallFee(state){
  const value=state||{},hasBase=Object.prototype.hasOwnProperty.call(value,'baseCallFee');
  // A stored zero (including string "0") is authoritative. If no effective
  // amount was stored at all, fail closed rather than inventing a default fee.
  if(hasBase&&(!Object.prototype.hasOwnProperty.call(value,'callFee')||safeNonNegativeNumber(value.callFee)===0))return 0;
  return hasBase&&value.freeRepairCallThreshold==null?safeNonNegativeNumber(value.callFee):effectiveTicketCallFee(value);
}

function calculateTicketTotal(state){
  const emptyResult = {total:0, callFee:0, tariff:0, equipmentSum:0, cablesSum:0, additionalWorkSum:0, presetWorkSum:0};
  if(state.cloudImported) return {...emptyResult, total:safeNonNegativeNumber(state.rawSum)};
  if(state.payment === 'Безкоштовно') return emptyResult;
  const tariff = safeNonNegativeNumber(state.tariff);
  const equipmentSum = mtSumLines(state.equipment,e=>e.checked!==false?mtEquipmentAmount(state,e):0);
  const callFee=effectiveTicketCallFee(state,equipmentSum);
  const cablesSum = mtSumLines(state.cables,c=>mtLine(c.meters,c.pricePerMeter));
  const additionalWorkSum = mtSumLines(state.additionalWork,w=>safeNonNegativeNumber(w.sum));
  const presetWorkSum = mtSumLines(state.presetWorks,w=>w.checked!==false?mtLine(safeWorkQuantity(w.qty),w.price):0);
  const cents=[callFee,tariff,equipmentSum,cablesSum,additionalWorkSum,presetWorkSum].reduce((v,x)=>v+mtCents(x),0);
  return {total:Number.isSafeInteger(cents)&&cents<=10000000000?cents/100:NaN, callFee, tariff,
    equipmentSum:mtMoney(equipmentSum), cablesSum:mtMoney(cablesSum), additionalWorkSum:mtMoney(additionalWorkSum), presetWorkSum:mtMoney(presetWorkSum)};
}

function callFeeLabelFor(type){
  return type === 'Ремонт' ? 'Виклик' : (type || 'Виклик');
}

function buildMixedPaymentItemsFromTicket(t){
  const items = [];
  const callFee=ticketDisplayCallFee(t);
  if(callFee>0) items.push({key:'callFee', label: callFeeLabelFor(t.type), amount:callFee});
  if(Number(t.tariff)>0) items.push({key:'tariff', label:'Тариф', amount: Number(t.tariff)});
  (t.equipment||[]).filter(e=>e.checked!==false).forEach(e=> items.push({key:'eq_'+e.id, label:e.label, amount:mtEquipmentAmount(t,e)}));
  (t.cables||[]).forEach(c=>{ const m=safeNonNegativeNumber(c.meters); if(m>0) items.push({key:'cab_'+c.id, label:`${c.label} (${m}м)`, amount:mtLine(m,c.pricePerMeter)}); });
  (t.presetWorks||[]).filter(w=>w.checked!==false).forEach(w=> items.push({key:'pw_'+w.id, label:w.label, amount:mtLine(safeWorkQuantity(w.qty),w.price)}));
  (t.additionalWork||[]).forEach((w,i)=>{ if(w.desc || w.sum) items.push({key:'aw_'+i, label:w.desc||'Робота', amount:safeNonNegativeNumber(w.sum)}); });
  return items;
}

function buildMixedPaymentBreakdownLines(t){
  if(t.payment !== 'Змішана' || !t.itemPayments) return [`   (готівка: ${fmtMoney(t.cashAmount)}, безготівка: ${fmtMoney(t.cardAmount)})`];
  const items = buildMixedPaymentItemsFromTicket(t);
  const cashItems = items.filter(it=> t.itemPayments[it.key]==='cash').map(it=>it.label);
  const cardItems = items.filter(it=> t.itemPayments[it.key]==='card').map(it=>it.label);
  return [
    `   💵 Готівка ${fmtMoney(t.cashAmount)}: ${cashItems.length ? cashItems.join(', ') : '—'}`,
    `   💳 Безготівка ${fmtMoney(t.cardAmount)}: ${cardItems.length ? cardItems.join(', ') : '—'}`
  ];
}

function mtAppendPricedRows(lines,s,isFree){
  (s.equipment||[]).filter(e=>e.checked!==false).forEach(e=>{
    if(!isFree&&e.price==null){lines.push(`🛠️ ${e.label}: ${e.consumption_qty??e.qty??1} шт. (ціна невідома)`);return;}
    if(e.priceBasis==='batch'||Number(e.consumption_qty??e.qty??1)!==Number(e.qty??1)){lines.push(`🛠️ ${e.label}: ${e.consumption_qty??e.qty??1} шт. = ${isFree?0:mtEquipmentAmount(s,e)} грн`);return;}
    lines.push(`🛠️ ${e.label}: ${e.consumption_qty??e.qty??1} шт. х ${isFree ? '0' : mtMoney(ticketEquipmentPrice(s,e))} грн`);
  });
  (s.cables||[]).forEach(c=>{
    const meters=safeNonNegativeNumber(c.meters),price=safeNonNegativeNumber(c.pricePerMeter);
    if(meters>0&&!isFree&&c.pricePerMeter==null){lines.push(`🔌 ${c.label}: ${meters}м (ціна невідома)`);return;}
    if(meters>0) lines.push(`🔌 ${c.label}: ${meters}м х ${isFree ? '0' : price}грн = ${isFree ? '0' : mtLine(meters,price)}грн`);
  });
  (s.presetWorks||[]).filter(w=>w.checked!==false).forEach(w=>{
    if(!isFree&&w.price==null){lines.push(`🔧 ${w.label}: ${w.qty||1} шт. (ціна невідома)`);return;}
    lines.push(`🔧 ${w.label}: ${w.qty||1} шт. х ${isFree ? '0' : mtMoney(w.price)} грн = ${isFree ? '0' : mtLine(w.qty||1,w.price)}грн`);
  });
}

function buildWorkSummaryLines(t){
  const lines = [];
  const isFree = t.payment === 'Безкоштовно';
  const callFee=ticketDisplayCallFee(t);
  if(t.macAddress) lines.push(`🔧 MAC ONU: ${t.macAddress}`);
  if(callFee>0) lines.push(`💎 ${callFeeLabelFor(t.type)}: ${isFree ? '0 грн' : fmtMoney(callFee)}`);
  if(Number(t.tariff)>0) lines.push(`💎 Тариф: ${isFree ? '0 грн' : fmtMoney(t.tariff)}`);
  mtAppendPricedRows(lines,t,isFree);
  (t.additionalWork||[]).forEach(w=>{ if(w.desc || w.sum) lines.push(`✏️ ${w.desc||'Робота'}: ${isFree ? '0 грн' : fmtMoney(w.sum)}`); });
  if(t.payment) lines.push(`💳 Оплата: ${t.payment}`);
  if(t.payment === 'Змішана') buildMixedPaymentBreakdownLines(t).forEach(l=> lines.push(l));
  if(t.note) lines.push(`📝 ${t.note}`);
  if(t.otherNote) lines.push(t.otherNote);
  return lines;
}

function buildTicketContent(s, total){
  const geoUrl=typeof MTToolsCore!=='undefined' ? MTToolsCore.googleMapsUrl(s) : (/^https:\/\//i.test(String(s.geoLink||''))?String(s.geoLink):'');
  if(s.type === 'Інше'){
    const lines = [globalThis.MTTicketIncident?.is(s)?`📋 ЗАЯВКА: МАСОВА АВАРІЯ`:`📋 НОТАТКА`];
    if(s.date) lines.push(`📅 ${s.date}${s.time ? ' '+s.time : ''}`);
    if(s.otherNote) lines.push(s.otherNote);
    if(geoUrl) lines.push(`🗺️ Геолокація: ${geoUrl}`);
    return lines.join('\n');
  }
  const lines = [];
  lines.push(`📋 ЗАЯВКА: ${(s.type||'').toUpperCase()}`);
  if(s.date) lines.push(`📅 ${s.date}${s.time ? ' '+s.time : ''}`);
  if((s.type === 'Підключення' || s.type === 'Ремонт') && s.contractNumber) lines.push(`📄 № дог.: ${s.contractNumber}`);
  if(s.city) lines.push(`🏙️ Місто: ${s.city}`);
  if(s.address) lines.push(`📍 Адреса: ${s.address}`);
  if(geoUrl) lines.push(`🗺️ Геолокація: ${geoUrl}`);
  if(s.clientName) lines.push(`👤 Клієнт: ${s.clientName}`);
  if(s.phone) lines.push(`📞 Тел: ${s.phone}`);
  if(s.macAddress) lines.push(`🔧 MAC ONU: ${s.macAddress}`);
  const onuSignal=normalizeOnuSignal(s.signal);
  if(onuSignal) lines.push(`📶 Сигнал ONU: ${onuSignal} dBm`);
  lines.push('------------------');
  const isFree = s.payment === 'Безкоштовно';
  const callFee=ticketDisplayCallFee(s);
  if(callFee>0) lines.push(`💎 ${callFeeLabelFor(s.type)}: ${isFree ? '0 грн' : fmtMoney(callFee)}`);
  if(s.tariff>0) lines.push(`💎 Тариф: ${isFree ? '0 грн' : fmtMoney(s.tariff)}`);
  mtAppendPricedRows(lines,s,isFree);
  (s.additionalWork||[]).forEach(w=>{ if(w.desc || w.sum) lines.push(`✏️ ${w.desc||'Робота'}: ${isFree ? '0 грн' : fmtMoney(w.sum)}`); });
  lines.push('------------------');
  if(s.payment) lines.push(`💳 Оплата: ${s.payment}`);
  if(s.payment === 'Змішана') buildMixedPaymentBreakdownLines(s).forEach(l=> lines.push(l));
  lines.push(`💵 ІТОГО: ${fmtMoney(total)}`);
  if(s.note) lines.push(`📝 ${s.note}`);
  return lines.join('\n');
}

;
// js/shift-utils.js
/*
 * Чисті розрахунки та агрегації змін.
 *
 * Це класичний script, а не ES-модуль: глобальні імена збережені для
 * зворотної сумісності з app.js. Тут немає DOM, storage, мережі або
 * змінюваного стану застосунку.
 */

function roundWorkedHours(hours){
  const value = Number(hours);
  if(!Number.isFinite(value) || value <= 0) return 0;
  const wholeHours = Math.floor(value);
  const minutes = Math.round((value - wholeHours) * 60);
  if(minutes <= 14) return wholeHours;
  if(minutes <= 45) return wholeHours + 0.5;
  return wholeHours + 1;
}

function calculateShiftEarnings(hours, hourlyRate){
  const h=Number(hours)||0, rate=Number(hourlyRate)||0;
  return Math.round(h*Math.round(rate*100))/100;
}

function getShiftsForMonth(shifts, refDate){
  return (shifts||[]).filter(s=>isSameMonth(s.date, refDate));
}

function calculateShiftMonthStats(shifts, refDate, hourlyRate){
  const monthShifts = getShiftsForMonth(shifts, refDate);
  const totalHours = monthShifts.reduce((s,x)=>s+(Number(x.hours)||0),0);
  const count = monthShifts.length;
  const averageHours = count ? (totalHours/count) : 0;
  // Keep the existing month-level rounding point. No estimated rate is persisted.
  const salary = Math.round(monthShifts.reduce((n,s)=>n+(Number(s.hours)||0)*Math.round((Number(s.hourlyRate??hourlyRate)||0)*100),0))/100;
  return {count, totalHours, averageHours, salary};
}

function calculateYearlyShiftHours(shifts, year){
  const hoursByMonth = Array(12).fill(0);
  (shifts||[]).forEach(s=>{
    const d = parseDateStrict(s.date);
    if(d.getFullYear()===year) hoursByMonth[d.getMonth()] += Number(s.hours)||0;
  });
  return hoursByMonth;
}

function sortShiftsByDateDesc(shifts){
  const key=s=>{const n=parseDateStrict(s.date).getTime();return Number.isFinite(n)?n:-9e15;};
  return (shifts||[]).slice().sort((a,b)=> key(b)-key(a) || String(b.id??'').localeCompare(String(a.id??''),'uk',{numeric:true,sensitivity:'base'}));
}

;
// js/report-utils.js
/*
 * Чисті агрегації фінансових показників звіту за заявками.
 *
 * Це класичний script, а не ES-модуль: глобальні імена збережені для
 * зворотної сумісності з app.js. Тут немає DOM, storage, мережі або
 * змінюваного стану застосунку.
 */

function calculateTicketReportTotals(tickets){
  const list = tickets||[];
  let total=0,cash=0,card=0;
  const cents=v=>Math.round((Number(String(v).replace(',','.'))||0)*100);
  for(const t of list){
    const amount=cents(t.sum);
    total+=amount;
    if(t.payment==='Готівка')cash+=amount;
    if(t.payment==='Безготівка')card+=amount;
    if(t.payment==='Змішана'){cash+=cents(t.cashAmount);card+=cents(t.cardAmount);}
  }
  return {count:list.length,total:total/100,cashTotal:cash/100,cardTotal:card/100,unallocated:(total-cash-card)/100};
}

function appendTicketReportComment(reportText,comment){
  const text=String(reportText||'');
  const cleanComment=String(comment||'').trim();
  return cleanComment ? `${text}\n\nКоментар:\n${cleanComment}` : text;
}

/* ---- Навігація періодами звіту (v91.32) ----
   Чисті функції без DOM/storage/мережі: зсув якоря звіта на ±1 період
   обраного типу, вікно періоду й людська українська підпись періоду.
   Розрахунки грошей/годин/заявок ці функції не торкають. */
const MT_REPORT_MONTHS_GEN=['січня','лютого','березня','квітня','травня','червня','липня','серпня','вересня','жовтня','листопада','грудня'];
const MT_REPORT_MONTHS_NOM=['Січень','Лютий','Березень','Квітень','Травень','Червень','Липень','Серпень','Вересень','Жовтень','Листопад','Грудень'];
function reportParseDate(value){
  const m=/^(\d{2})\.(\d{2})\.(\d{4})$/.exec(String(value||''));
  if(!m)return null;
  const d=new Date(Number(m[3]),Number(m[2])-1,Number(m[1]));
  return isNaN(d.getTime())?null:d;
}
function reportFormatDate(d){
  return `${String(d.getDate()).padStart(2,'0')}.${String(d.getMonth()+1).padStart(2,'0')}.${d.getFullYear()}`;
}
/* ←/→: зсув якоря рівно на один обраний період. «all» навігації не має. */
function shiftReportAnchor(range,dateStr,dir){
  const ref=reportParseDate(dateStr);
  if(!ref)return dateStr;
  const step=Number(dir)>=0?1:-1;
  if(range==='year')ref.setFullYear(ref.getFullYear()+step,0,1);
  else if(range==='week')ref.setDate(ref.getDate()+7*step);
  else if(range==='month'){ref.setDate(1);ref.setMonth(ref.getMonth()+step);}
  else if(range==='day')ref.setDate(ref.getDate()+step);
  else return dateStr;
  return reportFormatDate(ref);
}
/* Вікно періоду [початок, кінець] (оба — північ Date локального дня). */
function reportPeriodWindow(range,dateStr){
  const ref=reportParseDate(dateStr);
  if(!ref)return null;
  if(range==='year')return {start:new Date(ref.getFullYear(),0,1),end:new Date(ref.getFullYear(),11,31)};
  if(range==='week'){const start=new Date(ref);start.setDate(start.getDate()-6);return{start,end:new Date(ref)};}
  if(range==='month')return{start:new Date(ref.getFullYear(),ref.getMonth(),1),end:new Date(ref.getFullYear(),ref.getMonth()+1,0)};
  return null;
}
/* Підпис періоду для навігації: «16 вересня 2026», «01–07 вересня 2026»,
   «29 серпня – 04 вересня 2026», «Вересень 2026». */
function reportPeriodLabel(range,dateStr){
  const ref=reportParseDate(dateStr);
  if(!ref)return '';
  const gen=d=>MT_REPORT_MONTHS_GEN[d.getMonth()];
  const full=d=>`${String(d.getDate()).padStart(2,'0')} ${gen(d)} ${d.getFullYear()}`;
  if(range==='year')return String(ref.getFullYear())+' рік';
  if(range==='day')return full(ref);
  if(range==='week'){
    const w=reportPeriodWindow('week',dateStr);
    if(!w)return '';
    const s=w.start,e=w.end;
    if(s.getFullYear()!==e.getFullYear())return `${full(s)} – ${full(e)}`;
    if(s.getMonth()!==e.getMonth())return `${String(s.getDate()).padStart(2,'0')} ${gen(s)} – ${String(e.getDate()).padStart(2,'0')} ${gen(e)} ${e.getFullYear()}`;
    return `${String(s.getDate()).padStart(2,'0')}–${String(e.getDate()).padStart(2,'0')} ${gen(e)} ${e.getFullYear()}`;
  }
  if(range==='month')return `${MT_REPORT_MONTHS_NOM[ref.getMonth()]} ${ref.getFullYear()}`;
  return 'за весь час';
}

;
// js/subscriber-vault.js
// Device-local protection of structured subscriber passwords only.
// The plaintext model is used for editing and portable password-encrypted exports.
(function(root){
  'use strict';
  const slot='__subscriberKeyV1', enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true});
  let db, cachedKey;
  const local=new Map();
  function writable(){
    if(root.MTSingleWriterLock?.canWrite?.()===false)throw Error('READER');
  }
  function access(database,store,write,run){
    return new Promise((resolve,reject)=>{
      if(write)writable();
      const tx=database.transaction(store,write?'readwrite':'readonly');
      tx.onabort=tx.onerror=()=>reject(Error('CREDENTIAL_STORAGE'));
      const request=run(tx.objectStore(store),tx);
      tx.oncomplete=()=>resolve(request?.result);
    });
  }
  function get(database,store,id){return access(database,store,false,s=>s.get(id));}
  async function key(create){
    if(!db||!root.crypto?.subtle)throw Error('CREDENTIAL_UNAVAILABLE');
    if(cachedKey)return cachedKey;
    let k=await get(db,'tickets',slot);
    if(k===undefined&&create){
      const fresh=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
      // add only: two tabs cannot overwrite each other's key.
      try{await access(db,'tickets',true,s=>s.add(fresh,slot));}catch{}
      k=await get(db,'tickets',slot);
    }
    if(k?.type!=='secret'||k.extractable!==false||k.algorithm?.name!=='AES-GCM'||k.algorithm.length!==256)
      throw Error('CREDENTIAL_KEY_UNAVAILABLE');
    return cachedKey=k;
  }
  function fields(value){
    const rows=[];
    function walk(obj,owner){
      if(!obj||typeof obj!=='object'||ArrayBuffer.isView(obj))return;
      if(Object.hasOwn(obj,'id'))owner=String(obj.id);
      for(const k of Object.keys(obj)){
        if(k==='password'){
          if(obj[k]!=null&&obj[k]!=='')rows.push([obj,owner]);
        }else walk(obj[k],owner);
      }
    }
    walk(value,'');
    return rows;
  }
  function params(iv,scope,owner){
    return {name:'AES-GCM',iv,additionalData:enc.encode(JSON.stringify(['mt-password',1,scope,owner]))};
  }
  async function reveal(value,scope){
    const p=structuredClone(value);
    const pairs=fields(p).filter(([o])=>typeof o.password!=='string');
    if(!pairs.length)return p;
    const k=await key(false);
    await Promise.all(pairs.map(async([o,id])=>{
      const b=o.password;
      if(b.v!==1||!Array.isArray(b.iv)||b.iv.length!==12||!Array.isArray(b.data))throw Error('CREDENTIAL_FORMAT');
      const raw=await crypto.subtle.decrypt(params(Uint8Array.from(b.iv),scope,id),k,Uint8Array.from(b.data));
      o.password=JSON.parse(dec.decode(raw));
      if(typeof o.password!=='string')throw Error('CREDENTIAL_TYPE');
    }));
    return p;
  }
  async function seal(value,scope){
    const p=structuredClone(value),pairs=fields(p);
    if(!pairs.length)return p;
    const k=await key(true);
    await Promise.all(pairs.map(async([o,id])=>{
      if(typeof o.password!=='string')throw Error('CREDENTIAL_TYPE');
      const iv=crypto.getRandomValues(new Uint8Array(12)),args=params(iv,scope,id);
      const data=await crypto.subtle.encrypt(args,k,enc.encode(JSON.stringify(o.password)));
      // Verify the exact serializable record before allowing replacement.
      const box={v:1,iv:Array.from(iv),data:Array.from(new Uint8Array(data))};
      const back=await crypto.subtle.decrypt(params(Uint8Array.from(box.iv),scope,id),k,Uint8Array.from(box.data));
      if(JSON.parse(dec.decode(back))!==o.password)throw Error('CREDENTIAL_VERIFY');
      o.password=box;
    }));
    return p;
  }
  async function migrate(database,store,id,scope){
    const before=await get(database,store,id);
    const pairs=fields(before);
    if(!pairs.length)return;
    const legacy=pairs.some(([o])=>typeof o.password==='string');
    // Already sealed daily images are authenticated on read, not on every launch.
    if(!legacy&&store==='daily'){await key(false);return;}
    const plain=await reveal(before,scope);
    if(!legacy||!root.MTSingleWriterLock.canWrite())return;
    const after=await seal(plain,scope);
    // Read-back inside the same transaction. Mismatch or interruption rolls back.
    const expected=JSON.stringify(after),original=JSON.stringify(before);
    await access(database,store,true,(s,tx)=>{
      const r=s.get(id);
      r.onsuccess=()=>{
        if(JSON.stringify(r.result)!==original){tx.abort();return;}
        s.put(after,id);
        const check=s.get(id);
        check.onsuccess=()=>{if(JSON.stringify(check.result)!==expected)tx.abort();};
      };
    });
  }
  function remember(id,raw,plain){
    if(id!=='ticketDraft')local.set(id,{raw,plain:structuredClone(plain)});
  }
  function localRead(id,raw){
    const item=local.get(id);
    if(item&&item.raw===raw)return structuredClone(item.plain);
    const value=JSON.parse(raw);
    if(fields(value).some(([o])=>typeof o.password!=='string'))throw Error('CREDENTIAL_RELOAD');
    return value;
  }
  const pending=new Map();
  function localWrite(id,value){
    const source=structuredClone(value);
    const work=(pending.get(id)||Promise.resolve()).then(()=>commitLocal(id,source));
    pending.set(id,work.catch(()=>{}));
    return work;
  }
  async function commitLocal(id,snapshot){
    const raw=JSON.stringify(await seal(snapshot,id));
    writable();
    localStorage.setItem(id,raw);
    remember(id,raw,snapshot);
  }
  async function drain(id){await pending.get(id);}
  async function prepareLocal(id){
    const raw=localStorage.getItem(id);
    if(!raw)return;
    let data;
    try{data=JSON.parse(raw);}catch{return;} // existing corruption/quarantine policy
    if(!fields(data).length)return;
    const scope=id==='ticketDraft'?'draft':id;
    const plain=await reveal(data,scope);
    if(fields(data).some(([o])=>typeof o.password==='string')&&root.MTSingleWriterLock.canWrite()){
      const packed=JSON.stringify(await seal(plain,scope));
      if(JSON.stringify(await reveal(JSON.parse(packed),scope))!==JSON.stringify(plain)||
        localStorage.getItem(id)!==raw)throw Error('CREDENTIAL_MIGRATION');
      writable();
      localStorage.setItem(id,packed); // atomic per key
      remember(id,packed,plain);
    }else remember(id,raw,plain);
  }
  async function init(ticketDb,backup){
    db=ticketDb;cachedKey=null;local.clear();
    if(db){
      await migrate(db,'tickets','all','tickets');
      await migrate(db,'tickets','ticketDraftRescueV1','draft');
    }
    for(const id of ['tickets','pendingTicketsFallback','deletedTickets','ticketDraft','autoBackupSlots'])await prepareLocal(id);
    if(backup){
      const ids=await access(backup,'daily',false,s=>s.getAllKeys());
      for(const id of ids)if(snapshot(id))await migrate(backup,'daily',id,'daily:'+id);
    }
  }
  function snapshot(id){return typeof id==='string'&&!id.startsWith('__');}
  root.MTSubscriberVault=Object.freeze({init,seal,reveal,localRead,localWrite,drain,snapshot,migrate,fields});
})(globalThis);

;
// js/backup-storage.js
/* ---- Низькорівневий доступ до IndexedDB щоденних бекапів ---- */
const BACKUP_DB_NAME = 'masterTrackerBackups';
const BACKUP_STORE = 'daily';
let backupDb = null;

function openBackupDb(){
  return globalThis.mtOpenDatabase(BACKUP_DB_NAME,1,db=>db.createObjectStore(BACKUP_STORE),db=>{
    if(backupDb===db)backupDb=null;
  }).catch(error=>{
    globalThis.MTSafeError?.reportError?.(error,{scope:'backup-open',userMessage:'Сховище недоступне. Закрийте інші вкладки й відкрийте застосунок знову.'});
    return null;
  });
}
async function backupDbPut(key, value){
  if(globalThis.MTSubscriberVault?.snapshot(key)){
    try{value=await MTSubscriberVault.seal(value,'daily:'+key);}catch{return false;}
  }
  return new Promise((resolve)=>{
    if(!backupDb){ resolve(false); return; }
    try{
      if(globalThis.MTSingleWriterLock?.warn?.()===false){resolve(false);return;}
      const tx = backupDb.transaction(BACKUP_STORE, 'readwrite');
      tx.objectStore(BACKUP_STORE).put(value, key);
      tx.oncomplete = ()=> resolve(true);
      tx.onabort = ()=> resolve(false);
      tx.onerror = ()=> resolve(false);
    }catch(e){ resolve(false); }
  });
}
async function backupDbGet(key){
  const value=await mtRawBackupGet(key);
  return globalThis.MTSubscriberVault?.snapshot(key)?MTSubscriberVault.reveal(value,'daily:'+key):value;
}
function mtRawBackupGet(key){
  return new Promise((resolve)=>{
    if(!backupDb){ resolve(null); return; }
    try{
      const tx = backupDb.transaction(BACKUP_STORE, 'readonly');
      const req = tx.objectStore(BACKUP_STORE).get(key);
      req.onsuccess = ()=> resolve(req.result || null);
      req.onerror = ()=> resolve(null);
    }catch(e){ resolve(null); }
  });
}
function backupDbDelete(key){
  return new Promise((resolve)=>{
    if(!backupDb){ resolve(false); return; }
    try{
      if(globalThis.MTSingleWriterLock?.warn?.()===false){resolve(false);return;}
      const tx = backupDb.transaction(BACKUP_STORE, 'readwrite');
      tx.objectStore(BACKUP_STORE).delete(key);
      tx.oncomplete = ()=> resolve(true);
      tx.onabort = ()=> resolve(false);
      tx.onerror = ()=> resolve(false);
    }catch(e){ resolve(false); }
  });
}

function mtBackupStrict(mode,request){
  return new Promise((resolve,reject)=>{
    if(!MTSingleWriterLock.warn())throw Error('READER');
    const tx=backupDb.transaction(BACKUP_STORE,mode);
    const req=request(tx.objectStore(BACKUP_STORE));
    tx.oncomplete=()=>resolve(req.result);
    tx.onerror=tx.onabort=()=>reject(tx.error||Error('BACKUP_ABORT'));
  });
}
async function mtReadBackupStrict(key){
  const value=await mtBackupStrict('readonly',s=>s.get(key));
  return globalThis.MTSubscriberVault?.snapshot(key)?MTSubscriberVault.reveal(value,'daily:'+key):value;
}
async function mtAddBackupSlot(key,value){
  if(globalThis.MTSubscriberVault?.snapshot(key))value=await MTSubscriberVault.seal(value,'daily:'+key);
  return mtBackupStrict('readwrite',s=>s.add(value,key));
}
async function mtRepairBackupIndex(){
  const keys=await mtBackupStrict('readonly',s=>s.getAllKeys());
  const index=loadDailyBackupIndex();
  let changed=false;
  for(const date of keys){
    if(typeof date!=='string'||!/^(?:legacy-\d+(?:-\d+)?|pre-restore-[0-9TZ.-]+|\d{4}-\d\d-\d\d)$/.test(date)||index.some(x=>x.date===date))continue;
    const v=await mtReadBackupStrict(date);
    if(v?.app!=='master-tracker'||!MTBackupSystem.validatePayload(v))continue;
    index.push({date,ts:Date.parse(v.exportedAt)||0,ticketsCount:v.tickets?.length||0,shiftsCount:v.shifts?.length||0});
    changed=true;
  }
  if(changed&&MTSingleWriterLock.warn())saveDailyBackupIndex(index.sort((a,b)=>b.ts-a.ts));
}

;
// js/settings-secrets-vault.js
/* =====================================================================
   МАЙСТЕР-ТРЕКЕР — vault системних секретів (пункт 16, аудит v91.27)

   tgBotToken і syncHmacSecret більше НЕ зберігаються plaintext у
   localStorage 'settings'. Постійне сховище — той самий vault-механізм,
   що й для пароля бекапів (js/backup-system.js): непереборний
   (non-extractable) AES-GCM-256 ключ і зашифрований запис в IndexedDB
   (backupDb, js/backup-storage.js). Ключ і запис — власні
   (__settingsSecretsKeyV1 / __settingsSecretsV1), щоб «забути пароль
   бекапів» не знищувало секрети синхронізації/Telegram, і навпаки.

   В пам'яті (об'єкт settings) значення лишаються синхронно доступними —
   усі наявні споживачі (Telegram-архів, HMAC-синхронізація, діагностика
   конфігурації) продовжують працювати без змін. Відновлення з vault і
   автоматична міграція legacy plaintext відбуваються в init() (app.js)
   ДО створення sync engine і першого рендеру налаштувань.

   Безпечна деградація: якщо IndexedDB/WebCrypto недоступні (приватний
   режим без IDB, дуже старий WebView), модуль НЕ витирає plaintext —
   нові значення залишаються в пам’яті до перевірки сховища.
   Міграція повторюється при кожному наступному старті.
   ===================================================================== */

const MT_SETTINGS_SECRET_KEYS = ['tgBotToken', 'syncHmacSecret', 'aiBearerToken', 'dispatcherHmacSecret'];
const MT_SETTINGS_SECRETS_KEY_RECORD = '__settingsSecretsKeyV1';
const MT_SETTINGS_SECRETS_RECORD = '__settingsSecretsV1';
const MT_SETTINGS_SECRETS_DEBOUNCE_MS = 300;

let mtSettingsSecretsVaultSynced = false;
let mtSettingsSecretsPending = null;
let mtSettingsSecretsDebounceTimer = null;
let mtSettingsSecretsWriting = null;

function mtSettingsSecretsVaultAvailable(){
  return typeof backupDb !== 'undefined' && !!backupDb &&
    typeof backupDbGet === 'function' && typeof backupDbPut === 'function' &&
    typeof crypto !== 'undefined' && !!(crypto && crypto.subtle) &&
    typeof TextEncoder === 'function' && typeof TextDecoder === 'function';
}
function mtSettingsSecretsExtract(source){
  const out = {};
  MT_SETTINGS_SECRET_KEYS.forEach(key => { out[key] = String((source && source[key]) || ''); });
  return out;
}
function mtSettingsSecretsSanitize(source){
  const clean = Object.assign({}, source || {});
  MT_SETTINGS_SECRET_KEYS.forEach(key => { if(key in clean) clean[key] = ''; });
  return clean;
}
async function mtSettingsSecretsVaultKey(){
  const existing = await backupDbGet(MT_SETTINGS_SECRETS_KEY_RECORD);
  if(existing && existing.type === 'secret' && existing.algorithm && existing.algorithm.name === 'AES-GCM') return existing;
  // A synced vault already has a key. A failed read is not a new installation.
  if(mtSettingsSecretsVaultSynced)return null;
  try{
    const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    return (await backupDbPut(MT_SETTINGS_SECRETS_KEY_RECORD, key)) ? key : null;
  }catch(_e){ return null; }
}
async function mtSettingsSecretsVaultWrite(values){
  if(!mtSettingsSecretsVaultAvailable()) return false;
  try{
    const key = await mtSettingsSecretsVaultKey();
    if(!key) return false;
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ciphertext = new Uint8Array(await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(mtSettingsSecretsExtract(values)))
    ));
    return await backupDbPut(MT_SETTINGS_SECRETS_RECORD, { version: 1, iv, ciphertext });
  }catch(_e){ return false; }
}
async function mtSettingsSecretsVaultRead(){
  if(!mtSettingsSecretsVaultAvailable()) return null;
  try{
    const key = await backupDbGet(MT_SETTINGS_SECRETS_KEY_RECORD);
    const record = await backupDbGet(MT_SETTINGS_SECRETS_RECORD);
    if(!key || !record || Number(record.version) !== 1) return null;
    if(!(key.type === 'secret' && key.algorithm && key.algorithm.name === 'AES-GCM')) return null;
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(record.iv) }, key, new Uint8Array(record.ciphertext));
    const parsed = JSON.parse(new TextDecoder().decode(plain));
    return parsed && typeof parsed === 'object' ? mtSettingsSecretsExtract(parsed) : null;
  }catch(_e){ return null; }
}

/* Асинхронний запис у vault із дебаунсом: поле токена в налаштуваннях
   викликає saveSettings() на кожен символ, і нам не потрібна IDB-транзакція
   на кожне натискання клавіші. Завжди перемагає найсвіжіше значення. */
function mtSettingsSecretsScheduleVaultWrite(secrets){
  mtSettingsSecretsPending = secrets;
  if(typeof setTimeout !== 'function') { void mtSettingsSecretsFlushPending(); return; }
  if(mtSettingsSecretsDebounceTimer) clearTimeout(mtSettingsSecretsDebounceTimer);
  mtSettingsSecretsDebounceTimer = setTimeout(() => {
    mtSettingsSecretsDebounceTimer = null;
    void mtSettingsSecretsFlushPending();
  }, MT_SETTINGS_SECRETS_DEBOUNCE_MS);
}
async function mtSettingsSecretsFlushPending(){
  if(!mtSettingsSecretsPending) return true;
  while(mtSettingsSecretsWriting){try{await mtSettingsSecretsWriting;}catch(_e){}}
  if(!mtSettingsSecretsPending)return true;
  const values = mtSettingsSecretsPending;
  const writing = (async () => {
    const written=await mtSettingsSecretsVaultWrite(values);
    const check=written && await mtSettingsSecretsVaultRead();
    const ok=!!check && MT_SETTINGS_SECRET_KEYS.every(k=>check[k]===values[k]);
    if(!ok && typeof showToast==='function')showToast('Запис ключів не підтверджено. Не закривайте застосунок.');
    // Знімаємо pending лише якщо значення не оновились поки тривав запис.
    if(ok && mtSettingsSecretsPending === values) mtSettingsSecretsPending = null;
    return ok;
  })();
  mtSettingsSecretsWriting = writing;
  try{ return await writing; }finally{ if(mtSettingsSecretsWriting === writing) mtSettingsSecretsWriting = null; }
}

// The dispatcher save button must wait for an actual encrypted read-back, even
// when a concurrent lifecycle flush has already consumed the pending write.
async function mtSettingsSecretsConfirmDispatcher(secret){
  if(!mtSettingsSecretsVaultSynced||!await mtSettingsSecretsFlushPending())return false;
  const stored=await mtSettingsSecretsVaultRead();
  return !!stored&&stored.dispatcherHmacSecret===secret;
}
function mtSettingsSecretsCancelDispatcherWrite(previous){
  if(mtSettingsSecretsPending){
    mtSettingsSecretsPending={...mtSettingsSecretsPending,dispatcherHmacSecret:previous||''};
  }
}

// Preserve only existing migration inputs until verified encryption.
function mtSettingsSecretsPreparePersist(source){
  if(mtSettingsSecretsVaultSynced && mtSettingsSecretsVaultAvailable()){
    mtSettingsSecretsScheduleVaultWrite(mtSettingsSecretsExtract(source));
    return mtSettingsSecretsSanitize(source);
  }
  // Keep existing migration inputs but never add new cleartext credentials.
  const persisted=Object.assign({},source);
  let old;
  try{ old=JSON.parse(localStorage.getItem('settings')||'{}'); }
  catch(_error){ throw new Error('SETTINGS_READ_FAILED'); }
  let volatile=false;
  for(const key of MT_SETTINGS_SECRET_KEYS){
    if((source[key]||'')!==(old?.[key]||''))volatile=true;
    if(key in persisted) persisted[key]=old?.[key]||'';
  }
  if(volatile && typeof showToast==='function')showToast('Захищене сховище недоступне. Змінені ключі діють лише до перезапуску.');
  return persisted;
}

/* Автоматична міграція + відновлення в пам'ять. Викликається один раз в
   init() (app.js) після відкриття backupDb і ДО створення sync engine.
   Пріоритет: непорожнє legacy-значення з localStorage > значення vault.
   Так токен не втрачається при першому старті оновленого застосунку, а
   введений у UI новий токен (vault) не перезаписується старим. */
async function mtSettingsSecretsRestoreIntoSettings(){
  await mtOfflineMapTokenRestore();
  if(typeof settings === 'undefined' || !settings) return false;
  const legacy = mtSettingsSecretsExtract(settings);
  const hadLegacyPlaintext = MT_SETTINGS_SECRET_KEYS.some(key => legacy[key]);
  const vault = await mtSettingsSecretsVaultRead();
  MT_SETTINGS_SECRET_KEYS.forEach(key => {
    settings[key] = legacy[key] || (vault && vault[key]) || '';
  });
  const current = mtSettingsSecretsExtract(settings);
  const vaultMatches = !!vault && MT_SETTINGS_SECRET_KEYS.every(key => vault[key] === current[key]);
  if(vaultMatches && !hadLegacyPlaintext){
    mtSettingsSecretsVaultSynced = true;
    mtSettingsSecretsPending = null;
    return true;
  }
  // Do not replace an unreadable existing vault with incomplete defaults.
  if(!vault && mtSettingsSecretsVaultAvailable()){
    try{ if(await backupDbGet(MT_SETTINGS_SECRETS_RECORD)) return false; }
    catch(_error){ return false; }
  }
  const written = await mtSettingsSecretsVaultWrite(current);
  const verified = written && await mtSettingsSecretsVaultRead();
  const ok = verified && MT_SETTINGS_SECRET_KEYS.every(key=>verified[key]===current[key]);
  if(!ok){
    mtSettingsSecretsVaultSynced = false;
    return false;
  }
  mtSettingsSecretsVaultSynced = true;
  mtSettingsSecretsPending = null;
  // Plaintext з localStorage стирається ЛИШЕ після успішного запису в vault.
  try{
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem('settings') : null;
    if(raw){
      const parsed = JSON.parse(raw);
      if(parsed && typeof parsed === 'object' && !Array.isArray(parsed)){
        localStorage.setItem('settings', JSON.stringify(mtSettingsSecretsSanitize(parsed)));
      }
    }
  }catch(_e){ /* пошкоджений raw — не критично, його перезапише saveSettings() */ }
  return true;
}

/* Map-only credential is deliberately NOT a settings property. Its separate
   encrypted record uses the existing vault key/DB, never the legacy plaintext
   fallback, export, sync or settings diagnostics. */
let mtOfflineMapAccessToken = '';
let mtOfflineMapTokenPersistent = false;
const MT_OFFLINE_MAP_TOKEN_RECORD = '__offlineMapAccessV1';
function mtOfflineMapTokenGet(){ return mtOfflineMapAccessToken; }
function mtOfflineMapTokenStatus(){ return {configured:!!mtOfflineMapAccessToken,persistent:mtOfflineMapTokenPersistent}; }
async function mtOfflineMapTokenRestore(){
  mtOfflineMapAccessToken='';mtOfflineMapTokenPersistent=false;
  if(!mtSettingsSecretsVaultAvailable())return;
  try{
    const record=await backupDbGet(MT_OFFLINE_MAP_TOKEN_RECORD),key=await backupDbGet(MT_SETTINGS_SECRETS_KEY_RECORD);
    if(!record||record.version!==1||!key)return;
    const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:new Uint8Array(record.iv)},key,new Uint8Array(record.ciphertext));
    const token=new TextDecoder().decode(plain);
    if(/^[A-Za-z0-9_-]{32,128}$/.test(token)){mtOfflineMapAccessToken=token;mtOfflineMapTokenPersistent=true;}
  }catch(_e){} // Fail closed; a local map remains usable.
}
async function mtOfflineMapTokenSet(value){
  const token=String(value||'').trim();
  if(token&&!/^[A-Za-z0-9_-]{32,128}$/.test(token))throw new Error('MAP_TOKEN_INVALID');
  // First invalidate the previous disk credential. Never report successful
  // replacement/deletion if the old token could silently return on reload.
  if(mtSettingsSecretsVaultAvailable()){
    try{if(!await backupDbPut(MT_OFFLINE_MAP_TOKEN_RECORD,{version:1,cleared:true}))throw new Error();}
    catch(_e){
      if(mtOfflineMapTokenPersistent)throw new Error('MAP_TOKEN_STORAGE');
      mtOfflineMapAccessToken=token;mtOfflineMapTokenPersistent=false;return mtOfflineMapTokenStatus();
    }
  }else if(mtOfflineMapTokenPersistent){throw new Error('MAP_TOKEN_STORAGE');}
  mtOfflineMapAccessToken=token;mtOfflineMapTokenPersistent=false;
  if(!token||!mtSettingsSecretsVaultAvailable())return mtOfflineMapTokenStatus();
  try{
    const key=await mtSettingsSecretsVaultKey();if(!key)return mtOfflineMapTokenStatus();
    const iv=crypto.getRandomValues(new Uint8Array(12));
    const ciphertext=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv},key,new TextEncoder().encode(token)));
    mtOfflineMapTokenPersistent=!!await backupDbPut(MT_OFFLINE_MAP_TOKEN_RECORD,{version:1,iv,ciphertext});
  }catch(_e){} // Session-memory only, never plaintext fallback.
  return mtOfflineMapTokenStatus();
}

/* Останній шанс записати свіжій секрет у vault, коли користувач ховає
   вкладку/закриває застосунок одразу після введення токена (дебаунс
   міг ще не спрацювати). */
if(typeof window !== 'undefined' && window.addEventListener){
  const mtSettingsSecretsFlushOnHide = () => {
    if(mtSettingsSecretsPending && mtSettingsSecretsVaultSynced) void mtSettingsSecretsFlushPending();
  };
  window.addEventListener('pagehide', mtSettingsSecretsFlushOnHide);
  document.addEventListener('visibilitychange', () => {
    if(document.visibilityState === 'hidden') mtSettingsSecretsFlushOnHide();
  });
}

;
// js/ticket-storage.js
/* ---- Низькорівневий доступ до IndexedDB заявок ---- */
const TICKETS_DB_NAME = 'masterTrackerTickets';
const TICKETS_STORE = 'tickets';
const TICKETS_KEY = 'all';
let ticketsDb = null;

/* Стан «читання не вдалося»: поки він активний, будь-який перезапис сховища
   блокується — інакше помилкове [] у пам'яті затерло б реальні дані
   (сценарій, який знайшов аудит: відкрита БД + помилка get()). */
let ticketsStorageDegraded = false;
function isTicketsStorageDegraded(){ return ticketsStorageDegraded; }
/* Повторне читання під час запису: якщо воно тепер успішне, підлучуємо
   прочитані з сховища заявки до пам'яті (пам'ять має пріоритет за id) і
   додаємо їх у sync-базлайн, щоб журнальний diff не вважа їх новими. */
function ticketsStorageRecoverRead(){
  if(!ticketsStorageDegraded) return Promise.resolve(true);
  if(typeof ticketsDbRead!=='function') return Promise.resolve(true);
  return ticketsDbRead().then((read)=>{
    if(read?.status!=='ok') return false;
    const stored = Array.isArray(read.value) ? read.value : [];
    if(read.status==='ok' && stored.length){
      const memoryIds = new Set(tickets.map(t=>String(t&&t.id)));
      for(const item of stored){ if(!memoryIds.has(String(item&&item.id))) tickets.push(item); }
      const knownIds = new Set((syncTicketsSnapshot||[]).map(t=>String(t&&t.id)));
      for(const item of stored){ if(!knownIds.has(String(item&&item.id))) syncTicketsSnapshot.push(JSON.parse(JSON.stringify(item))); }
    }
    ticketsStorageDegraded = false;
    return true;
  }).catch(()=> false);
}
/* Єдині ворота для всіх, хто пише весь масив заявок: під час деградації
   даємо шанс на відновлення, але не пишемо, поки не впевнились. */
function ticketsStoreWritable(){
  if(!ticketsStorageDegraded) return true;
  void ticketsStorageRecoverRead();
  return false;
}

function openTicketsDb(){
  return globalThis.mtOpenDatabase(TICKETS_DB_NAME,1,db=>db.createObjectStore(TICKETS_STORE),db=>{
    if(ticketsDb===db)ticketsDb=null;
  }).catch(error=>{
    globalThis.MTSafeError?.reportError?.(error,{scope:'ticket-open',userMessage:'Сховище недоступне. Закрийте інші вкладки й відкрийте застосунок знову.'});
    return null;
  });
}

/* ---- Контракт читання бази заявок ----
   Помилка читання НЕ повинна виглядати як «порожня база». Історія: `ticketsDbGet()`
   резолвив `undefined` і в разі помилки транзакції, через що `loadTicketsFromIdb()`
   приймав збій за відсутність даних і міг перезаписати сховище порожнім масивом.
   Нижче — розділені стани:
     {status:'ok',      value}  — читання успішне (value може бути undefined: ключа немає);
     {status:'error'}   — читання впало (одна повторна спроба теж впала) — ЗАБОРОНЕНО
        будь-які перезаписувальні операції, доки стан не з'ясовано. */
function ticketsDbReadOnce(){
  return new Promise((resolve)=>{
    // Only a platform without the API can use legacy-only storage.
    if(!ticketsDb&&typeof indexedDB==='undefined'){resolve({status:'missing'});return;}
    if(!ticketsDb){ resolve({status:'error',message:'TICKETS_DB_UNAVAILABLE'}); return; }
    let settled=false;
    const done=(result)=>{ if(settled) return; settled=true; resolve(result); };
    try{
      const tx = ticketsDb.transaction(TICKETS_STORE, 'readonly');
      const req = tx.objectStore(TICKETS_STORE).get(TICKETS_KEY);
      req.onsuccess = ()=> done({status:'ok', value:req.result});
      req.onerror = ()=>{ console.error('IndexedDB заявок: помилка читання', req.error); done({status:'error', message:'GET_FAILED'}); };
      tx.onerror = ()=>{ console.error('IndexedDB заявок: помилка транзакції читання', tx.error); done({status:'error', message:'TX_FAILED'}); };
      tx.onabort = ()=> done({status:'error', message:'TX_ABORTED'});
    }catch(e){ console.error('IndexedDB заявок: читання викинуло виняток', e); done({status:'error', message:'TX_THROW'}); }
  });
}
async function ticketsDbRead(){
  await mtTicketWriteTail;
  const read=await mtTicketRawRead();
  if(read.status==='ok'&&globalThis.MTSubscriberVault){
    try{read.value=await MTSubscriberVault.reveal(read.value,'tickets');}
    catch{return {status:'error',message:'CREDENTIAL_READ'};}
  }
  return read;
}
function mtTicketRawRead(){
  return ticketsDbReadOnce().then((result)=>{
    if(result && result.status==='error'){
      // одноразовий повтор ловить короткі транзакційні збої (навантаження/конкурентна транзакція)
      return ticketsDbReadOnce().then((retry)=> (retry && retry.status!=='error') ? retry : result);
    }
    return result;
  });
}
/* Легасі-контракт: лише значення або undefined. Залишений сумісності ради;
   новий код читання має використовувати ticketsDbRead(). */
function ticketsDbGet(){
  return ticketsDbRead().then((result)=> result && result.status==='ok' ? result.value : undefined);
}
let mtTicketWriteTail=Promise.resolve();
function ticketsDbPut(value,reports,intentId){
  if(!globalThis.MTSubscriberVault)return mtTicketRawPut(value,reports,intentId);
  const snapshot=structuredClone(value);
  mtTicketWriteTail=mtTicketWriteTail.then(async()=>mtTicketRawPut(await MTSubscriberVault.seal(snapshot,'tickets'),reports,intentId)).catch(()=>false);
  return mtTicketWriteTail;
}
function mtTicketRawPut(value,reports,intentId){
  return new Promise((resolve)=>{
    if(!ticketsDb){ resolve(false); return; }
    try{
      if(globalThis.MTSingleWriterLock?.warn?.()===false){resolve(false);return;}
      const tx = ticketsDb.transaction(TICKETS_STORE, 'readwrite');
      const store=tx.objectStore(TICKETS_STORE);
      store.put(value, TICKETS_KEY);
      if(intentId)store.put(intentId,'__committedDraftV1');
      // Same transaction as the ticket. No subscriber content in this record.
      if(reports?.length)mtTicketReportMerge(store,reports,false);
      tx.oncomplete = ()=> resolve(true);
      tx.onabort = ()=> resolve(false);
      tx.onerror = ()=>{ console.error('IndexedDB заявок: помилка запису', tx.error); resolve(false); };
    }catch(e){ console.error(e); resolve(false); }
  });
}

async function mtLastCommittedDraft(){
  try{
    return await new Promise((resolve,reject)=>{
      const req=ticketsDb.transaction(TICKETS_STORE).objectStore(TICKETS_STORE).get('__committedDraftV1');
      req.onerror=()=>reject(req.error);req.onsuccess=()=>resolve(req.result);
    });
  }catch{return null;}
}
const MT_TICKET_REPORTS='__committedReportsV1';
function mtTicketReportMerge(store,rows,remove){
  const req=store.get(MT_TICKET_REPORTS);
  req.onsuccess=()=>{
    const map=new Map((req.result||[]).map(r=>[r.id,r]));
    for(const row of rows){
      const old=map.get(row.id);
      if(remove){
        if(old?.version===row.version&&old.action===row.action&&old.endpoint===row.endpoint)map.delete(row.id);
      }else if(!old||old.version<=row.version)map.set(row.id,row);
    }
    if(map.size)store.put([...map.values()],MT_TICKET_REPORTS);
    else store.delete(MT_TICKET_REPORTS);
  };
}
async function mtDeliverCommittedReports(rows,remove=true){
  if(!ticketsDb||globalThis.MTSingleWriterLock?.canWrite?.()===false)return '';
  const report=globalThis.MTDispatcherReport;
  const warning='Локально збережено. Перевірте чергу Таблиці Д.';
  try{
    if(!rows)rows=await new Promise((resolve,reject)=>{
      const req=ticketsDb.transaction(TICKETS_STORE).objectStore(TICKETS_STORE).get(MT_TICKET_REPORTS);
      req.onerror=()=>reject(req.error);req.onsuccess=()=>resolve(req.result||[]);
    });
    const done=[];let notice='';
    for(const row of rows){
      if(!tickets.some(t=>String(t.id)===row.id))continue;
      const result=await report.replayCommitted(row);
      if(result.state!=='failed')done.push(row);
      notice=report.queueNotice(result)||notice;
    }
    if(remove&&done.length)await new Promise((resolve,reject)=>{
      const tx=ticketsDb.transaction(TICKETS_STORE,'readwrite');
      mtTicketReportMerge(tx.objectStore(TICKETS_STORE),done,true);
      tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);
    });
    return notice;
  }catch{return warning;}
}

;
// js/photo-storage.js
/* ---- Низькорівневий доступ до IndexedDB фото та пам'ятковий кеш ---- */
const PHOTO_DB_NAME = 'masterTrackerPhotos';
const PHOTO_STORE = 'photos';
let photoDb = null;
const photoCache = new Map();
const PHOTO_CACHE_MAX = 40;

function photoCacheSet(key, value){
  if(photoCache.has(key)) photoCache.delete(key);
  photoCache.set(key, value);
  while(photoCache.size > PHOTO_CACHE_MAX){
    const oldestKey = photoCache.keys().next().value;
    photoCache.delete(oldestKey);
  }
}

function openPhotoDb(){
  return globalThis.mtOpenDatabase(PHOTO_DB_NAME,1,db=>db.createObjectStore(PHOTO_STORE),db=>{
    if(photoDb===db)photoDb=null;
  }).catch(error=>{
    globalThis.MTSafeError?.reportError?.(error,{scope:'photo-open',userMessage:'Сховище недоступне. Закрийте інші вкладки й відкрийте застосунок знову.'});
    return null;
  });
}
async function photoDbPut(key, dataUrl){
  globalThis.mtPhotoWrites=(globalThis.mtPhotoWrites||0)+1;
  try{return await photoDbCommit(key,dataUrl);}
  finally{globalThis.mtPhotoWrites--;}
}
function photoDbCommit(key, dataUrl){
  globalThis.mtPhotoChanges=(globalThis.mtPhotoChanges||0)+1;
  return new Promise((resolve)=>{
    if(!photoDb){ resolve(false); return; }
    try{
      if(globalThis.MTSingleWriterLock?.warn?.()===false){resolve(false);return;}
      const tx = photoDb.transaction(PHOTO_STORE, 'readwrite');
      tx.objectStore(PHOTO_STORE).put(dataUrl, key);
      tx.onabort = ()=> resolve(false);
      tx.oncomplete = ()=> resolve(true);
      tx.onerror = ()=>{ console.error('IndexedDB помилка запису', tx.error); resolve(false); };
    }catch(e){ console.error(e); resolve(false); }
  });
}
function photoDbDelete(key){
  globalThis.mtPhotoChanges=(globalThis.mtPhotoChanges||0)+1;
  return new Promise((resolve)=>{
    if(!photoDb){ resolve(false); return; }
    try{
      if(globalThis.MTSingleWriterLock?.warn?.()===false){resolve(false);return;}
      const tx = photoDb.transaction(PHOTO_STORE, 'readwrite');
      tx.objectStore(PHOTO_STORE).delete(key);
      tx.onabort = ()=> resolve(false);
      tx.oncomplete = ()=> resolve(true);
      tx.onerror = ()=> resolve(false);
    }catch(e){ resolve(false); }
  });
}
function photoDbGet(key){
  return new Promise((resolve)=>{
    if(!photoDb){ resolve(null); return; }
    try{
      const tx = photoDb.transaction(PHOTO_STORE, 'readonly');
      const req = tx.objectStore(PHOTO_STORE).get(key);
      req.onsuccess = ()=> resolve(req.result || null);
      req.onerror = ()=> resolve(null);
    }catch(e){ resolve(null); }
  });
}

;
// js/local-state-storage.js
/* ---- Нейтральні операції localStorage для локального стану ---- */
function loadJSON(key, fallback){
  if(key==='tickets'&&globalThis.MTSubscriberVault){
    const raw=localStorage.getItem(key);
    if(raw)try{return MTSubscriberVault.localRead(key,raw);}catch{return fallback;}
  }
  return MTStorageRegistry.safeJsonGet(localStorage,key,fallback,value=>value!==null&&value!==undefined);
}

/* A confirmed copy belongs to the exact main value that its write supersedes.
   Older unversioned copies stay intact and retain their original recovery rule. */
const PENDING_SHIFTS_FALLBACK_KEY = 'pendingShiftsFallback';
const CONFIRMED_SHIFTS_FALLBACK_KEY = 'mtConfirmedShiftsFallbackV1';
let mtShiftsFallbackAdopted = false;

function readConfirmedShiftsFallback(){
  return MTStorageRegistry.safeJsonGet(localStorage,CONFIRMED_SHIFTS_FALLBACK_KEY,null,
    value=>value && (value.base===null||typeof value.base==='string') && Array.isArray(value.rows));
}

function hasConfirmedShiftsFallback(){
  const copy=readConfirmedShiftsFallback();
  return !!copy && copy.base===localStorage.getItem('shifts');
}

function loadShiftsWithFallback(){
  const confirmed=readConfirmedShiftsFallback();
  let mainRaw;
  try{mainRaw=localStorage.getItem('shifts');}catch(_error){}
  if(confirmed && confirmed.base===mainRaw){
    mtShiftsFallbackAdopted = true;
    return confirmed.rows;
  }
  const stored=MTStorageRegistry.safeJsonGet(localStorage,'shifts',null,Array.isArray);
  if(stored?.length)return stored;
  const legacy=MTStorageRegistry.safeJsonGet(localStorage,PENDING_SHIFTS_FALLBACK_KEY,null,
    value=>Array.isArray(value)&&value.length>0);
  if(legacy){mtShiftsFallbackAdopted=true;return legacy;}
  return stored || [];
}

// Одноразове повідомлення користувачу (показується вже після init, коли DOM готовий).
function mtConsumeShiftsFallbackNotice(){
  if(!mtShiftsFallbackAdopted) return false;
  mtShiftsFallbackAdopted = false;
  return true;
}

function loadDailyBackupIndex(){
  return MTStorageRegistry.safeJsonGet(localStorage,MTStorageRegistry.key('dailyBackupIndex'),[],Array.isArray);
}
function saveDailyBackupIndex(index){
  if(globalThis.MTSingleWriterLock?.warn?.()===false)return false;
  try{ localStorage.setItem(MTStorageRegistry.key('dailyBackupIndex'), JSON.stringify(index)); }catch(e){ /* сховище повне — не критично */ }
}

;
// js/ticket-state-storage.js
/* ---- Адаптер збереження масиву заявок і legacy-міграція ---- */
const PENDING_TICKETS_FALLBACK_KEY = 'pendingTicketsFallback';
// Never discard an unresolved snapshot after reloading a different primary.
let pendingTicketsConflict = false;
let pendingTicketsFallbackWarningShown = false;

let ticketPrimarySnapshot=null;
let pendingTicketIntentId=null;
let legacyTicketIntent=null;
const ticketCopy=rows=>JSON.parse(JSON.stringify(rows));
function ticketIndex(rows){
  const map=new Map();
  for(const row of rows){
    if(!row||row.id==null||!String(row.id)||map.has(String(row.id)))return null;
    map.set(String(row.id),row);
  }
  return map;
}
function ticketEmergencyRecord(){
  try{
    const raw=localStorage.getItem(PENDING_TICKETS_FALLBACK_KEY);
    if(raw==null)return null;
    const data=globalThis.MTSubscriberVault?MTSubscriberVault.localRead(PENDING_TICKETS_FALLBACK_KEY,raw):JSON.parse(raw);
    if(Array.isArray(data))return {rows:data};
    if(data?.version===2&&Array.isArray(data.rows)&&Array.isArray(data.changes))return data;
  }catch(_){}
  return {invalid:true,rows:[]};
}
function loadPendingTicketsFallback(){
  return ticketEmergencyRecord()?.rows||null;
}
function ticketEmergencyMatches(entry){
  const saved=ticketEmergencyRecord();
  if(!entry.id||!saved||saved.invalid)return false;
  if(saved.intentId===entry.id)return true;
  // v1 carried no intent id. Only an exact match can supply a baseline.
  if(!saved.version&&Array.isArray(entry.before)&&JSON.stringify(saved.rows)===JSON.stringify(entry.after)){
    legacyTicketIntent=entry;
    return true;
  }
  return false;
}
function ticketDelta(before,after){
  const a=ticketIndex(before),b=ticketIndex(after);
  if(!a||!b)throw Error('TICKET_ID_CONFLICT');
  const changes=[];
  for(const id of new Set([...a.keys(),...b.keys()])){
    if(JSON.stringify(a.get(id))!==JSON.stringify(b.get(id)))changes.push({id,prior:a.get(id)??null});
  }
  return changes;
}
async function ticketCommitCleanup(intentId){
  if(globalThis.MTSubscriberVault)await MTSubscriberVault.drain(PENDING_TICKETS_FALLBACK_KEY);
  if(pendingTicketsConflict)return;
  const storage=globalThis.MTSyncJournalStorage||globalThis.syncEngine?.storage;
  for(const id of new Set([pendingTicketIntentId,intentId])){
    if(id&&typeof clearRecoveredDraft==='function')await clearRecoveredDraft(id);
    if(id&&storage?.finishRecovery)await storage.finishRecovery(id);
  }
  pendingTicketIntentId=null;
  localStorage.removeItem(PENDING_TICKETS_FALLBACK_KEY);
  pendingTicketsFallbackWarningShown=false;
}
async function ticketChooseVersion(id,primary,rescue){
  if(typeof openConfirmModal!=='function')return 'later';
  const describe=t=>t?[t.date,t.type,String(t.content||'').slice(0,100)].filter(Boolean).join(' · ')||'наявна':'немає (видалення)';
  const message='ID '+id+'\nОсновна: '+describe(primary)+'\nАварійна: '+describe(rescue);
  if(await openConfirmModal({title:'Версії заявки відрізняються',message,confirmLabel:rescue?'Взяти аварійну':'Підтвердити видалення',cancelLabel:'Інші варіанти',danger:true}))return 'rescue';
  if(await openConfirmModal({title:'Залишити основну версію?',message:message+'\nАварійну версію буде відкинуто після запису.',confirmLabel:'Залишити основну',cancelLabel:'Вирішити пізніше',danger:true}))return 'primary';
  return 'later';
}
async function ticketRecoverSnapshot(primary,saved){
  tickets=ticketCopy(primary);
  pendingTicketsConflict=true;
  const main=ticketIndex(primary),extra=ticketIndex(saved.rows);
  const warn=()=>showPendingTicketsFallbackWarning('⚠️ Є невирішені версії заявок. Аварійну копію збережено. Відкрийте застосунок знову для звірки.');
  if(saved.invalid||!main||!extra||globalThis.MTSingleWriterLock?.canWrite?.()===false)return warn();
  try{
    const journal=await globalThis.MTSyncJournalStorage?.load?.();
    // Old arrays have no baseline. Never infer deletion from absence in them.
    const changes=saved.changes||saved.rows.map(t=>({id:String(t.id)}));
    const seen=new Set();
    for(const {id,prior} of changes){
      if(typeof id!=='string'||seen.has(id)||(prior!=null&&String(prior.id)!==id))return warn();
      seen.add(id);
      const current=main.get(id),next=extra.get(id);
      if(JSON.stringify(current)===JSON.stringify(next))continue;
      const row=journal?.records?.['ticket:'+id];
      const deleted=row?.tombstone||[row?.head,row?.tail].some(x=>x?.action==='deleteTicket');
      const clean=prior!==undefined&&JSON.stringify(current??null)===JSON.stringify(prior)&&!(next&&deleted);
      const choice=clean?'rescue':await ticketChooseVersion(id,current,next);
      if(choice==='later')return warn();
      if(choice==='rescue'){
        if(next)main.set(id,next);else main.delete(id);
      }
    }
    tickets=Array.from(main.values());
    pendingTicketIntentId=saved.intentId||null;
    pendingTicketsConflict=false;
    const reports=saved.reports?.filter(r=>extra.has(r.id)&&JSON.stringify(main.get(r.id))===JSON.stringify(extra.get(r.id)));
    if(await ticketPersistSnapshot({reports,intentId:saved.intentId}))await ticketCommitCleanup();
    else showPendingTicketsFallbackWarning('⚠️ Аварійні дані відкрито. Копію збережено до успішного запису.');
  }catch(_){pendingTicketsConflict=true;warn();}
}
function ticketPersistSnapshot(candidate){
  // The live array can change during the journal await, even without a save.
  // Reuse only an identical JSON snapshot. Keep the primary array independent:
  // degraded recovery can append to the sync baseline.
  const raw=JSON.stringify(tickets);
  const snapshot=candidate&&candidate.revision===ticketsRevision&&candidate.raw===raw
    ? candidate.after.slice() : JSON.parse(raw);
  return ticketsDbPut(snapshot,candidate?.reports,candidate?.intentId).then(ok=>{
    if(ok)ticketPrimarySnapshot=snapshot;
    return ok;
  });
}
function showPendingTicketsFallbackWarning(message){
  if(pendingTicketsFallbackWarningShown) return;
  pendingTicketsFallbackWarningShown = true;
  showToast(message);
}
async function savePendingTicketsFallback(intentId,reports=[]){
  if(globalThis.MTSingleWriterLock?.canWrite?.()===false)return false;
  if(pendingTicketsConflict) return false;
  try{
    const id=intentId||pendingTicketIntentId;
    const prior=ticketEmergencyRecord()?.reports||[];
    const retained=[...new Map([...prior,...reports].map(r=>[r.id,r])).values()];
    const value=ticketPrimarySnapshot===null&&!retained.length?tickets:{
      version:2,rows:tickets,changes:ticketDelta(ticketPrimarySnapshot||[],tickets),intentId:id,reports:retained
    };
    if(globalThis.MTSubscriberVault)await MTSubscriberVault.localWrite(PENDING_TICKETS_FALLBACK_KEY,value);
    else localStorage.setItem(PENDING_TICKETS_FALLBACK_KEY,JSON.stringify(value));
    pendingTicketIntentId=id;
    showPendingTicketsFallbackWarning('⚠️ Локальна база не записалася в IndexedDB. Дані тимчасово збережено в аварійній копії.');
    return true;
  }catch(e){
    showPendingTicketsFallbackWarning('⚠️ Локальна база не записалася в IndexedDB, а аварійну копію теж не вдалося зберегти. Не закривайте застосунок.');
    return false;
  }
}

async function loadTicketsFromIdb(){
  /* Чітко розрізняємо: дані прочитано / запису немає / сталась помилка читання.
     При помилці — жодного запису в сховище (навіть "міграційного" []),
     існуючий в пам'яті стан не руйнується, користувач бачить пояснення.
     Це закриває знайдену аудитом стежку: відкрита БД + помилка get() →
     прийняття помилки за порожню базу → ticketsDbPut([]) → втрата всієї бази. */
  const read = (typeof ticketsDbRead==='function')
    ? await ticketsDbRead()
    : {status:'ok', value:(typeof ticketsDbGet==='function' ? await ticketsDbGet() : undefined)};
  if(read && read.status==='error'){
    pendingTicketsConflict = Array.isArray(loadPendingTicketsFallback());
    ticketsStorageDegraded = true;
    globalThis.MTSafeError?.reportError?.(new Error(read.message||'TICKETS_DB_READ_FAILED'),{scope:'tickets-idb-read',userMessage:'Не вдалося прочитати локальну базу заявок.'});
    showPendingTicketsFallbackWarning('⚠️ Не вдалося прочитати локальну базу заявок. Дані НЕ перезаписувались. Перезавантажте застосунок; доки читання недоступне, зміни йтимуть в аварійну копію.');
    return;
  }
  const stored = read && read.status==='ok' ? read.value : undefined;
  const fallback=ticketEmergencyRecord();
  const legacy=Array.isArray(stored)?null:loadJSON('tickets',[]);
  const primary=Array.isArray(stored)?stored:(Array.isArray(legacy)?legacy:[]);
  ticketPrimarySnapshot=read?.status==='ok'?ticketCopy(primary):null;
  if(fallback){
    if(read?.status!=='ok'){
      pendingTicketsConflict=true;
      tickets=primary.length?primary:fallback.rows;
      showPendingTicketsFallbackWarning('Основна база недоступна. Аварійну копію збережено для звірки.');
      return;
    }
    if(legacyTicketIntent&&!fallback.version&&JSON.stringify(fallback.rows)===JSON.stringify(legacyTicketIntent.after)){
      fallback.changes=ticketDelta(legacyTicketIntent.before,fallback.rows);
      fallback.intentId=legacyTicketIntent.id;
    }
    return ticketRecoverSnapshot(primary,fallback);
  }
  tickets=primary;
  if(Array.isArray(stored))return;
  // Legacy-копію можна прибрати лише після підтвердженого запису в IndexedDB.
  // Якщо сховище недоступне або заповнене, вона лишається страховкою на
  // наступний запуск замість безповоротної втрати всієї старої бази.
  if(await ticketsDbPut(tickets)){
    // Пошкоджений (нерозбірний) legacy-ключ не видаляємо: це останній шматок
    // даних, і його слід залишити для ручного відновлення, а не знищувати
    // «успішною міграцією» порожнього стану.
    let legacyReadable=true;
    try{ const raw=localStorage.getItem('tickets'); if(raw!=null) JSON.parse(raw); }
    catch(parseError){ legacyReadable=false; }
    if(legacyReadable) localStorage.removeItem('tickets');
    else showPendingTicketsFallbackWarning('⚠️ Знайдено пошкоджений legacy-запис «tickets» (не розбирається як JSON). Його збережено для ручного відновлення; поточний стан — з основної бази.');
  }
}
function saveTickets(reportId,delivery){
  /* Гарантія контракту: saveTickets() викликають без await (~12 місць), тому
     він ніколи не кидає синхронно і ніколи не повертає відхилений проміс.
     Синхронний збій (наприклад, MTSingleWriterLock у приватному режимі) іде
     тим самим шляхом: аварійна копія + false. */
  try{
  if(typeof MTSingleWriterLock!=='undefined'&&!MTSingleWriterLock.warn()) return Promise.resolve(false);
  ticketsRevision++;
  const before=syncTicketsSnapshot;
  const revision=ticketsRevision,raw=JSON.stringify(tickets),after=JSON.parse(raw);
  const prior = new Map(before.map(t=>[String(t.id),t]));
  // Compare only JSON-normalized snapshots, preserving key order. Never
  // infer cleanliness from reportId: another edit may still be uncommitted.
  function equalJSON(a,b){
    if(a===b)return true;
    if(!a||!b||typeof a!=='object'||typeof b!=='object')return false;
    if(Array.isArray(a)){
      if(!Array.isArray(b)||a.length!==b.length)return false;
      for(let i=0;i<a.length;i++)if(!equalJSON(a[i],b[i]))return false;
      return true;
    }
    if(Array.isArray(b))return false;
    const left=Object.keys(a),right=Object.keys(b);
    if(left.length!==right.length)return false;
    for(let i=0;i<left.length;i++){
      const k=left[i];
      if(k!==right[i]||!equalJSON(a[k],b[k]))return false;
    }
    return true;
  }
  const changed = new Set(after.filter(t=>!equalJSON(prior.get(String(t.id)),t))
    .map(t=>String(t.id)));
  function markUnconfirmed(){
    for(const t of tickets) if(changed.has(String(t.id))) t.localJournalMissing=true;
  }
  if(!syncEngine) markUnconfirmed();
  const storage=syncEngine?.storage;
  const report=globalThis.MTDispatcherReport;
  const reports=delivery&&report?.prepareUpsert&&typeof mtDeliverCommittedReports==='function'
    ? (delivery.ids||[reportId]).map(id=>report.prepareUpsert(id)) : [];
  const intent=storage?.finishRecovery && !pendingTicketsConflict && !loadPendingTicketsFallback() &&
    !(typeof isTicketsStorageDegraded==='function' && isTicketsStorageDegraded())
    ? {kind:'save',id:MTSyncEngineRuntime.uuid(),reportId,before,after,reports} : null;
  if(intent&&typeof bindDraftSaveIntent==='function'){
    bindDraftSaveIntent(intent);
    if(delivery)delivery.bound=typeof draftSaveIntent!=='undefined'&&draftSaveIntent===intent.id;
  }
  const journalPersist=syncEngine ? syncEngine.recordDiff('ticket',before,after,intent,changed) : Promise.resolve();
  // Журнал не записався: локальні дані все одно зберігаємо, але знімок
  // синхронізації НЕ рухаємо — інакше різниця загубилась би назавжди.
  // Семантика ідентична saveShifts(); наступний diff повторно покладе ці ж
  // зміни в журнал, а ядро синхронізації дедуплікує за entity/id.
  // Обидва обробники в одному .then — щоб не зсувати глибину ланцюжка
  // (таймінг «журнал → потім IndexedDB» закріплено регресійним тестом).
  return journalPersist.then(()=>{
    if(syncEngine) for(const t of tickets){
      const row=syncEngine.state?.records?.['ticket:'+t.id];
      if(row?.head && changed.has(String(t.id))) delete t.localJournalMissing;
    }
    syncTicketsSnapshot=after;
    return ticketsStorePersistSafely({revision,raw,after,reports,intentId:intent?.id});
  },error=>{
    markUnconfirmed();
    try{ globalThis.MTSafeError?.reportError?.(error,{scope:'tickets-journal'}); }catch(_reportError){}
    return ticketsStorePersistSafely({reports,intentId:intent?.id});
  }).then(async ok=>{
    if(!ok){
      if(!await savePendingTicketsFallback(intent?.id,reports))return false;
      if(reports.length)delivery.notice=await mtDeliverCommittedReports(reports,false);
      return true;
    }
    if(reports.length)delivery.notice=await mtDeliverCommittedReports(reports);
    await ticketCommitCleanup(intent?.id);
    return true;
  }).catch(error=>{
    // saveTickets викликають ~12 місцями як fire-and-forget. будь-який
    // неочікуваний збій (наприклад, localStorage.removeItem у приватному
    // режимі) має лишатись усередині: дані в аварійну копію, false — викликану
    // стороні, необроблених реєкцій по сторінці більше немає.
    globalThis.MTSafeError?.reportError?.(error,{scope:'tickets-save'});
    return savePendingTicketsFallback().then(()=>false,()=>false);
  });
  }catch(syncError){
    try{ globalThis.MTSafeError?.reportError?.(syncError,{scope:'tickets-save-sync'}); }catch(_reportError){}
    return savePendingTicketsFallback().then(()=>false,()=>false);
  }
}
function saveTicketsLocalOnly(){
  try{
  if(typeof MTSingleWriterLock!=='undefined'&&!MTSingleWriterLock.warn()) return Promise.resolve(false);
  const persist=ticketsStorePersistSafely();
  return persist.then(async ok=>{
    if(!ok) return savePendingTicketsFallback();
    await ticketCommitCleanup();
    return true;
  }).catch(error=>{
    // Та сама гарантія «без необроблених реєкцій», що й у saveTickets().
    globalThis.MTSafeError?.reportError?.(error,{scope:'tickets-save-local'});
    return savePendingTicketsFallback().then(()=>false,()=>false);
  });
  }catch(syncError){
    try{ globalThis.MTSafeError?.reportError?.(syncError,{scope:'tickets-save-local-sync'}); }catch(_reportError){}
    return savePendingTicketsFallback().then(()=>false,()=>false);
  }
}
/* Єдиний безпечний шлях повного перезапису бази заявок. Якщо останнє читання
   падало (degraded), спершу намагаємось перечитати сховище й об'єднати зміни;
   лише підтверджене читання відкриває запис. Інакше — аварійна копія. */
function ticketsStorePersistSafely(candidate){
  const gateAvailable=(typeof isTicketsStorageDegraded==='function' && typeof ticketsStorageRecoverRead==='function');
  if(!gateAvailable || !isTicketsStorageDegraded()) return ticketPersistSnapshot(candidate);
  // false → викликнач обробить це як звичайну невдачу запису: збереже аварійну
  // копію НЕ тут, а у своєму `.then(ok)`, і не видалить її тим самим одразу.
  return ticketsStorageRecoverRead().then(recovered=> recovered ? ticketPersistSnapshot(candidate) : Promise.resolve(false));
}

;