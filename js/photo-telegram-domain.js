/* Canonical local-photo lifecycle and direct Telegram workflows. */

// CSP intentionally disallows network fetches to data:. Convert only the small,
// explicitly allowed raster-photo subset at the call site; never patch fetch()
// globally, so every non-photo request keeps the browser's native semantics.
const PHOTO_DATA_MAX_URL_CHARS = 16*1024*1024;
const PHOTO_DATA_ALLOWED_RE = /^data:image\/(?:jpeg|jpg|png|webp|gif);base64,([A-Za-z0-9+/=\s]+)$/i;
function photoDataUrlToBlob(dataUrl){
  const source=String(dataUrl||'');
  if(source.length>PHOTO_DATA_MAX_URL_CHARS)throw new TypeError('Photo data URL too large');
  const match=source.match(PHOTO_DATA_ALLOWED_RE);
  if(!match)throw new TypeError('Only safe raster image data URLs are supported');
  const mime=(source.match(/^data:([^;,]+);base64,/i)||[])[1]?.toLowerCase()||'image/jpeg';
  const payload=match[1].replace(/\s/g,'');
  if(!payload)throw new TypeError('Empty photo data URL');
  let binary;
  try{binary=atob(payload);}catch(_error){throw new TypeError('Invalid base64 photo data URL');}
  const bytes=new Uint8Array(binary.length);
  for(let index=0;index<binary.length;index++)bytes[index]=binary.charCodeAt(index);
  return new Blob([bytes],{type:mime});
}
async function photoSourceToBlob(source){
  if(typeof source==='string'&&/^data:/i.test(source))return photoDataUrlToBlob(source);
  const response=await fetch(source);
  return response.blob();
}

async function fetchPhotoFromTelegram(fileId){
  const token = (settings.tgBotToken||'').trim();
  if(!fileId || !token) return null;
  try{
    const infoRes = await fetch(`https://api.telegram.org/bot${token}/getFile?file_id=${encodeURIComponent(fileId)}`);
    const info = await infoRes.json();
    if(!info.ok) return null;
    const fileRes = await fetch(`https://api.telegram.org/file/bot${token}/${info.result.file_path}`);
    const blob = await fileRes.blob();
    return await new Promise(resolve=>{
      const reader = new FileReader();
      reader.onload = ()=> resolve(reader.result);
      reader.onerror = ()=> resolve(null);
      reader.readAsDataURL(blob);
    });
  }catch(e){ globalThis.MTSafeError?.reportError?.(e,{scope:'telegram-photo-backup'}); return null; }
}
async function collectLocalPhotoData(ticketList){
  const photoData = {};
  const photoKeys = new Set();
  (ticketList||[]).forEach(t=>{
    const keys = (t.photos && t.photos.length) ? t.photos : (t.photo ? [t.photo] : []);
    keys.forEach(key=>{ if(String(key||'').startsWith('idb:')) photoKeys.add(key); });
  });
  let missingPhotos = 0;
  for(const key of photoKeys){
    const dataUrl = await photoDbGet(key);
    if(dataUrl) photoData[key] = dataUrl;
    else missingPhotos++;
  }
  return {photoData, missingPhotos};
}
/* Повертає base64 фото за ключем заявки/калькулятора (синхронно, з кешу,
   або асинхронно довантажує з IndexedDB та перемальовує callback-ом).
   tgFallbackFileId — необов'язковий: якщо локально нічого не знайшлось,
   пробуємо дотягнути з Telegram-бекапу (див. fetchPhotoFromTelegram вище). */
function getPhotoCached(photoKey, onLoaded, tgFallbackFileId){
  if(!photoKey) return null;
  if(!String(photoKey).startsWith('idb:')) return photoKey; // старі дані (base64 напряму) — сумісність
  if(photoCache.has(photoKey)) return photoCache.get(photoKey);
  photoDbGet(photoKey).then(async val=>{
    if(!val && tgFallbackFileId){
      val = await fetchPhotoFromTelegram(tgFallbackFileId);
      if(val) await photoDbPut(photoKey, val); // лікуємо локальне сховище під тим самим ключем
    }
    if(val){ photoCacheSet(photoKey, val); if(onLoaded) onLoaded(val); }
  });
  return null;
}
/* Зберігає нове фото (data URL) в IndexedDB, повертає ключ для запису в заявку */
/* Те саме, що getPhotoCached, але як Promise — для місць, де потрібно дочекатись результату (поділитися, тощо) */
async function resolvePhotoAsync(photoKey, tgFallbackFileId){
  if(!photoKey) return null;
  if(!String(photoKey).startsWith('idb:')) return photoKey; // старі дані — сумісність
  if(photoCache.has(photoKey)) return photoCache.get(photoKey);
  let val = await photoDbGet(photoKey);
  if(!val && tgFallbackFileId){
    val = await fetchPhotoFromTelegram(tgFallbackFileId);
    if(val) await photoDbPut(photoKey, val); // лікуємо локальне сховище під тим самим ключем
  }
  if(val) photoCacheSet(photoKey, val);
  return val;
}
async function storePhoto(dataUrl){
  const key = 'idb:' + Date.now() + '_' + Math.random().toString(36).slice(2,8);
  photoCacheSet(key, dataUrl);
  // Якщо IndexedDB відмовив (наприклад, закінчилось місце), ключ не можна
  // лишати в заявці: прев'ю з пам'яткового кешу зникло б після перезапуску.
  const ok = await photoDbPut(key, dataUrl);
  if(!ok){
    photoCache.delete(key);
    showToast('⚠️ Не вдалося зберегти фото на телефон — не закривайте застосунок, спробуйте ще раз');
    return null;
  }
  return key;
}
async function deletePhotoKey(key){
  if(!key || !String(key).startsWith('idb:')) return false;
  if(typeof mtPhotoRetained==='function'&&await mtPhotoRetained(key))return true;
  photoCache.delete(key);
  return await photoDbDelete(key);
}
function clearAllPhotos(){
  photoCache.clear();
  if(!photoDb) return;
  try{
    const tx = photoDb.transaction(PHOTO_STORE, 'readwrite');
    tx.objectStore(PHOTO_STORE).clear();
  }catch(e){ globalThis.MTSafeError?.reportError?.(e,{scope:'telegram-message-delete'}); }
}
/* ---- Щоденні автобекапи — самі знімки (важкі, tickets+shifts) лежать в
   IndexedDB (окрема база, як і фото), а легкий список по датах — у
   localStorage (dailyBackupIndex), щоб швидко малювати список у Налаштуваннях
   без походу в IndexedDB. ---- */

async function migrateLegacyPhotosToIdb(localImport=false){
  if(!photoDb) return;
  let changed = false;
  for(const t of tickets){
    const sourcePhotos = (t.photos && t.photos.length) ? t.photos : (t.photo ? [t.photo] : []);
    if(!sourcePhotos.length) continue;
    const migratedPhotos = [];
    for(const photo of sourcePhotos){
      if(typeof photo==='string' && photo.startsWith('data:')){
        const key = await storePhoto(photo);
        migratedPhotos.push(key || photo); // якщо IndexedDB недоступний, не губимо старе base64-фото
        if(key) changed = true;
      }else if(photo){
        migratedPhotos.push(photo);
      }
    }
    t.photos = migratedPhotos;
    t.photo = migratedPhotos[0] || null;
  }
  if(changed && !localImport) saveTickets();
}

function telegramMessageLink(msgId){
  const chatId = (settings.tgBackupChatId||'').trim();
  if(!chatId || !msgId) return null;
  const internalId = chatId.replace(/^-100/, '').replace(/^-/, '');
  return `https://t.me/c/${internalId}/${msgId}`;
}
function telegramNetworkMessageLink(chatIdValue,msgId){
  const chatId=String(chatIdValue||'').trim();
  if(!/^-100\d+$/.test(chatId)||!Number.isSafeInteger(Number(msgId))||Number(msgId)<1)return null;
  return `https://t.me/c/${chatId.slice(4)}/${Number(msgId)}`;
}
function openTicketInTelegram(id){
  const t = tickets.find(x=>String(x.id)===String(id)); if(!t) return;
  // беремо перше з наявних — розділювач (початок "картки" заявки) як пріоритет,
  // інакше текст, інакше фото чи json — щоб хоч якесь повідомлення знайшлось
  const msgId = t.tgSepMsgId || t.tgTextMsgId || t.tgPhotoMsgId || t.tgJsonMsgId;
  const link = telegramMessageLink(msgId);
  if(!link){ showToast('Цю заявку ще не надіслано в Telegram-групу'); return; }
  window.open(link, '_blank');
}
// NEW: ручний повтор бекапу в Telegram прямо з картки заявки (кнопка ☁️⏳) —
// на випадок, коли автоматична відправка (при збереженні) не долетіла.
function retryTelegramBackup(id){
  const t = tickets.find(x=>String(x.id)===String(id)); if(!t) return;
  showToast('Повторно надсилаю в Telegram…');
  backupTicketToTelegram(t);
}

