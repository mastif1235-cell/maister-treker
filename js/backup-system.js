(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.MTBackupSystem=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const FORMAT='master-tracker-encrypted-backup';
  const VERSION=1,ITERATIONS=310000,MIN_ITERATIONS=100000,MAX_ITERATIONS=1000000;
  const MAX_FILE_BYTES=220*1024*1024,MAX_PLAIN_BYTES=120*1024*1024,MAX_ITEMS=50000,MAX_PHOTOS=10000,MAX_PHOTO_CHARS=12*1024*1024;
  // Match SECURITY_DOM_MAX_PHOTO_URL_CHARS: valid legacy ticket photos may be 16 MiB.
  // Top-level photoData has its own stricter 12 MiB limit above.
  const MAX_LEGACY_DATA_URL_CHARS=16*1024*1024;
  const enc=new TextEncoder(),dec=new TextDecoder();
  function bytesToBase64(bytes){let out='';for(let i=0;i<bytes.length;i+=0x8000)out+=String.fromCharCode(...bytes.subarray(i,Math.min(i+0x8000,bytes.length)));return btoa(out);}
  function base64ToBytes(value){const text=String(value||'');if(!text||!/^[A-Za-z0-9+/]+={0,2}$/.test(text))throw new Error('BAD_BASE64');const raw=atob(text),bytes=new Uint8Array(raw.length);for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);return bytes;}
  function hasUnsafeKeys(value,depth=0,seen=new Set()){if(depth>24)return true;if(value===null||typeof value!=='object')return false;if(seen.has(value))return false;seen.add(value);for(const key of Object.keys(value)){if(key==='__proto__'||key==='prototype'||key==='constructor'||hasUnsafeKeys(value[key],depth+1,seen))return true;}return false;}
  function isPlainObject(value){if(!value||typeof value!=='object'||Array.isArray(value))return false;const proto=Object.getPrototypeOf(value);return proto===Object.prototype||proto===null;}
  function hasOversizedDataUrl(value){
    function scan(current,depth){
      if(depth>24)return true;
      if(typeof current==='string')return current.length>MAX_LEGACY_DATA_URL_CHARS&&/^\s*data:/i.test(current);
      if(!current||typeof current!=='object')return false;
      if(Array.isArray(current)){
        for(const item of current)if(scan(item,depth+1))return true;
      }else{
        for(const key of Object.keys(current)){
          if(depth===0&&key==='photoData')continue; // validated separately
          if(scan(current[key],depth+1))return true;
        }
      }
      return false;
    }
    return scan(value,0);
  }
  function validatePayload(data,mode){
    if(!isPlainObject(data)||hasUnsafeKeys(data))return false;
    if(data.app&&data.app!=='master-tracker')return false;
    const validCollection=value=>Array.isArray(value)&&value.length<=MAX_ITEMS&&value.every(isPlainObject);
    if(data.tickets!==undefined&&!validCollection(data.tickets))return false;
    if(data.shifts!==undefined&&!validCollection(data.shifts))return false;
    if(data.diagnostics!==undefined&&!validCollection(data.diagnostics))return false;
    if(data.networkPoints!==undefined&&!validCollection(data.networkPoints))return false;
    if(data.settings!==undefined&&!isPlainObject(data.settings))return false;
    if(data.photoData!==undefined){if(!isPlainObject(data.photoData)||Object.keys(data.photoData).length>MAX_PHOTOS)return false;for(const [key,value] of Object.entries(data.photoData)){if(!String(key).startsWith('idb:')||typeof value!=='string'||!value.startsWith('data:image/')||value.length>MAX_PHOTO_CHARS)return false;}}
    if(data.syncJournal!==undefined&&!isPlainObject(data.syncJournal))return false;
    if(data.dispatcherPending!==undefined&&(!validCollection(data.dispatcherPending)||data.dispatcherPending.length>10000||
        data.dispatcherPending.some(x=>typeof x.id!=='string'||x.id.length<1||x.id.length>128||
          !['upsert','delete'].includes(x.action)||!Number.isSafeInteger(x.version)||x.version<0)))return false;
    let size;
    try{size=enc.encode(JSON.stringify(data)).byteLength;}catch(_e){return false;}
    if(size>MAX_PLAIN_BYTES){
      if(mode==='export')throw new Error('BACKUP_TOO_LARGE');
      return false;
    }
    // Run only after the 120 MiB payload cap; that cap also bounds this depth-limited walk.
    if(hasOversizedDataUrl(data))return false;
    return Array.isArray(data.tickets)||Array.isArray(data.shifts)||isPlainObject(data.settings)||Array.isArray(data.diagnostics)||Array.isArray(data.networkPoints);
  }
  function validateEnvelope(value){
    if(!isPlainObject(value)||hasUnsafeKeys(value)||value.format!==FORMAT||Number(value.version)!==VERSION||value.algorithm!=='AES-GCM-256'||value.kdf!=='PBKDF2-SHA256')return false;
    const iterations=Number(value.iterations);if(!Number.isInteger(iterations)||iterations<MIN_ITERATIONS||iterations>MAX_ITERATIONS)return false;
    try{const salt=base64ToBytes(value.salt),iv=base64ToBytes(value.iv),cipher=base64ToBytes(value.ciphertext);return salt.length===16&&iv.length===12&&cipher.length>=16&&cipher.length<=MAX_FILE_BYTES;}catch(_e){return false;}
  }
  async function derive(password,salt,iterations){const material=await crypto.subtle.importKey('raw',enc.encode(String(password)),{name:'PBKDF2'},false,['deriveKey']);return crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt,iterations},material,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);}
  async function encrypt(payload,password){if(!validatePayload(payload,'export'))throw new Error('BAD_PAYLOAD');const plain=enc.encode(JSON.stringify(payload));if(plain.length>MAX_PLAIN_BYTES)throw new Error('BACKUP_TOO_LARGE');const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12));const key=await derive(password,salt,ITERATIONS);const cipher=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv},key,plain));return{format:FORMAT,version:VERSION,app:'master-tracker',algorithm:'AES-GCM-256',kdf:'PBKDF2-SHA256',iterations:ITERATIONS,salt:bytesToBase64(salt),iv:bytesToBase64(iv),ciphertext:bytesToBase64(cipher)};}
  async function decrypt(envelope,password){if(!validateEnvelope(envelope))throw new Error('BAD_ENVELOPE');const key=await derive(password,base64ToBytes(envelope.salt),Number(envelope.iterations));const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:base64ToBytes(envelope.iv)},key,base64ToBytes(envelope.ciphertext));if(plain.byteLength>MAX_PLAIN_BYTES)throw new Error('BACKUP_TOO_LARGE');const data=JSON.parse(dec.decode(plain));if(!validatePayload(data))throw new Error('BAD_PAYLOAD');return data;}
  return{FORMAT,VERSION,ITERATIONS,MAX_FILE_BYTES,MAX_PLAIN_BYTES,MAX_LEGACY_DATA_URL_CHARS,hasUnsafeKeys,validatePayload,validateEnvelope,encrypt,decrypt};
});

