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
