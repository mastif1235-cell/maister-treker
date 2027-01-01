/* Canonical ticket calculator/editor workflows. */

function ticketUsesRawEditor(ticket){
  return !globalThis.MTTicketIncident?.is(ticket) && (!!ticket.cloudImported || ticket.type === 'Імпорт');
}

function readRawTicketText(){
  const value = document.getElementById('f_rawContent').value;
  if(calcState.type !== 'Імпорт') return value.trim();
  const original = calcState._origContent ?? calcState.content ?? '';
  return value === original.replace(/\r\n?/g, '\n') ? original : value;
}

function importMarkedAmount(content){
  const lines=String(content??'').split(/(\r\n?|\n)/);
  const labelled=lines.map((line,index)=>({line,index})).filter(({line})=>/^\s*(?:💵\s*)?(?:всього|сума|[іи]того)(?:\s*:|\s+[0-9])/iu.test(line));
  if(labelled.length!==1)return null;
  const {line,index}=labelled[0];
  const match=line.match(/^(\s*(?:💵\s*)?(?:всього|сума|[іи]того)\s*:?\s*)(\d{1,3}(?:[ \u00a0\u202f]\d{3})+|\d+)([.,]\d{1,2})?(\s*(?:грн\.?|₴|UAH)?\s*)$/iu);
  if(!match)return null;
  const cents=importAmountCents(Number(match[2].replace(/[ \u00a0\u202f]/g,'')+(match[3]||'').replace(',','.')));
  if(cents===null)return null;
  return {cents,replace(value){
    const raw=(value/100).toFixed(2).replace(/\.00$/,'');
    const amount=match[3]?.startsWith('.')?raw:raw.replace('.',',');
    lines[index]=match[1]+amount+match[4];
    return lines.join('');
  }};
}

function importAmountCents(value){
  const units=Number(value),scaled=units*100,cents=Math.round(scaled);
  return units>=0&&Number.isSafeInteger(cents)&&Math.abs(cents-scaled)<1e-5?cents:null;
}

async function reconcileImportedTicketAmount(){
  if(!ticketUsesRawEditor(calcState))return true;
  const marked=importMarkedAmount(calcState.content);
  const entered=importAmountCents(calcState.sum);
  const previous=importMarkedAmount(calcState._origContent);
  if(!marked||entered===null||entered===marked.cents||
     (entered===importAmountCents(calcState._origSum)&&marked.cents===previous?.cents))return true;
  const money=cents=>new Intl.NumberFormat('uk-UA',{maximumFractionDigits:2}).format(cents/100)+' грн';
  const choice=await new Promise(resolve=>{
    const finish=value=>{resolve(value);closeModal();};
    openModal('Узгодити суму імпортованої заявки',
      '<p>Сума в тексті та в полі «Сума» різні. Виберіть, яку залишити.</p>'+
      '<div class="row wrap"><button type="button" class="btn" data-import-text>Взяти з тексту ('+money(marked.cents)+')</button>'+
      '<button type="button" class="btn" data-import-number>Взяти з поля й оновити текст ('+money(entered)+')</button>'+
      '<button type="button" class="btn" data-modal-cancel>Скасувати збереження</button></div>',{
      onClose:()=>finish('cancel'),
      onOpen:body=>{
        body.querySelector('[data-import-text]').onclick=()=>finish('text');
        body.querySelector('[data-import-number]').onclick=()=>finish('number');
        body.querySelector('[data-modal-cancel]').onclick=()=>finish('cancel');
      }
    });
  });
  if(choice==='cancel')return false;
  if(choice==='text'){
    calcState.sum=marked.cents/100;
    document.getElementById('f_rawSum').value=calcState.sum;
  }else{
    calcState.content=marked.replace(entered);
    document.getElementById('f_rawContent').value=calcState.content;
  }
  return true;
}

// Compare editable values against the current form's initial, normalized state.
// Defaults (including the selected ONU, daily crew and tariff) are not edits.
let mtCalcEditorBaseline=null, mtCalcRestoredDraft=false;
function mtCalcEditorSnapshot(s=calcState){
  const keys=['type','date','time','city','street','house','apartment','address','clientName','phone',
    'signal','macAddress','login','password','contractNumber','connectMasters','tags','note','masterNote','otherNote',
    'abonentNote','extraPhones','geoLink','geoLat','geoLng','geoSource','geoRecordedAt','geoAccuracy',
    'baseCallFee','callFee','tariff','payment','cashAmount','cardAmount','itemPayments',
    'equipment','cables','presetWorks','additionalWork','photo','photos','networkPointIds','diagnosticHistory',
    'cableMeasurements','cablePendingMeasurements','nodeWorkPointId','massIncident','_incidentPending',
    'cityId','streetId'];
  if(ticketUsesRawEditor(s))keys.push('content','sum');
  return JSON.stringify(keys.map(k=>s[k]??null));
}
function mtCaptureCalcEditorBaseline(){
  // Normalize the comparison without mutating the live models on initialization.
  const live=calcState;
  try{
    calcState={...live};
    syncFormToState();
    mtCalcEditorBaseline=mtCalcEditorSnapshot();
    mtCalcRestoredDraft=false;
  }finally{calcState=live;}
}
function hasUnsavedChanges(){
  if(!formTouchedByUser) return false;
  if(typeof mtNumberErrors!=='undefined'&&mtNumberErrors.get(calcState)?.size)return true;
  if(typeof mtCalcRestoredDraft!=='undefined'&&mtCalcRestoredDraft)return true;
  if(typeof mtCalcEditorBaseline!=='undefined'&&mtCalcEditorBaseline!==null)return mtCalcEditorSnapshot()!==mtCalcEditorBaseline;
  const s = calcState;
  if(s.signal) return true;
  if(s.otherNote) return true;
  if(globalThis.MTCableMeter?.records(s).length||globalThis.MTCableMeter?.pendingRecords(s).length)return true;
  if(s.city || s.address || s.street || s.house || s.clientName || s.phone) return true;
  if(s.note || s.masterNote) return true;
  if(s.photo) return true;
  if(s.macAddress) return true;
  // NEW: для заявки, відновленої з хмари (cloudImported), правки в контенті
  // й сумі (поля f_rawContent/f_rawSum, синхронізуються syncFormToState)
  // раніше НІЯК не потрапляли в цю перевірку — жодне з полів вище для такої
  // заявки типово не заповнене (вона зберігає лише текстовий content, а не
  // розібрані city/address/phone/...). Через це для raw-заявок автозбереження
  // чернетки НЕ спрацьовувало, і попередження "є незбережені зміни" при виході
  // без збереження НЕ з'являлось — правки тихо губились.
  if(ticketUsesRawEditor(s) && (s.content !== s._origContent || s.sum !== s._origSum)) return true;
  if(s.login || s.password) return true;
  if(s.type === 'Ремонт' && s.contractNumber) return true; // NEW: вручну введений номер договору для ремонту
  if(s.geoLink || (typeof MTToolsCore!=='undefined' && MTToolsCore.explicitCoordinates(s))) return true;
  if((s.callFee>0 && !feeIsAutoDefault) || (s.tariff>0 && !tariffIsAutoDefault)) return true; // NEW: авто-підставлена ціна за замовчуванням — не «зміна»
  if((s.cables||[]).some(c=> Number(c.meters)>0)) return true; // NEW: динамічний список кабелів
  if((s.equipment||[]).some(e=>e.checked)) return true;
  if((s.presetWorks||[]).some(w=>w.checked)) return true;
  if((s.additionalWork||[]).some(w=>w.desc || w.sum)) return true; // порожній рядок за замовчуванням не рахується
  // NEW: тег типу роботи (підключення/ремонт) вмикається автоматично для щойно
  // створеної заявки — сам по собі він не «зміна», інакше кожна порожня нова
  // заявка вважалась би чернеткою і при кожному відкритті застосунку зайве
  // спливало б «Відновити чернетку?». Рахуємо зміною лише БУДЬ-ЯКИЙ ІНШИЙ тег.
  const autoTag = TYPE_TAG_MAP[s.type];
  if((s.tags||[]).some(tag => tag !== autoTag)) return true;
  return false;
}

/* ---- Автозбереження чернетки ---- */
const DRAFT_KEY = 'ticketDraft';
const DRAFT_RESCUE_KEY = 'ticketDraftRescueV1';
let draftFallbackActive=false,draftWrite=Promise.resolve(true),lastDraftWarning=0,draftWriteVersion=0,draftRescueNoticeShown=false;
function draftWarning(){
  if(!lastDraftWarning||Date.now()-lastDraftWarning>15000){
    lastDraftWarning=Date.now();
    showToast('⚠️ Чернетку не збережено. Перевірте вільне місце; не закривайте застосунок.');
  }
}
function draftRescueTransaction(mode,value){
  if(typeof ticketsDb==='undefined'||!ticketsDb)return Promise.resolve({ok:false});
  return new Promise(resolve=>{
    try{
      const tx=ticketsDb.transaction(TICKETS_STORE,mode),store=tx.objectStore(TICKETS_STORE);
      const req=mode==='readonly'?store.get(DRAFT_RESCUE_KEY):value===undefined?store.delete(DRAFT_RESCUE_KEY):store.put(value,DRAFT_RESCUE_KEY);
      tx.oncomplete=()=>resolve({ok:true,value:mode==='readonly'?req.result:undefined});
      tx.onabort=tx.onerror=()=>resolve({ok:false});
    }catch{resolve({ok:false});}
  });
}
function readPrimaryTicketDraft(){
  const raw=localStorage.getItem(DRAFT_KEY);
  if(raw===null)return null;
  try{
    const value=JSON.parse(raw);
    if(value?.state&&typeof value.state==='object'&&!Array.isArray(value.state))return value;
  }catch{}
  if(globalThis.MTSingleWriterLock?.warn()!==false){
    const key='mtDraftQuarantine:'+Date.now();
    if(localStorage.getItem(key)===null)localStorage.setItem(key,raw);
    if(localStorage.getItem(key)!==raw)throw Error("QUARANTINE_WRITE");
    localStorage.removeItem(DRAFT_KEY);
    showToast('Пошкоджену чернетку ізольовано для відновлення.');
    return null;
  }
  throw Error('DRAFT_CORRUPT');
}
async function readTicketDraft(){
  await draftWrite;
  let primary=readPrimaryTicketDraft();
  const rescue=await draftRescueTransaction('readonly');
  if(globalThis.MTSubscriberVault){
    primary=await MTSubscriberVault.reveal(primary,'draft');
    if(rescue.value)rescue.value=await MTSubscriberVault.reveal(rescue.value,'draft');
  }
  if(!rescue.ok&&(draftFallbackActive||typeof ticketsDb!=='undefined'&&ticketsDb))throw Error('DRAFT_READ_FAILED');
  if(rescue.ok)draftFallbackActive=!!rescue.value;
  if(rescue.value&&(!primary||Number(rescue.value.ts)>=Number(primary.ts)))return rescue.value.draft||null;
  return primary;
}
// Reuse an already authenticated box only for the same unchanged field and owner.
let mtDraftCredential=null;
function writeTicketDraft(draft,reconcile=false){
  const fields=globalThis.MTSubscriberVault?.fields(draft);
  if(!fields?.length){
    mtDraftCredential=null;
    return mtCommitDraft(draft,reconcile);
  }
  const single=fields.length===1&&fields[0][0]===draft.state;
  const secret=single?draft.state.password:null,owner=fields[0][1];
  if(single&&mtDraftCredential?.owner===owner&&mtDraftCredential.secret===secret){
    const safe={...draft,state:{...draft.state,password:mtDraftCredential.box}};
    return mtCommitDraft(safe,reconcile);
  }
  const version=++draftWriteVersion;
  draftWrite=MTSubscriberVault.seal(draft,'draft').then(safe=>{
    if(version!==draftWriteVersion)return false;
    mtDraftCredential=single?{secret,owner,box:safe.state.password}:null;
    return mtCommitDraft(safe,reconcile);
  }).catch(()=>{draftWarning();return false;});
  return draftWrite;
}
function mtCommitDraft(draft,reconcile){
  if(globalThis.MTSingleWriterLock?.warn()===false)return Promise.resolve(false);
  const ts=Math.max(Date.now(),Number(draft?.ts)||0),version=++draftWriteVersion;
  let localOk=false;
  try{
    if(draft===null)localStorage.removeItem(DRAFT_KEY);else localStorage.setItem(DRAFT_KEY,JSON.stringify(draft));
    localOk=true;
  }catch{}
  // Keep ordinary writes synchronous; use IDB only on failure or to clear an old rescue.
  if(reconcile||!localOk||draftFallbackActive){
    draftFallbackActive=true;
    // Start transaction now, including visibilitychange/pagehide, rather than defer creation.
    const work=draftRescueTransaction('readwrite',localOk?undefined:{ts,draft});
    draftWrite=work.then(r=>{
      if(r.ok&&localOk&&version===draftWriteVersion)draftFallbackActive=false;
      if(r.ok&&!localOk&&draft!==null&&version===draftWriteVersion&&!draftRescueNoticeShown){draftRescueNoticeShown=true;showToast('Чернетку збережено в резервному сховищі. Локальне сховище недоступне.');}
      if(!r.ok)draftWarning();
      return r.ok;
    });
    return draftWrite;
  }
  draftWrite=Promise.resolve(true);
  return draftWrite;
}
// Retain unfinished text separately from the numeric model. Scope it to this editor.
const mtNumberErrors=new WeakMap();
// Catalog rows may repeat an ID (historical price variants). mergeTicketRows
// consumes equal IDs in order, so use the occurrence within that ID only.
function mtRowNumberKey(kind,rows,index){
  const id=rows[index]?.id;
  let occurrence=0;
  for(let i=0;i<index;i++)if(rows[i]?.id===id)occurrence++;
  return JSON.stringify([kind,typeof id,id,occurrence]);
}
function mtNumberKey(el){
  if(el.id)return el.id;
  const d=el.dataset;
  if(d.eqidx!=null)return mtRowNumberKey('eq',calcState.equipment,d.eqidx);
  if(d.cabidx!=null)return mtRowNumberKey(d.ticketNumber+':cab',calcState.cables,d.cabidx);
  if(d.pwidx!=null)return mtRowNumberKey(d.ticketNumber+':pw',calcState.presetWorks,d.pwidx);
  return 'aw:'+el.closest('[data-awidx]')?.dataset.awidx;
}
function mtRememberNumber(el){
  if(!el.dataset?.ticketNumber)return;
  if(!mtNumberErrors.has(calcState))mtNumberErrors.set(calcState,new Map());
  const map=mtNumberErrors.get(calcState),key=mtNumberKey(el);
  if(Number.isFinite(parseTicketNumber(el.value,el.dataset.ticketNumber)))map.delete(key);
  else map.set(key,el.value);
}
function mtRestoreNumberText(){
  const map=mtNumberErrors.get(calcState);
  if(!map?.size)return;
  for(const el of mtDraftNumberInputs()){
    const key=mtNumberKey(el);
    if(map.has(key)){el.value=map.get(key);el.setAttribute('aria-invalid','true');}
  }
}
function mtLegacyNumberKeys(s){
  return ['f_rawSum','f_callFee','f_tariff',
    ...(s.equipment||[]).map((_,i,rows)=>mtRowNumberKey('eq',rows,i)),
    ...(s.cables||[]).flatMap((_,i,rows)=>['meters:cab','money:cab'].map(k=>mtRowNumberKey(k,rows,i))),
    ...(s.presetWorks||[]).flatMap((_,i,rows)=>['quantity:pw','money:pw'].map(k=>mtRowNumberKey(k,rows,i))),
    ...(s.additionalWork||[]).map((_,i)=>'aw:'+i)];
}
function mtDraftNumberInputs(){
  return Array.from(document.querySelectorAll?.('#calcForm input[data-ticket-number]')||[]);
}

