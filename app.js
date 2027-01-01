/* =====================================================================
   МАЙСТЕР-ТРЕКЕР — основний скрипт
   Розділи: 0) константи й стан, 1) допоміжні функції, 2) синхронізація,
   3) навігація/модалки, 4) екран «Заявки», 5) екран «Калькулятор»,
   6) екран «Зміни», 7) екран «Налаштування», 8) ініціалізація
   ===================================================================== */

/* ---------- 0. Константи та стан ---------- */
// NEW: показується в Налаштуваннях — щоб одразу бачити, чи підвантажилась
// свіжа версія після деплою, чи браузер ще показує старий кеш. Піднімати
// разом із CACHE_NAME у sw.js при кожному суттєвому оновленні.
const APP_VERSION = 'v92.79 · 2027-01-01';
// Runtime revision of the app shell, checked with module/SW revisions by the
// mixed-runtime guard (js/runtime-guard.js). Bump together with sw.js CACHE_NAME.
globalThis.MTAppRuntimeRevision = 'runtime-9305';
let settings = loadSettings();
if(ensureCatalogTags()) saveSettings(); // NEW: додає теги для всіх матеріалів/робіт з переліку, якщо їх ще нема
// NEW: раніше тут одразу синхронно читалось з localStorage — тепер справжні
// дані підвантажуються асинхронно з IndexedDB у init() (loadTicketsFromIdb),
// до першого рендеру екрану заявок ще встигає бути порожній масив.
let tickets  = [];
// loadShiftsWithFallback() (js/local-state-storage.js) підхоплює аварійну копію
// змін, якщо попередній запис у localStorage не вдався.
let shifts   = typeof loadShiftsWithFallback==='function' ? loadShiftsWithFallback() : loadJSON('shifts', []);
// Ревізії відрізняють «стан на початку cloud load» від локальних змін,
// зроблених користувачем, поки мережевий запит ще очікує відповідь.
let ticketsRevision = 0;
let shiftsRevision = 0;
let deletedTickets = loadJSON('deletedTickets', []); // "кошик" — останні видалені заявки, можна відновити
let syncEngine = null;
let syncTicketsSnapshot = [];
let syncShiftsSnapshot = JSON.parse(JSON.stringify(shifts));
// Кошик не обрізається за кількістю: кожна видалена заявка (і її фото)
// зберігається рівно до планового очищення за віком.
const DELETED_TICKET_RETENTION_DAYS = 30;
// NEW: черга "сирих" нарядів від диспетчера — вставив текст як є (з Viber
// тощо), поки не перетворив на заявку. Маленькі текстові записи, тож
// localStorage тут цілком доречний (не той випадок, що з tickets).
let naryadQueue = loadJSON('naryadQueue', []);

let mtLastLocalDay=formatDate(new Date());
function mtResumeCalendar(){
  const now=new Date(),today=formatDate(now);
  if(today===mtLastLocalDay || !window.__mtAppInitDone)return;
  const prev=mtLastLocalDay;mtLastLocalDay=today;
  if(currentTicketDate===prev){
    currentTicketDate=today;calendarViewDate=new Date(now);
    renderTicketsScreen();renderCalendar();
  }
  document.getElementById('naryadQueueListArea')?.onLocalDayChanged?.(prev,today);
  if(currentShiftDate===prev){currentShiftDate=today;shiftCalendarViewDate=new Date(now);}
  if(isSameMonth(prev,statsViewDate))statsViewDate=new Date(now);
  renderShiftsScreen();
  void maybeSendMonthlyTelegramReport();
}
let currentTicketDate = formatDate(new Date()); // 'DD.MM.YYYY'
let currentShiftDate  = formatDate(new Date());
let statsViewDate = new Date(); // місяць, що переглядається в огляді статистики/графіку (не пов'язаний з днем додавання зміни)
let calendarViewDate  = new Date(); // місяць, що показується в календарі заявок
let shiftCalendarViewDate = new Date(); // місяць, що показується в календарі змін
let searchQuery = '';
// Ліміт рендеру списку заявок: без нього innerHTML на тисячах заявок
// підвисає телефон при кожному натисканні клавіші в пошуку.
// Скидається на 100 автоматично, щойно змінюється пошук/фільтр/день (signature).
let ticketListRenderLimit = 100;
let ticketListRenderSignature = '';
const TICKET_LIST_PAGE_SIZE = 100;
let activeFilterTags = new Set();

let calcState = blankCalcState();
let editingTicketId = null;
// Наряд в черзі позначаємо виконаним лише після фактичного збереження заявки,
// а не після самого відкриття її форми.
let naryadPendingCompletionId = null;
// NEW: знімок ключів фото на момент відкриття форми (нової чи існуючої
// заявки) — потрібен, щоб при скасуванні редагування прибрати з IndexedDB
// лише ФОТО, ЗНЯТІ В ЦЬОМУ СЕАНСІ (щойно сфотографовані, ще ніде не
// збережені), а не ті, що вже належать заявці й мають лишитись.
let calcOriginalPhotoKeys = [];
// NEW: лічильник "сеансу форми" — росте щоразу, коли відкривається нова
// порожня форма (resetCalcForm) чи форма редагування (loadTicketIntoForm).
// handlePhotoFile знімає поточне значення ДО того, як піде асинхронний
// storePhoto (запис в IndexedDB) — якщо до моменту, коли запис завершиться,
// користувач встиг скасувати заявку чи відкрити іншу (сеанс змінився), фото
// видаляється з IndexedDB замість того, щоб "прилипнути" до чужої заявки.
let formSessionId = 0;
let feeIsAutoDefault = true; // NEW: поки true — ціну виклику/підключення можна автоматично підставити при зміні типу заявки; false — майстер вже ввів своє значення вручну, чіпати не можна
let tariffIsAutoDefault = true; // те саме, але для поля "Тариф" — щоб автопідставлене за замовчуванням значення не вважалось "незбереженою зміною"
// NEW: чи торкався користувач полів форми руками. Потрібно окремо від
// hasUnsavedChanges(), бо швидке створення заявки з наряду/профілю саме
// собою вже підставляє телефон/зміст — і якщо просто глянути на таку форму
// й піти на іншу вкладку, вона раніше вважалась "чернеткою" й нав'язливо
// пропонувала відновитись при кожному відкритті застосунку, хоча користувач
// нічого сам не вводив.
let formTouchedByUser = false;

