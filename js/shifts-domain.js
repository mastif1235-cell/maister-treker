/* Canonical shift workflows, reports and bindings. */

function renderShiftCalendar(){
  document.getElementById('shiftCalMonthLabel').textContent = `${MONTH_NAMES[shiftCalendarViewDate.getMonth()]} ${shiftCalendarViewDate.getFullYear()}`;
  const grid = document.getElementById('shiftCalGrid');
  const year = shiftCalendarViewDate.getFullYear(), month = shiftCalendarViewDate.getMonth();
  const firstDow = (new Date(year, month, 1).getDay() + 6) % 7; // понеділок=0
  const daysInMonth = new Date(year, month+1, 0).getDate();
  const todayStr = formatDate(new Date());

  const hoursByDate = {};
  shifts.forEach(s=>{ hoursByDate[s.date] = (hoursByDate[s.date]||0) + (Number(s.hours)||0); });

  let html = DOW_NAMES.map(d=>`<div class="cal-dow">${d}</div>`).join('');
  for(let i=0;i<firstDow;i++) html += `<div class="cal-day empty"></div>`;
  for(let day=1; day<=daysInMonth; day++){
    const dateStr = formatDate(new Date(year, month, day));
    const isToday = dateStr===todayStr;
    const isSelected = dateStr===currentShiftDate;
    const hasShift = hoursByDate[dateStr] > 0;
    html += `<button type="button" aria-pressed="${isSelected}" aria-label="${dateStr}" class="cal-day ${isToday?'today':''} ${isSelected?'selected':''}" data-date="${dateStr}">${day}${hasShift?'<span class="dot"></span>':''}</button>`;
  }
  grid.innerHTML = html;
}

function renderShiftsScreen(){
  document.getElementById('currentShiftDateDisplay').textContent = currentShiftDate;
  document.getElementById('shiftCalendarToggleBtn').setAttribute('aria-label', `Календар змін, ${currentShiftDate}`);
  renderCoworkerGrid();
  renderStatsMonthLabel();
  renderYearChart();
  renderShiftStats();
  renderShiftHistory();
}



/* Графік годин по місяцях обраного року — щоб одразу бачити, в якому місяці скільки відпрацьовано */



let shiftSaveInProgress=false;

async function saveShiftFromScreen(rows,success,retry,onSaved){
  shiftSaveInProgress=true;
  const addButton=document.getElementById('addShiftBtn');
  addButton.disabled=true;
  try{
    const result=await saveShiftList(rows);
    if(result.review)return;
    if(!result.local){
      showToast('⚠️ Не вдалося зберегти зміну. Звільніть місце й '+retry+'.',5000);
      return;
    }
    onSaved?.();
    renderShiftsScreen();
    const local=result.local==='fallback'?' · в аварійній копії':' · локально';
    const status=result.queued?' · передано в чергу':' · чергу синхронізації не записано';
    showToast(success+local+status,result.queued?2200:5000);
    syncShiftsMonthlyTelegramMessage();
  }finally{
    addButton.disabled=false;
    shiftSaveInProgress=false;
  }
}

async function addShift(){
  if(shiftSaveInProgress)return;
  const input=document.getElementById('shiftHours');
  const submitted=input.value;
  const enteredHours=Number(String(submitted).trim().replace(',','.'));
  if(!/^\d+(?:[.,]\d{1,3})?$/.test(String(submitted).trim())||enteredHours>48){showToast('Вкажіть години від 0 до 48');return;}
  const hours=roundWorkedHours(enteredHours);
  if(!hours||hours<=0){ showToast('Вкажіть кількість годин');return; }
  const selected=[...coworkerSelection].join(', ');
  const date=currentShiftDate;
  const shift={id:MTSyncEngineRuntime.uuid(),date,hours,coworker:selected||'Сам'};
  if(typeof settings!=='undefined'&&Number.isFinite(settings.hourlyRate))shift.hourlyRate=settings.hourlyRate;
  const message=hours!==enteredHours?`Зміну додано · округлено до ${hours} год`:'Зміну додано';
  await saveShiftFromScreen([...shifts,shift],message,'натисніть «Додати зміну» ще раз',()=>{
    if(currentShiftDate===date){
      if(input.value===submitted)input.value='';
      if([...coworkerSelection].join(', ')===selected)coworkerSelection=new Set();
      statsViewDate=parseDate(date);
    }
  });
}