let draftTimer=null;
let draftSaveIntent=null;
function bindDraftSaveIntent(intent){
  if(intent?.reportId==null||String(intent.reportId)!==String(editingTicketId)||!formTouchedByUser)return;
  draftSaveIntent=intent.id;
  saveDraftToLocalStorage();
}
function mtDraftWasSaved(draft,rows,intent){
  if(!draft?.saveIntent||draft.saveIntent!==intent||draft.editingTicketId==null||
     draft.invalidNumbers?.length||String(draft.state?.id)!==String(draft.editingTicketId))return false;
  const saved=rows?.find(t=>String(t.id)===String(draft.editingTicketId));
  if(!saved)return false;
  // Only transport bookkeeping can legitimately change after local commit.
  function content(t){
    const copy={...t};
    for(const k of ['_voiceDirectoryOnly','_voiceReview','_voiceAddressSelection','_voiceStreetNeedsPick','_voiceAddressQueries','localJournalMissing','tgBackupPending'])delete copy[k];
    return JSON.stringify(copy);
  }
  return content(saved)===content(draft.state);
}
async function clearRecoveredDraft(id,rows=tickets){
  try{
    const draft=await readTicketDraft();
    if(mtDraftWasSaved(draft,rows,id))await writeTicketDraft(null);
  }catch(_){ /* Never discard an unreadable or unrelated draft. */ draftWarning(); }
}
function stopDraftTimer(){
  if(draftTimer!==null)clearTimeout(draftTimer);
  draftTimer=null;
}
function bindDraftAutosave(){
  const form=document.getElementById('calcForm');
  const flush=()=>{
    stopDraftTimer();
    if(formTouchedByUser)saveDraftToLocalStorage();
  };
  function schedule(event){
    // The save button bubbles after its handler has started the journal write.
    if(event.target?.id==='saveTicketBtn')return;
    draftSaveIntent=null;
    stopDraftTimer();
    draftTimer=setTimeout(flush,350);
  }
  form.addEventListener('input',e=>mtRememberNumber(e.target),true);
  for(const event of ['input','change','click'])form.addEventListener(event,schedule);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)flush();});
  window.addEventListener('pagehide',flush);
}
function mtInvalidTicketNumbers(){
  const fields=mtDraftNumberInputs();if(!fields.length)return [];
  const raw=ticketUsesRawEditor(calcState),other=getEffectiveType()==='Інше';
  return fields.filter(el=>{
    if(mtNumberErrors.get(calcState)?.has(mtNumberKey(el))){
      el.setAttribute('aria-invalid','true');return true;
    }
    if(el.disabled||raw&&el.id!=='f_rawSum'||!raw&&(other||el.id==='f_rawSum'))return false;
    const invalid=!Number.isFinite(parseTicketNumber(el.value,el.dataset.ticketNumber));
    el.setAttribute('aria-invalid',String(invalid));
    return invalid;
  });
}
function saveDraftToLocalStorage(){
  if(!formTouchedByUser||globalThis.MTSingleWriterLock?.canWrite?.()===false)return;
  if(!draftSaveIntent)syncFormToState(); // NEW: без цього calcState міг лишатись застарілим (не оновлювався на кожне натискання клавіші) — автозбереження раз на 30с іноді записувало старі дані, а не те, що реально введено в полях
  const invalidNumbers=mtDraftNumberInputs().filter(el=>!Number.isFinite(parseTicketNumber(el.value,el.dataset.ticketNumber)))
    .map(el=>({key:mtNumberKey(el),value:el.value}));
  if(!invalidNumbers.length&&!hasUnsavedChanges()&&!mtHasEditingId()){
    return writeTicketDraft(null);
  }
  return writeTicketDraft({
    ts:Date.now(),orderId:typeof naryadPendingCompletionId==='undefined'?undefined:naryadPendingCompletionId??undefined,saveIntent:draftSaveIntent||undefined,editingTicketId,state:JSON.parse(JSON.stringify(calcState)),
    invalidNumbers,
    originalPhotoKeys:calcOriginalPhotoKeys.slice()
  });
}

function clearDraft(){
  draftSaveIntent=null;
  stopDraftTimer();
  formTouchedByUser=false;
  return writeTicketDraft(null);
}

// NEW: прибирає з IndexedDB фото, додані в поточному сеансі редагування,
// але так і не збережені в жодній заявці (щоб не накопичувалось "сміття"
// при скасуванні редагування/створення заявки з уже зробленими фото).
function cleanupUnsavedNewPhotos(){
  if(typeof toolsClearCalculatorDraft==='function'&&toolsClearCalculatorDraft()===false)return;
  (calcState.photos||[]).forEach(key=>{
    if(key && String(key).startsWith('idb:') && !calcOriginalPhotoKeys.includes(key)&&
      (typeof toolsPhotoKeyStillUsed!=='function'||!toolsPhotoKeyStillUsed(key,null))) deletePhotoKey(key);
  });
}
function cleanupUnsavedDraftPhotos(draft){
  if(typeof toolsClearCalculatorDraft==='function'&&toolsClearCalculatorDraft()===false)return;
  // Старі чернетки не мають цього списку. Не видаляємо їхні фото навмання:
  // частина з них могла належати вже збереженій заявці.
  if(!Array.isArray(draft.originalPhotoKeys)) return;
  const originalKeys = draft.originalPhotoKeys;
  (draft.state.photos||[]).forEach(key=>{
    if(key && String(key).startsWith('idb:') && !originalKeys.includes(key)&&
      (typeof toolsPhotoKeyStillUsed!=='function'||!toolsPhotoKeyStillUsed(key,null))) deletePhotoKey(key);
  });
}

function mtHasEditingId(){return editingTicketId!=null && editingTicketId!=='';}
async function restoreDraftIfAny(){
  let draft;
  try{draft=await readTicketDraft();}catch{draftWarning();return;}
  if(!draft){try{if(localStorage.getItem(DRAFT_KEY))await clearDraft();}catch{draftWarning();}return;}
  if(!draft.state||typeof draft.state!=='object'||Array.isArray(draft.state)){draftWarning();return;}
  if(draft.saveIntent&&mtDraftWasSaved(draft,tickets,await mtLastCommittedDraft())){
    if(!await writeTicketDraft(null))draftWarning();
    return;
  }
  if(draft.orderId!=null){
    const n=mtOrder(draft.orderId),id=n?.pendingTicketId||n?.ticketId;
    if(id&&tickets.some(t=>t.id===id)){
      draft={...draft,editingTicketId:id,state:{...draft.state,id}};
    }else if(n?.pendingTicketId===draft.editingTicketId&&n?.pendingTicketId&&!ticketsStorageDegraded){
      draft={...draft,editingTicketId:null,state:{...draft.state,id:null}};
    }
  }
  const d = new Date(draft.ts);
  const ok = await openConfirmModal({title:'Відновити незбережену чернетку?',message:`Чернетка від ${formatDate(d)} ${formatTime(d)} буде відкрита для продовження роботи.`,confirmLabel:'Відновити'});
  if(!ok){
    if(await clearDraft()){
      try{if(!await readTicketDraft()){cleanupUnsavedDraftPhotos(draft);return;}}
      catch{draftWarning();}
    }
    showToast('Не вдалося підтвердити видалення чернетки. Фото залишено.');
    return restoreDraftIfAny();
  }
  editingTicketId = draft.editingTicketId ?? null;
  loadTicketIntoForm(draft.state);
  if(draft.orderId!=null){
    const n=mtOrder(draft.orderId);
    if(n&&!n.done)naryadPendingCompletionId=n.id;
    else showToast('Наряд відсутній або вже виконаний. Перевірте заявку.');
  }
  const fields=mtDraftNumberInputs();
  const legacy=mtLegacyNumberKeys(draft.state);
  for(const item of (Array.isArray(draft.invalidNumbers)?draft.invalidNumbers:[])){
    const key=item?.key??legacy[item?.i],field=fields.find(el=>mtNumberKey(el)===key);
    if(field&&typeof item.value==='string'){field.value=item.value;mtRememberNumber(field);}
    else showToast('Поле чернетки відсутнє в каталозі. Перевірте суми.');
  }
  if(typeof computeTotal==='function')computeTotal();
  mtCalcRestoredDraft=true;
  formTouchedByUser = true; // відновлена чернетка вже містить незбережені користувацькі зміни
  if(Array.isArray(draft.originalPhotoKeys)) calcOriginalPhotoKeys = draft.originalPhotoKeys.slice();
  if(mtHasEditingId()){
    document.getElementById('saveTicketBtn').textContent = 'Оновити заявку';
    document.getElementById('cancelEditBtn').classList.remove('hidden');
  }
  switchTab('calculator');
  showToast('Чернетку відновлено');
}

// NEW: "бригада на сьогодні" — перший вибір напарників за поточний календарний
// день запам'ятовується і сам підставляється в кожну наступну НОВУ заявку,
// поки ви його свідомо не зміните (тоді підставлятиметься вже нове значення).
// Наступного дня скидається — знову чекає першого вибору.
const DAILY_MASTERS_KEY = 'dailyMastersDefault';
function loadDailyMastersDefault(){
  try{
    const raw = JSON.parse(localStorage.getItem(DAILY_MASTERS_KEY));
    if(raw && raw.date === formatDate(new Date())) return raw.masters || [];
  }catch(e){}
  return null; // нічого не збережено на сьогодні (або запис ще з учорашнього дня)
}
function saveDailyMastersDefault(masters){
  try{ localStorage.setItem(DAILY_MASTERS_KEY, JSON.stringify({date: formatDate(new Date()), masters})); }catch(e){}
}
function resetCalcForm(presetDate, overrides){
  calcState = blankCalcState();
  naryadPendingCompletionId = null;
  formSessionId++; // NEW: новий сеанс форми — попередні "фото в польоті" себе впізнають і не приліпляться сюди
  if(presetDate) calcState.date = presetDate;
  calcOriginalPhotoKeys = []; // NEW: нова порожня заявка — жодного "оригінального" фото ще нема
  // NEW: дозволяє одразу підставити тип заявки й дані абонента (з профілю
  // навігатора адрес) у щойно відкриту порожню форму — застосовується ДО
  // логіки тегу за типом нижче, щоб автотег теж підхопив правильний тип.
  if(overrides) Object.assign(calcState, overrides);
  if(overrides&&(overrides._voiceDirectoryOnly||overrides.type&&overrides.type!=='Підключення')&&!Object.hasOwn(overrides,'equipment')){
    for(const e of calcState.equipment)if(isTicketOnuEquipment(e))e.checked=false;
  }
  if(overrides && !Object.prototype.hasOwnProperty.call(overrides,'baseCallFee') && Object.prototype.hasOwnProperty.call(overrides,'callFee')){
    calcState.baseCallFee=safeNonNegativeNumber(overrides.callFee);
  }
  editingTicketId = null;
  feeIsAutoDefault = true; // NEW: нова заявка — ціну можна підставляти автоматично за типом
  tariffIsAutoDefault = true;
  if(overrides?._voiceDirectoryOnly){feeIsAutoDefault=false;tariffIsAutoDefault=false;}
  formTouchedByUser = false; // NEW: нова (можливо, підставлена з наряду/профілю) форма — ще не "чернетка", доки самі не почнете її заповнювати
  // NEW: нова заявка стартує з типом "Підключення" — одразу вмикаємо тег "підключення"
  const defTag = TYPE_TAG_MAP[calcState.type];
  if(defTag){
    if(!settings.tags.includes(defTag)){ settings.tags.push(defTag); saveSettings(); }
    if(!calcState.tags.includes(defTag)) calcState.tags.push(defTag);
  }
  // NEW: підставляємо "бригаду на сьогодні", якщо вона вже обиралась раніше цього дня
  const dailyMasters = loadDailyMastersDefault();
  if(dailyMasters && dailyMasters.length){
    calcState.connectMasters = dailyMasters.map(m=>({...m}));
    dailyMasters.forEach(m=>{ if(!calcState.tags.includes(m.name)) calcState.tags.push(m.name); });
  }
  document.getElementById('saveTicketBtn').textContent = 'Зберегти заявку';
  document.getElementById('cancelEditBtn').classList.add('hidden');
  fillFormFromState();
  // NEW: якщо тип підставили через overrides (не "Підключення" за замовчуванням) —
  // ціну виклику/тариф перерахуємо під фактичний тип, а не під той, для якого
  // їх порахував blankCalcState() ще до застосування overrides.
  if(overrides && overrides.type){ applyDefaultCallFee(); applyDefaultTariff(); }
  mtCaptureCalcEditorBaseline();
  const diagnosticDetails=document.getElementById('calcDiagnosticsDetails');if(diagnosticDetails)diagnosticDetails.open=false;
  formTouchedByUser = false; // програмні defaults/render не є користувацькою правкою
}