// NEW: ручний повтор для заявки, чия попередня відправка завершилась
// НЕОДНОЗНАЧНО (відповідь Telegram загубилась). Автоматичний повтор для таких
// заявок вимкнено навмисно — щоб не плодити дублі. Але лишати заявку зовсім без
// копії теж не можна: майстер сам вирішує, чи надіслати ще раз, і бачить
// попередження про можливий дубль. Флаг знімається лише після підтвердження.
async function forceRetryTelegramBackup(id){
  const t = tickets.find(x=>String(x.id)===String(id));
  if(!t) return false;
  if(!(settings.tgBotToken||'').trim() || !(settings.tgBackupChatId||'').trim()){
    showToast('Спочатку налаштуйте токен бота і Chat ID групи-архіву');
    return false;
  }
  const proceed = await openConfirmModal({
    title:'Надіслати копію ще раз?',
    message:'Попередня спроба завершилась невідомо: відповідь Telegram не дійшла. Автоматичний повтор вимкнено, щоб не створити дубль. Якщо надіслати ще раз — у групі може з’явитися ДРУГА копія цієї заявки.',
    confirmLabel:'Надіслати ще раз',
    danger:true
  });
  if(!proceed) return false;
  t.tgBackupAmbiguous = false; // знімаємо блокування лише після явного підтвердження
  t.tgBackupPending = true;
  await saveTicketsLocalOnly();
  let ok = false;
  try{
    ok = await backupTicketToTelegram(t);
  }catch(error){
    globalThis.MTSafeError?.reportError?.(error,{scope:'telegram-manual-retry'});
  }
  showToast(ok ? '✅ Копію надіслано в групу-архів' : 'Не вдалося надіслати копію — спробуйте пізніше', ok ? 2200 : 4000);
  return !!ok;
}

/* ---- Надіслати заявку диспетчеру через бота (за вимогою, з кнопки) ----
   На відміну від резервного копіювання нижче — це не тихий фон, а явна дія
   майстра: показуємо тост про успіх/помилку. Використовує той самий бот
   (tgBotToken), але окремий chat_id — особистий чат диспетчера. */
async function sendToTelegramChat(chatId, text, photoKey, tgFileId){
  const token = (settings.tgBotToken||'').trim();
  if(!token || !chatId) return {ok:false, reason:'не налаштовано токен/chat_id'};
  if(String(text||'').length>4096)return {ok:false,rejected:true,reason:'Текст перевищує 4096 символів. Скопіюйте повний звіт.'};
  try{
    const msgRes = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method:'POST', headers:{'Content-Type':'application/json'},
      signal:globalThis.AbortSignal?.timeout?.(30000),body:JSON.stringify({chat_id:chatId,text:String(text||'')})
    });
    const msgData = await msgRes.json();
    if(!msgRes.ok||msgData.ok!==true||!Number.isSafeInteger(msgData.result?.message_id)||msgData.result.message_id<1||
       String(msgData.result?.chat?.id)!==String(chatId).trim())
      return {ok:false,rejected:msgData.ok===false&&msgRes.status<500, reason: msgData.description || 'sendMessage failed'};
    if(photoKey){
      const photoData = await resolvePhotoAsync(photoKey, tgFileId);
      if(photoData){
        const blob = await photoSourceToBlob(photoData);
        const form = new FormData();
        form.append('chat_id', chatId);
        form.append('photo', blob, 'foto.jpg');
        const photoRes = await fetch(`https://api.telegram.org/bot${token}/sendPhoto`, {method:'POST', body: form});
        const photoResult = await photoRes.json();
        if(!photoResult.ok) return {ok:false, reason:photoResult.description || 'sendPhoto failed'};
      }
    }
    return {ok:true,chatId:String(chatId),messageId:Number(msgData.result?.message_id)||0};
  }catch(e){ return {ok:false, reason:String(e)}; }
}
// NEW: список налаштованих диспетчерів — {name, chatId}, тільки ті, де chatId заповнено
function getConfiguredDispatchers(){
  return (settings.tgDispatchers||[]).filter(d=>d.chatId && d.chatId.trim());
}
// Якщо диспетчер один — шле одразу йому. Якщо два — питає, кому саме
// (конкретному або обом), через маленьку модалку з кнопками-іменами.
function chooseDispatcherAndSend(sendFn,restore=null){
  const list = getConfiguredDispatchers();
  if(!settings.tgBotToken || !list.length){ showToast('Спочатку вкажіть токен бота і Chat ID хоча б одного диспетчера в Налаштуваннях'); return; }
  if(list.length===1){ sendFn([list[0].chatId]); return; }
  openModal('Кому надіслати?', `
    <div class="row wrap" style="gap:8px; flex-direction:column;">
      ${list.map((d,i)=>`<button type="button" class="btn btn-block dispatcher-choice-btn" data-idx="${i}">✈️ ${escapeHtml(d.name || ('Диспетчер '+(i+1)))}</button>`).join('')}
      <button type="button" class="btn btn-accent btn-block" id="dispatcherChoiceAllBtn">✈️ Обом одразу</button>
    </div>
  `, {onClose:restore,onBack:restore,onOpen: (root)=>{
    root.querySelectorAll('.dispatcher-choice-btn').forEach(btn=>{
      btn.addEventListener('click', ()=>{ closeModal(); restore?.(); sendFn([list[Number(btn.dataset.idx)].chatId]); });
    });
    document.getElementById('dispatcherChoiceAllBtn').addEventListener('click', ()=>{ closeModal(); restore?.(); sendFn(list.map(d=>d.chatId)); });
  }});
}
function dispatcherTicketText(text){
  // share-domain loads before this script. Fail closed if that contract breaks.
  return typeof dispatcherForwardText==='function' ? dispatcherForwardText(text) : '';
}
const mtForwardBusy=new Map(),mtForwardMemory=new Map();
async function mtForwardOne(id,chat,text){
  const raw=JSON.stringify([id,chat,text]);
  if(mtForwardBusy.has(raw))return mtForwardBusy.get(raw);
  const task=(async()=>{
    const durable=!!globalThis.crypto?.subtle&&typeof TextEncoder!=='undefined'&&typeof localStorage!=='undefined';
    const key=durable?'mtForward:'+Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw))),b=>b.toString(16).padStart(2,'0')).join(''):raw;
    const previous=durable?localStorage.getItem(key):mtForwardMemory.get(key);
    if(previous==='sent')return {ok:true,previous:true};
    if(previous==='unknown'){
      if(typeof openConfirmModal!=='function'||!await openConfirmModal({title:'Перевірте Telegram',message:'Попередню доставку не підтверджено. Повторити лише якщо повідомлення відсутнє?',confirmLabel:'Повторити',danger:true}))
        return {ok:false,reason:'Доставка невідома'};
    }
    const save=value=>{
      if(durable){if(value)localStorage.setItem(key,value);else localStorage.removeItem(key);}
      else if(value)mtForwardMemory.set(key,value);else mtForwardMemory.delete(key);
    };
    save('unknown');
    const result=await sendToTelegramChat(chat,text,null,null);
    if(result.ok)save('sent');
    else if(result.rejected)save(null);
    return result;
  })().catch(()=>({ok:false,reason:'Перевірте сховище й чат'}));
  mtForwardBusy.set(raw,task);
  try{return await task;}finally{mtForwardBusy.delete(raw);}
}
async function mtForward(id,chatIds,text){
  if(!text||text.length>4096){showToast(text?'Текст завеликий для Telegram. Скопіюйте повний текст.':'Немає що надсилати');return;}
  const ids=[...new Set(chatIds.map(x=>String(x).trim()))].filter(Boolean);
  if(!ids.length){showToast('Перевірте отримувачів');return;}
  showToast('Надсилаю диспетчеру…');
  const results=await Promise.all(ids.map(chat=>mtForwardOne(id,chat,text)));
  const count=results.filter(r=>r.ok).length;
  showToast(count===ids.length?(results.every(r=>r.previous)?'Цей текст уже надіслано.':'✅ Надіслано диспетчеру!'):
    `Надіслано ${count} з ${ids.length}. ${results.find(r=>!r.ok)?.reason||''}`);
}
async function sendTicketToDispatcher(id,restore=null){
  const t=tickets.find(x=>String(x.id)===String(id));if(!t)return;
  return chooseDispatcherAndSend(chatIds=>mtForward(String(id),chatIds,dispatcherTicketText(t.content)),restore);
}
async function sendCurrentTicketToDispatcher(){
  syncFormToState();
  const text = dispatcherTicketText(getCurrentTicketText());
  return chooseDispatcherAndSend(chatIds=>mtForward(String((typeof calcState!=='undefined'&&calcState?.id)||'draft'),chatIds,text));
}

/* ---- Резервне копіювання заявок у закриту Telegram-групу ----
   Не замінює локальне зберігання (фото й далі лежать в IndexedDB як завжди),
   а лише додатково дублює ПОВНІ дані заявки в групу. На кожне збереження
   (і нової заявки, і редагування вже наявної) — спочатку видаляє попередні
   повідомлення цієї заявки в групі (якщо вони були), потім надсилає свіжі:
   текст, фото (якщо є) і повний JSON-знімок усіх полів заявки окремим
   файлом — так група завжди показує АКТУАЛЬНИЙ стан, а не застарілу версію
   після редагування, і жодне поле не губиться (навіть те, чого нема в тексті:
   логін/пароль, вулиця/будинок/квартира, теги, geo-посилання тощо).
   Спрацьовує лише якщо в Налаштуваннях заповнені tgBotToken і tgBackupChatId,
   інакше нічого не робить. Не блокує збереження заявки — викликається без await. */
