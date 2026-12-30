'use strict';

// Local persistence and backup UI orchestration. Loaded after app.js.
function mtOrder(id){return naryadQueue.find(n=>String(n.id)===String(id));}
function mtReserveOrder(id,ticketId){
  const n=mtOrder(id);
  if(!n||n.done||!ticketId)return false;
  if(n.pendingTicketId)return n.pendingTicketId===ticketId;
  n.pendingTicketId=ticketId;
  if(saveNaryadQueue())return true;
  delete n.pendingTicketId;
  return false;
}
function mtFinishOrder(id,ticketId){
  const n=mtOrder(id);
  if(!n||n.pendingTicketId!==ticketId||!tickets.some(t=>t.id===ticketId))return false;
  const before=naryadQueue;
  naryadQueue=before.map(row=>{
    if(row!==n)return row;
    const next={...n,done:true,ticketId,completedAt:Date.now(),completedDay:naryadItemDate(n,formatDate)};
    delete next.pendingTicketId;
    return next;
  });
  if(saveNaryadQueue())return true;
  naryadQueue=before;
  return false;
}
function mtRecoverOrders(){
  for(const n of naryadQueue)if(n.pendingTicketId)mtFinishOrder(n.id,n.pendingTicketId);
}
function saveNaryadQueue(){
  if(typeof MTSingleWriterLock!=='undefined'&&!MTSingleWriterLock.warn())return false;
  try{localStorage.setItem('naryadQueue',JSON.stringify(naryadQueue));return true;}
  catch(error){
    globalThis.MTSafeError?.reportError?.(error,{scope:'naryad-queue-persist'});
    if(typeof showToast==='function')showToast('⚠️ Чергу нарядів не вдалося зберегти. Не закривайте застосунок і звільніть місце.');
    return false;
  }
}

/* Keep the main array compatible with earlier versions. A confirmed fallback
   is one atomic write, including an empty list and the main value it supersedes. */
function persistShiftList(rows){
  if(typeof MTSingleWriterLock!=='undefined'&&!MTSingleWriterLock.warn())return false;
  try{
    const encoded=JSON.stringify(rows);
    const base=localStorage.getItem('shifts');
    const previous=readConfirmedShiftsFallback();
    // Reusing a fallback's base could revive it if interruption prevents cleanup.
    // An empty main list would also make the legacy reader adopt an old copy.
    const needsFallback=(previous&&previous.base===encoded) ||
      (!rows.length&&localStorage.getItem(PENDING_SHIFTS_FALLBACK_KEY)!==null);
    if(!needsFallback){
      try{
        localStorage.setItem('shifts',encoded);
        try{localStorage.removeItem(CONFIRMED_SHIFTS_FALLBACK_KEY);}catch(_error){}
        return 'main';
      }catch(error){
        globalThis.MTSafeError?.reportError?.(error,{scope:'shifts-persist'});
      }
    }
    localStorage.setItem(CONFIRMED_SHIFTS_FALLBACK_KEY,JSON.stringify({base,rows}));
    return 'fallback';
  }catch(error){
    globalThis.MTSafeError?.reportError?.(error,{scope:'shifts-persist-fallback'});
    return false;
  }
}

