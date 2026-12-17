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