function mtEditorCableRows(ticket){
  const state={...ticket};
  if(!state.cables || !state.cables.length){
    // NEW: сумісність із зовсім старими заявками — переносимо старі окремі поля
    // UTP/Оптика (якщо були) у новий динамічний список кабелів; для заявок, де
    // просто не було вибрано жодного кабелю, дає той самий (порожній) результат
    state.cables = getCableTypesConfig().map(c=>({id:c.id, label:c.label, meters:0, pricePerMeter:c.pricePerMeter}));
    const utp = state.cables.find(c=>c.id==='utp');
    if(utp && state.utpMeters) { utp.meters = Number(state.utpMeters)||0; utp.pricePerMeter = state.utpPrice==null?null:Number(state.utpPrice); }
    const optic = state.cables.find(c=>c.id==='optic');
    if(optic && state.opticMeters) { optic.meters = Number(state.opticMeters)||0; optic.pricePerMeter = state.opticPrice==null?null:Number(state.opticPrice); }
  } else {
    state.cables = mergeCablesWithCatalog(state.cables, getCableTypesConfig());
  }
  return state.cables;
}

function loadTicketIntoForm(t){
  calcState = JSON.parse(JSON.stringify(t)); // глибока копія, щоб не мутувати реєстр до збереження
  // Старі заявки не мають окремої базової ціни. Беремо їхнє фактичне
  // збережене значення як є (у тому числі 0), не намагаючись вгадати,
  // чи колись воно було обнулене порогом безкоштовного виклику.
  if(!Object.prototype.hasOwnProperty.call(calcState,'baseCallFee')) calcState.baseCallFee=safeNonNegativeNumber(calcState.callFee);
  else calcState.baseCallFee=safeNonNegativeNumber(calcState.baseCallFee);
  naryadPendingCompletionId = null;
  formSessionId++; // NEW: те саме застереження, що й у resetCalcForm — новий сеанс форми
  // NEW: знімок оригінальних content/sum на момент відкриття — потрібен
  // лише для cloudImported (raw) заявок, де hasUnsavedChanges порівнює з
  // цими значеннями, щоб побачити правки в f_rawContent/f_rawSum (див. там).
  calcState._origContent = calcState.content || '';
  calcState._origSum = calcState.sum || 0;
  // NEW: старі заявки мають лише одне фото в полі photo — якщо масиву photos
  // ще нема (чи він порожній), а старе фото є, переносимо його в масив, щоб
  // форма з підтримкою до 3 фото показала його як завжди.
  if((!calcState.photos || !calcState.photos.length) && calcState.photo){
    calcState.photos = [calcState.photo];
  }
  if(!calcState.photos) calcState.photos = [];
  calcOriginalPhotoKeys = calcState.photos.slice(); // NEW: знімок "рідних" фото заявки — щоб при скасуванні прибрати з IndexedDB лише щойно додані в цьому сеансі, а не ці
  // NEW: у самій заявці тепер зберігається лише вибране (checked / meters>0),
  // тож тут завжди розгортаємо це назад у повний каталог для форми — працює
  // однаково і для нового "розрідженого" формату, і для старих заявок, де
  // ще зберігався весь каталог із checked:false (просто нічого не зміниться).
  calcState.equipment = mergeEquipmentWithCatalog(calcState.equipment, getEquipmentConfig());
  calcState.presetWorks = mergePresetWorksWithCatalog(calcState.presetWorks, getWorkTypesConfig());
  calcState.cables=mtEditorCableRows(calcState);
  // якщо в збереженій заявці немає додаткових робіт — все одно показуємо
  // одне порожнє поле для вводу, а не порожній список з кнопкою "+"
  calcState.additionalWork = (calcState.additionalWork && calcState.additionalWork.length)
    ? calcState.additionalWork
    : [{desc:'', sum:0}];
  calcState.tags = calcState.tags || [];
  // Теги є частиною самої заявки. Якщо старий/імпортований запис має тег,
  // якого вже немає у загальному переліку Налаштувань, повертаємо його до
  // переліку, щоб він не зникав з форми під час редагування.
  let restoredTagList = false;
  calcState.tags.forEach(tag=>{
    if(!settings.tags.includes(tag)){
      settings.tags.push(tag);
      restoredTagList = true;
    }
  });
  if(restoredTagList) saveSettings();
  // сумісність зі старими заявками, де майстер зберігався як одне ім'я/літера,
  // а не масив (до того, як зробили множинний вибір майстрів)
  if(!calcState.connectMasters){
    calcState.connectMasters = (calcState.masterName || calcState.masterLetter)
      ? [{name: calcState.masterName || '', letter: calcState.masterLetter || ''}]
      : [];
  }
  calcState.connectMasters=normalizeEditableMasters(calcState.connectMasters,settings.masters);
  // Ранні версії під час збереження ремонту могли стерти connectMasters,
  // але ім'я напарника лишалось у тегах. Відновлюємо такий вибір і для вже
  // наявних заявок, щоб він знову був видимим у формі.
  if(calcState.connectMasters.length===0){
    calcState.connectMasters = settings.masters
      .filter(master=>calcState.tags.includes(master.name))
      .map(master=>({name:master.name, letter:master.letter}));
  }
  editingTicketId = t.id;
  feeIsAutoDefault = false; // NEW: редагуємо існуючу заявку — ціну вже введено, автопідстановку вимикаємо
  tariffIsAutoDefault = false;
  formTouchedByUser = false; // саме відкриття збереженої заявки ще не є ручною правкою
  document.getElementById('saveTicketBtn').textContent = 'Оновити заявку';
  { const cancelBtn = document.getElementById('cancelEditBtn'); cancelBtn.textContent = 'Скасувати редагування'; cancelBtn.classList.remove('hidden'); } // NEW: скидаємо підпис — міг лишитись "Назад до пошуку" від попереднього створення нової заявки з профілю
  fillFormFromState();
  if(typeof mtCaptureCalcEditorBaseline==='function')mtCaptureCalcEditorBaseline();
  const diagnosticDetails=document.getElementById('calcDiagnosticsDetails');if(diagnosticDetails)diagnosticDetails.open=false;
  formTouchedByUser = false; // програмне заповнення збереженими даними не робить форму dirty
}

/* Розбирає текст, вставлений з Viber/Telegram від диспетчера, на логін і пароль.
   Формат зазвичай — два рядки: перший логін, другий пароль. Якщо рядок один —
   пробуємо розбити по пробілу/табу; якщо нічого не вдалось — все йде в логін. */
function updateCredParsedHint(){
  const hintEl = document.getElementById('credParsedHint');
  if(!hintEl) return;
  const cred = parseCredentials(document.getElementById('f_credRaw').value);
  hintEl.textContent = (cred.login || cred.password)
    ? `✅ Логін: ${cred.login || '—'} · Пароль: ${cred.password ? '••••••' : '—'}`
    : '';
}

function fillFormFromState(){
  calcState.networkPointIds=typeof MTToolsCore!=='undefined'?MTToolsCore.networkPointIds(calcState.networkPointIds):(Array.isArray(calcState.networkPointIds)?calcState.networkPointIds:[]);
  const typeField = document.getElementById('f_type');
  const imported = calcState.type === 'Імпорт';
  typeField.querySelector('[value="Імпорт"]').hidden = !imported;
  const incident=globalThis.MTTicketIncident?.is(calcState);
  const incidentOption=typeField.querySelector('[value="Масова аварія"]');
  if(incidentOption){const available=incident||mtCanOfferIncidentType();incidentOption.hidden=!available;incidentOption.disabled=!available;}
  typeField.disabled = imported||incident;
  typeField.value = incident?'Масова аварія':calcState._voiceDirectoryOnly ? (calcState.type||'') : (calcState.type||'Підключення');
  mtCloseIncidentAddressMenus();
  if(incident) mtFillIncidentEditor();
  const voiceText=document.getElementById('voiceDraftTranscript');
  if(voiceText){voiceText.classList.add('hidden');voiceText.open=false;voiceText.querySelector('textarea').value='';}
  document.getElementById('f_otherNote').value = calcState.otherNote || '';
  renderMasterChips();
  toggleTypeOtherField();
  updateCallFeeLabel();
  document.getElementById('f_city').value = calcState.city || '';
  renderStreetDatalist(calcState.city || ''); // NEW: підказки вулиць саме для міста цієї заявки
  if(calcState.street || calcState.house || calcState.apartment){
    document.getElementById('f_street').value = calcState.street || '';
    document.getElementById('f_house').value = calcState.house || '';
    document.getElementById('f_apartment').value = calcState.apartment || '';
  } else {
    // Стара заявка без розбитих полів — кладемо весь текст адреси у "Вулиця",
    // будинок/квартиру можна донести вручну при редагуванні.
    document.getElementById('f_street').value = calcState.address || '';
    document.getElementById('f_house').value = '';
    document.getElementById('f_apartment').value = '';
  }
  mtRefreshVoiceAddressReview();
  document.getElementById('f_client').value = calcState.clientName || '';
  document.getElementById('f_phone').value = calcState.phone || '';
  syncPhoneFieldMaskState(); // NEW: див. коментар біля оголошення функції
  document.getElementById('f_mac').value = calcState.macAddress || '';
  const signalInputState=onuSignalInputState(calcState.signal);
  document.getElementById('f_signalPreset').value=signalInputState.preset;
  document.getElementById('f_signalCustom').value=signalInputState.custom;
  updateOnuSignalCustomVisibility(false);
  { const hint = document.getElementById('macHint'); if(hint) hint.style.display = (calcState.macAddress && !/^[0-9A-F]{12}$/.test(calcState.macAddress)) ? '' : 'none'; }
  document.getElementById('f_credRaw').value = [calcState.login, calcState.password].filter(Boolean).join('\n');
  updateCredParsedHint();
  document.getElementById('f_contractManual').value = calcState.type === 'Ремонт' ? (calcState.contractNumber || '') : ''; // NEW
  setDateFieldValue(calcState.date || '');
  document.getElementById('f_time').value = calcState.time || '';
  document.getElementById('f_callFee').value = effectiveTicketCallFee({
    ...calcState,
    preservedFee:typeof mtPreviousFee==='function'?mtPreviousFee():undefined,
    freeRepairCallThreshold:Number(settings.freeRepairCallThreshold)||0
  });
  document.getElementById('f_tariff').value = calcState.tariff || 0;
  document.getElementById('f_payment').value = calcState.payment || '';
  setTicketPaymentError(false);
  updateMixedPaymentVisibility(); // NEW: показує/ховає перелік розбивки суми залежно від способу оплати (і сам малює позиції з calcState.itemPayments)
  document.getElementById('f_note').value = calcState.note || '';
  document.getElementById('f_masterNote').value = calcState.masterNote || '';
  document.getElementById('f_rawContent').value = calcState.content || ''; // NEW
  document.getElementById('f_rawSum').value = calcState.amountUnknown?'':(calcState.sum??''); // NEW
  updateCallFeeLabel();
  renderEquipmentList();
  renderCablesList(); // NEW: динамічний список кабелів замість фіксованих UTP/Оптика
  if(typeof mtRenderCableMeasurements==='function')mtRenderCableMeasurements();
  renderPresetWorksList();
  renderAdditionalWorkList();
  renderCalcTagChips();
  renderCalcDiagnosticsStatus();
  renderPhotoPreview();
  renderGeoBadge();
  if(typeof toolsRenderTicketNetworkLinks==='function')toolsRenderTicketNetworkLinks();
  computeTotal();
  mtRefreshIncidentTypeLock();
}

function updateOnuSignalCustomVisibility(focusCustom=false){
  const preset=document.getElementById('f_signalPreset');
  const custom=document.getElementById('f_signalCustom');
  const wrap=document.getElementById('signalCustomWrap');
  const show=preset && preset.value==='other';
  if(wrap) wrap.classList.toggle('hidden',!show);
  if(show && focusCustom && custom) custom.focus();
  if(!show && custom) custom.value='';
}



/* NEW: текст поточної заявки для копіювання/надсилання. Для заявок,
   відновлених з хмари, беремо текст напряму з textarea (щоб не перезаписати
   оригінальний опис порожніми даними калькулятора) — для решти рахуємо як
   раніше, через калькулятор. */
/* Номер договору формується лише для підключень. Якщо після першого
   збереження дату або склад майстрів більше НЕ чіпали — номер лишається
   тим самим (щоб не "плив" сам по собі при кожному редагуванні). Але якщо
   виявили помилку і поправили дату чи майстра — номер перераховується під
   нові дані, саме цього просив користувач.
   Формат: ДДММРРРРN<літери майстрів>, де N — порядковий номер підключення
   за цей день, літери — в порядку списку майстрів у Налаштуваннях. */