// Telegram не дає видалити частину повідомлень ніколи (ліміт віку, права в
// групі, невірний message_id). Такі відмови не можна крутити вічно: вони
// відрізняються від тимчасових (мережа, 429, 5xx), які має сенс повторити.
const MT_TG_CLEANUP_MAX_ATTEMPTS = 3;
function telegramDeleteFailureIsPermanent(response, data){
  const status=Number(response&&response.status)||0;
  if(status===429||status>=500) return false;
  const description=String((data&&data.description)||'');
  if(/retry after|too many requests|flood/i.test(description)) return false;
  if(status===400||status===403) return true;
  return /can't be deleted|not enough rights|message_id_invalid|chat_admin_required|bot was kicked|forbidden/i.test(description);
}
async function deleteTicketTelegramMessages(t, token, chatId){
  // tgPhotoMsgIds — усі повідомлення з фото (з v91.32 — включно з альбомами
  // sendMediaGroup по до 10 id за chunk), tgPhotoMsgId лишається
  // як дублікат першого для сумісності зі старими заявками, тож не дублюємо його
  // в списку, якщо він вже є в масиві.
  const photoIds = (t.tgPhotoMsgIds && t.tgPhotoMsgIds.length) ? t.tgPhotoMsgIds : [t.tgPhotoMsgId].filter(Boolean);
  const ids = [t.tgSepMsgId, t.tgTextMsgId, ...photoIds, t.tgJsonMsgId].filter(Boolean);
  const failedIds=[], permanentIds=[];
  for(const msgId of ids){
    try{
      const response=await fetch(`https://api.telegram.org/bot${token}/deleteMessage`, {
        method:'POST', headers:{'Content-Type':'application/json'},
        body: JSON.stringify({chat_id: chatId, message_id: msgId})
      });
      let data={};try{data=await response.json();}catch(_e){data={};}
      if(data.ok||/message to delete not found/i.test(String(data.description||'')))continue;
      if(telegramDeleteFailureIsPermanent(response,data))permanentIds.push(Number(msgId));
      else failedIds.push(Number(msgId));
    }catch(e){failedIds.push(Number(msgId));}
  }
  t.tgSepMsgId = null; t.tgTextMsgId = null; t.tgPhotoMsgId = null; t.tgJsonMsgId = null; t.tgPhotoMsgIds = []; t.tgPhotoFileIds = [];
  return{ok:failedIds.length===0&&permanentIds.length===0,failedIds,permanentIds};
}
/* NEW: для бекапу в групу текст має бути ПОВНИМ — на відміну від t.content
   (який навмисно без приватної примітки/геолокації/логіна-пароля, бо саме
   t.content летить диспетчеру при "Поділитися"/"Диспетчеру"). Тут же це ваш
   особистий архів, тож дописуємо все, чого не вистачає в звичайному тексті. */
function buildTelegramBackupText(t){
  const extra = [];
  if(t.masterNote) extra.push(`🔒 Тільки для вас: ${t.masterNote}`);
  const geoUrl=typeof MTToolsCore!=='undefined' ? MTToolsCore.googleMapsUrl(t) : (t.geoLink||'');
  if(geoUrl && !String(t.content||'').includes(geoUrl)) extra.push(`📍 Геолокація: ${geoUrl}`);
  if(t.login) extra.push(`👤 Логін: ${t.login}`);
  if(t.password) extra.push(`🔑 Пароль: ${t.password}`);
  if(!extra.length) return t.content || '';
  return `${t.content||''}\n------------------\n${extra.join('\n')}`;
}
// NEW: на мобільній мережі (перемикання 4G/3G, слабкий сигнал) fetch до Telegram
// інколи обривається саме в очікуванні відповіді — хоча повідомлення вже дійшло
// й показалось у групі. Одна швидка повторна спроба закриває більшість таких
// випадків, не роблячи бекап відчутно повільнішим.
async function fetchWithRetry(url, opts, retries=1){
  // NEW: без таймауту цей fetch міг висіти нескінченно довго на поганому
  // зв'язку — Telegram-бекап відбувається у фоні (не блокує збереження
  // заявки), але без ліміту такі "зависші" запити накопичувались би без
  // кінця. 15с — цього достатньо навіть для повільного 3G, але не дає
  // запиту висіти вічно на мертвому з'єднанні.
  const controller = new AbortController();
  const timeoutId = setTimeout(()=> controller.abort(), 15000);
  try{
    return await fetch(url, {...opts, signal: controller.signal});
  }catch(e){
    // sendMediaGroup додає альбом ЦІЛІКОМ однією відповіддю — але так само, як
    // sendPhoto/sendMessage/sendDocument, відповідь може загубитися в дорозі:
    // без прапорця ambiguous такий обрив призводив би до другого альбому поруч
    // зі старим після ручного повтору.
    if(/\/send(?:Message|Photo|Document|MediaGroup)(?:\?|$)/i.test(url)){e.telegramAmbiguous=true;throw e;}
    if(retries<=0) throw e;
    await new Promise(r=>setTimeout(r, 800));
    return fetchWithRetry(url, opts, retries-1);
  } finally { clearTimeout(timeoutId); }
}
async function editTelegramTextMessage(chatId,messageId,text){
  if(String(text||'').length>4096)return {ok:false,reason:'Текст завеликий для Telegram'};
  const token=(settings.tgBotToken||'').trim();
  if(!token||!chatId||!messageId)return{ok:false,reason:'не налаштовано Telegram reference'};
  try{
    const response=await fetch(`https://api.telegram.org/bot${token}/editMessageText`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({chat_id:chatId,message_id:Number(messageId),text:String(text||'')})});
    const data=await response.json();
    if(data.ok||/message is not modified/i.test(String(data.description||'')))return{ok:true,chatId:String(chatId),messageId:Number(messageId)};
    return{ok:false,reason:data.description||'editMessageText failed'};
  }catch(error){return{ok:false,reason:String(error)};}
}
async function sendTelegramPhotoMessage(chatId,photoKey,caption=''){
  const token=(settings.tgBotToken||'').trim();
  if(!token||!chatId||!photoKey)return{ok:false,reason:'не налаштовано Telegram photo'};
  try{
    const photoData=await resolvePhotoAsync(photoKey,null);if(!photoData)return{ok:false,reason:'локальне фото недоступне'};
    const blob=await photoSourceToBlob(photoData),form=new FormData();
    form.append('chat_id',String(chatId));form.append('photo',blob,'network-point.jpg');
    if(String(caption||'').length>1024)return {ok:false,reason:'Підпис задовгий для Telegram'};
    if(caption)form.append('caption',String(caption));
    const response=await fetch(`https://api.telegram.org/bot${token}/sendPhoto`,{method:'POST',body:form}),data=await response.json();
    if(!data.ok)return{ok:false,reason:data.description||'sendPhoto failed'};
    return{ok:true,chatId:String(chatId),messageId:Number(data.result?.message_id)||0};
  }catch(error){return{ok:false,reason:String(error)};}
}
async function deleteTelegramMessageById(chatId,messageId){
  const token=(settings.tgBotToken||'').trim();
  if(!token||!chatId||!messageId)return{ok:false,reason:'не налаштовано Telegram reference'};
  try{
    const response=await fetch(`https://api.telegram.org/bot${token}/deleteMessage`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({chat_id:String(chatId),message_id:Number(messageId)})}),data=await response.json();
    return data.ok?{ok:true}:{ok:false,reason:data.description||'deleteMessage failed'};
  }catch(error){return{ok:false,reason:String(error)};}
}
function telegramRetryAfterMs(response, data){
  const jsonSeconds=Number(data && data.parameters && data.parameters.retry_after);
  const header=response?.headers?.get?.('Retry-After');
  const headerSeconds=Number.isFinite(Number(header))?Number(header):(Date.parse(header)-Date.now())/1000;
  const seconds=Number.isFinite(jsonSeconds)&&jsonSeconds>0?jsonSeconds:headerSeconds;
  return Math.max(1000,(Number.isFinite(seconds)&&seconds>0?seconds:2)*1000,Number.isFinite(headerSeconds)?headerSeconds*1000:0);
}
async function telegramBackupFetchJson(url, opts, ticket, rateRetries=2){
  const create=/\/send(?:Message|Photo|Document|MediaGroup)(?:\?|$)/i.test(url);
  const ambiguous=()=>Object.assign(Error('TELEGRAM_UNKNOWN'),{telegramAmbiguous:create});
  if(ticket.tgRetryAt>Date.now())throw Error('TELEGRAM_RATE_LIMIT');
  if(create){
    ticket.tgBackupAmbiguous=true;
    if(await saveTicketsLocalOnly()===false)throw Error('LOCAL_STATE');
  }
  const response=await fetchWithRetry(url,opts);
  let data;
  try{data=await response.json();}catch{if(response.status!==429)throw ambiguous();data={};}
  if(response.status!==429&&Number(data?.error_code)!==429){
    if(create){
      const album=url.includes('/sendMediaGroup');
      const messages=album?data?.result:[data?.result];
      const count=album?JSON.parse(opts.body.get('media')).length:1;
      if((response.status>=500&&!(data?.ok===false&&data.error_code===response.status))||data?.ok!==false&&(data?.ok!==true||response.ok===false||
         !Array.isArray(messages)||messages.length!==count||new Set(messages.map(m=>m?.message_id)).size!==count||
         messages.some(m=>!Number.isSafeInteger(m?.message_id)||m.message_id<=0)))throw ambiguous();
      ticket.tgBackupAmbiguous=false;
    }
    return data;
  }
  if(create)ticket.tgBackupAmbiguous=false;
  const current=tickets.find(item=>String(item.id)===String(ticket.id));
  const delay=telegramRetryAfterMs(response,data);
  if(current&&delay>60000){
    current.tgRetryAt=Date.now()+delay;
    await saveTicketsLocalOnly();
    throw Error('TELEGRAM_RATE_LIMIT');
  }
  if(rateRetries<=0 || !current || current.tgBackupPending!==true) throw new Error('TELEGRAM_RATE_LIMIT');
  await new Promise(resolve=>setTimeout(resolve,telegramRetryAfterMs(response,data)));
  const stillPending=tickets.find(item=>String(item.id)===String(ticket.id));
  if(!stillPending || stillPending.tgBackupPending!==true) throw new Error('TELEGRAM_RETRY_CANCELLED');
  return telegramBackupFetchJson(url,opts,stillPending,rateRetries-1);
}
async function editTelegramBackupTextMessage(ticket,chatId,messageId,text){
  if(String(text||'').length>4096)throw Error('TELEGRAM_TEXT_TOO_LONG');
  const token=(settings.tgBotToken||'').trim(),data=await telegramBackupFetchJson(`https://api.telegram.org/bot${token}/editMessageText`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({chat_id:chatId,message_id:Number(messageId),text:String(text||'')})},ticket);
  return data.ok||/message is not modified/i.test(String(data.description||''));
}
/* v91.33: редагування JSON-документа НА МІСЦІ (editMessageMedia, document→
   document) — позиція повідомлення в каналі не змінюється, блок заявки лишається
   єдиним при редагуванні лише тексту/полів. Повторна загрузка того самого
   вмісту ідемпотентна, тому окремого ambiguous-прапорця не потребує. */