// NEW: раніше тут одразу лежало 'Сам' — і воно ніколи не прибиралось при
// виборі реального напарника (бо "Сам" не рендериться як власна фішка,
// яку можна зняти), тож зміна зберігалась як "Сам, Артем" замість просто
// "Артем". Тепер стартуємо з порожнього набору; якщо нічого не обрано —
// нижче (addShift) все одно підставляється рядок "Сам" за замовчуванням.
let coworkerSelection = new Set();

/* ---------- 1. Допоміжні функції ---------- */
/* ---- Заявки зберігаються в IndexedDB, а не в localStorage ----
   Причина (той самий діагноз, що й для фото вище): localStorage має
   жорсткий ліміт (~5-10МБ на весь сайт) і кожне збереження раніше робило
   синхронний JSON.stringify(tickets) прямо в головному потоці — при великій
   базі це і ризик впертись у ліміт, і відчутне "підвисання" при кожному
   збереженні. IndexedDB такого ліміту не має і працює асинхронно, не
   блокуючи інтерфейс. Зберігаємо весь масив одним записом під фіксованим
   ключем (як і фото — по одному значенню на ключ), а не по заявці на запис:
   це найпростіша зміна, що прибирає обидві проблеми, і НЕ вимагає переписувати
   сотні місць у коді, де tickets.find/filter/push використовуються як
   звичайний синхронний масив у пам'яті — вони лишаються без змін. */
/* ---- Фото зберігаються окремо в IndexedDB, а не в localStorage ----
   Причина: localStorage має жорсткий ліміт (~5-10МБ на весь сайт), і при
   великій кількості заявок із фото (base64-рядки по 30-100КБ кожен) це
   швидко призводить до переповнення та втрати даних або «зависання»
   інтерфейсу через величезний JSON.stringify(tickets) при кожному збереженні.
   IndexedDB не має такого практичного лімııту і не блокує основний потік.
   У об'єкті заявки (t.photo) тепер зберігається не сам base64, а ключ
   виду 'idb:<id>'; сирі дані лежать в IndexedDB під цим ключем.
   photoCache — пам'ятковий кеш уже завантажених фото для синхронного рендеру. */
// NEW: та сама Map, але зі стелею розміру (LRU — найдавніше використане
// прибирається першим). Дані все одно завжди лежать в IndexedDB — це лише
// кеш для швидкого синхронного доступу, тож витіснення нічого не губить.
/* NEW: якщо локальної копії фото немає (видалили, очистили дані сайту, новий
   телефон через 2 роки і т.д.), а в заявці збережено tgPhotoFileId — пробуємо
   дотягнутись до резервної копії в Telegram-групі за цим file_id. Успішний
   результат одразу "лікуємо" назад у локальний IndexedDB під тим самим ключем,
   щоб наступного разу вже не ходити в мережу. */
/* Одноразова міграція: старі заявки, де photo — це сам base64-рядок,
   переносяться в IndexedDB, а в заявці залишається лише короткий ключ.
   Це звільняє localStorage і прибирає причину «зависань» на великих базах. */
/* ---------- Історія абонента (пошук збігів по телефону/адресі/MAC) ---------- */
// NEW: розбір "сирого" тексту наряду від диспетчера (вільна форма, як у Telegram-групі) —
// щоб перевірити, чи вже була заявка по цьому абоненту/адресі, ще ДО того, як
// створювати нову. Телефон шукаємо жадібно (будь-які довгі числові послідовності
// з пробілами/дефісами) — це найнадійніший сигнал, бо номер зазвичай пишуть
// без помилок. Адресу шукаємо м'яко, простим збігом слів — тексти диспетчерів
// дуже різношерсті ("вул. Шевченка 21", "Майська 85" без міста тощо), тому
// адресний збіг — лише "можливий", ніколи не точний.

/* ---------- 2. Синхронізація з Google Sheets ----------
   Заявки й зміни надходять на settings.scriptUrl. Основний GAS обирає таблицю.
   shiftsScriptUrl збережено для міграції. Звіт диспетчера має окремий dispatcherReportEndpoint. */