function assignContractNumberIfNeeded(){
  if(calcState.type === 'Ремонт'){
    // NEW: для ремонту номер договору не генерується — його вже поставив
    // syncFormToState() з поля "Номер договору абонента", лишається тільки
    // скинути "знімок", що стосується автогенерації для підключень.
    calcState.contractNumberDate = '';
    calcState.contractNumberMastersKey = '';
    return;
  }
  if(calcState.type !== 'Підключення'){
    calcState.contractNumber = '';
    calcState.contractNumberDate = '';
    calcState.contractNumberMastersKey = '';
    return;
  }
  const currentMastersKey = (calcState.connectMasters||[]).map(m=>m.name).join('|');

  if(calcState.contractNumber){
    // Для заявок зі старих версій застосунку (де ще не зберігали "знімок"
    // дати/майстрів на момент призначення номера) знімка немає — довіряємо
    // наявному номеру й просто донаповнюємо знімок, без перерахунку.
    const hasSnapshot = !!calcState.contractNumberDate;
    const dateChanged = hasSnapshot && calcState.contractNumberDate !== calcState.date;
    const mastersChanged = hasSnapshot && calcState.contractNumberMastersKey !== currentMastersKey;
    if(!hasSnapshot || (!dateChanged && !mastersChanged)){
      calcState.contractNumberDate = calcState.date;
      calcState.contractNumberMastersKey = currentMastersKey;
      return;
    }
    // дата чи майстри дійсно змінились відносно того, з чим формували номер
    // раніше — перераховуємо нижче.
  }

  const dateDigits = String(calcState.date||'').replace(/\./g,'');
  if(!dateDigits) return;
  // NEW: раніше номер рахувався як "кількість підключень сьогодні + 1"
  // (tickets.filter(...).length + 1) — якщо одну з сьогоднішніх заявок
  // видалили (наприклад, помилково створена), НАСТУПНИЙ згенерований номер
  // міг ЗБІГТИСЯ з номером заявки, що й досі існує (кількість зменшилась,
  // а вже видані номери — ні). Тепер беремо НАЙБІЛЬШИЙ вже використаний
  // сьогодні порядковий номер (з тексту самого contractNumber) і додаємо 1 —
  // видалення заявок посередині дня більше не може призвести до дубля.
  const todayConnections = tickets.filter(t=>
    t.type === 'Підключення' &&
    t.date === calcState.date &&
    String(t.id) !== String(editingTicketId??'')
  );
  let maxSeq = 0;
  todayConnections.forEach(t=>{
    const m = String(t.contractNumber||'').match(/-(\d+)[A-Za-zА-Яа-яЇїІіЄєҐґ]*$/);
    if(m){ const n = Number(m[1]); if(n>maxSeq) maxSeq = n; }
  });
  const seq = maxSeq + 1;
  const selectedNames = new Set((calcState.connectMasters||[]).map(m=>m.name));
  const letters = (settings.masters||[])
    .filter(m=>selectedNames.has(m.name))
    .map(m=>m.letter)
    .join('');
  calcState.contractNumber = `${dateDigits}-${seq}${letters}`;
  calcState.contractNumberDate = calcState.date;
  calcState.contractNumberMastersKey = currentMastersKey;
}

function getCurrentTicketText(){
  if(ticketUsesRawEditor(calcState)){
    return readRawTicketText();
  }
  const isOther = calcState.type === 'Інше';
  assignContractNumberIfNeeded();
  const total = isOther ? 0 : computeTotal();
  const state={
    ...calcState,
    type:getEffectiveType(),
    preservedFee:typeof mtPreviousFee==='function'?mtPreviousFee():undefined,
    freeRepairCallThreshold:Number(settings.freeRepairCallThreshold)||0
  };
  // Formatter output must use the same effective fee as the live total. This
  // matters before the form has been saved, when baseCallFee can differ from
  // the last persisted callFee after an equipment/threshold change.
  state.callFee=effectiveTicketCallFee(state);
  return buildTicketContent(state, total);
}

function getEffectiveType(){
  const value=document.getElementById('f_type').value;
  return value==='Масова аварія'?'Інше':value;
}
function isOtherType(){
  return getEffectiveType() === 'Інше';
}
function toggleTypeOtherField(){
  const other = isOtherType();
  const isConnect = getEffectiveType() === 'Підключення';
  const isRepair = getEffectiveType() === 'Ремонт';
  const raw = ticketUsesRawEditor(calcState); // NEW: заявка відновлена з хмари — свій режим редагування
  const incident=globalThis.MTTicketIncident?.is(calcState);
  document.getElementById('otherNoteWrap').classList.toggle('hidden', !other||incident);
  document.getElementById('incidentWrap')?.classList.toggle('hidden', !incident);
  // NEW: вибір напарників тепер показуємо і для "Ремонт", не лише для
  // "Підключення" — але номер договору формується, як і раніше, лише для
  // підключень (див. assignContractNumberIfNeeded).
  document.getElementById('connectMasterWrap').classList.toggle('hidden', !(isConnect || isRepair) || raw);
  document.getElementById('connectMasterWrapLabel').innerHTML = isConnect
    ? 'Хто підключав <span style="font-size:11px; color:var(--text-faint); font-weight:400;">(для номера договору)</span>'
    : 'Напарники';
  // NEW: "(для договору)" при логіні/паролі актуально і для підключення
  // (новий договір), і для ремонту (номер вже існуючого договору абонента)
  { const sfx = document.getElementById('credCardDogovorSuffix'); if(sfx) sfx.style.display = (isConnect || isRepair) ? '' : 'none'; }
  // NEW: для ремонту абонент вже існує — номер договору не генерується, а
  // вводиться майстром вручну в окремому полі (див. syncFormToState/assignContractNumberIfNeeded)
  document.getElementById('contractManualWrap').classList.toggle('hidden', !isRepair || raw);
  document.getElementById('importedRawWrap').classList.toggle('hidden', !raw); // NEW
  document.getElementById('fullFormFields').classList.toggle('hidden', other);
  document.getElementById('fullFormBlocks').classList.toggle('hidden', other);
  document.getElementById('fullFormBlocksRest').classList.toggle('hidden', other);
  // NEW: обладнання/вартість/MAC для сирої заявки не мають сенсу — сума редагується вручну
  document.getElementById('calcMacCard').classList.toggle('hidden', other || raw);
  document.getElementById('calcPricingBlocks').classList.toggle('hidden', other || raw);
  document.getElementById('f_payment').required = !other && calcState.type !== 'Імпорт';
  if(typeof toolsNodeWorkEditorHint==='function')toolsNodeWorkEditorHint();
}
// NEW: підставляє ціну виклику/підключення за замовчуванням при зміні типу
// заявки — але тільки якщо майстер ще не ввів своє значення вручну.
// NEW: коли обрано тип роботи "Підключення"/"Ремонт" — одразу вмикає відповідний
// тег (щоб потім було зручно шукати заявки за тегом). Порівнюємо з calcState.type,
// який на момент події 'change' ще містить ПОПЕРЕДНЄ значення (синхронізується
// з форми лише при збереженні) — тож знімаємо старий тег типу й ставимо новий.
const TYPE_TAG_MAP = {'Підключення':'підключення', 'Ремонт':'ремонт'};
function applyDefaultTypeTag(){
  const newType = document.getElementById('f_type').value;
  const prevType = calcState.type;
  const newTag = TYPE_TAG_MAP[newType];
  const prevTag = TYPE_TAG_MAP[prevType];
  if(prevTag && prevTag!==newTag){
    const i = calcState.tags.indexOf(prevTag);
    if(i>-1) calcState.tags.splice(i,1);
  }
  if(newTag){
    if(!settings.tags.includes(newTag)){ settings.tags.push(newTag); saveSettings(); }
    if(!calcState.tags.includes(newTag)) calcState.tags.push(newTag);
  }
  calcState.type = newType;
  if(newType==='Підключення'&&prevType!==newType&&!mtHasEditingId()&&!calcState.cloudImported&&!calcState._voiceDirectoryOnly){
    const onu=(calcState.equipment||[]).find(isTicketOnuEquipment);if(onu)onu.checked=true;
  }
  if(prevType==='Підключення'&&newType!=='Підключення'&&!mtHasEditingId()&&!calcState.cloudImported&&!calcState._voiceDirectoryOnly){
    for(const e of calcState.equipment||[])if(isTicketOnuEquipment(e))e.checked=false;
  }
  renderEquipmentList();
  renderCalcTagChips();
}
function applyDefaultCallFee(){
  // У режимі редагування автопідстановка ціни вимкнена, але сам підсумок
  // однаково має одразу реагувати на зміну обладнання.
  if(ticketUsesRawEditor(calcState)){ computeTotal(); return; }
  const type = getEffectiveType();
  let baseFee;
  if(feeIsAutoDefault){
    // NEW (💰 Ціни): якщо для населеного пункту заявки задана індивідуальна
    // ціна — підставляємо саме її, інакше загальну. Автопідстановка працює
    // лише поки майстер не ввів суму вручну (feeIsAutoDefault).
    baseFee = pricingAutofillFor(type).callFee;
    calcState.baseCallFee=safeNonNegativeNumber(baseFee);
  }else{
    baseFee=ticketBaseCallFee(calcState);
  }
  const effectiveFee=effectiveTicketCallFee({
    ...calcState,
    type,
    baseCallFee:baseFee,
    preservedFee:typeof mtPreviousFee==='function'?mtPreviousFee():undefined,
    freeRepairCallThreshold:Number(settings.freeRepairCallThreshold)||0
  });
  calcState.callFee=effectiveFee;
  document.getElementById('f_callFee').value = effectiveFee;
  if(typeof mtRestoreNumberText==='function')mtRestoreNumberText();
  computeTotal();
}

// NEW: тариф за замовчуванням підставляється лише для типу "Підключення" —
// для ремонту та інших типів заявок тарифу бути не повинно.
function applyDefaultTariff(){
  if(!tariffIsAutoDefault || ticketUsesRawEditor(calcState)) return;
  // NEW (💰 Ціни): тариф теж враховує індивідуальну ціну населеного пункту.
  document.getElementById('f_tariff').value = pricingAutofillFor(getEffectiveType()).tariff;
  if(typeof mtRestoreNumberText==='function')mtRestoreNumberText();
  computeTotal();
}

/* NEW (💰 Ціни): місто у формі змінилось — переобчислюємо автопідставлені
   суми під ефективні ціни цього населеного пункту.

   Свого механізму тут немає навмисне: обидві функції нижче — ті самі, що
   вже працюють при зміні типу заявки, і вони мовчки виходять, якщо майстер
   уже ввів суму вручну (feeIsAutoDefault / tariffIsAutoDefault = false).
   Тому ручна ціна не затирається, а старі збережені заявки не чіпаються
   взагалі — ці функції пишуть лише в живу форму. */
function applyCityPricing(){
  applyDefaultCallFee();
  applyDefaultTariff();
}

/* NEW (💰 Ціни): суми для автопідстановки за поточним типом заявки й містом
   у формі. Місто з індивідуальною ціною дає свою суму, решта наслідують
   загальну. Якщо модуль цін недоступний (наприклад, старий кеш) —
   повертаємось до попередньої поведінки на загальних налаштуваннях. */
function pricingAutofillFor(type){
  const city = document.getElementById('f_city') ? document.getElementById('f_city').value : '';
  if(typeof MTPricingService !== 'undefined' && MTPricingService){
    return MTPricingService.autofillFor(settings, type, city);
  }
  if(type === 'Підключення') return {callFee:Number(settings.defaultConnectFee)||0, tariff:Number(settings.defaultTariff)||0};
  if(type === 'Ремонт') return {callFee:Number(settings.defaultRepairCallFee)||0, tariff:0};
  return {callFee:0, tariff:0};
}