async function editTelegramBackupDocumentMessage(ticket,chatId,messageId,jsonBlob,filename){
  const token=(settings.tgBotToken||'').trim(),form=new FormData();
  form.append('chat_id',String(chatId));
  form.append('message_id',String(Number(messageId)));
  form.append('media',JSON.stringify({type:'document',media:'attach://document'}));
  form.append('document',jsonBlob,filename);
  const data=await telegramBackupFetchJson(`https://api.telegram.org/bot${token}/editMessageMedia`,{method:'POST',body:form},ticket);
  return data.ok||/message is not modified/i.test(String(data.description||''));
}
// Серіалізуємо backup по stable id. Наступний запит завжди дістає заявку
// наново з tickets уже після попереднього завершення: save/edit може замінити
// tickets[idx] новим об'єктом, тож старе async-посилання не можна продовжувати.
const telegramBackupQueues = new Map();
let telegramBackupGlobalQueue = Promise.resolve();
function enqueueTelegramBackupGlobal(job){
  const queued=telegramBackupGlobalQueue.catch(()=>{}).then(job);
  telegramBackupGlobalQueue=queued.catch(()=>{});
  return queued;
}
function backupTicketToTelegram(ticket, options){
  const id = ticket && ticket.id;
  if(id === undefined || id === null) return Promise.resolve(false);
  const key = String(id);
  const pendingOnly = !!(options && options.pendingOnly);
  const previous = telegramBackupQueues.get(key) || Promise.resolve();
  const job = previous.catch(()=>{}).then(()=>enqueueTelegramBackupGlobal(()=>{
    const current = tickets.find(x=>String(x.id)===key);
    if(pendingOnly && (!current || current.tgBackupPending !== true)) return false;
    if(current?.tgBackupAmbiguous===true)return false;
    return current ? backupTicketToTelegramNow(current) : false;
  }));
  let tracked;
  tracked = job.finally(()=>{
    if(telegramBackupQueues.get(key) === tracked) telegramBackupQueues.delete(key);
  });
  telegramBackupQueues.set(key, tracked);
  return tracked;
}
async function retryPendingTelegramBackups(){
  if(!navigator.onLine) return;
  const pendingIds = tickets
    .filter(t=>t && t.tgBackupPending === true && t.content)
    .map(t=>String(t.id));
  for(const id of pendingIds){
    if(!navigator.onLine) break;
    const current = tickets.find(t=>String(t.id)===id);
    if(!current || current.tgBackupPending !== true) continue;
    try{ await backupTicketToTelegram(current, {pendingOnly:true}); }catch(_e){}
  }
}
async function backupTicketToTelegramNow(t){
  const token = (settings.tgBotToken||'').trim();
  const chatId = (settings.tgBackupChatId||'').trim();
  if(!token || !chatId || !t) return false;
  if(t.tgBackupAmbiguous===true||t.tgRetryAt>Date.now())return false;
  if(globalThis.navigator?.onLine===false){t.tgBackupPending=true;await saveTicketsLocalOnly();return false;}
  const photoCaptionBase = `${t.date||''} ${t.time||''} ${t.city||''} ${t.street||''} ${t.house||''}`.trim();
  if(t.photos?.length&&photoCaptionBase.length+2*String(t.photos.length).length+4>1024){
    globalThis.showToast?.('Підпис фото завеликий для Telegram. Перевірте адресу перед надсиланням.');return false;
  }
  if(t.content&&buildTelegramBackupText(t).length>4096){
    globalThis.showToast?.('Текст архіву перевищує 4096 символів. Скоротіть його перед відправленням.');return false;
  }
  t.tgBackupPending = true;
  await saveTicketsLocalOnly();
  /* v91.33: Telegram НЕ ВМІЄ переміщувати повідомлення — усе, що надсилається
     новим (sendMessage/sendMediaGroup/sendDocument), з'являється в КІНЦІ каналу.
     Тому EDIT не можна робити «гибридно» (щось редагувати на старому місці, щось
     дописувати в кінець): блок заявки візуально розривається — текст лишається
     на позиції піврічної давнини, а нові фото опиняються ПІСЛЯ наступних заявок
     (реальний кейс «Бахан Завоз LNET» від 16.09.2026). Якщо хоча б одну частину
     доводиться створювати заново — переносимо ВСЮ копію в кінець ОДНИМ блоком:
     новий розділювач + повний текст + медіа + JSON; СТАРА копія лишається
     недоторканою до підтвердженого успіху, потім видаляється повністю.
     In-place (без переносу) можливо лише коли ВСІ частини редагуються на місці:
     фото не змінювались (альбом чіпати не треба), JSON є і вміє редагуватись
     через editMessageMedia. */
  const photosToSendNow = (t.photos && t.photos.length) ? t.photos : (t.photo ? [t.photo] : []);
  const photoKeysNow=photosToSendNow.map(String),savedPhotoKeysNow=(t.tgPhotoKeys||[]).map(String);
  const reusedPhotosNow=photoKeysNow.length===savedPhotoKeysNow.length&&photoKeysNow.every((key,index)=>key===savedPhotoKeysNow[index])&&(t.tgPhotoMsgIds||[]).length===photoKeysNow.length;
  const hasOldCopy=!!(t.tgSepMsgId||t.tgTextMsgId||t.tgPhotoMsgId||(t.tgPhotoMsgIds||[]).length||t.tgJsonMsgId);
  const inPlacePossible=reusedPhotosNow&&!!t.tgJsonMsgId&&t.tgJsonInPlaceUnsupported!==true
    /* незавершений перенос (є durable-знімок старого блоку) ОБОВ'ЯЗКОВО
       докінчується переносом: інакше стара копія з знімка могла б лишитися
       назавжди (наприклад, якщо користувач повернув фото назад після
       kill/reload посередині переносу). */
    &&!t.tgBackupMoveOldMsgIds;
  const moveBlock=hasOldCopy&&!inPlacePossible;
  if(Array.isArray(t.tgBackupCleanupMsgIds)&&t.tgBackupCleanupMsgIds.length){
    // Повторюємо видалення лише для тих id, які ще можна видалити. Постійні
    // відмови Telegram (вік повідомлення, права в групі) не мають блокувати
    // надсилання нової копії — інакше бекап заявки зупиняється назавжди.
    const attempted=t.tgBackupCleanupMsgIds.slice();
    const cleanup=await deleteTicketTelegramMessages({tgPhotoMsgIds:attempted},token,chatId);
    const attempts=Object.assign({},t.tgBackupCleanupAttempts||{});
    const stale=new Set((t.tgBackupStaleMsgIds||[]).map(Number));
    const retryIds=[];
    for(const rawId of attempted){
      const id=Number(rawId),key=String(id);
      if(cleanup.permanentIds.includes(id)){stale.add(id);delete attempts[key];continue;}
      if(cleanup.failedIds.includes(id)){
        const count=Number(attempts[key]||0)+1;
        if(count>=MT_TG_CLEANUP_MAX_ATTEMPTS){stale.add(id);delete attempts[key];}
        else{attempts[key]=count;retryIds.push(id);}
      }
    }
    t.tgBackupCleanupMsgIds=retryIds;t.tgBackupCleanupAttempts=attempts;
    const previousStale=(t.tgBackupStaleMsgIds||[]).map(Number), staleList=[...stale];
    t.tgBackupStaleMsgIds=staleList;
    // Фікс v91.31: pending скидаємо лише коли в заявки є підтверджена копія.
    // Для залишків НЕВДАЛОЇ спроби (tgBackedUp=false) заявка все ще не має
    // бекапу — автоматичний повтор має лишитися активним.
    t.tgBackupPending=retryIds.length>0||t.tgBackedUp!==true;
    await saveTicketsLocalOnly();refreshTicketCardDom(t.id);
    // Актуальна копія вже надіслана раніше — цей блок лише прибирає старіші
    // повідомлення. Тому жодних нових JSON заради очистки не створюємо: або
    // повторюємо видалення пізніше (тимчасова відмова), або чесно лишаємо
    // стару копію в групі й кажемо про це один раз.
    if(!retryIds.length&&staleList.some(id=>!previousStale.includes(id)))showToast('⚠️ Стару копію в Telegram не вдалося видалити — вона може лишитися в групі');
    // Фікс v91.31: після успішного прибирання залишків НЕВДАЛОЇ спроби
    // продовжуємо ПОВНУ відправку одразу (заявка досі без бекапу), замість
    // того щоб чекати ще один ручний/автоматичний повтор. Для залишків
    // ПІСЛЯ успішного бекапу (tgBackedUp=true) поведінка незмінна: тільки
    // очистка, без повторної відправки.
    // v91.33: після успішного бекапу (tgBackedUp=true) — тільки очистка, без
    // повторної відправки. АЛЕ якщо копія потребує ПЕРЕНОСУ (змінені фото,
    // блок треба будувати заново в кінці каналу) — продовжуємо повну спробу:
    // інакше retry після невдалого переносу дочекався б ще одного ручного
    // збереження, а заявка лишалася б старим блоком.
    if(retryIds.length>0||(t.tgBackedUp===true&&!moveBlock))return retryIds.length===0;
  }
  // NEW: раніше СПОЧАТКУ видаляли стару копію заявки в групі, а вже ПОТІМ
  // відправляли нову — якщо зв'язок обривався саме між цими двома кроками
  // (найімовірніше на поганому інтернеті — а це якраз умови, для яких
  // застосунок і робився), стара копія вже видалена, нова не встигла
  // відправитись — заявка лишалась ЗОВСІМ без бекапу в Telegram. Тепер
  // спочатку зберігаємо id старих повідомлень окремо (не чіпаючи їх),
  // відправляємо нову версію, і лише ПІСЛЯ підтвердженого успіху видаляємо
  // стару — якщо новий бекап не пройшов, стара копія лишається недоторканою
  // як резервний варіант.
  const oldMsgIds = {
    tgSepMsgId: t.tgSepMsgId, tgTextMsgId: t.tgTextMsgId,
    tgPhotoMsgId: t.tgPhotoMsgId, tgPhotoMsgIds: (t.tgPhotoMsgIds||[]).slice(),
    tgJsonMsgId: t.tgJsonMsgId
  };

  // Поки новий текст, усі фото й JSON не підтверджені, стара повна копія
  // лишається робочою. Тому запам'ятовуємо також file_id та статус: при
  // частковій помилці повторна спроба не повинна втратити шлях до старих фото.
  const previousBackupState = {
    tgBackedUp: t.tgBackedUp,
    tgPhotoFileId: t.tgPhotoFileId,
    tgPhotoFileIds: (t.tgPhotoFileIds||[]).slice(),
    tgSepMsgId: t.tgSepMsgId,
    tgTextMsgId: t.tgTextMsgId,
    tgPhotoMsgId: t.tgPhotoMsgId,
    tgPhotoMsgIds: (t.tgPhotoMsgIds||[]).slice(),
    tgJsonMsgId: t.tgJsonMsgId,
    tgPhotoKeys:(t.tgPhotoKeys||[]).slice(),tgBackupCleanupMsgIds:(t.tgBackupCleanupMsgIds||[]).slice(),tgBackupAmbiguous:t.tgBackupAmbiguous===true,
    tgBackupMoveOldMsgIds:t.tgBackupMoveOldMsgIds||null
  };
  const currentAttemptMsgIds = {
    tgSepMsgId:null, tgTextMsgId:null, tgPhotoMsgId:null,
    tgPhotoMsgIds:[], tgJsonMsgId:null
  };
  let backupSucceeded = false,ambiguousDelivery=false,reusedSep=false,reusedText=false,reusedPhotos=false;
  try{
    const previousPrimaryPhotoFileId = t.tgPhotoFileId;
    t.tgPhotoFileId = null;
    t.tgBackedUp = false;
    let sepOk = false;
    let textOk = false;
    let reusedJson = false;
    if(moveBlock&&!t.tgBackupMoveOldMsgIds){
      /* v91.33: durable-знімок СТАРОГО блоку на старті переносу. Kill/reload
         посередині переносу не губить старі id: підтверджені поля t можуть уже
         вказувати на недобудований новий блок, а справжня стара копія чекає
         тут — її видалить лише успішна спроба (або retry після неї). Знімок
         НЕ перезаписується: після reload старі поля t вже вказують на
         частковий новий блок, а не на справжню стару копію. */
      t.tgBackupMoveOldMsgIds={tgSepMsgId:oldMsgIds.tgSepMsgId||null,tgTextMsgId:oldMsgIds.tgTextMsgId||null,tgPhotoMsgId:oldMsgIds.tgPhotoMsgId||null,tgPhotoMsgIds:(oldMsgIds.tgPhotoMsgIds||[]).slice(),tgJsonMsgId:oldMsgIds.tgJsonMsgId||null};
      await saveTicketsLocalOnly();
    }

    // 0) розділювач-заголовок — щоб у стрічці групи було одразу видно, де
    // закінчується одна заявка (2-3 повідомлення) і починається наступна
    if(t.content){
      const addr = [t.city, t.street, t.house].filter(Boolean).join(', ');
      const sepText = `➖➖➖➖➖➖➖➖➖➖\n🧾 ${(t.type||'ЗАЯВКА').toUpperCase()}${t.date? ' · '+t.date:''}${t.time? ' '+t.time:''}${addr? ' · '+addr:''}`;
      if(oldMsgIds.tgSepMsgId&&!moveBlock){if(!await editTelegramBackupTextMessage(t,chatId,oldMsgIds.tgSepMsgId,sepText))throw new Error('TELEGRAM_EDIT_SEPARATOR_FAILED');sepOk=true;reusedSep=true;t.tgSepMsgId=oldMsgIds.tgSepMsgId;}
      else{const data = await telegramBackupFetchJson(`https://api.telegram.org/bot${token}/sendMessage`, {method:'POST', headers:{'Content-Type':'application/json'},body: JSON.stringify({chat_id: chatId, text: sepText})},t);if(data.ok && data.result && data.result.message_id){sepOk=true;t.tgSepMsgId=data.result.message_id;currentAttemptMsgIds.tgSepMsgId=data.result.message_id;
        // Фікс v91.31: зберігаємо прогрес спроби після кожного підтвердженого
        // повідомлення. v91.33: у режимі ПЕРЕНОСУ старий розділювач не
        // редагуємо (він залишився б на старій позиції) — шлемо свіжий, а його
        // id durably ще й у черзі очищення (НЕПІДТВЕРДЖЕНИЙ): kill/reload
        // посередині переносу лишає недобудований блок, який наступна спроба
        // прибере перед повторною відправкою; стара копія робоча.
        if(moveBlock)t.tgBackupCleanupMsgIds=[...new Set([...(t.tgBackupCleanupMsgIds||[]),data.result.message_id])];
        await saveTicketsLocalOnly();}}
    }
    // 1) текст — повна версія, включно з приватною міткою/геолокацією/логіном-паролем
    if(t.content){
      const text = buildTelegramBackupText(t); // ліміт Telegram на текст повідомлення
      if(oldMsgIds.tgTextMsgId&&!moveBlock){if(!await editTelegramBackupTextMessage(t,chatId,oldMsgIds.tgTextMsgId,text))throw new Error('TELEGRAM_EDIT_TEXT_FAILED');textOk=true;reusedText=true;t.tgTextMsgId=oldMsgIds.tgTextMsgId;}
      else{const data=await telegramBackupFetchJson(`https://api.telegram.org/bot${token}/sendMessage`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({chat_id:chatId,text})},t);if(data.ok&&data.result&&data.result.message_id){textOk=true;t.tgTextMsgId=data.result.message_id;currentAttemptMsgIds.tgTextMsgId=data.result.message_id;if(moveBlock)t.tgBackupCleanupMsgIds=[...new Set([...(t.tgBackupCleanupMsgIds||[]),data.result.message_id])];await saveTicketsLocalOnly();}}
    }
    // 2) фото — v91.32: 2–10 фото йдуть ОДНИМ sendMediaGroup (Telegram-альбом,
    //    підпис із датою/адресою лише на першому елементі — повний текст заявки
    //    і так летить окремим повідомленням вище). Понад 10 — chunks по 10
    //    (останній самотній чанк-з одне фото йде звичайним sendPhoto зі
    //    глобальною нумерацією (i/n)); одне фото — як і раніше один sendPhoto.
    //    Durable-механіка v91.31 НЕЗМІННА: id кожного доставленого повідомлення
    //    одразу потрапляють у чергу очищення як НЕПІДТВЕРДЖЕНІ (kill/reload
    //    після альбому лишає відновлюваний слід), підтверджені tgPhotoMsgIds/
    //    tgPhotoFileIds не рухаються до успіху ВСІЄЇ спроби.
    const photosToSend = (t.photos && t.photos.length) ? t.photos : (t.photo ? [t.photo] : []);
    const photoKeys=photosToSend.map(String),savedPhotoKeys=(t.tgPhotoKeys||[]).map(String);
    // NEW: раніше запасний Telegram file_id (на випадок, якщо локальної копії
    // фото в IndexedDB вже немає) передавався ЛИШЕ для першого фото
    // (t.tgPhotoFileId — старе одиничне поле), а для другого й третього —
    // завжди null, хоча правильні id для КОЖНОГО фото вже лежать у масиві
    // t.tgPhotoFileIds (заповнюється нижче ж таки після кожної успішної
    // відправки). Через це повторний бекап/відновлення другого-третього фото
    // мовчки не спрацьовував би, якщо локальна копія загубилась.
    const prevTgPhotoFileIds = t.tgPhotoFileIds || [];
    /* v91.33: у режимі ПЕРЕНОСУ альбом завжди будується заново в кінці нового
       блоку — навіть якщо ключі фото не змінювались (наприклад, перенос
       спричинений недоступним editMessageMedia): «перевикористаний» старий
       альбом було б ВИДАЛЕНО разом зі старим блоком, і заявка лишилась би
       без фото в архіві. */
    reusedPhotos=reusedPhotosNow&&!moveBlock;
    /* Фікс v91.31 (реальний EDIT-кейс, скриншоти «Золотоосіння»): підтверджені
       tgPhotoMsgIds/tgPhotoFileIds НЕ витираються на час спроби. Раніше wipe на
       старті спроби + kill/reload посередині відправки назавжди втрачали
       зв'язок зі СТАРИМИ фото в групі (вічні сироти-дублі), а частковий
       прогрес змішувався з підтвердженим станом. Нові id накопичуються у
       локальних масивах спроби + durably у черзі очищення як НЕПІДТВЕРДЖЕНІ;
       підтверджений стан підміняється тільки після успіху всієї спроби. */
    const attemptPhotoFileIds=[],attemptPhotoMsgIds=[];
    let photoSendAttempts = 0; // NEW: скільки фото реально намагались відправити (є локальна копія/fallback)
    let photoCursor=0;
    while(photoCursor<photosToSend.length&&!reusedPhotos){
      // Збираємо chunk до 10 фото (ліміт sendMediaGroup); фото без локальної
      // копії пропускається, як і раніше — тоді photosOk не зійдеться і спроба
      // чесно невдала (cleanup прибере доставлене).
      const chunk=[];
      while(photoCursor<photosToSend.length&&chunk.length<10){
        const fallbackId = prevTgPhotoFileIds[photoCursor] || (photoCursor===0 ? previousPrimaryPhotoFileId : null);
        const photoData = await resolvePhotoAsync(photosToSend[photoCursor], fallbackId);
        if(photoData){
          const blob = await photoSourceToBlob(photoData);
          chunk.push({blob,index:photoCursor});
        }
        photoCursor++;
      }
      if(!chunk.length)continue;
      photoSendAttempts+=chunk.length;
      let delivered=[];
      try{
        if(chunk.length===1){
          // Одинице фото (заявка з 1 фото або «хвостовий» чанк після 10/20…) —
          // звичайний sendPhoto; нумерація (i/n) глобальна по всій спробі.
          const idx=chunk[0].index;
          const caption=(photosToSend.length>1?`${photoCaptionBase} (${idx+1}/${photosToSend.length})`:photoCaptionBase);
          const form = new FormData();
          form.append('chat_id', chatId);
          form.append('caption', caption);
          form.append('photo', chunk[0].blob, 'foto.jpg');
          const data = await telegramBackupFetchJson(`https://api.telegram.org/bot${token}/sendPhoto`, {method:'POST', body: form},t);
          if(data.ok && data.result && data.result.message_id){
            const sizes = data.result.photo || [];
            delivered=[{messageId:data.result.message_id,fileId:sizes.length?sizes[sizes.length-1].file_id:null}];
          }
        }else{
          // Альбом: media — JSON-масив InputMediaPhoto з attach://-посиланнями
          // на поля форми photo<глобальний індекс>. Підпис — лише на першому
          // елементі; Telegram повертає МАСИВ Message — зберігаємо КОЖЕН
          // message_id (фото далі обробляються індивідуально: cleanup, edit,
          // відновлення file_id — усе працює як раніше).
          const media=chunk.map((item,i)=>(i===0
            ?{type:'photo',media:`attach://photo${item.index}`,caption:photoCaptionBase}
            :{type:'photo',media:`attach://photo${item.index}`}));
          const form=new FormData();
          form.append('chat_id', chatId);
          form.append('media', JSON.stringify(media));
          chunk.forEach(item=>form.append(`photo${item.index}`, item.blob, 'foto.jpg'));
          const data = await telegramBackupFetchJson(`https://api.telegram.org/bot${token}/sendMediaGroup`, {method:'POST', body: form},t);
          if(data.ok && Array.isArray(data.result)){
            delivered=data.result.map(msg=>{
              const sizes=msg.photo||[];
              return{messageId:msg.message_id,fileId:sizes.length?sizes[sizes.length-1].file_id:null};
            }).filter(msg=>msg.messageId);
          }
        }
      }catch(e){
        if(e&&e.telegramAmbiguous)throw e;
        globalThis.MTSafeError?.reportError?.(e,{scope:'telegram-photo-backup'});
      }
      if(delivered.length===chunk.length){
        // Durable-прогрес v91.31 без змін: кожен доставлений id — у чергу
        // очищення як НЕПІДТВЕРДЖЕНИЙ + збереження після кожного чанка.
        delivered.forEach((d,i)=>{
          attemptPhotoFileIds.push(d.fileId);
          attemptPhotoMsgIds.push(d.messageId);
          currentAttemptMsgIds.tgPhotoMsgIds.push(d.messageId);
          t.tgBackupCleanupMsgIds=[...new Set([...(t.tgBackupCleanupMsgIds||[]),d.messageId])];
        });
        await saveTicketsLocalOnly();
      }
    }
    // NEW: раніше стару копію видаляли, щойно проходив ТЕКСТ (t.tgBackedUp),
    // навіть якщо ВСІ фото не відправились (наприклад, короткий збій саме
    // sendPhoto) — нова версія лишалась без фото, а стара (де фото ще були)
    // вже видалена. Тепер видаляємо стару копію лише якщо текст пройшов І
    // (фото в заявці не було, або всі спроби відправки фото, які реально
    // відбулись, — успішні).
    const photosOk = reusedPhotos||(photoSendAttempts === photosToSend.length && attemptPhotoMsgIds.length === photosToSend.length);
    // 3) повний JSON-знімок УСІХ полів заявки — окремим файлом, це і є
    // "повний бекап" (а не лише те, що влізло в короткий текст вище).
    // v91.33: якщо блок лишається НА МІСЦІ (фото не змінювались) — JSON
    // редагується on place через editMessageMedia: інакше щосбереження
    // новий JSON опинявся б у самому низу каналу ПІСЛЯ наступних заявок і
    // блок заявки розривався. У режимі ПЕРЕНОСУ — свіжий sendDocument у
    // кінець нового блоку (id durably в черзі очищення до успіху).
    let jsonOk = false;
    try{
      const jsonTicket = typeof securityStripSystemSecrets==='function' ? securityStripSystemSecrets(t) : {...t};
      delete jsonTicket.tgBackupPending;
      const jsonBlob = new Blob([JSON.stringify(jsonTicket, null, 2)], {type:'application/json'});
      if(oldMsgIds.tgJsonMsgId&&!moveBlock){
        const edited = await editTelegramBackupDocumentMessage(t,chatId,oldMsgIds.tgJsonMsgId,jsonBlob,`ticket-${t.id}.json`);
        if(edited){
          jsonOk = true; reusedJson = true;
          t.tgJsonMsgId = oldMsgIds.tgJsonMsgId;
          await saveTicketsLocalOnly();
        }else{
          // Постійна відмова in-place редагування (наприклад, метод недоступний
          // для цього бота): запам'ятовуємо durably — наступні спроби підуть
          // ПОВНИМ переносом блоку (без розривів і без вічно невдалих спроб).
          t.tgJsonInPlaceUnsupported = true;
          await saveTicketsLocalOnly();
        }
      }else{
      const form = new FormData();
      form.append('chat_id', chatId);
      form.append('document', jsonBlob, `ticket-${t.id}.json`);
      const data = await telegramBackupFetchJson(`https://api.telegram.org/bot${token}/sendDocument`, {method:'POST', body: form},t);
      if(data.ok && data.result && data.result.message_id){
        jsonOk = true;
        t.tgJsonMsgId = data.result.message_id;
        currentAttemptMsgIds.tgJsonMsgId = data.result.message_id;
        if(moveBlock)t.tgBackupCleanupMsgIds=[...new Set([...(t.tgBackupCleanupMsgIds||[]),data.result.message_id])];
        await saveTicketsLocalOnly(); // фікс v91.31
      }
      }
    }catch(e){
      if(e && e.telegramAmbiguous) throw e;
      globalThis.MTSafeError?.reportError?.(e,{scope:'telegram-json-backup'});
    }
    // NEW: нова версія підтверджено відправлена повністю — тепер
    // безпечно прибрати стару копію. Якщо старої не було (перший бекап
    // цієї заявки) — deleteTicketTelegramMessages просто нічого не робить.
    if(sepOk && textOk && photosOk && jsonOk){
      t.tgBackedUp = true;
      // v91.33: у режимі ПЕРЕНОСУ видаляємо СТАРИЙ блок ЦІЛИКОМ — за durable-
      // знімком (id старої копії), бо поточні поля t уже вказують на новий
      // блок. reused-частини (in-place редагування) зі списку видалення
      // виключаються, як і раніше.
      const obsolete=moveBlock
        ?t.tgBackupMoveOldMsgIds
        :{tgSepMsgId:reusedSep?null:oldMsgIds.tgSepMsgId,tgTextMsgId:reusedText?null:oldMsgIds.tgTextMsgId,tgPhotoMsgIds:reusedPhotos?[]:oldMsgIds.tgPhotoMsgIds,tgJsonMsgId:reusedJson?null:oldMsgIds.tgJsonMsgId};
      const cleanup=await deleteTicketTelegramMessages(obsolete,token,chatId);t.tgBackupCleanupMsgIds=[...new Set([...(t.tgBackupCleanupMsgIds||[]),...cleanup.failedIds])];
      // фікс v91.31: підтверджений стан фото підміняється ТІЛЬКИ тут. id нової
      // спроби виходять із черги очищення (вони вже не сміття, а чинні фото).
      if(!reusedPhotos){t.tgPhotoMsgIds=attemptPhotoMsgIds;t.tgPhotoFileIds=attemptPhotoFileIds;}
      // v91.33: із черги очищення виходять УСІ підтверджені id цього блоку
      // (альбом і, при переносі, нові sep/текст/JSON; при in-place — старий
      // JSON, який тепер відредагований на місці).
      const confirmedNowIds=[...attemptPhotoMsgIds];
      if(moveBlock||reusedJson){
        [t.tgSepMsgId,t.tgTextMsgId,t.tgJsonMsgId].forEach(v=>{if(v)confirmedNowIds.push(Number(v));});
      }
      t.tgBackupCleanupMsgIds=(t.tgBackupCleanupMsgIds||[]).filter(id=>!confirmedNowIds.includes(Number(id)));
      if(moveBlock)t.tgBackupMoveOldMsgIds=null;
      // старі поля лишаються дублікатом першого фото — для сумісності зі старим кодом
      t.tgPhotoFileId = (t.tgPhotoFileIds && t.tgPhotoFileIds[0]) || null;
      t.tgPhotoMsgId = (t.tgPhotoMsgIds && t.tgPhotoMsgIds[0]) || null;
      t.tgPhotoKeys=photoKeys;t.tgBackupAmbiguous=false;
      backupSucceeded = true;
      t.tgBackupPending = t.tgBackupCleanupMsgIds.length>0;
    }
  }catch(e){ambiguousDelivery=e?.telegramAmbiguous===true;globalThis.MTSafeError?.reportError?.(e,{scope:'telegram-backup'});} // тихо — це лише резервна копія, не критична дія
  finally{
    if(!backupSucceeded){
      const attemptCleanup=await deleteTicketTelegramMessages(currentAttemptMsgIds, token, chatId);
      Object.assign(t, previousBackupState);
      // Фікс v91.31 (root cause дублів фото): невдалі видалення часткової
      // спроби більше НЕ викидаються. Якщо мережа флапнула так, що sendPhoto
      // пройшов, а deleteMessage — ні, ці повідомлення залишалися б у групі
      // назавжди: наступний успішний бекап додавав би свіжі поруч → «заявка
      // виглядає надісланою кілька разів». Тепер вони потрапляють у чергу
      // очищення (tgBackupCleanupMsgIds), яку наступна спроба прибере ДО
      // повторної відправки. permanentIds класифікує той самий механізм
      // (старе повідомлення, яке неможливо видалити → tgBackupStaleMsgIds +
      // одноразове попередження), як і післяуспішне очищення.
      if(attemptCleanup.failedIds.length||attemptCleanup.permanentIds.length){
        t.tgBackupCleanupMsgIds=[...new Set([...(t.tgBackupCleanupMsgIds||[]),...attemptCleanup.failedIds,...attemptCleanup.permanentIds])];
      }
      t.tgBackupAmbiguous=ambiguousDelivery;t.tgBackupPending=!ambiguousDelivery;
    }
    // NEW: раніше saveTickets() викликався лише в кінці "щасливого" шляху —
    // якщо зв'язок обривався десь на середині (а повідомлення в Telegram все
    // одно доходило), локально це не зберігалось і галочка "✅" губилась
    // назавжди, навіть після перезаходу в застосунок. Тепер зберігаємо й
    // перемальовуємо картку в будь-якому разі, незалежно від результату.
    await saveTicketsLocalOnly();
    refreshTicketCardDom(t.id);
  }
  return backupSucceeded;
}
// NEW: тестове повідомлення в Налаштуваннях — перевірити, що токен і chat_id правильні.
// Приймає chatId ззовні, щоб однією функцією перевіряти всі три призначення.

