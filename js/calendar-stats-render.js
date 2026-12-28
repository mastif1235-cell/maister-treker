/* ---- Чистое построение календаря и текста отчёта по заявкам ---- */
function buildCalendarGridHtml({year, month, tickets, selectedDate, todayStr, formatDateValue}){
  const firstDow = (new Date(year, month, 1).getDay() + 6) % 7;
  const daysInMonth = new Date(year, month+1, 0).getDate();
  const counts = {};
  tickets.forEach(t=>{ counts[t.date] = (counts[t.date]||0)+1; });
  let html = DOW_NAMES.map(d=>`<div class="cal-dow">${d}</div>`).join('');
  for(let i=0;i<firstDow;i++) html += `<div class="cal-day empty"></div>`;
  for(let day=1; day<=daysInMonth; day++){
    const dateStr = formatDateValue(new Date(year, month, day));
    const isToday = dateStr===todayStr;
    const isSelected = dateStr===selectedDate;
    const hasTickets = counts[dateStr] > 0;
    html += `<button type="button" aria-pressed="${isSelected}" aria-label="${dateStr}" class="cal-day ${isToday?'today':''} ${isSelected?'selected':''}" data-date="${dateStr}">${day}${hasTickets?'<span class="dot"></span>':''}</button>`;
  }
  return html;
}

function buildMonthlyEquipmentLines(list,onuStats){
  const eqCounts = {}, cableMeters = {}, workCounts = {};
  let onuRepair=0,onuConnection=0;
  list.forEach(t=>{
    const selected=(t.equipment||[]).filter(e=>e.checked!==false);
    selected.forEach(e=>{ if(isTicketOnuEquipment(e)){const quantity=Number(e.consumption_qty??e.qty??1);if(t.type==='Підключення')onuConnection+=quantity;else if(t.type==='Ремонт')onuRepair+=quantity;}else eqCounts[e.label] = (eqCounts[e.label]||0) + safeNonNegativeNumber(e.consumption_qty??e.qty??1); });
    (t.cables||[]).forEach(c=>{ const m = Number(c.meters)||0; if(m>0) cableMeters[c.label] = (cableMeters[c.label]||0) + Math.round(m*1000); });
    (t.presetWorks||[]).forEach(w=>{ if(w.checked!==false) workCounts[w.label] = (workCounts[w.label]||0) + Math.round((Number(w.qty)||1)*1000); });
  });
  const lines = [];
  if(onuStats){onuConnection=onuStats.connection;onuRepair=onuStats.repair;}
  if(list.length)lines.push(`ONU на підключеннях — ${onuConnection} шт.`,`ONU на ремонтах — ${onuRepair} шт.`);
  Object.entries(eqCounts).sort((a,b)=>b[1]-a[1]).forEach(([label,c])=> lines.push(`${label} — ${Math.round(c*1000)/1000} шт.`));
  Object.entries(cableMeters).sort((a,b)=>b[1]-a[1]).forEach(([label,m])=> lines.push(`${label} — ${m/1000} м`));
  Object.entries(workCounts).sort((a,b)=>b[1]-a[1]).forEach(([label,q])=> lines.push(`${label} — ${q/1000} шт.`));
  return lines;
}

function buildTicketReportText({list, title, full, totals, formatMoney, onuStats, unknownLimit=Infinity}){
  const {count, total, cashTotal, cardTotal} = totals;
  let text = `ЗВІТ ${title.toUpperCase()}\nЗаявок: ${count}\n💵 Готівка: ${formatMoney(cashTotal)}\n💳 Безготівка: ${formatMoney(cardTotal)}\n💰 Загалом: ${formatMoney(total)}\n`;
  const missing=list.filter(t=>t.amountUnknown).length;
  if(missing)text+='Сума невідома для заявок: '+missing+' (не включено)\n';
  if(totals.unallocated){
    const amount=new Intl.NumberFormat('uk-UA',{maximumFractionDigits:2}).format(totals.unallocated);
    text += `↔ Різниця без рознесення за оплатою: ${amount} грн (не підтверджує надходження)\n`;
  }
  const materialLines = buildMonthlyEquipmentLines(list,onuStats);
  if(materialLines.length){
    text += `\n📦 Використано:\n`;
    materialLines.forEach(l=> text += `   • ${l}\n`);
  }
  if(onuStats?.unknown.length){
    text+=buildOnuReviewText(onuStats.unknown,unknownLimit);
  }
  text += `\n`;
  if(full){
    list.forEach((t,i)=> text += `━━━━━━━━━━━━━━━ ${i+1} ━━━━━━━━━━━━━━━\n${t.date} ${t.time}\n${t.content || (t.type+' — '+formatMoney(t.sum))}\n\n`);
  } else {
    list.forEach(t=> text += `${t.date} ${t.time} — ${t.type} — ${t.amountUnknown?'сума невідома':formatMoney(t.sum)}\n`);
  }
  return text;
}

function buildOnuReviewText(unknown,limit=Infinity){
  let text='\nПотребують перевірки ('+unknown.length+') — не включені в підтверджений облік:\n';
  for(const item of unknown.slice(0,limit)){
    const reason=item.reason==='UNKNOWN_TYPE'?'невизначений тип заявки':item.reason==='UNKNOWN_ONU_CONSUMPTION'?'непідтверджений фізичний розхід':'суперечливі дані обліку';
    text+='   • '+item.date+' '+item.time+' · ID '+item.ticket_id+' — '+reason+'\n';
  }
  if(unknown.length>limit)text+='   Показано '+limit+' із '+unknown.length+' позицій.\n';
  return text;
}