async function deleteShift(id){
  if(shiftSaveInProgress)return;
  if(!await openConfirmModal({title:'Видалити цю зміну?',message:'Зміну буде видалено з локального списку. Синхронізація з таблицею виконується окремо.',confirmLabel:'Видалити',danger:true}))return;
  if(shiftSaveInProgress||!shifts.some(s=>String(s.id)===String(id)))return;
  await saveShiftFromScreen(shifts.filter(s=>String(s.id)!==String(id)),'Зміну видалено','повторіть видалення');
}

/* Текстовий звіт за обраний місяць — для копіювання/відправки у Viber, Telegram тощо */
function buildShiftMonthReport(){
  const monthShifts = shifts.filter(s=>isSameMonth(s.date, statsViewDate))
    .sort((a,b)=> parseDateStrict(a.date)-parseDateStrict(b.date)||String(a.id).localeCompare(String(b.id)));
  return formatShiftMonthText(monthShifts, statsViewDate, MONTH_NAMES);
}

// NEW: одне повідомлення в Telegram на весь поточний місяць — щодня (при
// кожній зміні, доданій чи видаленій) редагується, а не дублюється новим.
// 1-го числа нового місяця автоматично починається НОВЕ повідомлення. По
// суті це живий бекап "Змін" прямо в переписці з ботом — на випадок втрати
// телефону видно все за місяць одним поглядом, без імпорту файлів.
function buildCurrentMonthShiftsTelegramText(now=new Date()){
  const monthShifts = shifts.filter(s=>isSameMonth(s.date, now))
    .sort((a,b)=> parseDateStrict(a.date)-parseDateStrict(b.date)||String(a.id).localeCompare(String(b.id)));
  return formatShiftMonthText(monthShifts, now, MONTH_NAMES, `оновлено: ${formatDate(new Date())} ${formatTime(new Date())}`); // NEW: видно, що повідомлення живе й актуальне, а не застигле
}
let shiftsTelegramSyncBusy = false;
let shiftsTelegramSyncQueued = false;
// Only a job that never entered fetch may be retried automatically.
async function mtResumeOfflineShifts(){
  if(!navigator.onLine||globalThis.MTSingleWriterLock?.canWrite?.()===false)return;
  const chat=(settings.tgMyChatId||'').trim();
  if(!chat||!settings.tgBotToken)return;
  try{
    for(const k of Object.keys(localStorage)){
      const match=/^mtShiftUnsent:(\d{4})-(\d{2}):(.+)$/.exec(k);
      if(match&&match[3]===chat&&localStorage.getItem(k)==='1')
        await syncShiftsMonthlyTelegramMessage(new Date(+match[1],+match[2]-1,1));
    }
  }catch{showToast('Не вдалося перевірити чергу змін Telegram.');}
}
async function syncShiftsMonthlyTelegramMessage(month=new Date()){
  const token = (settings.tgBotToken||'').trim();
  const chatId = (settings.tgMyChatId||'').trim();
  if(!token || !chatId) return; // не налаштовано — тихо виходимо, це не обов'язкова функція
  // NEW: якщо додати дві зміни поспіль дуже швидко (наприклад, два різних
  // напарники за один день), обидва виклики цієї функції могли стартувати
  // майже одночасно — обидва бачили, що tgShiftsMsgId ще не встановлено для
  // цього місяця, і ОБИДВА надсилали НОВЕ повідомлення в Telegram замість
  // одного. Якщо синк уже йде, не запускаємо другий паралельно: позначаємо
  // один повтор після завершення поточного. Так останній текст включить усі
  // швидкі зміни, незалежно від фактичної затримки Telegram.
  const monthKey=localMonthKey(month);
  const unsent='mtShiftUnsent:'+monthKey+':'+chatId;
  if(globalThis.navigator?.onLine===false){
    try{localStorage.setItem(unsent,'1');}
    catch{globalThis.showToast?.('Зміна збережена. Звіт Telegram надішліть вручну.');}
    return;
  }
  if(shiftsTelegramSyncBusy){
    shiftsTelegramSyncQueued = true;
    return;
  }
  shiftsTelegramSyncBusy = true;
  try{
    const text = buildCurrentMonthShiftsTelegramText(month);
    if(text.length>4096){globalThis.showToast?.('Звіт змін завеликий для Telegram. Скопіюйте повний текст.');return;}
    const key='mtShiftTelegram:'+monthKey+':'+chatId,store=globalThis.localStorage;
    const marker=store?.getItem(key)||settings.tgShiftIntent?.[key];
    store?.removeItem(unsent);
    if(marker==='pending'){globalThis.showToast?.('Доставка змін невідома. Перевірте Telegram.');return;}
    const previous=Number(marker)||(settings.tgShiftsMsgMonth===monthKey&&(!settings.tgShiftsMsgChat||settings.tgShiftsMsgChat===chatId)?settings.tgShiftsMsgId:0);
    const mark=value=>{
      if(store){if(value)store.setItem(key,value);else store.removeItem(key);}
      else{settings.tgShiftIntent||={};settings.tgShiftIntent[key]=value;saveSettings();}
    };
    const send=(method,fields)=>fetch(`https://api.telegram.org/bot${token}/${method}`,{
      method:'POST',headers:{'Content-Type':'application/json'},
      signal:globalThis.AbortSignal?.timeout?.(30000),body:JSON.stringify({chat_id:chatId,text,...fields})
    });
    if(previous){
      const res=await send('editMessageText',{message_id:previous});
      const data=await res.json();
      if(res.ok&&data.ok===true||res.status===400&&/message is not modified/i.test(data.description))return;
      if(res.status!==400||data.ok!==false||!/message to edit not found/i.test(data.description)){
        globalThis.showToast?.('Не вдалося оновити зміни. Старе повідомлення збережено.');return;
      }
    }
    mark('pending');
    const res=await send('sendMessage',{});
    const data=await res.json();
    if(data.ok===false&&res.status<500){
      mark('');
      globalThis.showToast?.(res.status===429?'Telegram обмежив запити. Зміна збережена, надішліть звіт пізніше.':'Зміна збережена. Telegram відхилив звіт. Перевірте доступ бота до чату.');
      return;
    }
    const id=data.result?.message_id;
    if(!res.ok||data.ok!==true||!Number.isSafeInteger(id)||id<1||String(data.result?.chat?.id)!==chatId)throw Error('TELEGRAM_UNKNOWN');
    mark(String(id));
    settings.tgShiftsMsgId=id;settings.tgShiftsMsgMonth=monthKey;settings.tgShiftsMsgChat=chatId;
    saveSettings();
  }catch(e){globalThis.showToast?.('Доставку змін не підтверджено. Перевірте Telegram.');}
  finally{
    shiftsTelegramSyncBusy = false;
    if(shiftsTelegramSyncQueued){
      shiftsTelegramSyncQueued = false;
      syncShiftsMonthlyTelegramMessage();
    }
  }
}