/* ---- Відновлення ОДНІЄЇ заявки з Telegram-архіву -------------------------
   Кожна заявка при бекапі (backupTicketToTelegram) додатково зберігається в
   групі повним JSON-файлом (ticket-<id>.json) з УСІМА полями: логін/пароль,
   номер договору, geo, нотатка майстра, а також ідентифікатори оригінальних
   повідомлень у групі (tgSepMsgId/tgTextMsgId/tgPhotoMsgId/tgJsonMsgId) —
   тому після відновлення кнопки "🕘" і "☁️✅" продовжують працювати так,
   ніби заявку й не видаляли, навіть якщо локальне фото вже загублено.
   Майстер сам відкриває потрібний .json у Telegram, копіює весь його текст
   і вставляє в модалку нижче — жодних токенів чи ручного набору полів. */
/* Чи стосується цей Telegram-JSON заявці, яка вже є локально. Шукаємо за
   оригінальним id (він є у файлі) і, як запасний варіант для старих файлів без
   id, за message_id уже відомих копій у групі. */
function findTicketForTelegramRestore(parsed){
  if(!parsed||typeof parsed!=='object')return null;
  const own=value=>String(value===undefined||value===null?'':value);
  const parsedIds=[parsed.id,...(Array.isArray(parsed.tgPhotoMsgIds)?parsed.tgPhotoMsgIds:[])].map(own).filter(Boolean);
  if(parsedIds.length){
    const byId=tickets.find(ticket=>ticket&&parsedIds.includes(own(ticket.id)));
    if(byId)return byId;
  }
  const messageIds=['tgSepMsgId','tgTextMsgId','tgPhotoMsgId','tgJsonMsgId'].map(key=>own(parsed[key])).filter(Boolean);
  if(!messageIds.length)return null;
  return tickets.find(ticket=>{
    if(!ticket)return false;
    const owned=[ticket.tgSepMsgId,ticket.tgTextMsgId,ticket.tgPhotoMsgId,ticket.tgJsonMsgId,...(Array.isArray(ticket.tgPhotoMsgIds)?ticket.tgPhotoMsgIds:[])].map(own).filter(Boolean);
    return owned.some(id=>messageIds.includes(id));
  })||null;
}
function restoreTicketFromTelegramJson(jsonText){
  let parsed;
  try{ parsed = JSON.parse(jsonText); }
  catch(e){ showToast('Не вдалося розпізнати текст — перевірте, що вставили ВЕСЬ вміст .json-файлу'); return false; }
  if(!parsed || typeof parsed !== 'object' || Array.isArray(parsed)){
    showToast('Схоже, це не файл заявки — перевірте, що скопіювали правильний .json'); return false;
  }
  // NEW: перевіряємо не лише наявність date, а й що це справді схоже на
  // заявку (дата у форматі ДД.ММ.РРРР, тип — непорожній рядок, сума — число,
  // якщо взагалі вказана) — щоб випадковий чи пошкоджений JSON не потрапив
  // у список заявок і не поламав рендер картки.
  if(typeof parsed.date !== 'string' || !/^\d{2}\.\d{2}\.\d{4}$/.test(parsed.date.trim())){
    showToast('У файлі немає коректної дати (формат ДД.ММ.РРРР) — це точно заявка з Майстер-Трекера?'); return false;
  }
  if(typeof parsed.type !== 'string' || !parsed.type.trim()){
    showToast('У файлі не вказано тип заявки — перевірте, що скопіювали правильний .json'); return false;
  }
  if(parsed.sum!==undefined && parsed.sum!==null && typeof parsed.sum!=='number' && isNaN(Number(parsed.sum))){
    showToast('Поле "сума" у файлі має неправильний формат — перевірте .json'); return false;
  }
  if(parsed.content!==undefined && parsed.content!==null && typeof parsed.content!=='string'){
    showToast('Поле "зміст" у файлі має неправильний формат — перевірте .json'); return false;
  }
  // NEW: якщо така заявка вже є в застосунку, копію не створюємо — інакше нова
  // заявка успадкувала б Telegram-id оригінала і могла б редагувати/видаляти
  // його бекап у групі. Відновлення справді відсутньої заявки працює як раніше.
  const existingTicket=findTicketForTelegramRestore(parsed);
  if(existingTicket){
    showToast('Ця заявка вже є в застосунку — відновлення не потрібне');
    return false;
  }
  const restored = JSON.parse(JSON.stringify(parsed));
  if(restored.sum!==undefined && restored.sum!==null) restored.sum = Number(restored.sum) || 0;
  restored.id = MTSyncEngineRuntime.uuid();
  delete restored.synced;
  tickets.push(restored);
  saveTickets();
  currentTicketDate = restored.date || currentTicketDate;
  renderTicketsScreen();
  showToast('✅ Заявку відновлено з Telegram!');
  return true;
}
function showRestoreFromTelegramModal(){
  openModal('♻️ Відновити заявку з Telegram', `
    <div style="font-size:12.5px; color:var(--text-dim); margin-bottom:10px; line-height:1.6;">
      1. Відкрийте закриту групу-архів у Telegram, знайдіть потрібну заявку (за датою чи адресою в тексті над файлами).<br>
      2. Відкрийте при ній файл <span style="font-family:var(--mono); font-size:11.5px;">ticket-XXXXXXXXXXXXX.json</span> — Telegram покаже його як текст — і скопіюйте увесь вміст файлу.<br>
      3. Вставте цей текст у поле нижче й натисніть "Відновити".
    </div>
    <textarea id="tgRestoreJsonInput" rows="8" style="width:100%; font-family:var(--mono); font-size:12px; resize:vertical;" placeholder='{"id":..., "type":"Ремонт", "date":"..."}'></textarea>
    <button type="button" class="btn btn-accent btn-block" id="tgRestoreJsonBtn" style="margin-top:10px;">♻️ Відновити заявку</button>
  `, {onOpen: (root)=>{
    root.querySelector('#tgRestoreJsonBtn').addEventListener('click', ()=>{
      const text = root.querySelector('#tgRestoreJsonInput').value.trim();
      if(!text){ showToast('Вставте текст .json-файлу'); return; }
      const ok = restoreTicketFromTelegramJson(text);
      if(ok) closeModal();
    });
  }});
}
async function sendTelegramTestMessage(chatId, label){
  const token = (settings.tgBotToken||'').trim();
  chatId = (chatId||'').trim();
  if(!token || !chatId){ showToast('Спочатку заповніть токен і відповідний Chat ID'); return; }
  try{
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method:'POST', headers:{'Content-Type':'application/json'},
      body: JSON.stringify({chat_id: chatId, text: `✅ Майстер-Трекер: зв'язок налаштовано (${label}).`})
    });
    const data = await res.json();
    showToast(data.ok ? 'Тестове повідомлення надіслано!' : `Помилка Telegram: ${data.description||'невідома'}`);
  }catch(e){ showToast('Не вдалося з\'єднатись із Telegram'); }
}

