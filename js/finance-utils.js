/*
 * Чисті функції фінансового представлення заявки.
 *
 * Це класичний script, а не ES-модуль: глобальні імена збережені для
 * зворотної сумісності з app.js. Тут немає DOM, storage, мережі або
 * змінюваного стану застосунку.
 */

// Input is deliberately text: type=number may drop the locale decimal comma.
function parseTicketNumber(value,kind='money'){
  const text=String(value??'').trim();
  if(!text)return kind==='quantity'?NaN:0;
  if(kind==='quantity'){const n=Number(text.replace(',','.'));return /^\d+(?:[.,]\d{1,3})?$/.test(text)&&Number.isFinite(n)&&n>0&&n<=100000000?n:NaN;}
  const pattern=kind==='meters'?/^\d+(?:[.,]\d{1,3})?$/:/^\d+(?:[.,]\d{1,2})?$/;
  const n=Number(text.replace(',','.'));
  return pattern.test(text)&&Number.isFinite(n)&&n<=100000000? n:NaN;
}
function ticketNumberValue(value,kind='money',fallback=0){
  const n=parseTicketNumber(value,kind);
  return Number.isFinite(n)?n:fallback;
}
function mtPriceInput(el,report=true){
  const n=String(el.value).trim()?parseTicketNumber(el.value):NaN;
  const ok=Number.isFinite(n);
  el.setAttribute('aria-invalid',String(!ok));
  el.setCustomValidity(ok?'':'Введіть невід’ємне число, наприклад 7,50');
  if(!ok&&report)el.reportValidity();
  return n;
}
// Bounded integer product: accepted totals <= 10^10 kopecks, numerator <= 10^13.
function mtCents(n){return Math.round(Number(n)*100);}
function mtMoney(n){return mtCents(n)/100;}
function mtSumLines(rows,amount){
  const cents=(rows||[]).reduce((n,row)=>n+mtCents(amount(row)),0);
  return Number.isSafeInteger(cents)?cents/100:NaN;
}
function mtLine(quantity,price){
  const product=Math.round(safeNonNegativeNumber(quantity)*1000)*mtCents(safeNonNegativeNumber(price));
  return Number.isSafeInteger(product)&&product<=10000000000000?Math.floor((product+500)/1000)/100:NaN;
}
function mtEquipmentAmount(ticket,e){
  return mtLine(e.priceBasis==='batch'?1:(e.qty??1),ticketEquipmentPrice(ticket,e));
}
function safeNonNegativeNumber(value,fallback=0){const number=Number(value);return Number.isFinite(number)&&number>=0?number:fallback;}
function safeWorkQuantity(value){const number=Number(value);if(!Number.isFinite(number))return 1;if(number<0)return 0;return number||1;}
// Stable catalog identity first; exact legacy label fallback, never note guessing.
function isTicketOnuEquipment(item){return item.id==='onu'||(!item.id&&/^(?:ONU|ONT|ОНУ)$/iu.test(String(item.label||'').trim()));}
function ticketEquipmentPrice(ticket,item){return ticket.type==='Підключення'&&isTicketOnuEquipment(item)?0:safeNonNegativeNumber(item.price);}

function ticketBaseCallFee(state){
  return Object.prototype.hasOwnProperty.call(state||{},'baseCallFee')
    ? safeNonNegativeNumber(state.baseCallFee)
    : safeNonNegativeNumber(state&&state.callFee);
}

function effectiveTicketCallFee(state,equipmentSum){
  if(state.preservedFee!=null)return safeNonNegativeNumber(state.preservedFee);
  const selectedEquipmentSum = equipmentSum === undefined
    ? mtSumLines(state.equipment,item=>item.checked!==false?mtEquipmentAmount(state,item):0)
    : safeNonNegativeNumber(equipmentSum);
  const threshold=safeNonNegativeNumber(state.freeRepairCallThreshold);
  return state.type==='Ремонт'&&threshold>0&&mtCents(selectedEquipmentSum)>=mtCents(threshold)
    ? 0
    : ticketBaseCallFee(state);
}

// A ticket with baseCallFee is the current persisted format: callFee is its
// already-calculated, canonical amount at save time. Presentation must not
// revive baseCallFee when a formatter is called later without the then-current
// free-call threshold. Legacy records without baseCallFee still use the old
// derived calculation when enough source data exists.
function ticketDisplayCallFee(state){
  const value=state||{},hasBase=Object.prototype.hasOwnProperty.call(value,'baseCallFee');
  // A stored zero (including string "0") is authoritative. If no effective
  // amount was stored at all, fail closed rather than inventing a default fee.
  if(hasBase&&(!Object.prototype.hasOwnProperty.call(value,'callFee')||safeNonNegativeNumber(value.callFee)===0))return 0;
  return hasBase&&value.freeRepairCallThreshold==null?safeNonNegativeNumber(value.callFee):effectiveTicketCallFee(value);
}