// Voice suggestions are displayed in the normal editor and never write input values.
function mtRefreshVoiceAddressReview(){
  const review=document.getElementById('voiceDraftReview');
  if(!review)return;
  review.replaceChildren();
  if(!calcState._voiceDirectoryOnly){review.classList.add('hidden');return;}
  const fields={...calcState,_voiceAddressQueries:calcState._voiceAddressQueries};
  for(const key of ['city','street','house','apartment'])fields[key]=document.getElementById('f_'+key)?.value.trim()||'';
  const issue=globalThis.MTTicketVoice?.draftAddressIssue(fields)||'';
  const hints=[...new Set((calcState._voiceReview||[]).filter(x=>!['місто','вулиця'].includes(String(x).toLowerCase())))];
  if(issue){
    const button=document.createElement('button');
    button.type='button';button.className='btn btn-sm btn-ghost';
    button.textContent=issue==='city'?'Уточнити місто':'Уточнити вулицю';
    button.addEventListener('click',()=>{
      document.getElementById('f_'+issue)?.focus();renderAddressSuggestionMenu(issue);
    });
    review.append(button);
  }
  if(hints.length)review.append(document.createTextNode((issue?' ':'')+'Перевірте: '+hints.join(', ')+'.'));
  review.classList.toggle('hidden',!issue&&!hints.length);
}
function syncFormToState(){
  calcState.networkPointIds=typeof MTToolsCore!=='undefined'?MTToolsCore.networkPointIds(calcState.networkPointIds):(Array.isArray(calcState.networkPointIds)?calcState.networkPointIds:[]);
  calcState.type = getEffectiveType();
  calcState.otherNote = document.getElementById('f_otherNote').value.trim();
  // NEW: для ремонту номер договору абонента вводиться вручну (абонент вже
  // існує) — на відміну від підключення, де номер генерується автоматично
  // в assignContractNumberIfNeeded()
  if(calcState.type === 'Ремонт'){
    calcState.contractNumber = document.getElementById('f_contractManual').value.trim();
  }
  calcState.city = document.getElementById('f_city').value.trim();
  calcState.street = document.getElementById('f_street').value.trim();
  calcState.house = document.getElementById('f_house').value.trim();
  calcState.apartment = document.getElementById('f_apartment').value.trim();
  calcState.address = [
    [calcState.street, calcState.house].filter(Boolean).join(' '),
    calcState.apartment ? `кв. ${calcState.apartment}` : ''
  ].filter(Boolean).join(', ');
  calcState.clientName = document.getElementById('f_client').value.trim();
  calcState.phone = document.getElementById('f_phone').value.trim();
  const rawMac=document.getElementById('f_mac').value.trim();
  calcState.macAddress=mtFullMac(rawMac)||rawMac;
  calcState.signal = resolveOnuSignalInput(
    document.getElementById('f_signalPreset').value,
    document.getElementById('f_signalCustom').value
  );
  const cred = parseCredentials(document.getElementById('f_credRaw').value);
  calcState.login = cred.login;
  calcState.password = cred.password;
  calcState.date = document.getElementById('f_date').value.trim();
  calcState.time = document.getElementById('f_time').value.trim() || formatTime(new Date());
  if(!Object.prototype.hasOwnProperty.call(calcState,'baseCallFee')){
    calcState.baseCallFee=ticketNumberValue(document.getElementById('f_callFee').value);
  }
  calcState.callFee=effectiveTicketCallFee({
    ...calcState,
    type:calcState.type,
    preservedFee:typeof mtPreviousFee==='function'?mtPreviousFee():undefined,
    freeRepairCallThreshold:Number(settings.freeRepairCallThreshold)||0
  });
  calcState.tariff=ticketNumberValue(document.getElementById('f_tariff').value);
  calcState.payment = document.getElementById('f_payment').value;
  // NEW: для "Змішана" cashAmount/cardAmount і так вже актуальні — їх
  // рахує й одразу пише в calcState сам renderMixedPaymentItems() при
  // кожному тапі на 💵/💳, вручну тут рахувати нічого не треба. Для решти
  // способів оплати обнуляємо — щоб старі значення (з попереднього разу,
  // коли, наприклад, вибрали "Змішана", а потім передумали) не залишались
  // "мертвим вантажем" у заявці.
  if(calcState.payment !== 'Змішана'){
    calcState.cashAmount = 0;
    calcState.cardAmount = 0;
    calcState.itemPayments = {};
  }
  calcState.note = document.getElementById('f_note').value.trim();
  calcState.masterNote = document.getElementById('f_masterNote').value.trim();
  // NEW: для заявки, відновленої з хмари (cloudImported), контент і сума
  // редагуються напряму в полях f_rawContent/f_rawSum (не через звичайний
  // калькулятор) — раніше ця функція їх не читала, тож автозбереження
  // чернетки (яке викликає саме syncFormToState) записувало СТАРІ значення,
  // і правки в цих двох полях губились при випадковому закритті застосунку.
  if(ticketUsesRawEditor(calcState)){
    calcState.content = readRawTicketText();
    const value=document.getElementById('f_rawSum').value;
    calcState.sum=calcState.amountUnknown&&!String(value??'').trim()?null:ticketNumberValue(value);
  }
  if(globalThis.MTTicketIncident?.is(calcState)) mtSyncIncidentEditor();
  // geoLink вже синхронізується через setGeoLink
}

/* ---- Фото: зчитування + стиснення до ширини 800px ---- */

/* ---- Геолокація ---- */

function setGeoLink(link,coords=null,stamp=null){
  Object.assign(calcState,stamp||MTToolsCore.geoStamp(coords,null,'link'));
  calcState.geoLink = String(link||'');
  if(coords){calcState.geoLat=Number(coords.lat.toFixed(6));calcState.geoLng=Number(coords.lng.toFixed(6));}
  else{calcState.geoLat=null;calcState.geoLng=null;}
  formTouchedByUser = true; // NEW: модалка геолокації живе поза #calcForm, тож звичайний input/change-делегат її не бачить — без цього рядка чернетка з самою лише геолокацією (без інших полів) не зберігалась
  // Людиночитаний content перебудується з canonical coordinates під час
  // збереження заявки; тут змінюємо лише стан форми та його saved-state UI.
  renderGeoBadge();
}

/* Розпізнає координати з посилання Google Maps (формати @lat,lng / q=lat,lng / ll=lat,lng)
   або з простого тексту "lat,lng", введеного вручну */
/* Одна розумна кнопка 📍:
   - якщо HTTPS і GPS доступні — визначає координати автоматично
   - якщо GPS заблокований або файл відкрито локально — одразу показує модалку «вставити посилання» */
async function handleGeoBtn(){
  if(MTToolsCore.explicitCoordinates(calcState)){openTicketGeoPointPicker();return;}
  if(calcState.geoLink&&!await openConfirmModal({title:'Оновити геолокацію?',message:'Поточну геолокацію буде замінено новою.',confirmLabel:'Оновити'}))return;
  openGeoPasteModal();
}

/* Модалка ручного введення — відкривається автоматично при відмові GPS */
function openGeoPasteModal(headerMsg){
  openModal('📍 Додати геолокацію', `
    <div style="font-size:13px; color:var(--text-dim); margin-bottom:10px;">
      ${escapeHtml(headerMsg||'Оберіть точку на внутрішній карті або, за потреби, вставте старе посилання Google Maps.')}
    </div>
    <button type="button" class="btn btn-accent btn-block" id="openInternalMapBtn" style="margin-bottom:10px;">📍 На внутрішній карті</button>
    <button type="button" class="btn btn-block" id="openMapsAppBtn" style="margin-bottom:10px;">🗺️ Відкрити Google Maps</button>
    <div class="field"><label>Посилання або координати (50.4501, 30.5234)</label>
      <textarea id="geoPasteInput" placeholder="https://maps.app.goo.gl/... або 50.4501, 30.5234" style="min-height:60px;"></textarea>
    </div>
    <div id="geoPasteShortLinkStatus" class="tools-map-status hidden" role="status" style="margin-bottom:10px;"></div>
    <button type="button" class="btn btn-block hidden" id="geoPasteRefineBtn" style="margin-bottom:10px;">📍 Уточнити точку</button>
    <button type="button" class="btn btn-accent btn-block" id="geoPasteAddBtn">✅ Додати в заявку</button>
  `, {onOpen:()=>{
    document.getElementById('openInternalMapBtn').onclick = ()=> openTicketGeoPointPicker();
    document.getElementById('openMapsAppBtn').onclick = ()=> window.open('https://www.google.com/maps', '_blank');
    document.getElementById('geoPasteRefineBtn').onclick = ()=> openTicketGeoPointPicker();
    document.getElementById('geoPasteAddBtn').onclick = ()=>{
      const raw = document.getElementById('geoPasteInput').value.trim();
      if(!raw){ showToast('Встав посилання або координати'); return; }
      const result = prepareGeoInput(raw);
      setGeoLink(result.link,result.coords);
      if(result.needsPicker){
        const status = document.getElementById('geoPasteShortLinkStatus');
        status.textContent = 'Посилання збережено, але координати не визначено';
        status.classList.remove('hidden');
        document.getElementById('geoPasteRefineBtn').classList.remove('hidden');
        showToast('Посилання збережено, але координати не визначено');
        return;
      }
      closeModal();
      showToast('✅ Геолокацію збережено');
    };
  }});
}

/* NEW: редагування геолокації прямо з профілю абонента (навігатор адрес) —
   на відміну від калькулятора, тут немає власного calcState, тож посилання
   застосовується одразу до всіх заявок за цією адресою (ids), як і решта
   полів профілю. */
let mtProfileWriting=false;
async function mtCommitProfile(ids,edit){
  if(mtProfileWriting)return false;
  const selected=new Set(ids.map(String));
  const changes=[];
  mtProfileWriting=true;
  try{
    for(let i=0;i<tickets.length;i++){
      const original=tickets[i];
      if(!selected.has(String(original.id)))continue;
      const draft={...original};
      edit(draft);
      changes.push({i,original,draft});
    }
    if(!changes.length||changes.length!==selected.size)throw Error('PROFILE_CHANGED');
    for(const row of changes)tickets[row.i]=row.draft;
    if(!await saveTickets())throw Error('PROFILE_NOT_SAVED');
    return true;
  }catch(error){
    for(const row of changes){
      const i=tickets.indexOf(row.draft);
      if(i>=0)tickets[i]=row.original;
    }
    showToast('Запис не підтверджено. Перевірте місце та активну вкладку. Дані форми залишено.');
    return false;
  }finally{mtProfileWriting=false;}
}

function openAbonentGeoEditModal(ids, currentLink,returnTo=renderAddressNav){
  openModal(currentLink ? '✏️ Геолокація абонента' : '📍 Додати геолокацію', `
    <div style="font-size:13px; color:var(--text-dim); margin-bottom:10px;">
      Відкрий Google Maps → постав мітку → Поділитися → Копіювати посилання → встав нижче. Застосується до всіх заявок за цією адресою (${ids.length} шт.).
    </div>
    <button type="button" class="btn btn-block" id="abonentGeoOpenMapsBtn" style="margin-bottom:10px;">🗺️ Відкрити Google Maps</button>
    <div class="field"><label>Посилання або координати (50.4501, 30.5234)</label>
      <textarea id="abonentGeoPasteInput" placeholder="https://maps.app.goo.gl/... або 50.4501, 30.5234" style="min-height:60px;">${escapeHtml(currentLink||'')}</textarea>
    </div>
    <div id="abonentGeoShortLinkStatus" class="tools-map-status hidden" role="status" style="margin-bottom:10px;"></div>
    <button type="button" class="btn btn-block hidden" id="abonentGeoRefineBtn" style="margin-bottom:10px;">📍 Уточнити точку</button>
    <div class="row" style="gap:8px; margin-top:10px;">
      ${currentLink ? `<button type="button" class="btn btn-danger" id="abonentGeoClearBtn" style="flex:1;">🗑️ Прибрати</button>` : ''}
      <button type="button" class="btn btn-accent" id="abonentGeoSaveBtn" style="flex:2;">✅ Зберегти</button>
    </div>
  `, {onClose:returnTo,onBack:returnTo,onOpen: ()=>{
    document.getElementById('abonentGeoOpenMapsBtn').onclick = ()=> window.open('https://www.google.com/maps', '_blank');
    document.getElementById('abonentGeoRefineBtn').onclick = ()=> openAbonentMapPointPicker(ids,returnTo);
    const clearBtn = document.getElementById('abonentGeoClearBtn');
    if(clearBtn) clearBtn.onclick = async()=>{
      if(!await mtCommitProfile(ids,t=>{t.geoLink='';t.geoLat=null;t.geoLng=null;Object.assign(t,MTToolsCore.geoStamp(null));}))return;
      showToast('Геолокацію прибрано');
      returnTo();
    };
    document.getElementById('abonentGeoSaveBtn').onclick = async()=>{
      const raw = document.getElementById('abonentGeoPasteInput').value.trim();
      if(!raw){ showToast('Встав посилання або координати'); return; }
      const result = prepareGeoInput(raw);
      const stamp=MTToolsCore.geoStamp(result.coords,null,'link');
      if(!await mtCommitProfile(ids,t=>{
        t.geoLink=result.link;
        Object.assign(t,stamp);
        t.geoLat=result.coords?Number(result.coords.lat.toFixed(6)):null;
        t.geoLng=result.coords?Number(result.coords.lng.toFixed(6)):null;
      }))return;
      if(result.needsPicker){
        const status = document.getElementById('abonentGeoShortLinkStatus');
        status.textContent = 'Посилання збережено, але координати не визначено';
        status.classList.remove('hidden');
        document.getElementById('abonentGeoRefineBtn').classList.remove('hidden');
        showToast('Посилання збережено, але координати не визначено');
        return;
      }
      showToast('✅ Геолокацію збережено');
      returnTo();
    };
  }});
}

/* NEW: редагування примітки про абонента прямо з профілю — окремо від
   повного "Редагувати абонента", щоб не заходити всередину заради одного
   поля. Так само застосовується одразу до всіх заявок за цією адресою. */
function openAbonentNoteEditModal(ids, currentNote,returnTo=renderAddressNav){
  openModal(currentNote ? '✏️ Примітка про абонента' : '📝 Додати примітку', `
    <div class="field"><textarea id="abonentNoteEditInput" placeholder="Наприклад: землячка з Кураховки" style="min-height:100px;">${escapeHtml(currentNote||'')}</textarea></div>
    <div class="row" style="gap:8px; margin-top:10px;">
      ${currentNote ? `<button type="button" class="btn btn-danger" id="abonentNoteClearBtn" style="flex:1;">🗑️ Прибрати</button>` : ''}
      <button type="button" class="btn btn-accent" id="abonentNoteSaveBtn" style="flex:2;">✅ Зберегти</button>
    </div>
  `, {onClose:returnTo,onBack:returnTo,onOpen: ()=>{
    const clearBtn = document.getElementById('abonentNoteClearBtn');
    if(clearBtn) clearBtn.onclick = async()=>{
      if(!await mtCommitProfile(ids,t=>{t.abonentNote='';}))return;
      showToast('Примітку прибрано');
      returnTo();
    };
    document.getElementById('abonentNoteSaveBtn').onclick = async()=>{
      const val = document.getElementById('abonentNoteEditInput').value.trim();
      if(!await mtCommitProfile(ids,t=>{t.abonentNote=val;}))return;
      showToast('✅ Примітку збережено');
      returnTo();
    };
  }});
}

/* ---- Копіювати текст / Поділитись фото ---- */
function setTicketPaymentError(show){
  const field=document.getElementById('f_payment');
  const error=document.getElementById('ticketPaymentError');
  if(!field||!error)return;
  error.hidden=!show;
  if(show){
    field.setAttribute('aria-invalid','true');
    field.setAttribute('aria-describedby',error.id);
    field.focus();
  }else{
    field.removeAttribute('aria-invalid');
    field.removeAttribute('aria-describedby');
  }
}

