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
    price:old&&old.price==null?null:safeNonNegativeNumber(old?.price??item.price),
    checked:!!old && old.checked!==false,
    ...(old?.priceBasis?{priceBasis:old.priceBasis}:{}),
    ...(old?.qty!=null?{qty:old.qty}:{}),
    ...(old?.consumption_qty!=null?{consumption_qty:old.consumption_qty}:{})
  }));
}

function mergeCablesWithCatalog(saved, catalog){
  return mergeTicketRows(saved,catalog,(item,old)=>({
    id:item.id,label:old?.label??item.label,meters:safeNonNegativeNumber(old?.meters??0),
    pricePerMeter:old&&old.pricePerMeter==null?null:safeNonNegativeNumber(old?.pricePerMeter??item.pricePerMeter)
  }));
}

function mergePresetWorksWithCatalog(saved, catalog){
  return mergeTicketRows(saved,catalog,(item,old)=>({
    id:item.id,label:old?.label??item.label,price:old&&old.price==null?null:safeNonNegativeNumber(old?.price??item.price),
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
      const row={street:clean(raw.street,100),house:clean(raw.house,25),apartment:clean(raw.apartment,25),done:raw.done===true,ticketIds:[...new Set(([...(Array.isArray(raw.ticketIds)?raw.ticketIds:[]),raw.ticketId]).filter(x=>typeof x==='string'||typeof x==='number').map(String).filter(x=>x.length>0&&x.length<=128))]};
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
  function counts(v){return rowCounts(normalize(v).rows);}
  function rowCounts(rows){const done=rows.filter(r=>r.done).length;return {total:rows.length,done,left:rows.length-done};}
  function note(v){
    const a=normalize(v),c=rowCounts(a.rows);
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

/* Cable sheath marks: exact arithmetic; no automatic billing adjustments. */
(function(root){
  const MAX=50;
  const mark=value=>{
    const v=String(value??'').trim().replace(',','.');
    if(v==='')return null;
    if(!/^\d{1,8}(?:\.\d{1,3})?$/.test(v))return NaN;
    return Math.round(Number(v)*1000);
  };
  function calculate({start,end,direction='auto',plan}={}){
    const s=mark(start),e=mark(end),p=mark(plan);
    if([s,e,p].some(Number.isNaN)||!['auto','up','down'].includes(direction)||p===0)return {ok:false,error:'invalid'};
    if(s===null)return {ok:false,error:'start'};
    const actual=e===null?null:Math.abs(e-s);
    const inferred=e===null||e===s?'auto':e>s?'up':'down';
    if(direction!=='auto'&&inferred!=='auto'&&direction!==inferred)return {ok:false,error:'direction'};
    const dir=direction==='auto'?inferred:direction;
    const target=p===null||dir==='auto'?null:dir==='up'?s+p:s-p;
    if(target!==null&&target<0)return {ok:false,error:'negative'};
    return {ok:true,start:s/1000,end:e===null?null:e/1000,direction:dir,actual:actual===null?null:actual/1000,plan:p===null?null:p/1000,target:target===null?null:target/1000,
      remaining:p===null||actual===null?null:Math.max(0,p-actual)/1000,over:p===null||actual===null?null:Math.max(0,actual-p)/1000};
  }
  function billing(actual,mode='none',amount=''){
    const a=mark(actual),v=mark(amount);
    if(a===null||Number.isNaN(a)||a<=0)return {ok:false};
    if(mode==='none')return {ok:true,paid:0,free:a/1000};
    if(mode==='all')return {ok:true,paid:a/1000,free:0};
    if(v===null||Number.isNaN(v))return {ok:false};
    if(mode==='freeLimit'){const paid=Math.max(0,a-v);return {ok:true,paid:paid/1000,free:(a-paid)/1000};}
    if(mode==='manual'&&v<=a)return {ok:true,paid:v/1000,free:(a-v)/1000};
    return {ok:false};
  }
  function fiberCount(value){
    const text=String(value??'').trim();
    if(!text)return null;
    return /^\d{1,4}$/.test(text)&&Number(text)>0?Number(text):NaN;
  }
  function records(ticket){
    if(!Array.isArray(ticket?.cableMeasurements))return [];
    return ticket.cableMeasurements.flatMap(row=>{
      if(!row||typeof row!=='object'||typeof row.id!=='string'||!row.id||row.id.length>128||!['up','down'].includes(row.direction))return [];
      const r=calculate({start:row.start,end:row.end,direction:row.direction});
      if(!r.ok||!(r.actual>0))return [];
      const b=billing(r.actual,'manual',row.billableMeters??0);
      const fibers=fiberCount(row.fiberCount);
      return [{id:row.id,start:r.start,end:r.end,direction:r.direction,meters:r.actual,billableMeters:b.ok?b.paid:0,kind:String(row.kind??'').trim().slice(0,100),...(Number.isInteger(fibers)?{fiberCount:fibers}:{}),recordedAt:typeof row.recordedAt==='string'?row.recordedAt.slice(0,40):''}];
    });
  }
  // Incomplete measurements are separate: no metres, billing or history until completed.
  function pendingRecords(ticket){
    if(!Array.isArray(ticket?.cablePendingMeasurements))return [];
    const seen=new Set(records(ticket).map(row=>row.id)),rows=[];
    for(const row of ticket.cablePendingMeasurements){
      if(!row||typeof row!=='object'||typeof row.id!=='string'||!row.id||row.id.length>128||seen.has(row.id))continue;
      const r=calculate({start:row.start}),fibers=fiberCount(row.fiberCount);
      if(!r.ok||Number.isNaN(fibers))continue;
      seen.add(row.id);rows.push({id:row.id,start:r.start,kind:String(row.kind??'').trim().slice(0,100),...(Number.isInteger(fibers)?{fiberCount:fibers}:{}),recordedAt:typeof row.recordedAt==='string'?row.recordedAt.slice(0,40):''});
      if(rows.length>=MAX)break;
    }
    return rows;
  }
  function savePending(ticket,row){
    if(!row?.id||records(ticket).some(r=>r.id===row.id))return false;
    const list=pendingRecords(ticket),next=pendingRecords({cablePendingMeasurements:[row]});
    if(next.length!==1)return false;
    const previous=list.findIndex(r=>r.id===row.id);
    if(previous<0&&list.length+records(ticket).length>=MAX)return false;
    if(previous<0)list.push(next[0]);else list[previous]=next[0];
    ticket.cablePendingMeasurements=list;return true;
  }
  function completePending(ticket,row,strategy){
    if(!pendingRecords(ticket).some(r=>r.id===row.id))return {ok:false,reason:'missing'};
    const result=addWithBilling(ticket,row,strategy);
    if(result.ok)ticket.cablePendingMeasurements=pendingRecords(ticket).filter(r=>r.id!==row.id);
    return result;
  }
  function add(ticket,row){
    const list=records(ticket);
    if(!row?.id||list.length+pendingRecords(ticket).filter(r=>r.id!==row.id).length>=MAX||list.some(r=>r.id===row.id))return false;
    const next=records({cableMeasurements:[row]});if(next.length!==1)return false;
    ticket.cableMeasurements=list.concat(next);return true;
  }
  // Validate the entire selection before exposing any change to the editor.
  // Saved standalone measurements are physical accounting only.
  function prepareFreeBatch(ticket,freeRows,ids){
    if(!Array.isArray(ids)||!ids.length||new Set(ids).size!==ids.length)return null;
    const rows=new Map((freeRows||[]).map(row=>[row.id,row]));
    const draft={cableMeasurements:records(ticket),cablePendingMeasurements:pendingRecords(ticket)};
    if(draft.cableMeasurements.length+draft.cablePendingMeasurements.length+ids.length>MAX)return null;
    for(const id of ids){
      const row=rows.get(id);
      if(!row||draft.cablePendingMeasurements.some(r=>r.id===id)||!addWithBilling(draft,{...row,billableMeters:0},'record').ok)return null;
    }
    return draft.cableMeasurements;
  }
  function paidTotal(ticket,kind){return Math.round(records(ticket).filter(r=>r.kind===kind).reduce((n,r)=>n+r.billableMeters,0)*1000)/1000;}
  function billingTarget(ticket,kind,paid,strategy='measured'){
    const matches=(Array.isArray(ticket.cables)?ticket.cables:[]).filter(c=>c.label===kind);
    if(matches.length!==1)return {ok:false,reason:'kind'};
    const before=Number(matches[0].meters||0);
    const after=Math.round(((strategy==='append'?before:paidTotal(ticket,kind))+paid)*1000)/1000;
    if(!Number.isFinite(before)||before<0||!Number.isFinite(after)||after<0||after>1e8)return {ok:false,reason:'invalid'};
    return {ok:true,before,after,cable:matches[0]};
  }
  function addWithBilling(ticket,row,strategy=row.billableMeters>0?'measured':'record'){
    const r=calculate({start:row.start,end:row.end,direction:row.direction}),b=r.ok?billing(r.actual,'manual',row.billableMeters??0):{ok:false};
    if(!b.ok||!['measured','append','record'].includes(strategy)||strategy==='record'&&b.paid>0)return {ok:false,reason:'invalid'};
    const target=strategy==='record'?null:billingTarget(ticket,row.kind,b.paid,strategy);
    if(target&&!target.ok)return target;
    if(records(ticket).some(r=>r.id===row.id))return {ok:false,reason:'duplicate'};
    if(!add(ticket,{...row,billableMeters:b.paid}))return {ok:false,reason:'limit'};
    if(target)target.cable.meters=target.after;
    return {ok:true,paid:b.paid,changed:!!target};
  }
  const format=v=>String(v).replace('.',',');
  const description=r=>[r.kind,Number.isInteger(r.fiberCount)?r.fiberCount+' волокон':'',format(r.start)+' → '+format(r.end)+' ('+(r.direction==='up'?'↑':'↓')+')',format(r.meters)+' м фактично','до оплати '+format(r.billableMeters??0)+' м'].filter(Boolean).join(' · ');
  // Standalone measurements stay separate from tickets and billing.
  const HISTORY_MAX=5000;
  function historyRows(standalone,tickets,addressOf){
    const rows=[],linkedIds=new Set();
    for(const ticket of tickets||[]){
      for(const record of records(ticket)){
        linkedIds.add(record.id);
        rows.push({...record,key:JSON.stringify(['ticket',String(ticket.id),record.id]),address:addressOf(ticket)||'Адреса не вказана',date:ticket.date||'',linked:true});
      }
    }
    const seen=new Set();
    for(const record of records({cableMeasurements:standalone})){
      if(linkedIds.has(record.id)||seen.has(record.id))continue;
      seen.add(record.id);
      rows.push({...record,key:JSON.stringify(['standalone',record.id]),address:'Без прив’язки до заявки',date:'',linked:false});
    }
    return rows.sort((a,b)=>(Date.parse(b.recordedAt)||0)-(Date.parse(a.recordedAt)||0));
  }
  let historyFormatter;
  const historyDate=row=>{
    const date=new Date(row.recordedAt);
    return row.recordedAt&&Number.isFinite(date.getTime())?(historyFormatter??=new Intl.DateTimeFormat('uk-UA',{dateStyle:'short',timeStyle:'short'})).format(date):row.date||'Без дати';
  };
  function historyText(rows){
    const total=rows.reduce((sum,row)=>sum+Math.round(row.meters*1000),0)/1000;
    return ['📏 Заміри кабелю ('+rows.length+')',...rows.map(row=>historyDate(row)+' · '+row.address+'\n'+description(row)),'Разом фактично: '+format(total)+' м'].join('\n\n');
  }
  // Strict, single-command grammar. Never interpret a conversation as a mark.
  const voiceWords=Object.create(null);
  for(const [n,words] of [
    [0,'ноль нуль'],[1,'один одна одне одно'],[2,'два две дві'],[3,'три'],[4,'чотири четыре'],[5,"п'ять пять"],[6,'шість шесть'],[7,'сім семь'],[8,'вісім восемь'],[9,"дев'ять девять"],
    [10,'десять'],[11,'одинадцять одиннадцать'],[12,'дванадцять двенадцать'],[13,'тринадцять тринадцать'],[14,'чотирнадцять четырнадцать'],[15,"п'ятнадцять пятнадцать"],[16,'шістнадцять шестнадцать'],[17,'сімнадцять семнадцать'],[18,'вісімнадцять восемнадцать'],[19,"дев'ятнадцять девятнадцать"],
    [20,'двадцять двадцать'],[30,'тридцять тридцать'],[40,'сорок'],[50,"п'ятдесят пятьдесят"],[60,'шістдесят шестьдесят'],[70,'сімдесят семьдесят'],[80,'вісімдесят восемьдесят'],[90,"дев'яносто девяносто"],
    [100,'сто'],[200,'двісті двести'],[300,'триста'],[400,'чотириста четыреста'],[500,"п'ятсот пятьсот"],[600,'шістсот шестьсот'],[700,'сімсот семьсот'],[800,'вісімсот восемьсот'],[900,"дев'ятсот девятьсот"],[1000,'тисяча тисячі тисяч тысяча тысячи тысяч']
  ])for(const word of words.split(' '))voiceWords[word]=n;
  function voiceCommand(raw){
    let s=String(raw??'').normalize('NFC').toLowerCase().replace(/[’ʼ`]/g,"'").replace(/\s+/g,' ').trim().replace(/[.!?]+$/,'').trim();
    if(/^(?:(?:яка|какая|скажи|назви|назови)\s+)?(?:кінцева мітка|последняя метка|конечная метка|до якої мітки|до какой метки)$/.test(s))return {type:'target'};
    if(/^(?:скільки залишилось|скільки залишилося|сколько осталось|залишок|остаток)$/.test(s))return {type:'remaining'};
    if(/^(?:стоп|зупинись|остановись)$/.test(s))return {type:'stop'};
    s=s.replace(/^(?:(?:поточна|кінцева|текущая|последняя)\s+)?(?:мітка|метка)\s*[:=]?\s*/,'').replace(/^(?:зараз|сейчас)\s+/,'').replace(/\s+(?:м|метр|метра|метров|метри|метрів)$/,'');
    if(/^\d{1,8}(?:[.,]\d{1,3})?$/.test(s))return {type:'mark',mark:Number(s.replace(',','.'))};
    const words=s.split(' ');if(!s||words.length>8)return null;
    // Keep ordinary number words authoritative; only then try shorthand groups.
    const nums=words.map(w=>voiceWords[w]);
    const cardinal=arr=>{if(!arr.length)return 0;if(arr.includes(0))return arr.length===1?0:null;let total=0,last=Infinity;for(const n of arr){if(!Number.isInteger(n)||n>=1000||n>=last||last!==Infinity&&n>=100||last<20||last<100&&n>=10)return null;total+=n;last=n;}return total;};
    const i=nums.indexOf(1000);let value=null;
    if(i>=0){
      if(nums.some(n=>!Number.isInteger(n))||nums.lastIndexOf(1000)!==i)return null;
      const lead=i===0?1:cardinal(nums.slice(0,i)),tail=cardinal(nums.slice(i+1));if(lead===null||lead===0||tail===null)return null;
      return {type:'mark',mark:lead*1000+tail};
    }
    if(nums.every(Number.isInteger)){value=cardinal(nums);if(value!==null)return {type:'mark',mark:value};}
    const digit=w=>/^\d$/.test(w)?w:Number.isInteger(voiceWords[w])&&voiceWords[w]<10?String(voiceWords[w]):null;
    const digits=words.map(digit);
    if(digits.every(x=>x!==null))return {type:'mark',mark:Number(digits.join(''))};
    // A chunk can be a printed number, a normal cardinal, or explicitly spoken digits.
    const group=part=>{
      if(!part.length)return null;
      if(part.length===1&&/^\d{1,3}$/.test(part[0]))return part[0];
      const d=part.map(digit);if(d.every(x=>x!==null)&&d.length<=3)return d.join('');
      const n=cardinal(part.map(w=>voiceWords[w]));return n===null?null:String(n);
    };
    const candidates=new Set();
    for(let split=1;split<words.length;split++){
      const head=group(words.slice(0,split)),tail=group(words.slice(split));
      if(head&&tail&&/^[1-9]\d{0,2}$/.test(head)&&/^\d{2,3}$/.test(tail)&&head.length+tail.length>=3&&head.length+tail.length<=5)candidates.add(head+tail);
    }
    // "тринадцать пять пятнадцать": a middle single digit between two pairs.
    // Only use this pattern if a two-group reading was not possible.
    if(!candidates.size)for(let a=1;a<words.length-1;a++)for(let b=a+1;b<words.length;b++){
      const first=group(words.slice(0,a)),middle=group(words.slice(a,b)),last=group(words.slice(b));
      if(first&&/^[1-9]\d$/.test(first)&&middle&&/^\d$/.test(middle)&&last&&/^\d{2}$/.test(last))candidates.add(first+middle+last);
    }
    if(candidates.size!==1)return null;
    return {type:'mark',mark:Number([...candidates][0])};
  }
  function voiceReply(result,lang,type='mark'){
    const ru=lang==='ru-RU',n=v=>String(v).replace('.',',');
    if(!result?.ok||result.target===null)return ru?'Проверь начальную метку, длину и направление.':'Перевір початкову мітку, довжину та напрямок.';
    if(type==='target')return (ru?'Конечная метка: ':'Кінцева мітка: ')+n(result.target)+'.';
    if(result.actual===null)return ru?'Назови текущую метку.':'Назви поточну мітку.';
    const prefix=(ru?'Метка ':'Мітка ')+n(result.end)+'. ';
    if(result.over>0)return prefix+(ru?'Превышение: ':'Перевищення: ')+n(result.over)+(ru?' метров.':' метрів.');
    if(result.remaining===0)return prefix+(ru?'Готово. Нужная длина достигнута.':'Готово. Потрібну довжину досягнуто.');
    return prefix+(ru?'Осталось ':'Залишилось ')+n(result.remaining)+(ru?' метров.':' метрів.');
  }
  // TinyASR sometimes transcribes a complete spoken integer as
  // «тринадцять, 515». Permit only a word prefix + three-digit group.
  // Never join time, decimals, two short numeric groups or arbitrary text.
  function tinyVoiceCommand(raw){
    const t=String(raw??'').normalize('NFC').toLowerCase().trim().replace(/[.!?…]+$/,'').trim();
    const m=/^([а-яіїєґё'’ʼ\s]+),\s*(\d{3})$/u.exec(t);
    if(m){
      const head=voiceCommand(m[1]);
      if(head?.type==='mark'&&Number.isInteger(head.mark)&&head.mark>=1&&head.mark<=999)return {type:'mark',mark:head.mark*1000+Number(m[2])};
      return null;
    }
    if(/[,.:]/.test(t))return null;
    const r=voiceCommand(t);
    if(!r)return null;
    if(r.type!=='mark')return r;
    return Number.isInteger(r.mark)&&r.mark>=0&&r.mark<=999999?r:null;
  }
  root.MTCableMeter=Object.freeze({calculate,billing,records,pendingRecords,savePending,completePending,add,addWithBilling,prepareFreeBatch,paidTotal,billingTarget,format,description,voiceCommand,tinyVoiceCommand,voiceReply,historyRows,historyDate,historyText,fiberCount,HISTORY_MAX,MAX});
})(typeof window!=='undefined'?window:globalThis);