function calculateTicketTotal(state){
  const emptyResult = {total:0, callFee:0, tariff:0, equipmentSum:0, cablesSum:0, additionalWorkSum:0, presetWorkSum:0};
  if(state.cloudImported) return {...emptyResult, total:safeNonNegativeNumber(state.rawSum)};
  if(state.payment === 'Безкоштовно') return emptyResult;
  const tariff = safeNonNegativeNumber(state.tariff);
  const equipmentSum = mtSumLines(state.equipment,e=>e.checked!==false?mtEquipmentAmount(state,e):0);
  const callFee=effectiveTicketCallFee(state,equipmentSum);
  const cablesSum = mtSumLines(state.cables,c=>mtLine(c.meters,c.pricePerMeter));
  const additionalWorkSum = mtSumLines(state.additionalWork,w=>safeNonNegativeNumber(w.sum));
  const presetWorkSum = mtSumLines(state.presetWorks,w=>w.checked!==false?mtLine(safeWorkQuantity(w.qty),w.price):0);
  const cents=[callFee,tariff,equipmentSum,cablesSum,additionalWorkSum,presetWorkSum].reduce((v,x)=>v+mtCents(x),0);
  return {total:Number.isSafeInteger(cents)&&cents<=10000000000?cents/100:NaN, callFee, tariff,
    equipmentSum:mtMoney(equipmentSum), cablesSum:mtMoney(cablesSum), additionalWorkSum:mtMoney(additionalWorkSum), presetWorkSum:mtMoney(presetWorkSum)};
}

function callFeeLabelFor(type){
  return type === 'Ремонт' ? 'Виклик' : (type || 'Виклик');
}

function buildMixedPaymentItemsFromTicket(t){
  const items = [];
  const callFee=ticketDisplayCallFee(t);
  if(callFee>0) items.push({key:'callFee', label: callFeeLabelFor(t.type), amount:callFee});
  if(Number(t.tariff)>0) items.push({key:'tariff', label:'Тариф', amount: Number(t.tariff)});
  (t.equipment||[]).filter(e=>e.checked!==false).forEach(e=> items.push({key:'eq_'+e.id, label:e.label, amount:mtEquipmentAmount(t,e)}));
  (t.cables||[]).forEach(c=>{ const m=safeNonNegativeNumber(c.meters); if(m>0) items.push({key:'cab_'+c.id, label:`${c.label} (${m}м)`, amount:mtLine(m,c.pricePerMeter)}); });
  (t.presetWorks||[]).filter(w=>w.checked!==false).forEach(w=> items.push({key:'pw_'+w.id, label:w.label, amount:mtLine(safeWorkQuantity(w.qty),w.price)}));
  (t.additionalWork||[]).forEach((w,i)=>{ if(w.desc || w.sum) items.push({key:'aw_'+i, label:w.desc||'Робота', amount:safeNonNegativeNumber(w.sum)}); });
  return items;
}

function buildMixedPaymentBreakdownLines(t){
  if(t.payment !== 'Змішана' || !t.itemPayments) return [`   (готівка: ${fmtMoney(t.cashAmount)}, безготівка: ${fmtMoney(t.cardAmount)})`];
  const items = buildMixedPaymentItemsFromTicket(t);
  const cashItems = items.filter(it=> t.itemPayments[it.key]==='cash').map(it=>it.label);
  const cardItems = items.filter(it=> t.itemPayments[it.key]==='card').map(it=>it.label);
  return [
    `   💵 Готівка ${fmtMoney(t.cashAmount)}: ${cashItems.length ? cashItems.join(', ') : '—'}`,
    `   💳 Безготівка ${fmtMoney(t.cardAmount)}: ${cardItems.length ? cardItems.join(', ') : '—'}`
  ];
}

function mtAppendPricedRows(lines,s,isFree){
  (s.equipment||[]).filter(e=>e.checked!==false).forEach(e=>{
    if(!isFree&&e.price==null){lines.push(`🛠️ ${e.label}: ${e.consumption_qty??e.qty??1} шт. (ціна невідома)`);return;}
    if(e.priceBasis==='batch'||Number(e.consumption_qty??e.qty??1)!==Number(e.qty??1)){lines.push(`🛠️ ${e.label}: ${e.consumption_qty??e.qty??1} шт. = ${isFree?0:mtEquipmentAmount(s,e)} грн`);return;}
    lines.push(`🛠️ ${e.label}: ${e.consumption_qty??e.qty??1} шт. х ${isFree ? '0' : mtMoney(ticketEquipmentPrice(s,e))} грн`);
  });
  (s.cables||[]).forEach(c=>{
    const meters=safeNonNegativeNumber(c.meters),price=safeNonNegativeNumber(c.pricePerMeter);
    if(meters>0&&!isFree&&c.pricePerMeter==null){lines.push(`🔌 ${c.label}: ${meters}м (ціна невідома)`);return;}
    if(meters>0) lines.push(`🔌 ${c.label}: ${meters}м х ${isFree ? '0' : price}грн = ${isFree ? '0' : mtLine(meters,price)}грн`);
  });
  (s.presetWorks||[]).filter(w=>w.checked!==false).forEach(w=>{
    if(!isFree&&w.price==null){lines.push(`🔧 ${w.label}: ${w.qty||1} шт. (ціна невідома)`);return;}
    lines.push(`🔧 ${w.label}: ${w.qty||1} шт. х ${isFree ? '0' : mtMoney(w.price)} грн = ${isFree ? '0' : mtLine(w.qty||1,w.price)}грн`);
  });
}