function getScriptUrl(){ return (settings.scriptUrl || DEFAULT_SCRIPT_URL || '').trim(); }
async function migrateLegacySyncState(){
  if(typeof MTSingleWriterLock!=='undefined'&&!MTSingleWriterLock.warn()) return false;
  const shiftsMigrationKey='mtSyncV3ShiftsMigrated';
  const legacyTickets=tickets.filter(t=>t.synced===false);
  const hadLegacyTicketFields=tickets.some(t=>Object.prototype.hasOwnProperty.call(t,'synced')||Object.prototype.hasOwnProperty.call(t,'syncAction'));
  const hadLegacyDeletes=deletedTickets.some(t=>Object.prototype.hasOwnProperty.call(t,'pendingCloudDelete'));
  const migrateLegacyShifts=localStorage.getItem(shiftsMigrationKey)!=='1';
  if(legacyTickets.length) await syncEngine.recordDiff('ticket',[],legacyTickets);
  for(const t of deletedTickets.filter(t=>t.pendingCloudDelete)){
    await syncEngine.persistTransition(state=>syncEngine.core.enqueue(state,{entity:'ticket',id:String(t.id),payload:{},delete:true},MTSyncEngineRuntime.uuid));
  }
  if(migrateLegacyShifts && shifts.length) await syncEngine.recordDiff('shift',[],shifts);
  if(migrateLegacyShifts) localStorage.setItem(shiftsMigrationKey,'1');
  tickets.forEach(t=>{delete t.syncAction;delete t.synced;});
  deletedTickets.forEach(t=>{delete t.pendingCloudDelete;});
  if(hadLegacyTicketFields && ((typeof ticketsStoreWritable!=='function')||ticketsStoreWritable())) await ticketsDbPut(tickets);
  if(hadLegacyDeletes) await saveDeletedTickets();
}
function isEntitySynced(entity,id,missing){
  if(!syncEngine) return false;
  if(entity==='ticket' && (missing?missing.has(String(id)):tickets.some(t=>String(t.id)===String(id)&&t.localJournalMissing))) return false;
  const record=syncEngine.state.records[MTSyncEngineCore.key(entity,id)];
  return !!record && record.committedRevision>0 && !record.tombstone && !record.conflict && !record.head && !record.tail;
}
function getEntityConflict(entity,id){
  return syncEngine && typeof syncEngine.conflictFor==='function' ? syncEngine.conflictFor(entity,id) : null;
}

function ticketToSyncPayload(t){
  // Захист від «зіпсованих» заявок, що могли залишитись у локальному
  // сховищі з давніх тестів: якщо id/date/time не є нормальним рядком
  // (наприклад, лишився об'єкт Date або порожнє значення), підставляємо
  // безпечні значення замість того, щоб відправити сміття в таблицю.
  const safeId = (typeof t.id === 'number' || typeof t.id === 'string') ? String(t.id) : String(Date.now());
  const safeDate = mtPayloadDate(t.date);
  const safeTime = (typeof t.time === 'string' && /^\d{2}:\d{2}$/.test(t.time)) ? t.time : formatTime(new Date());
  // Логін і приватна примітка лишаються локально. Геолокацію дублюємо у
  // людиночитаному вигляді, щоб службовий стовпець Sheets не був порожнім
  // для точки, створеної внутрішнім picker без legacy geoLink.
  const backupExtra = [];
  const geoUrl = typeof MTToolsCore!=='undefined' ? MTToolsCore.googleMapsUrl(t) : (t.geoLink||'');
  if(geoUrl) backupExtra.push(`Геолокація: ${geoUrl}`);
  // Фікс аудиту (P0): відкритий текст пароля в Google Sheets — це витік:
  // таблиця зазвичай спільна для бригади, а стовпець «нотатки_майстра» читає
  // будь-хто з доступом до листа. Тому в хмару йде лише позначка, що пароль
  // ІСНУЄ — сам він лишається в локальній IndexedDB та у зашифрованому файлі власника. Зворотний бік: парсер нотатки розуміє цю
  // позначку і не перетворює її на «пароль».
  if(t.password) backupExtra.push('Пароль: @local-only');
  // NEW: "Завантажити дані з хмари" раніше замінювала заявки лише на
  // id/date/time/content/sum/tags — місто/вулиця/будинок/квартира/ПІБ/
  // телефон/MAC/обладнання/оплата губились назавжди, хоча текст (content)
  // виглядав повним. Кладемо ці поля в окреме поле payload'а (не в
  // backupNote — щоб не роздувати той самий текстовий стовпець) — на боці
  // Apps Script воно йде в окремий стовпець "повніДаніJSON" (див. оновлений
  // скрипт), а при завантаженні з хмари відновлюємо їх назад.
  const fullData = {
    type:t.type, city:t.city, street:t.street, house:t.house, apartment:t.apartment,
    cityId:t.cityId, streetId:t.streetId,
    address:t.address, clientName:t.clientName, phone:t.phone, macAddress:t.macAddress,
    ...(t.amountUnknown?{amountUnknown:true}:{}),
    payment:t.payment, cashAmount:t.cashAmount, cardAmount:t.cardAmount, itemPayments:t.itemPayments, baseCallFee:t.baseCallFee, callFee:t.callFee, tariff:t.tariff, contractNumber:t.contractNumber,
    equipment:t.equipment, cables:t.cables, presetWorks:t.presetWorks, additionalWork:t.additionalWork,
    onuAccountingVersion:t.onuAccountingVersion,
    connectMasters:t.connectMasters,
    note:t.note, otherNote:t.otherNote, abonentNote:t.abonentNote, extraPhones:t.extraPhones,
    ...(globalThis.MTTicketIncident?.is(t)?{massIncident:MTTicketIncident.normalize(t.massIncident)}:{}),
    ...(Array.isArray(t.cableMeasurements)&&globalThis.MTCableMeter?{cableMeasurements:MTCableMeter.records(t)}:{}),
    ...(Array.isArray(t.cablePendingMeasurements)&&globalThis.MTCableMeter?{cablePendingMeasurements:MTCableMeter.pendingRecords(t)}:{}),
    signal:t.signal, geoLat:t.geoLat, geoLng:t.geoLng, geoLink:t.geoLink,
    geoRecordedAt:t.geoRecordedAt, geoSource:t.geoSource, geoAccuracy:t.geoAccuracy,
    networkPointIds:typeof MTToolsCore!=='undefined'?MTToolsCore.networkPointIds(t.networkPointIds):(Array.isArray(t.networkPointIds)?t.networkPointIds:[]),
    diagnosticHistory:typeof MTToolsCore!=='undefined'&&typeof MTToolsCore.sanitizeDiagnostics==='function'?MTToolsCore.sanitizeDiagnostics(t.diagnosticHistory||[]):(Array.isArray(t.diagnosticHistory)?t.diagnosticHistory:[])
  };
  return {id:safeId, date:safeDate, time:safeTime, content:t.content, sum:t.sum, tags:t.tags||[], backupNote: backupExtra.join('\n'), fullDataJson: JSON.stringify(fullData)};
}
function mtPayloadDate(value){
  const text=String(value??'').trim().replace(/^(\d{4})-(\d{2})-(\d{2})$/,'$3.$2.$1');
  const [day,month,year]=text.split('.').map(Number);
  const d=new Date(Date.UTC(year,month-1,day));
  return /^\d{2}\.\d{2}\.\d{4}$/.test(text)&&year>=1000&&d.getUTCFullYear()===year&&d.getUTCMonth()===month-1&&d.getUTCDate()===day?text:'';
}
function shiftToSyncPayload(s){
  return {id:s.id, date:mtPayloadDate(s.date), hours:s.hours, coworker:s.coworker};
}