async function shareMonthShifts(){
  const text = buildShiftMonthReport();
  try{
    if(navigator.share){ await navigator.share({title:'Зміни за місяць', text}); return; }
    throw new Error('share-unsupported');
  }catch(e){
    if(e.name==='AbortError') return;
    try{ await navigator.clipboard.writeText(text); showToast('Звіт за місяць скопійовано в буфер обміну'); }
    catch(e2){ showToast('Не вдалося скопіювати звіт'); }
  }
}
// NEW: надіслати звіт по змінах у Telegram собі особисто — за будь-який місяць,
// який зараз обрано на екрані "Зміни" (гортаєте стрілками ‹ › і тиснете, коли треба)
async function sendShiftsReportToTelegram(){
  const chatId = (settings.tgMyChatId||'').trim();
  if(!settings.tgBotToken || !chatId){ showToast('Спочатку заповніть токен і ваш особистий Chat ID в Налаштуваннях'); return; }
  const key='mtShiftTelegram:'+localMonthKey(statsViewDate)+':'+chatId;
  if(localStorage.getItem(key)==='pending'){
    if(!await openConfirmModal({title:'Перевірили чат Telegram?',message:'Доставку не підтверджено. Повторіть лише якщо звіту в чаті немає.',confirmLabel:'Звіту немає, повторити',cancelLabel:'Не надсилати'}))return;
    if(shiftsTelegramSyncBusy||localStorage.getItem(key)!=='pending'||chatId!==settings.tgMyChatId.trim())return;
    localStorage.removeItem(key);
    return syncShiftsMonthlyTelegramMessage(statsViewDate);
  }
  const text = buildShiftMonthReport();
  showToast('Надсилаю звіт по змінах…');
  const res = await sendToTelegramChat(chatId, text, null, null);
  showToast(res.ok ? '✅ Звіт надіслано!' : `Не вдалося надіслати: ${res.reason}`);
}