/* ---- Місячний звіт собі особисто (1-го числа, автоматично) ----
   Рахує зміни/години, кількість і суму заявок, та зведення встановленого
   обладнання/кабелю/робіт — усе за щойно завершений місяць. */
async function buildMonthlyTelegramReport(refDate){
  const projection=mtLocalReportProjection||(mtLocalReportProjection=await import('./dispatcher-report-projection.mjs'));
  const monthTickets=tickets.filter(t=>isSameMonth(t.date,refDate)&&!projection.LOCAL_REPORT_TEST_IDS.includes(String(t.id)));
  const onuStats=projection.localOnuStatistics(monthTickets,globalThis.MTDispatcherReportCore);
  const monthShifts = shifts.filter(s=>isSameMonth(s.date, refDate));
  const totalHours = monthShifts.reduce((s,x)=>s+(Number(x.hours)||0),0);
  const totalSum = monthTickets.reduce((s,t)=>s+(Number(t.sum)||0),0);
  const byType = {};
  monthTickets.forEach(t=>{ const ty=t.type||'Інше'; byType[ty] = (byType[ty]||0) + 1; });
  const lines = [];
  lines.push(`📊 ЗВІТ ЗА ${MONTH_NAMES[refDate.getMonth()].toUpperCase()} ${refDate.getFullYear()}`);
  lines.push('──────────');
  lines.push(`🕒 Змін: ${monthShifts.length}, годин: ${totalHours.toFixed(1)}`);
  lines.push(`🧾 Заявок: ${monthTickets.length}, сума: ${fmtMoney(totalSum)}`);
  Object.entries(byType).forEach(([ty,count])=> lines.push(`   • ${ty}: ${count}`));
  lines.push('──────────');
  lines.push('📦 Встановлено обладнання:');
  const eqLines = buildMonthlyEquipmentLines(monthTickets,onuStats);
  if(onuStats.unknown.length)lines.push('Потребують перевірки ONU: '+onuStats.unknown.length);
  if(eqLines.length) eqLines.forEach(l=> lines.push('   • '+l));
  else lines.push('   — немає даних');
  return lines.join('\n');
}
let mtMonthlyBusy=false;
function sendMonthlyTelegramReportNow(){return mtMonthlySend(true);}
function maybeSendMonthlyTelegramReport(){return mtMonthlySend(false);}
async function mtMonthlySend(manual){
  if(mtMonthlyBusy || !MTSingleWriterLock.canWrite())return;
  const chatId=String(settings.tgMyChatId||'').trim();
  if(!chatId||!String(settings.tgBotToken||'').trim()||navigator.onLine===false){
    if(manual)showToast('Перевірте інтернет і налаштування Telegram.');
    return;
  }
  mtMonthlyBusy=true;
  try{
    const now=new Date(),month=localMonthKey(now),key='mtMonthlyAttempt:'+month;
    if(localStorage.getItem('tgMonthlyReportMonth')===month){
      if(manual)showToast('Звіт за цей період уже надіслано.');
      return;
    }
    const attempt=localStorage.getItem(key);
    if(attempt==='sent'){if(manual)showToast('Звіт уже надіслано.');return;}
    if(attempt==='pending'){
      if(!manual)return;
      if(!await openConfirmModal({title:'Перевірте Telegram',message:'Підтвердження втрачено. Повторюйте лише якщо попереднього звіту точно немає в чаті.',confirmLabel:'У чаті немає, повторити',danger:true}))return;
    }
    const text=await buildMonthlyTelegramReport(new Date(now.getFullYear(),now.getMonth()-1,1));
    if(!MTSingleWriterLock.warn()||localStorage.getItem(key)!==attempt||String(settings.tgMyChatId||'').trim()!==chatId)return;
    if(text.length>4000){showToast('Звіт завеликий для Telegram. Скористайтеся копіюванням звіту.');return;}
    localStorage.setItem(key,'pending');
    const result=await sendToTelegramChat(chatId,text,null,null);
    if(result.ok){
      localStorage.setItem(key,'sent');localStorage.setItem('tgMonthlyReportMonth',month);
      if(manual)showToast('Звіт надіслано.');
    }else{
      if(result.rejected)localStorage.removeItem(key);
      showToast(result.rejected?'Telegram відхилив звіт. Повторіть у налаштуваннях.':'Доставку не підтверджено. Перевірте Telegram перед повтором.');
    }
  }catch(_error){showToast('Не вдалося підтвердити місячний звіт. Перевірте Telegram і сховище.');}
  finally{mtMonthlyBusy=false;}
}