if(typeof window!=='undefined'){
  const MT_BACKUP_MIN_PASSWORD=8;
  function mtBackupPassword(confirmNew=false){const first=prompt(confirmNew?'🔐 Створіть пароль бекапу (мінімум 8 символів):':'🔐 Введіть пароль бекапу:');if(first===null)return null;if(first.length<MT_BACKUP_MIN_PASSWORD){showToast('Пароль бекапу — мінімум 8 символів');return null;}if(confirmNew){const second=prompt('Повторіть пароль бекапу:');if(second===null||first!==second){showToast('Паролі бекапу не збігаються');return null;}}return first;}
  const MT_BACKUP_VAULT_KEY_RECORD='__backupPasswordKeyV1';
  const MT_BACKUP_VAULT_SECRET_RECORD='__backupPasswordSecretV1';
  async function mtBackupVaultStoredKey(){const key=await backupDbGet(MT_BACKUP_VAULT_KEY_RECORD);return key&&key.type==='secret'&&key.algorithm?.name==='AES-GCM'?key:null;}
  async function mtBackupVaultCreateKey(){const existing=await mtBackupVaultStoredKey();if(existing)return existing;try{const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);return await backupDbPut(MT_BACKUP_VAULT_KEY_RECORD,key)?key:null;}catch(_e){return null;}}
  async function mtBackupVaultSave(password){if(String(password||'').length<MT_BACKUP_MIN_PASSWORD)return false;try{const key=await mtBackupVaultCreateKey();if(!key)return false;const iv=crypto.getRandomValues(new Uint8Array(12));const ciphertext=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv},key,new TextEncoder().encode(String(password))));return backupDbPut(MT_BACKUP_VAULT_SECRET_RECORD,{version:1,iv,ciphertext});}catch(_e){return false;}}
  async function mtBackupVaultRead(){try{const [key,record]=await Promise.all([mtBackupVaultStoredKey(),backupDbGet(MT_BACKUP_VAULT_SECRET_RECORD)]);if(!key||!record||Number(record.version)!==1)return null;const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:new Uint8Array(record.iv)},key,new Uint8Array(record.ciphertext));const password=new TextDecoder().decode(plain);return password.length>=MT_BACKUP_MIN_PASSWORD?password:null;}catch(_e){return null;}}
  async function mtBackupVaultForget(){const secretDeleted=await backupDbDelete(MT_BACKUP_VAULT_SECRET_RECORD);const keyDeleted=await backupDbDelete(MT_BACKUP_VAULT_KEY_RECORD);return secretDeleted&&keyDeleted;}
  function mtBackupPasswordModal(confirmNew){
    return new Promise(resolve=>{
      let settled=false;
      const finish=value=>{if(settled)return;settled=true;resolve(value);if(typeof closeModal==='function')closeModal();};
      openModal(confirmNew?'Створення пароля бекапу':'Пароль бекапу',
        '<div class="field"><label for="mtBackupPw1">'+(confirmNew?'Новий пароль (мінімум '+MT_BACKUP_MIN_PASSWORD+' символів):':'Пароль:')+'</label><input type="password" id="mtBackupPw1" autocomplete="'+(confirmNew?'new-password':'current-password')+'"></div>'+
        (confirmNew?'<div class="field"><label for="mtBackupPw2">Повторіть пароль:</label><input type="password" id="mtBackupPw2" autocomplete="new-password"></div>':'')+
        '<p id="mtBackupPwError" class="muted" style="color:var(--accent)"></p>'+
        '<div class="row"><button type="button" class="btn" id="mtBackupPwCancel" data-modal-cancel>Скасувати</button><button type="button" class="btn btn-accent" id="mtBackupPwOk">OK</button></div>',
        {onOpen:()=>{
          const one=document.getElementById('mtBackupPw1'),two=document.getElementById('mtBackupPw2'),err=document.getElementById('mtBackupPwError');
          const submit=()=>{const a=String(one.value||'');
            if(a.length<MT_BACKUP_MIN_PASSWORD){err.textContent='Пароль бекапу — мінімум '+MT_BACKUP_MIN_PASSWORD+' символів';return;}
            if(confirmNew&&a!==String(two.value||'')){err.textContent='Паролі бекапу не збігаються';return;}
            finish(a);};
          document.getElementById('mtBackupPwOk').onclick=submit;
          document.getElementById('mtBackupPwCancel').onclick=()=>finish(null);
          one.onkeydown=event=>{if(event.key==='Enter')submit();};
          if(two)two.onkeydown=event=>{if(event.key==='Enter')submit();};
          if(one.focus)one.focus();
        },onClose:()=>finish(null)});
    });
  }
  async function mtBackupPasswordInteractive(confirmNew){
    // Модальне вікно застосунку працює і в standalone iOS, і у звичайному браузері.
    // Native prompt лишається лише аварійним fallback до появи UI.
    if(typeof openModal==='function')return await mtBackupPasswordModal(confirmNew);
    return mtBackupPassword(confirmNew);
  }
  async function mtBackupPasswordForExport(){return (await mtBackupVaultRead())||await mtBackupPasswordInteractive(true);}
  async function mtBackupDecryptForImport(envelope){const saved=await mtBackupVaultRead();if(saved){try{return await MTBackupSystem.decrypt(envelope,saved);}catch(_e){}}const manual=await mtBackupPasswordInteractive(false);return manual?MTBackupSystem.decrypt(envelope,manual):null;}
  renderBackupPasswordStatus=async function(){const saved=!!(await mtBackupVaultRead());const status=document.getElementById('backupPasswordStatus');const save=document.getElementById('backupPasswordSaveBtn');const change=document.getElementById('backupPasswordChangeBtn');const forget=document.getElementById('backupPasswordForgetBtn');if(status)status.textContent=saved?'✅ Пароль для резервних копій збережено на цьому пристрої':'Пароль для резервних копій ще не збережено';if(save)save.classList.toggle('hidden',saved);if(change)change.classList.toggle('hidden',!saved);if(forget)forget.classList.toggle('hidden',!saved);return saved;};
  saveBackupPasswordCredential=async function(){const password=await mtBackupPasswordInteractive(true);if(!password)return false;const ok=await mtBackupVaultSave(password);showToast(ok?'✅ Пароль для бекапів збережено':'Не вдалося безпечно зберегти пароль на цьому пристрої');await renderBackupPasswordStatus();return ok;};
  forgetBackupPasswordCredential=async function(){const ok=await mtBackupVaultForget();showToast(ok?'Пароль для бекапів забуто':'Не вдалося видалити збережений пароль');await renderBackupPasswordStatus();return ok;};
  const MT_EXTERNAL_DAILY_BACKUP_DATE_KEY='externalDailyBackupDate';
  function mtBackupDownload(value,name){try{const blob=new Blob([JSON.stringify(value)],{type:'application/json;charset=utf-8'});const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1500);return true;}catch(_e){return false;}}
  function mtBackupCleanTicket(ticket,index){const source=(ticket&&typeof ticket==='object'&&!Array.isArray(ticket))?ticket:{};const clean=Object.assign(blankTicketObject(),source);if(typeof securityRuntimeSanitizeTicket==='function')return securityRuntimeSanitizeTicket(clean,index);return clean;}
  function mtBackupStripPhotoData(value){if(Array.isArray(value))return value.map(mtBackupStripPhotoData);if(!value||typeof value!=='object')return value;const clean={};Object.keys(value).forEach(key=>{if(key!=='photoData')clean[key]=mtBackupStripPhotoData(value[key]);});return clean;}
  function mtBackupSafeExport(value){return typeof securityStripSystemSecrets==='function'?securityStripSystemSecrets(value):value;}
  // Baseline синхронізації (серверна revision/tombstone кожного запису та
  // невідправлені мутації). Без нього база, відновлена на чистому пристрої,
  // не знає серверних ревізій: перша ж правка старої заявки йде як addTicket
  // revision 1, сервер (уже на revision N) відповідає STALE і правка не
  // потрапляє в Google Sheets. Той самий знімок, що й у pre-restore копії
  // (restore-from-sheets.js); mtBackupRestore застосовує його, якщо він є.
  // Без рушія (деградований режим) поле не пишемо: порожній журнал у бекапі
  // при відновленні стер би чужий baseline.
  function mtBackupJournalSnapshot(){try{const engine=typeof syncEngine!=='undefined'?syncEngine:null;if(!engine||!engine.state||typeof engine.state!=='object'||!engine.state.records)return null;return JSON.parse(JSON.stringify(engine.state));}catch(_e){return null;}}
  function mtDispatcherBackupRows(...sources){
    const rows=new Map();
    for(const source of sources)for(const x of source||[]){
      if(typeof x?.id!=='string'||!x.id.length||x.id.length>128||!['upsert','delete'].includes(x.action)||!Number.isSafeInteger(x.version)||x.version<0)continue;
      if(!rows.has(x.id)||x.version>=rows.get(x.id).version)rows.set(x.id,{id:x.id,action:x.action,version:x.version});
    }
    return [...rows.values()];
  }
  function mtBackupWithJournal(payload){
    const journal=mtBackupJournalSnapshot();
    if(journal)payload.syncJournal={records:mtBackupSafeExport(journal.records)};
    const pending=mtDispatcherBackupRows(journal?.dispatcherArchive,globalThis.MTDispatcherReport?.pendingForBackup?.());
    if(pending.length)payload.dispatcherPending=pending;
    return payload;
  }
  globalThis.mtRenderBackupRecoveryState=function(){
    const root=document.getElementById('backupRecoveryState'),button=document.getElementById('resumeBackupSyncBtn');
    if(!root||!button)return;
    const state=typeof syncEngine==='undefined'?null:syncEngine?.state,paused=state?.restorePaused===true;
    button.classList.toggle('hidden',!paused);
    root.textContent='';
    if(paused)root.append('Відновлена черга заявок і змін на паузі. Спершу перевірте підключення.');
    if(state?.dispatcherArchive?.length){
      const list=document.createElement('details'),title=document.createElement('summary'),text=document.createElement('p');
      title.textContent='Таблиця Д: '+state.dispatcherArchive.length+' записів для ручної звірки';
      text.textContent='Ці записи не надіслано повторно. ID та дія: '+state.dispatcherArchive.map(x=>x.id+' ('+(x.action==='delete'?'видалення':'оновлення')+')').join(', ');
      list.append(title,text);root.append(list);
    }
  };
  globalThis.mtResumeBackupSync=async function(){
    if(!syncEngine?.state?.restorePaused)return;
    if(!await openConfirmModal({title:'Продовжити синхронізацію?',message:'Спершу переконайтеся, що підключено ваші робочі таблиці. Відновлена черга заявок і змін може бути надіслана. Архів Таблиці Д не буде надіслано.',confirmLabel:'Продовжити'}))return;
    try{if(await syncEngine.resumeRestoredQueue()){mtRenderBackupRecoveryState();void syncEngine.flush();}}
    catch(_e){showToast('Не вдалося зняти паузу. Черга залишилася без змін.');}
  };
  function mtExternalDailyPayload(){const tools=typeof toolsExportData==='function'?toolsExportData():{};return mtBackupWithJournal({app:'master-tracker',backupVersion:6,exportedAt:new Date().toISOString(),tickets:mtBackupSafeExport(mtBackupStripPhotoData(tickets||[])),shifts:mtBackupSafeExport(mtBackupStripPhotoData(shifts||[])),settings:securitySanitizeSettingsForBackup(settings),diagnostics:mtBackupSafeExport(tools.diagnostics||[]),networkPoints:mtBackupSafeExport(tools.networkPoints||[]),secretsExcluded:true});}
  function mtHideExternalDailyBackupOffer(){const root=document.getElementById('externalDailyBackupRoot');if(root)root.innerHTML='';}
  function mtRenderExternalDailyBackupOffer(dateKey){const root=document.getElementById('externalDailyBackupRoot');if(!root)return;root.innerHTML=`<div class="card" style="position:fixed; left:12px; right:12px; bottom:82px; z-index:115; max-width:560px; margin:auto; display:flex; align-items:center; gap:10px; box-shadow:0 10px 28px rgba(0,0,0,.28);"><div style="flex:1; font-size:13px; line-height:1.35;">Збережіть щоденну зашифровану копію без фото.</div><button type="button" class="btn btn-accent btn-sm" id="externalDailyBackupSaveBtn">Зберегти копію без фото</button></div>`;const button=document.getElementById('externalDailyBackupSaveBtn');if(button)button.onclick=async()=>{button.disabled=true;const ok=await downloadExternalDailyBackup({dateKey});if(!ok)button.disabled=false;};}
  downloadExternalDailyBackup=async function(opts={}){const dateKey=String(opts.dateKey||localDateKey(new Date()));const password=await mtBackupPasswordForExport();if(!password)return false;try{const payload=mtExternalDailyPayload();if(Object.prototype.hasOwnProperty.call(payload,'photoData'))throw new Error('PHOTO_DATA_FORBIDDEN');const envelope=await MTBackupSystem.encrypt(payload,password);if(!mtBackupDownload(envelope,`master-tracker-daily-${dateKey}-encrypted.json`))throw new Error('DOWNLOAD_FAILED');localStorage.setItem(MT_EXTERNAL_DAILY_BACKUP_DATE_KEY,dateKey);mtHideExternalDailyBackupOffer();showToast('🔐 Щоденний файл бекапу збережено');return true;}catch(error){globalThis.MTSafeError?.reportError?.(error,{scope:'backup-daily-export'});showToast('Не вдалося створити щоденний файл бекапу');return false;}};
  maybeOfferExternalDailyBackup=function(now=new Date()){const today=localDateKey(now);if(localStorage.getItem(MT_EXTERNAL_DAILY_BACKUP_DATE_KEY)===today){mtHideExternalDailyBackupOffer();return false;}mtRenderExternalDailyBackupOffer(today);return true;};
  // Незмінна копія поточного стану перед заміною даних. Використовуємо той
  // самий механізм, що й відновлення з Google Sheets, щоб у користувача була
  // точка повернення навіть після невдалого імпорту бекапу.
  async function mtBackupWritePreRestoreSnapshot(){
    try{
      if(typeof mtCreatePreRestoreBackup==='function')return await mtCreatePreRestoreBackup();
      if(typeof backupDbPut!=='function')return null;
      const tools=typeof toolsExportData==='function'?toolsExportData():{};
      const payload=mtBackupWithJournal({app:'master-tracker',backupVersion:6,exportedAt:new Date().toISOString(),tickets:mtBackupSafeExport(tickets||[]),shifts:mtBackupSafeExport(shifts||[]),settings:typeof securitySanitizeSettingsForBackup==='function'?securitySanitizeSettingsForBackup(settings):settings,diagnostics:mtBackupSafeExport(tools.diagnostics||[]),networkPoints:mtBackupSafeExport(tools.networkPoints||[]),secretsExcluded:true});
      const key='pre-restore-'+new Date().toISOString().replace(/[:.]/g,'-');
      if(!await backupDbPut(key,payload))return null;
      if(typeof loadDailyBackupIndex==='function'&&typeof saveDailyBackupIndex==='function'){
        const index=loadDailyBackupIndex();
        index.unshift({date:key,ts:Date.now(),ticketsCount:(tickets||[]).length,shiftsCount:(shifts||[]).length});
        saveDailyBackupIndex(index.slice(0,typeof DAILY_BACKUP_MAX==='number'?DAILY_BACKUP_MAX:10));
      }
      return key;
    }catch(error){
      globalThis.MTSafeError?.reportError?.(error,{scope:'backup-pre-restore'});
      return null;
    }
  }
  // Той самий контракт, що й у відновленні з хмари: після помилки на диску не
  // має лишатися частково застосована суміш старих і нових даних.
  async function mtBackupRollbackRestore(previous){
    const rollbackFailed=[];
    if(previous.tickets){
      tickets=previous.tickets;syncTicketsSnapshot=previous.ticketSnapshot;
      let saved=true;
      try{saved=typeof saveTicketsLocalOnly!=='function'||(await saveTicketsLocalOnly())!==false;}catch(_e){saved=false;}
      if(!saved)rollbackFailed.push('заявки');
    }
    if(previous.shifts){
      shifts=previous.shifts;syncShiftsSnapshot=previous.shiftSnapshot;
      let saved=true;
      try{saved=typeof saveShiftsLocalOnly!=='function'||(await saveShiftsLocalOnly())!==false;}catch(_e){saved=false;}
      if(!saved)rollbackFailed.push('зміни');
    }
    if(previous.settings){
      settings=previous.settings;
      try{if(typeof saveSettings==='function' && saveSettings()===false)rollbackFailed.push('налаштування');}catch(_e){rollbackFailed.push('налаштування');}
    }
    if(previous.tools&&typeof toolsRestoreData==='function'){
      try{toolsRestoreData(previous.tools);}catch(_e){rollbackFailed.push('інструменти');}
    }
    return rollbackFailed;
  }
  // Пункт 18 (аудит v91.27): один backup-файл міг містити кілька записів з
  // однаковим ID. Порівняння завжди через String(id), щоб 1 і '1' вважалися
  // дублікатами. Перший запис зберігає свій ID, наступні дублікати отримують
  // новий унікальний ID — жодні дані не втрачаються, але після відновлення в
  // базі не може існувати двох сутностей з однаковим String(id).
  function mtBackupDedupeById(list,newId){
    if(!Array.isArray(list))return list;
    const seen=new Set();
    let dupCount=0;
    return list.map(item=>{
      if(!item||typeof item!=='object')return item;
      const key=String(item.id);
      if(seen.has(key)){
        let candidate;
        do{dupCount++;candidate=String(typeof newId==='function'?newId():'dup')+'-'+dupCount;}while(seen.has(candidate));
        item.id=candidate;
        seen.add(candidate);
      }else{
        seen.add(key);
      }
      return item;
    });
  }
  // Until the journal commit, restore is reversible even after process death.
  globalThis.mtRecoverLocalWrite=async function(){
    const storage=globalThis.MTSyncJournalStorage;
    if(!storage?.recovery || !MTSingleWriterLock.canWrite())return;
    const entry=await storage.recovery();
    if(!entry)return;
    let reportNotice='';
    if(entry.kind==='save'){
      // The fallback may already include later edits. Resolve it once, without replaying delivery.
      if(typeof ticketEmergencyMatches==='function'&&ticketEmergencyMatches(entry))return;
      const read=await ticketsDbRead();
      if(read.status!=='ok')throw new Error('RECOVERY_READ_FAILED');
      const current=JSON.stringify(read.value||[]);
      if(current!==JSON.stringify(entry.after)){
        if(current!==JSON.stringify(entry.before))throw new Error('RECOVERY_CONFLICT');
        if(!await ticketsDbPut(entry.after))throw new Error('RECOVERY_WRITE_FAILED');
      }
      if(typeof clearRecoveredDraft==='function')clearRecoveredDraft(entry.id);
      // An already committed snapshot may have been delivered before the crash.
      if(current!==JSON.stringify(entry.after)&&entry.reportId!=null){
        const ticket=entry.after.find(t=>String(t.id)===String(entry.reportId));
        try{
          const report=globalThis.MTDispatcherReport;
          if(ticket&&report?.submit)reportNotice=report.queueNotice(await report.submit(ticket.id,'upsert'));
          else if(!ticket||!report?.enqueueUpsert?.(ticket))reportNotice='Чергу Таблиці Д не підтверджено.';
        }catch(_error){reportNotice='Чергу Таблиці Д не підтверджено.';}
      }
    }else if(entry.kind==='restore'){
      const old=entry.previous;
      if(old.settings)old.settings=securityMergeImportedSettings(old.settings,settings);
      if(old.tickets && !await ticketsDbPut(old.tickets))throw new Error('RECOVERY_WRITE_FAILED');
      if(old.tickets)localStorage.removeItem(PENDING_TICKETS_FALLBACK_KEY);
      old.tickets=null;
      if((await mtBackupRollbackRestore(old)).length)throw new Error('RECOVERY_ROLLBACK_FAILED');
    }else throw new Error('UNKNOWN_RECOVERY');
    await storage.finishRecovery(entry.id);
    if(reportNotice){showToast('Заявку відновлено локально. '+reportNotice);return;}
    showToast(entry.kind==='restore'?'Перерване відновлення скасовано':'Перерване збереження завершено');
  };
  async function mtBackupRestore(data){
    if(!MTBackupSystem.validatePayload(data))throw new Error('BAD_PAYLOAD');
    const hasTickets=Array.isArray(data.tickets),hasShifts=Array.isArray(data.shifts),hasSettings=data.settings&&typeof data.settings==='object',hasTools=Array.isArray(data.diagnostics)||Array.isArray(data.networkPoints);
    const nextTickets=hasTickets?mtBackupDedupeById(data.tickets.map((ticket,index)=>mtBackupCleanTicket(JSON.parse(JSON.stringify(ticket)),index)),()=>MTSyncEngineRuntime.uuid()):null;
    const nextShifts=hasShifts?mtBackupDedupeById(data.shifts.map(s=>({id:String(s.id||MTSyncEngineRuntime.uuid()),date:String(s.date||''),hours:Number(s.hours)||0,coworker:String(s.coworker||'Сам')})),()=>MTSyncEngineRuntime.uuid()):null;
    const nextSettings=hasSettings?(typeof securityMergeImportedSettings==='function'?securityMergeImportedSettings(JSON.parse(JSON.stringify(data.settings)),settings):settings):null;
    const nextTools=hasTools?{diagnostics:Array.isArray(data.diagnostics)?JSON.parse(JSON.stringify(data.diagnostics)):undefined,networkPoints:Array.isArray(data.networkPoints)?JSON.parse(JSON.stringify(data.networkPoints)):undefined}:null;
    const photoEntries=data.photoData?Object.entries(data.photoData):[];
    const importedQueue=Object.values(data.syncJournal?.records||{}).filter(x=>x?.head).length;
    if(!await openConfirmModal({title:'Відновити резервну копію?',message:`Буде відновлено: ${[hasTickets?'заявки':'',hasShifts?'зміни':'',hasSettings?'налаштування':'',hasTools?'інструменти':''].filter(Boolean).join(', ')}. Поточні дані відповідного типу буде замінено; секрети та захист входу на цьому пристрої залишаться. Відновлена черга (${importedQueue}) залишиться на паузі.`,confirmLabel:'Відновити',danger:true}))return false;
    // Знімок робимо після підтвердження користувача й до першої заміни даних.
    const previous={
      tickets:hasTickets&&typeof tickets!=='undefined'?JSON.parse(JSON.stringify(tickets||[])):null,
      ticketSnapshot:hasTickets&&typeof syncTicketsSnapshot!=='undefined'?JSON.parse(JSON.stringify(syncTicketsSnapshot||[])):null,
      shifts:hasShifts&&typeof shifts!=='undefined'?JSON.parse(JSON.stringify(shifts||[])):null,
      shiftSnapshot:hasShifts&&typeof syncShiftsSnapshot!=='undefined'?JSON.parse(JSON.stringify(syncShiftsSnapshot||[])):null,
      settings:hasSettings&&typeof settings!=='undefined'?JSON.parse(JSON.stringify(settings||{})):null,
      tools:hasTools&&typeof toolsExportData==='function'?JSON.parse(JSON.stringify(toolsExportData())):null
    };
    const engine=typeof syncEngine==='undefined'?null:syncEngine;
    const affected=key=>(hasTickets&&key.startsWith('ticket:'))||(hasShifts&&key.startsWith('shift:'));
    const report=globalThis.MTDispatcherReport;
    const shiftsFallback=()=>hasShifts && typeof PENDING_SHIFTS_FALLBACK_KEY!=='undefined' &&
      (localStorage.getItem(PENDING_SHIFTS_FALLBACK_KEY)!==null ||
        (typeof hasConfirmedShiftsFallback==='function' && hasConfirmedShiftsFallback()));
    const busy=()=>shiftsFallback() || engine?.loop || Object.entries(engine?.state?.records||{}).some(([key,r])=>affected(key)&&(r.head||r.tail||r.conflict)) ||
      (hasTickets && (report?.status?.().running || (typeof loadPendingTicketsFallback==='function'&&loadPendingTicketsFallback()) ||
        (report?.hasRestoreConflict?.(nextTickets))));
    if(engine?.write) await engine.write.catch(()=>{});
    if(busy() || ((hasTickets||hasShifts)&&typeof syncEngine!=='undefined'&&!engine)){
      showToast('Спершу перевірте черги та аварійні копії. Дані не замінено.');
      return false;
    }
    const original=engine?.state;
    const unchanged=()=>JSON.stringify(previous.tickets)===JSON.stringify(hasTickets?tickets:null) &&
      JSON.stringify(previous.shifts)===JSON.stringify(hasShifts?shifts:null);
    const journal=JSON.parse(JSON.stringify(original||{records:{}}));
    if(data.syncJournal && (!data.syncJournal.records || Array.isArray(data.syncJournal.records) ||
       typeof data.syncJournal.records!=='object')) throw new Error('BAD_JOURNAL');
    for(const key of Object.keys(journal.records)) if(affected(key)) delete journal.records[key];
    for(const [key,row] of Object.entries(data.syncJournal?.records||{})){
      if(affected(key)) journal.records[key]=row;
    }
    if(Object.entries(journal.records).some(([key,row])=>affected(key)&&row?.head))journal.restorePaused=true;
    if(data.dispatcherPending?.length)journal.dispatcherArchive=mtDispatcherBackupRows(original?.dispatcherArchive,data.dispatcherPending);
    engine?.core?.assertInvariants(journal);
    if(!unchanged() || !await mtBackupWritePreRestoreSnapshot() || !unchanged() || busy() || engine?.state!==original){
      showToast('Не вдалося зафіксувати стан перед відновленням. Дані не замінено.');
      return false;
    }
    const journalChanged=hasTickets||hasShifts||hasTools||data.dispatcherPending?.length;
    const checkpoint=journalChanged && engine?.storage?.beginRestore ? engine.storage : null;
    if(checkpoint){
      if(!MTSingleWriterLock.canWrite())return false;
      await checkpoint.beginRestore({
        tickets:previous.tickets,shifts:previous.shifts,shiftSnapshot:previous.shiftSnapshot,
        settings:previous.settings?securitySanitizeSettingsForBackup(previous.settings):null,
        tools:previous.tools
      });
      if(!unchanged() || busy() || engine.state!==original){
        await checkpoint.finishRecovery();
        showToast('Дані змінилися. Відновлення скасовано.');
        return false;
      }
      engine.restoreBlocked=true;
      document.body.inert=true;
    }
    let retainGuard=false;
    const newPhotos=[];
    try{
      if(hasTickets||hasTools){
        for(const [key,value] of photoEntries){
          const existing=typeof photoDbGet==='function'?await photoDbGet(key):null;
          if(existing && existing!==value) throw new Error('PHOTO_CONFLICT');
          if(!existing){if(!await photoDbPut(key,value))throw new Error('PHOTO_WRITE_FAILED');newPhotos.push(key);}
        }
      }
      if(hasTickets){
        tickets=nextTickets;
        await migrateLegacyPhotosToIdb(true);
        syncTicketsSnapshot=JSON.parse(JSON.stringify(nextTickets));
        if(!await saveTicketsLocalOnly() || (typeof loadPendingTicketsFallback==='function' && loadPendingTicketsFallback()))
          throw new Error('TICKET_WRITE_FAILED');
      }
      if(hasShifts){shifts=nextShifts;syncShiftsSnapshot=JSON.parse(JSON.stringify(nextShifts));if(!await saveShiftsLocalOnly() || shiftsFallback())throw new Error('SHIFT_WRITE_FAILED');}
      if(hasSettings){settings=nextSettings;if(saveSettings()===false)throw new Error('SETTINGS_WRITE_FAILED');}
      if(hasTools&&typeof toolsRestoreData==='function')toolsRestoreData(nextTools);
      if(journalChanged){
        if(engine?.state!==original || engine?.loop) throw new Error('SYNC_CHANGED');
        // replaceState validates and persists once, before publishing in memory.
        if(engine) await engine.replaceState(journal,original,{commitRestore:!!checkpoint});
        else if(typeof MTSyncJournalStorage!=='undefined') await MTSyncJournalStorage.save(journal);
        else if(data.syncJournal) throw new Error('NO_JOURNAL');
      }
    }catch(error){
      const rollbackFailed=await mtBackupRollbackRestore(previous);
      if(!rollbackFailed.length&&typeof photoDbDelete==='function'){
        for(const key of newPhotos)try{await photoDbDelete(key);}catch(_e){/* unreferenced photo */ }
      }
      if(checkpoint && !rollbackFailed.length && !shiftsFallback() &&
         !(hasTickets && loadPendingTicketsFallback()))await checkpoint.finishRecovery();
      else if(checkpoint){
        retainGuard=true;
        document.body.textContent='Відновлення перервано. Відкрийте застосунок знову, щоб повернути попередні дані.';
        return false;
      }
      renderTicketsScreen();renderShiftsScreen();renderSettingsScreen();
      showToast(rollbackFailed.length?'❌ Відновлення не вдалося, частину даних не вдалося повернути':'❌ Відновлення не вдалося. Локальні дані повернено');
      if(error instanceof Error) error.restoreReported=true;
      throw error;
    }finally{if(checkpoint){if(!retainGuard)engine.restoreBlocked=false;document.body.inert=false;}}
    renderTicketsScreen();renderShiftsScreen();renderSettingsScreen();showToast('Відновлені дані збережено локально й не відправлено в хмару');return true;
  }
  async function mtBackupMigrateLegacySlots(){
    const raw=localStorage.getItem('autoBackupSlots');if(!raw||!backupDb)return;
    let slots;try{slots=JSON.parse(raw);}catch(_e){return;}if(!Array.isArray(slots)||slots.length>3)return;
    const index=loadDailyBackupIndex();
    for(let i=0;i<slots.length;i++){
      const slot=slots[i],payload={app:'master-tracker',backupVersion:6,exportedAt:new Date(Number(slot?.ts)||Date.now()).toISOString(),tickets:slot?.tickets,shifts:slot?.shifts,settings:{},legacyMigrated:true};
      if(!MTBackupSystem.validatePayload(payload))return;
      const key=`legacy-${Number(slot.ts)||i}`;if(!await backupDbPut(key,payload))return;
      if(!index.some(x=>x?.date===key))index.push({date:key,ts:Number(slot.ts)||Date.now(),ticketsCount:payload.tickets?.length||0,shiftsCount:payload.shifts?.length||0,legacyMigrated:true});
    }
    saveDailyBackupIndex(index.slice(0,DAILY_BACKUP_MAX));localStorage.removeItem('autoBackupSlots');
  }
  async function mtBuildFullRecoveryArchive(password,strict=false){
    if((typeof loadPendingTicketsFallback==='function'&&loadPendingTicketsFallback())||
       (typeof hasConfirmedShiftsFallback==='function'&&hasConfirmedShiftsFallback()))throw new Error('RECOVERY_PENDING');
    if(typeof syncEngine!=='undefined')await syncEngine?.write;
    const tools=typeof toolsExportData==='function'?toolsExportData():{};
    const payload=mtBackupWithJournal({app:'master-tracker',backupVersion:6,exportedAt:new Date().toISOString(),
      tickets:mtBackupSafeExport(tickets),shifts:mtBackupSafeExport(shifts),settings:securitySanitizeSettingsForBackup(settings),
      diagnostics:mtBackupSafeExport(tools.diagnostics||[]),networkPoints:mtBackupSafeExport(tools.networkPoints||[])});
    if(strict&&(!payload.syncJournal?.records||!Array.isArray(payload.tickets)||!Array.isArray(payload.shifts)||
      !Array.isArray(tools.networkPoints)||!Array.isArray(tools.diagnostics)||!settings||
      typeof securityStripSystemSecrets!=='function'))throw new Error('RECOVERY_PENDING');
    const owners=payload.networkPoints.map(p=>({photos:p.photoKeys?.length?p.photoKeys:(p.photoKey?[p.photoKey]:[])}));
    const photos=await collectLocalPhotoData(payload.tickets.concat(owners));
    if(strict&&photos.missingPhotos)throw new Error('MISSING_PHOTOS');
    payload.photoData=photos.photoData;
    if(!MTBackupSystem.validatePayload(payload,'export'))throw new Error('ARCHIVE_INVALID');
    return {envelope:await MTBackupSystem.encrypt(payload,password),missingPhotos:photos.missingPhotos};
  }
  globalThis.mtStartMonthlyDriveBackup=ready=>{
    const stateKey='__monthlyPrivateDriveBackupV1';
    globalThis.MTMonthlyDriveBackup?.start({
      ready:()=>ready()&&!syncEngine?.state?.restorePaused,
      hasPassword:async()=>!!(await mtBackupVaultRead()),
      read:async()=>{
        try{
          const [key,record]=await Promise.all([mtBackupVaultStoredKey(),backupDbGet(stateKey)]);
          if(!key||!record)return null;
          const value=await crypto.subtle.decrypt({name:'AES-GCM',iv:record.iv},key,record.ciphertext);
          return JSON.parse(new TextDecoder().decode(value));
        }catch(_e){return null;}
      },
      write:async state=>{
        try{
          const key=await mtBackupVaultStoredKey();if(!key)return false;
          const iv=crypto.getRandomValues(new Uint8Array(12));
          const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,new TextEncoder().encode(JSON.stringify(state)));
          return await backupDbPut(stateKey,{iv,ciphertext});
        }catch(_e){return false;}
      },
      remove:()=>backupDbDelete(stateKey),
      archive:async()=>{
        const password=await mtBackupVaultRead();if(!password)throw new Error('PASSWORD_REQUIRED');
        const {envelope}=await mtBuildFullRecoveryArchive(password,true);
        return new Blob([JSON.stringify(envelope)],{type:'application/json'});
      }
    });
  };
  exportJsonBackup=async function(opts={}){
    const password=await mtBackupPasswordForExport();if(!password)return;
    try{
      const {envelope,missingPhotos}=await mtBuildFullRecoveryArchive(password);
      const name=`master-tracker-backup-${localDateKey(new Date())}-encrypted.json`;
      const detail=missingPhotos?` Не знайдено фото: ${missingPhotos}. Їх немає в копії.`:'';
      if(!opts.share){mtBackupDownload(envelope,name);showToast('🔐 Бекап зашифровано.'+detail);return;}
      openModal('Зберегти зашифровану копію',`<p>Передайте файл на Google Диск або інший пристрій. Пароль зберігайте окремо.${detail}</p>
        <div class="row wrap"><button type="button" class="btn btn-accent" id="sendRecoveryFileBtn">Поділитися файлом</button>
        <button type="button" class="btn" id="saveRecoveryFileBtn">Завантажити файл</button></div>`,{onOpen:body=>{
        const share=body.querySelector('#sendRecoveryFileBtn'),download=body.querySelector('#saveRecoveryFileBtn');
        const file=typeof File==='function'?new File([JSON.stringify(envelope)],name,{type:'application/json'}):null;
        share.hidden=!file||!(navigator.share&&navigator.canShare?.({files:[file]}));
        share.onclick=async()=>{
          try{await navigator.share({files:[file],title:'Майстер-Трекер: зашифрована копія'});closeModal();}
          catch(e){if(e?.name!=='AbortError')showToast('Спільний доступ недоступний. Завантажте файл.');}
        };
        download.onclick=()=>{mtBackupDownload(envelope,name);closeModal();showToast('Файл завантажено. Перенесіть його за межі телефону.');};
      }});
    }catch(error){
      if(error?.message==='RECOVERY_PENDING'){showToast('Спершу завершіть аварійне збереження заявок або змін. Копію не створено.');return;}
      if(error?.message==='BACKUP_TOO_LARGE'){showToast('Повна копія перевищує 120 МіБ до шифрування. Нову копію не створено. Попередню не змінено.');return;}
      if(error?.message==='ARCHIVE_INVALID'){showToast('Копію не створено: дані або фото перевищують межі архіву. Нічого не видалено.');return;}
      globalThis.MTSafeError?.reportError?.(error,{scope:'backup-export'});showToast('Не вдалося створити зашифрований бекап');
    }
  };
  handleJsonImportFile=async function(file){if(!file)return;if(file.size>MTBackupSystem.MAX_FILE_BYTES){showToast('Файл бекапу завеликий');return;}try{const parsed=JSON.parse(await file.text());let payload;if(parsed?.format===MTBackupSystem.FORMAT){payload=await mtBackupDecryptForImport(parsed);if(!payload)return;}else{if(!MTBackupSystem.validatePayload(parsed))throw new Error('BAD_LEGACY');if(!await openConfirmModal({title:'Імпортувати незашифрований бекап?',message:'Це старий незашифрований файл. Його схема перевірена, але після підтвердження поточні дані відповідного типу можуть бути замінені.',confirmLabel:'Імпортувати',danger:true}))return;payload=parsed;}if(await mtBackupRestore(payload))showToast('✅ Бекап відновлено');}catch(error){globalThis.MTSafeError?.reportError?.(error,{scope:'backup-import'});if(error?.restoreReported)return;showToast('❌ Невірний пароль, пошкоджений або небезпечний файл');}};
  maybeRunDailyBackup=async function(){if(!backupDb)return;try{await mtBackupMigrateLegacySlots();const today=localDateKey(new Date()),index=loadDailyBackupIndex();if(index.some(x=>x?.date===today))return;const tools=typeof toolsExportData==='function'?toolsExportData():{},payload=mtBackupWithJournal({app:'master-tracker',backupVersion:6,exportedAt:new Date().toISOString(),tickets:mtBackupSafeExport(tickets),shifts:mtBackupSafeExport(shifts),settings:securitySanitizeSettingsForBackup(settings),diagnostics:mtBackupSafeExport(tools.diagnostics||[]),networkPoints:mtBackupSafeExport(tools.networkPoints||[]),secretsExcluded:true});if(!await backupDbPut(today,payload))return;const next=index.filter(x=>x?.date!==today);next.unshift({date:today,ts:Date.now(),ticketsCount:tickets.length,shiftsCount:shifts.length});const overflow=next.splice(DAILY_BACKUP_MAX);for(const old of overflow)await backupDbDelete(old.date);saveDailyBackupIndex(next);}catch(error){globalThis.MTSafeError?.reportError?.(error,{scope:'backup-daily-snapshot'});}};
  downloadDailyBackup=async function(dateKey,opts={}){if(opts.silent)return;const payload=await backupDbGet(dateKey);if(!payload){showToast('Бекап не знайдено');return;}const password=await mtBackupPasswordForExport();if(!password)return;try{const clean={app:'master-tracker',backupVersion:6,exportedAt:payload.exportedAt,tickets:mtBackupSafeExport(payload.tickets||[]),shifts:mtBackupSafeExport(payload.shifts||[]),settings:securitySanitizeSettingsForBackup(payload.settings||{}),diagnostics:mtBackupSafeExport(payload.diagnostics||[]),networkPoints:mtBackupSafeExport(payload.networkPoints||[])};if(payload.syncJournal&&typeof payload.syncJournal==='object')clean.syncJournal=JSON.parse(JSON.stringify(payload.syncJournal));if(payload.dispatcherPending?.length)clean.dispatcherPending=mtDispatcherBackupRows(payload.dispatcherPending);mtBackupDownload(await MTBackupSystem.encrypt(clean,password),`master-tracker-backup-${dateKey}-encrypted.json`);showToast('🔐 Щоденний бекап зашифровано');}catch(_e){showToast('Не вдалося зашифрувати бекап');}};
  restoreDailyBackup=async function(dateKey){const payload=await backupDbGet(dateKey);if(!payload){showToast('Бекап не знайдено');return;}try{if(await mtBackupRestore(payload))showToast('✅ Щоденний бекап відновлено');}catch(_e){showToast('Щоденний бекап пошкоджено');}};
}
