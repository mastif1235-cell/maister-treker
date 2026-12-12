/* ---- Чиста domain-логіка форми заявки ---- */
function blankTicketObject(){
  return {
    id:null, date:'', time:'', content:'', sum:0, tags:[], photo:null,
    photos:[], // NEW: до 3 фото на заявку; photo (одне) лишається як дублікат першого фото — для сумісності зі старим кодом, який ще читає лише photo
    type:'Підключення', city:'', address:'', clientName:'', phone:'', signal:'',
    baseCallFee:0, callFee:0, tariff:0,
    equipment: [],
    cables: [], // NEW: динамічний список кабелів замість фіксованих UTP/Оптика
    presetWorks: [],
    additionalWork: [{desc:'', sum:0}], // поле для вводу видно одразу, без кліку на "+"
    payment:'', cashAmount:0, cardAmount:0, itemPayments:{}, note:'', geoLink:'', geoLat:null, geoLng:null, masterNote:'', otherNote:'', macAddress:'', street:'', house:'', apartment:'', login:'', password:'', connectMasters:[], contractNumber:'', contractNumberDate:'', contractNumberMastersKey:'',
    abonentNote:'', extraPhones:[], // NEW: примітка про абонента й додаткові телефони — рівня профілю, як login/password
    tgBackedUp:false, tgBackupPending:false, tgPhotoFileId:null, tgSepMsgId:null, tgTextMsgId:null, tgPhotoMsgId:null, tgJsonMsgId:null, // NEW: чи відправлено та які message_id в Telegram-групі (для видалення/пересилання при редагуванні)
    tgPhotoFileIds:[], tgPhotoMsgIds:[], // NEW: file_id/message_id ВСІХ фото заявки (до 3) — tgPhotoFileId/tgPhotoMsgId лишаються як дублікат першого, для сумісності зі старим кодом
    tgPhotoKeys:[], tgBackupCleanupMsgIds:[], tgBackupCleanupAttempts:{}, tgBackupStaleMsgIds:[], tgBackupAmbiguous:false,
    networkPointIds:[], // stable many-to-many links; old tickets without this field remain valid
    diagnosticHistory:[], // append-only browser diagnostics attached to this ticket
    cloudImported:false // NEW: позначка «завантажено з хмари» — вмикає режим сирого редагування тексту
  };
}

const ONU_SIGNAL_PRESETS = Array.from({length:16},(_,index)=>String(-15-index));
function normalizeEditableMasters(value, roster){
  const out=[];
  for(const item of Array.isArray(value)?value:[]){
    const name=String(typeof item==='string'?item:item?.name||'').trim();
    if(!name || out.some(master=>master.name===name)) continue;
    const known=(roster||[]).find(master=>master.name===name);
    out.push({name,letter:String((typeof item==='object'&&item?.letter)||known?.letter||'')});
  }
  return out;
}
function normalizeOnuSignal(value){
  const text=String(value ?? '').trim().replace(',','.');
  if(!text) return '';
  const number=Number(text);
  if(!Number.isFinite(number)) return '';
  return String(number);
}
function onuSignalInputState(value){
  const signal=normalizeOnuSignal(value);
  if(!signal) return {preset:'',custom:''};
  return ONU_SIGNAL_PRESETS.includes(signal)
    ? {preset:signal,custom:''}
    : {preset:'other',custom:signal};
}
function resolveOnuSignalInput(preset,custom){
  return normalizeOnuSignal(preset==='other' ? custom : preset);
}
function formatOnuSignal(value){
  const signal=normalizeOnuSignal(value);
  return signal ? `📶 ${signal} dBm` : '';
}
function ticketSignalMatchesQuery(ticket,query){
  const signal=normalizeOnuSignal(ticket && ticket.signal);
  return !!signal && signal.toLowerCase().includes(String(query||'').trim().toLowerCase());
}

// A saved row belongs to its original transaction. Consume catalog matches
// once and keep retired rows and repeated IDs (including price variants).
function mergeTicketRows(saved,catalog,project){
  const remaining=(saved||[]).slice();
  const rows=catalog.map(item=>{
    const index=remaining.findIndex(old=>old.id!=null && old.id===item.id);
    const old=index<0?null:remaining.splice(index,1)[0];
    return project(item,old);
  });
  return rows.concat(remaining.map(old=>project(old,old)));
}

function mergeEquipmentWithCatalog(saved, catalog){
  return mergeTicketRows(saved,catalog,(item,old)=>({
    id:item.id,label:old?.label??item.label,
    price:safeNonNegativeNumber(old?.price??item.price),
    checked:!!old && old.checked!==false,
    ...(old?.qty!=null?{qty:old.qty}:{}),
    ...(old?.consumption_qty!=null?{consumption_qty:old.consumption_qty}:{})
  }));
}

function mergeCablesWithCatalog(saved, catalog){
  return mergeTicketRows(saved,catalog,(item,old)=>({
    id:item.id,label:old?.label??item.label,meters:safeNonNegativeNumber(old?.meters??0),
    pricePerMeter:safeNonNegativeNumber(old?.pricePerMeter??item.pricePerMeter)
  }));
}

function mergePresetWorksWithCatalog(saved, catalog){
  return mergeTicketRows(saved,catalog,(item,old)=>({
    id:item.id,label:old?.label??item.label,price:safeNonNegativeNumber(old?.price??item.price),
    qty:safeWorkQuantity(old?.qty??1),checked:!!old && old.checked!==false
  }));
}