async function loadFromCloud(){
  return restoreFromGoogleSheets('tickets');
}


async function sendAllToCloud(){
  /* Фікс аудиту: кнопка була «мертвою» (тост + return із недосяжним тілом).
     Повна заміна листа лишається вимкненою — це серверна операція з окремим
     протоколом відновлення. Натомість кнопка тепер чесна: надсилає ВСЕ
     несинхронізоване через безпечний журнал (той самий шлях, що й автоматична
     синхронізація) і нічого не перезаписує цілими таблицями. */
  if(!getScriptUrl()){ showToast('Спочатку вкажіть URL Apps Script у налаштуваннях'); return; }
  if(!syncEngine){ showToast('Синхронізація тимчасово недоступна — зміни збережено локально'); return; }
  const pending = syncEngine.pendingCount ? syncEngine.pendingCount() : 0;
  if(!pending){ showToast('У черзі немає записів · доставку не підтверджено'); renderSyncQueueBanner(); return; }
  showToast(`Надсилаю ${pending} несинхронізованих змін…`);
  const ok = await syncEngine.flush();
  if(document.getElementById('screen-tickets')?.classList.contains('active')) renderTicketsScreen();
  showToast(ok ? 'Обробку черги завершено' : 'У черзі залишились записи. Перевірте статус синхронізації у списку заявок.');
}

/* Окремі функції — працюють ТІЛЬКИ зі змінами, не торкаючись заявок.
   На відміну від loadFromCloud()/sendAllToCloud(), тут URL заявок ігнорується
   навіть якщо "URL Apps Script для змін" не заповнений — це явні кнопки
   саме для блоку "Синхронізація — Зміни", щоб не плутати користувача. */
/* Дата з таблиці може прийти як ДД.ММ.РРРР (рядок зі скрипта) — вона вже
   в потрібному форматі, але про всяк випадок підтримуємо й конвертацію,
   якщо колись формат зміниться на РРРР-ММ-ДД. */
async function sendShiftsToCloud(){
  /* Те саме, що й для заявок: безпечна відправка всього несинхронізованого
     через журнал замість мертвої «повної заміни» (сервер приймає зміни лише
     поштучно під захистом окремого recovery-протоколу). */
  const shiftsUrl = settings.shiftsScriptUrl ? String(settings.shiftsScriptUrl).trim() : '';
  if(!shiftsUrl && !getScriptUrl()){ showToast('Спочатку вкажіть URL Apps Script у налаштуваннях'); return; }
  if(!syncEngine){ showToast('Синхронізація тимчасово недоступна — зміни збережено локально'); return; }
  const pending = syncEngine.pendingCount ? syncEngine.pendingCount() : 0;
  if(!pending){ showToast('У черзі немає записів · доставку змін не підтверджено'); renderSyncQueueBanner(); return; }
  showToast(`Надсилаю ${pending} несинхронізованих записів…`);
  const ok = await syncEngine.flush();
  if(document.getElementById('screen-shifts')?.classList.contains('active')) renderShiftsScreen();
  showToast(ok ? 'Обробку черги завершено' : 'Не все надіслано — повторимо автоматично');
}

/* ---------- 3. Навігація між вкладками ---------- */

/* ---------- 4. Екран «Заявки» ---------- */
/* NEW: розбирає службовий стовпець "нотатки_майстра" (backupNote), який
   повертає таблиця для кожної заявки, і дістає з нього геолокацію та
   приватну примітку майстра — щоб відновити їх при завантаженні з хмари. */
/* ---------- 5. Екран «Калькулятор» ---------- */
/* Перевіряє, чи в калькуляторі є введені дані, які ще не збережені як заявка.
   Використовується, щоб попередити про втрату даних при перемиканні вкладки
   або закритті застосунку — щоб незбережена заявка не «загубилась» випадково. */
/* ---------- 6. Екран «Зміни» ---------- */
/* ---------- 7. Екран «Налаштування» ---------- */
/* ---- Експорт для NotebookLM ---- */
/* ---- Код Apps Script (для довідки користувачу) ---- */

/* ---------- 8. Прив'язка подій та ініціалізація ---------- */

async function sha256Hex(text){
  const enc = new TextEncoder().encode(text);
  const buf = await crypto.subtle.digest('SHA-256', enc);
  return Array.from(new Uint8Array(buf)).map(b=>b.toString(16).padStart(2,'0')).join('');
}