function bindShiftsScreen(){
  document.getElementById('prevShiftDayBtn').addEventListener('click', ()=>{ currentShiftDate = shiftDate(currentShiftDate,-1); renderShiftsScreen(); });
  document.getElementById('nextShiftDayBtn').addEventListener('click', ()=>{ currentShiftDate = shiftDate(currentShiftDate,1); renderShiftsScreen(); });

  document.getElementById('shiftCalendarToggleBtn').addEventListener('click', ()=>{
    const panel = document.getElementById('shiftCalendarPanel');
    const open=!panel.classList.toggle('hidden');
    document.getElementById('shiftCalendarToggleBtn').setAttribute('aria-expanded', String(open));
    if(open){ shiftCalendarViewDate = parseDate(currentShiftDate); renderShiftCalendar(); }
  });
  document.getElementById('shiftCalPrevMonth').addEventListener('click', ()=>{
    shiftCalendarViewDate.setMonth(shiftCalendarViewDate.getMonth()-1, 1); renderShiftCalendar();
  });
  document.getElementById('shiftCalNextMonth').addEventListener('click', ()=>{
    shiftCalendarViewDate.setMonth(shiftCalendarViewDate.getMonth()+1, 1); renderShiftCalendar();
  });
  document.getElementById('shiftCalGrid').addEventListener('click', e=>{
    const day = e.target.closest('[data-date]'); if(!day) return;
    currentShiftDate = day.dataset.date;
    document.getElementById('shiftCalendarPanel').classList.add('hidden');
    document.getElementById('shiftCalendarToggleBtn').setAttribute('aria-expanded','false');
    renderShiftsScreen();
  });

  // Навігація по місяцях у блоці статистики/графіку — незалежна від дня додавання зміни
  document.getElementById('statsPrevMonth').addEventListener('click', ()=>{
    statsViewDate.setMonth(statsViewDate.getMonth()-1, 1);
    renderStatsMonthLabel(); renderYearChart(); renderShiftStats(); renderShiftHistory();
  });
  document.getElementById('statsNextMonth').addEventListener('click', ()=>{
    statsViewDate.setMonth(statsViewDate.getMonth()+1, 1);
    renderStatsMonthLabel(); renderYearChart(); renderShiftStats(); renderShiftHistory();
  });

  // Клік по стовпцю графіку — переключає обраний місяць
  document.getElementById('yearChart').addEventListener('click', e=>{
    const bar = e.target.closest('[data-month]'); if(!bar) return;
    statsViewDate.setMonth(Number(bar.dataset.month), 1);
    renderStatsMonthLabel(); renderYearChart(); renderShiftStats(); renderShiftHistory();
  });

  document.getElementById('shareMonthBtn').addEventListener('click', shareMonthShifts);
  document.getElementById('tgShiftsReportBtn').addEventListener('click', sendShiftsReportToTelegram);

  document.querySelectorAll('.hq-btn').forEach(btn=>{
    btn.addEventListener('click', ()=>{ document.getElementById('shiftHours').value = btn.dataset.h; });
  });
  document.getElementById('coworkerGrid').addEventListener('click', e=>{
    const chip = e.target.closest('[data-cw]'); if(!chip) return;
    const cw = chip.dataset.cw;
    if(coworkerSelection.has(cw)) coworkerSelection.delete(cw); else coworkerSelection.add(cw);
    renderCoworkerGrid();
  });
  document.getElementById('addShiftBtn').addEventListener('click', ()=>addShift().catch(error=>{
    globalThis.MTSafeError?.reportError?.(error,{scope:'shift-add'});
    showToast('⚠️ Не вдалося завершити збереження зміни. Перевірте список перед повтором.');
  }));
  document.getElementById('shiftHistoryCard').addEventListener('click', e=>{
    const conflictBtn = e.target.closest('.shift-conflict-btn');
    if(conflictBtn){if(!shiftSaveInProgress)showShiftConflictResolution(conflictBtn.dataset.id);return;}
    const btn = e.target.closest('.delete-shift-btn'); if(!btn) return;
    Promise.resolve(deleteShift(btn.dataset.id)).catch(error=>globalThis.MTSafeError?.reportError?.(error,{scope:'shift-delete'}));
  });
}

