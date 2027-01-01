/* ---- Адаптер збереження масиву заявок і legacy-міграція ---- */
const PENDING_TICKETS_FALLBACK_KEY = 'pendingTicketsFallback';
// Never discard an unresolved snapshot after reloading a different primary.
let pendingTicketsConflict = false;
let pendingTicketsFallbackWarningShown = false;

let ticketPrimarySnapshot=null;
let pendingTicketIntentId=null;
let legacyTicketIntent=null;
const ticketCopy=rows=>JSON.parse(JSON.stringify(rows));
function ticketIndex(rows){
  const map=new Map();
  for(const row of rows){
    if(!row||row.id==null||!String(row.id)||map.has(String(row.id)))return null;
    map.set(String(row.id),row);
  }
  return map;
}
function ticketEmergencyRecord(){
  try{
    const raw=localStorage.getItem(PENDING_TICKETS_FALLBACK_KEY);
    if(raw==null)return null;
    const data=globalThis.MTSubscriberVault?MTSubscriberVault.localRead(PENDING_TICKETS_FALLBACK_KEY,raw):JSON.parse(raw);
    if(Array.isArray(data))return {rows:data};
    if(data?.version===2&&Array.isArray(data.rows)&&Array.isArray(data.changes))return data;
  }catch(_){}
  return {invalid:true,rows:[]};
}
function loadPendingTicketsFallback(){
  return ticketEmergencyRecord()?.rows||null;
}
function ticketEmergencyMatches(entry){
  const saved=ticketEmergencyRecord();
  if(!entry.id||!saved||saved.invalid)return false;
  if(saved.intentId===entry.id)return true;
  // v1 carried no intent id. Only an exact match can supply a baseline.
  if(!saved.version&&Array.isArray(entry.before)&&JSON.stringify(saved.rows)===JSON.stringify(entry.after)){
    legacyTicketIntent=entry;
    return true;
  }
  return false;
}
function ticketDelta(before,after){
  const a=ticketIndex(before),b=ticketIndex(after);
  if(!a||!b)throw Error('TICKET_ID_CONFLICT');
  const changes=[];
  for(const id of new Set([...a.keys(),...b.keys()])){
    if(JSON.stringify(a.get(id))!==JSON.stringify(b.get(id)))changes.push({id,prior:a.get(id)??null});
  }
  return changes;
}
async function ticketCommitCleanup(intentId){
  if(globalThis.MTSubscriberVault)await MTSubscriberVault.drain(PENDING_TICKETS_FALLBACK_KEY);
  if(pendingTicketsConflict)return;
  const storage=globalThis.MTSyncJournalStorage||globalThis.syncEngine?.storage;
  for(const id of new Set([pendingTicketIntentId,intentId])){
    if(id&&typeof clearRecoveredDraft==='function')await clearRecoveredDraft(id);
    if(id&&storage?.finishRecovery)await storage.finishRecovery(id);
  }
  pendingTicketIntentId=null;
  localStorage.removeItem(PENDING_TICKETS_FALLBACK_KEY);
  pendingTicketsFallbackWarningShown=false;
}
async function ticketChooseVersion(id,primary,rescue){
  if(typeof openConfirmModal!=='function')return 'later';
  const describe=t=>t?[t.date,t.type,String(t.content||'').slice(0,100)].filter(Boolean).join(' · ')||'наявна':'немає (видалення)';
  const message='ID '+id+'\nОсновна: '+describe(primary)+'\nАварійна: '+describe(rescue);
  if(await openConfirmModal({title:'Версії заявки відрізняються',message,confirmLabel:rescue?'Взяти аварійну':'Підтвердити видалення',cancelLabel:'Інші варіанти',danger:true}))return 'rescue';
  if(await openConfirmModal({title:'Залишити основну версію?',message:message+'\nАварійну версію буде відкинуто після запису.',confirmLabel:'Залишити основну',cancelLabel:'Вирішити пізніше',danger:true}))return 'primary';
  return 'later';
}
async function ticketRecoverSnapshot(primary,saved){
  tickets=ticketCopy(primary);
  pendingTicketsConflict=true;
  const main=ticketIndex(primary),extra=ticketIndex(saved.rows);
  const warn=()=>showPendingTicketsFallbackWarning('⚠️ Є невирішені версії заявок. Аварійну копію збережено. Відкрийте застосунок знову для звірки.');
  if(saved.invalid||!main||!extra||globalThis.MTSingleWriterLock?.canWrite?.()===false)return warn();
  try{
    const journal=await globalThis.MTSyncJournalStorage?.load?.();
    // Old arrays have no baseline. Never infer deletion from absence in them.
    const changes=saved.changes||saved.rows.map(t=>({id:String(t.id)}));
    const seen=new Set();
    for(const {id,prior} of changes){
      if(typeof id!=='string'||seen.has(id)||(prior!=null&&String(prior.id)!==id))return warn();
      seen.add(id);
      const current=main.get(id),next=extra.get(id);
      if(JSON.stringify(current)===JSON.stringify(next))continue;
      const row=journal?.records?.['ticket:'+id];
      const deleted=row?.tombstone||[row?.head,row?.tail].some(x=>x?.action==='deleteTicket');
      const clean=prior!==undefined&&JSON.stringify(current??null)===JSON.stringify(prior)&&!(next&&deleted);
      const choice=clean?'rescue':await ticketChooseVersion(id,current,next);
      if(choice==='later')return warn();
      if(choice==='rescue'){
        if(next)main.set(id,next);else main.delete(id);
      }
    }
    tickets=Array.from(main.values());
    pendingTicketIntentId=saved.intentId||null;
    pendingTicketsConflict=false;
    const reports=saved.reports?.filter(r=>extra.has(r.id)&&JSON.stringify(main.get(r.id))===JSON.stringify(extra.get(r.id)));
    if(await ticketPersistSnapshot({reports,intentId:saved.intentId}))await ticketCommitCleanup();
    else showPendingTicketsFallbackWarning('⚠️ Аварійні дані відкрито. Копію збережено до успішного запису.');
  }catch(_){pendingTicketsConflict=true;warn();}
}
function ticketPersistSnapshot(candidate){
  // The live array can change during the journal await, even without a save.
  // Reuse only an identical JSON snapshot. Keep the primary array independent:
  // degraded recovery can append to the sync baseline.
  const raw=JSON.stringify(tickets);
  const snapshot=candidate&&candidate.revision===ticketsRevision&&candidate.raw===raw
    ? candidate.after.slice() : JSON.parse(raw);
  return ticketsDbPut(snapshot,candidate?.reports,candidate?.intentId).then(ok=>{
    if(ok)ticketPrimarySnapshot=snapshot;
    return ok;
  });
}
function showPendingTicketsFallbackWarning(message){
  if(pendingTicketsFallbackWarningShown) return;
  pendingTicketsFallbackWarningShown = true;
  showToast(message);
}
async function savePendingTicketsFallback(intentId,reports=[]){
  if(globalThis.MTSingleWriterLock?.canWrite?.()===false)return false;
  if(pendingTicketsConflict) return false;
  try{
    const id=intentId||pendingTicketIntentId;
    const prior=ticketEmergencyRecord()?.reports||[];
    const retained=[...new Map([...prior,...reports].map(r=>[r.id,r])).values()];
    const value=ticketPrimarySnapshot===null&&!retained.length?tickets:{
      version:2,rows:tickets,changes:ticketDelta(ticketPrimarySnapshot||[],tickets),intentId:id,reports:retained
    };
    if(globalThis.MTSubscriberVault)await MTSubscriberVault.localWrite(PENDING_TICKETS_FALLBACK_KEY,value);
    else localStorage.setItem(PENDING_TICKETS_FALLBACK_KEY,JSON.stringify(value));
    pendingTicketIntentId=id;
    showPendingTicketsFallbackWarning('⚠️ Локальна база не записалася в IndexedDB. Дані тимчасово збережено в аварійній копії.');
    return true;
  }catch(e){
    showPendingTicketsFallbackWarning('⚠️ Локальна база не записалася в IndexedDB, а аварійну копію теж не вдалося зберегти. Не закривайте застосунок.');
    return false;
  }
}