// NEW: чекає розблокування (якщо захист увімкнено) перш ніж застосунок
// продовжить ініціалізацію — жодні дані абонентів не підвантажуються і не
// малюються до успішного вводу пароля/відбитка.
async function registerBiometricCredential(){
  if(!window.PublicKeyCredential){ showToast('Цей браузер не підтримує вхід за відбитком'); return false; }
  try{
    const cred = await navigator.credentials.create({
      publicKey: {
        challenge: crypto.getRandomValues(new Uint8Array(32)),
        rp: {name: 'Майстер-Трекер'},
        user: {id: crypto.getRandomValues(new Uint8Array(16)), name: 'maister', displayName: 'Майстер-Трекер'},
        pubKeyCredParams: [{alg:-7, type:'public-key'}, {alg:-257, type:'public-key'}],
        authenticatorSelection: {authenticatorAttachment:'platform', userVerification:'required'},
        timeout: 30000
      }
    });
    if(!cred) return false;
    settings.appLockCredentialId = btoa(String.fromCharCode(...new Uint8Array(cred.rawId)));
    saveSettings();
    return true;
  }catch(err){
    globalThis.MTSafeError?.reportError?.(err,{scope:'app-lock-webauthn',userMessage:'Не вдалося налаштувати відбиток.'});
    showToast('Не вдалося налаштувати відбиток — спробуйте ще раз або лишіть лише пароль');
    return false;
  }
}


