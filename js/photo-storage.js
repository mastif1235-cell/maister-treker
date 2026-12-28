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
