/* ---- Низькорівневий доступ до IndexedDB заявок ---- */
const TICKETS_DB_NAME = 'masterTrackerTickets';
const TICKETS_STORE = 'tickets';
const TICKETS_KEY = 'all';
let ticketsDb = null;

/* Стан «читання не вдалося»: поки він активний, будь-який перезапис сховища
   блокується — інакше помилкове [] у пам'яті затерло б реальні дані
   (сценарій, який знайшов аудит: відкрита БД + помилка get()). */
let ticketsStorageDegraded = false;
function isTicketsStorageDegraded(){ return ticketsStorageDegraded; }
/* Повторне читання під час запису: якщо воно тепер успішне, підлучуємо
   прочитані з сховища заявки до пам'яті (пам'ять має пріоритет за id) і
   додаємо їх у sync-базлайн, щоб журнальний diff не вважа їх новими. */
function ticketsStorageRecoverRead(){
  if(!ticketsStorageDegraded) return Promise.resolve(true);
  if(typeof ticketsDbRead!=='function') return Promise.resolve(true);
  return ticketsDbRead().then((read)=>{
    if(read?.status!=='ok') return false;
    const stored = Array.isArray(read.value) ? read.value : [];
    if(read.status==='ok' && stored.length){
      const memoryIds = new Set(tickets.map(t=>String(t&&t.id)));
      for(const item of stored){ if(!memoryIds.has(String(item&&item.id))) tickets.push(item); }
      const knownIds = new Set((syncTicketsSnapshot||[]).map(t=>String(t&&t.id)));
      for(const item of stored){ if(!knownIds.has(String(item&&item.id))) syncTicketsSnapshot.push(JSON.parse(JSON.stringify(item))); }
    }
    ticketsStorageDegraded = false;
    return true;
  }).catch(()=> false);
}
/* Єдині ворота для всіх, хто пише весь масив заявок: під час деградації
   даємо шанс на відновлення, але не пишемо, поки не впевнились. */
function ticketsStoreWritable(){
  if(!ticketsStorageDegraded) return true;
  void ticketsStorageRecoverRead();
  return false;
}

function openTicketsDb(){
  return globalThis.mtOpenDatabase(TICKETS_DB_NAME,1,db=>db.createObjectStore(TICKETS_STORE),db=>{
    if(ticketsDb===db)ticketsDb=null;
  }).catch(error=>{
    globalThis.MTSafeError?.reportError?.(error,{scope:'ticket-open',userMessage:'Сховище недоступне. Закрийте інші вкладки й відкрийте застосунок знову.'});
    return null;
  });
}

/* ---- Контракт читання бази заявок ----
   Помилка читання НЕ повинна виглядати як «порожня база». Історія: `ticketsDbGet()`
   резолвив `undefined` і в разі помилки транзакції, через що `loadTicketsFromIdb()`
   приймав збій за відсутність даних і міг перезаписати сховище порожнім масивом.
   Нижче — розділені стани:
     {status:'ok',      value}  — читання успішне (value може бути undefined: ключа немає);
     {status:'error'}   — читання впало (одна повторна спроба теж впала) — ЗАБОРОНЕНО
        будь-які перезаписувальні операції, доки стан не з'ясовано. */
function ticketsDbReadOnce(){
  return new Promise((resolve)=>{
    // Only a platform without the API can use legacy-only storage.
    if(!ticketsDb&&typeof indexedDB==='undefined'){resolve({status:'missing'});return;}
    if(!ticketsDb){ resolve({status:'error',message:'TICKETS_DB_UNAVAILABLE'}); return; }
    let settled=false;
    const done=(result)=>{ if(settled) return; settled=true; resolve(result); };
    try{
      const tx = ticketsDb.transaction(TICKETS_STORE, 'readonly');
      const req = tx.objectStore(TICKETS_STORE).get(TICKETS_KEY);
      req.onsuccess = ()=> done({status:'ok', value:req.result});
      req.onerror = ()=>{ console.error('IndexedDB заявок: помилка читання', req.error); done({status:'error', message:'GET_FAILED'}); };
      tx.onerror = ()=>{ console.error('IndexedDB заявок: помилка транзакції читання', tx.error); done({status:'error', message:'TX_FAILED'}); };
      tx.onabort = ()=> done({status:'error', message:'TX_ABORTED'});
    }catch(e){ console.error('IndexedDB заявок: читання викинуло виняток', e); done({status:'error', message:'TX_THROW'}); }
  });
}
async function ticketsDbRead(){
  await mtTicketWriteTail;
  const read=await mtTicketRawRead();
  if(read.status==='ok'&&globalThis.MTSubscriberVault){
    try{read.value=await MTSubscriberVault.reveal(read.value,'tickets');}
    catch{return {status:'error',message:'CREDENTIAL_READ'};}
  }
  return read;
}
function mtTicketRawRead(){
  return ticketsDbReadOnce().then((result)=>{
    if(result && result.status==='error'){
      // одноразовий повтор ловить короткі транзакційні збої (навантаження/конкурентна транзакція)
      return ticketsDbReadOnce().then((retry)=> (retry && retry.status!=='error') ? retry : result);
    }
    return result;
  });
}
/* Легасі-контракт: лише значення або undefined. Залишений сумісності ради;
   новий код читання має використовувати ticketsDbRead(). */