// Delivery continues independently of animation frames, including in background.
let syncIndicatorsPending=false;
function scheduleSyncIndicators(){
  if(syncIndicatorsPending)return;
  syncIndicatorsPending=true;
  requestAnimationFrame(()=>{
    syncIndicatorsPending=false;
    if(document.getElementById('syncQueueBanner'))renderSyncQueueBanner();
    const badges=document.querySelectorAll('#screen-tickets .ticket-card [data-table-badge]');
    if(badges.length){
      const missing=new Set();
      for(const t of tickets)if(t.localJournalMissing)missing.add(String(t.id));
      for(const badge of badges){
        const id=badge.closest('.ticket-card').dataset.id;
        const html=ticketTableBadge({id},missing);
        if(badge.outerHTML!==html)badge.outerHTML=html;
      }
    }
    for(const row of document.querySelectorAll('#shiftHistoryCard .shift-row')){
      if(!!getEntityConflict('shift',row.dataset.id)!==!!row.querySelector('.shift-conflict-btn')){
        renderShiftHistory();
        break;
      }
    }
  });
}
async function init(){
  globalThis.mtAppInitializing=true;
  // NEW: тема (data-theme) визначає ВСІ кольорові CSS-змінні (--bg, --text,
  // --accent тощо) — вони не мають запасного значення без цього атрибута.
  // Якщо застосувати тему ПІСЛЯ показу екрана блокування, сам цей екран
  // лишається без кольорів (прозорий фон, змішується зі статичною
  // розміткою під ним) — саме це й сталось на скріншоті. Тема суто
  // косметична і не показує жодних чутливих даних, тож застосовувати її
  // до розблокування абсолютно безпечно.
  applyTheme();
  globalThis.performance?.mark?.('mt-before-unlock');
  await ensureAppUnlocked(); // якщо ввімкнено захист входу — чекаємо пароль/відбиток, перш ніж щось малювати чи підвантажувати
  globalThis.performance?.mark?.('mt-unlocked');
  await MTSingleWriterLock.acquire();
  /* Пункт 16 (аудит v91.27): системні секрети (Telegram-токен, HMAC-ключ
     синхронізації) відновлюються з шифрованого vault ДО створення sync
     engine, Telegram-функцій і рендеру налаштувань; legacy plaintext у
     localStorage автоматично мігрує в vault і стирається. Збій етапу не
     вбиває init: додаток лишається в legacy-режимі (секрети в пам'яті з
     localStorage), токен не втрачається. */
  try{
    if(typeof backupDb === 'undefined' || !backupDb) backupDb = await openBackupDb();
    if(typeof mtSettingsSecretsRestoreIntoSettings === 'function') await mtSettingsSecretsRestoreIntoSettings();
  }catch(secretsVaultError){
    globalThis.MTSafeError?.reportError?.(secretsVaultError,{scope:'settings-secrets-vault'});
  }
  /* Фікс аудиту (P0 сталість): кожен етап ініціалізації сховищ ізоляється.
     Раніше один необроблений reject (журнал синхронізації в приватному режимі
     Firefox, заблокований IndexedDB) вбивав init() цілком — білий екран замість
     даних. Тепер збій етапу переводить застосунок у деградований локальний
     режим із поясненням, а не у білий екран. */
  try{
    ticketsDb = await openTicketsDb();
  }catch(dbOpenError){
    ticketsDb = null;
    globalThis.MTSafeError?.reportError?.(dbOpenError,{scope:'tickets-db-open',userMessage:'Локальна база заявок недоступна.'});
  }
  try{
    await MTSubscriberVault.init(ticketsDb,backupDb);
    const trashRaw=localStorage.getItem('deletedTickets');
    if(trashRaw)deletedTickets=MTSubscriberVault.localRead('deletedTickets',trashRaw);
  }catch{
    document.body.textContent='Не вдалося перевірити захищені поля. Збережені записи не видалено. Відкрийте цей профіль знову. Не очищайте дані застосунку.';
    return;
  }
  if(typeof mtRecoverLocalWrite==='function' && ticketsDb){
    try{await mtRecoverLocalWrite();}
    catch(error){
      globalThis.MTSafeError?.reportError?.(error,{scope:'local-recovery'});
      document.body.textContent='Не вдалося перевірити незавершений запис. Дані збережено. Звільніть місце та відкрийте застосунок знову.';
      return;
    }
  }
  bindTabBar();
  bindTicketsScreen();
  bindCalculatorScreen();
  bindShiftsScreen();
  bindToolsScreen();
  bindSettingsScreen();

  let fullTicketsRead=false;
  try{
    await loadTicketsFromIdb();
    fullTicketsRead=!!ticketsDb&&!ticketsStorageDegraded; // підвантажує заявки з IndexedDB (з одноразовою міграцією зі старого localStorage) — має відбутись ДО міграції фото
  }catch(loadError){
    globalThis.MTSafeError?.reportError?.(loadError,{scope:'tickets-load',userMessage:'Не вдалося прочитати локальну базу заявок.'});
    try{ const fallbackLegacy=loadJSON('tickets',[]); if(Array.isArray(fallbackLegacy)) tickets=fallbackLegacy; }catch(_legacyError){}
    showToast('⚠️ Не вдалося відкрити локальну базу заявок. Дані лишаються в аварійному режимі — не закривайте застосунок.');
  }
  // Store-ready gate for the dispatcher outbox (v91.95): tickets are known only
  // after loadTicketsFromIdb() resolves. Until this flag is set an empty
  // `tickets` array must never be read as "ticket is missing" (v91.88 wipe race).
  window.__mtTicketsStoreReady = true;
  if(fullTicketsRead&&typeof mtDeliverCommittedReports==='function'){
    const notice=await mtDeliverCommittedReports();
    if(notice)showToast(notice);
  }
  syncTicketsSnapshot = JSON.parse(JSON.stringify(tickets));
  syncShiftsSnapshot = JSON.parse(JSON.stringify(shifts));
  if(typeof mtRequestPersistentStorage==='function') mtRequestPersistentStorage(); // фон запит persist(): захист від витіснення сховища ОС
  try{
  const syncTransport = MTSyncTransport.create({
    fetch: window.fetch.bind(window),
    url: ()=>getScriptUrl(),
    secret: ()=>String(settings.syncHmacSecret||''),
    random: ()=>MTSyncEngineRuntime.uuid(),
    now: ()=>Date.now(),
    postTimeoutMs:8000,
    verifyTimeoutMs:4000,
    verifyDelays:[300,900]
  });
  syncEngine = await new MTSyncEngineRuntime.Engine({
    transport:syncTransport,
    online:()=>navigator.onLine && !!getScriptUrl() && String(settings.syncHmacSecret||'').length>=32,
    // Фікс аудиту P1 (продуктивність): незалежні зміни летять паралельно
    // (макс. 3 з'єднання), а ланцюжки правок одного запису лишаються строго
    // послідовними — серверний CAS по revision це гарантує.
    concurrency:3,
    // Зараз shiftsSyncAutoRetryBlocked() завжди повертає false: сервер не віддає
    // окремого коду «немає таблиці змін», тож жодна серверна помилка не вимикає
    // автоматичні повтори смен — вони працюють як звичайно. Хук лишається точкою
    // розширення: якщо явний сигнал конфігурації колись з'явиться, блокування
    // вмикатиметься саме тут. Заявки це не зачіпає.
    retryPolicy:(pending)=>!(typeof shiftsSyncAutoRetryBlocked==='function' && shiftsSyncAutoRetryBlocked(pending)),
    onChange:(_pending,confirmedAt)=>{
      if(confirmedAt) renderSyncLastConfirmation(confirmedAt);
      scheduleSyncIndicators();
    }
  }).init();
  }catch(engineError){
    // Рушій/журнал недоступні — НЕ привід втрачати застосунок: syncEngine=null
    // — стан, який застосунок підтримував завжди (вимкнена хмара). Дані лишаються
    // локально, журнал буде відновлено наступного запуску.
    syncEngine = null;
    globalThis.MTSafeError?.reportError?.(engineError,{scope:'sync-engine-init',userMessage:'Синхронізацію тимчасово вимкнено.'});
    showToast('⚠️ Синхронізацію тимчасово вимкнено: журнал недоступний. Застосунок працює локально — усі зміни збережено.');
  }
  if(syncEngine){
    try{ await migrateLegacySyncState(); }
    catch(migrateError){ globalThis.MTSafeError?.reportError?.(migrateError,{scope:'legacy-sync-migration'}); }
    if(typeof mtRecoverShiftIntent==='function')await mtRecoverShiftIntent();
  }

  try{
    photoDb = await openPhotoDb();
    if(fullTicketsRead&&photoDb&&MTSingleWriterLock.canWrite()){
      await migrateLegacyPhotosToIdb();
      await mtTrashRecover();
      await cleanupExpiredDeletedTickets();
    }
    if(!backupDb)backupDb = await openBackupDb();
    if(fullTicketsRead&&photoDb&&backupDb&&MTSingleWriterLock.canWrite())await maybeRunDailyBackup();
    maybeOfferExternalDailyBackup(); // зовнішній файл пропонується раз на день, але завантажується лише після кліку
  }catch(auxStorageError){
    // Фото- та бекап-сховище — другорядні інфраструктури: їх збій не повинен
    // зупиняти інтерфейс. Решту застосунок зробить без них.
    globalThis.MTSafeError?.reportError?.(auxStorageError,{scope:'aux-storage-init'});
  }

  renderTicketsScreen();
  resetCalcForm(currentTicketDate);
  renderShiftsScreen();
  if(typeof mtConsumeShiftsFallbackNotice==='function' && mtConsumeShiftsFallbackNotice()){
    showToast('⚠️ Зміни відновлено з аварійної копії — попередній запис не вдався');
  }
  // Tools are mounted by switchTab. Keep the settings form and datalists ready.
  if(document.getElementById('screen-tools')?.classList.contains('active'))renderToolsScreen();
  renderSettingsScreen();

  if(fullTicketsRead&&MTSingleWriterLock.canWrite())mtRecoverOrders();
  await restoreDraftIfAny();
  bindDraftAutosave();
  setInterval(saveDraftToLocalStorage, 30000);

  if(fullTicketsRead&&MTSingleWriterLock.canWrite()&&navigator.onLine&&typeof retryPendingTelegramBackups==='function')
    void retryPendingTelegramBackups().catch(()=>{});
  if(typeof mtResumeOfflineShifts==='function'){
    window.addEventListener('online',mtResumeOfflineShifts);
    void mtResumeOfflineShifts();
  }
  maybeShowMonthlyCleanupReminder(); // NEW: 1-го числа кожного місяця — нагадування почистити файли бекапів
  maybeSendMonthlyTelegramReport(); // NEW: перший доступний запуск місяця, без повтору після невідомої відповіді

  document.getElementById('syncQueueRetryBtn').addEventListener('click', retrySyncQueue);
  window.addEventListener('online', ()=>{
    showToast('Інтернет з\'явився — синхронізую...');
    if(syncEngine) Promise.resolve(syncEngine.flush()).catch(()=>{}); // у деградованому режимі рушія немає — інакше unhandledRejection на кожен вихід у мережу
    retryPendingTelegramBackups();
    void maybeSendMonthlyTelegramReport();
  });
  window.addEventListener('offline', renderSyncQueueBanner);
  // Stage 2D: довідник адрес для AI — надсилаємо лише якщо є непередані зміни
  if(typeof mtDirectorySyncBoot==='function'){ try{ mtDirectorySyncBoot(); }catch(_e){} }
  globalThis.mtStartMonthlyDriveBackup?.(()=>fullTicketsRead&&!ticketsStorageDegraded&&!!photoDb&&!!backupDb&&!!syncEngine?.state?.records&&!syncEngine.restoreBlocked&&MTSingleWriterLock.canWrite());
  // Маркер завершення init(): використовують браузерні E2E-тести (e2e/) і
  // діагностика, щоб відрізнити «застосунок ще ініціалізується» від «готовий».
  globalThis.performance?.mark?.('mt-ready');
  window.__mtAppInitDone = true;
  globalThis.mtAppInitializing=false;
  if(MTSingleWriterLock.canWrite())void mtStorageNotice();
  window.addEventListener('pageshow',mtResumeCalendar);
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')mtResumeCalendar();});
  setInterval(mtResumeCalendar,60000);
}