/* ==== Діагностика синхронізації змін (лише читання) ====
   Зміни зберігаються в ОКРЕМІЙ таблиці (Script Property MT_SHIFTS_SPREADSHEET_ID),
   але за поточним контрактом Code.gs клієнт НЕ отримує окремого коду для
   «таблицю змін не налаштовано» — будь-який збій приходить як SERVER_ERROR.
   Тож проба нижче призначена лише для пояснення ситуації майстру: вона робить
   безпечний підписаний GET getEntityState для неіснуючої зміни (нічого не
   створює й не змінює на сервері) і розрізняє серверну помилку, втрату мережі,
   офлайн і невірний підпис. Вона не впливає на retry, не блокує синхронізацію
   смен і не зачіпає заявки. */
const MT_SHIFTS_SYNC_PROBE_MIN_INTERVAL_MS = 10 * 60 * 1000;
const MT_SHIFTS_SYNC_PROBE_ID = 'mt-shifts-config-probe';
const mtShiftsSyncProbe = {status:'unknown', code:'', checkedAt:0};

function mtShiftsSyncProbeResult(status, code=''){
  mtShiftsSyncProbe.status=status;
  mtShiftsSyncProbe.code=String(code||'');
  mtShiftsSyncProbe.checkedAt=Date.now();
  return mtShiftsSyncProbeCached();
}
function mtShiftsSyncProbeCached(){
  return {status:mtShiftsSyncProbe.status, code:mtShiftsSyncProbe.code, checkedAt:mtShiftsSyncProbe.checkedAt};
}
function mtShiftsSyncProbeFresh(){
  return mtShiftsSyncProbe.status!=='unknown' && (Date.now()-mtShiftsSyncProbe.checkedAt) < MT_SHIFTS_SYNC_PROBE_MIN_INTERVAL_MS;
}
function resetShiftsSyncConfigProbe(){
  mtShiftsSyncProbe.status='unknown'; mtShiftsSyncProbe.code=''; mtShiftsSyncProbe.checkedAt=0;
}