async function mtCheckMacBeforeSave(){
  const previous=editingTicketId==null?null:tickets.find(t=>String(t.id)===String(editingTicketId));
  const raw=String(calcState.macAddress||'').trim(),mac=mtFullMac(raw);
  if(raw&&!mac&&raw!==previous?.macAddress){
    showToast('Перевірте MAC. Потрібні 12 шістнадцяткових символів.');return false;
  }
  const uses=mtMacUses(tickets,mac,editingTicketId);
  if(uses.length){
    const history=uses.map(u=>[u.date,u.time,[u.city,u.address].filter(Boolean).join(', '),u.type].filter(Boolean).join(' · ')).join('\n');
    if(!await openConfirmModal({title:'Цю ONU вже використовували',message:'MAC '+mac+'\n'+history+'\nПідтвердити повторне використання?',confirmLabel:'Так, зберегти'}))return false;
  }
  if(previous){
    const old=mtMacEntry(previous);
    const history=Array.isArray(previous.macHistory)?previous.macHistory.slice():[];
    if(old.macAddress && old.macAddress!==mac && (previous.macAddress||mac))history.push(old);
    if(history.length||calcState.macHistory)calcState.macHistory=history;
  }
  return true;
}
function mtEditingTargetPresent(){
  if(!mtHasEditingId())return true;
  if(tickets.filter(t=>String(t.id)===String(editingTicketId)).length===1)return true;
  saveDraftToLocalStorage();
  showToast('Не вдалося однозначно знайти заявку. Форму залишено. Перевірте кошик і список.');
  return false;
}
async function saveTicketFromForm(e){
  e.preventDefault();
  // NEW: захист від подвійного тапу — на телефоні під час мережевої затримки
  // легко тапнути "Зберегти" двічі поспіль, і без цього обидва виклики
  // проходили валідацію й створювали дві майже однакові заявки. Кнопку
  // блокуємо одразу і гарантовано розблоковуємо в finally, незалежно від
  // того, яким шляхом (успіх, скасування, помилка) функція завершиться.
  const saveBtn = document.getElementById('saveTicketBtn');
  if(saveBtn.disabled) return;
  saveBtn.disabled = true;
  const saveBtnOriginalText = saveBtn.textContent;
  const savingSession=typeof formSessionId==='undefined'?null:formSessionId;
  saveBtn.textContent = '⏳ Збереження...';
  try{
  if(typeof mtWaitPhotos==='function'&&!await mtWaitPhotos())return;
  const invalidNumbers=mtInvalidTicketNumbers();
  if(invalidNumbers.length){
    for(let parent=invalidNumbers[0].parentElement;parent;parent=parent.parentElement)if(parent.tagName==='DETAILS')parent.open=true;
    invalidNumbers[0].focus();showToast('Перевірте виділені числа: допустимі невід’ємні значення, кількість більша за 0, можна дробову.');return;
  }
  syncFormToState();
  if(!editingTicketId&&calcState.geoSource==='house'&&typeof mtHomeGeoPrefill==='function'){
    Object.assign(calcState,mtHomeGeoPrefill(calcState)||{geoLink:'',geoLat:null,geoLng:null,geoSource:null,geoRecordedAt:null,geoAccuracy:null});
    renderGeoBadge();
  }
  if(typeof parseDateStrict==='function'){
    const date=parseDateStrict(calcState.date);
    if(!Number.isFinite(date.getTime())){showToast('Оберіть дійсну дату заявки');document.getElementById('f_dateNative')?.focus();return;}
    calcState.date=formatDate(date);
  }
  if(!mtEditingTargetPresent())return;
  if(globalThis.MTTicketIncident?.is(calcState)){
    const a=calcState.massIncident;
    if(Object.values(calcState._incidentPending||{}).some(Boolean)){showToast('Додайте або скасуйте незавершену адресу.');return;}
    if(!a.city||!a.rows.length){showToast('Вкажіть населений пункт і додайте хоча б одну адресу.');return;}
    const canonicalCity=MTTicketIncident.canonicalAddress(settings,'city','',a.city);
    const previousCity=mtHasEditingId()?tickets.find(t=>String(t.id)===String(editingTicketId))?.massIncident?.city:'';
    if(!canonicalCity&&a.city!==previousCity){showToast('Оберіть населений пункт з довідника.');document.getElementById('incidentCity').focus();return;}
    if(canonicalCity){a.city=canonicalCity;document.getElementById('incidentCity').value=canonicalCity;calcState.otherNote=MTTicketIncident.note(a);}
    if(calcState.otherNote.length>MTTicketIncident.MAX_NOTE){showToast('Опис завеликий для звіту. Скоротіть текст.');return;}
    delete calcState._incidentPending;
  }
  const originalGeo=mtHasEditingId()?tickets.find(t=>String(t.id)===String(editingTicketId)):null;
  if(originalGeo&&['city','street','house','apartment'].some(k=>String(originalGeo[k]||'')!==String(calcState[k]||''))&&
     (calcState.geoLink||calcState.geoLat!=null)&&['geoLink','geoLat','geoLng'].every(k=>originalGeo[k]===calcState[k])){
    if(!await openConfirmModal({title:'Адреса змінилася',message:'Залишити попередні координати? Якщо це інше місце, поверніться до форми й уточніть або приберіть точку.',confirmLabel:'Залишити точку'}))return;
  }
  if(!await reconcileImportedTicketAmount())return;
  if(calcState._voiceDirectoryOnly&&!['Підключення','Ремонт','Інше'].includes(calcState.type)){
    showToast('Оберіть тип роботи.');document.getElementById('f_type').focus();return;
  }
  if(calcState._voiceDirectoryOnly&&!((await mtLoadTicketVoice().catch(()=>null))?.validateDraftAddress(calcState))){

    showToast('У голосовій заявці оберіть відомі місто й вулицю або залиште адресу порожньою.');
    return;
  }
  if(!await mtCheckMacBeforeSave())return;
  // прибираємо порожні рядки додаткових робіт (незаповнений рядок за
  // замовчуванням не повинен потрапляти у збережену заявку)
  calcState.additionalWork = (calcState.additionalWork||[]).filter(w => w.desc || w.sum);
  // NEW: автопрописка міста та вулиці — якщо введеного немає в довідниках,
  // додаємо автоматично (без походу в Налаштування), за зразком автопрописки
  // імен напарників у теги вище (calcMasterChips click-хендлер)
  if(!calcState._voiceDirectoryOnly && !globalThis.MTTicketIncident?.is(calcState) && calcState.city&&typeof MTAddressBook!=='undefined'){
    mtAddressBookRemember(calcState.city,calcState.street);renderCityDatalist();
  }else if(!calcState._voiceDirectoryOnly && !globalThis.MTTicketIncident?.is(calcState) && calcState.city){
    if(!settings.cities) settings.cities = [];
    if(!settings.cities.includes(calcState.city)){
      settings.cities.push(calcState.city);
      saveSettings();
      renderCityDatalist();
    }
    if(calcState.street){
      if(!settings.streets) settings.streets = {};
      if(!settings.streets[calcState.city]) settings.streets[calcState.city] = [];
      if(!settings.streets[calcState.city].includes(calcState.street)){
        settings.streets[calcState.city].push(calcState.street);
        saveSettings();
      }
    }
  }
  /* Stage 2B: аддитивна прив'язка заявки до довідника — лише cityId/streetId і
     лише за однозначного збігу. Історичні city/street/house/apartment та id
     заявки не змінюються; неоднозначний чи невідомий адрес лишається без ID. */
  if(!calcState._voiceDirectoryOnly && typeof mtTicketAddressApply==='function'){
    // Збережена версія заявки — базова лінія: незмінна адреса зберігає пару id,
    // змінена — переобчислюється (чужі/неповні id при цьому знімаються).
    const previousTicket=mtHasEditingId()?tickets.find(t=>String(t.id)===String(editingTicketId))||null:null;
    mtTicketAddressApply(calcState,previousTicket);
  }
  if(!calcState.type){ showToast('Оберіть тип роботи'); return; }
  const isOther = calcState.type === 'Інше';
  const isRaw = ticketUsesRawEditor(calcState); // NEW
  const originalMoney=typeof mtOriginalFinance==='function'?mtOriginalFinance():null;
  const preservedMoney=originalMoney&&!isRaw&&mtUnchangedMoney();
  if(isRaw){
    if(document.getElementById('f_rawSum').value?.trim()===''){showToast('Вкажіть відому суму або скасуйте зміни');return;}
    if(typeof mtImportAmount==='function'&&mtImportAmount(calcState.content)===null&&
       (calcState.content!==originalMoney?.content||calcState.sum!==originalMoney?.sum)){
      showToast('Уточніть суперечливі суми в тексті');return;
    }
    if(calcState.payment==='Безкоштовно'&&calcState.sum!==0){showToast('Для безкоштовної роботи підтвердьте суму 0');return;}
    if(calcState.payment==='Змішана'){
      if(originalMoney?.payment!=='Змішана'||originalMoney.cashAmount==null||originalMoney.cardAmount==null||
        mtCents(originalMoney.cashAmount)+mtCents(originalMoney.cardAmount)!==mtCents(calcState.sum)){
        showToast('Немає підтвердженого розподілу змішаної оплати. Зміни не записано');return;
      }
      calcState.cashAmount=originalMoney.cashAmount;calcState.cardAmount=originalMoney.cardAmount;
    }
  }

  if(isRaw){
    // NEW: заявка відновлена з хмари — структурних полів калькулятора в ній
    // немає, тож перезбирати текст не можна (втратимо оригінальний опис).
    // Берем текст і суму напряму з полів редагування.
    if(calcState.type !== 'Імпорт' && !calcState.payment){ setTicketPaymentError(true); return; }
    // syncFormToState already read the text and amount from the raw editor.
  } else {
    if(isOther && !calcState.otherNote){ showToast('Введіть текст нотатки'); return; }
    if(!isOther && !calcState.payment){ setTicketPaymentError(true); return; }
    assignContractNumberIfNeeded();
    const total = isOther ? 0 : computeTotal();
    if(!Number.isFinite(total)||total>1e8){showToast('Сума поза допустимими межами');return;}
    if(!preservedMoney&&!isOther&&((calcState.cables||[]).some(c=>c.meters>0&&c.pricePerMeter==null)||
      [...calcState.equipment,...calcState.presetWorks].some(e=>e.checked&&e.price==null))){
      showToast('Підтвердьте невідомі ціни перед перерахунком');return;
    }
    if(calcState.payment==='Змішана'&&mtCents(calcState.cashAmount)+mtCents(calcState.cardAmount)!==mtCents(total)){
      showToast('Перевірте розподіл оплати');return;
    }
    calcState.callFee = effectiveTicketCallFee({
      ...calcState,
      type:getEffectiveType(),
      preservedFee:typeof mtPreviousFee==='function'?mtPreviousFee():undefined,
    freeRepairCallThreshold:Number(settings.freeRepairCallThreshold)||0
    });
    calcState.sum = total;
    calcState.content = buildTicketContent(calcState, total);
  }

  // NEW: у саму заявку записуємо лише вибрані позиції каталогу (checked /
  // meters>0), а не весь каталог обладнання/кабелів/робіт із checked:false —
  // це і є той рефакторинг, що прибирає роздування об'єкта заявки. Форма й
  // далі повністю розгортає каталог при відкритті (loadTicketIntoForm /
  // blankCalcState) — тут лише те, що потрапляє у збережений об'єкт.
  calcState.additionalWork=(calcState.additionalWork||[]).map(w=>({...w,sum:safeNonNegativeNumber(w.sum)}));
  calcState.equipment=(calcState.equipment||[]).filter(e=>e.checked).map(e=>({
    id:e.id,label:e.label,price:safeNonNegativeNumber(e.price),
    ...(e.priceBasis?{priceBasis:e.priceBasis}:{}),
    ...(e.qty!=null?{qty:e.qty}:{}),
    ...(e.consumption_qty!=null?{consumption_qty:e.consumption_qty}:{})
  }));
  calcState.cables=(calcState.cables||[]).filter(c=>safeNonNegativeNumber(c.meters)>0).map(c=>({id:c.id,label:c.label,meters:safeNonNegativeNumber(c.meters),pricePerMeter:safeNonNegativeNumber(c.pricePerMeter)}));
  calcState.presetWorks=(calcState.presetWorks||[]).filter(w=>w.checked).map(w=>({id:w.id,label:w.label,price:safeNonNegativeNumber(w.price),qty:safeWorkQuantity(w.qty)}));

  if(preservedMoney||isRaw&&originalMoney){
    // Do not serialize catalog defaults into a historical record.
    for(const key of ['equipment','cables','presetWorks','baseCallFee','callFee','tariff',...(isRaw?['additionalWork']:[])]){
      if(Object.hasOwn(originalMoney,key))calcState[key]=structuredClone(originalMoney[key]);
      else delete calcState[key];
    }
    if(preservedMoney)calcState.sum=originalMoney.sum;
    if(isRaw&&calcState.payment!=='Змішана'&&originalMoney.payment!==calcState.payment){
      delete calcState.cashAmount;delete calcState.cardAmount;delete calcState.itemPayments;
    }
    if(isRaw)delete calcState.amountUnknown;
  }
  // NEW: до 3 фото на заявку — кожне НОВЕ (сире, ще не idb:...) переносимо
  // в IndexedDB, а всі старі фото цієї заявки, яких більше нема в новому
  // списку (видалені чи замінені майстром), приберемо з IndexedDB, щоб не
  // копичити "сирітські" записи.
  if(!calcState.photos) calcState.photos = [];
  const prevPhotoKeys = [];
  if(mtHasEditingId()){
    const prev = tickets.find(t=>String(t.id)===String(editingTicketId)); // NEW: String() — id з хмари приходить рядком, а локально створений може бути числом
    if(prev){
      if(prev.photos && prev.photos.length) prevPhotoKeys.push(...prev.photos);
      else if(prev.photo) prevPhotoKeys.push(prev.photo);
    }
  }
  const newPhotoKeys = [];
  for(const p of calcState.photos){
    if(p && !String(p).startsWith('idb:')){
      const key = await storePhoto(p);
      if(!key) return;
      newPhotoKeys.push(key);
    }
    else if(p) newPhotoKeys.push(p);
  }
  calcState.photos = newPhotoKeys;
  calcState.photo = newPhotoKeys[0] || null; // NEW: перше фото дублюється у старе поле — для коду, який ще читає лише його
  // Retain old bytes until the primary ticket write commits.


  // Захист від дублів: якщо за останні 3 години вже є заявка з такою ж
  // адресою (і вона не та, що зараз редагується) — попереджаємо.
  if(!mtHasEditingId() && calcState.address){
    const nowMs = Date.now();
    const similar = tickets.find(t=>MTTicketTime.isRecentDuplicateCandidate(t,{city:calcState.city,address:calcState.address,now:nowMs,windowMs:3*60*60*1000}));
    if(similar && !await openConfirmModal({title:'Знайдено схожу заявку',message:`${similar.date} ${similar.time}, ${similar.city||''} ${similar.address}. Зберегти ще одну?`,confirmLabel:'Зберегти'})){
      // The form still owns every attachment.
      return;
    }
  }

  if(savingSession!==null&&savingSession!==formSessionId)return;
  if(typeof mtCurrentPhotos==='function'&&(mtCurrentPhotos().pending.size||mtCurrentPhotos().errors)){
    showToast('Перевірте вкладення й повторіть збереження');return;
  }
  if(globalThis.MTCableMeter&&settings.cableMeterHistory?.length){
    const sourceIds=new Set(settings.cableMeterHistory.map(r=>r?.id));
    const ids=new Set(MTCableMeter.records(calcState).map(r=>r.id).filter(id=>sourceIds.has(id)));
    if(ids.size&&[...tickets,...deletedTickets].some(t=>String(t.id)!==String(editingTicketId)&&MTCableMeter.records(t).some(r=>ids.has(r.id)))){
      showToast('Замір уже прив’язано. Видаліть повторний замір із форми.');return;
    }
  }
  let savedTicketRef = null; // NEW: посилання на щойно збережений об'єкт у tickets — для бекапу в Telegram нижче
  let successMessage = '';
  if(mtHasEditingId()){
    // Зберігаємо ID до виходу з форми. Після збереження resetCalcForm()
    // обнуляє editingTicketId, а відповідь синхронізації приходить уже у фоні.
    // Без окремої копії callback не знаходив оновлену заявку, лишав її у
    // черзі та міг повторно відправляти оновлення при наступній синхронізації.
    if(!mtEditingTargetPresent())return;
    const updatedTicketId = editingTicketId;
    calcState.id = updatedTicketId;
    const idx = tickets.findIndex(t=>String(t.id)===String(updatedTicketId)); // NEW: String() — те саме застереження, що й вище з фото
    if(idx>-1) tickets[idx] = JSON.parse(JSON.stringify(calcState));
    if(idx>-1) savedTicketRef = tickets[idx];
    successMessage = 'Заявку оновлено';
  } else {
    const createdAtMs=Date.now();calcState.createdAtMs=createdAtMs;calcState.createdAt=new Date(createdAtMs).toISOString();
    // UUID identifies the ticket; creation/order time is stored separately above.
    const order=typeof naryadPendingCompletionId!=='undefined'&&naryadPendingCompletionId!=null?mtOrder(naryadPendingCompletionId):null;
    const nextId=order?.pendingTicketId||MTSyncEngineRuntime.uuid();
    if(typeof naryadPendingCompletionId!=='undefined'&&naryadPendingCompletionId!=null&&
      (tickets.some(t=>t.id===nextId)||!mtReserveOrder(naryadPendingCompletionId,nextId))){
      showToast('Перевірте наряд і місце у сховищі. Заявку не створено.');return;
    }
    calcState.id = nextId;
    const newTicket = JSON.parse(JSON.stringify(calcState));
    delete newTicket._voiceDirectoryOnly;
    delete newTicket._voiceReview;
    delete newTicket._voiceAddressSelection;
    delete newTicket._voiceStreetNeedsPick;
    delete newTicket._voiceAddressQueries;
    tickets.push(newTicket);
    savedTicketRef = tickets.find(t=>t.id===newTicket.id);
    // Якщо локальне сховище тимчасово недоступне, повторне натискання має
    // дописувати ту саму заявку, а не створювати дублікат з новим id.
    editingTicketId = newTicket.id;
    successMessage = 'Заявку збережено';
  }
  const delivery={};
  if(savedTicketRef&&typeof settings!=='undefined'&&settings.tgBotToken?.trim()&&settings.tgBackupChatId?.trim()&&!savedTicketRef.tgBackupAmbiguous)
    savedTicketRef.tgBackupPending=true;
  let localSaved = false;
  try{
    // Чекаємо лише durable local path: sync-journal + IndexedDB або аварійний
    // localStorage fallback. Google flush запускається recordDiff у фоні.
    localSaved = await saveTickets(savedTicketRef?.id,delivery);
  }catch(e){
    console.error('Local ticket persistence failed');
  }
  if(!localSaved){
    showToast('⚠️ Заявку не вдалося надійно зберегти. Форма й чернетка залишені — спробуйте ще раз.');
    document.getElementById('saveTicketBtn').textContent = mtHasEditingId() ? 'Оновити заявку' : saveBtnOriginalText;
    return;
  }
  if(savingSession!==null&&savingSession!==formSessionId)return;
  showToast(successMessage);
  if(savedTicketRef && naryadPendingCompletionId!=null){
    if(!mtFinishOrder(naryadPendingCompletionId,savedTicketRef.id))showToast('Заявку записано. Статус наряду буде відновлено при запуску.');
    naryadPendingCompletionId=null;
    updateNaryadQueueBtn();
  }

  // Clear both drafts after durable save, before waiting on the report queue.
  if(delivery.bound&&formTouchedByUser&&draftSaveIntent===null){
    saveDraftToLocalStorage();
    showToast('Заявку записано. Нові правки залишилися у формі.');
    return;
  }
  const cleared=await clearDraft();
  if(cleared===false)showToast('Заявку записано, але чернетку не видалено. Не зберігайте її повторно.');
  if(typeof toolsClearCalculatorDraft==='function')toolsClearCalculatorDraft();
  if(prevPhotoKeys.length && typeof deleteUnreferencedTicketPhotos==='function' &&
      typeof loadPendingTicketsFallback==='function' && !loadPendingTicketsFallback()){
    const owners=typeof toolsPhotoOwnerRecords==='function'?toolsPhotoOwnerRecords():[];
    await deleteUnreferencedTicketPhotos([{photos:prevPhotoKeys}],deletedTickets.concat(owners));
  }
  // Independent report outbox starts only AFTER durable local persistence.
  // Its own bounded failures must never block the form or legacy sync.
  if(savedTicketRef){
    // Explicit dispatcher enqueue call with safe telemetry (v91.92): a missing
    // report module is a first-class diagnostic, never a silent no-op. Local
    // save and legacy scriptUrl sync above are already complete at this point.
    try{
      globalThis.MTDispatcherTelemetry?.record?.('ticket_saved',{module_present:!!globalThis.MTDispatcherReport});
      globalThis.MTDispatcherTelemetry?.record?.('enqueue_attempt',{module_present:!!globalThis.MTDispatcherReport,connected:false,verified:false});
      if(delivery.notice!==undefined){
        if(delivery.notice)showToast('Заявка збережена локально. '+delivery.notice);
      }else if(!globalThis.MTDispatcherReport){
        globalThis.MTDispatcherTelemetry?.record?.('enqueue_result',{code:'REPORT_MODULE_UNAVAILABLE',module_present:false});
      }else if(typeof globalThis.MTDispatcherReport.submit==='function'){
        const report=globalThis.MTDispatcherReport;
        const notice=report.queueNotice(await report.submit(savedTicketRef.id,'upsert'));
        if(notice)showToast('Заявка збережена локально. '+notice);
      }else if(typeof globalThis.MTDispatcherReport.enqueueUpsert==='function'){
        if(globalThis.MTDispatcherReport.enqueueUpsert(savedTicketRef)===false){
          const code=globalThis.MTDispatcherReport.status?.().lastError;
          const reason=code==='REPORT_CAPACITY'?'Черга Таблиці Д заповнена (10 000 операцій).':
            code==='LOCAL_QUEUE_UNAVAILABLE'?'Локальне сховище не записало зміну до черги Таблиці Д.':
            'Запис у чергу Таблиці Д не підтверджено.';
          showToast('Заявка збережена локально. '+reason);
        }
      }else{
        globalThis.MTDispatcherTelemetry?.record?.('enqueue_result',{code:'REPORT_MODULE_UNAVAILABLE',module_present:false});
      }
    }catch(dispatcherError){
      // Same contract as before: the dispatcher layer can never reject a save.
      try{globalThis.MTDispatcherTelemetry?.record?.('enqueue_result',{code:'REPORT_QUEUE_ERROR',module_present:true});}catch(_){}
    }
    // Auto-send (v91.95): inside the save gesture the dispatcher layer itself
    // restores the Таблиця Д channel and sends — no Settings visit required.
    try{const ensure=globalThis.MTDispatcherReport&&globalThis.MTDispatcherReport.ensureChannel;if(typeof ensure==='function'){const p=ensure();if(p&&typeof p.catch==='function')p.catch(()=>{});}}catch(_){/* auto-resume must never break a save */}
  }
  if(savedTicketRef) backupTicketToTelegram(savedTicketRef,{pendingOnly:savedTicketRef.tgBackupPending===true}); // NEW: фонова резервна копія тексту/фото в Telegram (не блокує збереження)

  currentTicketDate = calcState.date;
  resetCalcForm();
  const listReturn=typeof appNavigationPeek==='function'?appNavigationPeek():null;
  appNavigationDrop('ticket-editor');
  if(listReturn?.key==='ticket-editor'&&listReturn.state?.date===currentTicketDate&&Array.isArray(listReturn.state.tags)){
    listReturn.restore(listReturn.state);return;
  }
  returnAfterTicketEdit();
  renderTicketsScreen();
  }finally{
    draftSaveIntent=null;
    saveBtn.disabled = false;
    saveBtn.textContent = saveBtnOriginalText;
  }
}