/* ---- Спільний "двигун" для масової відправки в Telegram-групу ----
   Показує модалку з прогресом, шле по одній заявці з паузою (щоб не
   впертися в ліміти Telegram), дає кнопку "Зупинити". Використовується і для
   довантаження нових заявок, і для повного перезапису вже надісланих. */
let bulkExportRunning = false;
let bulkExportCancelled = false;
async function runBulkTelegramJob(list, title){
  bulkExportRunning = true;
  bulkExportCancelled = false;
  openModal(title, `
    <div style="text-align:center; padding:16px 10px;">
      <div style="font-size:14.5px; color:var(--text-dim); margin-bottom:10px;">Надсилаю заявки в групу…</div>
      <div class="tabular" id="bulkExportCounter" style="font-size:26px; font-weight:800;">0 / ${list.length}</div>
    </div>
    <button type="button" class="btn btn-danger btn-block" id="bulkExportCancelBtn">Зупинити</button>
  `, {onOpen: ()=>{
    document.getElementById('bulkExportCancelBtn').addEventListener('click', ()=>{ bulkExportCancelled = true; });
  }});

  let done = 0;
  // NEW: те саме застереження, що й у retrySyncQueue — без try/finally
  // виняток усередині циклу назавжди заблокував би повторний запуск і
  // лишив би модалку відкритою.
  try{
    for(const t of list){
      if(bulkExportCancelled) break;
      await backupTicketToTelegram(t);
      done++;
      const counterEl = document.getElementById('bulkExportCounter');
      if(counterEl) counterEl.textContent = `${done} / ${list.length}`;
      await new Promise(r=>setTimeout(r, 1400));
    }
  } finally {
    bulkExportRunning = false;
    closeModal();
  }
  showToast(bulkExportCancelled ? `Зупинено: оброблено ${done} з ${list.length}` : `Готово: оброблено ${done} заявок(и)`);
}