// Keep only the affected shifts. An unfinished journal write may survive a restart.
const mtShiftIntentKey='mtPendingShiftDiffV1';
function mtShiftBase(id){
  const r=syncEngine?.state?.records?.['shift:'+id];
  return JSON.stringify([r?.committedRevision||0,!!r?.tombstone,r?.head?.requestId,r?.tail?.requestId,r?.conflict?.code]);
}
function mtPrepareShiftIntent(rows){
  const old=new Map(syncShiftsSnapshot.map(s=>[String(s.id),s]));
  const next=new Map(rows.map(s=>[String(s.id),s]));
  const edits=[];
  for(const id of new Set([...old.keys(),...next.keys()])){
    const from=old.get(id)||null,to=next.get(id)||null;
    if(JSON.stringify(from)!==JSON.stringify(to))edits.push({id,from,to,base:syncEngine?mtShiftBase(id):null});
  }
  return edits;
}
function mtClearShiftIntent(raw){
  try{if(localStorage.getItem(mtShiftIntentKey)===raw)localStorage.removeItem(mtShiftIntentKey);}catch(_){}
}
// A second save must not destroy the first intent before its own local write.
function mtIntentForRows(raw,rows){
  const saved=JSON.parse(raw);
  if(Array.isArray(saved))return saved;
  const current=new Map(rows.map(s=>[String(s.id),s]));
  const matches=edits=>edits.every(e=>JSON.stringify(current.get(e.id)||null)===JSON.stringify(e.to));
  const complete=(group,other)=>{
    const ids=new Set(group.map(e=>e.id));
    return matches(group)&&other.every(e=>ids.has(e.id)||JSON.stringify(current.get(e.id)||null)===JSON.stringify(e.from));
  };
  if(complete(saved.next,saved.prior))return saved.next;
  if(complete(saved.prior,saved.next))return saved.prior;
  throw Error('SHIFT_INTENT_REVIEW');
}
function mtAlreadyQueued(e){
  const r=syncEngine.state.records['shift:'+e.id];
  const op=r?.tail||r?.head;
  if(!op||r.conflict||!e.base||e.base===mtShiftBase(e.id))return false;
  if(!e.to)return op.action==='deleteShift';
  return ['addShift','updateShift'].includes(op.action)&&String(op.body.id)===e.id&&
    ['hours','date','coworker'].every(k=>op.body[k]===e.to[k]);
}
async function mtRecoverShiftIntent(){
  if(!syncEngine||typeof MTSingleWriterLock!=='undefined'&&!MTSingleWriterLock.warn())return;
  try{
    const raw=localStorage.getItem(mtShiftIntentKey);
    if(!raw)return;
    const edits=mtIntentForRows(raw,shifts);
    const current=new Map(shifts.map(s=>[String(s.id),s]));
    if(!Array.isArray(edits)||!edits.length||current.size!==shifts.length)throw Error('SHIFT_INTENT_INVALID');
    const matches=field=>edits.every(e=>JSON.stringify(current.get(e.id)||null)===JSON.stringify(e[field]));
    if(matches('from')){mtClearShiftIntent(raw);return;}
    if(matches('to')&&edits.every(mtAlreadyQueued)){mtClearShiftIntent(raw);return;}
    if(!matches('to')||edits.some(e=>!e.id||(!e.from&&!e.to)||[e.from,e.to].some(s=>s&&String(s.id)!==e.id)||
       e.base!==mtShiftBase(e.id)||syncEngine.state.records['shift:'+e.id]?.conflict))throw Error('SHIFT_INTENT_REVIEW');
    const before=edits.map(e=>e.from).filter(Boolean),after=edits.map(e=>e.to).filter(Boolean);
    try{await syncEngine.recordDiff('shift',before,after);}
    catch(error){
      // The next edit in this session must include the unjournaled rows.
      for(const e of edits){if(e.from)current.set(e.id,e.from);else current.delete(e.id);}
      syncShiftsSnapshot=[...current.values()];
      throw error;
    }
    mtClearShiftIntent(raw);
  }catch(error){
    globalThis.MTSafeError?.reportError?.(error,{scope:'shift-recovery'});
    showToast('⚠️ Не підтверджено чергу робочих змін. Звірте години та видалення перед повтором.',9000);
  }
}

async function saveShiftList(rows){
  if(typeof MTSingleWriterLock!=='undefined'&&!MTSingleWriterLock.warn())return {local:false,queued:false};
  let raw=null,previous=null;
  if(typeof localStorage!=='undefined'){
    try{
      previous=localStorage.getItem(mtShiftIntentKey);
      const edits=mtPrepareShiftIntent(rows);
      if(edits.length){
        let prior=null;
        if(previous){
          const pending=mtIntentForRows(previous,shifts);
          const old=new Map(syncShiftsSnapshot.map(s=>[String(s.id),s]));
          if(!pending.every(e=>JSON.stringify(old.get(e.id)||null)===JSON.stringify(e.from))){
            const dates=pending.map(e=>e.to?.date||e.from?.date||e.id).slice(0,5).join(', ');
            if(!globalThis.confirm?.('Черга попередніх змін не підтверджена ('+dates+'). Ви вже звірили години та видалення вручну? ОК прибере попередження без повторної відправки. Скасувати залишить усе як є.'))throw Error('SHIFT_INTENT_REVIEW');
          }else prior=pending;
        }
        raw=JSON.stringify(prior?{prior,next:edits}:edits);
        localStorage.setItem(mtShiftIntentKey,raw);
      }
    }catch(error){
      globalThis.MTSafeError?.reportError?.(error,{scope:'shift-intent'});
      if(previous){showToast('⚠️ Спочатку звірте незавершену зміну.',8000);return {local:false,queued:false,review:true};}
      // No durable recovery marker means the form must remain editable.
      return {local:false,queued:false};
    }
  }
  const local=persistShiftList(rows);
  if(!local&&raw){
    if(previous){try{localStorage.setItem(mtShiftIntentKey,previous);}catch(_){}}
    else mtClearShiftIntent(raw);
  }
  if(!local)return {local:false,queued:false};
  shifts=rows;
  shiftsRevision++;
  const before=syncShiftsSnapshot;
  const after=JSON.parse(JSON.stringify(rows));
  if(!syncEngine)return {local,queued:false};
  try{
    await syncEngine.recordDiff('shift',before,after);
    syncShiftsSnapshot=after;
    if(raw)mtClearShiftIntent(raw);
    else if(previous&&JSON.stringify(before)===JSON.stringify(after)){
      const pending=mtIntentForRows(previous,rows);
      const current=new Map(rows.map(s=>[String(s.id),s]));
      if(pending.every(e=>JSON.stringify(current.get(e.id)||null)===JSON.stringify(e.from)))mtClearShiftIntent(previous);
    }
    return {local,queued:true};
  }catch(error){
    // Retain the last journaled snapshot so a later save in this session can retry.
    globalThis.MTSafeError?.reportError?.(error,{scope:'shifts-journal'});
    return {local,queued:false};
  }
}