/* UI for the opt-in incident editor. Existing tickets are read-only links. */
// An incident can be discarded by changing type only when it is a new,
// genuinely empty draft. Read the live controls too: the draft autosave is
// debounced, so a just-entered address or cause might not be in calcState yet.
// Offer the fourth type for new, ordinary drafts too. A saved subscriber
// ticket has its own history, money and synchronization identity: never
// convert it into a group incident in place.
function mtCanOfferIncidentType(){
  return !mtHasEditingId()&&(calcState.id==null||calcState.id==='')&&!ticketUsesRawEditor(calcState)&&
    !calcState._voiceDirectoryOnly&&['Підключення','Ремонт','Інше'].includes(calcState.type);
}
function mtCanEnterIncident(){
  if(!mtCanOfferIncidentType()||naryadPendingCompletionId)return false;
  const incompatible=['f_client','f_phone','f_mac','f_signalPreset','f_signalCustom','f_credRaw','f_contractManual',
    'f_note','f_masterNote','f_otherNote','f_payment'];
  if(incompatible.some(id=>String(document.getElementById(id)?.value||'').trim()))return false;
  if(calcState.clientName||calcState.phone||calcState.login||calcState.password||calcState.contractNumber||
    calcState.abonentNote||calcState.extraPhones?.length||calcState.content||calcState.sum||calcState.note||calcState.masterNote||
    calcState.photo||calcState.photos?.length||calcState.tgPhotoFileId||calcState.tgPhotoFileIds?.length||
    calcState.networkPointIds?.length||calcState.diagnosticHistory?.length||calcState.macAddress||calcState.signal||
    calcState.presetWorks?.some(w=>w.checked)||calcState.cables?.some(c=>Number(c.meters)>0)||
    calcState.additionalWork?.some(w=>w.desc||w.sum)||globalThis.MTCableMeter?.records(calcState).length||
    globalThis.MTCableMeter?.pendingRecords(calcState).length||mtInvalidTicketNumbers().length)return false;
  // The connection form preselects one catalog ONU; this is a default, not
  // a paid item entered by the user. Never discard changed price/quantity.
  const catalog=getEquipmentConfig();
  if((calcState.equipment||[]).some(e=>e.checked&&!(calcState.type==='Підключення'&&isTicketOnuEquipment(e)&&
    Number(e.qty??1)===1&&Number(e.consumption_qty??1)===1&&catalog.some(c=>c.id===e.id&&Number(c.price)===Number(e.price)))))return false;
  if((!feeIsAutoDefault&&Number(calcState.baseCallFee||calcState.callFee))||(!tariffIsAutoDefault&&Number(document.getElementById('f_tariff').value)))return false;
  return true;
}
function mtEnterIncidentFromOrdinary(){
  const field=document.getElementById('f_type');
  if(!mtCanEnterIncident()){
    field.value=calcState.type;
    showToast('Масова аварія доступна для нової заявки без даних абонента, робіт чи оплати.');
    return false;
  }
  const value=id=>document.getElementById(id).value.trim();
  const city=value('f_city'),pending={street:value('f_street'),house:value('f_house'),apartment:value('f_apartment')};
  if(city.length>100||pending.street.length>100||pending.house.length>25||pending.apartment.length>25){
    field.value=calcState.type;showToast('Адреса задовга для масової аварії. Скоротіть її.');return false;
  }
  // Keep the same editor session, date, photos/geo ownership and draft.
  // The regular address becomes a visible pending first row, not a duplicate
  // subscriber or silently discarded address.
  field.value='Інше';
  applyDefaultTypeTag();
  calcState.massIncident={...MTTicketIncident.empty(),city};
  calcState._incidentPending=pending;
  for(const id of ['f_city','f_street','f_house','f_apartment'])document.getElementById(id).value='';
  calcState.city=calcState.street=calcState.house=calcState.apartment=calcState.address='';
  delete calcState.cityId;delete calcState.streetId;
  field.value='Масова аварія';
  mtFillIncidentEditor();
  toggleTypeOtherField();updateCallFeeLabel();
  feeIsAutoDefault=true;tariffIsAutoDefault=true;
  applyDefaultCallFee();applyDefaultTariff();
  formTouchedByUser=true;
  saveDraftToLocalStorage();
  mtRefreshIncidentTypeLock();
  return false; // handled; do not run the ordinary-type handler again
}
function mtCanSwitchEmptyIncident(){
  if(!globalThis.MTTicketIncident?.is(calcState)||mtHasEditingId()||(calcState.id!=null&&calcState.id!=='')||calcState.cloudImported||naryadPendingCompletionId)return false;
  if(calcState.massIncident.rows.length||calcState.photo||calcState.photos?.length||calcState.tgPhotoFileId||calcState.tgPhotoFileIds?.length)return false;
  const fields=['incidentCity','incidentCause','incidentWork','incidentStreet','incidentHouse','incidentFlat',
    'f_city','f_street','f_house','f_apartment','f_client','f_phone','f_mac','f_signalPreset','f_signalCustom','f_credRaw','f_contractManual','f_note','f_masterNote','f_payment'];
  if(fields.some(id=>String(document.getElementById(id)?.value||'').trim()))return false;
  // Hidden fields can contain a prefilled/recovered draft, rather than a
  // brand-new incident. Protect that information as well.
  if(calcState.networkPointIds?.length||calcState.diagnosticHistory?.length||
    calcState.abonentNote||calcState.extraPhones?.length||calcState.content||calcState.sum||calcState.masterNote||calcState.note||
    calcState.equipment?.some(e=>e.checked)||calcState.presetWorks?.some(w=>w.checked)||
    calcState.cables?.some(c=>Number(c.meters)>0)||calcState.additionalWork?.some(w=>w.desc||w.sum)||
    globalThis.MTCableMeter?.records(calcState).length||globalThis.MTCableMeter?.pendingRecords(calcState).length)return false;
  const note=String(document.getElementById('f_otherNote')?.value||'').trim();
  return !note||note===MTTicketIncident.note(MTTicketIncident.empty());
}
function mtRefreshIncidentTypeLock(){
  if(!globalThis.MTTicketIncident?.is(calcState))return;
  const field=document.getElementById('f_type');
  if(field)field.disabled=!mtCanSwitchEmptyIncident();
}
function mtHandleIncidentTypeChange(){
  const field=document.getElementById('f_type'),next=field.value;
  if(!globalThis.MTTicketIncident?.is(calcState))return next==='Масова аварія'?mtEnterIncidentFromOrdinary():true;
  if(next==='Масова аварія')return false;
  if(!['Підключення','Ремонт','Інше'].includes(next)||!mtCanSwitchEmptyIncident()){
    field.value='Масова аварія';
    mtRefreshIncidentTypeLock();
    showToast('Змінити тип можна лише в новій порожній аварії.');
    return false;
  }
  delete calcState.massIncident;
  delete calcState._incidentPending;
  calcState.otherNote='';
  document.getElementById('f_otherNote').value='';
  mtCloseIncidentAddressMenus();
  const option=field.querySelector('[value="Масова аварія"]');
  if(option){option.hidden=false;option.disabled=false;}
  field.disabled=false;
  return true;
}
function mtSyncIncidentEditor(){
  const a=MTTicketIncident.normalize(calcState.massIncident);
  const v=id=>document.getElementById(id)?.value||'';
  a.city=v('incidentCity');a.cause=v('incidentCause');a.work=v('incidentWork');
  calcState.massIncident=MTTicketIncident.normalize(a);
  calcState._incidentPending={street:v('incidentStreet').trim(),house:v('incidentHouse').trim(),apartment:v('incidentFlat').trim()};
  calcState.otherNote=MTTicketIncident.note(calcState.massIncident);
  // No primary subscriber address: avoid populating an unrelated abonent profile.
  calcState.city='';calcState.address='';calcState.street='';calcState.house='';calcState.apartment='';
  delete calcState.cityId;delete calcState.streetId;
  mtRefreshIncidentTypeLock();
}
function mtRenderIncidentRows(){
  const a=calcState.massIncident,root=document.getElementById('incidentRows');
  if(!root)return;
  root.replaceChildren();
  const {total,done}=MTTicketIncident.counts(a);
  document.getElementById('incidentProgress').textContent=done+' / '+total+' відновлено';
  a.rows.forEach((row,index)=>{
    const line=document.createElement('div');line.className='row';line.style.cssText='gap:6px;padding:8px 0;border-bottom:1px solid var(--border);align-items:center;';
    const text=document.createElement('div');text.style.cssText='flex:1;min-width:0;overflow-wrap:anywhere';
    text.textContent=MTTicketIncident.label(row);
    if(row.ticketIds.length){const meta=document.createElement('small');meta.style.cssText='display:block;color:var(--text-dim)';meta.textContent='Прив’язано заявок: '+row.ticketIds.length;text.append(meta);}
    const status=document.createElement('button');status.type='button';status.className='btn btn-sm incident-state '+(row.done?'':'btn-ghost');status.style.cssText='min-height:44px;flex-shrink:0';
    status.textContent=row.done?'✅ Відновлено':'⏳ Очікує';status.setAttribute('aria-label',MTTicketIncident.label(row)+': '+status.textContent);
    status.onclick=()=>{mtSyncIncidentEditor();calcState.massIncident.rows[index].done=!calcState.massIncident.rows[index].done;formTouchedByUser=true;mtRenderIncidentRows();root.querySelectorAll('.incident-state')[index]?.focus({preventScroll:true});};
    const remove=document.createElement('button');remove.type='button';remove.className='btn btn-sm incident-remove';remove.style.minHeight='44px';remove.textContent='×';remove.setAttribute('aria-label','Від’єднати '+MTTicketIncident.label(row));
    remove.onclick=async()=>{if(!await openConfirmModal({title:'Прибрати адресу?',message:'Адреса зникне тільки з цієї аварії. Пов’язані заявки не видаляються.',confirmLabel:'Прибрати'}))return;mtSyncIncidentEditor();calcState.massIncident.rows.splice(index,1);formTouchedByUser=true;mtRenderIncidentRows();mtRenderIncidentChoices();saveDraftToLocalStorage();};
    line.append(text,status,remove);root.append(line);
  });
  if(!total){const hint=document.createElement('div');hint.className='ticket-voice-hint';hint.textContent='Адрес поки немає.';root.append(hint);}
  mtRefreshIncidentTypeLock();
}
function mtIncidentAdd(raw,id){
  if(!mtIncidentChooseCity()){showToast('Оберіть населений пункт з довідника.');return false;}
  mtSyncIncidentEditor();
  const canonical=MTTicketIncident.canonicalAddress(settings,'street',calcState.massIncident.city,raw.street);
  const res=MTTicketIncident.add(calcState.massIncident,{...raw,street:canonical||raw.street},id);
  if(!res.ok){showToast(({address:'Введіть вулицю й будинок.',duplicate:'Ця адреса вже є.',linked:'Заявку вже прив’язано.',limit:'До 40 адрес в одній аварії.'})[res.reason]);return false;}
  calcState.massIncident=res.value;formTouchedByUser=true;mtRenderIncidentRows();mtRenderIncidentChoices();return true;
}
function mtRenderIncidentChoices(){
  const root=document.getElementById('incidentChoices');if(!root)return;
  root.replaceChildren();
  const city=document.getElementById('incidentCity').value.trim().toLocaleLowerCase('uk');
  const q=document.getElementById('incidentLinkSearch').value.trim().toLocaleLowerCase('uk');
  if(!city||!q){root.textContent='Вкажіть населений пункт і частину адреси.';return;}
  const linked=new Set(calcState.massIncident.rows.flatMap(r=>r.ticketIds));
  const matches=tickets.filter(t=>t.type!=='Інше'&&String(t.city||'').trim().toLocaleLowerCase('uk')===city&&t.street&&t.house&&!linked.has(String(t.id))&&[t.street,t.house,t.apartment,t.address].join(' ').toLocaleLowerCase('uk').includes(q)).slice(-30).reverse();
  for(const t of matches){const b=document.createElement('button');b.type='button';b.className='btn btn-block';b.style.marginTop='5px';b.textContent=[MTTicketIncident.label(t),t.date,t.time].filter(Boolean).join(' · ');b.onclick=()=>mtIncidentAdd(t,t.id);root.append(b);}
  if(!matches.length)root.textContent='Немає відповідних неприв’язаних заявок.';
}
function mtFillIncidentEditor(){
  const a=calcState.massIncident=MTTicketIncident.normalize(calcState.massIncident),pending=calcState._incidentPending||{};
  const $=id=>document.getElementById(id);
  $('incidentCity').value=a.city;$('incidentCause').value=a.cause;$('incidentWork').value=a.work;
  $('incidentStreet').value=pending.street||'';$('incidentHouse').value=pending.house||'';$('incidentFlat').value=pending.apartment||'';
  $('incidentAdd').classList.toggle('hidden',!Object.values(pending).some(Boolean));
  $('incidentLinkSearch').value='';
  $('incidentShowAdd').onclick=()=>{if(!mtIncidentChooseCity()){showToast('Спочатку оберіть місто з довідника.');$('incidentCity').focus();mtRenderIncidentAddressMenu('city');return;}$('incidentAdd').classList.remove('hidden');$('incidentStreet').focus();};
  $('incidentCancelAdd').onclick=()=>{mtCloseIncidentAddressMenus();for(const id of ['incidentStreet','incidentHouse','incidentFlat'])$(id).value='';$('incidentAdd').classList.add('hidden');formTouchedByUser=true;mtRefreshIncidentTypeLock();};
  $('incidentAddManual').onclick=async()=>{
    if(!mtIncidentChooseCity()){showToast('Оберіть населений пункт з довідника.');return;}
    const street=$('incidentStreet').value.trim(),house=$('incidentHouse').value.trim(),apartment=$('incidentFlat').value.trim();
    if(!street||!house){showToast('Введіть вулицю й будинок.');return;}
    const canonical=MTTicketIncident.canonicalAddress(settings,'street',$('incidentCity').value,street);
    if(!canonical&&!await openConfirmModal({title:'Вулиці немає у довіднику',message:'Залишити адресу тільки в цій аварії? Нова вулиця до довідника не додаватиметься.',confirmLabel:'Додати лише до аварії'}))return;
    if(mtIncidentAdd({street:canonical||street,house,apartment})){mtCloseIncidentAddressMenus();for(const id of ['incidentStreet','incidentHouse','incidentFlat'])$(id).value='';$('incidentAdd').classList.add('hidden');}
  };
  mtBindIncidentAddressMenus();
  $('incidentCity').oninput=()=>{mtRenderIncidentChoices();mtRenderIncidentAddressMenu('city');};
  $('incidentStreet').oninput=()=>mtRenderIncidentAddressMenu('street');
  $('incidentLinkSearch').oninput=mtRenderIncidentChoices;
  mtRenderIncidentRows();mtRenderIncidentChoices();
}