async function probeShiftsSyncConfig(options={}){
  const force=options.force===true;
  if(!force && mtShiftsSyncProbeFresh()) return mtShiftsSyncProbeCached();
  if(typeof navigator!=='undefined' && navigator.onLine===false) return mtShiftsSyncProbeResult('offline');
  const transportAvailable=typeof syncEngine!=='undefined' && !!syncEngine && !!syncEngine.transport && typeof syncEngine.transport.getEntityState==='function';
  const configured=typeof getScriptUrl==='function' && !!getScriptUrl() && String((settings&&settings.syncHmacSecret)||'').length>=32;
  if(!transportAvailable || !configured) return mtShiftsSyncProbeResult('unavailable');
  try{
    const response=await syncEngine.transport.getEntityState('shift', MT_SHIFTS_SYNC_PROBE_ID);
    if(response && response.ok && response.result && response.result.status==='ok') return mtShiftsSyncProbeResult('ok');
    const code=String((response && response.result && response.result.code) || '');
    // SERVER_ERROR — це будь-який збій на сервері (квота, таймаут, помилка
    // звіту «Зміни», недоступна таблиця). Відрізнити «немає таблиці змін» від
    // тимчасового збою за поточним контрактом неможливо, тож НЕ називаємо це
    // проблемою конфігурації: це просто серверна помилка.
    if(code==='NETWORK') return mtShiftsSyncProbeResult('network', code);
    if(code==='AUTH_FAILED') return mtShiftsSyncProbeResult('auth', code);
    return mtShiftsSyncProbeResult('server', code);
  }catch(error){
    globalThis.MTSafeError?.reportError?.(error,{scope:'shifts-config-probe'});
    return mtShiftsSyncProbeResult('network');
  }
}

function shiftsOnlyPending(pending){
  return Array.isArray(pending) && pending.length>0 && pending.every(item=>!!item && item.entity==='shift');
}

// Автоматичний retry смен НЕ вимикаємо: поки сервер не віддає окремий код
// «немає таблиці змін» (його в Code.gs немає), будь-яка серверна помилка може
// бути тимчасовим збоєм. Функція лишається точкою розширення: якщо колись
// з'явиться явний сигнал конфігурації, блокування повернемо лише для нього.
function shiftsSyncAutoRetryBlocked(){
  return false;
}

function shiftsSyncConfigUserMessage(status){
  const value=status || mtShiftsSyncProbe.status;
  // Статусу 'config' свідомо немає: без окремого коду від сервера такий
  // діагноз був би здогадкою (див. probeShiftsSyncConfig вище).
  if(value==='auth') return 'Сервер відхилив підпис HMAC — перевірте ключ у Налаштуваннях і в Apps Script.';
  if(value==='server') return 'Сервер не зміг обробити зміни. Спробуйте ще раз пізніше.';
  if(value==='network') return 'Немає зв’язку із сервером — зміни надішлються, коли з’явиться інтернет.';
  if(value==='offline') return 'Немає інтернету — зміни надішлються, коли з’явиться зв’язок.';
  return '';
}
/* ==== кінець блоку діагностики змін ==== */

/* ==== Розв’язання конфлікту зміни ====
   Семантика така сама, як у заявок: локальну зміну ніколи не перезаписуємо
   автоматично. Серверну версію можна взяти лише якщо її реально віддає
   поточний контракт: Code.gs підтримує getEntityState для shift і повне
   читання таблиці (list), окремого читання одного рядка зміни в контракті
   немає. Тому server-варіант робить той самий безпечний list, що й
   відновлення з Google Sheets, і двічі звіряє ревізію/відпечаток стану. */