function ticketsDbGet(){
  return ticketsDbRead().then((result)=> result && result.status==='ok' ? result.value : undefined);
}
let mtTicketWriteTail=Promise.resolve();
function ticketsDbPut(value,reports,intentId){
  if(!globalThis.MTSubscriberVault)return mtTicketRawPut(value,reports,intentId);
  const snapshot=structuredClone(value);
  mtTicketWriteTail=mtTicketWriteTail.then(async()=>mtTicketRawPut(await MTSubscriberVault.seal(snapshot,'tickets'),reports,intentId)).catch(()=>false);
  return mtTicketWriteTail;
}
function mtTicketRawPut(value,reports,intentId){
  return new Promise((resolve)=>{
    if(!ticketsDb){ resolve(false); return; }
    try{
      if(globalThis.MTSingleWriterLock?.warn?.()===false){resolve(false);return;}
      const tx = ticketsDb.transaction(TICKETS_STORE, 'readwrite');
      const store=tx.objectStore(TICKETS_STORE);
      store.put(value, TICKETS_KEY);
      if(intentId)store.put(intentId,'__committedDraftV1');
      // Same transaction as the ticket. No subscriber content in this record.
      if(reports?.length)mtTicketReportMerge(store,reports,false);
      tx.oncomplete = ()=> resolve(true);
      tx.onabort = ()=> resolve(false);
      tx.onerror = ()=>{ console.error('IndexedDB заявок: помилка запису', tx.error); resolve(false); };
    }catch(e){ console.error(e); resolve(false); }
  });
}

async function mtLastCommittedDraft(){
  try{
    return await new Promise((resolve,reject)=>{
      const req=ticketsDb.transaction(TICKETS_STORE).objectStore(TICKETS_STORE).get('__committedDraftV1');
      req.onerror=()=>reject(req.error);req.onsuccess=()=>resolve(req.result);
    });
  }catch{return null;}
}
const MT_TICKET_REPORTS='__committedReportsV1';
function mtTicketReportMerge(store,rows,remove){
  const req=store.get(MT_TICKET_REPORTS);
  req.onsuccess=()=>{
    const map=new Map((req.result||[]).map(r=>[r.id,r]));
    for(const row of rows){
      const old=map.get(row.id);
      if(remove){
        if(old?.version===row.version&&old.action===row.action&&old.endpoint===row.endpoint)map.delete(row.id);
      }else if(!old||old.version<=row.version)map.set(row.id,row);
    }
    if(map.size)store.put([...map.values()],MT_TICKET_REPORTS);
    else store.delete(MT_TICKET_REPORTS);
  };
}
async function mtDeliverCommittedReports(rows,remove=true){
  if(!ticketsDb||globalThis.MTSingleWriterLock?.canWrite?.()===false)return '';
  const report=globalThis.MTDispatcherReport;
  const warning='Локально збережено. Перевірте чергу Таблиці Д.';
  try{
    if(!rows)rows=await new Promise((resolve,reject)=>{
      const req=ticketsDb.transaction(TICKETS_STORE).objectStore(TICKETS_STORE).get(MT_TICKET_REPORTS);
      req.onerror=()=>reject(req.error);req.onsuccess=()=>resolve(req.result||[]);
    });
    const done=[];let notice='';
    for(const row of rows){
      if(!tickets.some(t=>String(t.id)===row.id))continue;
      const result=await report.replayCommitted(row);
      if(result.state!=='failed')done.push(row);
      notice=report.queueNotice(result)||notice;
    }
    if(remove&&done.length)await new Promise((resolve,reject)=>{
      const tx=ticketsDb.transaction(TICKETS_STORE,'readwrite');
      mtTicketReportMerge(tx.objectStore(TICKETS_STORE),done,true);
      tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);
    });
    return notice;
  }catch{return warning;}
}