function mtIncidentChooseCity(){
  const input=document.getElementById('incidentCity');
  const canonical=MTTicketIncident.canonicalAddress(settings,'city','',input.value);
  if(canonical){input.value=canonical;return true;}
  const previous=mtHasEditingId()?tickets.find(t=>String(t.id)===String(editingTicketId))?.massIncident?.city:'';
  return !!previous&&input.value.trim()===previous;
}
function mtCloseIncidentAddressMenus(){
  for(const kind of ['City','Street']){
    document.getElementById('incident'+kind+'Suggestions')?.classList.add('hidden');
    document.getElementById('incident'+kind)?.setAttribute('aria-expanded','false');
  }
}
function mtRenderIncidentAddressMenu(kind){
  if(!globalThis.MTTicketIncident?.is(calcState))return;
  const cap=kind==='city'?'City':'Street',input=document.getElementById('incident'+cap),menu=document.getElementById('incident'+cap+'Suggestions');
  if(!input||!menu)return;
  const city=document.getElementById('incidentCity').value;
  const values=MTTicketIncident.addressChoices(settings,kind,city,input.value);
  mtCloseIncidentAddressMenus();
  menu.replaceChildren(...values.map(value=>{
    const b=document.createElement('button');b.type='button';b.setAttribute('role','option');b.dataset.incidentOption=kind;b.textContent=value;
    b.onclick=()=>{
      if(kind==='city'&&input.value!==value){const street=document.getElementById('incidentStreet');if(street.value&&!MTTicketIncident.canonicalAddress(settings,'street',value,street.value))street.value='';}
      input.value=value;formTouchedByUser=true;mtCloseIncidentAddressMenus();mtRenderIncidentChoices();saveDraftToLocalStorage();
      if(kind==='street')document.getElementById('incidentHouse').focus();
    };return b;
  }));
  menu.classList.toggle('hidden',!values.length);input.setAttribute('aria-expanded',String(!!values.length));
  if(values.length)positionAddressSuggestionMenu(menu);
}
function mtBindIncidentAddressMenus(){
  const wrap=document.getElementById('incidentWrap');if(!wrap||wrap.dataset.directoryBound)return;
  wrap.dataset.directoryBound='1';
  for(const kind of ['city','street']){
    const input=document.getElementById(kind==='city'?'incidentCity':'incidentStreet');
    input.addEventListener('focus',()=>mtRenderIncidentAddressMenu(kind));
    input.addEventListener('blur',event=>{if(!event.relatedTarget?.closest('[data-incident-option]'))mtCloseIncidentAddressMenus();});
  }
  wrap.addEventListener('pointerdown',event=>{if(event.target.closest('[data-incident-option]'))event.preventDefault();});
  document.addEventListener('pointerdown',event=>{if(!event.target.closest('#incidentWrap .address-suggest-field'))mtCloseIncidentAddressMenus();});
}
