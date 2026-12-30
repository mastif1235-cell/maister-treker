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