function saveShiftsLocalOnly(){
  const local=persistShiftList(shifts);
  if(!local)showToast('⚠️ Не вдалося зберегти зміни. Звільніть місце й повторіть дію.');
  return Promise.resolve(!!local);
}

// Keep the boolean result for the existing whole-database command.
async function saveShiftsSafely(){
  try{
    const result=await saveShiftList(shifts);
    if(!result.local)showToast('⚠️ Не вдалося зберегти зміни. Звільніть місце й повторіть дію.');
    else if(!result.queued)showToast('⚠️ Зміни збережено локально, чергу синхронізації не записано.');
    return !!result.local;
  }catch(error){
    globalThis.MTSafeError?.reportError?.(error,{scope:'shifts-save'});
    showToast('⚠️ Не вдалося завершити збереження змін. Перевірте список перед повтором.');
    return false;
  }
}

/* Фікс аудиту (P1 сталість сховища): без запиту persist() Android/IOS може
   витіснити IndexedDB застосунку під тиском пам'яті — разом із чернетками й
   невідправленими змінами. Просимо persistent-режим один раз на пристрій:
   одразу (може спрацювати миттєво в Chrome на десктопі) іще раз — після
   першого жесту користувача (вимога деяких мобільних браузерів). */
function mtRequestPersistentStorage(){
  const mark='mtStoragePersistRequested';
  try{
    const nav=typeof navigator!=='undefined'?navigator:null;
    if(!nav||!nav.storage||typeof nav.storage.persist!=='function')return false;
    const asked=localStorage.getItem(mark);
    if(asked==='post-gesture')return false;
    if(!asked)Promise.resolve(nav.storage.persist()).catch(()=>{});
    if(!asked||asked==='startup'){
      localStorage.setItem(mark,'startup');
      const once=()=>{
        try{
          localStorage.setItem(mark,'post-gesture');
          Promise.resolve(nav.storage.persist()).catch(()=>{});
        }catch(_error){}
        document.removeEventListener('pointerdown',once);
      };
      document.addEventListener('pointerdown',once);
    }
    return true;
  }catch(_error){ return false; }
}

async function mtStorageNotice(){
  const storage=navigator.storage;
  if(!storage)return;
  try{
    const estimate=await storage.estimate?.();
    if(estimate?.quota>0&&Number.isFinite(estimate.usage)&&estimate.quota-estimate.usage<16*1024*1024){
      showToast('Мало місця для фото й заявок. Зробіть резервну копію та звільніть місце.');
      return;
    }
  }catch(_){}
  try{
    if((await storage.persisted?.())===false&&!sessionStorage.getItem('mtEvictionNotice')){
      sessionStorage.setItem('mtEvictionNotice','1');
      showToast('Браузер може очистити локальні дані. Регулярно робіть резервні копії.');
    }
  }catch(_){}
}

