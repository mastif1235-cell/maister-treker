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

/* Mass incident: one ordinary compatibility record, no changes to other tickets. */
(function(root){
  const MAX_ROWS=40, MAX_NOTE=3500;
  const clean=(v,max)=>String(v??'').replace(/[\r\n\u0000-\u001f]/g,' ').trim().replace(/\s+/g,' ').slice(0,max);
  const norm=v=>String(v??'').toLocaleLowerCase('uk').replace(/[’‘ʼ]/g,"'").replace(/[\s,]+/g,' ').trim();
  const label=r=>[r.street,r.house,r.apartment?'кв. '+r.apartment:''].filter(Boolean).join(' ');
  const key=r=>[r.street,r.house,r.apartment].map(norm).join('|');
  const is=t=>t?.type==='Інше'&&t.massIncident?.version===1&&Array.isArray(t.massIncident.rows);
  const empty=()=>({version:1,city:'',cause:'',work:'',rows:[]});
  function normalize(v){
    const src=v?.version===1?v:empty(),rows=[];
    for(const raw of Array.isArray(src.rows)?src.rows:[]){
      if(!raw||typeof raw!=='object')continue;
      const row={street:clean(raw.street,100),house:clean(raw.house,25),apartment:clean(raw.apartment,25),done:raw.done===true,ticketIds:[...new Set((Array.isArray(raw.ticketIds)?raw.ticketIds:[]).filter(x=>typeof x==='string'||typeof x==='number').map(String).filter(x=>x.length>0&&x.length<=128))]};
      if(!row.street||!row.house)continue;
      const existing=rows.find(r=>key(r)===key(row));
      if(existing){existing.ticketIds=[...new Set(existing.ticketIds.concat(row.ticketIds))];existing.done=existing.done&&row.done;}
      else rows.push(row);
    }
    return {version:1,city:clean(src.city,100),cause:clean(src.cause,250),work:String(src.work??'').trim().slice(0,1200),rows};
  }
  function add(v,raw,ticketId){
    const next=normalize(v),row={street:clean(raw.street,100),house:clean(raw.house,25),apartment:clean(raw.apartment,25),done:false,ticketIds:[]};
    if(!row.street||!row.house)return {ok:false,reason:'address',value:next};
    const id=ticketId==null?'':String(ticketId);
    if(id&&next.rows.some(r=>r.ticketIds.includes(id)))return{ok:false,reason:'linked',value:next};
    const match=next.rows.find(r=>key(r)===key(row));
    if(match){if(!id)return {ok:false,reason:'duplicate',value:next};match.ticketIds.push(id);return {ok:true,value:next};}
    if(next.rows.length>=MAX_ROWS)return {ok:false,reason:'limit',value:next};
    if(id)row.ticketIds.push(id);
    next.rows.push(row);return {ok:true,value:next};
  }
  function counts(v){const rows=normalize(v).rows,done=rows.filter(r=>r.done).length;return {total:rows.length,done,left:rows.length-done};}
  function note(v){
    const a=normalize(v),c=counts(a);
    return ['🚨 Масова аварія — '+(c.total>0&&!c.left?'відновлено':'у роботі'),a.city?'Населений пункт: '+a.city:'','Адреси ('+c.done+'/'+c.total+' відновлено):',...a.rows.map(r=>(r.done?'✅ ':'⏳ ')+label(r)),a.cause?'Причина: '+a.cause:'',a.work?'Виконані роботи: '+a.work:''].filter(Boolean).join('\n');
  }
  function search(t,q){
    if(!is(t))return false;
    const a=normalize(t.massIncident),terms=norm(q).split(' ').filter(Boolean);
    return terms.length>0&&a.rows.some(r=>{const hay=norm(a.city+' '+label(r));return terms.every(term=>hay.includes(term));});
  }
  const directoryKey=v=>String(v??'').normalize('NFC').trim().toLocaleLowerCase('uk').replace(/[’‘ʼ]/g,"'").replace(/[–—‑]/g,'-').replace(/\s+/g,' ');
  const names=item=>[item.name,...(Array.isArray(item.aliases)?item.aliases:[])].map(directoryKey);
  function addressDirectory(settings,kind,city=''){
    const book=settings?.addressBook;
    const cities=Array.isArray(book?.cities)?book.cities.filter(c=>c?.active===true):[...new Set(settings?.cities||[])].map(name=>({name,aliases:[]}));
    if(kind==='city')return cities;
    const found=cities.filter(c=>names(c).includes(directoryKey(city)));
    if(found.length!==1)return [];
    if(Array.isArray(book?.streets))return book.streets.filter(s=>s?.active===true&&s.cityId===found[0].id);
    return [...new Set(settings?.streets?.[found[0].name]||[])].map(name=>({name,aliases:[]}));
  }
  function addressChoices(settings,kind,city,query){
    const q=directoryKey(query),items=addressDirectory(settings,kind,city);
    const prefix=items.filter(i=>names(i).some(n=>n.startsWith(q)));
    const rest=items.filter(i=>!prefix.includes(i)&&names(i).some(n=>n.includes(q)));
    return [...new Set(prefix.concat(rest).map(i=>i.name))].slice(0,40);
  }
  function canonicalAddress(settings,kind,city,value){
    const q=directoryKey(value);if(!q)return '';
    const found=addressDirectory(settings,kind,city).filter(i=>names(i).includes(q));
    return found.length===1?found[0].name:'';
  }
  const api={is,empty,normalize,add,counts,note,search,key,label,addressChoices,canonicalAddress,MAX_ROWS,MAX_NOTE};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  root.MTTicketIncident=Object.freeze(api);
})(typeof window!=='undefined'?window:globalThis);