document.addEventListener('DOMContentLoaded', init);

/* Реєстрація Service Worker — кешує застосунок у браузері, щоб він
   відкривався і без інтернету. Синхронізація зі скриптом Google
   при цьому все одно вимагає мережі — це стосується лише завантаження
   самого інтерфейсу. */
if('serviceWorker' in navigator){
  let serviceWorkerRefreshing=false;
  let serviceWorkerUpdateOffered=null;
  let waitingVersion=null;
  // Оновлення PWA не має виривати користувача з роботи. Якщо зараз щось
  // незакінчене (незбережена форма, відкрита модалка, замер швидкості,
  // розміщення точки на карті) — не перезавантажуємо, а показуємо компактне
  // запрошення. Перезавантаження завжди одноразове (serviceWorkerRefreshing).
  function serviceWorkerUpdateIsSafe(){
    try{
      if(globalThis.mtAppInitializing||globalThis.mtPhotoWrites||
        (typeof mtPhotoBatch!=='undefined'&&mtPhotoBatch?.pending.size)||
        (typeof mtSnapshotBusy!=='undefined'&&mtSnapshotBusy)||
        document.getElementById('saveTicketBtn')?.disabled||
        document.getElementById('screen-calculator')?.classList.contains('active')||
        globalThis.MTSingleWriterLock?.canWrite()===false)return false;
      if(typeof syncFormToState==='function') syncFormToState();
      if(typeof hasUnsavedChanges==='function' && hasUnsavedChanges()) return false;
      const modalRoot=(typeof document!=='undefined'&&document.getElementById)?document.getElementById('modalRoot'):null;
      if(modalRoot&&modalRoot.children&&modalRoot.children.length) return false;
      if(typeof toolsSpeedController!=='undefined'&&toolsSpeedController) return false;
      if(typeof MTToolsMap!=='undefined'&&typeof MTToolsMap.isPointPlacementActive==='function'&&MTToolsMap.isPointPlacementActive()) return false;
      return true;
    }catch(_error){ return false; }
  }
  function serviceWorkerApplyUpdate(){
    if(serviceWorkerRefreshing) return false;
    if(waitingVersion||!serviceWorkerUpdateIsSafe()){
      if(typeof showToast==='function')showToast('Завершіть роботу, закрийте всі вікна Майстер-Трекера та відкрийте його знову.');
      return false;
    }
    serviceWorkerRefreshing=true;
    try{
      const saved=saveDraftToLocalStorage();
      const finish=confirmed=>{
        if(confirmed===false||!serviceWorkerUpdateIsSafe()){serviceWorkerRefreshing=false;return;}
        window.location.reload();
      };
      if(saved&&typeof saved.then==='function')saved.then(finish).catch(()=>{serviceWorkerRefreshing=false;});
      else finish(saved);
    }catch{serviceWorkerRefreshing=false;}
    return true;
  }
  function serviceWorkerHideUpdateOffer(){ const root=document.getElementById('appUpdateRoot'); if(root) root.innerHTML=''; }
  function serviceWorkerShowUpdateOffer(version=mtActiveServiceWorkerCacheName||'unknown'){
    const root=document.getElementById('appUpdateRoot');
    if(!root||serviceWorkerUpdateOffered===version) return false;
    serviceWorkerUpdateOffered=version;
    root.innerHTML='<div class="card app-update-card"><div style="flex:1;font-size:13px;line-height:1.35;">Доступне оновлення застосунку</div><button type="button" class="btn btn-accent btn-sm" id="appUpdateApplyBtn">Оновити</button><button type="button" class="btn btn-sm" id="appUpdateLaterBtn">Пізніше</button></div>';
    const apply=document.getElementById('appUpdateApplyBtn'), later=document.getElementById('appUpdateLaterBtn');
    if(apply) apply.onclick=()=>serviceWorkerApplyUpdate();
    if(later) later.onclick=()=>serviceWorkerHideUpdateOffer();
    return true;
  }
  window.mtOfferRuntimeRestart=serviceWorkerShowUpdateOffer;
  function observeWaiting(reg){
    const worker=reg.waiting;
    if(!worker||!navigator.serviceWorker.controller)return;
    const channel=new MessageChannel();
    channel.port1.onmessage=({data})=>{
      channel.port1.close();
      if(reg.waiting!==worker||typeof data!=='string')return;
      waitingVersion=data;
      serviceWorkerShowUpdateOffer(data);
    };
    try{worker.postMessage({type:'MT_WAITING_VERSION'},[channel.port2]);}
    catch(_){channel.port1.close();}
  }
  let serviceWorkerRegistration=null;
  let serviceWorkerLastUpdateCheck=Date.now();
  let mtActiveServiceWorkerCacheName=null;
  /* Фікс аудиту: раніше перевірка оновлення відбулася лише один раз при завантаженні.
     installer у полі тримає застосунок відкритим годинами — нову версію він міг не
     побачити ніколи. Додамо делікатний poll: раз на 6 годин + при поверненні
     в активну вкладку (з хвилинним троттлом для фізичного PWA update gate). */
  function serviceWorkerPollUpdate(){
    try{
      if(!serviceWorkerRegistration || typeof serviceWorkerRegistration.update!=='function') return;
      const now=Date.now();
      if(now-serviceWorkerLastUpdateCheck<60*1000) return;
      serviceWorkerLastUpdateCheck=now;
      Promise.resolve(serviceWorkerRegistration.update()).catch(()=>{});
    }catch(_error){}
  }
  // SW сповіщає про активований кеш-набір: запам'ятовуємо його для діагностики;
  // якщо це оновлення наявного встановлення, а користувач зайнятий — підсвічуємо
  // банер «оновлення доступно», щоб зміни не залишилися непоміченими.
  navigator.serviceWorker.addEventListener('message',(event)=>{
    const data=event&&event.data;
    if(!data||data.type!=='MT_SW_ACTIVATED') return;
    mtActiveServiceWorkerCacheName=data.cacheName||null;
    if(data.upgrade&&!serviceWorkerRefreshing&&typeof showToast==='function'&&!serviceWorkerUpdateIsSafe()){
      serviceWorkerShowUpdateOffer();
    }
  });
  navigator.serviceWorker.addEventListener('controllerchange',()=>{
    // A first claim needs no navigation. Never interrupt a live operation.
    if(!navigator.serviceWorker.controller||waitingVersion)return;
    if(globalThis.MTDispatcherRuntimeGuard?.reason()==='MIXED_RUNTIME')serviceWorkerShowUpdateOffer();
  });
  window.addEventListener('load', ()=>{
    navigator.serviceWorker.register('sw.js',{updateViaCache:'none'})
      .then((registration)=>{
        serviceWorkerRegistration=registration;
        const watch=()=>{
          const worker=registration.installing;
          worker?.addEventListener('statechange',()=>{
            if(worker.state==='installed')observeWaiting(registration);
          });
          observeWaiting(registration);
        };
        registration.addEventListener('updatefound',watch);
        watch();
        serviceWorkerLastUpdateCheck=Date.now();
        return registration.update();
      })
      .catch(err=>globalThis.MTSafeError?.reportError?.(err,{scope:'service-worker-update',userMessage:'Не вдалося оновити застосунок.'}));
    setInterval(serviceWorkerPollUpdate, 6*60*60*1000);
    if(typeof document!=='undefined'&&document.addEventListener){
      document.addEventListener('visibilitychange',()=>{ if(document.visibilityState==='visible') serviceWorkerPollUpdate(); });
    }
    window.addEventListener('pageshow',serviceWorkerPollUpdate);
    window.addEventListener('focus',serviceWorkerPollUpdate);
  });
  window.__mtServiceWorkerDiagnostics=()=>({cacheName:mtActiveServiceWorkerCacheName, refreshing:serviceWorkerRefreshing});
}

/* Попередження при закритті вкладки/застосунку, якщо в калькуляторі є
   незбережені дані. Працює лише в звичайному браузері (Chrome тощо) —
   у PWA-режимі або деяких мобільних webview це попередження може не
   показуватись через обмеження платформи, але шкоди від нього немає. */
window.addEventListener('beforeunload', (e)=>{
  // NEW: та сама причина, що й у bindTabBar вище — прибрано editingTicketId===null,
  // яке раніше вимикало це попередження для редагування вже існуючої заявки.
  syncFormToState();
  if(hasUnsavedChanges()){
    e.preventDefault();
    e.returnValue = '';
  }
});