async function loadTicketsFromIdb(){
  /* Чітко розрізняємо: дані прочитано / запису немає / сталась помилка читання.
     При помилці — жодного запису в сховище (навіть "міграційного" []),
     існуючий в пам'яті стан не руйнується, користувач бачить пояснення.
     Це закриває знайдену аудитом стежку: відкрита БД + помилка get() →
     прийняття помилки за порожню базу → ticketsDbPut([]) → втрата всієї бази. */
  const read = (typeof ticketsDbRead==='function')
    ? await ticketsDbRead()
    : {status:'ok', value:(typeof ticketsDbGet==='function' ? await ticketsDbGet() : undefined)};
  if(read && read.status==='error'){
    pendingTicketsConflict = Array.isArray(loadPendingTicketsFallback());
    ticketsStorageDegraded = true;
    globalThis.MTSafeError?.reportError?.(new Error(read.message||'TICKETS_DB_READ_FAILED'),{scope:'tickets-idb-read',userMessage:'Не вдалося прочитати локальну базу заявок.'});
    showPendingTicketsFallbackWarning('⚠️ Не вдалося прочитати локальну базу заявок. Дані НЕ перезаписувались. Перезавантажте застосунок; доки читання недоступне, зміни йтимуть в аварійну копію.');
    return;
  }
  const stored = read && read.status==='ok' ? read.value : undefined;
  const fallback=ticketEmergencyRecord();
  const legacy=Array.isArray(stored)?null:loadJSON('tickets',[]);
  const primary=Array.isArray(stored)?stored:(Array.isArray(legacy)?legacy:[]);
  ticketPrimarySnapshot=read?.status==='ok'?ticketCopy(primary):null;
  if(fallback){
    if(read?.status!=='ok'){
      pendingTicketsConflict=true;
      tickets=primary.length?primary:fallback.rows;
      showPendingTicketsFallbackWarning('Основна база недоступна. Аварійну копію збережено для звірки.');
      return;
    }
    if(legacyTicketIntent&&!fallback.version&&JSON.stringify(fallback.rows)===JSON.stringify(legacyTicketIntent.after)){
      fallback.changes=ticketDelta(legacyTicketIntent.before,fallback.rows);
      fallback.intentId=legacyTicketIntent.id;
    }
    return ticketRecoverSnapshot(primary,fallback);
  }
  tickets=primary;
  if(Array.isArray(stored))return;
  // Legacy-копію можна прибрати лише після підтвердженого запису в IndexedDB.
  // Якщо сховище недоступне або заповнене, вона лишається страховкою на
  // наступний запуск замість безповоротної втрати всієї старої бази.
  if(await ticketsDbPut(tickets)){
    // Пошкоджений (нерозбірний) legacy-ключ не видаляємо: це останній шматок
    // даних, і його слід залишити для ручного відновлення, а не знищувати
    // «успішною міграцією» порожнього стану.
    let legacyReadable=true;
    try{ const raw=localStorage.getItem('tickets'); if(raw!=null) JSON.parse(raw); }
    catch(parseError){ legacyReadable=false; }
    if(legacyReadable) localStorage.removeItem('tickets');
    else showPendingTicketsFallbackWarning('⚠️ Знайдено пошкоджений legacy-запис «tickets» (не розбирається як JSON). Його збережено для ручного відновлення; поточний стан — з основної бази.');
  }
}
function saveTickets(reportId,delivery){
  /* Гарантія контракту: saveTickets() викликають без await (~12 місць), тому
     він ніколи не кидає синхронно і ніколи не повертає відхилений проміс.
     Синхронний збій (наприклад, MTSingleWriterLock у приватному режимі) іде
     тим самим шляхом: аварійна копія + false. */
  try{
  if(typeof MTSingleWriterLock!=='undefined'&&!MTSingleWriterLock.warn()) return Promise.resolve(false);
  ticketsRevision++;
  const before=syncTicketsSnapshot;
  const revision=ticketsRevision,raw=JSON.stringify(tickets),after=JSON.parse(raw);
  const prior = new Map(before.map(t=>[String(t.id),t]));
  // Compare only JSON-normalized snapshots, preserving key order. Never
  // infer cleanliness from reportId: another edit may still be uncommitted.
  function equalJSON(a,b){
    if(a===b)return true;
    if(!a||!b||typeof a!=='object'||typeof b!=='object')return false;
    if(Array.isArray(a)){
      if(!Array.isArray(b)||a.length!==b.length)return false;
      for(let i=0;i<a.length;i++)if(!equalJSON(a[i],b[i]))return false;
      return true;
    }
    if(Array.isArray(b))return false;
    const left=Object.keys(a),right=Object.keys(b);
    if(left.length!==right.length)return false;
    for(let i=0;i<left.length;i++){
      const k=left[i];
      if(k!==right[i]||!equalJSON(a[k],b[k]))return false;
    }
    return true;
  }
  const changed = new Set(after.filter(t=>!equalJSON(prior.get(String(t.id)),t))
    .map(t=>String(t.id)));
  function markUnconfirmed(){
    for(const t of tickets) if(changed.has(String(t.id))) t.localJournalMissing=true;
  }
  if(!syncEngine) markUnconfirmed();
  const storage=syncEngine?.storage;
  const report=globalThis.MTDispatcherReport;
  const reports=delivery&&report?.prepareUpsert&&typeof mtDeliverCommittedReports==='function'
    ? (delivery.ids||[reportId]).map(id=>report.prepareUpsert(id)) : [];
  const intent=storage?.finishRecovery && !pendingTicketsConflict && !loadPendingTicketsFallback() &&
    !(typeof isTicketsStorageDegraded==='function' && isTicketsStorageDegraded())
    ? {kind:'save',id:MTSyncEngineRuntime.uuid(),reportId,before,after,reports} : null;
  if(intent&&typeof bindDraftSaveIntent==='function'){
    bindDraftSaveIntent(intent);
    if(delivery)delivery.bound=typeof draftSaveIntent!=='undefined'&&draftSaveIntent===intent.id;
  }
  const journalPersist=syncEngine ? syncEngine.recordDiff('ticket',before,after,intent,changed) : Promise.resolve();
  // Журнал не записався: локальні дані все одно зберігаємо, але знімок
  // синхронізації НЕ рухаємо — інакше різниця загубилась би назавжди.
  // Семантика ідентична saveShifts(); наступний diff повторно покладе ці ж
  // зміни в журнал, а ядро синхронізації дедуплікує за entity/id.
  // Обидва обробники в одному .then — щоб не зсувати глибину ланцюжка
  // (таймінг «журнал → потім IndexedDB» закріплено регресійним тестом).
  return journalPersist.then(()=>{
    if(syncEngine) for(const t of tickets){
      const row=syncEngine.state?.records?.['ticket:'+t.id];
      if(row?.head && changed.has(String(t.id))) delete t.localJournalMissing;
    }
    syncTicketsSnapshot=after;
    return ticketsStorePersistSafely({revision,raw,after,reports,intentId:intent?.id});
  },error=>{
    markUnconfirmed();
    try{ globalThis.MTSafeError?.reportError?.(error,{scope:'tickets-journal'}); }catch(_reportError){}
    return ticketsStorePersistSafely({reports,intentId:intent?.id});
  }).then(async ok=>{
    if(!ok){
      if(!await savePendingTicketsFallback(intent?.id,reports))return false;
      if(reports.length)delivery.notice=await mtDeliverCommittedReports(reports,false);
      return true;
    }
    if(reports.length)delivery.notice=await mtDeliverCommittedReports(reports);
    await ticketCommitCleanup(intent?.id);
    return true;
  }).catch(error=>{
    // saveTickets викликають ~12 місцями як fire-and-forget. будь-який
    // неочікуваний збій (наприклад, localStorage.removeItem у приватному
    // режимі) має лишатись усередині: дані в аварійну копію, false — викликану
    // стороні, необроблених реєкцій по сторінці більше немає.
    globalThis.MTSafeError?.reportError?.(error,{scope:'tickets-save'});
    return savePendingTicketsFallback().then(()=>false,()=>false);
  });
  }catch(syncError){
    try{ globalThis.MTSafeError?.reportError?.(syncError,{scope:'tickets-save-sync'}); }catch(_reportError){}
    return savePendingTicketsFallback().then(()=>false,()=>false);
  }
}
function saveTicketsLocalOnly(){
  try{
  if(typeof MTSingleWriterLock!=='undefined'&&!MTSingleWriterLock.warn()) return Promise.resolve(false);
  const persist=ticketsStorePersistSafely();
  return persist.then(async ok=>{
    if(!ok) return savePendingTicketsFallback();
    await ticketCommitCleanup();
    return true;
  }).catch(error=>{
    // Та сама гарантія «без необроблених реєкцій», що й у saveTickets().
    globalThis.MTSafeError?.reportError?.(error,{scope:'tickets-save-local'});
    return savePendingTicketsFallback().then(()=>false,()=>false);
  });
  }catch(syncError){
    try{ globalThis.MTSafeError?.reportError?.(syncError,{scope:'tickets-save-local-sync'}); }catch(_reportError){}
    return savePendingTicketsFallback().then(()=>false,()=>false);
  }
}
/* Єдиний безпечний шлях повного перезапису бази заявок. Якщо останнє читання
   падало (degraded), спершу намагаємось перечитати сховище й об'єднати зміни;
   лише підтверджене читання відкриває запис. Інакше — аварійна копія. */
function ticketsStorePersistSafely(candidate){
  const gateAvailable=(typeof isTicketsStorageDegraded==='function' && typeof ticketsStorageRecoverRead==='function');
  if(!gateAvailable || !isTicketsStorageDegraded()) return ticketPersistSnapshot(candidate);
  // false → викликнач обробить це як звичайну невдачу запису: збереже аварійну
  // копію НЕ тут, а у своєму `.then(ok)`, і не видалить її тим самим одразу.
  return ticketsStorageRecoverRead().then(recovered=> recovered ? ticketPersistSnapshot(candidate) : Promise.resolve(false));
}