/* ---- Одноразове вивантаження вже наявних заявок у групу-архів ----
   Для заявок, створених до налаштування бота. Надсилає лише ті, яких у
   групі ще НІКОЛИ не було — редаговані вже синхронізуються самі при
   збереженні, а вже надіслані пропускаються (щоб не плодити дублі). */
async function bulkExportTicketsToTelegram(){
  if(bulkExportRunning){ showToast('Вивантаження вже триває'); return; }
  const token = (settings.tgBotToken||'').trim();
  const chatId = (settings.tgBackupChatId||'').trim();
  if(!token || !chatId){ showToast('Спочатку налаштуйте токен і Chat ID групи вище'); return; }
  const todo = tickets.filter(t => !t.tgBackedUp && t.content);
  if(!todo.length){ showToast('Усі заявки вже вивантажено в групу'); return; }
  const etaMin = Math.ceil(todo.length * 1.4 / 60);
  if(!await openConfirmModal({title:`Надіслати ${todo.length} заявок(и) в Telegram?`,message:`Орієнтовно ~${etaMin} хв через навмисну паузу між заявками для лімітів Telegram. Не закривайте застосунок, поки триває відправлення.`,confirmLabel:'Надіслати',danger:true})) return;
  await runBulkTelegramJob(todo, 'Вивантаження в Telegram');
}

/* ---- Повний перезапис УЖЕ надісланих заявок ----
   На відміну від функції вище — бере геть усі заявки з текстом, незалежно
   від того, чи вони вже позначені tgBackedUp. Кожну спочатку видаляє з групи
   (старі повідомлення), потім шле заново — текст + фото + повний JSON-файл.
   Потрібно, наприклад, якщо бот/функцію бекапу додали пізніше, і старі заявки
   в групі є лише текстом без JSON-файлу — цим можна "дотягнути" їх до повного
   формату заднім числом. */
async function resyncAllTicketsToTelegram(){
  if(bulkExportRunning){ showToast('Вивантаження вже триває'); return; }
  const token = (settings.tgBotToken||'').trim();
  const chatId = (settings.tgBackupChatId||'').trim();
  if(!token || !chatId){ showToast('Спочатку налаштуйте токен і Chat ID групи вище'); return; }
  const all = tickets.filter(t => t.content);
  if(!all.length){ showToast('Немає заявок для вивантаження'); return; }
  const etaMin = Math.ceil(all.length * 1.4 / 60);
  if(!await openConfirmModal({title:`Перезаписати всі ${all.length} заявок у групі?`,message:`Старі повідомлення кожної заявки буде видалено, замість них надіслано свіжі (текст + фото + повний JSON-файл). Орієнтовно ~${etaMin} хв; не закривайте застосунок, поки триває.`,confirmLabel:'Перезаписати',danger:true})) return;
  await runBulkTelegramJob(all, 'Перезапис усіх заявок у Telegram');
}

/* Поділитися заявкою (текст + фото, якщо є) — відкриває системне меню «Поділитися»,
   де серед застосунків буде Viber, якщо він встановлений на телефоні. */