async function readCurrentShiftState(id){
  const transport=syncEngine&&syncEngine.transport;
  if(!transport||typeof transport.getEntityState!=='function')throw new Error('TRANSPORT_UNAVAILABLE');
  const response=await transport.getEntityState('shift',id);
  if(!response.ok||!response.result||!response.result.state)throw new Error(response.result?.code||'STATE_READ_FAILED');
  return response.result.state;
}
async function readCurrentShiftConflict(id){
  const state=await readCurrentShiftState(id);
  if(state.tombstone)return{state,shift:null};
  const transport=syncEngine&&syncEngine.transport;
  if(!transport||typeof transport.listAll!=='function')throw new Error('TRANSPORT_UNAVAILABLE');
  const listResponse=await transport.listAll();
  if(!listResponse.ok||!listResponse.result)throw new Error(listResponse.result?.code||'SHIFT_READ_FAILED');
  const validated=MTRestoreFromSheets.validateCloudListPayload(listResponse.result);
  if(!validated.ok)throw new Error(validated.code||'SHIFT_READ_FAILED');
  const serverShift=(validated.shifts||[]).find(item=>String(item.id)===String(id));
  // Між читанням стану й таблиці хтось міг записати ще раз — тоді не гадаємо.
  const confirmed=await readCurrentShiftState(id);
  if(Number(confirmed.revision)!==Number(state.revision)||!!confirmed.tombstone!==!!state.tombstone||String(confirmed.fingerprint||'')!==String(state.fingerprint||''))throw new Error('SERVER_CHANGED_RETRY');
  if(!serverShift)throw new Error('SHIFT_ROW_MISSING');
  return {state,shift:serverShift};
}
function mtConflictHours(raw){
  const text=String(raw??'').trim(),hours=Number(text.replace(',','.'));
  if(!/^\d+(?:[.,]\d+)?$/.test(text)||hours>48)throw Error('INVALID_HOURS');
  return hours;
}
function shiftFromConflictServer(serverShift,current){
  const next=Object.assign({},current||{});
  const date=typeof mtPayloadDate==='function'?mtPayloadDate(serverShift.date):String(serverShift.date||'');
  if(!date)throw Error('INVALID_DATE');
  Object.assign(next,{id:String(serverShift.id),date,hours:mtConflictHours(serverShift.hours),coworker:String(serverShift.coworker||'Сам')});
  return next;
}
async function acceptServerShiftConflict(id){
  const index=shifts.findIndex(item=>String(item.id)===String(id));
  if(index<0||!getEntityConflict('shift',id))return;
  const remote=await readCurrentShiftConflict(id);
  if(remote.state.tombstone)shifts=shifts.filter(item=>String(item.id)!==String(id));
  else shifts[index]=shiftFromConflictServer(remote.shift,shifts[index]);
  if(!await saveShiftsLocalOnly())throw new Error('LOCAL_WRITE_FAILED');
  syncShiftsSnapshot=JSON.parse(JSON.stringify(shifts));
  await syncEngine.acceptServerConflict('shift',id,remote.state);
  closeModal();renderShiftsScreen();showToast('Прийнято версію з Таблиці ✅');
}
async function keepLocalShiftConflict(id){
  const local=shifts.find(item=>String(item.id)===String(id));
  if(!local||!getEntityConflict('shift',id))return;
  const state=await readCurrentShiftState(id);
  if(state.tombstone)throw new Error('TOMBSTONED');
  await syncEngine.keepLocalConflict('shift',id,state,shiftToSyncPayload(local));
  closeModal();renderShiftsScreen();
  showToast(isEntitySynced('shift',id)?'Локальну версію збережено ✅':'Версію поставлено в чергу');
}
function showShiftConflictResolution(id){
  if(!getEntityConflict('shift',id))return;
  openModal('⚠️ Конфлікт зміни', `
    <div style="font-size:14px; line-height:1.5; margin-bottom:12px;">Цю зміну змінили на іншому пристрої. Оберіть версію — автоматично дані не перезаписуються.</div>
    <button type="button" class="btn btn-block" id="acceptServerShiftConflictBtn">Прийняти версію з Таблиці</button>
    <button type="button" class="btn btn-accent btn-block" id="keepLocalShiftConflictBtn" style="margin-top:8px;">Залишити цю локальну версію</button>`, {
    onOpen:()=>{
      const run=async(button,action)=>{button.disabled=true;try{await action();}catch(error){button.disabled=false;showToast(error.message==='TOMBSTONED'?'Зміну вже видалено на іншому пристрої — прийміть серверну версію':error.message==='SHIFT_ROW_MISSING'?'Не вдалося прочитати зміну з таблиці — спробуйте пізніше':`Не вдалося вирішити конфлікт: ${error.message}`);}};
      const accept=document.getElementById('acceptServerShiftConflictBtn');
      const keep=document.getElementById('keepLocalShiftConflictBtn');
      accept.onclick=()=>run(accept,()=>acceptServerShiftConflict(id));
      keep.onclick=()=>run(keep,()=>keepLocalShiftConflict(id));
    }
  });
}