function buildWorkSummaryLines(t){
  const lines = [];
  const isFree = t.payment === 'Безкоштовно';
  const callFee=ticketDisplayCallFee(t);
  if(t.macAddress) lines.push(`🔧 MAC ONU: ${t.macAddress}`);
  if(callFee>0) lines.push(`💎 ${callFeeLabelFor(t.type)}: ${isFree ? '0 грн' : fmtMoney(callFee)}`);
  if(Number(t.tariff)>0) lines.push(`💎 Тариф: ${isFree ? '0 грн' : fmtMoney(t.tariff)}`);
  mtAppendPricedRows(lines,t,isFree);
  (t.additionalWork||[]).forEach(w=>{ if(w.desc || w.sum) lines.push(`✏️ ${w.desc||'Робота'}: ${isFree ? '0 грн' : fmtMoney(w.sum)}`); });
  if(t.payment) lines.push(`💳 Оплата: ${t.payment}`);
  if(t.payment === 'Змішана') buildMixedPaymentBreakdownLines(t).forEach(l=> lines.push(l));
  if(t.note) lines.push(`📝 ${t.note}`);
  if(t.otherNote) lines.push(t.otherNote);
  return lines;
}

function buildTicketContent(s, total){
  const geoUrl=typeof MTToolsCore!=='undefined' ? MTToolsCore.googleMapsUrl(s) : (/^https:\/\//i.test(String(s.geoLink||''))?String(s.geoLink):'');
  if(s.type === 'Інше'){
    const lines = [globalThis.MTTicketIncident?.is(s)?`📋 ЗАЯВКА: МАСОВА АВАРІЯ`:`📋 НОТАТКА`];
    if(s.date) lines.push(`📅 ${s.date}${s.time ? ' '+s.time : ''}`);
    if(s.otherNote) lines.push(s.otherNote);
    if(geoUrl) lines.push(`🗺️ Геолокація: ${geoUrl}`);
    return lines.join('\n');
  }
  const lines = [];
  lines.push(`📋 ЗАЯВКА: ${(s.type||'').toUpperCase()}`);
  if(s.date) lines.push(`📅 ${s.date}${s.time ? ' '+s.time : ''}`);
  if((s.type === 'Підключення' || s.type === 'Ремонт') && s.contractNumber) lines.push(`📄 № дог.: ${s.contractNumber}`);
  if(s.city) lines.push(`🏙️ Місто: ${s.city}`);
  if(s.address) lines.push(`📍 Адреса: ${s.address}`);
  if(geoUrl) lines.push(`🗺️ Геолокація: ${geoUrl}`);
  if(s.clientName) lines.push(`👤 Клієнт: ${s.clientName}`);
  if(s.phone) lines.push(`📞 Тел: ${s.phone}`);
  if(s.macAddress) lines.push(`🔧 MAC ONU: ${s.macAddress}`);
  const onuSignal=normalizeOnuSignal(s.signal);
  if(onuSignal) lines.push(`📶 Сигнал ONU: ${onuSignal} dBm`);
  lines.push('------------------');
  const isFree = s.payment === 'Безкоштовно';
  const callFee=ticketDisplayCallFee(s);
  if(callFee>0) lines.push(`💎 ${callFeeLabelFor(s.type)}: ${isFree ? '0 грн' : fmtMoney(callFee)}`);
  if(s.tariff>0) lines.push(`💎 Тариф: ${isFree ? '0 грн' : fmtMoney(s.tariff)}`);
  mtAppendPricedRows(lines,s,isFree);
  (s.additionalWork||[]).forEach(w=>{ if(w.desc || w.sum) lines.push(`✏️ ${w.desc||'Робота'}: ${isFree ? '0 грн' : fmtMoney(w.sum)}`); });
  lines.push('------------------');
  if(s.payment) lines.push(`💳 Оплата: ${s.payment}`);
  if(s.payment === 'Змішана') buildMixedPaymentBreakdownLines(s).forEach(l=> lines.push(l));
  lines.push(`💵 ІТОГО: ${fmtMoney(total)}`);
  if(s.note) lines.push(`📝 ${s.note}`);
  return lines.join('\n');
}
