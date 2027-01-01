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
    if(data.backupVersion!==undefined&&![1,2,3,4,5,6,7].includes(data.backupVersion))return false;
    const calendar=s=>{
      if(s===undefined||s==='')return true;
      if(typeof s!=='string')return false;
      const m=/^(\d{2})\.(\d{2})\.(\d{4})$/.exec(s),iso=/^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
      if(!m&&!iso)return false;
      const [d,mo,y]=m?m.slice(1).map(Number):iso.slice(1).reverse().map(Number);
      const dt=new Date(Date.UTC(y,mo-1,d));
      return dt.getUTCDate()===d&&dt.getUTCMonth()===mo-1&&dt.getUTCFullYear()===y;
    };
    const validCollection=value=>Array.isArray(value)&&value.length<=MAX_ITEMS&&value.every(isPlainObject);
    if(data.tickets!==undefined&&!validCollection(data.tickets))return false;
    for(const row of data.tickets||[]){
      for(const key of ['photos','equipment','cables','cableMeasurements','cablePendingMeasurements','networkPointIds','diagnosticHistory'])
        if(row[key]!=null&&!Array.isArray(row[key]))return false;
      if(row.photos?.some(v=>typeof v!=='string'||!v))return false;
      if(row.massIncident!=null&&(!isPlainObject(row.massIncident)||!validCollection(row.massIncident.rows)))return false;
    }
    if(data.shifts!==undefined&&!validCollection(data.shifts))return false;
    if([...(data.tickets||[]),...(data.shifts||[])].some(row=>!calendar(row.date)))return false;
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
  function mtBackupCleanTicket(ticket,index){const source=(ticket&&typeof ticket==='object'&&!Array.isArray(ticket))?ticket:{};const clean=Object.assign(blankTicketObject(),source);
    if(!Object.hasOwn(source,'baseCallFee')&&source.callFee!=null)clean.baseCallFee=source.callFee;
    if(globalThis.MTRestoreFromSheets?.normalizeTicketNumbers){
      try{MTRestoreFromSheets.normalizeTicketNumbers(clean);}
      catch(error){showToast('Некоректне число у копії. Відновлення зупинено.');throw error;}
    }
    if(typeof securityRuntimeSanitizeTicket!=='function')return clean;
    const result=securityRuntimeSanitizeTicket(clean,index);
    if(source.amountUnknown||source.sum==null&&source.type==='Імпорт'){result.sum=null;result.amountUnknown=true;}
    mtRejectLoss(source,result);
    return result;
  }
  // Reject destructive normalisation rather than silently accepting a partial archive.
  function mtRejectLoss(before,after){
    if(typeof before==='string'&&typeof after==='string'&&before.length>after.length)throw Error('FIELD_TRUNCATED');
    if(!before||typeof before!=='object')return;
    if(Array.isArray(before)&&(!Array.isArray(after)||before.length!==after.length))throw Error('ROWS_TRUNCATED');
    for(const [key,value] of Object.entries(before)){
      if(['__proto__','constructor','prototype'].includes(key))throw Error('BAD_KEY');
      if(value!=null&&typeof value==='object'&&after?.[key]==null)throw Error('FIELD_MISSING');
      if(typeof value==='string'&&value.length&&after?.[key]==null)throw Error('FIELD_MISSING');
      mtRejectLoss(value,after?.[key]);
    }
  }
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
  let mtDailyOfferDismissedDate='';
  function mtRenderExternalDailyBackupOffer(dateKey){
    const root=document.getElementById('externalDailyBackupRoot');if(!root)return;
    root.innerHTML='<div class="external-daily-offer"><div class="external-daily-caption">💾 Щоденна зашифрована копія</div><div class="mt-action-grid"><button type="button" class="btn btn-accent btn-sm" id="externalDailyBackupSaveBtn">Зберегти копію без фото</button><button type="button" class="btn btn-sm" id="externalDailyBackupLaterBtn">Пізніше</button></div></div>';
    const button=document.getElementById('externalDailyBackupSaveBtn');
    if(button)button.onclick=async()=>{button.disabled=true;const ok=await downloadExternalDailyBackup({dateKey});if(!ok)button.disabled=false;};
    const later=document.getElementById('externalDailyBackupLaterBtn');
    if(later)later.onclick=()=>{mtDailyOfferDismissedDate=dateKey;mtHideExternalDailyBackupOffer();};
  }
  downloadExternalDailyBackup=async function(opts={}){const dateKey=String(opts.dateKey||localDateKey(new Date()));const password=await mtBackupPasswordForExport();if(!password)return false;try{const payload=mtExternalDailyPayload();if(Object.prototype.hasOwnProperty.call(payload,'photoData'))throw new Error('PHOTO_DATA_FORBIDDEN');const envelope=await MTBackupSystem.encrypt(payload,password);if(!mtBackupDownload(envelope,`master-tracker-daily-${dateKey}-encrypted.json`))throw new Error('DOWNLOAD_FAILED');localStorage.setItem(MT_EXTERNAL_DAILY_BACKUP_DATE_KEY,dateKey);globalThis.mtRecordSettingsBackupReceipt?.('daily');mtHideExternalDailyBackupOffer();showToast('🔐 Щоденний файл копії створено');return true;}catch(error){globalThis.MTSafeError?.reportError?.(error,{scope:'backup-daily-export'});showToast('Не вдалося створити щоденний файл бекапу');return false;}};
  maybeOfferExternalDailyBackup=function(now=new Date()){const today=localDateKey(now);if(localStorage.getItem(MT_EXTERNAL_DAILY_BACKUP_DATE_KEY)===today||mtDailyOfferDismissedDate===today){mtHideExternalDailyBackupOffer();return false;}mtRenderExternalDailyBackupOffer(today);return true;};
  // Незмінна копія поточного стану перед заміною даних. Використовуємо той
  // самий механізм, що й відновлення з Google Sheets, щоб у користувача була
  // точка повернення навіть після невдалого імпорту бекапу.
  async function mtBackupWritePreRestoreSnapshot(){
    try{
      if(typeof MTSheetsRestoreRuntime!=='undefined'&&MTSheetsRestoreRuntime.mtCreatePreRestoreBackup)
        return await MTSheetsRestoreRuntime.mtCreatePreRestoreBackup(true);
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
    if(previous.extras){
      try{await applyExtras(previous.extras);}catch{rollbackFailed.push('чернетки та кошик');}
    }
    return rollbackFailed;
  }
  // Пункт 18 (аудит v91.27): один backup-файл міг містити кілька записів з
  // однаковим ID. Порівняння завжди через String(id), щоб 1 і '1' вважалися
  // дублікатами. Перший запис зберігає свій ID, наступні дублікати отримують
  // новий унікальний ID — жодні дані не втрачаються, але після відновлення в
  // базі не може існувати двох сутностей з однаковим String(id).
  async function mtSeparateCopies(list,kind){
    if(!Array.isArray(list))return list;
    const stable=value=>Array.isArray(value)?value.map(stable):value&&typeof value==='object'?
      Object.fromEntries(Object.keys(value).sort().map(k=>[k,stable(value[k])])):value;
    const seen=new Map(),out=[],conflicts=new Set();
    for(const row of list){
      const id=String(row.id),key=JSON.stringify(stable({...row,id}));
      if(!seen.has(id))seen.set(id,new Set());
      const values=seen.get(id);
      if(values.has(key))continue;
      if(values.size)conflicts.add(id);
      values.add(key);out.push(row);
    }
    if(conflicts.size&&!await openConfirmModal({title:'Конфлікт ID у копії',
      message:kind+' · '+[...conflicts].slice(0,8).join(', ')+'. Рядки відрізняються. Якщо це різні роботи, підтвердьте окремий облік усіх сум і годин. Інакше скасуйте відновлення та звірте файл.',
      confirmLabel:'Обліковувати окремо',danger:true}))return false;
    return out;
  }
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
    if(storage.migrateRecovery)await storage.migrateRecovery();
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
        if(!await ticketsDbPut(entry.after,entry.reports,entry.id))throw new Error('RECOVERY_WRITE_FAILED');
      }
      if(typeof clearRecoveredDraft==='function')await clearRecoveredDraft(entry.id,entry.after);
      // An already committed snapshot may have been delivered before the crash.
      if(!entry.reports?.length&&entry.reportId!=null){
        const ticket=entry.after.find(t=>String(t.id)===String(entry.reportId));
        try{
          const report=globalThis.MTDispatcherReport;
          if(ticket&&report?.ensureRestored)reportNotice=report.queueNotice(await report.ensureRestored(ticket.id));
          else if(current!==JSON.stringify(entry.after)&&ticket&&report?.submit)reportNotice=report.queueNotice(await report.submit(ticket.id,'upsert'));
          else if(current===JSON.stringify(entry.after)||!ticket||!report?.enqueueUpsert?.(ticket))reportNotice='Чергу Таблиці Д не підтверджено.';
        }catch(_error){reportNotice='Чергу Таблиці Д не підтверджено.';}
      }
    }else if(entry.kind==='restore'){
      const old=entry.previous;
      if(old.addedPhotoKeys?.length){
        // Startup recovery precedes opening the normal photo connection.
        const db=await openPhotoDb();
        if(!db)throw Error('PHOTO_DB_UNAVAILABLE');
        try{
          await new Promise((resolve,reject)=>{
            const tx=db.transaction(PHOTO_STORE,'readwrite'),store=tx.objectStore(PHOTO_STORE);
            for(const key of old.addedPhotoKeys)store.delete(key);
            tx.onabort=()=>reject(Error('PHOTO_ROLLBACK'));tx.oncomplete=resolve;
          });
        }finally{db.close();}
      }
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
  async function mtCheckImage(value){
    if(typeof Image==='undefined')return;
    if(!/^data:image\/(png|jpeg|jpg|webp|gif|avif|heic|heif);base64,/i.test(value))throw Error('BAD_PHOTO');
    const img=new Image();img.src=value;await img.decode();
    if(!img.naturalWidth||!img.naturalHeight)throw Error('BAD_PHOTO');
  }
  async function mtCheckImages(data){
    const seen=new Set(),missing=[];
    async function visit(v,k){
      if(typeof v==='string'&&/^(photos?|photoKeys?|originalPhotoKeys)$/.test(k)&&v){
        if(seen.has(v))return;
        seen.add(v);
        if(v.startsWith('idb:')){
          // Never complete a damaged full archive from an unrelated local key.
          const bytes=data.photoData===undefined && data.backupVersion===6 && data.app==='master-tracker'
            ?await photoDbGet(v):data.photoData?.[v];
          if(!bytes){missing.push(v);return;}
          await mtCheckImage(bytes);
        }else await mtCheckImage(v);
      }else if(v&&typeof v==='object'){
        for(const [name,x] of Object.entries(v))await visit(x,Array.isArray(v)?k:name);
      }
    }
    for(const value of Object.values(data.photoData||{}))await mtCheckImage(value);
    await visit(data,'');
    if(!missing.length)return true;
    if(data.photoData!==undefined||data.backupVersion!==6||data.app!=='master-tracker')throw Error('MISSING_PHOTOS');
    return openConfirmModal({title:'Копія без вкладень',message:'Недоступно фото: '+missing.length+'. Відновити без них?',confirmLabel:'Відновити без фото',danger:true});
  }
  async function mtBackupRestore(data,large=null){
    if(!MTBackupSystem.validatePayload(data))throw new Error('BAD_PAYLOAD');
    if(!large&&data.backupVersion===7)throw Error('BAD_FORMAT');
    if(!large&&typeof Image!=='undefined'&&!await mtCheckImages(data))return false;
    if(globalThis.MTSingleWriterLock?.warn?.()===false)return false;
    const hasTickets=Array.isArray(data.tickets),hasShifts=Array.isArray(data.shifts),hasSettings=data.settings&&typeof data.settings==='object',hasTools=Array.isArray(data.diagnostics)||Array.isArray(data.networkPoints);
    const cleaned=hasTickets?data.tickets.map((ticket,index)=>mtBackupCleanTicket(JSON.parse(JSON.stringify(ticket)),index)):null;
    const distinctTickets=large?cleaned:await mtSeparateCopies(cleaned,'Заявки');
    if(distinctTickets===false)return false;
    const nextTickets=large?cleaned:mtBackupDedupeById(distinctTickets,()=>MTSyncEngineRuntime.uuid());
    const importedShifts=hasShifts?data.shifts.map(s=>{
      const text=String(s.hours??'').trim();
      const hours=/^\d+(?:[.,]\d+)?$/.test(text)?Number(text.replace(',','.')):NaN;
      if(!Number.isFinite(hours)||hours>48){showToast('Перевірте години змін у копії');throw Error('INVALID_HOURS');}
      if(s.hourlyRate!=null&&(!Number.isFinite(s.hourlyRate)||s.hourlyRate<0||s.hourlyRate>1e8))throw Error('INVALID_RATE');
      return large?{...s,hours}:{...(s.hourlyRate!=null?{hourlyRate:s.hourlyRate}:{}),id:String(s.id??MTSyncEngineRuntime.uuid()),date:String(s.date||''),hours,coworker:String(s.coworker||'Сам')};
    }):null;
    const distinctShifts=large?importedShifts:await mtSeparateCopies(importedShifts,'Зміни');
    if(distinctShifts===false)return false;
    const nextShifts=large?importedShifts:mtBackupDedupeById(distinctShifts,()=>MTSyncEngineRuntime.uuid());
    if(large){
      for(const [i,t] of data.tickets.entries()){
        if(String(nextTickets[i].id)!==String(t.id)||
          JSON.stringify(MTBackupBlocks.refs(t))!==JSON.stringify(MTBackupBlocks.refs(nextTickets[i])))throw Error('INVALID_ARCHIVE');
      }
      if(JSON.stringify(MTBackupBlocks.refs(data.networkPoints))!==JSON.stringify(MTBackupBlocks.refs(MTToolsCore.sanitizeNetworkPoints(data.networkPoints))))throw Error('INVALID_ARCHIVE');
    }
    const nextSettings=hasSettings?(typeof securityMergeImportedSettings==='function'?securityMergeImportedSettings(JSON.parse(JSON.stringify(data.settings)),settings):settings):null;
    if(data.networkPoints&&typeof MTToolsCore!=='undefined')mtRejectLoss(data.networkPoints,MTToolsCore.sanitizeNetworkPoints(data.networkPoints));
    if(data.diagnostics&&typeof MTToolsCore!=='undefined')mtRejectLoss(data.diagnostics,MTToolsCore.sanitizeDiagnostics(data.diagnostics));
    if(data.settings&&nextSettings)for(const k of ['homePassports','addressNodeLinks','addressBook','cableMeterHistory','cableMeterPendingHistory']){
      if(data.settings[k])mtRejectLoss(data.settings[k],nextSettings[k]);
    }
    const nextTools=hasTools?{diagnostics:Array.isArray(data.diagnostics)?JSON.parse(JSON.stringify(data.diagnostics)):undefined,networkPoints:Array.isArray(data.networkPoints)?JSON.parse(JSON.stringify(data.networkPoints)):undefined}:null;
    const photoEntries=data.photoData?Object.entries(data.photoData):[];
    const importedQueue=Object.values(data.syncJournal?.records||{}).filter(x=>x?.head).length;
    if(!await openConfirmModal({title:'Відновити резервну копію?',message:`Буде відновлено: ${[hasTickets?'заявки':'',hasShifts?'зміни':'',hasSettings?'налаштування':'',hasTools?'інструменти':''].filter(Boolean).join(', ')}. Поточні дані відповідного типу буде замінено; секрети та захист входу на цьому пристрої залишаться. Відновлена черга (${importedQueue}) залишиться на паузі.`,confirmLabel:'Відновити',danger:true}))return false;
    // Знімок робимо після підтвердження користувача й до першої заміни даних.
    if(large&&(!syncEngine?.storage?.beginRestore||!MTSingleWriterLock.canWrite()||ticketsStorageDegraded||!photoDb||!ticketsDb))throw Error('RECOVERY_PENDING');
    const previous={
      extras:large?await extraState():null,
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
    const unchanged=async()=> (!large||(
      JSON.stringify(previous.extras)===JSON.stringify(await extraState())&&
      JSON.stringify(previous.tools)===JSON.stringify(toolsExportData())&&
      JSON.stringify(previous.settings)===JSON.stringify(settings)))&&JSON.stringify(previous.tickets)===JSON.stringify(hasTickets?tickets:null) &&
      JSON.stringify(previous.shifts)===JSON.stringify(hasShifts?shifts:null);
    const journal=JSON.parse(JSON.stringify(original||{records:{}}));
    if(data.syncJournal && (!data.syncJournal.records || Array.isArray(data.syncJournal.records) ||
       typeof data.syncJournal.records!=='object')) throw new Error('BAD_JOURNAL');
    for(const key of Object.keys(journal.records)) if(affected(key)) delete journal.records[key];
    for(const [key,row] of Object.entries(data.syncJournal?.records||{})){
      if(affected(key)){
        journal.records[key]=JSON.parse(JSON.stringify(row));
        for(const task of [journal.records[key].head,journal.records[key].tail]){
          if(task)task.restoreCheck=true;
        }
      }
    }
    if(Object.entries(journal.records).some(([key,row])=>affected(key)&&row?.head))journal.restorePaused=true;
    if(data.dispatcherPending?.length)journal.dispatcherArchive=mtDispatcherBackupRows(original?.dispatcherArchive,data.dispatcherPending);
    engine?.core?.assertInvariants(journal);
    if(!await unchanged() || !await mtBackupWritePreRestoreSnapshot() || !await unchanged() || busy() || engine?.state!==original){
      showToast('Не вдалося зафіксувати стан перед відновленням. Дані не замінено.');
      return false;
    }
    const journalChanged=hasTickets||hasShifts||hasTools||data.dispatcherPending?.length;
    const checkpoint=journalChanged && engine?.storage?.beginRestore ? engine.storage : null;
    if(checkpoint){
      if(!MTSingleWriterLock.canWrite())return false;
      let addedPhotoKeys;
      if(large){
        const revision=globalThis.mtPhotoChanges||0;
        const keys=await new Promise((resolve,reject)=>{
          const req=photoDb.transaction(PHOTO_STORE).objectStore(PHOTO_STORE).getAllKeys();
          req.onsuccess=()=>resolve(new Set(req.result));req.onerror=()=>reject(req.error);
        });
        if(revision!==(globalThis.mtPhotoChanges||0)||!await unchanged()||!MTSingleWriterLock.canWrite())throw Error('CHANGED');
        addedPhotoKeys=MTBackupBlocks.refs(data).filter(k=>!keys.has(k));
      }
      await checkpoint.beginRestore({
        addedPhotoKeys,
        tickets:previous.tickets,shifts:previous.shifts,shiftSnapshot:previous.shiftSnapshot,
        settings:previous.settings?securitySanitizeSettingsForBackup(previous.settings):null,
        tools:previous.tools,extras:previous.extras
      });
      if(!await unchanged() || busy() || engine.state!==original){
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
      if(large){
        // Re-authenticate during the write pass. Immutable keys are add-only.
        const second=await MTBackupBlocks.read(large.file,large.password,validLarge,async(key,value)=>{
          if(!MTSingleWriterLock.canWrite())throw Error('RECOVERY_PENDING');
          await mtCheckImage(value);
          const inserted=await new Promise((resolve,reject)=>{
            const tx=photoDb.transaction(PHOTO_STORE,'readwrite'),store=tx.objectStore(PHOTO_STORE);
            const req=store.get(key);let exists=false;
            req.onsuccess=()=>{
              if(req.result===undefined)store.add(value,key);
              else if(req.result!==value)tx.abort();
              else exists=true;
            };
            tx.onabort=()=>reject(tx.error||Error('PHOTO_CONFLICT'));
            tx.oncomplete=()=>resolve(!exists);
          });
          if(inserted)newPhotos.push(key);
          if(await photoDbGet(key)!==value)throw Error('PHOTO_WRITE_FAILED');
        });
        if(JSON.stringify(safeLarge(second))!==JSON.stringify(data)||!await unchanged()||!MTSingleWriterLock.canWrite())throw Error('CHANGED');
      }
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
      if(large){
        await applyExtras(data.extras);
        const disk=await ticketsDbRead();
        if(disk.status!=='ok'||JSON.stringify(disk.value)!==JSON.stringify(tickets)||
           JSON.stringify(await extraState())!==JSON.stringify(data.extras)||!MTSingleWriterLock.canWrite())throw Error('RESTORE_READBACK');
      }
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
    if(large){
      stopDraftTimer();formTouchedByUser=false;
      mtRenderBackupRecoveryState();
    }
    renderTicketsScreen();renderShiftsScreen();renderSettingsScreen();showToast('Відновлені дані збережено локально й не відправлено в хмару');return true;
  }
  async function mtBackupMigrateLegacySlots(){
    const raw=localStorage.getItem('autoBackupSlots');if(!raw||!backupDb)return;
    let slots;try{slots=globalThis.MTSubscriberVault?MTSubscriberVault.localRead('autoBackupSlots',raw):JSON.parse(raw);}catch(_e){return;}if(!Array.isArray(slots)||slots.length>3)return;
    const index=loadDailyBackupIndex();
    for(let i=0;i<slots.length;i++){
      const slot=slots[i],payload={app:'master-tracker',backupVersion:6,exportedAt:new Date(Number(slot?.ts)||Date.now()).toISOString(),tickets:slot?.tickets,shifts:slot?.shifts,settings:{},legacyMigrated:true};
      if(!MTBackupSystem.validatePayload(payload))return;
      if(!MTSingleWriterLock.warn()||!slot||(!Array.isArray(slot.tickets)&&!Array.isArray(slot.shifts)))return;
      const stamp=Number(slot.ts)||i;
      payload.exportedAt=new Date(stamp).toISOString();
      let key='legacy-'+stamp;
      for(let suffix=1;;suffix++){
        const current=await mtReadBackupStrict(key);
        if(current===undefined){
          if(!await mtAddBackupSlot(key,payload))return;
          if(JSON.stringify(await mtReadBackupStrict(key))!==JSON.stringify(payload))return;
          break;
        }
        if(JSON.stringify(current)===JSON.stringify(payload))break;
        key='legacy-'+stamp+'-'+suffix;
      }
      if(!index.some(x=>x?.date===key))index.push({date:key,ts:Number(slot.ts)||Date.now(),ticketsCount:payload.tickets?.length||0,shiftsCount:payload.shifts?.length||0,legacyMigrated:true});
    }
    saveDailyBackupIndex(index);
    const published=loadDailyBackupIndex();
    if(index.every(x=>published.some(y=>y.date===x.date))&&localStorage.getItem('autoBackupSlots')===raw)
      localStorage.removeItem('autoBackupSlots');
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
    const photos=await collectLocalPhotoData(payload.tickets.concat(owners,typeof mtHomePhotoOwnerRecords==='function'?mtHomePhotoOwnerRecords(payload.settings.homePassports):[]));
    if(strict&&photos.missingPhotos)throw new Error('MISSING_PHOTOS');
    payload.photoData=photos.photoData;
    if(!MTBackupSystem.validatePayload(payload,'export'))throw new Error('ARCHIVE_INVALID');
    return {envelope:await MTBackupSystem.encrypt(payload,password),missingPhotos:photos.missingPhotos};
  }
  const extraKeys=['deletedTickets','naryadQueue','ticketDraft','mtToolsCalculatorDraftV1'];
  async function extraState(){
    const out=Object.fromEntries(extraKeys.map(k=>[k,k==='ticketDraft'?null:JSON.parse(localStorage.getItem(k)||'null')]));
    if(globalThis.MTSubscriberVault)out.deletedTickets=await MTSubscriberVault.reveal(out.deletedTickets,'deletedTickets');
    out.ticketDraft=typeof readTicketDraft==='function'?await readTicketDraft():JSON.parse(localStorage.getItem('ticketDraft')||'null');
    return out;
  }
  async function applyExtras(values){
    for(const k of extraKeys){
      if(k==='ticketDraft'&&typeof writeTicketDraft==='function'){if(!await writeTicketDraft(values[k],true)||JSON.stringify(await readTicketDraft())!==JSON.stringify(values[k]))throw Error('DRAFT_WRITE_FAILED');continue;}
      if(values[k]==null)localStorage.removeItem(k);
      else if(k==='deletedTickets'&&globalThis.MTSubscriberVault)await MTSubscriberVault.localWrite(k,values[k]);
      else localStorage.setItem(k,JSON.stringify(values[k]));
    }
    deletedTickets=values.deletedTickets||[];
    naryadQueue=values.naryadQueue||[];
    toolsCalculatorDraft=values.mtToolsCalculatorDraftV1;
  }
  function safeLarge(data){
    const clean=securityStripSystemSecrets(data);
    const owners=new Set([...(clean.tickets||[]),...(clean.extras?.deletedTickets||[]),clean.extras?.ticketDraft?.state]);
    return JSON.parse(JSON.stringify(clean,function(k,v){
      if(k==='password'&&owners.has(this)&&typeof v==='string')return v;
      return /^(?:password|passphrase|access_token|refresh_token|client_secret|clientSecret|apiKey|token|saveIntent|grant|privateKey|secret|botToken|bearerToken|pendingCloudDelete|syncAction|synced)$/i.test(k)?undefined:v;
    }));
  }
  function uniqueRows(rows){
    return Array.isArray(rows)&&rows.every(x=>x&&['number','string'].includes(typeof x.id)&&String(x.id).trim())&&
      new Set(rows.map(x=>String(x.id))).size===rows.length;
  }
  function validLarge(d){
    const x=d?.extras;
    if(!d||d.app!=='master-tracker'||d.backupVersion!==7||!Number.isFinite(Date.parse(d.exportedAt))||
       !x||!extraKeys.every(k=>Object.hasOwn(x,k))||!Array.isArray(x.naryadQueue)||!Array.isArray(x.deletedTickets)||
       ![...x.naryadQueue,...x.deletedTickets].every(v=>v&&typeof v==='object'&&!Array.isArray(v))||
       ![x.ticketDraft,x.mtToolsCalculatorDraftV1].every(v=>v===null||(v?.state&&typeof v.state==='object'&&!Array.isArray(v.state)))||
       !d.settings||!Array.isArray(d.diagnostics)||!d.syncJournal?.records||Array.isArray(d.syncJournal.records)||
       d.photoData!==undefined||!MTBackupSystem.validatePayload(d))return false;
    if(![d.tickets,d.shifts,d.networkPoints].every(uniqueRows))return false;
    for(const [key,row] of Object.entries(d.syncJournal.records)){
      if(!row||typeof row!=='object'||Array.isArray(row))return false;
      for(const task of [row.head,row.tail])if(task&&(
        key!==task.entity+':'+task.id||!task.requestId||!task.body||
        !Number.isSafeInteger(task.revision)||task.action!==task.body.action||
        !/^(add|delete|update)(Ticket|Shift)$/.test(task.action)))return false;
    }
    if(Object.keys(d.syncJournal.records).some(k=>! /^(ticket|shift):.+/.test(k)))return false;
    MTSyncEngineCore.assertInvariants(d.syncJournal);
    return true;
  }
  async function largeSnapshot(when){
    if(!MTSingleWriterLock.canWrite()||!photoDb||!ticketsDb||ticketsStorageDegraded||
       !syncEngine?.state?.records||syncEngine.restoreBlocked||loadPendingTicketsFallback()||
       hasConfirmedShiftsFallback())throw Error('RECOVERY_PENDING');
    const tools=toolsExportData(),extras=await extraState();
    // Bound metadata before any deep copy, including old embedded images.
    const raw={tickets,shifts,deletedTickets,naryadQueue,extras,settings,tools,records:syncEngine.state.records};
    MTBackupBlocks.refs(raw);
    if(MTBackupSystem.hasUnsafeKeys(raw))throw Error('INVALID_ARCHIVE');
    let chars=0;
    function bound(v){
      if(typeof v==='string')chars+=v.length;
      else if(v&&typeof v==='object')for(const k of Object.keys(v)){chars+=k.length+3;bound(v[k]);}
      if(chars>32*1024**2)throw Error('META_LIMIT');
    }
    bound(raw);
    extras.deletedTickets=deletedTickets;extras.naryadQueue=naryadQueue;
    const data=safeLarge(mtBackupWithJournal({app:'master-tracker',backupVersion:7,exportedAt:when,
      tickets,shifts,settings:securitySanitizeSettingsForBackup(settings),extras,
      diagnostics:tools.diagnostics,networkPoints:tools.networkPoints,secretsExcluded:true}));
    if(!validLarge(data))throw Error('INVALID_ARCHIVE');
    return data;
  }
  async function space(bytes){
    const info=await navigator.storage?.estimate?.();
    if(info&&info.quota-info.usage<bytes+8*1024**2)throw Error('NO_SPACE');
  }
  async function largeDir(){
    if(!navigator.storage?.getDirectory)throw Error('NO_WRITER');
    return (await navigator.storage.getDirectory()).getDirectoryHandle('mt-backup-v2',{create:true});
  }
  const statusLarge=message=>{const el=document.getElementById('largeStatus');if(el)el.textContent=message;};
  async function openLargeWriter(handle){
    if(handle.createWritable)return handle.createWritable();
    if(!window.Worker)throw Error('NO_WRITER');
    const worker=new Worker('./js/backup-writer.js');
    const call=data=>new Promise((resolve,reject)=>{
      const error=reason=>{worker.terminate();reject(Error(reason));};
      worker.onerror=()=>error('NO_WRITER');
      worker.onmessage=e=>e.data===true?resolve():error(e.data);
      try{worker.postMessage(data);}catch{error('NO_WRITER');}
    });
    await call({handle});
    return {write:bytes=>call({bytes}),abort:()=>worker.terminate(),
      close:async()=>{await call({close:true});worker.terminate();}};
  }
  const archiveDates=new WeakMap();
  async function fileReceipt(file,exportedAt){
    const hash=new MTOfflineSHA256();
    const chunk=4*1024*1024;
    for(let i=0;i<file.size;i+=chunk){
      hash.update(new Uint8Array(await file.slice(i,i+chunk).arrayBuffer()));
    }
    return {sha256:hash.digest(),size:file.size,exportedAt:new Date(exportedAt).toISOString()};
  }
  async function makeLarge(handle,password){
    await syncEngine?.write;
    if(await MTSyncJournalStorage.recovery())throw Error('RECOVERY_PENDING');
    if(typeof saveDraftToLocalStorage==='function'&&await saveDraftToLocalStorage()===false)throw Error('DRAFT_WRITE_FAILED');
    const when=new Date().toISOString(),revision=ticketsRevision,photos=globalThis.mtPhotoChanges||0;
    const data=await largeSnapshot(when),initial=JSON.stringify(data);
    const writer=await openLargeWriter(handle);
    let count=0;
    try{
      await MTBackupBlocks.pack(MTBackupBlocks.encode(data,photoDbGet),password,async bytes=>{
        if(bytes.length>1000)await space(bytes.length);
        await writer.write(bytes);count+=bytes.length;
        if(bytes.length>1000)statusLarge('Записано '+Math.ceil(count/1048576)+' МіБ…');
      });
      if(revision!==ticketsRevision||photos!==(globalThis.mtPhotoChanges||0)||JSON.stringify(await largeSnapshot(when))!==initial)
        throw Error('CHANGED');
      await writer.close();
    }catch(e){try{await writer.abort();}catch{}throw e;}
    const file=await handle.getFile();
    statusLarge('Перевіряю всі блоки…');
    await MTBackupBlocks.read(file,password,validLarge);
    archiveDates.set(file,when);
    return file;
  }
  async function spool(name,password){
    const dir=await largeDir(),handle=await dir.getFileHandle(name,{create:true});
    return makeLarge(handle,password);
  }
  async function unlockLarge(file){
    let password=await mtBackupVaultRead();
    if(password){
      try{return {password,data:await MTBackupBlocks.read(file,password,validLarge)};}
      catch(e){if(e.message!=='PASSWORD_OR_DAMAGE')throw e;}
    }
    password=await mtBackupPasswordInteractive(false);
    if(!password)return null;
    return {password,data:await MTBackupBlocks.read(file,password,validLarge)};
  }
  function largeMessage(e){
    return ({
      EXISTS:'Виберіть новий порожній файл, щоб зберегти попередню копію.',
      NO_SPACE:'Бракує місця для безпечної копії.',NO_WRITER:'Цей браузер не підтримує потоковий запис. Спробуйте актуальний Chrome.',
      CHANGED:'Дані змінено під час копіювання. Повторіть збереження.',
      RECOVERY_PENDING:'Спочатку завершіть локальне відновлення.',
      TOO_LARGE:'Перевищено 1 ГіБ.',META_LIMIT:'Дані без фото перевищують 32 МіБ.',
      MISSING_PHOTOS:'Бракує фотографій. Повну копію не створено.',
      UNKNOWN_FORMAT:'Невідомий формат архіву.',PASSWORD_OR_DAMAGE:'Невірний пароль або пошкоджений архів.',
      PHOTO_CONFLICT:'Є інша фотографія з таким самим ключем. Відновлення скасовано.',
      INLINE_PHOTO:'Вбудовані фото потрібно перенести до локальної бази.'
    })[e.message]||(e.name==='QuotaExceededError'?'Бракує місця.':e.name==='AbortError'?'Скасовано.':'Операцію не завершено. Перевірте файл, місце та права запису.');
  }
  let largeBusy=false;
  async function largeTask(job){
    if(largeBusy)return;
    largeBusy=true;statusLarge('Перевіряю…');
    try{await job();}catch(e){statusLarge(largeMessage(e));showToast(largeMessage(e));}
    finally{largeBusy=false;}
  }
  function bindLarge(){
    const save=document.getElementById('largeSave'),open=document.getElementById('largeOpen');
    if(!save||!open)return;
    let url;
    save.onclick=()=>largeTask(async()=>{
      const password=await mtBackupPasswordForExport();if(!password)return statusLarge('Скасовано.');
      document.getElementById('largeDownload').hidden=true;
      document.getElementById('largePick').hidden=true;
      const file=await spool('local.mtbackup',password);
      const prepared=await fileReceipt(file,archiveDates.get(file));
      const name='MT-'+new Date().toISOString().replace(/[:.]/g,'-')+'.mtbackup';
      const link=document.getElementById('largeDownload');
      if(url)URL.revokeObjectURL(url);
      url=URL.createObjectURL(file);link.href=url;link.download=name;link.hidden=false;
      const pick=document.getElementById('largePick');
      pick.hidden=typeof window.showSaveFilePicker!=='function';
      pick.onclick=()=>largeTask(async()=>{
        const dest=await window.showSaveFilePicker({suggestedName:name});
        if((await dest.getFile()).size)throw Error('EXISTS');
        await file.stream().pipeTo(await dest.createWritable());
        const written=await dest.getFile();
        const data=await MTBackupBlocks.read(written,password,validLarge);
        const checked=await fileReceipt(written,data.exportedAt);
        if(checked.sha256!==prepared.sha256)throw Error('CHANGED');
        globalThis.mtRecordSettingsBackupReceipt?.('verified',checked);
        statusLarge('Файл записано й перевірено.');
      });
      globalThis.mtRecordSettingsBackupReceipt?.('large',prepared);
      statusLarge('Копію підготовлено. Збережіть файл і перевірте його через «Перевірити файл».');
    });
    for(const [id,restore] of [['largeVerify',false],['largeRestore',true]]){
      document.getElementById(id).onclick=()=>{
        open.value='';
        open.oncancel=()=>statusLarge('Скасовано.');
        open.onchange=()=>largeTask(async()=>{
          const file=open.files[0];if(!file)return;
          const unlocked=await unlockLarge(file);if(!unlocked)return statusLarge('Скасовано.');
          const {password,data}=unlocked;
          const summary=new Date(data.exportedAt).toLocaleString('uk-UA',{dateStyle:'medium',timeStyle:'short'})+' · заявок '+data.tickets.length+', фото '+MTBackupBlocks.refs(data).length+', змін '+data.shifts.length+', точок '+data.networkPoints.length;
          if(!restore){
            globalThis.mtRecordSettingsBackupReceipt?.('verified',await fileReceipt(file,data.exportedAt));
            return statusLarge('Перевірено: '+summary);
          }
          if(!await openConfirmModal({title:'Замінити локальні дані?',message:summary+'. Новіші зміни, кошик, наряди й чернетки буде замінено. Збережіть поточну копію перед відновленням.',confirmLabel:'Продовжити',danger:true}))return statusLarge('Скасовано.');
          await space(Math.ceil(file.size*1.4));
          const ok=await mtBackupRestore(safeLarge(data),{file,password});
          statusLarge(ok?'Відновлено. Черга на паузі. Відкрийте застосунок знову.':'Скасовано.');
        });
        open.click();
      };
    }
  }
  if(typeof document!=='undefined'&&document.getElementById)bindLarge();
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
      binary:true,
      resume:async()=>{
        try{return await (await (await largeDir()).getFileHandle('drive.mtbackup')).getFile();}
        catch(e){if(e.name==='NotFoundError')return null;throw e;}
      },
      archive:async()=>{
        const password=await mtBackupVaultRead();if(!password)throw new Error('PASSWORD_REQUIRED');
        return spool('drive.mtbackup',password);
      }
    });
  };
  exportJsonBackup=async function(opts={}){
    const password=await mtBackupPasswordForExport();if(!password)return;
    try{
      const {envelope,missingPhotos}=await mtBuildFullRecoveryArchive(password);
      const name=`master-tracker-backup-${localDateKey(new Date())}-encrypted.json`;
      const detail=missingPhotos?` Не знайдено фото: ${missingPhotos}. Їх немає в копії.`:'';
      if(!opts.share){if(!mtBackupDownload(envelope,name))throw Error('DOWNLOAD_FAILED');if(!missingPhotos)globalThis.mtRecordSettingsBackupReceipt?.('json');showToast('🔐 Бекап зашифровано.'+detail);return;}
      openModal('Зберегти зашифровану копію',`<p>Передайте файл на Google Диск або інший пристрій. Пароль зберігайте окремо.${detail}</p>
        <div class="row wrap"><button type="button" class="btn btn-accent" id="sendRecoveryFileBtn">Поділитися файлом</button>
        <button type="button" class="btn" id="saveRecoveryFileBtn">Завантажити файл</button></div>`,{onOpen:body=>{
        const share=body.querySelector('#sendRecoveryFileBtn'),download=body.querySelector('#saveRecoveryFileBtn');
        const file=typeof File==='function'?new File([JSON.stringify(envelope)],name,{type:'application/json'}):null;
        share.hidden=!file||!(navigator.share&&navigator.canShare?.({files:[file]}));
        share.onclick=async()=>{
          try{await navigator.share({files:[file],title:'Майстер-Трекер: зашифрована копія'});if(!missingPhotos)globalThis.mtRecordSettingsBackupReceipt?.('json');closeModal();}
          catch(e){if(e?.name!=='AbortError')showToast('Спільний доступ недоступний. Завантажте файл.');}
        };
        download.onclick=()=>{if(!mtBackupDownload(envelope,name)){showToast('Не вдалося створити файл');return;}if(!missingPhotos)globalThis.mtRecordSettingsBackupReceipt?.('json');closeModal();showToast('Файл створено. Перенесіть його за межі телефону.');};
      }});
    }catch(error){
      if(error?.message==='RECOVERY_PENDING'){showToast('Спершу завершіть аварійне збереження заявок або змін. Копію не створено.');return;}
      if(error?.message==='BACKUP_TOO_LARGE'){showToast('Повна копія перевищує 120 МіБ до шифрування. Нову копію не створено. Попередню не змінено.');return;}
      if(error?.message==='ARCHIVE_INVALID'){showToast('Копію не створено: дані або фото перевищують межі архіву. Нічого не видалено.');return;}
      globalThis.MTSafeError?.reportError?.(error,{scope:'backup-export'});showToast('Не вдалося створити зашифрований бекап');
    }
  };
  handleJsonImportFile=async function(file){if(!file)return;if(file.size>MTBackupSystem.MAX_FILE_BYTES){showToast('Файл бекапу завеликий');return;}try{const parsed=JSON.parse(await file.text());let payload;if(parsed?.format===MTBackupSystem.FORMAT){payload=await mtBackupDecryptForImport(parsed);if(!payload)return;}else{if(!MTBackupSystem.validatePayload(parsed))throw new Error('BAD_LEGACY');if(!await openConfirmModal({title:'Імпортувати незашифрований бекап?',message:'Це старий незашифрований файл. Його схема перевірена, але після підтвердження поточні дані відповідного типу можуть бути замінені.',confirmLabel:'Імпортувати',danger:true}))return;payload=parsed;}if(await mtBackupRestore(payload))showToast('✅ Бекап відновлено');}catch(error){globalThis.MTSafeError?.reportError?.(error,{scope:'backup-import'});if(error?.restoreReported)return;showToast('❌ Невірний пароль, пошкоджений або небезпечний файл');}};
  maybeRunDailyBackup=async function(){if(!backupDb)return;try{if(typeof mtRepairBackupIndex==='function')await mtRepairBackupIndex();await mtBackupMigrateLegacySlots();const today=localDateKey(new Date()),index=loadDailyBackupIndex();if(index.some(x=>x?.date===today))return;const tools=typeof toolsExportData==='function'?toolsExportData():{},payload=mtBackupWithJournal({app:'master-tracker',backupVersion:6,exportedAt:new Date().toISOString(),tickets:mtBackupSafeExport(tickets),shifts:mtBackupSafeExport(shifts),settings:securitySanitizeSettingsForBackup(settings),diagnostics:mtBackupSafeExport(tools.diagnostics||[]),networkPoints:mtBackupSafeExport(tools.networkPoints||[]),secretsExcluded:true});if(!await backupDbPut(today,payload))return;const next=index.filter(x=>x?.date!==today);next.unshift({date:today,ts:Date.now(),ticketsCount:tickets.length,shiftsCount:shifts.length});const overflow=next.filter(x=>/^\d{4}-\d\d-\d\d$/.test(x.date)).slice(DAILY_BACKUP_MAX);
    saveDailyBackupIndex(next.filter(x=>!overflow.includes(x)));
    if(loadDailyBackupIndex().some(x=>x.date===today))for(const old of overflow)await backupDbDelete(old.date);}catch(error){globalThis.MTSafeError?.reportError?.(error,{scope:'backup-daily-snapshot'});}};
  downloadDailyBackup=async function(dateKey,opts={}){if(opts.silent)return;const payload=await backupDbGet(dateKey);if(!payload){showToast('Бекап не знайдено');return;}const password=await mtBackupPasswordForExport();if(!password)return;try{const clean={app:'master-tracker',backupVersion:6,exportedAt:payload.exportedAt,tickets:mtBackupSafeExport(payload.tickets||[]),shifts:mtBackupSafeExport(payload.shifts||[]),settings:securitySanitizeSettingsForBackup(payload.settings||{}),diagnostics:mtBackupSafeExport(payload.diagnostics||[]),networkPoints:mtBackupSafeExport(payload.networkPoints||[])};if(payload.syncJournal&&typeof payload.syncJournal==='object')clean.syncJournal=JSON.parse(JSON.stringify(payload.syncJournal));if(payload.dispatcherPending?.length)clean.dispatcherPending=mtDispatcherBackupRows(payload.dispatcherPending);mtBackupDownload(await MTBackupSystem.encrypt(clean,password),`master-tracker-backup-${dateKey}-encrypted.json`);showToast('🔐 Щоденний бекап зашифровано');}catch(_e){showToast('Не вдалося зашифрувати бекап');}};
  restoreDailyBackup=async function(dateKey){const payload=await backupDbGet(dateKey);if(!payload){showToast('Бекап не знайдено');return;}try{if(await mtBackupRestore(payload))showToast('✅ Щоденний бекап відновлено');}catch(_e){showToast('Щоденний бекап пошкоджено');}};
}