const DAILY_BACKUP_MAX = 10;
// NEW: викликається раз при старті застосунку — якщо сьогодні ще не було
// автобекапу, робить знімок і кладе його в IndexedDB, старший за 10-й видаляє
function renderDailyBackupList(){
  const wrap = document.getElementById('dailyBackupList');
  if(!wrap) return;
  const index = loadDailyBackupIndex();
  wrap.innerHTML = index.length ? index.map(entry=>{
    const d = new Date(entry.ts);
    return `<div class="settings-row" style="align-items:center;">
      <div><div class="sr-title">${formatDate(d)}</div><div style="font-size:12px; color:var(--text-dim);">Заявок: ${entry.ticketsCount}, змін: ${entry.shiftsCount}</div></div>
      <div class="row" style="gap:6px;">
        <button type="button" class="btn btn-sm daily-backup-download-btn" data-date="${entry.date}" title="Зберегти як файл">💾</button>
        <button type="button" class="btn btn-sm btn-ghost daily-backup-restore-btn" data-date="${entry.date}" title="Відновити з цього дня">♻️</button>
      </div>
    </div>`;
  }).join('') : '<span style="color:var(--text-faint); font-size:13px;">Бекапів ще немає — перший з\'явиться після сьогоднішнього відкриття застосунку</span>';
}
/* ---- Щомісячне нагадування почистити старі файли бекапів у "Завантаженнях" ----
   Застосунок не може сам видаляти файли з "Завантажень" (браузер це навмисно
   забороняє), тож 1-го числа кожного місяця показуємо на весь екран нагадування
   зробити це вручну. Показується один раз за місяць, поки не натиснуть кнопку. */
function maybeShowMonthlyCleanupReminder(){
  const now = new Date();
  if(now.getDate() !== 1) return; // тільки 1-го числа
  const monthKey = localMonthKey(now); // YYYY-MM, локальний час
  if(localStorage.getItem('cleanupReminderMonth') === monthKey) return; // цього місяця вже показували
  showCleanupReminderOverlay(monthKey);
}
function showCleanupReminderOverlay(monthKey){
  const root = document.getElementById('cleanupReminderRoot');
  if(!root) return;
  root.innerHTML = `
    <div id="cleanupReminderOverlay" style="position:fixed; inset:0; z-index:210; background:var(--bg); display:flex; flex-direction:column; align-items:center; justify-content:center; text-align:center; padding:30px 24px; gap:14px;">
      <div style="font-size:56px;">🧹</div>
      <div style="font-size:20px; font-weight:800;">Перше число — час почистити бекапи!</div>
      <div style="font-size:14.5px; color:var(--text-dim); max-width:380px; line-height:1.5;">
        Кожен день сюди в «Завантаження» на телефоні складається новий файл
        <span style="font-family:var(--mono); font-size:12.5px;">master-tracker-daily-YYYY-MM-DD-encrypted.json</span>.
        Відкрий Файли / Завантаження і видали зайві старі — досить лишити останні кілька.
      </div>
      <button type="button" class="btn btn-accent btn-block" id="cleanupReminderDoneBtn" style="max-width:320px; margin-top:10px;">✅ Гаразд, я почистив(-ла)</button>
      <button type="button" class="btn btn-ghost btn-sm" id="cleanupReminderLaterBtn">Нагадати пізніше сьогодні</button>
    </div>`;
  document.getElementById('cleanupReminderDoneBtn').addEventListener('click', ()=>{
    localStorage.setItem('cleanupReminderMonth', monthKey); // цього місяця більше не показувати
    root.innerHTML = '';
  });
  document.getElementById('cleanupReminderLaterBtn').addEventListener('click', ()=>{
    root.innerHTML = ''; // ховаємо лише на зараз — знову зʼявиться при наступному відкритті сьогодні
  });
}

let mtSnapshotBusy=false;
async function backupLocalData(){
  if(mtSnapshotBusy)return false;
  mtSnapshotBusy=true;
  try{
    if(!MTSingleWriterLock.warn() || loadPendingTicketsFallback() || hasConfirmedShiftsFallback() || syncEngine.restoreBlocked)throw Error('STORAGE_BUSY');
    const source=JSON.stringify([tickets,shifts]);
    await syncEngine.write;
    const journal=syncEngine.state;
    const key=await MTSheetsRestoreRuntime.mtCreatePreRestoreBackup(true);
    if(!key || source!==JSON.stringify([tickets,shifts]) || syncEngine.state!==journal || !MTSingleWriterLock.warn())throw Error('SNAPSHOT_CHANGED');
    return true;
  }catch(_error){
    showToast('Дію скасовано. Не вдалося перевірити свіжу копію заявок, фото й черги. Перевірте пам’ять та синхронізацію.');
    return false;
  }finally{mtSnapshotBusy=false;}
}

function restoreFromBackup(){
  if(typeof mtRevealSettingsControl==='function' && mtRevealSettingsControl('dailyBackupList','data'))return;
  const list=document.getElementById('dailyBackupList');
  if(list?.closest?.('details'))list.closest('details').open=true;
  list?.scrollIntoView({behavior:'smooth',block:'center'});
}
