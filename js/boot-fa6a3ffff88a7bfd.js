// js/reports-domain.js
function mtReportChronology(a,b,parsed){
  const day=t=>{const n=(parsed?parsed(t):parseDateStrict(t.date)).getTime();return Number.isFinite(n)?n:9e15;};
  return day(a)-day(b)||String(a.time||'').localeCompare(String(b.time||''))||String(a.id).localeCompare(String(b.id));
}
/* Canonical report/export/import maintenance workflows. */

function openExportModal(){
  openModal('Експорт для NotebookLM', `
    <div class="field">
      <label>Формат файлу</label>
      <select id="exportFormat"><option value="txt">TXT</option><option value="md">Markdown (.md)</option></select>
    </div>
    <div class="settings-row"><span class="sr-title">Включити статистику</span>
      <input type="checkbox" id="exportStats" checked style="width:20px;height:20px;"></div>
    <div class="settings-row"><label for="exportSafe">Лише тип робіт і сума без тексту заявок</label>
      <input type="checkbox" id="exportSafe" checked></div>
    <div class="settings-row"><span class="sr-title">Приховати телефони</span>
      <input type="checkbox" id="exportHidePhones" checked style="width:20px;height:20px;"></div>
    <button class="btn btn-accent btn-block" id="exportDownloadBtn" style="margin-top:14px;">Завантажити файл</button>
  `, {onOpen:(body)=>{
    document.getElementById('exportDownloadBtn').onclick = async()=>{
      const format = document.getElementById('exportFormat').value;
      const includeStats = document.getElementById('exportStats').checked;
      const hidePhones = document.getElementById('exportHidePhones').checked;
      const safe=document.getElementById('exportSafe').checked;
      if(!safe&&!await openConfirmModal({title:'Повний експорт',message:'Текст може містити імена, адреси, телефони й обладнання навіть із фільтром номерів. Зберегти файл?',confirmLabel:'Зберегти'}))return;
      downloadExport(format, includeStats, hidePhones, safe);
      closeModal();
    };
  }});
}

function downloadExport(format, includeStats, hidePhones, safe=true){
  const md = format==='md';
  let out = md ? `# Реєстр заявок — Майстер-Трекер\n\n` : `РЕЄСТР ЗАЯВОК — МАЙСТЕР-ТРЕКЕР\n\n`;
  const sorted = [...tickets].sort(mtReportChronology);
  sorted.forEach(t=>{
    if(safe){
      const kind=['Ремонт','Підключення','Інше','Монтаж','Діагностика'].includes(t.type)?t.type:'Інше';
      out+=(md?'- ':'')+kind+' — '+(t.amountUnknown?'сума невідома':fmtMoney(Number(t.sum)||0))+'\n';
      return;
    }
    let content = t.content || '';
    if(hidePhones) content = content.replace(/(\+?\d[\d\s\-\(\)]{6,}\d)/g, '[прихований номер]');
    // Порожні дата, час і тип не мають потрапляти в файл як «undefined».
    const stamp = [t.date, t.time].filter(Boolean).join(' ');
    const header = [stamp || '—', t.type].filter(Boolean).join(' — ');
    out += md ? `## ${header}\n\n${content}\n\n` : `=== ${header} ===\n${content}\n\n`;
  });
  if(includeStats){
    const totalSum = tickets.reduce((s,t)=>s+Math.round((Number(t.sum)||0)*100),0)/100;
    const statsText = `Усього заявок: ${tickets.length}\nЗагальна сума: ${fmtMoney(totalSum)}\nУсього змін: ${shifts.length}\n`;
    out += md ? `## Статистика\n\n${statsText}` : `=== СТАТИСТИКА ===\n${statsText}`;
  }
  const blob = new Blob([out], {type:'text/plain;charset=utf-8'});
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `master-tracker-export.${md?'md':'txt'}`;
  a.click();
  URL.revokeObjectURL(a.href);
  showToast('Файл експорту завантажено');
}

/* ---- Масовий імпорт ---- */
let mtLastBulkImportStats={imported:0,duplicates:0,rejected:0};
function openImportModal(){
  openModal('Масовий імпорт заявок', `
    <div class="field">
      <label>Вставте текст заявок (кожна заявка починається з рядка дати ДД.ММ.РРРР)</label>
      <textarea id="importTextarea" style="min-height:160px;"></textarea>
    </div>
    <button class="btn btn-accent btn-block" id="importRunBtn">Імпортувати</button>
  `, {onOpen:()=>{
    document.getElementById('importRunBtn').onclick = async ()=>{
      const text = document.getElementById('importTextarea').value;
      const button=document.getElementById('importRunBtn');
      if(button.disabled)return;
      button.disabled=true;
      let count;
      try{count=await runBulkImport(text);}finally{button.disabled=false;}
      if(count===null||!button.isConnected)return;
      const stats=mtLastBulkImportStats||{imported:count,duplicates:0,rejected:0};
      if(!stats.rejected)closeModal();
      const extras=[];
      if(stats.duplicates) extras.push(`дублікати (уже є в базі): ${stats.duplicates}`);
      if(stats.rejected) extras.push(`відхилено битих блоків: ${stats.rejected}`);
      showToast(`Імпортовано заявок: ${count}${extras.length?' · '+extras.join(' · '):''}`);
      renderTicketsScreen();
    };
  }});
}


async function mtBulkSave(){
  let ok=false;
  try{ok=await saveTickets();}catch(_error){}
  if(!ok || (typeof loadPendingTicketsFallback==='function'&&loadPendingTicketsFallback())){
    showToast(ok?'Зміни є лише в аварійній копії. Не закривайте застосунок.':'Запис не підтверджено. Не закривайте застосунок, звільніть місце й повторіть.');
    return false;
  }
  if(typeof syncTicketsSnapshot!=='undefined' && syncEngine && JSON.stringify(syncTicketsSnapshot)!==JSON.stringify(tickets)){
    showToast('Збережено локально. Запис черги не підтверджено.');return false;
  }
  return true;
}

async function dedupTickets(){
  if(!await openConfirmModal({title:'Прибрати дублікати заявок?',message:'Буде знайдено заявки з однаковою датою, часом і текстом та прибрано лише однозначні дублікати. Заявки з різними майстрами залишаться. Перед цим створюється локальний знімок бази.',confirmLabel:'Прибрати дублікати',danger:true})) return;
  const result=MTTicketTime.deduplicateTickets(tickets,Date.now());
  const protectedRows=tickets.filter(t=>t.massIncident||t.cablePendingMeasurements?.length||t.cableMeasurements?.length||
    t.photos?.length||t.photo||t.nodeWorkPointId||t.networkPointIds?.length||t.diagnosticHistory?.length);
  const protectedKeys=new Set(protectedRows.map(t=>JSON.stringify([t.date,t.time,t.content])));
  if(tickets.some(t=>result.removedIds.includes(String(t.id))&&protectedKeys.has(JSON.stringify([t.date,t.time,t.content])))){
    showToast('Заявки з вкладеннями, замірами або зв’язками залишено');return;
  }
  const linked=new Set((typeof naryadQueue==='undefined'?[]:naryadQueue).flatMap(n=>[n.ticketId,n.pendingTicketId]).map(String));
  for(const t of tickets)for(const r of t.massIncident?.rows||[]){for(const id of [r.ticketId,...(r.ticketIds||[])])if(id!=null)linked.add(String(id));}
  if(result.removedIds.some(id=>linked.has(String(id)))){showToast('Пов’язані заявки залишено без змін');return;}
  if(result.removedIds.length === 0){ showToast(result.ambiguousCount?'Неоднозначні дублікати залишено без змін':'Дублікатів не знайдено'); return; }
  if(!await backupLocalData())return;
  tickets = result.tickets;
  if(!await mtBulkSave()){renderTicketsScreen();return;}
  renderTicketsScreen();
  showToast(`Видалено дублікатів: ${result.removedIds.length}${result.ambiguousCount?`; неоднозначних залишено: ${result.ambiguousCount}`:''}. Синхронізація з хмарою...`);
  if(getScriptUrl()){
    if(!syncEngine){ showToast('Синхронізація тимчасово недоступна — зміни збережено локально'); return; }
    const ok = await syncEngine.flush();
    renderTicketsScreen();
    showToast(ok ? 'Синхронізацію завершено' : 'Синхронізація не вдалась — перевірте інтернет');
  }
}

async function repairCorruptedTickets(){
  if(!await openConfirmModal({title:'Полагодити заявки?',message:'Буде знайдено заявки з битими id/датою (залишились від старих тестів синхронізації). Текст заявок не зміниться, але id та дата таких записів буде перезаписано.',confirmLabel:'Полагодити',danger:true})) return;
  if(!await backupLocalData())return;
  // Розпізнаємо зіпсовані записи: id виглядає як рядок з toString() дати
  // JS (напр. "Fri Jul 10 2026 00:00:00 GMT+0300 (...)"). Такий рядок
  // МОЖНА розпарсити назад через new Date(...) — і саме так ми
  // відновлюємо справжню дату заявки. Якщо в полі date лежить схожий
  // «зіпсований» рядок з роком 1899 — це залишок часу (HH:MM), який
  // теж можна витягнути.
  const looksLikeDateToString = (v) => typeof v === 'string' && /^[A-Z][a-z]{2} [A-Z][a-z]{2} \d{2} \d{4}/.test(v);
  let repaired = 0, unfixable = 0;
  tickets.forEach(t=>{
    const idBroken = looksLikeDateToString(t.id);
    const dateBroken = looksLikeDateToString(t.date) || !/^\d{2}\.\d{2}\.\d{4}$/.test(t.date||'');
    const timeBroken = !/^\d{2}:\d{2}$/.test(t.time||'');
    if(!idBroken && !dateBroken && !timeBroken) return; // запис в нормі

    let newDate = null, newTime = null;
    if(idBroken){
      const d = new Date(t.id);
      if(!isNaN(d.getTime())) newDate = formatDate(d);
    }
    if(looksLikeDateToString(t.date)){
      const d = new Date(t.date);
      if(!isNaN(d.getTime())) newTime = formatTime(d);
    }
    if(newDate || newTime || idBroken){
      // Сучасний рядковий id — той самий підхід, що й у runBulkImport:
      // числові id минулого варіанту змішували типи (рядок-uuid ↔ число)
      // і залежали від годинника. Змінюємо id ЛИШЕ битих legacy-записів.
      t.id = (typeof MTSyncEngineRuntime!=='undefined' && MTSyncEngineRuntime.uuid)
        ? MTSyncEngineRuntime.uuid()
        : ('repair-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,10));
      if(newDate) t.date = newDate;
      else if(dateBroken) t.date = formatDate(new Date()); // не змогли відновити — ставимо сьогодні
      if(newTime) t.time = newTime;
      else if(timeBroken) t.time = formatTime(new Date());
      repaired++;
    } else {
      unfixable++;
    }
  });
  if(!await mtBulkSave()){renderTicketsScreen();return;}
  renderTicketsScreen();
  showToast(`Полагоджено: ${repaired}${unfixable ? `, не вдалось: ${unfixable}` : ''}. Синхронізація з хмарою...`);
  if(getScriptUrl()){
    if(!syncEngine){ showToast('Синхронізація тимчасово недоступна — зміни збережено локально'); return; }
    const ok = await syncEngine.flush();
    renderTicketsScreen();
    showToast(ok ? 'Синхронізацію завершено' : 'Синхронізація не вдалась — перевірте інтернет');
  }
}

function mtBulkImportKey(t){
  return JSON.stringify([t?.date,t?.time,String(t?.content||'').replace(/\r\n?/g,'\n').trim(),t?.amountUnknown?'?':String(t?.sum??0)]);
}
function mtImportAmount(content){
  // The app prints «💵 ІТОГО». An invalid or conflicting total is not a free job.
  let total=null;
  for(const line of content.split(/\r?\n/)){
    const marker=/(?:^|[^\p{L}\p{N}_])(?:(?:ВСЬОГО|Сума)(?:\s*:|\s+(?=\d))|[ІИ]ТОГО\s*:)/iu.exec(line);
    if(!marker){
      if(/(?:^|[^\p{L}\p{N}_])[ІИ]ТОГО(?:$|[^\p{L}])/iu.test(line))return null;
      continue;
    }
    const amount=line.slice(marker.index+marker[0].length).trim();
    const money=amount.match(/^(\d{1,3}(?:[ \u00a0\u202f]\d{3})+|\d+)(?:[.,](\d{1,2}))?\s*(?:грн\.?|₴|UAH)?$/iu);
    if(!money)return null;
    const cents=Number(money[1].replace(/\s/g,''))*100+Number((money[2]||'').padEnd(2,'0'));
    if(cents>1e10||!Number.isSafeInteger(cents)||(total!==null&&total!==cents))return null;
    total=cents;
  }
  return total===null?undefined:total/100;
}
function mtBulkImportDateIsValid(date){
  const m=/^(\d{2})\.(\d{2})\.(\d{4})$/.exec(String(date||''));
  if(!m) return false;
  const d=+m[1], mo=+m[2]-1, y=+m[3];
  if(y===0) return false;
  const dt=new Date(0);
  dt.setUTCFullYear(y,mo,d);
  return dt.getUTCFullYear()===y && dt.getUTCMonth()===mo && dt.getUTCDate()===d;
}
const MT_BULK_IMPORT_MAX=1000, MT_BULK_IMPORT_MAX_CONTENT=20000;
async function runBulkImport(text){
  mtLastBulkImportStats={imported:0,duplicates:0,rejected:0};
  if(!text.trim()) return 0;
  const dateRe = /^(\d{2}\.\d{2}\.\d{4})/;
  const lines = text.split('\n');
  const blocks = [];
  let current = null;
  lines.forEach(line=>{
    if(dateRe.test(line.trim())){
      if(current) blocks.push(current);
      current = {date: line.trim().match(dateRe)[1], lines:[line.trim()]};
    } else if(current){
      current.lines.push(line);
    }
  });
  if(current) blocks.push(current);
  // Фікс аудиту: без меж один великий вставлянний файл міг нагнати десятки
  // тисяч карток у базу і в журнал синхронізації однією дією.
  if(blocks.length > MT_BULK_IMPORT_MAX){
    mtLastBulkImportStats.rejected = blocks.length - MT_BULK_IMPORT_MAX;
    blocks.length = MT_BULK_IMPORT_MAX;
  }
  let imported = 0, duplicates = 0;
  const existingKeys=new Set(tickets.map(mtBulkImportKey));
  const batchKeys=new Set();
  blocks.forEach(b=>{
    const content = b.lines.join('\n').trim();
    if(!content) return;
    // Реальна дата, а не лише формат: 31.02.2026 не має народити «заявку».
    if(!mtBulkImportDateIsValid(b.date)){ mtLastBulkImportStats.rejected++; return; }
    if(content.length > MT_BULK_IMPORT_MAX_CONTENT){ mtLastBulkImportStats.rejected++; return; }
    const sum=mtImportAmount(content);
    if(sum===null){mtLastBulkImportStats.rejected++;return;}
    const timeMatch = content.match(/(\d{2}:\d{2})/);
    const t = blankTicketObject();
    // Стабільний унікальний id замість Date.now()+лічильника: числові id
    // минулого варіанту створювали колізії з заявками, збереженими того ж
    // мілісекундного зрізу, і змішували типи id (рядок-uuid ↔ число).
    t.id = (typeof MTSyncEngineRuntime!=='undefined' && MTSyncEngineRuntime.uuid)
      ? MTSyncEngineRuntime.uuid()
      : ('bulk-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,10));
    t.date = b.date;
    t.time = timeMatch ? timeMatch[1] : '';
    t.content = content;
    t.sum = sum??null;
    if(sum===undefined)t.amountUnknown=true;
    t.type = 'Імпорт';
    const key=mtBulkImportKey(t);
    if(existingKeys.has(key) || batchKeys.has(key)){ duplicates++; return; }
    batchKeys.add(key);
    tickets.push(t);
    imported++;
  });
  mtLastBulkImportStats.imported=imported;
  mtLastBulkImportStats.duplicates=duplicates;
  if(!await mtBulkSave()){mtLastBulkImportStats.imported=0;return null;}
  if(imported && getScriptUrl() && syncEngine){
    try{if(!await syncEngine.flush())showToast('Збережено локально. Перевірте чергу синхронізації.');}
    catch(_error){showToast('Збережено локально. Синхронізація не завершена.');}
  }
  return imported;
}/* ---- Звіти ---- */
let mtReportState={range:'day',anchor:null};
let mtReportRenderRevision=0;
let mtLocalReportProjection=null;
function openReportModal(){
  openModal('Звіти', `
    <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-bottom:12px;">
      <button class="btn" data-rep="day">За день</button>
      <button class="btn" data-rep="week">За тиждень</button>
      <button class="btn" data-rep="month">За місяць</button>
      <button class="btn" data-rep="year">За рік</button>
      <button class="btn" style="grid-column:1/-1" data-rep="all">За весь час</button>
    </div>
    <div id="reportNavRow" style="display:flex; align-items:center; gap:8px; margin-bottom:10px;">
      <button type="button" class="btn" id="reportPrevBtn" aria-label="Попередній період" style="flex:0 0 46px;">←</button>
      <span id="reportPeriodLabel" style="flex:1; text-align:center; font-size:13.5px; font-weight:600; color:var(--text);"></span>
      <button type="button" class="btn" id="reportNextBtn" aria-label="Наступний період" style="flex:0 0 46px;">→</button>
    </div>
    <label class="row" style="align-items:center; gap:8px; margin-bottom:10px; font-size:13px; color:var(--text-dim);">
      <input type="checkbox" id="reportFullToggle"> Повний текст кожної заявки (а не короткий рядок)
    </label>
    <div id="reportOutput"></div>
    <div class="field" style="margin-top:12px;">
      <label for="reportCommentInput">Коментар до звіту</label>
      <textarea id="reportCommentInput" rows="4" placeholder="Необов’язковий коментар"></textarea>
    </div>
    <div class="row wrap" style="margin-top:10px;">
      <button class="btn btn-accent" id="copyReportBtn" style="flex:1 1 45%;">📄 Копіювати</button>
      <button class="btn" id="shareReportBtn" style="flex:1 1 45%;">📤 Надіслати</button>
    </div>
  `, {onOpen:(body)=>{
    mtReportState={range:'day',anchor:currentTicketDate};
    body.querySelectorAll('[data-rep]').forEach(btn=>{
      btn.onclick = ()=>{
        mtReportState.range = btn.dataset.rep;
        renderReport(mtReportState.range);
      };
    });
    // ←/→: зсув якоря на ±1 ОБРАНИЙ період; перерахунок одразу, без повторного
    // натискання кнопки періоду чи перевідкриття модалки.
    const shiftReport=(dir)=>{
      if(mtReportState.range==='all')return;
      mtReportState.anchor=shiftReportAnchor(mtReportState.range, mtReportState.anchor||currentTicketDate, dir);
      renderReport(mtReportState.range);
    };
    document.getElementById('reportPrevBtn').addEventListener('click', ()=>shiftReport(-1));
    document.getElementById('reportNextBtn').addEventListener('click', ()=>shiftReport(1));
    document.getElementById('reportFullToggle').addEventListener('change', ()=> renderReport(mtReportState.range));

    renderReport('day');
  }});
}

async function renderReport(range){
  const revision=++mtReportRenderRevision,source=tickets,version=typeof ticketsRevision==='undefined'?null:ticketsRevision;
  const comment=document.getElementById('reportCommentInput');
  if(comment)comment.oninput=null;
  const dates=new Map();
  const parsed=t=>{
    if(!dates.has(t.date))dates.set(t.date,parseDateStrict(t.date));
    return dates.get(t.date);
  };
  for(const id of ['copyReportBtn','shareReportBtn']){const button=document.getElementById(id);if(button)button.onclick=null;}
  // v91.32: усі періоди рахуються від якоря mtReportState.anchor (за замовчуванням
  // — обрана дата заявок). Сам якір ←/→ зсувають; розрахунки сум не змінено.
  const anchorStr = mtReportState.anchor || currentTicketDate;
  const ref = parseDateStrict(anchorStr);
  let list;
  let title;
  if(range==='day'){
    list = ticketsForDate(anchorStr); title = `за ${anchorStr}`;
  } else if(range==='week'){
    const start = new Date(ref); start.setDate(start.getDate() - 6);
    list = tickets.filter(t=>{ const d=parsed(t); return d>=start && d<=ref; }); title = 'за '+reportPeriodLabel(range,anchorStr);
  } else if(range==='month'){
    list = tickets.filter(t=>parsed(t).getMonth()===ref.getMonth()&&parsed(t).getFullYear()===ref.getFullYear()); title = 'за '+reportPeriodLabel(range,anchorStr);
  } else if(range==='year'){
    list=tickets.filter(t=>parsed(t).getFullYear()===ref.getFullYear());
    title='за '+reportPeriodLabel(range,anchorStr);
  } else {
    list = [...tickets]; title = 'за весь час';
  }
  const invalidCount=tickets.filter(t=>!Number.isFinite(parsed(t).getTime())).length;
  if(invalidCount){
    list=list.filter(t=>Number.isFinite(parsed(t).getTime()));
    title+=' · Без дійсної дати поза звітом: '+invalidCount;
  }
  const navRow=document.getElementById('reportNavRow');
  if(navRow)navRow.style.display = range==='all' ? 'none' : 'flex';
  const labelEl=document.getElementById('reportPeriodLabel');
  if(labelEl)labelEl.textContent = reportPeriodLabel(range, anchorStr);
  let onuStats;
  try{
    const projection=mtLocalReportProjection||(mtLocalReportProjection=await import('./dispatcher-report-projection.mjs'));
    if(revision!==mtReportRenderRevision||!document.getElementById('reportOutput'))return;
    // Display-time computation only: no save, enqueue, sync or report rebuild.
    list=list.filter(t=>!projection.LOCAL_REPORT_TEST_IDS.includes(String(t.id)));
    onuStats=projection.localOnuStatistics(list,globalThis.MTDispatcherReportCore);
  }catch(_){
    if(revision===mtReportRenderRevision&&document.getElementById('reportOutput')){
      document.getElementById('reportOutput').textContent='Не вдалося обчислити локальну статистику. Дані не змінено. Спробуйте відкрити звіт ще раз.';
      for(const id of ['copyReportBtn','shareReportBtn']){const button=document.getElementById(id);if(button)button.onclick=null;}
    }
    return;
  }
  list = list.sort((a,b)=>mtReportChronology(a,b,parsed));
  const totals = calculateTicketReportTotals(list);
  const full = document.getElementById('reportFullToggle')?.checked;
  const unknownLimit=8;
  const shortened=onuStats.unknown.length>unknownLimit;
  const build=limit=>buildTicketReportText({list,title,full,totals,formatMoney:fmtMoney,onuStats,unknownLimit:limit});
  // The blank line before Коментар resets the redactor's line continuation.
  const base=dispatcherForwardText(build(unknownLimit));
  const suffix=()=>{
    const clean=dispatcherForwardText(appendTicketReportComment('',comment?.value));
    return clean&&base?'\n'+clean:clean;
  };
  const reportText=limit=>dispatcherForwardText(appendTicketReportComment(build(limit),comment?.value));
  let text=base+suffix();
  const out=document.getElementById('reportOutput');
  out.innerHTML='<div class="report-text">'+escapeHtml(base)+'</div>';
  const tail=out.querySelector?.('.report-text')?.appendChild?.(document.createTextNode(suffix()));
  if(!tail)out.innerHTML='<div class="report-text">'+escapeHtml(text)+'</div>';
  if(comment)comment.oninput=()=>{
    if(revision!==mtReportRenderRevision)return;
    if(source!==tickets||version!==(typeof ticketsRevision==='undefined'?null:ticketsRevision)||
        anchorStr!==(mtReportState.anchor||currentTicketDate)||range!==mtReportState.range||
        full!==document.getElementById('reportFullToggle')?.checked)return renderReport(mtReportState.range);
    const next=suffix();
    text=base+next;
    if(tail)tail.data=next;
    else out.querySelector('.report-text').textContent=text;
  };
  if(shortened){
    const details=document.createElement('details');
    details.innerHTML='<summary>Усі позиції для перевірки ONU ('+onuStats.unknown.length+')</summary>'+
      '<div class="report-text"></div><button type="button" class="btn">Копіювати звіт з усім переліком ONU</button>';
    const entries=details.querySelector('.report-text');
    details.addEventListener('toggle',()=>{
      if(details.open&&!entries.textContent)entries.textContent=buildOnuReviewText(onuStats.unknown).trim();
    });
    details.querySelector('button').onclick=async()=>{
      try{await navigator.clipboard.writeText(reportText(Infinity));showToast('Звіт з усім переліком ONU скопійовано');}
      catch(_){showToast('Не вдалося скопіювати');}
    };
    out.appendChild(details);
  }
  const copy=document.getElementById('copyReportBtn');
  const share=document.getElementById('shareReportBtn');
  copy.textContent=shortened?'📄 Копіювати стислий звіт':'📄 Копіювати';
  share.textContent=shortened?'📤 Надіслати стислий звіт':'📤 Надіслати';
  copy.onclick = async ()=>{
    try{ await navigator.clipboard.writeText(text); showToast('Звіт скопійовано'); }
    catch(e){ showToast('Не вдалося скопіювати'); }
  };
  share.onclick = async ()=>{
    try{
      if(navigator.share){ await navigator.share({title:'Звіт', text}); }
      else { await navigator.clipboard.writeText(text); showToast('Поділитися недоступне — текст скопійовано'); }
    }catch(e){ if(e.name!=='AbortError') showToast('Не вдалося надіслати'); }
  };
}

;
// js/settings-domain.js
/* Canonical settings UI and catalog orchestration. */

function backfillAddressDictionariesFromTickets(){
  if(typeof MTAddressBook!=='undefined'){
    if(mtAddressBookChange(book=>{
      for(const ticket of tickets)if(typeof ticket.city==='string'&&ticket.city.trim())MTAddressBook.remember(book,ticket.city,typeof ticket.street==='string'?ticket.street:'');
    })){renderCityMgmtList();showToast('Адреси додано. Заявки не змінено; неоднозначні міста пропущено.');}
    return;
  }
  if(!settings.cities) settings.cities = [];
  if(!settings.streets) settings.streets = {};
  let addedCities = 0, addedStreets = 0;
  tickets.forEach(t=>{
    const city = (t.city||'').trim();
    const street = (t.street||'').trim();
    if(!city) return;
    if(!settings.cities.includes(city)){ settings.cities.push(city); addedCities++; }
    if(street){
      if(!settings.streets[city]) settings.streets[city] = [];
      if(!settings.streets[city].includes(street)){ settings.streets[city].push(street); addedStreets++; }
    }
  });
  saveSettings();
  renderCityMgmtList();
  showToast(addedCities || addedStreets ? `Додано міст: ${addedCities}, вулиць: ${addedStreets}` : 'Нічого нового не знайдено — довідники вже актуальні');
}
/* ---- Повний бекап у JSON (для перенесення на інший телефон або власне
   збереження на випадок втрати кешу/даних) ---- */

function showAppsScriptModal(){
  openModal('Код Apps Script', `
    <div class="report-text">${escapeHtml(APPS_SCRIPT_CODE)}</div>
    <button class="btn btn-accent btn-block" id="copyScriptBtn" style="margin-top:10px;">Копіювати код</button>
  `, {onOpen:()=>{
    document.getElementById('copyScriptBtn').onclick = async ()=>{
      try{ await navigator.clipboard.writeText(APPS_SCRIPT_CODE); showToast('Код скопійовано'); }
      catch(e){ showToast('Не вдалося скопіювати'); }
    };
  }});
}

function bindSettingsScreen(){
  bindSettingsLocalListsControls();
  document.getElementById('mtCableVoiceEngineSetting')?.addEventListener('change',e=>{
    const prior=settings.cableMeterVoiceEngine;settings.cableMeterVoiceEngine=e.target.value==='vosk'?'vosk':'tiny';
    try{if(saveSettings()===false)throw Error('storage');}catch{settings.cableMeterVoiceEngine=prior;e.target.value=prior==='vosk'?'vosk':'tiny';showToast('Не вдалося зберегти розпізнавання.');}
  });
  document.getElementById('mtCableVoiceLanguageSetting')?.addEventListener('change',e=>{
    const prior=settings.cableMeterVoiceLanguage;settings.cableMeterVoiceLanguage=e.target.value==='uk-UA'?'uk-UA':'ru-RU';
    try{if(saveSettings()===false)throw Error('storage');}catch{settings.cableMeterVoiceLanguage=prior;e.target.value=prior==='uk-UA'?'uk-UA':'ru-RU';showToast('Не вдалося зберегти мову лічильника.');}
  });
  document.getElementById('backfillAddrBtn').addEventListener('click', backfillAddressDictionariesFromTickets);
  bindSettingsCoworkerControls();

  document.getElementById('hourlyRateInput').addEventListener('change', e=>{
    const rate=mtPriceInput(e.target);if(!Number.isFinite(rate))return;settings.hourlyRate = rate; saveSettings(); renderShiftStats();
  });
  /* NEW (💰 Ціни): старий блок «Ціни за замовчуванням» прибрано з екрана —
     він дублював ті самі три ціни, що й розділ «💰 Ціни», і було незрозуміло,
     де саме їх міняти. Єдине джерело правди не змінилось: це ті самі поля
     settings.defaultRepairCallFee / defaultTariff / defaultConnectFee, які
     тепер редагуються рівно в одному місці — у розділі «💰 Ціни». */
  document.getElementById('themeSwitch').addEventListener('change', e=>{
    settings.theme = e.target.checked ? 'dark' : 'light';
    saveSettings(); applyTheme();
  });
  document.getElementById('winterThemeSwitch')?.addEventListener('change',e=>{
    const prior=settings.winterThemeEnabled;
    settings.winterThemeEnabled=e.target.checked===true;
    try{
      if(saveSettings()===false)throw Error('storage');
    }catch(_error){
      settings.winterThemeEnabled=prior;
      showToast('Не вдалося зберегти тему.');
    }
    applyTheme();
  });
  document.querySelectorAll('[data-settings-theme]').forEach(btn=>btn.addEventListener('click',()=>{
    const theme=btn.dataset.settingsTheme;if(!['light','dark','winter'].includes(theme))return;
    const prior={theme:settings.theme,winter:settings.winterThemeEnabled};
    if(theme==='winter')settings.winterThemeEnabled=true;
    else{settings.theme=theme;settings.winterThemeEnabled=false;}
    try{if(saveSettings()===false)throw Error('storage');}
    catch(_error){settings.theme=prior.theme;settings.winterThemeEnabled=prior.winter;showToast('Не вдалося зберегти тему.');}
    applyTheme();
  }));
  document.getElementById('settingsRestoreFileBtn')?.addEventListener('click',mtSettingsRestoreFileChooser);
  // NEW: захист входу
  document.getElementById('appLockToggle').addEventListener('change', async e=>{
    if(e.target.checked){
      e.target.checked = false; // вмикаємо лише після того, як пароль реально встановлено
      openSetPasswordModal(true);
    } else {
      if(!await openConfirmModal({title:'Вимкнути захист входу?',message:'Пароль і налаштований відбиток буде видалено з цього пристрою.',confirmLabel:'Вимкнути захист',danger:true})){ e.target.checked = true; return; }
      settings.appLockEnabled = false;
      settings.appLockPasswordHash = '';
      settings.appLockPasswordKdf = '';
      settings.appLockPasswordSalt = '';
      settings.appLockPasswordIterations = 0;
      settings.appLockPasswordVerifier = '';
      settings.appLockBiometricEnabled = false;
      settings.appLockCredentialId = '';
      saveSettings();
      renderSettingsScreen();
    }
  });
  document.getElementById('appLockChangePwBtn').addEventListener('click', ()=> openSetPasswordModal(false));
  document.getElementById('appLockBiometricToggle').addEventListener('change', async e=>{
    if(e.target.checked){
      const ok = await registerBiometricCredential();
      if(ok){ settings.appLockBiometricEnabled = true; saveSettings(); showToast('✅ Відбиток налаштовано'); }
      else{ e.target.checked = false; }
    } else {
      settings.appLockBiometricEnabled = false;
      settings.appLockCredentialId = '';
      saveSettings();
    }
  });
  document.getElementById('scriptUrlInput').addEventListener('input', e=>{
    settings.scriptUrl = e.target.value.trim(); saveSettings();
    if(typeof syncEngine!=='undefined'&&syncEngine?.state?.authPaused)void syncEngine.resetAuthorization().catch(()=>showToast('Не вдалося поновити чергу'));
  });
  document.getElementById('syncHmacSecretInput').addEventListener('input', e=>{
    settings.syncHmacSecret = e.target.value.trim(); saveSettings();
    if(typeof syncEngine!=='undefined'&&syncEngine?.state?.authPaused)void syncEngine.resetAuthorization().catch(()=>showToast('Не вдалося поновити чергу'));
  });
  // NEW: налаштування Telegram-бота
  document.getElementById('tgBotTokenInput').addEventListener('input', e=>{
    settings.tgBotToken = e.target.value.trim(); saveSettings();
  });
  document.getElementById('tgBackupChatIdInput').addEventListener('input', e=>{
    settings.tgBackupChatId = e.target.value.trim(); saveSettings();
  });
  // NEW: два іменованих диспетчери — окремі поля імені й chat_id для кожного
  document.getElementById('tgDisp1NameInput').addEventListener('input', e=>{
    if(!settings.tgDispatchers) settings.tgDispatchers = [{name:'',chatId:''},{name:'',chatId:''}];
    settings.tgDispatchers[0].name = e.target.value.trim(); saveSettings();
  });
  document.getElementById('tgDisp1ChatIdInput').addEventListener('input', e=>{
    if(!settings.tgDispatchers) settings.tgDispatchers = [{name:'',chatId:''},{name:'',chatId:''}];
    settings.tgDispatchers[0].chatId = e.target.value.trim(); saveSettings();
  });
  document.getElementById('tgDisp2NameInput').addEventListener('input', e=>{
    if(!settings.tgDispatchers) settings.tgDispatchers = [{name:'',chatId:''},{name:'',chatId:''}];
    settings.tgDispatchers[1].name = e.target.value.trim(); saveSettings();
  });
  document.getElementById('tgDisp2ChatIdInput').addEventListener('input', e=>{
    if(!settings.tgDispatchers) settings.tgDispatchers = [{name:'',chatId:''},{name:'',chatId:''}];
    settings.tgDispatchers[1].chatId = e.target.value.trim(); saveSettings();
  });
  document.getElementById('tgMyChatIdInput').addEventListener('input', e=>{
    settings.tgMyChatId = e.target.value.trim(); saveSettings();
  });
  document.getElementById('tgTestBtn').addEventListener('click', ()=> sendTelegramTestMessage(settings.tgBackupChatId, 'група-архів'));
  document.getElementById('tgTestDisp1Btn').addEventListener('click', ()=>{
    const d = settings.tgDispatchers && settings.tgDispatchers[0];
    if(!d || !d.chatId){ showToast('Спочатку заповніть Chat ID диспетчера 1'); return; }
    sendTelegramTestMessage(d.chatId, d.name || 'диспетчер 1');
  });
  document.getElementById('tgTestDisp2Btn').addEventListener('click', ()=>{
    const d = settings.tgDispatchers && settings.tgDispatchers[1];
    if(!d || !d.chatId){ showToast('Спочатку заповніть Chat ID диспетчера 2'); return; }
    sendTelegramTestMessage(d.chatId, d.name || 'диспетчер 2');
  });
  document.getElementById('tgTestMonthlyBtn').addEventListener('click', sendMonthlyTelegramReportNow);
  document.getElementById('tgBulkExportBtn').addEventListener('click', bulkExportTicketsToTelegram);
  document.getElementById('tgResyncAllBtn').addEventListener('click', resyncAllTicketsToTelegram);
  document.getElementById('tgRestoreOneBtn').addEventListener('click', showRestoreFromTelegramModal);
  document.getElementById('shiftsScriptUrlInput').addEventListener('input', e=>{
    settings.shiftsScriptUrl = e.target.value.trim(); saveSettings();
  });
  document.getElementById('vizitkaUrlInput').addEventListener('input', e=>{
    settings.vizitkaUrl = e.target.value.trim(); saveSettings();
  });
  document.getElementById('loadCloudBtn').addEventListener('click', ()=>restoreFromGoogleSheets('tickets'));
  document.getElementById('restoreCloudBtn').addEventListener('click', ()=>restoreFromGoogleSheets('tickets'));
  document.getElementById('sendAllBtn').addEventListener('click', sendAllToCloud);
  document.getElementById('fullPushLocalDbBtn').addEventListener('click', e => mtSyncFullPushLocalDatabase({ button: e.currentTarget }));
  document.getElementById('loadShiftsCloudBtn').addEventListener('click', ()=>restoreFromGoogleSheets('shifts'));
  document.getElementById('restoreShiftsCloudBtn').addEventListener('click', ()=>restoreFromGoogleSheets('shifts'));
  document.getElementById('sendShiftsAllBtn').addEventListener('click', sendShiftsToCloud);
  document.getElementById('restoreFromSheetsBtn').addEventListener('click', ()=>restoreFromGoogleSheets('both'));
  document.getElementById('showScriptBtn').addEventListener('click', showAppsScriptModal);
  document.getElementById('exportJsonBtn').addEventListener('click', ()=>exportJsonBackup());
  document.getElementById('shareRecoveryBackupBtn').addEventListener('click', ()=>exportJsonBackup({share:true}));
  document.getElementById('resumeBackupSyncBtn').addEventListener('click', ()=>mtResumeBackupSync());
  document.getElementById('downloadExternalBackupNowBtn').addEventListener('click', ()=> downloadExternalDailyBackup());
  document.getElementById('openOfflineMapSettingsBtn').addEventListener('click', openOfflineMapSettings);
  const markerPanel=document.getElementById('mapMarkerPreferencesEditor')?.closest?.('details');
  markerPanel?.addEventListener('toggle',()=>{
    if(markerPanel.open)renderMapMarkerPreferences();
  });
  document.getElementById('mapMarkerPreferencesEditor').addEventListener('click', event=>{
    const button=event.target.closest('[data-marker-category]');if(!button)return;
    const category=button.dataset.markerCategory,prefs=normalizeMapMarkerPreferences(settings.mapMarkerPreferences,settings.mapMarkerPreset),item=prefs[category];if(!item)return;
    if(button.dataset.markerShape)item.shape=MAP_MARKER_SHAPES.includes(button.dataset.markerShape)?button.dataset.markerShape:item.shape;
    if(button.dataset.markerSize)item.size=MAP_MARKER_SIZES.includes(button.dataset.markerSize)?button.dataset.markerSize:item.size;
    settings.mapMarkerPreferences=prefs;saveSettings();renderMapMarkerPreferences();showToast('Вигляд мітки збережено');
  });
  document.getElementById('mapTilerKeyToggleBtn').addEventListener('click', ()=>{
    const input=document.getElementById('mapTilerKeyInput');
    input.type=input.type==='password'?'text':'password';
  });
  document.getElementById('mapTilerKeySaveBtn').addEventListener('click', ()=>{
    const input=document.getElementById('mapTilerKeyInput'),key=input.value.trim();
    if(!key){showToast('Вставте MapTiler API key');return;}
    if(!window.MTMapTilerLocal?.saveKey?.(key)){showToast('Не вдалося зберегти ключ на цьому пристрої');return;}
    input.value='';input.type='password';renderSettingsScreen();showToast('✅ Ключ збережено на цьому пристрої');
  });
  document.getElementById('mapTilerKeyClearBtn').addEventListener('click', async ()=>{
    if(!window.MTMapTilerLocal?.hasKey?.())return;
    if(!await openConfirmModal({title:'Очистити ключ MapTiler?',message:'Ключ буде видалено лише з цього пристрою. Звичайна карта залишиться доступною.',confirmLabel:'Очистити',danger:true}))return;
    window.MTMapTilerLocal.clearKey();window.MTMapTilerLocal.saveLayer('map');
    const input=document.getElementById('mapTilerKeyInput');input.value='';input.type='password';
    renderSettingsScreen();showToast('Ключ очищено. Звичайна карта залишається доступною');
  });
  document.getElementById('backupPasswordSaveBtn').addEventListener('click', saveBackupPasswordCredential);
  document.getElementById('backupPasswordChangeBtn').addEventListener('click', saveBackupPasswordCredential);
  document.getElementById('backupPasswordForgetBtn').addEventListener('click', forgetBackupPasswordCredential);
  document.getElementById('importJsonBtn').addEventListener('click', ()=> document.getElementById('jsonImportInput').click());
  document.getElementById('jsonImportInput').addEventListener('change', (e)=>{
    const file = e.target.files[0];
    handleJsonImportFile(file);
    e.target.value = ''; // щоб можна було обрати той самий файл повторно
  });
  document.getElementById('exportBtn').addEventListener('click', openExportModal);
  document.getElementById('importBtn').addEventListener('click', openImportModal);
  document.getElementById('repairTicketsBtn').addEventListener('click', repairCorruptedTickets);
  document.getElementById('dedupTicketsBtn').addEventListener('click', dedupTickets);
  document.getElementById('restoreBackupBtn').addEventListener('click', restoreFromBackup);
  // NEW: щоденні бекапи — завантажити як файл або відновити прямо з обраного дня
  document.getElementById('dailyBackupList').addEventListener('click', e=>{
    const dlBtn = e.target.closest('.daily-backup-download-btn');
    const restBtn = e.target.closest('.daily-backup-restore-btn');
    if(dlBtn) downloadDailyBackup(dlBtn.dataset.date);
    if(restBtn) restoreDailyBackup(restBtn.dataset.date);
  });
  document.getElementById('deletedTicketsList').addEventListener('click', e=>{
    const restoreBtn = e.target.closest('.restore-trash-btn');
    const purgeBtn = e.target.closest('.purge-trash-btn');
    if(restoreBtn) Promise.resolve(restoreDeletedTicket(restoreBtn.dataset.deletedAt)).catch(error=>globalThis.MTSafeError?.reportError?.(error,{scope:'trash-restore'}));
    if(purgeBtn) Promise.resolve(purgeDeletedTicket(purgeBtn.dataset.deletedAt)).catch(error=>globalThis.MTSafeError?.reportError?.(error,{scope:'trash-purge'}));
  });
  document.getElementById('clearAllBtn').addEventListener('click', async ()=>{
    if(!await openConfirmModal({title:'Очистити всю базу?',message:'Усі заявки, зміни та локальні фото буде видалено без можливості відновлення. Перед видаленням буде створено доступну локальну резервну копію.',confirmLabel:'Видалити всі дані',danger:true}))return;
    if(!await backupLocalData())return;
    const oldShifts=shifts,oldTickets=tickets;
    const retained=deletedTickets.concat(typeof toolsPhotoOwnerRecords==='function'?toolsPhotoOwnerRecords():[]);
    try{
      const draft=await readTicketDraft();
      if(draft?.state)retained.push(draft.state);
    }catch(_error){showToast('Перевірте чернетку перед очищенням');return;}
    tickets = [];
    if(!await mtBulkSave()){renderTicketsScreen();return;}
    shifts=[];
    if(!await saveShiftsSafely()){
      shifts=oldShifts;renderTicketsScreen();
      showToast('Очищення неповне. Фото залишено. Перевірте копію до очищення.');return;
    }
    const cleanup=await deleteUnreferencedTicketPhotos(oldTickets,retained);
    if(!cleanup.ok){showToast('Деякі фото залишилися у сховищі');renderTicketsScreen();renderShiftsScreen();return;}
    showToast('Видалення поставлено в безпечну пооб’єктну чергу; full sync не використовується');
    renderTicketsScreen(); renderShiftsScreen();
    showToast('Базу очищено');
  });

  bindSettingsCatalogControls();
}

/* ---------- Захист входу (пароль + опційно відбиток пальця) ----------
   Важливо чесно розуміти рівень захисту: це бар'єр від чужого погляду на
   екран (загублений/вкрадений телефон), а НЕ криптографічний захист від
   технічного втручання — будь-хто з доступом до консолі розробника в
   цьому ж браузері технічно може обійти екран блокування. Пароль
   зберігається як SHA-256 хеш, а не відкритим текстом, щоб він хоча б не
   був видний людині, яка просто відкриє налаштування чи експортований
   бекап. */
// NEW: встановлення чи зміна пароля захисту входу

;
// js/photo-telegram-domain.js
/* Canonical local-photo lifecycle and direct Telegram workflows. */

// CSP intentionally disallows network fetches to data:. Convert only the small,
// explicitly allowed raster-photo subset at the call site; never patch fetch()
// globally, so every non-photo request keeps the browser's native semantics.
const PHOTO_DATA_MAX_URL_CHARS = 16*1024*1024;
const PHOTO_DATA_ALLOWED_RE = /^data:image\/(?:jpeg|jpg|png|webp|gif);base64,([A-Za-z0-9+/=\s]+)$/i;
function photoDataUrlToBlob(dataUrl){
  const source=String(dataUrl||'');
  if(source.length>PHOTO_DATA_MAX_URL_CHARS)throw new TypeError('Photo data URL too large');
  const match=source.match(PHOTO_DATA_ALLOWED_RE);
  if(!match)throw new TypeError('Only safe raster image data URLs are supported');
  const mime=(source.match(/^data:([^;,]+);base64,/i)||[])[1]?.toLowerCase()||'image/jpeg';
  const payload=match[1].replace(/\s/g,'');
  if(!payload)throw new TypeError('Empty photo data URL');
  let binary;
  try{binary=atob(payload);}catch(_error){throw new TypeError('Invalid base64 photo data URL');}
  const bytes=new Uint8Array(binary.length);
  for(let index=0;index<binary.length;index++)bytes[index]=binary.charCodeAt(index);
  return new Blob([bytes],{type:mime});
}
async function photoSourceToBlob(source){
  if(typeof source==='string'&&/^data:/i.test(source))return photoDataUrlToBlob(source);
  const response=await fetch(source);
  return response.blob();
}

async function fetchPhotoFromTelegram(fileId){
  const token = (settings.tgBotToken||'').trim();
  if(!fileId || !token) return null;
  try{
    const infoRes = await fetch(`https://api.telegram.org/bot${token}/getFile?file_id=${encodeURIComponent(fileId)}`);
    const info = await infoRes.json();
    if(!info.ok) return null;
    const fileRes = await fetch(`https://api.telegram.org/file/bot${token}/${info.result.file_path}`);
    const blob = await fileRes.blob();
    return await new Promise(resolve=>{
      const reader = new FileReader();
      reader.onload = ()=> resolve(reader.result);
      reader.onerror = ()=> resolve(null);
      reader.readAsDataURL(blob);
    });
  }catch(e){ globalThis.MTSafeError?.reportError?.(e,{scope:'telegram-photo-backup'}); return null; }
}
async function collectLocalPhotoData(ticketList){
  const photoData = {};
  const photoKeys = new Set();
  (ticketList||[]).forEach(t=>{
    const keys = (t.photos && t.photos.length) ? t.photos : (t.photo ? [t.photo] : []);
    keys.forEach(key=>{ if(String(key||'').startsWith('idb:')) photoKeys.add(key); });
  });
  let missingPhotos = 0;
  for(const key of photoKeys){
    const dataUrl = await photoDbGet(key);
    if(dataUrl) photoData[key] = dataUrl;
    else missingPhotos++;
  }
  return {photoData, missingPhotos};
}
/* Повертає base64 фото за ключем заявки/калькулятора (синхронно, з кешу,
   або асинхронно довантажує з IndexedDB та перемальовує callback-ом).
   tgFallbackFileId — необов'язковий: якщо локально нічого не знайшлось,
   пробуємо дотягнути з Telegram-бекапу (див. fetchPhotoFromTelegram вище). */
function getPhotoCached(photoKey, onLoaded, tgFallbackFileId){
  if(!photoKey) return null;
  if(!String(photoKey).startsWith('idb:')) return photoKey; // старі дані (base64 напряму) — сумісність
  if(photoCache.has(photoKey)) return photoCache.get(photoKey);
  photoDbGet(photoKey).then(async val=>{
    if(!val && tgFallbackFileId){
      val = await fetchPhotoFromTelegram(tgFallbackFileId);
      if(val) await photoDbPut(photoKey, val); // лікуємо локальне сховище під тим самим ключем
    }
    if(val){ photoCacheSet(photoKey, val); if(onLoaded) onLoaded(val); }
  });
  return null;
}
/* Зберігає нове фото (data URL) в IndexedDB, повертає ключ для запису в заявку */
/* Те саме, що getPhotoCached, але як Promise — для місць, де потрібно дочекатись результату (поділитися, тощо) */
async function resolvePhotoAsync(photoKey, tgFallbackFileId){
  if(!photoKey) return null;
  if(!String(photoKey).startsWith('idb:')) return photoKey; // старі дані — сумісність
  if(photoCache.has(photoKey)) return photoCache.get(photoKey);
  let val = await photoDbGet(photoKey);
  if(!val && tgFallbackFileId){
    val = await fetchPhotoFromTelegram(tgFallbackFileId);
    if(val) await photoDbPut(photoKey, val); // лікуємо локальне сховище під тим самим ключем
  }
  if(val) photoCacheSet(photoKey, val);
  return val;
}
async function storePhoto(dataUrl){
  const key = 'idb:' + Date.now() + '_' + Math.random().toString(36).slice(2,8);
  photoCacheSet(key, dataUrl);
  // Якщо IndexedDB відмовив (наприклад, закінчилось місце), ключ не можна
  // лишати в заявці: прев'ю з пам'яткового кешу зникло б після перезапуску.
  const ok = await photoDbPut(key, dataUrl);
  if(!ok){
    photoCache.delete(key);
    showToast('⚠️ Не вдалося зберегти фото на телефон — не закривайте застосунок, спробуйте ще раз');
    return null;
  }
  return key;
}
async function deletePhotoKey(key){
  if(!key || !String(key).startsWith('idb:')) return false;
  if(typeof mtPhotoRetained==='function'&&await mtPhotoRetained(key))return true;
  photoCache.delete(key);
  return await photoDbDelete(key);
}
function clearAllPhotos(){
  photoCache.clear();
  if(!photoDb) return;
  try{
    const tx = photoDb.transaction(PHOTO_STORE, 'readwrite');
    tx.objectStore(PHOTO_STORE).clear();
  }catch(e){ globalThis.MTSafeError?.reportError?.(e,{scope:'telegram-message-delete'}); }
}
/* ---- Щоденні автобекапи — самі знімки (важкі, tickets+shifts) лежать в
   IndexedDB (окрема база, як і фото), а легкий список по датах — у
   localStorage (dailyBackupIndex), щоб швидко малювати список у Налаштуваннях
   без походу в IndexedDB. ---- */

async function migrateLegacyPhotosToIdb(localImport=false){
  if(!photoDb) return;
  let changed = false;
  for(const t of tickets){
    const sourcePhotos = (t.photos && t.photos.length) ? t.photos : (t.photo ? [t.photo] : []);
    if(!sourcePhotos.length) continue;
    const migratedPhotos = [];
    for(const photo of sourcePhotos){
      if(typeof photo==='string' && photo.startsWith('data:')){
        const key = await storePhoto(photo);
        migratedPhotos.push(key || photo); // якщо IndexedDB недоступний, не губимо старе base64-фото
        if(key) changed = true;
      }else if(photo){
        migratedPhotos.push(photo);
      }
    }
    t.photos = migratedPhotos;
    t.photo = migratedPhotos[0] || null;
  }
  if(changed && !localImport) saveTickets();
}

function telegramMessageLink(msgId){
  const chatId = (settings.tgBackupChatId||'').trim();
  if(!chatId || !msgId) return null;
  const internalId = chatId.replace(/^-100/, '').replace(/^-/, '');
  return `https://t.me/c/${internalId}/${msgId}`;
}
function telegramNetworkMessageLink(chatIdValue,msgId){
  const chatId=String(chatIdValue||'').trim();
  if(!/^-100\d+$/.test(chatId)||!Number.isSafeInteger(Number(msgId))||Number(msgId)<1)return null;
  return `https://t.me/c/${chatId.slice(4)}/${Number(msgId)}`;
}
function openTicketInTelegram(id){
  const t = tickets.find(x=>String(x.id)===String(id)); if(!t) return;
  // беремо перше з наявних — розділювач (початок "картки" заявки) як пріоритет,
  // інакше текст, інакше фото чи json — щоб хоч якесь повідомлення знайшлось
  const msgId = t.tgSepMsgId || t.tgTextMsgId || t.tgPhotoMsgId || t.tgJsonMsgId;
  const link = telegramMessageLink(msgId);
  if(!link){ showToast('Цю заявку ще не надіслано в Telegram-групу'); return; }
  window.open(link, '_blank');
}
// NEW: ручний повтор бекапу в Telegram прямо з картки заявки (кнопка ☁️⏳) —
// на випадок, коли автоматична відправка (при збереженні) не долетіла.
function retryTelegramBackup(id){
  const t = tickets.find(x=>String(x.id)===String(id)); if(!t) return;
  showToast('Повторно надсилаю в Telegram…');
  backupTicketToTelegram(t);
}

// NEW: ручний повтор для заявки, чия попередня відправка завершилась
// НЕОДНОЗНАЧНО (відповідь Telegram загубилась). Автоматичний повтор для таких
// заявок вимкнено навмисно — щоб не плодити дублі. Але лишати заявку зовсім без
// копії теж не можна: майстер сам вирішує, чи надіслати ще раз, і бачить
// попередження про можливий дубль. Флаг знімається лише після підтвердження.
async function forceRetryTelegramBackup(id){
  const t = tickets.find(x=>String(x.id)===String(id));
  if(!t) return false;
  if(!(settings.tgBotToken||'').trim() || !(settings.tgBackupChatId||'').trim()){
    showToast('Спочатку налаштуйте токен бота і Chat ID групи-архіву');
    return false;
  }
  const proceed = await openConfirmModal({
    title:'Надіслати копію ще раз?',
    message:'Попередня спроба завершилась невідомо: відповідь Telegram не дійшла. Автоматичний повтор вимкнено, щоб не створити дубль. Якщо надіслати ще раз — у групі може з’явитися ДРУГА копія цієї заявки.',
    confirmLabel:'Надіслати ще раз',
    danger:true
  });
  if(!proceed) return false;
  t.tgBackupAmbiguous = false; // знімаємо блокування лише після явного підтвердження
  t.tgBackupPending = true;
  await saveTicketsLocalOnly();
  let ok = false;
  try{
    ok = await backupTicketToTelegram(t);
  }catch(error){
    globalThis.MTSafeError?.reportError?.(error,{scope:'telegram-manual-retry'});
  }
  showToast(ok ? '✅ Копію надіслано в групу-архів' : 'Не вдалося надіслати копію — спробуйте пізніше', ok ? 2200 : 4000);
  return !!ok;
}

/* ---- Надіслати заявку диспетчеру через бота (за вимогою, з кнопки) ----
   На відміну від резервного копіювання нижче — це не тихий фон, а явна дія
   майстра: показуємо тост про успіх/помилку. Використовує той самий бот
   (tgBotToken), але окремий chat_id — особистий чат диспетчера. */
async function sendToTelegramChat(chatId, text, photoKey, tgFileId){
  const token = (settings.tgBotToken||'').trim();
  if(!token || !chatId) return {ok:false, reason:'не налаштовано токен/chat_id'};
  if(String(text||'').length>4096)return {ok:false,rejected:true,reason:'Текст перевищує 4096 символів. Скопіюйте повний звіт.'};
  try{
    const msgRes = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method:'POST', headers:{'Content-Type':'application/json'},
      signal:globalThis.AbortSignal?.timeout?.(30000),body:JSON.stringify({chat_id:chatId,text:String(text||'')})
    });
    const msgData = await msgRes.json();
    if(!msgRes.ok||msgData.ok!==true||!Number.isSafeInteger(msgData.result?.message_id)||msgData.result.message_id<1||
       String(msgData.result?.chat?.id)!==String(chatId).trim())
      return {ok:false,rejected:msgData.ok===false&&msgRes.status<500, reason: msgData.description || 'sendMessage failed'};
    if(photoKey){
      const photoData = await resolvePhotoAsync(photoKey, tgFileId);
      if(photoData){
        const blob = await photoSourceToBlob(photoData);
        const form = new FormData();
        form.append('chat_id', chatId);
        form.append('photo', blob, 'foto.jpg');
        const photoRes = await fetch(`https://api.telegram.org/bot${token}/sendPhoto`, {method:'POST', body: form});
        const photoResult = await photoRes.json();
        if(!photoResult.ok) return {ok:false, reason:photoResult.description || 'sendPhoto failed'};
      }
    }
    return {ok:true,chatId:String(chatId),messageId:Number(msgData.result?.message_id)||0};
  }catch(e){ return {ok:false, reason:String(e)}; }
}
// NEW: список налаштованих диспетчерів — {name, chatId}, тільки ті, де chatId заповнено
function getConfiguredDispatchers(){
  return (settings.tgDispatchers||[]).filter(d=>d.chatId && d.chatId.trim());
}
// Якщо диспетчер один — шле одразу йому. Якщо два — питає, кому саме
// (конкретному або обом), через маленьку модалку з кнопками-іменами.
function chooseDispatcherAndSend(sendFn,restore=null){
  const list = getConfiguredDispatchers();
  if(!settings.tgBotToken || !list.length){ showToast('Спочатку вкажіть токен бота і Chat ID хоча б одного диспетчера в Налаштуваннях'); return; }
  if(list.length===1){ sendFn([list[0].chatId]); return; }
  openModal('Кому надіслати?', `
    <div class="row wrap" style="gap:8px; flex-direction:column;">
      ${list.map((d,i)=>`<button type="button" class="btn btn-block dispatcher-choice-btn" data-idx="${i}">✈️ ${escapeHtml(d.name || ('Диспетчер '+(i+1)))}</button>`).join('')}
      <button type="button" class="btn btn-accent btn-block" id="dispatcherChoiceAllBtn">✈️ Обом одразу</button>
    </div>
  `, {onClose:restore,onBack:restore,onOpen: (root)=>{
    root.querySelectorAll('.dispatcher-choice-btn').forEach(btn=>{
      btn.addEventListener('click', ()=>{ closeModal(); restore?.(); sendFn([list[Number(btn.dataset.idx)].chatId]); });
    });
    document.getElementById('dispatcherChoiceAllBtn').addEventListener('click', ()=>{ closeModal(); restore?.(); sendFn(list.map(d=>d.chatId)); });
  }});
}
function dispatcherTicketText(text){
  // share-domain loads before this script. Fail closed if that contract breaks.
  return typeof dispatcherForwardText==='function' ? dispatcherForwardText(text) : '';
}
const mtForwardBusy=new Map(),mtForwardMemory=new Map();
async function mtForwardOne(id,chat,text){
  const raw=JSON.stringify([id,chat,text]);
  if(mtForwardBusy.has(raw))return mtForwardBusy.get(raw);
  const task=(async()=>{
    const durable=!!globalThis.crypto?.subtle&&typeof TextEncoder!=='undefined'&&typeof localStorage!=='undefined';
    const key=durable?'mtForward:'+Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw))),b=>b.toString(16).padStart(2,'0')).join(''):raw;
    const previous=durable?localStorage.getItem(key):mtForwardMemory.get(key);
    if(previous==='sent')return {ok:true,previous:true};
    if(previous==='unknown'){
      if(typeof openConfirmModal!=='function'||!await openConfirmModal({title:'Перевірте Telegram',message:'Попередню доставку не підтверджено. Повторити лише якщо повідомлення відсутнє?',confirmLabel:'Повторити',danger:true}))
        return {ok:false,reason:'Доставка невідома'};
    }
    const save=value=>{
      if(durable){if(value)localStorage.setItem(key,value);else localStorage.removeItem(key);}
      else if(value)mtForwardMemory.set(key,value);else mtForwardMemory.delete(key);
    };
    save('unknown');
    const result=await sendToTelegramChat(chat,text,null,null);
    if(result.ok)save('sent');
    else if(result.rejected)save(null);
    return result;
  })().catch(()=>({ok:false,reason:'Перевірте сховище й чат'}));
  mtForwardBusy.set(raw,task);
  try{return await task;}finally{mtForwardBusy.delete(raw);}
}
async function mtForward(id,chatIds,text){
  if(!text||text.length>4096){showToast(text?'Текст завеликий для Telegram. Скопіюйте повний текст.':'Немає що надсилати');return;}
  const ids=[...new Set(chatIds.map(x=>String(x).trim()))].filter(Boolean);
  if(!ids.length){showToast('Перевірте отримувачів');return;}
  showToast('Надсилаю диспетчеру…');
  const results=await Promise.all(ids.map(chat=>mtForwardOne(id,chat,text)));
  const count=results.filter(r=>r.ok).length;
  showToast(count===ids.length?(results.every(r=>r.previous)?'Цей текст уже надіслано.':'✅ Надіслано диспетчеру!'):
    `Надіслано ${count} з ${ids.length}. ${results.find(r=>!r.ok)?.reason||''}`);
}
async function sendTicketToDispatcher(id,restore=null){
  const t=tickets.find(x=>String(x.id)===String(id));if(!t)return;
  return chooseDispatcherAndSend(chatIds=>mtForward(String(id),chatIds,dispatcherTicketText(t.content)),restore);
}
async function sendCurrentTicketToDispatcher(){
  syncFormToState();
  const text = dispatcherTicketText(getCurrentTicketText());
  return chooseDispatcherAndSend(chatIds=>mtForward(String((typeof calcState!=='undefined'&&calcState?.id)||'draft'),chatIds,text));
}

/* ---- Резервне копіювання заявок у закриту Telegram-групу ----
   Не замінює локальне зберігання (фото й далі лежать в IndexedDB як завжди),
   а лише додатково дублює ПОВНІ дані заявки в групу. На кожне збереження
   (і нової заявки, і редагування вже наявної) — спочатку видаляє попередні
   повідомлення цієї заявки в групі (якщо вони були), потім надсилає свіжі:
   текст, фото (якщо є) і повний JSON-знімок усіх полів заявки окремим
   файлом — так група завжди показує АКТУАЛЬНИЙ стан, а не застарілу версію
   після редагування, і жодне поле не губиться (навіть те, чого нема в тексті:
   логін без пароля, вулиця/будинок/квартира, теги, geo-посилання тощо).
   Спрацьовує лише якщо в Налаштуваннях заповнені tgBotToken і tgBackupChatId,
   інакше нічого не робить. Не блокує збереження заявки — викликається без await. */
// Telegram не дає видалити частину повідомлень ніколи (ліміт віку, права в
// групі, невірний message_id). Такі відмови не можна крутити вічно: вони
// відрізняються від тимчасових (мережа, 429, 5xx), які має сенс повторити.
const MT_TG_CLEANUP_MAX_ATTEMPTS = 3;
function telegramDeleteFailureIsPermanent(response, data){
  const status=Number(response&&response.status)||0;
  if(status===429||status>=500) return false;
  const description=String((data&&data.description)||'');
  if(/retry after|too many requests|flood/i.test(description)) return false;
  if(status===400||status===403) return true;
  return /can't be deleted|not enough rights|message_id_invalid|chat_admin_required|bot was kicked|forbidden/i.test(description);
}
async function deleteTicketTelegramMessages(t, token, chatId){
  // tgPhotoMsgIds — усі повідомлення з фото (з v91.32 — включно з альбомами
  // sendMediaGroup по до 10 id за chunk), tgPhotoMsgId лишається
  // як дублікат першого для сумісності зі старими заявками, тож не дублюємо його
  // в списку, якщо він вже є в масиві.
  const photoIds = (t.tgPhotoMsgIds && t.tgPhotoMsgIds.length) ? t.tgPhotoMsgIds : [t.tgPhotoMsgId].filter(Boolean);
  const ids = [t.tgSepMsgId, t.tgTextMsgId, ...photoIds, t.tgJsonMsgId].filter(Boolean);
  const failedIds=[], permanentIds=[];
  for(const msgId of ids){
    try{
      const response=await fetch(`https://api.telegram.org/bot${token}/deleteMessage`, {
        method:'POST', headers:{'Content-Type':'application/json'},
        body: JSON.stringify({chat_id: chatId, message_id: msgId})
      });
      let data={};try{data=await response.json();}catch(_e){data={};}
      if(data.ok||/message to delete not found/i.test(String(data.description||'')))continue;
      if(telegramDeleteFailureIsPermanent(response,data))permanentIds.push(Number(msgId));
      else failedIds.push(Number(msgId));
    }catch(e){failedIds.push(Number(msgId));}
  }
  t.tgSepMsgId = null; t.tgTextMsgId = null; t.tgPhotoMsgId = null; t.tgJsonMsgId = null; t.tgPhotoMsgIds = []; t.tgPhotoFileIds = [];
  return{ok:failedIds.length===0&&permanentIds.length===0,failedIds,permanentIds};
}
/* NEW: для бекапу в групу текст має бути ПОВНИМ — на відміну від t.content
   (який навмисно без приватної примітки/геолокації/логіна-пароля, бо саме
   t.content летить диспетчеру при "Поділитися"/"Диспетчеру"). Тут же це ваш
   особистий архів, тож дописуємо все, чого не вистачає в звичайному тексті. */
function buildTelegramBackupText(t){
  const extra = [];
  if(t.masterNote) extra.push(`🔒 Тільки для вас: ${t.masterNote}`);
  const geoUrl=typeof MTToolsCore!=='undefined' ? MTToolsCore.googleMapsUrl(t) : (t.geoLink||'');
  if(geoUrl && !String(t.content||'').includes(geoUrl)) extra.push(`📍 Геолокація: ${geoUrl}`);
  if(t.login) extra.push(`👤 Логін: ${t.login}`);

  if(!extra.length) return t.content || '';
  return `${t.content||''}\n------------------\n${extra.join('\n')}`;
}
// NEW: на мобільній мережі (перемикання 4G/3G, слабкий сигнал) fetch до Telegram
// інколи обривається саме в очікуванні відповіді — хоча повідомлення вже дійшло
// й показалось у групі. Одна швидка повторна спроба закриває більшість таких
// випадків, не роблячи бекап відчутно повільнішим.
async function fetchWithRetry(url, opts, retries=1){
  // NEW: без таймауту цей fetch міг висіти нескінченно довго на поганому
  // зв'язку — Telegram-бекап відбувається у фоні (не блокує збереження
  // заявки), але без ліміту такі "зависші" запити накопичувались би без
  // кінця. 15с — цього достатньо навіть для повільного 3G, але не дає
  // запиту висіти вічно на мертвому з'єднанні.
  const controller = new AbortController();
  const timeoutId = setTimeout(()=> controller.abort(), 15000);
  try{
    return await fetch(url, {...opts, signal: controller.signal});
  }catch(e){
    // sendMediaGroup додає альбом ЦІЛІКОМ однією відповіддю — але так само, як
    // sendPhoto/sendMessage/sendDocument, відповідь може загубитися в дорозі:
    // без прапорця ambiguous такий обрив призводив би до другого альбому поруч
    // зі старим після ручного повтору.
    if(/\/send(?:Message|Photo|Document|MediaGroup)(?:\?|$)/i.test(url)){e.telegramAmbiguous=true;throw e;}
    if(retries<=0) throw e;
    await new Promise(r=>setTimeout(r, 800));
    return fetchWithRetry(url, opts, retries-1);
  } finally { clearTimeout(timeoutId); }
}
async function editTelegramTextMessage(chatId,messageId,text){
  if(String(text||'').length>4096)return {ok:false,reason:'Текст завеликий для Telegram'};
  const token=(settings.tgBotToken||'').trim();
  if(!token||!chatId||!messageId)return{ok:false,reason:'не налаштовано Telegram reference'};
  try{
    const response=await fetch(`https://api.telegram.org/bot${token}/editMessageText`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({chat_id:chatId,message_id:Number(messageId),text:String(text||'')})});
    const data=await response.json();
    if(data.ok||/message is not modified/i.test(String(data.description||'')))return{ok:true,chatId:String(chatId),messageId:Number(messageId)};
    return{ok:false,reason:data.description||'editMessageText failed'};
  }catch(error){return{ok:false,reason:String(error)};}
}
async function sendTelegramPhotoMessage(chatId,photoKey,caption=''){
  const token=(settings.tgBotToken||'').trim();
  if(!token||!chatId||!photoKey)return{ok:false,reason:'не налаштовано Telegram photo'};
  try{
    const photoData=await resolvePhotoAsync(photoKey,null);if(!photoData)return{ok:false,reason:'локальне фото недоступне'};
    const blob=await photoSourceToBlob(photoData),form=new FormData();
    form.append('chat_id',String(chatId));form.append('photo',blob,'network-point.jpg');
    if(String(caption||'').length>1024)return {ok:false,reason:'Підпис задовгий для Telegram'};
    if(caption)form.append('caption',String(caption));
    const response=await fetch(`https://api.telegram.org/bot${token}/sendPhoto`,{method:'POST',body:form}),data=await response.json();
    if(!data.ok)return{ok:false,reason:data.description||'sendPhoto failed'};
    return{ok:true,chatId:String(chatId),messageId:Number(data.result?.message_id)||0};
  }catch(error){return{ok:false,reason:String(error)};}
}
async function deleteTelegramMessageById(chatId,messageId){
  const token=(settings.tgBotToken||'').trim();
  if(!token||!chatId||!messageId)return{ok:false,reason:'не налаштовано Telegram reference'};
  try{
    const response=await fetch(`https://api.telegram.org/bot${token}/deleteMessage`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({chat_id:String(chatId),message_id:Number(messageId)})}),data=await response.json();
    return data.ok?{ok:true}:{ok:false,reason:data.description||'deleteMessage failed'};
  }catch(error){return{ok:false,reason:String(error)};}
}
function telegramRetryAfterMs(response, data){
  const jsonSeconds=Number(data && data.parameters && data.parameters.retry_after);
  const header=response?.headers?.get?.('Retry-After');
  const headerSeconds=Number.isFinite(Number(header))?Number(header):(Date.parse(header)-Date.now())/1000;
  const seconds=Number.isFinite(jsonSeconds)&&jsonSeconds>0?jsonSeconds:headerSeconds;
  return Math.max(1000,(Number.isFinite(seconds)&&seconds>0?seconds:2)*1000,Number.isFinite(headerSeconds)?headerSeconds*1000:0);
}
async function telegramBackupFetchJson(url, opts, ticket, rateRetries=2){
  const create=/\/send(?:Message|Photo|Document|MediaGroup)(?:\?|$)/i.test(url);
  const ambiguous=()=>Object.assign(Error('TELEGRAM_UNKNOWN'),{telegramAmbiguous:create});
  if(ticket.tgRetryAt>Date.now())throw Error('TELEGRAM_RATE_LIMIT');
  if(create){
    ticket.tgBackupAmbiguous=true;
    if(await saveTicketsLocalOnly()===false)throw Error('LOCAL_STATE');
  }
  const response=await fetchWithRetry(url,opts);
  let data;
  try{data=await response.json();}catch{if(response.status!==429)throw ambiguous();data={};}
  if(response.status!==429&&Number(data?.error_code)!==429){
    if(create){
      const album=url.includes('/sendMediaGroup');
      const messages=album?data?.result:[data?.result];
      const count=album?JSON.parse(opts.body.get('media')).length:1;
      if((response.status>=500&&!(data?.ok===false&&data.error_code===response.status))||data?.ok!==false&&(data?.ok!==true||response.ok===false||
         !Array.isArray(messages)||messages.length!==count||new Set(messages.map(m=>m?.message_id)).size!==count||
         messages.some(m=>!Number.isSafeInteger(m?.message_id)||m.message_id<=0)))throw ambiguous();
      ticket.tgBackupAmbiguous=false;
    }
    return data;
  }
  if(create)ticket.tgBackupAmbiguous=false;
  const current=tickets.find(item=>String(item.id)===String(ticket.id));
  const delay=telegramRetryAfterMs(response,data);
  if(current&&delay>60000){
    current.tgRetryAt=Date.now()+delay;
    await saveTicketsLocalOnly();
    throw Error('TELEGRAM_RATE_LIMIT');
  }
  if(rateRetries<=0 || !current || current.tgBackupPending!==true) throw new Error('TELEGRAM_RATE_LIMIT');
  await new Promise(resolve=>setTimeout(resolve,telegramRetryAfterMs(response,data)));
  const stillPending=tickets.find(item=>String(item.id)===String(ticket.id));
  if(!stillPending || stillPending.tgBackupPending!==true) throw new Error('TELEGRAM_RETRY_CANCELLED');
  return telegramBackupFetchJson(url,opts,stillPending,rateRetries-1);
}
async function editTelegramBackupTextMessage(ticket,chatId,messageId,text){
  if(String(text||'').length>4096)throw Error('TELEGRAM_TEXT_TOO_LONG');
  const token=(settings.tgBotToken||'').trim(),data=await telegramBackupFetchJson(`https://api.telegram.org/bot${token}/editMessageText`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({chat_id:chatId,message_id:Number(messageId),text:String(text||'')})},ticket);
  return data.ok||/message is not modified/i.test(String(data.description||''));
}
/* v91.33: редагування JSON-документа НА МІСЦІ (editMessageMedia, document→
   document) — позиція повідомлення в каналі не змінюється, блок заявки лишається
   єдиним при редагуванні лише тексту/полів. Повторна загрузка того самого
   вмісту ідемпотентна, тому окремого ambiguous-прапорця не потребує. */
async function editTelegramBackupDocumentMessage(ticket,chatId,messageId,jsonBlob,filename){
  const token=(settings.tgBotToken||'').trim(),form=new FormData();
  form.append('chat_id',String(chatId));
  form.append('message_id',String(Number(messageId)));
  form.append('media',JSON.stringify({type:'document',media:'attach://document'}));
  form.append('document',jsonBlob,filename);
  const data=await telegramBackupFetchJson(`https://api.telegram.org/bot${token}/editMessageMedia`,{method:'POST',body:form},ticket);
  return data.ok||/message is not modified/i.test(String(data.description||''));
}
// Серіалізуємо backup по stable id. Наступний запит завжди дістає заявку
// наново з tickets уже після попереднього завершення: save/edit може замінити
// tickets[idx] новим об'єктом, тож старе async-посилання не можна продовжувати.
const telegramBackupQueues = new Map();
let telegramBackupGlobalQueue = Promise.resolve();
function enqueueTelegramBackupGlobal(job){
  const queued=telegramBackupGlobalQueue.catch(()=>{}).then(job);
  telegramBackupGlobalQueue=queued.catch(()=>{});
  return queued;
}
function backupTicketToTelegram(ticket, options){
  const id = ticket && ticket.id;
  if(id === undefined || id === null) return Promise.resolve(false);
  const key = String(id);
  const pendingOnly = !!(options && options.pendingOnly);
  const previous = telegramBackupQueues.get(key) || Promise.resolve();
  const job = previous.catch(()=>{}).then(()=>enqueueTelegramBackupGlobal(()=>{
    const current = tickets.find(x=>String(x.id)===key);
    if(pendingOnly && (!current || current.tgBackupPending !== true)) return false;
    if(current?.tgBackupAmbiguous===true)return false;
    return current ? backupTicketToTelegramNow(current) : false;
  }));
  let tracked;
  tracked = job.finally(()=>{
    if(telegramBackupQueues.get(key) === tracked) telegramBackupQueues.delete(key);
  });
  telegramBackupQueues.set(key, tracked);
  return tracked;
}
async function retryPendingTelegramBackups(){
  if(!navigator.onLine) return;
  const pendingIds = tickets
    .filter(t=>t && t.tgBackupPending === true && t.content)
    .map(t=>String(t.id));
  for(const id of pendingIds){
    if(!navigator.onLine) break;
    const current = tickets.find(t=>String(t.id)===id);
    if(!current || current.tgBackupPending !== true) continue;
    try{ await backupTicketToTelegram(current, {pendingOnly:true}); }catch(_e){}
  }
}
async function backupTicketToTelegramNow(t){
  const token = (settings.tgBotToken||'').trim();
  const chatId = (settings.tgBackupChatId||'').trim();
  if(!token || !chatId || !t) return false;
  if(t.tgBackupAmbiguous===true||t.tgRetryAt>Date.now())return false;
  if(globalThis.navigator?.onLine===false){t.tgBackupPending=true;await saveTicketsLocalOnly();return false;}
  const photoCaptionBase = `${t.date||''} ${t.time||''} ${t.city||''} ${t.street||''} ${t.house||''}`.trim();
  if(t.photos?.length&&photoCaptionBase.length+2*String(t.photos.length).length+4>1024){
    globalThis.showToast?.('Підпис фото завеликий для Telegram. Перевірте адресу перед надсиланням.');return false;
  }
  if(t.content&&buildTelegramBackupText(t).length>4096){
    globalThis.showToast?.('Текст архіву перевищує 4096 символів. Скоротіть його перед відправленням.');return false;
  }
  t.tgBackupPending = true;
  await saveTicketsLocalOnly();
  /* v91.33: Telegram НЕ ВМІЄ переміщувати повідомлення — усе, що надсилається
     новим (sendMessage/sendMediaGroup/sendDocument), з'являється в КІНЦІ каналу.
     Тому EDIT не можна робити «гибридно» (щось редагувати на старому місці, щось
     дописувати в кінець): блок заявки візуально розривається — текст лишається
     на позиції піврічної давнини, а нові фото опиняються ПІСЛЯ наступних заявок
     (реальний кейс «Бахан Завоз LNET» від 16.09.2026). Якщо хоча б одну частину
     доводиться створювати заново — переносимо ВСЮ копію в кінець ОДНИМ блоком:
     новий розділювач + повний текст + медіа + JSON; СТАРА копія лишається
     недоторканою до підтвердженого успіху, потім видаляється повністю.
     In-place (без переносу) можливо лише коли ВСІ частини редагуються на місці:
     фото не змінювались (альбом чіпати не треба), JSON є і вміє редагуватись
     через editMessageMedia. */
  const photosToSendNow = (t.photos && t.photos.length) ? t.photos : (t.photo ? [t.photo] : []);
  const photoKeysNow=photosToSendNow.map(String),savedPhotoKeysNow=(t.tgPhotoKeys||[]).map(String);
  const reusedPhotosNow=photoKeysNow.length===savedPhotoKeysNow.length&&photoKeysNow.every((key,index)=>key===savedPhotoKeysNow[index])&&(t.tgPhotoMsgIds||[]).length===photoKeysNow.length;
  const hasOldCopy=!!(t.tgSepMsgId||t.tgTextMsgId||t.tgPhotoMsgId||(t.tgPhotoMsgIds||[]).length||t.tgJsonMsgId);
  const inPlacePossible=reusedPhotosNow&&!!t.tgJsonMsgId&&t.tgJsonInPlaceUnsupported!==true
    /* незавершений перенос (є durable-знімок старого блоку) ОБОВ'ЯЗКОВО
       докінчується переносом: інакше стара копія з знімка могла б лишитися
       назавжди (наприклад, якщо користувач повернув фото назад після
       kill/reload посередині переносу). */
    &&!t.tgBackupMoveOldMsgIds;
  const moveBlock=hasOldCopy&&!inPlacePossible;
  if(Array.isArray(t.tgBackupCleanupMsgIds)&&t.tgBackupCleanupMsgIds.length){
    // Повторюємо видалення лише для тих id, які ще можна видалити. Постійні
    // відмови Telegram (вік повідомлення, права в групі) не мають блокувати
    // надсилання нової копії — інакше бекап заявки зупиняється назавжди.
    const attempted=t.tgBackupCleanupMsgIds.slice();
    const cleanup=await deleteTicketTelegramMessages({tgPhotoMsgIds:attempted},token,chatId);
    const attempts=Object.assign({},t.tgBackupCleanupAttempts||{});
    const stale=new Set((t.tgBackupStaleMsgIds||[]).map(Number));
    const retryIds=[];
    for(const rawId of attempted){
      const id=Number(rawId),key=String(id);
      if(cleanup.permanentIds.includes(id)){stale.add(id);delete attempts[key];continue;}
      if(cleanup.failedIds.includes(id)){
        const count=Number(attempts[key]||0)+1;
        if(count>=MT_TG_CLEANUP_MAX_ATTEMPTS){stale.add(id);delete attempts[key];}
        else{attempts[key]=count;retryIds.push(id);}
      }
    }
    t.tgBackupCleanupMsgIds=retryIds;t.tgBackupCleanupAttempts=attempts;
    const previousStale=(t.tgBackupStaleMsgIds||[]).map(Number), staleList=[...stale];
    t.tgBackupStaleMsgIds=staleList;
    // Фікс v91.31: pending скидаємо лише коли в заявки є підтверджена копія.
    // Для залишків НЕВДАЛОЇ спроби (tgBackedUp=false) заявка все ще не має
    // бекапу — автоматичний повтор має лишитися активним.
    t.tgBackupPending=retryIds.length>0||t.tgBackedUp!==true;
    await saveTicketsLocalOnly();refreshTicketCardDom(t.id);
    // Актуальна копія вже надіслана раніше — цей блок лише прибирає старіші
    // повідомлення. Тому жодних нових JSON заради очистки не створюємо: або
    // повторюємо видалення пізніше (тимчасова відмова), або чесно лишаємо
    // стару копію в групі й кажемо про це один раз.
    if(!retryIds.length&&staleList.some(id=>!previousStale.includes(id)))showToast('⚠️ Стару копію в Telegram не вдалося видалити — вона може лишитися в групі');
    // Фікс v91.31: після успішного прибирання залишків НЕВДАЛОЇ спроби
    // продовжуємо ПОВНУ відправку одразу (заявка досі без бекапу), замість
    // того щоб чекати ще один ручний/автоматичний повтор. Для залишків
    // ПІСЛЯ успішного бекапу (tgBackedUp=true) поведінка незмінна: тільки
    // очистка, без повторної відправки.
    // v91.33: після успішного бекапу (tgBackedUp=true) — тільки очистка, без
    // повторної відправки. АЛЕ якщо копія потребує ПЕРЕНОСУ (змінені фото,
    // блок треба будувати заново в кінці каналу) — продовжуємо повну спробу:
    // інакше retry після невдалого переносу дочекався б ще одного ручного
    // збереження, а заявка лишалася б старим блоком.
    if(retryIds.length>0||(t.tgBackedUp===true&&!moveBlock))return retryIds.length===0;
  }
  // NEW: раніше СПОЧАТКУ видаляли стару копію заявки в групі, а вже ПОТІМ
  // відправляли нову — якщо зв'язок обривався саме між цими двома кроками
  // (найімовірніше на поганому інтернеті — а це якраз умови, для яких
  // застосунок і робився), стара копія вже видалена, нова не встигла
  // відправитись — заявка лишалась ЗОВСІМ без бекапу в Telegram. Тепер
  // спочатку зберігаємо id старих повідомлень окремо (не чіпаючи їх),
  // відправляємо нову версію, і лише ПІСЛЯ підтвердженого успіху видаляємо
  // стару — якщо новий бекап не пройшов, стара копія лишається недоторканою
  // як резервний варіант.
  const oldMsgIds = {
    tgSepMsgId: t.tgSepMsgId, tgTextMsgId: t.tgTextMsgId,
    tgPhotoMsgId: t.tgPhotoMsgId, tgPhotoMsgIds: (t.tgPhotoMsgIds||[]).slice(),
    tgJsonMsgId: t.tgJsonMsgId
  };

  // Поки новий текст, усі фото й JSON не підтверджені, стара повна копія
  // лишається робочою. Тому запам'ятовуємо також file_id та статус: при
  // частковій помилці повторна спроба не повинна втратити шлях до старих фото.
  const previousBackupState = {
    tgBackedUp: t.tgBackedUp,
    tgPhotoFileId: t.tgPhotoFileId,
    tgPhotoFileIds: (t.tgPhotoFileIds||[]).slice(),
    tgSepMsgId: t.tgSepMsgId,
    tgTextMsgId: t.tgTextMsgId,
    tgPhotoMsgId: t.tgPhotoMsgId,
    tgPhotoMsgIds: (t.tgPhotoMsgIds||[]).slice(),
    tgJsonMsgId: t.tgJsonMsgId,
    tgPhotoKeys:(t.tgPhotoKeys||[]).slice(),tgBackupCleanupMsgIds:(t.tgBackupCleanupMsgIds||[]).slice(),tgBackupAmbiguous:t.tgBackupAmbiguous===true,
    tgBackupMoveOldMsgIds:t.tgBackupMoveOldMsgIds||null
  };
  const currentAttemptMsgIds = {
    tgSepMsgId:null, tgTextMsgId:null, tgPhotoMsgId:null,
    tgPhotoMsgIds:[], tgJsonMsgId:null
  };
  let backupSucceeded = false,ambiguousDelivery=false,reusedSep=false,reusedText=false,reusedPhotos=false;
  try{
    const previousPrimaryPhotoFileId = t.tgPhotoFileId;
    t.tgPhotoFileId = null;
    t.tgBackedUp = false;
    let sepOk = false;
    let textOk = false;
    let reusedJson = false;
    if(moveBlock&&!t.tgBackupMoveOldMsgIds){
      /* v91.33: durable-знімок СТАРОГО блоку на старті переносу. Kill/reload
         посередині переносу не губить старі id: підтверджені поля t можуть уже
         вказувати на недобудований новий блок, а справжня стара копія чекає
         тут — її видалить лише успішна спроба (або retry після неї). Знімок
         НЕ перезаписується: після reload старі поля t вже вказують на
         частковий новий блок, а не на справжню стару копію. */
      t.tgBackupMoveOldMsgIds={tgSepMsgId:oldMsgIds.tgSepMsgId||null,tgTextMsgId:oldMsgIds.tgTextMsgId||null,tgPhotoMsgId:oldMsgIds.tgPhotoMsgId||null,tgPhotoMsgIds:(oldMsgIds.tgPhotoMsgIds||[]).slice(),tgJsonMsgId:oldMsgIds.tgJsonMsgId||null};
      await saveTicketsLocalOnly();
    }

    // 0) розділювач-заголовок — щоб у стрічці групи було одразу видно, де
    // закінчується одна заявка (2-3 повідомлення) і починається наступна
    if(t.content){
      const addr = [t.city, t.street, t.house].filter(Boolean).join(', ');
      const sepText = `➖➖➖➖➖➖➖➖➖➖\n🧾 ${(t.type||'ЗАЯВКА').toUpperCase()}${t.date? ' · '+t.date:''}${t.time? ' '+t.time:''}${addr? ' · '+addr:''}`;
      if(oldMsgIds.tgSepMsgId&&!moveBlock){if(!await editTelegramBackupTextMessage(t,chatId,oldMsgIds.tgSepMsgId,sepText))throw new Error('TELEGRAM_EDIT_SEPARATOR_FAILED');sepOk=true;reusedSep=true;t.tgSepMsgId=oldMsgIds.tgSepMsgId;}
      else{const data = await telegramBackupFetchJson(`https://api.telegram.org/bot${token}/sendMessage`, {method:'POST', headers:{'Content-Type':'application/json'},body: JSON.stringify({chat_id: chatId, text: sepText})},t);if(data.ok && data.result && data.result.message_id){sepOk=true;t.tgSepMsgId=data.result.message_id;currentAttemptMsgIds.tgSepMsgId=data.result.message_id;
        // Фікс v91.31: зберігаємо прогрес спроби після кожного підтвердженого
        // повідомлення. v91.33: у режимі ПЕРЕНОСУ старий розділювач не
        // редагуємо (він залишився б на старій позиції) — шлемо свіжий, а його
        // id durably ще й у черзі очищення (НЕПІДТВЕРДЖЕНИЙ): kill/reload
        // посередині переносу лишає недобудований блок, який наступна спроба
        // прибере перед повторною відправкою; стара копія робоча.
        if(moveBlock)t.tgBackupCleanupMsgIds=[...new Set([...(t.tgBackupCleanupMsgIds||[]),data.result.message_id])];
        await saveTicketsLocalOnly();}}
    }
    // 1) текст — повна версія, включно з приватною міткою/геолокацією/логіном
    if(t.content){
      const text = buildTelegramBackupText(t); // ліміт Telegram на текст повідомлення
      if(oldMsgIds.tgTextMsgId&&!moveBlock){if(!await editTelegramBackupTextMessage(t,chatId,oldMsgIds.tgTextMsgId,text))throw new Error('TELEGRAM_EDIT_TEXT_FAILED');textOk=true;reusedText=true;t.tgTextMsgId=oldMsgIds.tgTextMsgId;}
      else{const data=await telegramBackupFetchJson(`https://api.telegram.org/bot${token}/sendMessage`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({chat_id:chatId,text})},t);if(data.ok&&data.result&&data.result.message_id){textOk=true;t.tgTextMsgId=data.result.message_id;currentAttemptMsgIds.tgTextMsgId=data.result.message_id;if(moveBlock)t.tgBackupCleanupMsgIds=[...new Set([...(t.tgBackupCleanupMsgIds||[]),data.result.message_id])];await saveTicketsLocalOnly();}}
    }
    // 2) фото — v91.32: 2–10 фото йдуть ОДНИМ sendMediaGroup (Telegram-альбом,
    //    підпис із датою/адресою лише на першому елементі — повний текст заявки
    //    і так летить окремим повідомленням вище). Понад 10 — chunks по 10
    //    (останній самотній чанк-з одне фото йде звичайним sendPhoto зі
    //    глобальною нумерацією (i/n)); одне фото — як і раніше один sendPhoto.
    //    Durable-механіка v91.31 НЕЗМІННА: id кожного доставленого повідомлення
    //    одразу потрапляють у чергу очищення як НЕПІДТВЕРДЖЕНІ (kill/reload
    //    після альбому лишає відновлюваний слід), підтверджені tgPhotoMsgIds/
    //    tgPhotoFileIds не рухаються до успіху ВСІЄЇ спроби.
    const photosToSend = (t.photos && t.photos.length) ? t.photos : (t.photo ? [t.photo] : []);
    const photoKeys=photosToSend.map(String),savedPhotoKeys=(t.tgPhotoKeys||[]).map(String);
    // NEW: раніше запасний Telegram file_id (на випадок, якщо локальної копії
    // фото в IndexedDB вже немає) передавався ЛИШЕ для першого фото
    // (t.tgPhotoFileId — старе одиничне поле), а для другого й третього —
    // завжди null, хоча правильні id для КОЖНОГО фото вже лежать у масиві
    // t.tgPhotoFileIds (заповнюється нижче ж таки після кожної успішної
    // відправки). Через це повторний бекап/відновлення другого-третього фото
    // мовчки не спрацьовував би, якщо локальна копія загубилась.
    const prevTgPhotoFileIds = t.tgPhotoFileIds || [];
    /* v91.33: у режимі ПЕРЕНОСУ альбом завжди будується заново в кінці нового
       блоку — навіть якщо ключі фото не змінювались (наприклад, перенос
       спричинений недоступним editMessageMedia): «перевикористаний» старий
       альбом було б ВИДАЛЕНО разом зі старим блоком, і заявка лишилась би
       без фото в архіві. */
    reusedPhotos=reusedPhotosNow&&!moveBlock;
    /* Фікс v91.31 (реальний EDIT-кейс, скриншоти «Золотоосіння»): підтверджені
       tgPhotoMsgIds/tgPhotoFileIds НЕ витираються на час спроби. Раніше wipe на
       старті спроби + kill/reload посередині відправки назавжди втрачали
       зв'язок зі СТАРИМИ фото в групі (вічні сироти-дублі), а частковий
       прогрес змішувався з підтвердженим станом. Нові id накопичуються у
       локальних масивах спроби + durably у черзі очищення як НЕПІДТВЕРДЖЕНІ;
       підтверджений стан підміняється тільки після успіху всієї спроби. */
    const attemptPhotoFileIds=[],attemptPhotoMsgIds=[];
    let photoSendAttempts = 0; // NEW: скільки фото реально намагались відправити (є локальна копія/fallback)
    let photoCursor=0;
    while(photoCursor<photosToSend.length&&!reusedPhotos){
      // Збираємо chunk до 10 фото (ліміт sendMediaGroup); фото без локальної
      // копії пропускається, як і раніше — тоді photosOk не зійдеться і спроба
      // чесно невдала (cleanup прибере доставлене).
      const chunk=[];
      while(photoCursor<photosToSend.length&&chunk.length<10){
        const fallbackId = prevTgPhotoFileIds[photoCursor] || (photoCursor===0 ? previousPrimaryPhotoFileId : null);
        const photoData = await resolvePhotoAsync(photosToSend[photoCursor], fallbackId);
        if(photoData){
          const blob = await photoSourceToBlob(photoData);
          chunk.push({blob,index:photoCursor});
        }
        photoCursor++;
      }
      if(!chunk.length)continue;
      photoSendAttempts+=chunk.length;
      let delivered=[];
      try{
        if(chunk.length===1){
          // Одинице фото (заявка з 1 фото або «хвостовий» чанк після 10/20…) —
          // звичайний sendPhoto; нумерація (i/n) глобальна по всій спробі.
          const idx=chunk[0].index;
          const caption=(photosToSend.length>1?`${photoCaptionBase} (${idx+1}/${photosToSend.length})`:photoCaptionBase);
          const form = new FormData();
          form.append('chat_id', chatId);
          form.append('caption', caption);
          form.append('photo', chunk[0].blob, 'foto.jpg');
          const data = await telegramBackupFetchJson(`https://api.telegram.org/bot${token}/sendPhoto`, {method:'POST', body: form},t);
          if(data.ok && data.result && data.result.message_id){
            const sizes = data.result.photo || [];
            delivered=[{messageId:data.result.message_id,fileId:sizes.length?sizes[sizes.length-1].file_id:null}];
          }
        }else{
          // Альбом: media — JSON-масив InputMediaPhoto з attach://-посиланнями
          // на поля форми photo<глобальний індекс>. Підпис — лише на першому
          // елементі; Telegram повертає МАСИВ Message — зберігаємо КОЖЕН
          // message_id (фото далі обробляються індивідуально: cleanup, edit,
          // відновлення file_id — усе працює як раніше).
          const media=chunk.map((item,i)=>(i===0
            ?{type:'photo',media:`attach://photo${item.index}`,caption:photoCaptionBase}
            :{type:'photo',media:`attach://photo${item.index}`}));
          const form=new FormData();
          form.append('chat_id', chatId);
          form.append('media', JSON.stringify(media));
          chunk.forEach(item=>form.append(`photo${item.index}`, item.blob, 'foto.jpg'));
          const data = await telegramBackupFetchJson(`https://api.telegram.org/bot${token}/sendMediaGroup`, {method:'POST', body: form},t);
          if(data.ok && Array.isArray(data.result)){
            delivered=data.result.map(msg=>{
              const sizes=msg.photo||[];
              return{messageId:msg.message_id,fileId:sizes.length?sizes[sizes.length-1].file_id:null};
            }).filter(msg=>msg.messageId);
          }
        }
      }catch(e){
        if(e&&e.telegramAmbiguous)throw e;
        globalThis.MTSafeError?.reportError?.(e,{scope:'telegram-photo-backup'});
      }
      if(delivered.length===chunk.length){
        // Durable-прогрес v91.31 без змін: кожен доставлений id — у чергу
        // очищення як НЕПІДТВЕРДЖЕНИЙ + збереження після кожного чанка.
        delivered.forEach((d,i)=>{
          attemptPhotoFileIds.push(d.fileId);
          attemptPhotoMsgIds.push(d.messageId);
          currentAttemptMsgIds.tgPhotoMsgIds.push(d.messageId);
          t.tgBackupCleanupMsgIds=[...new Set([...(t.tgBackupCleanupMsgIds||[]),d.messageId])];
        });
        await saveTicketsLocalOnly();
      }
    }
    // NEW: раніше стару копію видаляли, щойно проходив ТЕКСТ (t.tgBackedUp),
    // навіть якщо ВСІ фото не відправились (наприклад, короткий збій саме
    // sendPhoto) — нова версія лишалась без фото, а стара (де фото ще були)
    // вже видалена. Тепер видаляємо стару копію лише якщо текст пройшов І
    // (фото в заявці не було, або всі спроби відправки фото, які реально
    // відбулись, — успішні).
    const photosOk = reusedPhotos||(photoSendAttempts === photosToSend.length && attemptPhotoMsgIds.length === photosToSend.length);
    // 3) повний JSON-знімок УСІХ полів заявки — окремим файлом, це і є
    // "повний бекап" (а не лише те, що влізло в короткий текст вище).
    // v91.33: якщо блок лишається НА МІСЦІ (фото не змінювались) — JSON
    // редагується on place через editMessageMedia: інакше щосбереження
    // новий JSON опинявся б у самому низу каналу ПІСЛЯ наступних заявок і
    // блок заявки розривався. У режимі ПЕРЕНОСУ — свіжий sendDocument у
    // кінець нового блоку (id durably в черзі очищення до успіху).
    let jsonOk = false;
    try{
      const jsonTicket = securityTelegramSanitizeTicketForArchive(t);
      delete jsonTicket.tgBackupPending;
      const jsonBlob = new Blob([JSON.stringify(jsonTicket, null, 2)], {type:'application/json'});
      if(oldMsgIds.tgJsonMsgId&&!moveBlock){
        const edited = await editTelegramBackupDocumentMessage(t,chatId,oldMsgIds.tgJsonMsgId,jsonBlob,`ticket-${t.id}.json`);
        if(edited){
          jsonOk = true; reusedJson = true;
          t.tgJsonMsgId = oldMsgIds.tgJsonMsgId;
          await saveTicketsLocalOnly();
        }else{
          // Постійна відмова in-place редагування (наприклад, метод недоступний
          // для цього бота): запам'ятовуємо durably — наступні спроби підуть
          // ПОВНИМ переносом блоку (без розривів і без вічно невдалих спроб).
          t.tgJsonInPlaceUnsupported = true;
          await saveTicketsLocalOnly();
        }
      }else{
      const form = new FormData();
      form.append('chat_id', chatId);
      form.append('document', jsonBlob, `ticket-${t.id}.json`);
      const data = await telegramBackupFetchJson(`https://api.telegram.org/bot${token}/sendDocument`, {method:'POST', body: form},t);
      if(data.ok && data.result && data.result.message_id){
        jsonOk = true;
        t.tgJsonMsgId = data.result.message_id;
        currentAttemptMsgIds.tgJsonMsgId = data.result.message_id;
        if(moveBlock)t.tgBackupCleanupMsgIds=[...new Set([...(t.tgBackupCleanupMsgIds||[]),data.result.message_id])];
        await saveTicketsLocalOnly(); // фікс v91.31
      }
      }
    }catch(e){
      if(e && e.telegramAmbiguous) throw e;
      globalThis.MTSafeError?.reportError?.(e,{scope:'telegram-json-backup'});
    }
    // NEW: нова версія підтверджено відправлена повністю — тепер
    // безпечно прибрати стару копію. Якщо старої не було (перший бекап
    // цієї заявки) — deleteTicketTelegramMessages просто нічого не робить.
    if(sepOk && textOk && photosOk && jsonOk){
      t.tgBackedUp = true;
      // v91.33: у режимі ПЕРЕНОСУ видаляємо СТАРИЙ блок ЦІЛИКОМ — за durable-
      // знімком (id старої копії), бо поточні поля t уже вказують на новий
      // блок. reused-частини (in-place редагування) зі списку видалення
      // виключаються, як і раніше.
      const obsolete=moveBlock
        ?t.tgBackupMoveOldMsgIds
        :{tgSepMsgId:reusedSep?null:oldMsgIds.tgSepMsgId,tgTextMsgId:reusedText?null:oldMsgIds.tgTextMsgId,tgPhotoMsgIds:reusedPhotos?[]:oldMsgIds.tgPhotoMsgIds,tgJsonMsgId:reusedJson?null:oldMsgIds.tgJsonMsgId};
      const cleanup=await deleteTicketTelegramMessages(obsolete,token,chatId);t.tgBackupCleanupMsgIds=[...new Set([...(t.tgBackupCleanupMsgIds||[]),...cleanup.failedIds])];
      // фікс v91.31: підтверджений стан фото підміняється ТІЛЬКИ тут. id нової
      // спроби виходять із черги очищення (вони вже не сміття, а чинні фото).
      if(!reusedPhotos){t.tgPhotoMsgIds=attemptPhotoMsgIds;t.tgPhotoFileIds=attemptPhotoFileIds;}
      // v91.33: із черги очищення виходять УСІ підтверджені id цього блоку
      // (альбом і, при переносі, нові sep/текст/JSON; при in-place — старий
      // JSON, який тепер відредагований на місці).
      const confirmedNowIds=[...attemptPhotoMsgIds];
      if(moveBlock||reusedJson){
        [t.tgSepMsgId,t.tgTextMsgId,t.tgJsonMsgId].forEach(v=>{if(v)confirmedNowIds.push(Number(v));});
      }
      t.tgBackupCleanupMsgIds=(t.tgBackupCleanupMsgIds||[]).filter(id=>!confirmedNowIds.includes(Number(id)));
      if(moveBlock)t.tgBackupMoveOldMsgIds=null;
      // старі поля лишаються дублікатом першого фото — для сумісності зі старим кодом
      t.tgPhotoFileId = (t.tgPhotoFileIds && t.tgPhotoFileIds[0]) || null;
      t.tgPhotoMsgId = (t.tgPhotoMsgIds && t.tgPhotoMsgIds[0]) || null;
      t.tgPhotoKeys=photoKeys;t.tgBackupAmbiguous=false;
      backupSucceeded = true;
      t.tgBackupPending = t.tgBackupCleanupMsgIds.length>0;
    }
  }catch(e){ambiguousDelivery=e?.telegramAmbiguous===true;globalThis.MTSafeError?.reportError?.(e,{scope:'telegram-backup'});} // тихо — це лише резервна копія, не критична дія
  finally{
    if(!backupSucceeded){
      const attemptCleanup=await deleteTicketTelegramMessages(currentAttemptMsgIds, token, chatId);
      Object.assign(t, previousBackupState);
      // Фікс v91.31 (root cause дублів фото): невдалі видалення часткової
      // спроби більше НЕ викидаються. Якщо мережа флапнула так, що sendPhoto
      // пройшов, а deleteMessage — ні, ці повідомлення залишалися б у групі
      // назавжди: наступний успішний бекап додавав би свіжі поруч → «заявка
      // виглядає надісланою кілька разів». Тепер вони потрапляють у чергу
      // очищення (tgBackupCleanupMsgIds), яку наступна спроба прибере ДО
      // повторної відправки. permanentIds класифікує той самий механізм
      // (старе повідомлення, яке неможливо видалити → tgBackupStaleMsgIds +
      // одноразове попередження), як і післяуспішне очищення.
      if(attemptCleanup.failedIds.length||attemptCleanup.permanentIds.length){
        t.tgBackupCleanupMsgIds=[...new Set([...(t.tgBackupCleanupMsgIds||[]),...attemptCleanup.failedIds,...attemptCleanup.permanentIds])];
      }
      t.tgBackupAmbiguous=ambiguousDelivery;t.tgBackupPending=!ambiguousDelivery;
    }
    // NEW: раніше saveTickets() викликався лише в кінці "щасливого" шляху —
    // якщо зв'язок обривався десь на середині (а повідомлення в Telegram все
    // одно доходило), локально це не зберігалось і галочка "✅" губилась
    // назавжди, навіть після перезаходу в застосунок. Тепер зберігаємо й
    // перемальовуємо картку в будь-якому разі, незалежно від результату.
    await saveTicketsLocalOnly();
    refreshTicketCardDom(t.id);
  }
  return backupSucceeded;
}
// NEW: тестове повідомлення в Налаштуваннях — перевірити, що токен і chat_id правильні.
// Приймає chatId ззовні, щоб однією функцією перевіряти всі три призначення.

/* ---- Відновлення ОДНІЄЇ заявки з Telegram-архіву -------------------------
   Кожна заявка при бекапі (backupTicketToTelegram) додатково зберігається в
   групі повним JSON-файлом (ticket-<id>.json) з УСІМА полями: логін без пароля,
   номер договору, geo, нотатка майстра, а також ідентифікатори оригінальних
   повідомлень у групі (tgSepMsgId/tgTextMsgId/tgPhotoMsgId/tgJsonMsgId) —
   тому після відновлення кнопки "🕘" і "☁️✅" продовжують працювати так,
   ніби заявку й не видаляли, навіть якщо локальне фото вже загублено.
   Майстер сам відкриває потрібний .json у Telegram, копіює весь його текст
   і вставляє в модалку нижче — жодних токенів чи ручного набору полів. */
/* Чи стосується цей Telegram-JSON заявці, яка вже є локально. Шукаємо за
   оригінальним id (він є у файлі) і, як запасний варіант для старих файлів без
   id, за message_id уже відомих копій у групі. */
function findTicketForTelegramRestore(parsed){
  if(!parsed||typeof parsed!=='object')return null;
  const own=value=>String(value===undefined||value===null?'':value);
  const parsedIds=[parsed.id,...(Array.isArray(parsed.tgPhotoMsgIds)?parsed.tgPhotoMsgIds:[])].map(own).filter(Boolean);
  if(parsedIds.length){
    const byId=tickets.find(ticket=>ticket&&parsedIds.includes(own(ticket.id)));
    if(byId)return byId;
  }
  const messageIds=['tgSepMsgId','tgTextMsgId','tgPhotoMsgId','tgJsonMsgId'].map(key=>own(parsed[key])).filter(Boolean);
  if(!messageIds.length)return null;
  return tickets.find(ticket=>{
    if(!ticket)return false;
    const owned=[ticket.tgSepMsgId,ticket.tgTextMsgId,ticket.tgPhotoMsgId,ticket.tgJsonMsgId,...(Array.isArray(ticket.tgPhotoMsgIds)?ticket.tgPhotoMsgIds:[])].map(own).filter(Boolean);
    return owned.some(id=>messageIds.includes(id));
  })||null;
}
function restoreTicketFromTelegramJson(jsonText){
  let parsed;
  try{ parsed = JSON.parse(jsonText); }
  catch(e){ showToast('Не вдалося розпізнати текст — перевірте, що вставили ВЕСЬ вміст .json-файлу'); return false; }
  if(!parsed || typeof parsed !== 'object' || Array.isArray(parsed)){
    showToast('Схоже, це не файл заявки — перевірте, що скопіювали правильний .json'); return false;
  }
  // NEW: перевіряємо не лише наявність date, а й що це справді схоже на
  // заявку (дата у форматі ДД.ММ.РРРР, тип — непорожній рядок, сума — число,
  // якщо взагалі вказана) — щоб випадковий чи пошкоджений JSON не потрапив
  // у список заявок і не поламав рендер картки.
  if(typeof parsed.date !== 'string' || !/^\d{2}\.\d{2}\.\d{4}$/.test(parsed.date.trim())){
    showToast('У файлі немає коректної дати (формат ДД.ММ.РРРР) — це точно заявка з Майстер-Трекера?'); return false;
  }
  if(typeof parsed.type !== 'string' || !parsed.type.trim()){
    showToast('У файлі не вказано тип заявки — перевірте, що скопіювали правильний .json'); return false;
  }
  if(parsed.sum!==undefined && parsed.sum!==null && typeof parsed.sum!=='number' && isNaN(Number(parsed.sum))){
    showToast('Поле "сума" у файлі має неправильний формат — перевірте .json'); return false;
  }
  if(parsed.content!==undefined && parsed.content!==null && typeof parsed.content!=='string'){
    showToast('Поле "зміст" у файлі має неправильний формат — перевірте .json'); return false;
  }
  // NEW: якщо така заявка вже є в застосунку, копію не створюємо — інакше нова
  // заявка успадкувала б Telegram-id оригінала і могла б редагувати/видаляти
  // його бекап у групі. Відновлення справді відсутньої заявки працює як раніше.
  const existingTicket=findTicketForTelegramRestore(parsed);
  if(existingTicket){
    showToast('Ця заявка вже є в застосунку — відновлення не потрібне');
    return false;
  }
  const restored = JSON.parse(JSON.stringify(parsed));
  if(restored.sum!==undefined && restored.sum!==null) restored.sum = Number(restored.sum) || 0;
  restored.id = MTSyncEngineRuntime.uuid();
  delete restored.synced;
  tickets.push(restored);
  saveTickets();
  currentTicketDate = restored.date || currentTicketDate;
  renderTicketsScreen();
  showToast('✅ Заявку відновлено з Telegram!');
  return true;
}
function showRestoreFromTelegramModal(){
  openModal('♻️ Відновити заявку з Telegram', `
    <div style="font-size:12.5px; color:var(--text-dim); margin-bottom:10px; line-height:1.6;">
      1. Відкрийте закриту групу-архів у Telegram, знайдіть потрібну заявку (за датою чи адресою в тексті над файлами).<br>
      2. Відкрийте при ній файл <span style="font-family:var(--mono); font-size:11.5px;">ticket-XXXXXXXXXXXXX.json</span> — Telegram покаже його як текст — і скопіюйте увесь вміст файлу.<br>
      3. Вставте цей текст у поле нижче й натисніть "Відновити".
    </div>
    <textarea id="tgRestoreJsonInput" rows="8" style="width:100%; font-family:var(--mono); font-size:12px; resize:vertical;" placeholder='{"id":..., "type":"Ремонт", "date":"..."}'></textarea>
    <button type="button" class="btn btn-accent btn-block" id="tgRestoreJsonBtn" style="margin-top:10px;">♻️ Відновити заявку</button>
  `, {onOpen: (root)=>{
    root.querySelector('#tgRestoreJsonBtn').addEventListener('click', ()=>{
      const text = root.querySelector('#tgRestoreJsonInput').value.trim();
      if(!text){ showToast('Вставте текст .json-файлу'); return; }
      const ok = restoreTicketFromTelegramJson(text);
      if(ok) closeModal();
    });
  }});
}
async function sendTelegramTestMessage(chatId, label){
  const token = (settings.tgBotToken||'').trim();
  chatId = (chatId||'').trim();
  if(!token || !chatId){ showToast('Спочатку заповніть токен і відповідний Chat ID'); return; }
  try{
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method:'POST', headers:{'Content-Type':'application/json'},
      body: JSON.stringify({chat_id: chatId, text: `✅ Майстер-Трекер: зв'язок налаштовано (${label}).`})
    });
    const data = await res.json();
    showToast(data.ok ? 'Тестове повідомлення надіслано!' : `Помилка Telegram: ${data.description||'невідома'}`);
  }catch(e){ showToast('Не вдалося з\'єднатись із Telegram'); }
}

/* ---- Місячний звіт собі особисто (1-го числа, автоматично) ----
   Рахує зміни/години, кількість і суму заявок, та зведення встановленого
   обладнання/кабелю/робіт — усе за щойно завершений місяць. */
async function buildMonthlyTelegramReport(refDate){
  const projection=mtLocalReportProjection||(mtLocalReportProjection=await import('./dispatcher-report-projection.mjs'));
  const monthTickets=tickets.filter(t=>isSameMonth(t.date,refDate)&&!projection.LOCAL_REPORT_TEST_IDS.includes(String(t.id)));
  const onuStats=projection.localOnuStatistics(monthTickets,globalThis.MTDispatcherReportCore);
  const monthShifts = shifts.filter(s=>isSameMonth(s.date, refDate));
  const totalHours = monthShifts.reduce((s,x)=>s+(Number(x.hours)||0),0);
  const totalSum = monthTickets.reduce((s,t)=>s+(Number(t.sum)||0),0);
  const byType = {};
  monthTickets.forEach(t=>{ const ty=t.type||'Інше'; byType[ty] = (byType[ty]||0) + 1; });
  const lines = [];
  lines.push(`📊 ЗВІТ ЗА ${MONTH_NAMES[refDate.getMonth()].toUpperCase()} ${refDate.getFullYear()}`);
  lines.push('──────────');
  lines.push(`🕒 Змін: ${monthShifts.length}, годин: ${String(totalHours).replace('.',',')}`);
  lines.push(`🧾 Заявок: ${monthTickets.length}, сума: ${fmtMoney(totalSum)}`);
  Object.entries(byType).forEach(([ty,count])=> lines.push(`   • ${ty}: ${count}`));
  lines.push('──────────');
  lines.push('📦 Встановлено обладнання:');
  const eqLines = buildMonthlyEquipmentLines(monthTickets,onuStats);
  if(onuStats.unknown.length)lines.push('Потребують перевірки ONU: '+onuStats.unknown.length);
  if(eqLines.length) eqLines.forEach(l=> lines.push('   • '+l));
  else lines.push('   — немає даних');
  return lines.join('\n');
}
let mtMonthlyBusy=false;
function sendMonthlyTelegramReportNow(){return mtMonthlySend(true);}
function maybeSendMonthlyTelegramReport(){return mtMonthlySend(false);}
async function mtMonthlySend(manual){
  if(mtMonthlyBusy || !MTSingleWriterLock.canWrite())return;
  const chatId=String(settings.tgMyChatId||'').trim();
  if(!chatId||!String(settings.tgBotToken||'').trim()||navigator.onLine===false){
    if(manual)showToast('Перевірте інтернет і налаштування Telegram.');
    return;
  }
  mtMonthlyBusy=true;
  try{
    const now=new Date(),month=localMonthKey(now),key='mtMonthlyAttempt:'+month;
    if(localStorage.getItem('tgMonthlyReportMonth')===month){
      if(manual)showToast('Звіт за цей період уже надіслано.');
      return;
    }
    const attempt=localStorage.getItem(key);
    if(attempt==='sent'){if(manual)showToast('Звіт уже надіслано.');return;}
    if(attempt==='pending'){
      if(!manual)return;
      if(!await openConfirmModal({title:'Перевірте Telegram',message:'Підтвердження втрачено. Повторюйте лише якщо попереднього звіту точно немає в чаті.',confirmLabel:'У чаті немає, повторити',danger:true}))return;
    }
    const text=await buildMonthlyTelegramReport(new Date(now.getFullYear(),now.getMonth()-1,1));
    if(!MTSingleWriterLock.warn()||localStorage.getItem(key)!==attempt||String(settings.tgMyChatId||'').trim()!==chatId)return;
    if(text.length>4000){showToast('Звіт завеликий для Telegram. Скористайтеся копіюванням звіту.');return;}
    localStorage.setItem(key,'pending');
    const result=await sendToTelegramChat(chatId,text,null,null);
    if(result.ok){
      localStorage.setItem(key,'sent');localStorage.setItem('tgMonthlyReportMonth',month);
      if(manual)showToast('Звіт надіслано.');
    }else{
      if(result.rejected)localStorage.removeItem(key);
      showToast(result.rejected?'Telegram відхилив звіт. Повторіть у налаштуваннях.':'Доставку не підтверджено. Перевірте Telegram перед повтором.');
    }
  }catch(_error){showToast('Не вдалося підтвердити місячний звіт. Перевірте Telegram і сховище.');}
  finally{mtMonthlyBusy=false;}
}

/* ---- Спільний "двигун" для масової відправки в Telegram-групу ----
   Показує модалку з прогресом, шле по одній заявці з паузою (щоб не
   впертися в ліміти Telegram), дає кнопку "Зупинити". Використовується і для
   довантаження нових заявок, і для повного перезапису вже надісланих. */
let bulkExportRunning = false;
let bulkExportCancelled = false;
async function runBulkTelegramJob(list, title){
  bulkExportRunning = true;
  bulkExportCancelled = false;
  openModal(title, `
    <div style="text-align:center; padding:16px 10px;">
      <div style="font-size:14.5px; color:var(--text-dim); margin-bottom:10px;">Надсилаю заявки в групу…</div>
      <div class="tabular" id="bulkExportCounter" style="font-size:26px; font-weight:800;">0 / ${list.length}</div>
    </div>
    <button type="button" class="btn btn-danger btn-block" id="bulkExportCancelBtn">Зупинити</button>
  `, {onOpen: ()=>{
    document.getElementById('bulkExportCancelBtn').addEventListener('click', ()=>{ bulkExportCancelled = true; });
  }});

  let done = 0;
  // NEW: те саме застереження, що й у retrySyncQueue — без try/finally
  // виняток усередині циклу назавжди заблокував би повторний запуск і
  // лишив би модалку відкритою.
  try{
    for(const t of list){
      if(bulkExportCancelled) break;
      await backupTicketToTelegram(t);
      done++;
      const counterEl = document.getElementById('bulkExportCounter');
      if(counterEl) counterEl.textContent = `${done} / ${list.length}`;
      await new Promise(r=>setTimeout(r, 1400));
    }
  } finally {
    bulkExportRunning = false;
    closeModal();
  }
  showToast(bulkExportCancelled ? `Зупинено: оброблено ${done} з ${list.length}` : `Готово: оброблено ${done} заявок(и)`);
}

/* ---- Одноразове вивантаження вже наявних заявок у групу-архів ----
   Для заявок, створених до налаштування бота. Надсилає лише ті, яких у
   групі ще НІКОЛИ не було — редаговані вже синхронізуються самі при
   збереженні, а вже надіслані пропускаються (щоб не плодити дублі). */
async function bulkExportTicketsToTelegram(){
  if(bulkExportRunning){ showToast('Вивантаження вже триває'); return; }
  const token = (settings.tgBotToken||'').trim();
  const chatId = (settings.tgBackupChatId||'').trim();
  if(!token || !chatId){ showToast('Спочатку налаштуйте токен і Chat ID групи вище'); return; }
  const todo = tickets.filter(t => !t.tgBackedUp && t.content);
  if(!todo.length){ showToast('Усі заявки вже вивантажено в групу'); return; }
  const etaMin = Math.ceil(todo.length * 1.4 / 60);
  if(!await openConfirmModal({title:`Надіслати ${todo.length} заявок(и) в Telegram?`,message:`Орієнтовно ~${etaMin} хв через навмисну паузу між заявками для лімітів Telegram. Не закривайте застосунок, поки триває відправлення.`,confirmLabel:'Надіслати',danger:true})) return;
  await runBulkTelegramJob(todo, 'Вивантаження в Telegram');
}

/* ---- Повний перезапис УЖЕ надісланих заявок ----
   На відміну від функції вище — бере геть усі заявки з текстом, незалежно
   від того, чи вони вже позначені tgBackedUp. Кожну спочатку видаляє з групи
   (старі повідомлення), потім шле заново — текст + фото + повний JSON-файл.
   Потрібно, наприклад, якщо бот/функцію бекапу додали пізніше, і старі заявки
   в групі є лише текстом без JSON-файлу — цим можна "дотягнути" їх до повного
   формату заднім числом. */
async function resyncAllTicketsToTelegram(){
  if(bulkExportRunning){ showToast('Вивантаження вже триває'); return; }
  const token = (settings.tgBotToken||'').trim();
  const chatId = (settings.tgBackupChatId||'').trim();
  if(!token || !chatId){ showToast('Спочатку налаштуйте токен і Chat ID групи вище'); return; }
  const all = tickets.filter(t => t.content);
  if(!all.length){ showToast('Немає заявок для вивантаження'); return; }
  const etaMin = Math.ceil(all.length * 1.4 / 60);
  if(!await openConfirmModal({title:`Перезаписати всі ${all.length} заявок у групі?`,message:`Старі повідомлення кожної заявки буде видалено, замість них надіслано свіжі (текст + фото + повний JSON-файл). Орієнтовно ~${etaMin} хв; не закривайте застосунок, поки триває.`,confirmLabel:'Перезаписати',danger:true})) return;
  await runBulkTelegramJob(all, 'Перезапис усіх заявок у Telegram');
}

/* Поділитися заявкою (текст + фото, якщо є) — відкриває системне меню «Поділитися»,
   де серед застосунків буде Viber, якщо він встановлений на телефоні. */

;
// js/telegram-full-snapshot.js
/* v91.34: ПОВНИЙ Telegram-снапшот (аварійне відновлення / disaster recovery).
   Telegram Bot API не вміє читати історію каналу (getUpdates тримає апдейти
   до 24 год, методів типу getHistory немає), тому «дочитати» старі поодинокі
   ticket-*.json після чистого встановлення НЕМОЖЛИВО. Натомість getChat
   повертає pinned_message ЦІЛКОМ (з document.file_id) — закріплений файл
   доступний боту на чистій установці без читання історії. На цьому будовано:
     1) «Створити повний снапшот» — ОДИН sendDocument із усіма заявками
        (без фото-бінарників і системних секретів), потім pinChatMessage.
        Надійність: спершу файл повністю надіслано й підтверджено, і ЛИШЕ
        потім закріплено; delete-first НЕМАЄ, попередні снапшоти НЕ видаляються
        (мінімум 2 останні залишаються точками відновлення). Якщо новий
        снапшот не створено/не закріплено — попередній закріплений лишається
        робочим якорем.
     2) «Відновити з Telegram» — getChat → pinned document → getFile →
        завантажити → предпросмотр (скільки нових/існуючих/видалених/фото) →
        merge за ОРИГІНАЛЬНИМ ticket.id: наявні локальні заявки НЕ
        перезаписуються, відсутні додаються зі своїм id і tgBackedUp=true
        (копія вже в каналі → повторної відправки немає). Фото доз завантажуються
        через tgPhotoFileIds/legacy tgPhotoFileId обмеженим паралелізмом;
        недоступне фото НЕ валить заявку — рахується у «фото недоступні».
   Restore НЕ чіпає: IndexedDB (не очищає), налаштування, Google Sheets
   (жодних sync-викликів), звичайний бекап v91.33 (жодних нових send/delete/edit).
   У снапшоті немає системних секретів (tgBotToken, syncHmacSecret тощо —
   спільний securityStripSystemSecrets) і самих фото (лише file_id). */

const MT_FULL_SNAPSHOT_SCHEMA = 1;
const MT_FULL_SNAPSHOT_NAME = 'master-tracker-full-backup.json';
const MT_PHOTO_RESTORE_CONCURRENCY = 2; // делікатно до Telegram rate limits

/* ---- Побудова об'єкта снапшота (чиста функція) ---- */
function mtFullSnapshotStripTicket(t){
  const clean=securityTelegramSanitizeTicketForArchive(t);
  delete clean.telegramSecretsExcluded;
  // Службовий runtime-стан у снапшоті не потрібен
  delete clean.tgBackupPending;
  delete clean.tgBackupCleanupMsgIds;
  delete clean.tgBackupCleanupAttempts;
  delete clean.tgBackupStaleMsgIds;
  delete clean.tgBackupMoveOldMsgIds;
  delete clean.tgBackupAmbiguous;
  return clean;
}
function buildFullSnapshotObject(nowMs){
  const ts=Number(nowMs)||Date.now();
  return {
    MT_FULL_SNAPSHOT:1,
    schema:MT_FULL_SNAPSHOT_SCHEMA,
    savedAtMs:ts,
    savedAt:new Date(ts).toISOString(),
    appVersion:typeof APP_VERSION!=='undefined'?String(APP_VERSION):'',
    tickets:(tickets||[]).map(mtFullSnapshotStripTicket),
    deleted:(deletedTickets||[]).map(t=>({id:t&&t.id,deletedAt:t&&t.deletedAt||null,date:(t&&t.date)||'',time:(t&&t.time)||'',type:(t&&t.type)||''}))
  };
}

/* ---- Створення: sendDocument → pinChatMessage (без delete-first) ---- */
async function createTelegramFullSnapshot(){
  const token=(settings.tgBotToken||'').trim(),chatId=(settings.tgBackupChatId||'').trim();
  if(!token||!chatId)return{ok:false,stage:'config',reason:'Не налаштовано токен бота або Chat ID архіву'};
  const snapshot=buildFullSnapshotObject();
  try{
    const blob=new Blob([JSON.stringify(snapshot,null,1)],{type:'application/json'});
    const form=new FormData();
    form.append('chat_id',chatId);
    form.append('document',blob,MT_FULL_SNAPSHOT_NAME);
    // sendDocument входить в ambiguous-список fetchWithRetry: обрив із втраченою
    // відповіддю чесно кидається далі — файл міг доїхати, але МИ ЙОГО НЕ ПІНИМО
    // (не знаємо message_id), тож старий закріплений снапшот лишається якорем.
    const response=await fetchWithRetry(`https://api.telegram.org/bot${token}/sendDocument`,{method:'POST',body:form});
    const data=await response.json();
    if(!(data&&data.ok&&data.result&&data.result.message_id)){
      return{ok:false,stage:'send',reason:(data&&data.description)||'sendDocument failed'};
    }
    const messageId=data.result.message_id;
    const pinResponse=await fetchWithRetry(`https://api.telegram.org/bot${token}/pinChatMessage`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({chat_id:chatId,message_id:messageId})});
    const pin=await pinResponse.json();
    if(!(pin&&pin.ok)){
      // T17: файл у каналі є (залишиться резервною копією), але якір не змінено —
      // попередній закріплений снапшот робочий.
      return{ok:false,stage:'pin',messageId,reason:(pin&&pin.description)||'pinChatMessage failed'};
    }
    return{ok:true,messageId,count:snapshot.tickets.length,savedAt:snapshot.savedAt};
  }catch(e){
    globalThis.MTSafeError?.reportError?.(e,{scope:'telegram-full-snapshot-create'});
    return{ok:false,stage:'network',reason:String((e&&e.message)||e)};
  }
}

/* ---- Читання якоря: getChat → pinned document → завантаження ---- */
function validateFullSnapshot(s){
  if(!s||typeof s!=='object'||Array.isArray(s))return{ok:false,reason:'Структура снапшота некоректна'};
  if(s.MT_FULL_SNAPSHOT!==1||Number(s.schema)!==MT_FULL_SNAPSHOT_SCHEMA)return{ok:false,reason:'Непідтримувана схема снапшота (schema='+String(s&&s.schema)+')'};
  if(!Array.isArray(s.tickets))return{ok:false,reason:'У снапшоті немає списку заявок'};
  return{ok:true};
}
async function fetchTelegramFullSnapshot(){
  const token=(settings.tgBotToken||'').trim(),chatId=(settings.tgBackupChatId||'').trim();
  if(!token||!chatId)return{ok:false,reason:'Не налаштовано токен бота або Chat ID архіву'};
  try{
    const chatResponse=await fetchWithRetry(`https://api.telegram.org/bot${token}/getChat`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({chat_id:chatId})});
    const chat=await chatResponse.json();
    const pinned=chat&&chat.result&&chat.result.pinned_message;
    const doc=pinned&&pinned.document;
    if(!doc||!doc.file_id)return{ok:false,reason:'У каналі-архіві немає закріпленого повного снапшота'};
    const name=String(doc.file_name||'');
    if(name&&name!==MT_FULL_SNAPSHOT_NAME)return{ok:false,reason:'Закріплений файл — не повний снапшот ('+name+')'};
    const fileResponse=await fetchWithRetry(`https://api.telegram.org/bot${token}/getFile?file_id=${encodeURIComponent(doc.file_id)}`);
    const fileInfo=await fileResponse.json();
    if(!(fileInfo&&fileInfo.ok&&fileInfo.result&&fileInfo.result.file_path))return{ok:false,reason:'Telegram не віддав метадані файлу снапшота'};
    const download=await fetch(`https://api.telegram.org/file/bot${token}/${fileInfo.result.file_path}`);
    const text=await download.text();
    let parsed;
    try{parsed=JSON.parse(text);}catch(_e){return{ok:false,reason:'Снапшот не є коректним JSON'};}
    const check=validateFullSnapshot(parsed);
    if(!check.ok)return{ok:false,reason:check.reason};
    return{ok:true,snapshot:parsed,savedAt:parsed.savedAt||''};
  }catch(e){
    globalThis.MTSafeError?.reportError?.(e,{scope:'telegram-full-snapshot-fetch'});
    return{ok:false,reason:'Мережева помилка під час читання снапшота'};
  }
}

/* ---- Дедуплікація версій: останній запис по ticket.id перемагає ---- */
function dedupeSnapshotTickets(list){
  const byId=new Map(),invalid=[];
  (list||[]).forEach(t=>{
    if(!t||typeof t!=='object'||t.id===undefined||t.id===null||String(t.id).trim()===''){invalid.push(t);return;}
    byId.set(String(t.id),t); // детерміновано: остання версія в масиві — актуальна
  });
  return{tickets:[...byId.values()],invalid};
}

/* ---- Пари «локальний ключ фото → Telegram file_id» (з легасі) ---- */
function mtSnapshotPhotoKeyPairs(t){
  const keys=(t.photos&&t.photos.length)?t.photos:(t.photo?[t.photo]:[]);
  return keys.map((key,i)=>({
    key:String(key||''),
    fileId:(t.tgPhotoFileIds&&t.tgPhotoFileIds[i])||(i===0&&t.tgPhotoFileId)||null
  }));
}

/* ---- Аналіз для предпросмотра (чиста функція, без змін даних) ---- */
function analyzeSnapshotForRestore(snapshot){
  const check=validateFullSnapshot(snapshot);
  if(!check.ok)return{ok:false,reason:check.reason};
  const {tickets:uniq,invalid}=dedupeSnapshotTickets(snapshot.tickets);
  const deletedMap=new Map();
  (Array.isArray(snapshot.deleted)?snapshot.deleted:[]).forEach(d=>{if(d&&d.id!==undefined&&d.id!==null)deletedMap.set(String(d.id),d);});
  let newCount=0,existingCount=0,deletedCount=0,photoJobs=0;
  const rows=[];
  uniq.forEach(t=>{
    const id=String(t.id);
    let status='new';
    if((tickets||[]).some(x=>x&&String(x.id)===id)){status='existing';existingCount++;}
    else if(deletedMap.has(id)){status='deleted';deletedCount++;}
    else{newCount++;photoJobs+=mtSnapshotPhotoKeyPairs(t).filter(p=>p.fileId).length;}
    rows.push({id,type:t.type||'',date:t.date||'',time:t.time||'',sum:Number(t.sum)||0,status});
  });
  return{ok:true,total:(snapshot.tickets||[]).length,unique:uniq.length,
    duplicateVersions:((snapshot.tickets||[]).length-uniq.length),invalid:invalid.length,
    newCount,existingCount,deletedCount,photoJobs,
    tombstones:deletedMap.size,savedAt:snapshot.savedAt||'',rows};
}

/* ---- Нормалізація відновленої заявки (без пошкоджень, з дефолтами) ---- */
function mtNormalizeRestoredTicket(s){
  if(typeof s.date!=='string'||!/^\d{2}\.\d{2}\.\d{4}$/.test(s.date.trim()))return null;
  if(typeof s.type!=='string'||!s.type.trim())return null;
  if(s.content!==undefined&&s.content!==null&&typeof s.content!=='string')return null;
  if(s.sum!==undefined&&s.sum!==null&&typeof s.sum!=='number'&&isNaN(Number(s.sum)))return null;
  const t=Object.assign(blankTicketObject(),s);
  t.id=String(s.id); // ОРИГІНАЛЬНИЙ id — ключ дедуплікації (не новий UUID)
  t.sum=(s.sum===undefined||s.sum===null)?0:(Number(s.sum)||0);
  if(!Array.isArray(t.photos))t.photos=t.photo?[t.photo]:[];
  if(!Array.isArray(t.tags))t.tags=[];
  if(!Array.isArray(t.tgPhotoFileIds))t.tgPhotoFileIds=[];
  if(!Array.isArray(t.tgPhotoMsgIds))t.tgPhotoMsgIds=[];
  // transient Telegram-стан — чистий: restore не повинен нікого видаляти/пересилати
  t.tgBackupPending=false;
  t.tgBackupCleanupMsgIds=[];
  t.tgBackupCleanupAttempts={};
  t.tgBackupStaleMsgIds=[];
  t.tgBackupAmbiguous=false;
  t.tgBackupMoveOldMsgIds=null;
  // Повна копія вже лежить у каналі → звичайний re-archive НЕ шле повторно
  if(t.tgJsonMsgId)t.tgBackedUp=true;
  return t;
}

/* ---- Restore: merge за ticket.id, без синків і без Telegram-відправки ---- */
async function restoreFromTelegramFullSnapshot(snapshot,onProgress){
  const check=validateFullSnapshot(snapshot);
  if(!check.ok)return{ok:false,reason:check.reason};
  const deletedMap=new Map();
  (Array.isArray(snapshot.deleted)?snapshot.deleted:[]).forEach(d=>{if(d&&d.id!==undefined&&d.id!==null)deletedMap.set(String(d.id),d);});
  const {tickets:uniq,invalid}=dedupeSnapshotTickets(snapshot.tickets);
  const restored=[],errors=[];
  invalid.forEach(()=>errors.push({id:'(без id)',reason:'некоректний запис у снапшоті (відсутній коректний id)'}));
  let skippedExisting=0,skippedDeleted=0;
  for(const s of uniq){
    const id=String(s.id);
    if((tickets||[]).some(x=>x&&String(x.id)===id)){skippedExisting++;continue;} // T2/T3: ідемпотентно
    if(deletedMap.has(id)){skippedDeleted++;continue;} // видалені не воскресаємо
    const t=mtNormalizeRestoredTicket(s);
    if(!t){errors.push({id,reason:'некоректний запис заявки у снапшоті'});continue;} // T13/T14
    tickets.push(t);
    restored.push(t);
    if(onProgress)onProgress({stage:'ticket',id,done:restored.length});
  }
  if(restored.length)await saveTicketsLocalOnly(); // durable локально; БЕЗ sync/Sheets (T23)
  // Фото: для ВСІХ заявок снапшота, які є локально (щойно відновлені І вже
  // існуючі — повторний запуск дозавантажує пропущене), гейт photoDbGet робить
  // це ідемпотентним; обмежений паралелізм; fail ≠ fail заявки
  const jobs=[];
  uniq.forEach(s=>{
    const id=String(s.id);
    if(!(tickets||[]).some(x=>x&&String(x.id)===id))return;
    mtSnapshotPhotoKeyPairs(s).forEach(p=>{if(p.fileId)jobs.push({key:p.key,fileId:p.fileId});});
  });
  const photos={need:jobs.length,restored:0,failed:0,skippedExisting:0};
  let cursor=0;
  async function mtPhotoWorker(){
    while(cursor<jobs.length){
      const job=jobs[cursor++];
      try{
        if(await photoDbGet(job.key)){photos.skippedExisting++;} // T20: вже завантажене раніше
        else{
          const dataUrl=await fetchPhotoFromTelegram(job.fileId);
          if(typeof dataUrl==='string'&&dataUrl.startsWith('data:')&&await photoDbPut(job.key,dataUrl)){photos.restored++;}
          else photos.failed++;
        }
      }catch(_e){photos.failed++;}
      if(onProgress)onProgress({stage:'photo',restored:photos.restored,failed:photos.failed,left:jobs.length-cursor});
    }
  }
  if(jobs.length){
    const workers=[];
    for(let i=0;i<Math.min(MT_PHOTO_RESTORE_CONCURRENCY,jobs.length);i++)workers.push(mtPhotoWorker());
    await Promise.all(workers);
  }
  return{ok:true,restored:restored.length,skippedExisting,skippedDeleted,errors,photos,
    restoredIds:restored.map(t=>t.id)};
}

/* ---- UI-обгортки (тости/модалки; жодної логіки даних) ---- */
function mtFullSnapshotGuardsConfigured(){
  if(!(settings.tgBotToken||'').trim()||!(settings.tgBackupChatId||'').trim()){
    showToast('Спочатку вкажіть токен бота і Chat ID архіву в Налаштуваннях');
    return false;
  }
  return true;
}
async function createFullSnapshotWithUi(){
  if(!mtFullSnapshotGuardsConfigured())return;
  showToast('Створюю повний снапшот…');
  const res=await createTelegramFullSnapshot();
  if(res.ok)showToast('✅ Повний снапшот створено та закріплено в каналі ('+res.count+' заявок)');
  else if(res.stage==='pin')showToast('⚠️ Снапшот надіслано, але закріпити не вдалося: '+(res.reason||'')+' — попередній снапшот лишається чинним');
  else showToast('❌ Снапшот не створено: '+(res.reason||'невідома помилка'));
}
async function openTelegramRestorePreviewModal(){
  if(!mtFullSnapshotGuardsConfigured())return;
  showToast('Шукаю закріплений повний снапшот…');
  const found=await fetchTelegramFullSnapshot();
  if(!found.ok){showToast('❌ '+(found.reason||'снапшот недоступний'));return;}
  const a=analyzeSnapshotForRestore(found.snapshot);
  if(!a.ok){showToast('❌ '+a.reason);return;}
  const extra=[
    a.duplicateVersions?`<div style="font-size:12px;color:var(--text-dim);">Версій-дублів (береться остання): ${a.duplicateVersions}</div>`:'',
    a.invalid?`<div style="font-size:12px;color:var(--text-dim);">Пошкоджених записів пропущено: ${a.invalid}</div>`:''
  ].join('');
  openModal('Telegram-бекап знайдено',`
    <div style="font-size:13.5px; line-height:1.7; margin-bottom:10px;">
      Дата снапшота: <b>${escapeHtml(a.savedAt||'—')}</b><br>
      Заявок: <b>${a.total}</b><br>
      Нових: <b>${a.newCount}</b><br>
      Уже существуют: <b>${a.existingCount}</b><br>
      Удалённых/tombstones: <b>${a.deletedCount}</b><br>
      Фото к восстановлению: <b>${a.photoJobs}</b>
    </div>
    ${extra}
    <div style="font-size:11.5px; color:var(--text-dim); line-height:1.5; margin:8px 0;">
      Наявні локальні заявки не перезаписуються. Відновлення не надсилає нічого
      в Telegram і не запускає синхронізацію. Фото доливаються з каналу (частина
      може бути недоступна — заявки все одно відновляться).
    </div>
    <div class="row wrap" style="margin-top:10px;">
      <button class="btn btn-accent" id="mtRestoreConfirmBtn" style="flex:1 1 45%;">Відновити</button>
      <button class="btn" id="mtRestoreCancelBtn" style="flex:1 1 45%;">Скасувати</button>
    </div>
  `,{onOpen:(root)=>{
    root.querySelector('#mtRestoreCancelBtn').addEventListener('click',()=>closeModal());
    root.querySelector('#mtRestoreConfirmBtn').addEventListener('click',async()=>{
      const confirmBtn=root.querySelector('#mtRestoreConfirmBtn');
      confirmBtn.disabled=true;
      confirmBtn.textContent='Відновлюю…';
      const res=await restoreFromTelegramFullSnapshot(found.snapshot);
      closeModal();
      if(typeof renderTicketsScreen==='function')renderTicketsScreen();
      if(!res.ok){showToast('❌ '+(res.reason||'помилка відновлення'));return;}
      openModal('Відновлення завершено',`
        <div style="font-size:13.5px; line-height:1.8;">
          Відновлено заявок: <b>${res.restored}</b><br>
          Пропущено існуючих: <b>${res.skippedExisting}</b><br>
          Пропущено видалених (tombstones): <b>${res.skippedDeleted}</b><br>
          Відновлено фото: <b>${res.photos.restored}</b><br>
          Фото недоступні: <b>${res.photos.failed}</b><br>
          Помилок: <b>${res.errors.length}</b>
        </div>
        <button class="btn btn-accent btn-block" id="mtRestoreDoneBtn" style="margin-top:12px;">Готово</button>
      `,{onOpen:(doneRoot)=>{doneRoot.querySelector('#mtRestoreDoneBtn').addEventListener('click',()=>closeModal());}});
    });
  }});
}
// Делегований прив'язування: кнопки можуть перемальовуватись разом із налаштуваннями
document.addEventListener('click',(e)=>{
  const target=e.target;
  if(target&&target.closest){
    if(target.closest('#mtFullSnapshotCreateBtn')){e.preventDefault();createFullSnapshotWithUi();return;}
    if(target.closest('#mtFullSnapshotRestoreBtn')){e.preventDefault();openTelegramRestorePreviewModal();return;}
  }
});

;
// js/shifts-domain.js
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

;
// js/ticket-editor-domain.js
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

;
// js/ticket-editor-financial.js
/* Editor totals and mixed-payment presentation. Classic-script API; no initialization. */
function mtOriginalFinance(){
  if(typeof editingTicketId==='undefined'||editingTicketId==null||typeof tickets==='undefined')return null;
  return tickets.find(t=>String(t.id)===String(editingTicketId))||null;
}
function mtFinanceKey(s,feeOnly=false){
  const rows=(items,project)=>items.filter(i=>i.checked!==false).map(project).map(x=>JSON.stringify(x)).sort();
  const fee=[s.type,ticketBaseCallFee(s),rows(s.equipment||[],e=>[e.id,e.price,e.qty??1,e.priceBasis])];
  if(feeOnly)return JSON.stringify(fee);
  return JSON.stringify([...fee,Number(s.tariff||0),s.payment||'',
    rows((s.cables||[]).filter(c=>c.meters>0),c=>[c.id,c.meters,c.pricePerMeter]),
    rows(s.presetWorks||[],w=>[w.id,w.qty??1,w.price]),
    (s.additionalWork||[]).filter(w=>w.sum).map(w=>w.sum)]);
}
function mtPreviousFee(){
  const t=mtOriginalFinance();
  return t&&mtFinanceKey(t,true)===mtFinanceKey(calcState,true)?t.callFee:undefined;
}
function mtUnchangedMoney(){
  const t=mtOriginalFinance();
  if(!t||t.sum==null||ticketUsesRawEditor(t))return null;
  const current={...calcState,tariff:ticketNumberValue(document.getElementById('f_tariff').value),
    payment:document.getElementById('f_payment').value};
  const original={...t,cables:mtEditorCableRows(t),equipment:mergeEquipmentWithCatalog(t.equipment,getEquipmentConfig()),
    presetWorks:mergePresetWorksWithCatalog(t.presetWorks,getWorkTypesConfig())};
  return mtFinanceKey(original)===mtFinanceKey(current)?t:null;
}
function computeTotal(){
  if(mtInvalidTicketNumbers().length){document.getElementById('calcTotal').textContent='Перевірте числа';return NaN;}
  let calculation;
  if(ticketUsesRawEditor(calcState)){ // NEW: для відновленої з хмари заявки сума вводиться вручну
    if(calcState.amountUnknown&&!document.getElementById('f_rawSum').value.trim()){
      document.getElementById('calcTotal').textContent='Сума невідома';return NaN;
    }
    calculation=calculateTicketTotal({cloudImported:true,rawSum:ticketNumberValue(document.getElementById('f_rawSum').value)});
    document.getElementById('calcTotal').textContent = fmtMoney(calculation.total);
    return calculation.total;
  }
  // NEW: якщо оплату позначено як "Безкоштовно" — сума завжди 0, незалежно
  // від того, скільки обладнання/робіт/кабелів заповнено в калькуляторі
  // (раніше сума рахувалась як завжди, і "Безкоштовно" в оплаті на неї не впливало).
  const paymentEl = document.getElementById('f_payment');
  if(paymentEl && paymentEl.value === 'Безкоштовно'){
    calculation = calculateTicketTotal({payment:'Безкоштовно'});
    document.getElementById('calcTotal').textContent = fmtMoney(calculation.total);
    return calculation.total;
  }
  calculation = calculateTicketTotal({
    type:getEffectiveType(),
    preservedFee:mtPreviousFee(),
    freeRepairCallThreshold:Number(settings.freeRepairCallThreshold)||0,
    payment: paymentEl ? paymentEl.value : '',
    baseCallFee:ticketBaseCallFee(calcState),
    callFee:ticketNumberValue(document.getElementById('f_callFee').value),
    tariff:ticketNumberValue(document.getElementById('f_tariff').value),
    equipment: calcState.equipment,
    cables: calcState.cables,
    additionalWork: calcState.additionalWork,
    presetWorks: calcState.presetWorks
  });
  const saved=mtUnchangedMoney();
  if(saved)calculation.total=Number(saved.sum);
  document.getElementById('calcTotal').textContent = Number.isFinite(calculation.total)?fmtMoney(calculation.total):'Сума поза межами';
  if(paymentEl && paymentEl.value === 'Змішана') renderMixedPaymentItems(); // NEW: перелік позицій і підсумок готівка/безготівка перераховуються при будь-якій зміні складу/цін
  return calculation.total;
}

// NEW: замість двох порожніх полів "скільки готівкою / скільки
// безготівкою" (які треба було рахувати вручну — саме те, для чого
// калькулятор і існує) — список УЖЕ вибраних позицій (виклик, тариф,
// обладнання, кабелі, роботи) з перемикачем 💵/💳 на кожну. Розбивка
// готівка/безготівка рахується сама, завжди гарантовано збігається із
// загальною сумою — рахувати в умі більше не треба.
function buildMixedPaymentItems(){
  return buildMixedPaymentItemsFromTicket({
    type: getEffectiveType(),
    preservedFee:mtPreviousFee(),
    freeRepairCallThreshold:Number(settings.freeRepairCallThreshold)||0,
    baseCallFee:ticketBaseCallFee(calcState),
    callFee: ticketNumberValue(document.getElementById('f_callFee').value),
    tariff: ticketNumberValue(document.getElementById('f_tariff').value),
    equipment: calcState.equipment, cables: calcState.cables,
    presetWorks: calcState.presetWorks, additionalWork: calcState.additionalWork
  });
}
// NEW: та сама розбивка на позиції, що й для живої форми (buildMixedPaymentItems
// вище), але працює з уже ЗБЕРЕЖЕНОЮ заявкою (без DOM-полів) — потрібна, щоб
// показати в тексті заявки й у профілі абонента не просто дві суми, а
// конкретно ЩО саме куплено готівкою, а що безготівкою.
// NEW: рядки "готівка: X (перелік позицій), безготівка: Y (перелік позицій)"
// для тексту заявки/профілю — щоб диспетчер одразу бачив, ЩО саме за яку
// оплату, а не лише дві суми без прив'язки до конкретного обладнання.
function renderMixedPaymentItems(){
  const wrap = document.getElementById('mixedPaymentItemsWrap');
  if(!wrap) return;
  const original=mtOriginalFinance();
  if(ticketUsesRawEditor(calcState)){
    wrap.textContent='Для імпортованої заявки потрібен підтверджений розподіл.';
    const hint=document.getElementById('mixedPaymentHint');
    if(hint)hint.textContent=original?.payment==='Змішана'?buildMixedPaymentBreakdownLines({...original,itemPayments:null})[0]:'';
    return;
  }
  const items = buildMixedPaymentItems();
  if(original?.payment==='Змішана'&&mtUnchangedMoney()&&items.some(i=>i.amount>0&&!original.itemPayments?.[i.key])){
    wrap.textContent='Збережено історичний розподіл без деталізації.';
    calcState.cashAmount=original.cashAmount;calcState.cardAmount=original.cardAmount;
    document.getElementById('mixedPaymentHint').textContent=buildMixedPaymentBreakdownLines({...original,itemPayments:null})[0];
    return;
  }
  if(!calcState.itemPayments) calcState.itemPayments = {};
  // NEW: нову позицію (щойно додану заявку/обладнання) за замовчуванням
  // ставимо на "готівка" — типовий випадок "усе готівкою, крім однієї-двох
  // позицій" вимагає найменше тапів (перемкнути лише виняток на 💳)
  items.forEach(it=>{ if(!calcState.itemPayments[it.key]) calcState.itemPayments[it.key] = 'cash'; });
  if(!items.length){
    wrap.innerHTML = `<div style="font-size:12.5px; color:var(--text-faint); padding:6px 0;">Спочатку додайте виклик/обладнання/роботи вище</div>`;
  } else {
    wrap.innerHTML = items.map(it=>{
      const method = calcState.itemPayments[it.key];
      return `<div class="row" style="justify-content:space-between; align-items:center; gap:8px; padding:7px 0; border-bottom:1px solid var(--border);">
        <span style="flex:1; font-size:13.5px;">${escapeHtml(it.label)} — ${fmtMoney(it.amount)}</span>
        <div class="row" style="gap:4px;">
          <button type="button" class="btn btn-sm mixed-item-toggle ${method==='cash'?'btn-accent':''}" data-key="${escapeHtml(it.key)}" data-method="cash">💵</button>
          <button type="button" class="btn btn-sm mixed-item-toggle ${method==='card'?'btn-accent':''}" data-key="${escapeHtml(it.key)}" data-method="card">💳</button>
        </div>
      </div>`;
    }).join('');
  }
  // NEW: розбивка рахується сама з призначень вище — завжди коректна,
  // на відміну від ручного вводу двох чисел, де легко помилитись.
  const cash = items.reduce((s,it)=> s + (calcState.itemPayments[it.key]==='cash' ? mtCents(it.amount) : 0), 0)/100;
  const card = items.reduce((s,it)=> s + (calcState.itemPayments[it.key]==='card' ? mtCents(it.amount) : 0), 0)/100;
  calcState.cashAmount = mtMoney(cash);
  calcState.cardAmount = mtMoney(card);
  const hint = document.getElementById('mixedPaymentHint');
  if(hint) hint.innerHTML = `💵 Готівка: <b>${fmtMoney(cash)}</b> · 💳 Безготівка: <b>${fmtMoney(card)}</b>`;
}

// NEW: показує список позицій розбивки лише для "Змішана оплата" — коли
// частину суми (наприклад, абонплату) абонент кинув на карту, а частину
// (наприклад, роутер) віддав готівкою просто в руки. Раніше вся сума заявки
// могла бути зарахована лише ОДНИМ способом оплати, хоча реально бувало
// по-різному — звідси й плутанина при звірці з диспетчером.
function updateMixedPaymentVisibility(){
  const wrap = document.getElementById('mixedPaymentWrap');
  if(!wrap) return; // NEW: захист від старої версії index.html без цього блока — щоб не впала вся ініціалізація
  const isMixed = document.getElementById('f_payment').value === 'Змішана';
  wrap.classList.toggle('hidden', !isMixed);
  if(isMixed) renderMixedPaymentItems();
}

;
// js/ticket-editor-photos.js
/* Editor photo input and preview. Classic-script API; existing photo storage helpers are reused. */
function renderPhotoPreview(){
  const wrap = document.getElementById('photoPreviewWrap');
  const cameraBtn = document.getElementById('photoCameraBtn');
  const galleryBtn = document.getElementById('photoGalleryBtn');
  const photos = calcState.photos || [];
  wrap.innerHTML = photos.map((p, i)=>`
    <div class="photo-thumb-wrap">
      <img class="photo-thumb" id="photoPreview${i}" src="">
      <button type="button" class="photo-remove" data-idx="${i}" aria-label="Видалити фото ${i+1}"><span aria-hidden="true">✕</span></button>
    </div>`).join('');
  const fallbackFileIds = (calcState.tgPhotoFileIds && calcState.tgPhotoFileIds.length)
    ? calcState.tgPhotoFileIds
    : (calcState.tgPhotoFileId ? [calcState.tgPhotoFileId] : []);
  photos.forEach((p, i)=>{
    const img = document.getElementById('photoPreview'+i);
    const fallbackId = fallbackFileIds[i] || null;
    const resolved = getPhotoCached(p, (val)=>{ if(img) img.src = val; }, fallbackId);
    if(img) img.src = resolved || '';
  });
  const full = photos.length >= 3;
  if(cameraBtn) cameraBtn.disabled = full;
  if(galleryBtn) galleryBtn.disabled = full;
  const count = document.getElementById('ticketPhotoCount');
  if(count) count.textContent = photos.length + '/3';
}

// One batch per editor generation. A late callback must never mutate a new form.
let mtPhotoBatch;
function mtCurrentPhotos(){
  if(!mtPhotoBatch || mtPhotoBatch.session!==formSessionId)
    mtPhotoBatch={session:formSessionId,pending:new Set(),errors:0};
  return mtPhotoBatch;
}
async function mtWaitPhotos(){
  const batch=mtCurrentPhotos();
  while(batch.pending.size)await Promise.all([...batch.pending]);
  if(batch.session!==formSessionId)return false;
  if(batch.errors){
    if(!await openConfirmModal({title:'Не всі фото додано',message:'Не вдалося додати фото: '+batch.errors+'. Зберегти без них?',confirmLabel:'Зберегти без них'}))return false;
    batch.errors=0;
    return mtWaitPhotos();
  }
  return true;
}
function handlePhotoFile(file,onAttached){
  if(!file)return;
  if(document.getElementById('saveTicketBtn')?.disabled){showToast('Триває збереження. Фото не додано.');return;}
  const batch=mtCurrentPhotos();
  if((calcState.photos||[]).length+batch.pending.size>=3){showToast('Максимум 3 фото на заявку');return;}
  const task=(async()=>{
    const img=new Image(),url=URL.createObjectURL(file);
    try{
      img.src=url;await img.decode();
      if(batch.session!==formSessionId)return;
      const canvas=document.createElement('canvas'),scale=Math.min(1,800/img.width);
      canvas.width=Math.max(1,Math.round(img.width*scale));
      canvas.height=Math.max(1,Math.round(img.height*scale));
      canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);
      const data=canvas.toDataURL('image/jpeg',0.72);
      if(!data.startsWith('data:image/'))throw Error('PHOTO_ENCODE');
      const key=await storePhoto(data);
      if(!key)throw Error('PHOTO_STORE');
      if(batch.session!==formSessionId||calcState.photos.length>=3){await deletePhotoKey(key);return;}
      photoCacheSet(key,data);
      calcState.photos.push(key);
      calcState.photo=calcState.photos[0];
      formTouchedByUser=true;
      renderPhotoPreview();
      onAttached?.();
      if(await saveDraftToLocalStorage()===false)draftWarning();
    }finally{URL.revokeObjectURL(url);}
  })().catch(()=>{
    if(batch.session===formSessionId){batch.errors++;showToast('Фото не додано. Перевірте файл і вільне місце.');}
  }).finally(()=>batch.pending.delete(task));
  batch.pending.add(task);
  return task;
}

async function mtPhotoRetained(key){
  try{
    if(!MTSingleWriterLock.warn()||ticketsStorageDegraded||!ticketsDb)return true;
    const rescue=await draftRescueTransaction('readonly');
    const disk=await ticketsDbRead();
    if(!rescue.ok||disk.status!=='ok'||!MTSingleWriterLock.warn())return true;
    const snapshots=['ticketDraft','mtToolsCalculatorDraftV1','mtNetworkPointsV1','mtSavedDiagnosticsV1',
      'deletedTickets','pendingTicketsFallback','settings'].map(k=>JSON.parse(localStorage.getItem(k)||'null'));
    if(snapshots.some(value=>value!==null&&typeof value!=='object'))return true;
    if(snapshots.slice(0,2).some(value=>value!==null&&!value.state))return true;
    if(Object.keys(localStorage).some(k=>k.startsWith('mtDraftQuarantine:')))return true;
    return MTBackupBlocks.refs([snapshots,rescue.value,disk.value,tickets,deletedTickets,calcState,
      toolsCalculatorDraft,toolsDiagnostics,toolsPhotoOwnerRecords(),settings.homePassports]).includes(key);
  }catch{return true;}
}

;
// js/camera-zoom.js
(() => {
  'use strict';

  const button = document.getElementById('photoCameraBtn');
  const dialog = document.getElementById('cameraZoomDialog');
  if (!button || !dialog) return;
  const video = document.getElementById('cameraZoomVideo');
  const lens = document.getElementById('cameraLens');
  const lensControls = document.getElementById('cameraLensControls');
  const options = document.getElementById('cameraOptions');
  const slider = document.getElementById('cameraZoomRange');
  const controls = document.getElementById('cameraZoomControls');
  const status = document.getElementById('cameraZoomStatus');
  const shot = document.getElementById('cameraZoomShot');
  const preferenceKey = 'mt-camera-confirmed-color-v1';
  let active = null;

  function preference() {
    try { return localStorage.getItem(preferenceKey); }
    catch (_error) { return null; }
  }

  function stopTracks(stream) {
    stream?.getTracks().forEach(track => track.stop());
  }

  function stopPreview(session) {
    const stream = session?.stream;
    if (session) {
      session.stream = null;
      session.track = null;
    }
    video.srcObject = null;
    stopTracks(stream);
  }

  function close() {
    const session = active;
    active = null;
    stopPreview(session);
    if (dialog.open) dialog.close();
  }

  function resetControls() {
    controls.hidden = true;
    slider.disabled = true;
    shot.disabled = true;
  }

  function fail(session, message) {
    if (active !== session) return;
    stopPreview(session);
    resetControls();
    lens.disabled = false;
    status.textContent = message + ' Можна вибрати інший об’єктив або відкрити системну камеру.';
  }

  function identifiedAsFront(label) {
    return /\b(?:front|selfie|user-facing)\b|фронтал|передн[яійю]/iu.test(label);
  }

  async function listLenses(session, track) {
    let devices;
    try { devices = await navigator.mediaDevices.enumerateDevices(); }
    catch (_error) { return; }
    if (active !== session || session.track !== track) return;
    const id = track.getSettings().deviceId;
    session.lenses = devices.filter(device => device.kind === 'videoinput' && device.deviceId &&
        (!identifiedAsFront(device.label) || device.deviceId === id));
    if (id && !session.lenses.some(device => device.deviceId === id)) {
      session.lenses.unshift({deviceId: id, label: track.label});
    }
    lens.replaceChildren(...session.lenses.map((device,index)=>{
      const option = new Option(device.label || ('Камера ' + (index + 1)), String(index));
      return option;
    }));
    lens.value = String(session.lenses.findIndex(device=>device.deviceId===id));
    if (lens.selectedIndex < 0) lens.prepend(new Option('Поточна камера', '', true, true));
    lensControls.hidden = session.lenses.filter(device=>device.deviceId!==id).length===0;
  }

  // Use the browser's device model locally. A generic rear-facing hint or a
  // numbered lens alone is insufficient on phones with multiple sensors.
  async function matchedRearLens(devices) {
    const agent = navigator.userAgentData;
    if (agent?.platform !== 'Android' || typeof agent.getHighEntropyValues !== 'function') return null;
    try {
      const {model} = await agent.getHighEntropyValues(['model']);
      if (!/^(?:Ulefone )?Armor 29 Ultra$/i.test(String(model || '').trim())) return null;
      const matches = devices.filter(device => device.label === 'camera 0, facing back');
      return matches.length === 1 ? matches[0] : null;
    } catch (_error) {
      return null;
    }
  }

  async function setZoom(track, value, tolerance) {
    await track.applyConstraints({advanced: [{zoom: value}]});
    const actual = track.getSettings().zoom;
    if (!Number.isFinite(actual) || Math.abs(actual - value) > tolerance) {
      throw new Error('ZOOM_NOT_APPLIED');
    }
    return actual;
  }

  async function enableZoom(session, track) {
    const range = track.getCapabilities?.().zoom;
    const original = track.getSettings().zoom;
    if (range && [range.min, range.max, original].every(Number.isFinite) && range.max > range.min &&
        original >= range.min && original <= range.max) {
      const step = Number.isFinite(range.step) && range.step > 0 ? range.step : 0.01;
      const tolerance = Math.max(step / 2, 0.001);
      try {
        const probe = Math.abs(range.max - original) > Math.abs(original - range.min) ? range.max : range.min;
        await setZoom(track, probe, tolerance);
        if (active !== session || session.track !== track) return;
        const confirmed = await setZoom(track, original, tolerance);
        if (active !== session || session.track !== track) return;
        session.tolerance = tolerance;
        slider.min = range.min;
        slider.max = range.max;
        slider.step = step;
        slider.value = confirmed;
        controls.hidden = false;
        slider.disabled = false;
        status.textContent = 'Зум камери: ' + confirmed + '×';
        return;
      } catch (_error) {
        try { await track.applyConstraints({advanced: [{zoom: original}]}); }
        catch (_restoreError) { /* The preview still reflects the actual frame. */ }
      }
    }
    if (active === session && session.track === track) {
      status.textContent = 'Нативний зум для цієї камери недоступний. Знімок зробити можна.';
    }
  }

  async function startPreview(session, deviceId, {retryDefault=false, discoverPreferred=false}={}) {
    stopPreview(session);
    resetControls();
    lens.disabled = true;
    status.textContent = 'Відкриваємо камеру…';
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {...(deviceId ? {deviceId: {exact: deviceId}} : {facingMode: {exact: 'environment'}}),
          width: {ideal: 1920}, height: {ideal: 1080}, zoom: true}
      });
      if (active !== session || document.hidden) {
        stopTracks(stream);
        if (active === session) close();
        return;
      }
      session.stream = stream;
      const track = stream.getVideoTracks()[0];
      session.track = track;
      const settings = track.getSettings();
      if (settings.facingMode === 'user' || identifiedAsFront(track.label)) {
        fail(session, 'Ця камера фронтальна.');
        return;
      }
      track.addEventListener('ended', () => {
        if (session.track === track) fail(session, 'Камера від’єдналася.');
      });
      await listLenses(session, track);
      if (active !== session || session.track !== track) return;

      if (discoverPreferred) {
        const preferred = await matchedRearLens(session.lenses);
        if (active !== session || session.track !== track) return;
        if (preferred && preferred.deviceId !== settings.deviceId) {
          await startPreview(session, preferred.deviceId, {retryDefault: true});
          return;
        }
      }

      video.srcObject = stream;
      await video.play();
      if (active !== session || session.track !== track) return;
      await enableZoom(session, track);
      if (active === session && session.track === track) {
        lens.disabled = false;
        shot.disabled = false;
      }
    } catch (error) {
      if (active !== session) return;
      if (retryDefault && ['NotFoundError','OverconstrainedError'].includes(error.name)) {
        await startPreview(session, null);
        return;
      }
      fail(session, error.name === 'NotAllowedError' ? 'Доступ до камери не надано.' : 'Не вдалося відкрити цей об’єктив.');
    }
  }

  function open() {
    if (dialog.open) return;
    if ((calcState.photos || []).length >= 3) {
      showToast('Максимум 3 фото на заявку');
      return;
    }
    const session = {form: formSessionId, stream: null, lenses: []};
    active = session;
    lensControls.hidden = true;
    dialog.showModal();
    options.open = false;
    const storedId = preference();
    void startPreview(session, storedId, {retryDefault: !!storedId, discoverPreferred: !storedId});
  }

  lens.addEventListener('change', () => {
    const session = active;
    const device = session?.lenses[lens.value];
    if (!device) return;
    session.userSelectedId = device.deviceId;
    options.open = false;
    void startPreview(session, device.deviceId);
  });

  async function changeZoom() {
    const session = active;
    const track = session?.track;
    if (!track || slider.disabled) return;
    slider.disabled = true;
    shot.disabled = true;
    lens.disabled = true;
    try {
      const actual = await setZoom(track, Number(slider.value), session.tolerance);
      if (active !== session || session.track !== track) return;
      slider.value = actual;
      status.textContent = 'Зум камери: ' + actual + '×';
      slider.disabled = false;
    } catch (_error) {
      if (active !== session || session.track !== track) return;
      controls.hidden = true;
      status.textContent = 'Камера не підтвердила зміну зуму. Знімок зробити можна.';
    }
    if (active === session && session.track === track) {
      lens.disabled = false;
      shot.disabled = false;
    }
  }

  function capture() {
    const session = active;
    if (!session?.track || shot.disabled || !video.videoWidth || !video.videoHeight) return;
    shot.disabled = true;
    lens.disabled = true;
    try {
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      canvas.getContext('2d').drawImage(video, 0, 0);
      canvas.toBlob(blob => {
        if (active !== session) return;
        if (!blob) {
          fail(session, 'Не вдалося створити знімок.');
          return;
        }
        if (session.form === formSessionId) {
          const id = session.track.getSettings().deviceId;
          const remember = id && id === session.userSelectedId;
          handlePhotoFile(new File([blob], 'camera.jpg', {type: 'image/jpeg'}), () => {
            if(typeof mtRefreshIncidentTypeLock==='function')mtRefreshIncidentTypeLock();
            if (remember) {
              try { localStorage.setItem(preferenceKey, id); }
              catch (_error) { /* The photo is already attached. */ }
            }
          });
        }
        close();
      }, 'image/jpeg', 0.95);
    } catch (_error) {
      fail(session, 'Не вдалося створити знімок.');
    }
  }

  button.addEventListener('click', open);
  video.addEventListener('error', () => { if (active?.stream) fail(active, 'Не вдалося показати відео.'); });
  slider.addEventListener('change', changeZoom);
  shot.addEventListener('click', capture);
  document.getElementById('cameraSystemBtn').addEventListener('click', () => {
    close();
    document.getElementById('f_photoCameraInput').click();
  });
  document.getElementById('cameraZoomClose').addEventListener('click', close);
  dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
  dialog.addEventListener('close', () => { if (!dialog.open) close(); });
  window.addEventListener('pagehide', close);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && dialog.open && active?.stream) close();
  });
})();

;
// js/tickets-domain.js
/* Canonical ticket list, trash, calendar and mutation workflows. */

function ticketsForDate(dateStr){
  const day=parseDateStrict(dateStr).getTime();
  return tickets.filter(t=>parseDateStrict(t.date).getTime()===day).sort((a,b)=> (a.time||'').localeCompare(b.time||''));
}
// NEW: порядковий номер заявки за день (1, 2, 3...) — рахуємо за хронологією
// (час створення в межах дня), незалежно від того, як зараз відсортований/
// відфільтрований список на екрані (пошук, теги тощо).
function getDailyTicketNumber(t){
  const sameDay = ticketsForDate(t.date); // вже відсортовано за часом зростаючо
  const idx = sameDay.findIndex(x=>String(x.id)===String(t.id));
  return idx>-1 ? idx+1 : null;
}
// NEW: точково перемальовує ОДНУ картку заявки (за id) там, де вона зараз є на
// екрані — без повного renderMainTicketList(), щоб не збивати позицію скролу
// й стан "розгорнуто/згорнуто" інших карток. Картка може одночасно бути в
// декількох місцях (список + модалка адресної навігації) — оновлюємо всі.
function refreshTicketCardDom(id){
  const t = tickets.find(x=>String(x.id)===String(id));
  if(!t) return;
  document.querySelectorAll('#ticketList .ticket-compact-card[data-id]').forEach(el=>{
    if(el.dataset.id===String(id)) el.outerHTML=MTTicketCompactView.renderCard(t);
  });
  document.querySelectorAll(`.ticket-card[data-id="${id}"]`).forEach(el=>{
    const workOnly = el.dataset.workonly === '1'; // NEW: не втрачаємо режим "тільки робота" (профіль абонента) при фоновому оновленні
    if(workOnly&&el.querySelector('.abonent-ticket-summary[aria-expanded="true"]')){
      const holder=document.createElement('div');
      holder.innerHTML=renderTicketCard(t,{workOnly});
      const next=holder.firstElementChild;
      next.querySelector('.tc-details')?.classList.remove('tc-collapsed');
      const summary=next.querySelector('.abonent-ticket-summary');
      summary?.setAttribute('aria-expanded','true');
      summary?.setAttribute('aria-label','Згорнути заявку');
      el.replaceWith(next);
    }else el.outerHTML = renderTicketCard(t, {workOnly});
  });
}
/* Ключ для сортування заявок за датою+часом (а не за порядком створення) —
   потрібен у пошуку й фільтрі за тегами, де на екрані одразу заявки з
   різних дат: заявка, створена заднім чи майбутнім числом, має ставати на
   своє місце серед дат, а не вилазити нагору лише тому, що її щойно
   створили. */
function renderTicketsScreen(){
  document.getElementById('currentDateDisplay').textContent = currentTicketDate;
  updateNaryadQueueBtn(); // NEW: підпис кнопки залежить від поточної дати — оновлюємо разом з нею
  renderDateNavVisibility();
  renderDaySummary();
  renderMainTicketList();
  renderSyncQueueBanner();
  renderQuickDialButtons();
}

function renderSyncQueueBanner(){
  const banner = document.getElementById('syncQueueBanner');
  if(!getScriptUrl()){ banner.classList.add('hidden'); return; }
  const total = syncEngine ? syncEngine.pendingCount() : 0;
  if(total === 0){ banner.classList.add('hidden'); return; }
  banner.classList.remove('hidden');
  const text = document.getElementById('syncQueueBannerText');
  text.textContent = `⏳ Не синхронізовано: ${total}${syncQueueDelayMessage()}`;
}

function syncQueueDelayMessage(){
  const blocked=syncEngine.blockedCount();
  const offline=navigator.onLine ? '' : ' · Немає інтернету';
  const setup=navigator.onLine && String(settings.syncHmacSecret||'').length<32
    ? ' · Перевірте ключ синхронізації в налаштуваннях.' : '';
  const failure=navigator.onLine && !setup ? ({
    AUTH_FAILED:'Таблиця відхилила авторизацію. Перевірте ключ синхронізації та час пристрою.',
    BUSY:'Таблиця зайнята. Спробуйте трохи пізніше.',
    NETWORK:'Не вдалося зв’язатися з Таблицею. Перевірте з’єднання.',
    UNCONFIRMED:'Підтвердження від Таблиці не отримано.',
    SERVER_ERROR:'Таблиця повідомила про помилку.'
  })[syncEngine.lastFailureCode] : '';
  return offline + setup + (blocked ? ` · Потрібна перевірка: ${blocked}. Перевірте записи з помилкою синхронізації.` : '') +
    (typeof failure==='string' ? ` · Остання спроба: ${failure}` : '');
}

async function retrySyncQueue(){
  const retryBtn = document.getElementById('syncQueueRetryBtn');
  if(!syncEngine || !getScriptUrl()) return;
  const bannerText = document.getElementById('syncQueueBannerText');
  // Ручний повтор має бути видимим: показуємо стан одразу, а якщо flush уже
  // виконується — чекаємо саме його, не запускаючи другий паралельний.
  const runningLoop = syncEngine.loop || null;
  if(!runningLoop && !syncEngine.pendingCount()){
    showToast('У черзі немає записів · доставку змін не підтверджено');
    renderSyncQueueBanner();
    return;
  }
  const previousLabel = retryBtn.textContent;
  retryBtn.disabled = true;
  retryBtn.textContent = 'Синхронізація…';
  if(bannerText) bannerText.textContent = runningLoop ? '⏳ Синхронізація вже виконується — чекаємо завершення' : '⏳ Синхронізація…';
  let ok=false;
  try{
    ok=await (runningLoop || syncEngine.flush());
  } catch(error) {
    // UI settlement only: never change the legacy journal/transport/retries.
    globalThis.MTSafeError?.reportError?.(error,{scope:'sync-retry-ui'});
  } finally {
    retryBtn.disabled = false;
    retryBtn.textContent = previousLabel || 'Повторити';
    renderSyncQueueBanner();
  }
  // NEW: якщо не пройшли саме зміни — робимо безпечну read-only пробу й
  // показуємо підказку замість загального «залишилось не синхронізовано».
  // Проба лише пояснює ситуацію: вона НЕ керує retry і не може вимкнути
  // синхронізацію; будь-який її збій просто лишає звичайне повідомлення.
  let reason='';
  if(ok && typeof resetShiftsSyncConfigProbe==='function') resetShiftsSyncConfigProbe();
  if(!ok){
    try{
      const pending=syncEngine.core.pending(syncEngine.state);
      if(typeof shiftsOnlyPending==='function' && shiftsOnlyPending(pending) && typeof probeShiftsSyncConfig==='function'){
        const probe=await probeShiftsSyncConfig({force:true});
        reason=typeof shiftsSyncConfigUserMessage==='function' ? shiftsSyncConfigUserMessage(probe.status) : '';
      }
    }catch(error){
      globalThis.MTSafeError?.reportError?.(error,{scope:'shifts-config-probe-ui'});
      reason='';
    }
  }
  renderTicketsScreen();
  const missing=tickets.some(t=>t.localJournalMissing);
  showToast(missing ? 'Запис частини змін у журнал не підтверджено. Перевірте локальні заявки.' :
    ok ? 'Обробку черги завершено' : (reason || `Залишилось не синхронізовано: ${syncEngine.pendingCount()}${syncQueueDelayMessage()}`), reason ? 6000 : 2200);
}

function ticketFromConflictServer(serverTicket, current){
  const next = Object.assign({}, current || blankTicketObject());
  let fullData = null;
  if(serverTicket && serverTicket.fullDataJson){
    try{ fullData=JSON.parse(serverTicket.fullDataJson); }catch(_e){}
  }
  const extra = parseBackupNote(serverTicket && serverTicket.backupNote);
  if(!fullData && extra.fullData) fullData=extra.fullData;
  if(fullData){
    Object.assign(next, fullData);
    // Stage 2B: структуровані дані сервера повністю описують адресу — якщо в
    // них немає пари cityId/streetId, локальна пара не має пережити чужий текст.
    if(!Object.prototype.hasOwnProperty.call(fullData,'cityId')) delete next.cityId;
    if(!Object.prototype.hasOwnProperty.call(fullData,'streetId')) delete next.streetId;
  }
  // Optional financial fields absent on the server must not survive from the losing version.
  const finance=['equipment','presetWorks','additionalWork','cables','cableMeasurements','cablePendingMeasurements',
    'opticMeters','opticPrice','utpMeters','utpPrice','payment','cashAmount','cardAmount','itemPayments','baseCallFee','callFee','tariff','onuAccountingVersion'];
  for(const key of finance)if(!fullData||!Object.hasOwn(fullData,key))delete next[key];
  next.cloudImported=!fullData||!['equipment','cables','presetWorks','additionalWork'].some(k=>Array.isArray(fullData[k]));
  delete next.amountUnknown;
  if(typeof mtPayloadDate==='function'&&!mtPayloadDate(serverTicket.date))throw Error('INVALID_DATE');
  const amount=Number(String(serverTicket.sum??'').trim().replace(',','.'));
  if(!/^\d+(?:[.,]\d{1,2})?$/.test(String(serverTicket.sum??'').trim())||amount>1e8)throw Error('INVALID_NUMBER');
  globalThis.MTRestoreFromSheets?.normalizeTicketNumbers?.(next);
  const note=String(serverTicket.backupNote || '');
  for(const [key,label] of [['login',/^Логін:/m],['masterNote',/^Приватна примітка майстра:/m]]){
    if(fullData && Object.prototype.hasOwnProperty.call(fullData,key) && typeof fullData[key]==='string') continue;
    next[key]=extra[key] || (label.test(note) ? '' : current?.[key] ?? '');
  }
  Object.assign(next, {
    id:String(serverTicket.id), date:typeof mtPayloadDate==='function'?mtPayloadDate(serverTicket.date):serverTicket.date, time:serverTicket.time,
    content:serverTicket.content || '', sum:amount,
    tags:Array.isArray(serverTicket.tags) ? serverTicket.tags.slice() : [],
    geoLink:extra.geoLink || next.geoLink || '',
    password:extra.password || next.password || ''
  });
  return next;
}

async function readCurrentTicketConflict(id){
  const transport=syncEngine && syncEngine.transport;
  if(!transport || !transport.getEntityState || !transport.getTicket) throw new Error('TRANSPORT_UNAVAILABLE');
  const stateResponse=await transport.getEntityState('ticket',id);
  if(!stateResponse.ok || !stateResponse.result || !stateResponse.result.state) throw new Error(stateResponse.result?.code || 'STATE_READ_FAILED');
  const state=stateResponse.result.state;
  if(state.tombstone) return {state,ticket:null};
  const ticketResponse=await transport.getTicket(id);
  if(!ticketResponse.ok || !ticketResponse.result || !ticketResponse.result.ticket) throw new Error(ticketResponse.result?.code || 'TICKET_READ_FAILED');
  const confirmedStateResponse=await transport.getEntityState('ticket',id);
  if(!confirmedStateResponse.ok || !confirmedStateResponse.result || !confirmedStateResponse.result.state) throw new Error(confirmedStateResponse.result?.code || 'STATE_READ_FAILED');
  const confirmed=confirmedStateResponse.result.state;
  if(Number(confirmed.revision)!==Number(state.revision) || !!confirmed.tombstone!==!!state.tombstone || String(confirmed.fingerprint||'')!==String(state.fingerprint||'')) throw new Error('SERVER_CHANGED_RETRY');
  return {state,ticket:ticketResponse.result.ticket};
}

async function acceptServerTicketConflict(id){
  const current=tickets.find(t=>String(t.id)===String(id));
  if(!current || !getEntityConflict('ticket',id)) return;
  const remote=await readCurrentTicketConflict(id);
  if(remote.state.tombstone) tickets=tickets.filter(t=>String(t.id)!==String(id));
  else tickets[tickets.indexOf(current)]=ticketFromConflictServer(remote.ticket,current);
  const saved=((typeof ticketsStoreWritable!=='function')||ticketsStoreWritable())?await ticketsDbPut(tickets):false;
  if(!saved) throw new Error('LOCAL_WRITE_FAILED');
  syncTicketsSnapshot=JSON.parse(JSON.stringify(tickets));
  await syncEngine.acceptServerConflict('ticket',id,remote.state);
  closeModal(); renderTicketsScreen(); showToast('Прийнято серверну версію ✅');
}

async function keepLocalTicketConflict(id){
  const local=tickets.find(t=>String(t.id)===String(id));
  if(!local || !getEntityConflict('ticket',id)) return;
  const remote=await readCurrentTicketConflict(id);
  if(remote.state.tombstone) throw new Error('TOMBSTONED');
  await syncEngine.keepLocalConflict('ticket',id,remote.state,ticketToSyncPayload(local));
  closeModal(); renderTicketsScreen();
  showToast(isEntitySynced('ticket',id) ? 'Локальну версію збережено ✅' : 'Версію поставлено в чергу');
}

function showTicketConflictResolution(id){
  const conflict=getEntityConflict('ticket',id);
  if(!conflict) return;
  if(conflict.code==='TICKET_DETAILS_TOO_LONG'){
    openModal('⚠️ Заявка не надіслана', '<div>Деталі заявки завеликі для однієї клітинки Google Таблиці. Повна заявка збережена на цьому пристрої. Щоб повторити надсилання, відредагуйте заявку та скоротіть довгі примітки чи інші деталі. Інші заявки надсилаються окремо.</div>');
    return;
  }
  if(conflict.code==='INVALID_INPUT'){
    openModal('⚠️ Помилка синхронізації', '<div>Таблиця відхилила дані заявки (INVALID_INPUT). Локальна заявка збережена. Перевірте поля та довжину приватної примітки; після редагування синхронізація повториться.</div>');
    return;
  }
  openModal('⚠️ Конфлікт заявки', `
    <div style="font-size:14px; line-height:1.5; margin-bottom:12px;">Цю заявку змінили на іншому пристрої. Оберіть версію — автоматично дані не перезаписуються.</div>
    <button type="button" class="btn btn-block" id="acceptServerConflictBtn">Прийняти версію з Таблиці</button>
    <button type="button" class="btn btn-accent btn-block" id="keepLocalConflictBtn" style="margin-top:8px;">Залишити цю локальну версію</button>`, {
    onOpen:()=>{
      const run=async(button,action)=>{button.disabled=true;try{await action();}catch(error){button.disabled=false;showToast(error.message==='TOMBSTONED'?'Заявку вже видалено на іншому пристрої — прийміть серверну версію':`Не вдалося вирішити конфлікт: ${error.message}`);}};
      const accept=document.getElementById('acceptServerConflictBtn');
      const keep=document.getElementById('keepLocalConflictBtn');
      accept.onclick=()=>run(accept,()=>acceptServerTicketConflict(id));
      keep.onclick=()=>run(keep,()=>keepLocalTicketConflict(id));
    }
  });
}

// Scope numbers to one render. A filtered list still uses the complete day.
function mtDailyNumbers(visible,sortedDay){
  const numbers=new Map(),days=new Map();
  const day=t=>parseDateStrict(t.date).getTime();
  for(const t of visible){
    const stamp=day(t);
    if(Number.isFinite(stamp)&&!days.has(stamp))days.set(stamp,[]);
  }
  if(sortedDay&&sortedDay.length)days.set(day(sortedDay[0]),sortedDay);
  else for(const t of tickets)days.get(day(t))?.push(t);
  for(const [stamp,rows] of days){
    if(!sortedDay)rows.sort((a,b)=>(a.time||'').localeCompare(b.time||''));
    const ids=new Map();
    rows.forEach((t,i)=>{if(!ids.has(String(t.id)))ids.set(String(t.id),i+1);});
    numbers.set(stamp,ids);
  }
  return t=>numbers.get(day(t))?.get(String(t.id))??null;
}
function renderMainTicketList(){
  const listEl = document.getElementById('ticketList');
  MTTicketCompactView.updateModeButton(document.getElementById('ticketViewModeBtn'));
  let list;
  const normalizeQuery=v=>String(v||'').trim().toLowerCase().replace(/[’‘ʼ]/g,"'").replace(/[–—‑]/g,'-').replace(/\s+/g,' ');
  const q=normalizeQuery(searchQuery);
  // Parse dates once per result, not twice per comparator call.
  const newestFirst=rows=>rows.map(ticket=>({ticket,key:ticketSortKey(ticket)}))
    .sort((a,b)=>b.key-a.key).map(row=>row.ticket);

  if(q){
    const macQuery=mtFullMac(q);
    const qDigits=/^[+()\d\s-]+$/.test(q)?q.replace(/\D/g,''):''; // NEW: пошук за цифрами телефону — окремо від тексту нижче
    list = newestFirst(tickets.filter(t =>
      (macQuery&&mtMacMatches(t,macQuery)) || globalThis.MTTicketIncident?.search(t,q) || normalizeQuery(t.content).includes(q) ||
      (t.date||'').includes(q) ||
      (t.tags||[]).some(tag=>tag.toLowerCase().includes(q)) ||
      normalizeQuery(t.city).includes(q) ||
      normalizeQuery(t.address).includes(q) ||
      normalizeQuery(t.clientName).includes(q) ||
      ticketSignalMatchesQuery(t,q) ||
      // NEW: раніше пошук телефону тут не спрацьовував — t.content містить
      // номер УЖЕ ЗІ СКОБКАМИ/ДЕФІСАМИ ("(067)123-45-67"), а простий пошук
      // цифр ("067123") не збігається як підрядок такого форматованого
      // тексту. Порівнюємо цифри з цифрами, як і в навігаторі адрес.
      (qDigits.length>=3 && String(t.phone||'').replace(/\D/g,'').includes(qDigits)) ||
      (qDigits.length>=3 && (t.extraPhones||[]).some(p=>String(p||'').replace(/\D/g,'').includes(qDigits)))
    ));
    document.getElementById('modeSummaryText').textContent = `Знайдено: ${list.length} заявок`;
  } else if(activeFilterTags.size>0){
    list = newestFirst(tickets.filter(t => (t.tags||[]).some(tag=>activeFilterTags.has(tag))));
    document.getElementById('modeSummaryText').textContent = `За тегами (${[...activeFilterTags].join(', ')}): ${list.length}`;
  } else {
    list = ticketsForDate(currentTicketDate);
  }

  if(list.length===0){
    renderEmptyTicketList(listEl);
    return;
  }

  // Якщо змінився пошук/фільтр/день — це новий список, скидаємо ліміт показу на 100.
  const signature = q + '|' + [...activeFilterTags].sort().join(',') + '|' + currentTicketDate;
  if(signature !== ticketListRenderSignature){
    ticketListRenderSignature = signature;
    ticketListRenderLimit = TICKET_LIST_PAGE_SIZE;
  }

  const visible = list.slice(0, ticketListRenderLimit);
  let numberFor;
  const fullCard=(t,opts)=>{
    if(!numberFor)numberFor=mtDailyNumbers(visible,!q&&!activeFilterTags.size?list:null);
    return renderTicketCard(t,{...opts,dailyNumber:numberFor(t)});
  };
  let html = visible.map(t=>MTTicketCompactView.renderItem(t,fullCard)).join('');
  if(list.length > visible.length){
    const remaining = list.length - visible.length;
    html += buildShowMoreTicketsButton(remaining);
  }
  listEl.innerHTML = html;
}

// NEW: 📷-бейдж на картці заявки тепер можна натиснути, щоб показати фото
// (підвантажується лише за тапом, як і фото абонента) та натиснути ще раз,
// щоб знову сховати. scopeEl — корінь пошуку елементів (щоб не сплутати з
// однаковим id тієї самої заявки, відрендереної одночасно і в модалці, і
// позаду на екрані).
// NEW: "👤 В профіль" на картці заявки — веде одразу до профілю абонента
// (навігатор адрес, той самий екран, де видно повну історію заявок за цією
// адресою) замість колишньої кнопки "На дату". В профілі кнопки самих
// заявок лишились із "На дату" — там вона й досі корисна.
function goToTicketProfile(id){
  const t = tickets.find(x=>String(x.id)===String(id));
  if(!t) return;
  const city = (t.city||'').trim(), street = (t.street||'').trim();
  if(!city || !street){ showToast('У цієї заявки немає структурованої адреси — профіль зібрати нема з чого'); return; }
  addrNavSearchQuery = '';
  addrNavState = {level:'tickets', city, street, house: (t.house||'').trim() || '(без номера)', apartment: ticketApartmentKey(t)};
  renderAddressNav();
}
function toggleTicketCardPhoto(btn, scopeEl){
  const root = scopeEl || document;
  const id = btn.dataset.id;
  const wrap = root.querySelector('[id="tcp-'+id+'"]');
  if(!wrap) return;
  if(!wrap.classList.contains('hidden')){
    wrap.classList.add('hidden');
    btn.textContent = btn.dataset.origLabel || '📷 Фото';
    return;
  }
  if(wrap.dataset.loaded === '1'){
    wrap.classList.remove('hidden');
    btn.textContent = '🔼 Сховати фото';
    return;
  }
  let keys = [];
  try{ keys = JSON.parse(btn.dataset.photoKeys || '[]'); }catch(err){ keys = []; }
  keys = keys.filter(Boolean);
  if(!keys.length) return;
  // NEW: раніше запасний Telegram file_id (на випадок відсутності локальної
  // копії фото) брався лише для ПЕРШОГО фото (data-tg-file-id, одиничне
  // поле) — для другого й третього завжди null, тож вони не могли
  // відновитись із Telegram. Тепер читаємо масив (data-tg-file-ids) — по
  // одному id на кожне фото, як і в профілі абонента.
  let fileIds = [];
  try{ fileIds = JSON.parse(btn.dataset.tgFileIds || '[]'); }catch(err){ fileIds = []; }
  btn.dataset.origLabel = btn.textContent;
  btn.disabled = true; btn.textContent = '⏳ Завантаження…';
  // NEW: до 3 фото на заявку — вантажимо всі паралельно, кожне у своєму
  // мініатюрному блоці (тап по мініатюрі відкриває фото на весь екран)
  Promise.all(keys.map((key, i)=> resolvePhotoAsync(key, fileIds[i] || null))).then(values=>{
    btn.disabled = false;
    const loadedAny = values.some(Boolean);
    if(!loadedAny){ btn.textContent = '📷 Не вдалося завантажити'; return; }
    wrap.innerHTML = values.map((val,i)=> val ? `<img src="${val}" class="tc-photo-thumb" data-full="${val}" alt="фото ${i+1}" style="width:96px; height:96px; object-fit:cover; border-radius:10px; cursor:pointer;">` : '').join('');
    wrap.dataset.loaded = '1';
    wrap.classList.remove('hidden');
    btn.textContent = '🔼 Сховати фото';
  });
}
// NEW: тап по мініатюрі в розгорнутому списку фото заявки — показує це фото
// на весь екран (просте модальне вікно, без зайвих кнопок)
function openTicketPhotoFullscreen(src,returnTo=null){
  openModal('Фото', `<img src="${src}" style="width:100%; border-radius:10px;">`, returnTo?{onClose:returnTo,onBack:returnTo}:{});
}
async function deleteTicket(id){return mtTrashSerial(()=>mtDeleteOne(id));}
let mtTrashTail=Promise.resolve();
function mtTrashSerial(job){
  const result=mtTrashTail.then(job);
  mtTrashTail=result.catch(()=>{});
  return result;
}
function mtTrashIds(){
  const used=new Set();
  for(const t of deletedTickets){
    if(!t.trashId||used.has(t.trashId)){
      // Recompute the same key even after an interrupted first migration.
      const base='legacy-'+JSON.stringify([String(t.id),String(t.deletedAt)]);
      t.trashId=base;
      for(let suffix=1;used.has(t.trashId);suffix++)t.trashId=base+'-'+suffix;
    }
    used.add(t.trashId);
  }
}
function mtTrashFind(key){
  mtTrashIds();
  const exact=deletedTickets.find(t=>t.trashId===key);
  if(exact)return exact;
  const matches=deletedTickets.filter(t=>String(t.deletedAt)===String(key));
  return matches.length===1?matches[0]:null;
}
// The live ticket's restoredFromTrashId and the retained trash row form
// a durable intent. Consume it only after the queue has also committed.
function mtRelinkRestoredOrder(source,restored){
  if(typeof naryadQueue==='undefined'||!source.id)return true;
  const matches=naryadQueue.filter(n=>n.done===true&&String(n.ticketId)===String(source.id));
  if(!matches.length)return true;
  if(matches.length!==1||matches[0].pendingTicketId)return false;
  const before=naryadQueue;
  naryadQueue=before.map(n=>n===matches[0]?{...n,ticketId:restored.id}:n);
  try{if(saveNaryadQueue())return true;}catch{}
  naryadQueue=before;
  return false;
}
async function mtTrashRecover(){
  if(!MTSingleWriterLock.warn()||ticketsStorageDegraded||loadPendingTicketsFallback()||!deletedTickets.length)return;
  mtTrashIds();
  const next=[];
  for(const t of deletedTickets){
    const restored=tickets.find(x=>x.restoredFromTrashId===t.trashId);
    if(restored){
      if(restored.localJournalMissing){next.push(t);continue;}
      // Startup runs before a manual retry. Keep the trash marker on any
      // journal failure, including an unavailable dispatcher during boot.
      try{
        const result=await globalThis.MTDispatcherReport?.ensureRestored?.(restored.id);
        if(!['known','queued','deferred'].includes(result?.state)||!mtRelinkRestoredOrder(t,restored))next.push(t);
      }catch{next.push(t);}
      continue;
    }
    if(!t.trashPending){next.push(t);continue;}
    const {trashId,deletedAt,trashPending,...source}=t;
    const live=tickets.find(x=>String(x.id)===String(t.id));
    if(live){
      if(JSON.stringify(live)!==JSON.stringify(source))next.push(t);
      continue;
    }
    if(!syncEngine){next.push(t);continue;}
    try{
      if(!mtDeleteQueued(t.id))await syncEngine.persistTransition(state=>syncEngine.core.enqueue(state,
        {entity:'ticket',id:String(t.id),payload:{},delete:true},MTSyncEngineRuntime.uuid));
      if(!mtDeleteQueued(t.id))throw Error('DELETE_NOT_QUEUED');
      next.push({...t,trashPending:false});
    }catch{next.push(t);showToast('Видалення очікує запису в чергу');}
  }
  if(await saveDeletedTickets(next))deletedTickets=next;
}
function mtDeleteQueued(id){
  const row=syncEngine?.state?.records?.['ticket:'+id];
  return row?.tombstone||[row?.head,row?.tail].some(x=>x?.action==='deleteTicket');
}
async function mtDeleteOne(id){
  if(!await openConfirmModal({title:'Видалити цю заявку?',message:'Заявку буде прибрано зі списку та з Google-таблиці. Відновити її можна буде з кошика (Налаштування → Кошик).',confirmLabel:'Видалити',danger:true})) return false;
  const idx=tickets.findIndex(ticket=>String(ticket.id)===String(id));
  if(idx===-1)return false;
  const ticket=tickets[idx];
  // Commit the recovery metadata before changing the live list. If the basket
  // cannot be persisted, the active ticket and every photo reference stay put.
  const moved=await moveTicketToTrash(ticket);
  if(!moved.ok){
    showToast('Не вдалося безпечно зберегти заявку в кошику. Заявка та її фото не видалені.');
    return false;
  }
  const current=tickets.indexOf(ticket);
  if(current<0)return false;
  tickets.splice(current,1);
  const localSaved=await saveTickets();
  if(!localSaved){
    // Копія вже зафіксована в кошику: не видаємо помилку локального запису
    // за успішне видалення і не прибираємо жодних фото.
    showToast('Не вдалося надійно зберегти видалення. Заявка збережена в кошику разом із фото; не закривайте застосунок.');
    renderTicketsScreen();
    return false;
  }
  if(typeof syncEngine!=='undefined'){
    if(!mtDeleteQueued(ticket.id)){
      renderTicketsScreen();showToast('Видалено локально. Запис до черги не підтверджено.');return true;
    }
    moved.copy.trashPending=false;
    if(!await saveDeletedTickets())moved.copy.trashPending=true;
  }
  const notice=await recordDispatcherTicketChange(ticket,'delete');
  renderTicketsScreen();
  showToast(notice?'Заявку видалено локально. '+notice:'Заявку видалено — відновити можна в Налаштуваннях → Кошик');
  return true;
}

async function recordDispatcherTicketChange(ticket,action){
  const report=globalThis.MTDispatcherReport;
  if(!report)return '';
  try{
    if(report.submit)return report.queueNotice(await report.submit(ticket.id,action));
    const added=action==='delete'?report.enqueueDelete?.(ticket.id):report.enqueueUpsert?.(ticket);
    if(added!==false)return '';
  }catch(_){}
  return 'Запис зміни до черги Таблиці Д не підтверджено.';
}

/* ---- Кошик видалених заявок ------------------------------------------------
   Кількість записів НЕ є приводом назавжди видалити 31-шу заявку чи її фото.
   Кожен запис зберігається 30 днів від свого deletedAt; після цього строку він
   і пов'язані локальні фото очищуються. Таке правило видно в інтерфейсі і не
   залежить від того, скільки заявок майстер видалив за день.

   Важливий порядок: спершу зберігаємо наступний стан кошика, і лише після
   підтвердженого запису прибираємо фізичні байти фото. Помилка localStorage
   або lock ніколи не є дозволом знищити фото. */
function deletedTicketExpiryMs(ticket){
  const deletedAt=Number(ticket&&ticket.deletedAt);
  if(!Number.isFinite(deletedAt)||deletedAt<=0)return null; // старі пошкоджені записи не стираємо навмання
  return deletedAt+DELETED_TICKET_RETENTION_DAYS*24*60*60*1000;
}
function ticketPhotoKeys(ticket){
  const photos=(ticket&&Array.isArray(ticket.photos)&&ticket.photos.length)?ticket.photos:(ticket&&ticket.photo?[ticket.photo]:[]);
  return [...new Set(photos.filter(key=>String(key||'').startsWith('idb:')))];
}
function referencedTicketPhotoKeys(records){
  const keys=new Set();
  (records||[]).forEach(ticket=>ticketPhotoKeys(ticket).forEach(key=>keys.add(key)));
  return keys;
}
async function deleteUnreferencedTicketPhotos(expiredTickets,retainedTrash){
  // A photo key can be shared by legacy records. Keep it while any live ticket
  // or retained trash item still refers to it.
  const liveRecords=(typeof tickets!=='undefined'&&Array.isArray(tickets)?tickets:[]).concat(retainedTrash||[],typeof toolsPhotoOwnerRecords==='function'?toolsPhotoOwnerRecords():[]);
  const retainedKeys=referencedTicketPhotoKeys(liveRecords);
  const candidates=[...new Set((expiredTickets||[]).flatMap(ticketPhotoKeys))].filter(key=>!retainedKeys.has(key));
  const results=await Promise.all(candidates.map(async key=>{
    try{
      const deleted=await deletePhotoKey(key);
      return deleted===false?{key,ok:false}:{key,ok:true};
    }catch(error){
      globalThis.MTSafeError?.reportError?.(error,{scope:'trash-photo-cleanup'});
      return {key,ok:false};
    }
  }));
  const failedKeys=results.filter(result=>!result.ok).map(result=>result.key);
  return {ok:failedKeys.length===0,failedKeys};
}
async function deleteAllTicketPhotos(ticket,retainedTrash=deletedTickets){
  return deleteUnreferencedTicketPhotos([ticket],retainedTrash);
}
function splitExpiredDeletedTickets(now=Date.now()){
  const expired=[],retained=[];
  for(const ticket of deletedTickets){
    const expiry=deletedTicketExpiryMs(ticket);
    if(!ticket.trashPending&&expiry!==null&&expiry<=now)expired.push(ticket);else retained.push(ticket);
  }
  return {expired,retained};
}
async function cleanupExpiredDeletedTickets(now=Date.now()){return mtTrashSerial(()=>mtExpire(now));}
async function mtExpire(now){
  const {expired,retained}=splitExpiredDeletedTickets(now);
  if(expired.some(t=>t.trashId&&tickets.some(x=>x.restoredFromTrashId===t.trashId)))return {ok:false,removed:0,cleanupFailed:false};
  if(!expired.length)return {ok:true,removed:0,cleanupFailed:false};
  // Durable metadata transition is the commit point. No photo deletion before it.
  if(!await saveDeletedTickets(retained)){
    showToast('⚠️ Не вдалося зберегти очищення кошика. Фото не видалені; спробуємо пізніше.');
    return {ok:false,removed:0,cleanupFailed:false};
  }
  deletedTickets=retained;
  const cleanup=await deleteUnreferencedTicketPhotos(expired,retained);
  if(!cleanup.ok)showToast('⚠️ Кошик очищено, але частину старих фото не вдалося прибрати. Фото збережені на пристрої.');
  return {ok:true,removed:expired.length,cleanupFailed:!cleanup.ok};
}
async function moveTicketToTrash(ticket){
  const copy=JSON.parse(JSON.stringify(ticket));
  copy.deletedAt=Date.now();
  copy.trashId=globalThis.crypto?.randomUUID?.()||MTSyncEngineRuntime.uuid();
  copy.trashPending=true;
  const {expired,retained}=splitExpiredDeletedTickets(copy.deletedAt);
  const next=[copy,...retained];
  if(!await saveDeletedTickets(next))return {ok:false,copy:null,cleanupFailed:false};
  deletedTickets=next;
  const cleanup=await deleteUnreferencedTicketPhotos(expired,next);
  if(!cleanup.ok)showToast('⚠️ Заявку збережено в кошику, але частину прострочених фото не вдалося прибрати. Фото лишились на пристрої.');
  return {ok:true,copy,cleanupFailed:!cleanup.ok};
}

async function saveDeletedTickets(nextTickets=deletedTickets){
  if(typeof MTSingleWriterLock!=='undefined'&&!MTSingleWriterLock.warn())return false;
  try{
    if(globalThis.MTSubscriberVault)await MTSubscriberVault.localWrite('deletedTickets',nextTickets);
    else localStorage.setItem('deletedTickets',JSON.stringify(nextTickets));
    return true;
  }
  catch(error){
    globalThis.MTSafeError?.reportError?.(error,{scope:'deleted-tickets-persist'});
    if(typeof showToast==='function')showToast('⚠️ Не вдалося зберегти кошик. Не закривайте застосунок і звільніть місце.');
    return false;
  }
}

/* Ідемпотентний restore (fix v91.30, MEDIUM). Маркер зв'язку «запис кошика ↔
   відновлена жива заявка» зберігається НА САМІЙ заявці (restoredFromDeletedAt)
   тим самим durable-збереженням, що й вона, тому не може відстати від неї.
   Якщо попередній restore durably зберіг живу заявку, але не встиг прибрати
   запис кошика (збій сховища, reload), повторний restore того самого запису
   НЕ створює другий UUID, а лише повторює безпечне очищення кошика. Маркер —
   optional: старі записи v91.29 і старі живі заявки без нього працюють як
   раніше; в sync payload (ticketToSyncPayload) він не входить. Подвійний тап
   / паралельні виклики на той самий запис ігноруємо до завершення першої
   операції. */
const MT_RESTORE_IN_FLIGHT=new Set();
async function restoreDeletedTicket(deletedAt){
  const restoreKey=String(deletedAt);
  if(MT_RESTORE_IN_FLIGHT.has(restoreKey))return false;
  MT_RESTORE_IN_FLIGHT.add(restoreKey);
  return mtTrashSerial(()=>mtRestoreOne(deletedAt,restoreKey));
}
async function mtRestoreOne(deletedAt,restoreKey){
  try{
    const source=mtTrashFind(deletedAt);
    if(!source||source.trashPending||tickets.some(t=>String(t.id)===String(source.id))){
      showToast('Перевірте активну заявку та незавершене видалення');return false;
    }
    if(tickets.some(t=>!t.restoredFromTrashId&&t.restoredFromDeletedAt!=null&&String(t.restoredFromDeletedAt)===String(source.deletedAt))&&
      deletedTickets.filter(t=>String(t.deletedAt)===String(source.deletedAt)).length>1){
      showToast('Неоднозначний старий запис. Кошик не змінено');return false;
    }
    // Повторний restore після збійного cleanup: жива заявка з цим маркером
    // уже існує — використовуємо її, новий UUID не створюємо.
    const pending=tickets.find(t=>t&&(t.restoredFromTrashId===source.trashId||(!t.restoredFromTrashId&&t.restoredFromDeletedAt!=null&&String(t.restoredFromDeletedAt)===String(source.deletedAt)&&deletedTickets.filter(x=>x.deletedAt===source.deletedAt).length===1)));
    let restored;
    if(pending){
      restored=pending;
    }else{
      restored=JSON.parse(JSON.stringify(source));
      delete restored.deletedAt;delete restored.trashId;delete restored.trashPending;
      restored.restoredFromTrashId=source.trashId;
      // Tombstone старого ID необоротний: restore завжди є новим create.
      restored.id=MTSyncEngineRuntime.uuid();
      delete restored.synced;
      delete restored.syncAction;
      delete restored.pendingCloudDelete;
      restored.restoredFromDeletedAt=source.deletedAt;
      // First make the restored record durable. A failure leaves the basket entry
      // untouched, so its photos and a complete recovery path remain available.
      const previous=tickets;
      tickets=tickets.map(t=>{
        if(!t.massIncident?.rows?.some(r=>[...(r.ticketIds||[]),r.ticketId].some(id=>String(id)===String(source.id))))return t;
        const copy=JSON.parse(JSON.stringify(t));
        for(const row of copy.massIncident.rows){
          const replace=id=>String(id)===String(source.id)?restored.id:id;
          if(row.ticketId!=null)row.ticketId=replace(row.ticketId);
          if(Array.isArray(row.ticketIds))row.ticketIds=[...new Set(row.ticketIds.map(replace))];
        }
        return copy;
      });
      tickets.push(restored);
      if(!await saveTickets()){
        tickets=previous;
        showToast('Не вдалося надійно відновити заявку. Запис і фото лишились у кошику.');
        return false;
      }
    }
    if(restored.localJournalMissing){
      if(!await saveTickets()||restored.localJournalMissing){showToast('Локальна копія є. Перевірте чергу');return false;}
    }
    // A crash after saveTickets can leave a live UUID without a report intent.
    // Check the durable outbox before removing the only retry marker.
    const report=globalThis.MTDispatcherReport;
    let reportNotice='';
    if(report?.ensureRestored){
      const result=await report.ensureRestored(restored.id);
      reportNotice=report.queueNotice(result);
      if(!['known','queued','deferred'].includes(result.state)){
        showToast(reportNotice||'Повторіть відновлення для запису в чергу Таблиці Д.');
        return false;
      }
    }else reportNotice=await recordDispatcherTicketChange(restored,'upsert');
    if(!mtRelinkRestoredOrder(source,restored)){
      showToast('Заявку збережено. Повторіть відновлення для прив’язки наряду.');
      renderTicketsScreen();return false;
    }
    const next=deletedTickets.filter(t=>t.trashId!==source.trashId);
    if(!await saveDeletedTickets(next)){
      // Жива заявка durably збережена (маркер усередині неї), запис кошика
      // лишається: повторний «Відновити» безпечно повторить лише cleanup.
      showToast(reportNotice|| (pending
        ?'⚠️ Цю заявку вже відновлено, але запис у кошику не вдалося оновити. Натисніть «Відновити» ще раз — дубліката не буде.'
        :'⚠️ Заявку відновлено у списку, але запис у кошику не вдалося оновити. Натисніть «Відновити» ще раз — дубліката не буде.'));
      renderTicketsScreen();
      return false;
    }
    deletedTickets=next;
    currentTicketDate=restored.date||currentTicketDate;
    renderTicketsScreen();
    renderDeletedTicketsList();
    showToast(reportNotice?'Заявку відновлено локально. '+reportNotice:pending?'Заявку вже було відновлено раніше — повторне відновлення не створило дублікат':'Заявку відновлено');
    return true;
  }finally{
    MT_RESTORE_IN_FLIGHT.delete(restoreKey);
  }
}

async function purgeDeletedTicket(deletedAt){
  return mtTrashSerial(()=>mtPurgeOne(deletedAt));
}
async function mtPurgeOne(deletedAt){
  const ticket=mtTrashFind(deletedAt);
  if(!ticket||ticket.trashPending)return false;
  if(!await openConfirmModal({title:'Видалити заявку з кошика остаточно?',message:'Відновити після цього буде неможливо; фото цієї заявки також буде видалено з пристрою.',confirmLabel:'Видалити назавжди',danger:true}))return false;
  const next=deletedTickets.filter(t=>t.trashId!==ticket.trashId);
  if(!await saveDeletedTickets(next)){
    showToast('Не вдалося зберегти кошик. Фото не видалені, заявку можна відновити.');
    return false;
  }
  deletedTickets=next;
  const cleanup=await deleteAllTicketPhotos(ticket,next);
  if(!cleanup.ok)showToast('⚠️ Запис прибрано з кошика, але фото не вдалося видалити. Воно лишилось на пристрої.');
  renderDeletedTicketsList();
  return cleanup.ok;
}

function renderDeletedTicketsList(){
  const wrap = document.getElementById('deletedTicketsList');
  if(!wrap) return;
  if(deletedTickets.length===0){
    wrap.innerHTML = `<div style="color:var(--text-faint); font-size:13px;">Кошик порожній</div>`;
    return;
  }
  mtTrashIds();
  wrap.innerHTML = deletedTickets.map(t=>{
    const d = new Date(t.deletedAt);
    const sub = [t.clientName, [t.city, t.address].filter(Boolean).join(', ')].filter(Boolean).join(' · ');
    return `<div class="settings-row" style="align-items:flex-start; gap:8px;">
      <div style="min-width:0; flex:1;">
        <div class="sr-title">${escapeHtml(t.date||'')} ${escapeHtml(t.time||'')} — ${escapeHtml(t.type||'')}</div>
        <div style="font-size:12px; color:var(--text-dim); overflow-wrap:anywhere;">${escapeHtml(sub)}${t.sum?(' · '+fmtMoney(t.sum)):''}</div>
        <div style="font-size:12px; color:var(--text-faint);">Видалено: ${formatDate(d)} ${formatTime(d)}</div>
      </div>
      <div style="display:flex; flex-direction:column; gap:6px; flex-shrink:0;">
        <button type="button" class="btn btn-sm restore-trash-btn" data-deleted-at="${escapeHtml(t.trashId)}">↩️ Відновити</button>
        <button type="button" class="btn btn-icon btn-sm btn-ghost purge-trash-btn" data-deleted-at="${escapeHtml(t.trashId)}">✕</button>
      </div>
    </div>`;
  }).join('');
}

async function leaveTicketEditorGuard(){
  syncFormToState();
  const message=editingTicketId?'Скасувати редагування? Незбережені зміни буде втрачено.':'Повернутись назад? Введені у заявку дані буде втрачено.';
  if(hasUnsavedChanges()&&!confirm(message))return false;
  return mtDiscardTicketEditorSession();
}
// Reset only after the user agrees to discard and durable draft removal succeeds.
async function mtDiscardTicketEditorSession(){
  const session=formSessionId;
  const form=document.getElementById('calcForm');
  form.inert=true;
  try{
    if(await clearDraft()===false){formTouchedByUser=true;return false;}
    if(session!==formSessionId)return false;
    cleanupUnsavedNewPhotos();resetCalcForm(currentTicketDate);return true;
  }finally{form.inert=false;}
}
function openTicketEditorFromList(id){
  const listState={date:currentTicketDate,query:searchQuery,tags:[...activeFilterTags],limit:ticketListRenderLimit,scrollTop:document.querySelector('main.screens')?.scrollTop||0};
  appNavigationPush('ticket-editor',state=>{
    currentTicketDate=state.date;searchQuery=state.query||'';activeFilterTags=new Set(state.tags||[]);ticketListRenderLimit=Number(state.limit)||100;
    switchTab('tickets');renderTicketsScreen();
    const input=document.getElementById('searchInput');if(input)input.value=searchQuery;
    requestAnimationFrame(()=>{const scroller=document.querySelector('main.screens');if(scroller)scroller.scrollTop=Number(state.scrollTop)||0;});
  },listState,leaveTicketEditorGuard);
  editReturnAddrState=null;editTicket(id);
}
function editTicket(id){
  editReturnNodeState=null;editReturnAddrState=null;
  const t = tickets.find(x=>String(x.id)===String(id)); // NEW
  if(!t) return;
  loadTicketIntoForm(t);
  switchTab('calculator');
}

async function retrySyncTicket(id){
  const t = tickets.find(x=>String(x.id)===String(id)); // NEW
  if(!t) return;
  if(!getScriptUrl()){ showToast('Синхронізація не налаштована'); return; }
  if(!syncEngine){ showToast('Синхронізація тимчасово недоступна — зміни збережено локально'); return; }
  showToast('Повторна спроба надсилання...');
  const ok = await syncEngine.flush();
  renderTicketsScreen();
  showToast(ok ? 'Надіслано' : 'Не вдалося — перевірте інтернет-з’єднання');
}

async function copyTicketCardText(id){
  const t = tickets.find(x=>String(x.id)===String(id)); if(!t) return; // NEW
  const text = dispatcherForwardText(t.content);
  try{ await navigator.clipboard.writeText(text); showToast('Текст заявки скопійовано'); }
  catch(e){
    const ta = document.createElement('textarea');
    ta.value = text; document.body.appendChild(ta); ta.select();
    try{ document.execCommand('copy'); showToast('Текст заявки скопійовано'); }
    catch(e2){ showToast('Не вдалося скопіювати текст'); }
    ta.remove();
  }
}

/* ---- "Знайти в Telegram" — відкриває саме повідомлення цієї заявки в групі ----
   Працює за прямим посиланням виду https://t.me/c/<internal_id>/<message_id>,
   де internal_id — це chat_id групи без префіксу "-100" (Telegram так формує
   посилання на приватні супергрупи/канали). Спрацьовує лише для тих, хто вже
   є учасником групи — саме тому доступно тільки вам, а не будь-кому з посиланням. */
/* ---- Календар ---- */
const MONTH_NAMES = ['Січень','Лютий','Березень','Квітень','Травень','Червень','Липень','Серпень','Вересень','Жовтень','Листопад','Грудень'];
const DOW_NAMES = ['Пн','Вт','Ср','Чт','Пт','Сб','Нд'];
function renderCalendar(){
  const yearPicker=document.getElementById('ticketYear');
  document.getElementById('calMonthLabel').textContent = MONTH_NAMES[calendarViewDate.getMonth()];
  if(yearPicker){
    const years=new Set([new Date().getFullYear(),calendarViewDate.getFullYear()]);
    for(const t of tickets){const match=/[.](\d{4})$/.exec(t.date);if(match)years.add(Number(match[1]));}
    yearPicker.replaceChildren(...[...years].sort((a,b)=>b-a).map(y=>new Option(String(y),String(y))));
    yearPicker.value=String(calendarViewDate.getFullYear());
  }
  const grid = document.getElementById('calGrid');
  const year = calendarViewDate.getFullYear(), month = calendarViewDate.getMonth();
  const todayStr = formatDate(new Date());
  grid.innerHTML = buildCalendarGridHtml({year, month, tickets, selectedDate:currentTicketDate, todayStr, formatDateValue:formatDate});
}

/* Календар для екрана «Зміни» — той же принцип, що й у «Заявках»:
   крапка під днем означає, що в цей день була зміна, клік переносить
   на цей день у щоденній навігації, а заголовок показує загальні
   години за цей день (якщо змін кілька — суму). */

;
// js/tickets-bindings.js
/* Canonical ticket list/editor/scanner event bindings. */

function bindTicketsScreen(){
  // Move only the scroller, never the fixed create action. Avoid fighting
  // touch scrolling or trapping the user when they return to the very top.
  const scroller=document.querySelector('main.screens');
  const list=document.getElementById('ticketList');
  function revealDelete(){
    if(!list?.offsetWidth||!scroller)return;
    const fab=document.getElementById('addTicketFab').getBoundingClientRect();
    if(!fab.width)return;
    for(const button of list.querySelectorAll('.delete-ticket-btn')){
      const r=button.getBoundingClientRect();
      if(r.top>=fab.bottom)break;
      if(r.right>fab.left&&r.bottom>fab.top&&r.width){
        scroller.scrollTop+=Math.ceil(r.bottom-fab.top)+4;
        break;
      }
    }
  }
  if(list&&scroller&&typeof ResizeObserver==='function'){
    new ResizeObserver(()=>requestAnimationFrame(revealDelete)).observe(list);
    scroller.addEventListener('scrollend',()=>{if(scroller.scrollTop>0)revealDelete();});
  }
  // NEW: черга нарядів від диспетчера — кнопка під датою
  document.getElementById('naryadQueueBtn').addEventListener('click', ()=> showNaryadQueue());
  updateNaryadQueueBtn();

  // NEW: кнопки "Копіювати за день"/"Надіслати за день" прибрано з головного
  // екрана — той самий функціонал (і повний, з фільтрами за період) уже є
  // в модалці "Звіти", а тут вони лише захаращували екран і майже не
  // використовувались.

  let searchDebounceTimer = null;
  document.getElementById('searchInput').addEventListener('input', e=>{
    const value = e.target.value;
    clearTimeout(searchDebounceTimer);
    // Дебаунс 220мс: при великій базі (1000+ заявок) фільтрація на кожне
    // натискання клавіші відчутно гальмує введення тексту на слабких телефонах.
    searchDebounceTimer = setTimeout(()=>{
      searchQuery = value;
      activeFilterTags.clear();
      document.getElementById('tagFilterPanel').classList.add('hidden');
      renderTicketsScreen();
    }, 220);
  });
  document.getElementById('filterToggleBtn').addEventListener('click', ()=>{
    document.getElementById('calendarPanel').classList.add('hidden');
    const panel = document.getElementById('tagFilterPanel');
    panel.classList.toggle('hidden');
    if(!panel.classList.contains('hidden')) renderTagFilterChips();
  });
  document.getElementById('calendarToggleBtn').addEventListener('click', ()=>{
    document.getElementById('tagFilterPanel').classList.add('hidden');
    const panel = document.getElementById('calendarPanel');
    panel.classList.toggle('hidden');
    if(!panel.classList.contains('hidden')){ calendarViewDate = parseDate(currentTicketDate); renderCalendar(); }
  });
  document.getElementById('reportToggleBtn').addEventListener('click', openReportModal);
  document.getElementById('addrNavToggleBtn').addEventListener('click', openAddressNavigator); // NEW
  document.getElementById('clearTagFilterBtn').addEventListener('click', ()=>{
    activeFilterTags.clear(); renderTagFilterChips(); renderTicketsScreen();
  });
  document.getElementById('tagFilterChips').addEventListener('click', async e=>{
    const delBtn = e.target.closest('[data-deltag]');
    if(delBtn){
      const tag = delBtn.dataset.deltag;
      const count = tickets.filter(t=>(t.tags||[]).includes(tag)).length;
      if(!await openConfirmModal({title:`Видалити тег «${tag}»?`,message:`Тег зникне з ${count} заявок і зі списку тегів. Перед цим створюється локальний знімок бази.`,confirmLabel:'Видалити тег',danger:true})) return;
      if(!await backupLocalData())return;
      tickets.forEach(t=>{ if(t.tags) t.tags = t.tags.filter(x=>x!==tag); });
      settings.tags = (settings.tags||[]).filter(x=>x!==tag);
      activeFilterTags.delete(tag);
      if(!await mtBulkSave())return;
      if(saveSettings()===false){showToast('Не вдалося зберегти налаштування тегів');return;}
      renderTagFilterChips(); renderTicketsScreen();
      showToast('Тег видалено. Синхронізація з хмарою...');
      if(getScriptUrl() && syncEngine){
        Promise.resolve(syncEngine.flush()).then(ok=>{
          renderTicketsScreen();
          showToast(ok ? 'Синхронізовано' : 'Синхронізація не вдалась — перевірте інтернет');
        });
      }
      return;
    }
    const btn = e.target.closest('[data-tag]'); if(!btn) return;
    const tag = btn.dataset.tag;
    if(activeFilterTags.has(tag)) activeFilterTags.delete(tag); else activeFilterTags.add(tag);
    document.getElementById('searchInput').value=''; searchQuery='';
    renderTagFilterChips(); renderTicketsScreen();
  });
  document.getElementById('ticketYear')?.addEventListener('change',event=>{
    const year=Number(event.target.value);
    calendarViewDate=new Date(year,calendarViewDate.getMonth(),1);
    currentTicketDate=formatDate(calendarViewDate);
    activeFilterTags.clear();searchQuery='';document.getElementById('searchInput').value='';
    renderCalendar();renderTicketsScreen();
  });
  document.getElementById('calPrevMonth').addEventListener('click', ()=>{
    calendarViewDate.setMonth(calendarViewDate.getMonth()-1, 1); renderCalendar();
  });
  document.getElementById('calNextMonth').addEventListener('click', ()=>{
    calendarViewDate.setMonth(calendarViewDate.getMonth()+1, 1); renderCalendar();
  });
  document.getElementById('calGrid').addEventListener('click', e=>{
    const day = e.target.closest('[data-date]'); if(!day) return;
    currentTicketDate = day.dataset.date;
    searchQuery=''; document.getElementById('searchInput').value='';
    activeFilterTags.clear();
    document.getElementById('calendarPanel').classList.add('hidden');
    renderTicketsScreen();
  });
  document.getElementById('prevDayBtn').addEventListener('click', ()=>{ currentTicketDate = shiftDate(currentTicketDate,-1); renderTicketsScreen(); });
  document.getElementById('nextDayBtn').addEventListener('click', ()=>{ currentTicketDate = shiftDate(currentTicketDate,1); renderTicketsScreen(); });
  document.getElementById('todayBtn').addEventListener('click', ()=>{
    const today = new Date();
    currentTicketDate = formatDate(today);
    calendarViewDate = new Date(today.getFullYear(), today.getMonth(), 1);
    if(!document.getElementById('calendarPanel').classList.contains('hidden')) renderCalendar();
    renderTicketsScreen();
  });
  document.getElementById('modeResetBtn').addEventListener('click', ()=>{
    searchQuery=''; document.getElementById('searchInput').value=''; activeFilterTags.clear();
    renderTicketsScreen();
  });
  document.getElementById('ticketViewModeBtn').addEventListener('click', ()=>{
    MTTicketCompactView.toggleMode();
    renderMainTicketList();
  });
  document.getElementById('ticketList').addEventListener('click', async e=>{
    const viewBtn=e.target.closest('.ticket-view-expand-btn, .ticket-view-collapse-btn');
    if(viewBtn){
      const ticket=tickets.find(item=>String(item.id)===viewBtn.dataset.id);
      const card=viewBtn.closest('.ticket-compact-card, .ticket-compact-expanded');
      if(ticket&&card){
        MTTicketCompactView.toggleExpanded(ticket.id);
        card.outerHTML=MTTicketCompactView.renderItem(ticket,renderTicketCard);
      }
      return;
    }
    const networkOpen=e.target.closest('.ticket-network-open');
    const networkUnlink=e.target.closest('.ticket-network-unlink');
    if(networkOpen){toolsShowNetworkPoint(networkOpen.dataset.pointId);return;}
    if(networkUnlink){
      if(!await openConfirmModal({title:'Відв’язати об’єкт?',message:'Об’єкт буде відв’язано лише від цієї заявки. Сам об’єкт не видаляється.',confirmLabel:'Відв’язати',danger:true}))return;
      const ticket=tickets.find(item=>String(item.id)===String(networkUnlink.dataset.ticketId));if(!ticket)return;
      ticket.networkPointIds=MTToolsCore.unlinkNetworkPoint(ticket.networkPointIds,networkUnlink.dataset.pointId);saveTickets().then(renderTicketsScreen);return;
    }
    const editBtn  = e.target.closest('.edit-ticket-btn');
    const delBtn   = e.target.closest('.delete-ticket-btn');
    const shareBtn = e.target.closest('.share-ticket-btn');
    const tgBtn    = e.target.closest('.tg-dispatcher-btn');
    const tgOpenBtn= e.target.closest('.tg-open-btn');
    const copyBtn  = e.target.closest('.copy-ticket-btn');
    const dgBtn    = e.target.closest('.contract-ticket-btn');
    const expBtn   = e.target.closest('.tc-expand-btn');
    const retryBtn = e.target.closest('.retry-sync-btn');
    const conflictBtn = e.target.closest('.resolve-sync-conflict-btn');
    const retryTgBtn = e.target.closest('.retry-tg-btn');
    const retryTgAmbiguousBtn = e.target.closest('.retry-tg-ambiguous-btn'); // NEW: явний повтор для «неоднозначної» копії
    const gotoProfileBtn = e.target.closest('.goto-profile-btn'); // NEW: замінила "На дату" на звичайних картках
    const moreBtn  = e.target.closest('.show-more-tickets-btn');
    const photoBadgeBtn = e.target.closest('.tc-photo-toggle-btn');
    if(photoBadgeBtn){ toggleTicketCardPhoto(photoBadgeBtn, document.getElementById('ticketList')); return; }
    const photoThumb = e.target.closest('.tc-photo-thumb');
    if(photoThumb){ openTicketPhotoFullscreen(photoThumb.dataset.full); return; }
    if(gotoProfileBtn){ goToTicketProfile(gotoProfileBtn.dataset.id); return; }
    if(moreBtn){
      ticketListRenderLimit += TICKET_LIST_PAGE_SIZE;
      renderMainTicketList();
      return;
    }
    if(editBtn){ openTicketEditorFromList(editBtn.dataset.id); }
    if(delBtn)   deleteTicket(delBtn.dataset.id);
    if(shareBtn) shareTicket(shareBtn.dataset.id);
    if(tgBtn)    sendTicketToDispatcher(tgBtn.dataset.id);
    if(tgOpenBtn) openTicketInTelegram(tgOpenBtn.dataset.id);
    if(copyBtn)  copyTicketCardText(copyBtn.dataset.id);
    if(dgBtn)    showDogovor(dgBtn.dataset.id);
    if(retryBtn) retrySyncTicket(retryBtn.dataset.id);
    if(conflictBtn) showTicketConflictResolution(conflictBtn.dataset.id);
    if(retryTgBtn) retryTelegramBackup(retryTgBtn.dataset.id);
    if(retryTgAmbiguousBtn) forceRetryTelegramBackup(retryTgAmbiguousBtn.dataset.id);
    if(expBtn){
      const id = expBtn.dataset.id;
      const contentEl = document.getElementById('tcc-'+id);
      if(!contentEl) return;
      const collapsed = contentEl.classList.toggle('tc-collapsed');
      expBtn.textContent = collapsed ? '▼ Розгорнути' : '▲ Згорнути';
    }
  });
  document.getElementById('showVizitkaBtn').addEventListener('click', showVizitka);
  document.getElementById('addTicketFab').addEventListener('click', ()=>{
    // NEW: спершу обираємо тип заявки, а не одразу відкриваємо порожню форму
    showTicketTypePicker(type=> startNewTicketFlow(type, null, null),null,{voice:true});
  });
  // NEW: свайп для зміни дня прибрано навмисно — занадто легко смикнути
  // випадково під час скролу списку і опинитись не на тій даті. Дата
  // тепер змінюється тільки кнопками ‹ › біля дати вгорі екрана.
}

function bindCalculatorScreen(){
  document.getElementById('ticketCableMeterBtn')?.addEventListener('click',()=>mtOpenCableMeter(true));
  // <details> у деяких мобільних браузерах може змінювати scrollTop
  // прокручуваного контейнера після розкриття великого блоку. Нативний
  // toggle не потребує перерендеру, тому зберігаємо позицію до його дії та
  // повертаємо її після layout. Це спільний захист для всіх секцій калькулятора.
  const calcFormEl = document.getElementById('calcForm');
  const calcScrollEl = document.querySelector('main.screens');
  const rememberAccordionScroll = e=>{
    const summary = e.target.closest && e.target.closest('details > summary');
    if(!summary || !calcFormEl.contains(summary)) return;
    summary.parentElement._scrollTopBeforeToggle = calcScrollEl.scrollTop;
  };
  calcFormEl.addEventListener('pointerdown', rememberAccordionScroll, true);
  calcFormEl.addEventListener('click', rememberAccordionScroll, true);
  calcFormEl.addEventListener('keydown', e=>{
    if(e.key==='Enter' || e.key===' ') rememberAccordionScroll(e);
  }, true);
  calcFormEl.querySelectorAll('details').forEach(details=>{
    details.addEventListener('toggle', ()=>{
      const top = details._scrollTopBeforeToggle;
      if(!Number.isFinite(top)) return;
      requestAnimationFrame(()=> requestAnimationFrame(()=>{ calcScrollEl.scrollTop = top; }));
    });
  });
  // NEW: будь-яка реальна взаємодія з полями форми (а не автопідстановка з
  // наряду/профілю) позначає форму як "торкнуту руками" — від цього залежить,
  // чи вважати її чернеткою (див. formTouchedByUser і saveDraftToLocalStorage)
  document.getElementById('calcForm').addEventListener('input', ()=>{ formTouchedByUser = true; mtRefreshIncidentTypeLock(); });
  document.getElementById('calcForm').addEventListener('change', ()=>{ formTouchedByUser = true; mtRefreshIncidentTypeLock(); });
  document.getElementById('calcForm').addEventListener('click', event=>{
    if(event.target.closest('.mixed-item-toggle,.photo-remove,.aw-remove,[data-calctag],[data-master-letter],[data-address-suggestion]')) formTouchedByUser = true;
  });
  // Автоматично виділяємо весь вміст числового поля при фокусі —
  // щоб не доводилось вручну видаляти «0» перед введенням ціни
  document.querySelectorAll('#calcForm input[type="number"], #calcForm input[data-ticket-number]').forEach(el=>{
    el.addEventListener('focus', ()=> el.select());
  });
  ['f_callFee','f_tariff'].forEach(id=>{
    document.getElementById(id).addEventListener('input', computeTotal);
  });
  // NEW: при виборі "Безкоштовно" сума одразу обнуляється (див. computeTotal),
  // а при поверненні на "Готівка"/"Безготівка" — рахується знову як завжди.
  document.getElementById('f_payment').addEventListener('change', ()=>{ setTicketPaymentError(false); updateMixedPaymentVisibility(); computeTotal(); });
  // NEW: делегований клік по 💵/💳 в переліку розбивки суми ("Змішана" оплата)
  const mixedItemsWrapEl = document.getElementById('mixedPaymentItemsWrap');
  if(mixedItemsWrapEl) mixedItemsWrapEl.addEventListener('click', e=>{
    const btn = e.target.closest('.mixed-item-toggle');
    if(!btn) return;
    if(!calcState.itemPayments) calcState.itemPayments = {};
    calcState.itemPayments[btn.dataset.key] = btn.dataset.method;
    renderMixedPaymentItems();
  });
  document.getElementById('f_phone').addEventListener('input', formatPhoneInput);
  document.getElementById('f_type').addEventListener('change', ()=>{ if(!mtHandleIncidentTypeChange())return; applyDefaultTypeTag(); toggleTypeOtherField(); updateCallFeeLabel(); applyDefaultCallFee(); applyDefaultTariff(); });
  document.getElementById('f_signalPreset').addEventListener('change', ()=> updateOnuSignalCustomVisibility(true));
  // NEW: при зміні міста — одразу підвантажуємо підказки вулиць саме для цього міста
  // NEW: підказка клієнта за адресою — якщо на цю ж адресу вже була заявка,
// пропонуємо підставити ім'я/телефон, щоб не вбивати вручну вдруге.
// Спрацьовує тільки для НОВОЇ заявки (не при редагуванні) і тільки якщо
// клієнта/телефон ще не вписані — нічого не нав'язуємо, якщо вже заповнено.
// NEW: тепер враховуємо і квартиру (не лише будинок — в одному будинку
// різні квартири можуть належати різним абонентам), і підставляємо не лише
// ім'я/телефон, а й логін/пароль/номер договору — це дані самого абонента,
// а не конкретного візиту, тож мають лишатись з ним від заявки до заявки.
function findPreviousTicketAtAddress(city, street, house, apartment){
  const norm = s => (s||'').trim().toLowerCase();
  if(!norm(city) || !norm(street) || !norm(house)) return null;
  const aptKey = (apartment||'').trim() || '(без кв.)';
  const matches = tickets.filter(t=>
    !t.cloudImported &&
    norm(t.city)===norm(city) && norm(t.street)===norm(street) && norm(t.house)===norm(house) &&
    ticketApartmentKey(t)===aptKey &&
    (t.clientName || t.phone || t.login || t.password || t.contractNumber)
  );
  if(!matches.length) return null;
  matches.sort((a,b)=> ticketSortKey(b) - ticketSortKey(a) || String(b.id).localeCompare(String(a.id)));
  return matches[0];
}
function maybeSuggestClientFromAddress(){
  if(editingTicketId) return; // при редагуванні вже існуючої заявки нічого не пропонуємо
  if(getEffectiveType() !== 'Ремонт') return; // NEW: для Підключення номер/логін і так генеруються заново — підставляти старі не варто
  if(calcState.clientName || calcState.phone) return; // щось уже вписано — не заважаємо
  const city = document.getElementById('f_city').value.trim();
  const street = document.getElementById('f_street').value.trim();
  const house = document.getElementById('f_house').value.trim();
  const apartment = document.getElementById('f_apartment').value.trim();
  const prev = findPreviousTicketAtAddress(city, street, house, apartment);
  if(!prev) return;
  const addr = [city, street, house, apartment ? `кв. ${apartment}` : ''].filter(Boolean).join(', ');
  openModal('Клієнт на цій адресі', `
    <div style="font-size:14px; margin-bottom:14px; color:var(--text-dim);">
      На адресі <strong style="color:var(--text);">${escapeHtml(addr)}</strong> вже була заявка:<br>
      ${prev.clientName ? escapeHtml(prev.clientName)+'<br>' : ''}${prev.phone ? escapeHtml(prev.phone) : ''}
    </div>
    <button type="button" class="btn btn-accent btn-block" id="useAddrClientBtn">Підставити дані</button>
    <button type="button" class="btn btn-block" id="skipAddrClientBtn" style="margin-top:8px;">Ні, це інша людина</button>
  `, {onOpen: ()=>{
    document.getElementById('useAddrClientBtn').addEventListener('click', ()=>{
      document.getElementById('f_client').value = prev.clientName || '';
      document.getElementById('f_phone').value = prev.phone || '';
      syncPhoneFieldMaskState(); // NEW: див. коментар біля оголошення функції
      calcState.clientName = prev.clientName || '';
      calcState.phone = prev.phone || '';
      // NEW: логін/пароль/номер договору — теж дані абонента, підставляємо разом з ім'ям
      if(prev.login || prev.password){
        document.getElementById('f_credRaw').value = [prev.login, prev.password].filter(Boolean).join('\n');
        updateCredParsedHint();
      }
      if(prev.contractNumber){
        document.getElementById('f_contractManual').value = prev.contractNumber;
      }
      closeModal();
      showToast('Дані абонента підставлено');
    });
    document.getElementById('skipAddrClientBtn').addEventListener('click', closeModal);
  }});
}
let geoTimer;
function mtApplyHouseGeoFromFields(){
  clearTimeout(geoTimer);
  if(editingTicketId||calcState.nodeWorkPointId||globalThis.MTTicketIncident?.is(calcState)||(calcState.geoSource!=='house'&&(calcState.geoLink||calcState.geoLat!=null)))return;
  const address=Object.fromEntries(['city','street','house','apartment'].map(k=>[k,document.getElementById('f_'+k).value.trim()]));
  const geo=mtHomeGeoPrefill(address);
  if(geo||calcState.geoSource==='house'){
    Object.assign(calcState,geo||{geoLink:'',geoLat:null,geoLng:null,geoSource:null,geoRecordedAt:null,geoAccuracy:null});
    renderGeoBadge();
  }
}
for(const key of ['city','street','house','apartment']){
  const field=document.getElementById('f_'+key);
  field.addEventListener('input',()=>{
    clearTimeout(geoTimer);
    geoTimer=setTimeout(mtApplyHouseGeoFromFields,220);
    if(!editingTicketId&&calcState.geoSource==='house'){
      Object.assign(calcState,{geoLink:'',geoLat:null,geoLng:null,geoSource:null,geoRecordedAt:null,geoAccuracy:null});
      renderGeoBadge();
    }
  });
  field.addEventListener('blur',mtApplyHouseGeoFromFields);
}
document.getElementById('f_house').addEventListener('blur', maybeSuggestClientFromAddress);
document.getElementById('f_apartment').addEventListener('blur', maybeSuggestClientFromAddress); // NEW: якщо адресу вже вбито, а квартиру дописали останньою

const cityAddressInput=document.getElementById('f_city'),streetAddressInput=document.getElementById('f_street');
const addressAutocompleteForm=document.getElementById('calcForm');
if(addressAutocompleteForm&&!addressAutocompleteForm.dataset.addressAutocompleteBound){
  addressAutocompleteForm.dataset.addressAutocompleteBound='1';
  function addressEdited(kind){
    if(calcState._voiceDirectoryOnly){
      const old=calcState._voiceAddressSelection||(calcState._voiceAddressSelection={});
      const q=calcState._voiceAddressQueries;
      if(q)delete q[kind];
      if(kind==='city'){
        delete old.city;delete old.street;delete calcState.cityId;delete calcState.streetId;
        calcState._voiceStreetNeedsPick=!!streetAddressInput.value.trim();
      }else{
        delete old.street;delete calcState.streetId;
        calcState._voiceStreetNeedsPick=false;
      }
      mtRefreshVoiceAddressReview();
    }
    renderAddressSuggestionMenu(kind);
  }
  cityAddressInput.addEventListener('input',()=>addressEdited('city'));
  streetAddressInput.addEventListener('input',()=>addressEdited('street'));
  ['f_house','f_apartment'].forEach(id=>document.getElementById(id).addEventListener('input',()=>{
    if(calcState._voiceDirectoryOnly)mtRefreshVoiceAddressReview();
  }));
  cityAddressInput.addEventListener('focus',()=>renderAddressSuggestionMenu('city'));
  streetAddressInput.addEventListener('focus',()=>renderAddressSuggestionMenu('street'));
  addressAutocompleteForm.addEventListener('focusout',event=>{
    const field=event.target.closest('.address-suggest-field');
    if(field&&!field.contains(event.relatedTarget))closeAddressSuggestionMenus();
  });
  const guardAddressSuggestionTap=event=>{
    if(!event.target.closest('[data-address-suggestion]'))return;
    if(event.type==='pointerdown')event.preventDefault();
    event.stopPropagation();
  };
  ['pointerdown','pointerup','touchstart','touchend'].forEach(type=>addressAutocompleteForm.addEventListener(type,guardAddressSuggestionTap,{passive:false}));
  addressAutocompleteForm.addEventListener('click',event=>{
    const option=event.target.closest('[data-address-suggestion]');if(!option)return;
    event.preventDefault();event.stopPropagation();event.stopImmediatePropagation();
    const kind=option.dataset.addressSuggestion,input=document.getElementById(`f_${kind}`),value=option.dataset.value;
    if(calcState._voiceDirectoryOnly&&option.dataset.addressId){
      const ids=calcState._voiceAddressSelection||(calcState._voiceAddressSelection={});
      const q=calcState._voiceAddressQueries;
      if(kind==='city'&&(input.value!==value||ids.city&&ids.city!==option.dataset.addressId)){
        delete ids.street;delete calcState.cityId;delete calcState.streetId;
        calcState._voiceStreetNeedsPick=!!streetAddressInput.value.trim();
      }
      if(kind==='street')calcState._voiceStreetNeedsPick=false;
      ids[kind]=option.dataset.addressId;
      if(q)delete q[kind];
      input.value=value;formTouchedByUser=true;
      syncFormToState();closeAddressSuggestionMenus();mtApplyHouseGeoFromFields();mtRefreshVoiceAddressReview();
      if(kind==='street')document.getElementById('f_house')?.focus();
      return;
    }
    if(kind==='city'){
      const street=document.getElementById('f_street');input.value=value;street.value=MTAddressSuggestions.streetAfterCitySelection(settings,tickets,value,street.value);closeAddressSuggestionMenus();
      // NEW (💰 Ціни): значення присвоєно програмно, тому браузер не надішле
      // ні 'input', ні 'change' — застосовуємо ціни міста явно. Виклик
      // захищений: підстановка адреси не має ламатись, навіть якщо модуль
      // цін з якоїсь причини не завантажився.
      if(typeof applyCityPricing==='function') applyCityPricing();
    }else{input.value=value;closeAddressSuggestionMenus();const house=document.getElementById('f_house');if(house&&!house.disabled)house.focus();}
    mtApplyHouseGeoFromFields();
  });
  document.addEventListener('pointerdown',event=>{if(!event.target.closest('.address-suggest-field')&&!event.target.closest('.address-suggestions'))closeAddressSuggestionMenus();});
  window.visualViewport?.addEventListener('resize',repositionAddressSuggestionMenus);
  window.visualViewport?.addEventListener('scroll',repositionAddressSuggestionMenus);
  window.addEventListener('resize',repositionAddressSuggestionMenus);
}
  // NEW: як тільки майстер сам щось ввів у поле ціни виклику — більше не чіпаємо його автоматично
  document.getElementById('f_callFee').addEventListener('input', event=>{
    feeIsAutoDefault = false;
    calcState.baseCallFee=ticketNumberValue(event.target.value);
  }, {capture:true});
  document.getElementById('f_tariff').addEventListener('input', ()=>{ tariffIsAutoDefault = false; }, {capture:true});
  /* NEW (💰 Ціни): зміна населеного пункту переобчислює автопідставлену суму —
     місто з індивідуальною ціною одразу дає свою. Вручну введену суму це не
     чіпає: applyDefaultCallFee/applyDefaultTariff мовчки виходять, щойно
     feeIsAutoDefault/tariffIsAutoDefault стали false.

     Слухаємо саме 'input', а не лише 'change': місто зазвичай не вводять
     руками до кінця, а обирають зі списку підказок — тоді значення полю
     присвоюється програмно, і 'change' браузер НЕ надсилає взагалі. Через це
     індивідуальна ціна міста не потрапляла у форму (баг з телефона). */
  ['input','change'].forEach(type=>{
    document.getElementById('f_city').addEventListener(type, applyCityPricing);
  });
  /* Сканер MAC через штрих-код на наліпці пристрою (Code128 і т.п.).
   Використовує нативний BarcodeDetector — без зовнішніх бібліотек, тому
   працює і офлайн. Якщо браузер API не підтримує — просто ховаємо кнопку
   сканування, залишаючи ручне поле введення як основний спосіб. */
let macScanStream = null;
let macScanRAF = null;
let macScanSeen = new Map(); // rawValue -> кнопка, щоб не дублювати список щокадру

async function startMacScan(){
  const modal = document.getElementById('macScanModal');
  const video = document.getElementById('macScanVideo');
  const results = document.getElementById('macScanResults');
  results.innerHTML = '';
  macScanSeen = new Map();
  if(!('BarcodeDetector' in window)){
    showToast('Камера-сканер не підтримується цим браузером — введіть MAC вручну');
    return;
  }
  try{
    macScanStream = await navigator.mediaDevices.getUserMedia({video:{facingMode:'environment'}});
  }catch(e){
    showToast('Не вдалося відкрити камеру');
    return;
  }
  video.srcObject = macScanStream;
  modal.classList.remove('hidden');
  let detector;
  try{
    detector = new BarcodeDetector({formats:['code_128','code_39','code_93','codabar','itf','ean_13','ean_8','upc_a','upc_e','qr_code','data_matrix','pdf417']});
  }catch(e){
    detector = new BarcodeDetector();
  }
  const addResultButton = (raw)=>{
    if(macScanSeen.has(raw)) return;
    const mac = mtFullMac(raw);if(!mac)return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-block';
    btn.style.textAlign = 'left';
    btn.textContent=mac;
    btn.addEventListener('click', ()=>{
      document.getElementById('f_mac').value = mac;
      formTouchedByUser = true;
      showToast(`Обрано: ${mac}`);
      stopMacScan();
    });
    macScanSeen.set(raw, btn);
    results.appendChild(btn);
  };
  const scanFrame = async ()=>{
    if(!macScanStream) return; // сканер вже закрито
    try{
      const codes = await detector.detect(video);
      (codes||[]).forEach(c=>{ if(c.rawValue) addResultButton(c.rawValue); });
    }catch(e){ /* кадр не розпізнався — просто пробуємо наступний */ }
    macScanRAF = requestAnimationFrame(scanFrame);
  };
  macScanRAF = requestAnimationFrame(scanFrame);
}

function stopMacScan(){
  if(macScanRAF) cancelAnimationFrame(macScanRAF);
  macScanRAF = null;
  if(macScanStream){ macScanStream.getTracks().forEach(t=>t.stop()); macScanStream = null; }
  document.getElementById('macScanModal').classList.add('hidden');
}

const photoCameraBtnEl = document.getElementById('photoCameraBtn');
  const photoGalleryBtnEl = document.getElementById('photoGalleryBtn');
  const f_photoCameraInputEl = document.getElementById('f_photoCameraInput');
  const f_photoInputEl = document.getElementById('f_photoInput');
  // NEW: захист від падіння всього застосунку, якщо на сторінці випадково
  // опиниться СТАРА версія index.html (без кнопок "Камера"/"Галерея") разом
  // із НОВИМ app.js — раніше через відсутній елемент тут виникала помилка
  // "Cannot read properties of null", яка зупиняла виконання решти скрипта
  // (звідси зникала дата, версія застосунку, список заявок).
  if(photoCameraBtnEl && !document.getElementById('cameraZoomDialog')) photoCameraBtnEl.addEventListener('click', ()=> f_photoCameraInputEl && f_photoCameraInputEl.click());
  if(photoGalleryBtnEl) photoGalleryBtnEl.addEventListener('click', ()=> f_photoInputEl && f_photoInputEl.click());
  if(f_photoCameraInputEl) f_photoCameraInputEl.addEventListener('change', e=>{
    // NEW: капча з камери завжди дає лише один файл за раз (на відміну від
    // галереї, де можна вибрати одразу декілька) — тому обробляємо просто files[0]
    const file = e.target.files && e.target.files[0];
    if(file){
      if((calcState.photos||[]).length >= 3) showToast('Максимум 3 фото на заявку');
      else handlePhotoFile(file,mtRefreshIncidentTypeLock);
    }
    e.target.value = '';
  });
  if(f_photoInputEl) f_photoInputEl.addEventListener('change', e=>{
    const files = Array.from(e.target.files || []);
    const remaining = 3 - (calcState.photos||[]).length;
    files.slice(0, remaining).forEach(file=>handlePhotoFile(file,mtRefreshIncidentTypeLock));
    if(files.length > remaining && remaining>0) showToast(`Додано лише ${remaining} з ${files.length} — максимум 3 фото на заявку`);
    else if(remaining<=0 && files.length) showToast('Максимум 3 фото на заявку');
    e.target.value = '';
  });
  document.getElementById('photoPreviewWrap').addEventListener('click', e=>{
    const btn = e.target.closest('.photo-remove');
    if(!btn){
      // NEW: клік по самій мініатюрі (не по ✕) відкриває наявний
      // повнорозмірний переглядач (openTicketPhotoFullscreen із
      // tickets-domain.js) — так само, як мініатюри в картці заявки.
      // Окремий viewer/lightbox не створюємо — повторно використовуємо існуючий.
      const thumb = e.target.closest('img.photo-thumb');
      const src = thumb && thumb.getAttribute('src');
      if(src) openTicketPhotoFullscreen(src);
      return;
    }
    const idx = Number(btn.dataset.idx);
    // NEW: якщо це фото ще НЕ належить збереженій заявці (додане щойно в
    // цьому сеансі) — одразу прибираємо його з IndexedDB, а не лишаємо
    // "сиротою" без жодного посилання. Фото, які вже були в заявці до
    // початку редагування (є в calcOriginalPhotoKeys), не чіпаємо тут —
    // ними керує saveTicketFromForm при збереженні.
    const key = calcState.photos[idx];
    calcState.photos.splice(idx, 1);
    calcState.photo = calcState.photos[0] || null; // NEW: перше фото — і далі дублюється у старе поле photo
    formTouchedByUser=true;
    const transient=key && String(key).startsWith('idb:') && !calcOriginalPhotoKeys.includes(key);
    Promise.resolve(saveDraftToLocalStorage()).then(ok=>{
      if(ok!==false && transient)return deletePhotoKey(key);
    }).catch(()=>draftWarning());
    renderPhotoPreview();
    mtRefreshIncidentTypeLock();
  });
  document.getElementById('macScanBtn').addEventListener('click', startMacScan);
  document.getElementById('macScanCloseBtn').addEventListener('click', stopMacScan);
  document.getElementById('f_mac').addEventListener('input', e=>{
    const pos = e.target.selectionStart;
    const before = e.target.value;
    const complete=mtFullMac(before);
    if(complete)e.target.value=complete;
    // якщо не редагували середину рядка (звичайне друкування в кінці) — курсор лишаємо в кінці
    if(pos === before.length) e.target.selectionStart = e.target.selectionEnd = e.target.value.length;
    // NEW: м'яка підказка (не блокує збереження) — повний MAC це рівно 12 символів 0-9/A-F
    const hint = document.getElementById('macHint');
    if(hint) hint.style.display = (e.target.value && !/^[0-9A-F]{12}$/.test(e.target.value)) ? '' : 'none';
  });
  if(!('BarcodeDetector' in window)) document.getElementById('macScanBtn').classList.add('hidden');
  document.getElementById('f_credRaw').addEventListener('input', updateCredParsedHint);
  document.getElementById('f_dateNative').addEventListener('change', e=>{
    const ddmmyyyy = isoToDdmmyyyy(e.target.value);
    if(ddmmyyyy) document.getElementById('f_date').value = ddmmyyyy;
  });
  document.getElementById('geoBtn').addEventListener('click', handleGeoBtn);
  document.getElementById('geoClearBtn').addEventListener('click', ()=>{ clearTimeout(geoTimer);setGeoLink(''); showToast('Геолокацію видалено'); });

  document.getElementById('equipmentList').addEventListener('change', e=>{
    const chk = e.target.closest('.eq-check');
    if(chk){
      const idx = Number(chk.dataset.eqidx);
      calcState.equipment[idx].checked = chk.checked;
      // An actual user choice may explicitly opt a legacy connection into the
      // modern contract. Loading/editing/saving alone does not assign a marker.
      if(getEffectiveType()==='Підключення'&&isTicketOnuEquipment(calcState.equipment[idx]))calcState.onuAccountingVersion=1;
      syncCatalogTagState(calcState.equipment[idx].label, chk.checked); // NEW: авто-тег за назвою матеріалу
      applyDefaultCallFee(); renderEquipmentList();
    }
  });
  document.getElementById('equipmentList').addEventListener('input', e=>{
    const price = e.target.closest('.eq-price');
    if(price){ calcState.equipment[Number(price.dataset.eqidx)].price=ticketNumberValue(price.value);applyDefaultCallFee();updateEquipmentSummary(); }
  });

  // NEW: обробники для динамічного списку кабелів
  document.getElementById('cablesList').addEventListener('input', e=>{
    const metersEl = e.target.closest('.cab-meters');
    const priceEl = e.target.closest('.cab-price');
    if(metersEl){calcState.cables[Number(metersEl.dataset.cabidx)].meters=ticketNumberValue(metersEl.value,'meters');computeTotal();updateCablesSummary();}
    if(priceEl){calcState.cables[Number(priceEl.dataset.cabidx)].pricePerMeter=ticketNumberValue(priceEl.value);computeTotal();updateCablesSummary();}
  });

  document.getElementById('presetWorksList').addEventListener('change', e=>{
    const chk = e.target.closest('.pw-check');
    if(chk){
      const idx = Number(chk.dataset.pwidx);
      calcState.presetWorks[idx].checked = chk.checked;
      syncCatalogTagState(calcState.presetWorks[idx].label, chk.checked); // NEW: авто-тег за назвою роботи
      computeTotal(); renderPresetWorksList();
    }
  });
  document.getElementById('presetWorksList').addEventListener('input', e=>{
    const qty = e.target.closest('.pw-qty');
    const price = e.target.closest('.pw-price');
    if(qty){calcState.presetWorks[Number(qty.dataset.pwidx)].qty=ticketNumberValue(qty.value,'quantity',1);computeTotal();}
    if(price){calcState.presetWorks[Number(price.dataset.pwidx)].price=ticketNumberValue(price.value);computeTotal();}
  });

  document.getElementById('addWorkBtn').addEventListener('click', ()=>{
    calcState.additionalWork.push({desc:'', sum:0});
    renderAdditionalWorkList(); computeTotal();
  });
  document.getElementById('additionalWorkList').addEventListener('input', e=>{
    const row = e.target.closest('[data-awidx]'); if(!row) return;
    const idx = Number(row.dataset.awidx);
    if(e.target.classList.contains('aw-desc')) calcState.additionalWork[idx].desc = e.target.value;
    if(e.target.classList.contains('aw-sum')) {
      calcState.additionalWork[idx].sum=ticketNumberValue(e.target.value);
      computeTotal();
      const sum=calcState.additionalWork.reduce((s,w)=>s+safeNonNegativeNumber(w.sum),0);
      document.getElementById('additionalWorkSummary').textContent = `— ${calcState.additionalWork.length}, ${fmtMoney(sum)}`;
    }
  });
  document.getElementById('additionalWorkList').addEventListener('click', e=>{
    const removeBtn = e.target.closest('.aw-remove'); if(!removeBtn) return;
    const idx = Number(removeBtn.closest('[data-awidx]').dataset.awidx);
    const errors=mtNumberErrors.get(calcState);
    if(errors){
      const rows=calcState.additionalWork.map((_,i)=>errors.get('aw:'+i));
      rows.forEach((_,i)=>errors.delete('aw:'+i));rows.splice(idx,1);
      rows.forEach((raw,i)=>{if(raw!==undefined)errors.set('aw:'+i,raw);});
    }
    calcState.additionalWork.splice(idx,1);
    // Ключі змішаної оплати для додаткових робіт залежать від індексу aw_N.
    // Після видалення рядка зсуваємо ключі наступних робіт разом зі списком,
    // щоб робота не успадковувала спосіб оплати видаленої сусідньої позиції.
    if(calcState.itemPayments){
      const updatedPayments = {};
      Object.entries(calcState.itemPayments).forEach(([key, method])=>{
        const match = key.match(/^aw_(\d+)$/);
        if(!match){ updatedPayments[key] = method; return; }
        const oldIndex = Number(match[1]);
        if(oldIndex < idx) updatedPayments[key] = method;
        else if(oldIndex > idx) updatedPayments[`aw_${oldIndex-1}`] = method;
      });
      calcState.itemPayments = updatedPayments;
    }
    // не лишаємо список зовсім порожнім — завжди має бути хоч одне поле для вводу
    if(calcState.additionalWork.length===0) calcState.additionalWork.push({desc:'', sum:0});
    renderAdditionalWorkList(); computeTotal();
  });

  document.getElementById('calcTagChips').addEventListener('click', e=>{
    const chip = e.target.closest('[data-calctag]'); if(!chip) return;
    const tag = chip.dataset.calctag;
    const i = calcState.tags.indexOf(tag);
    if(i>-1) calcState.tags.splice(i,1); else calcState.tags.push(tag);
    // NEW: раніше тут викликався renderCalcTagChips(), який перебудовував весь
    // innerHTML — це знищувало саме ту кнопку, по якій щойно тапнули, і браузер
    // "губив" фокус та підкидав скрол сторінки вгору. Тепер міняємо лише клас.
    chip.classList.toggle('active');
    document.getElementById('tagsSummary').textContent = calcState.tags.length ? `— обрано: ${calcState.tags.length}` : '';
  });
  document.getElementById('calcMasterChips').addEventListener('click', e=>{
    const chip = e.target.closest('[data-master-letter]'); if(!chip) return;
    const letter = chip.dataset.masterLetter;
    const name = chip.dataset.masterName;
    if(!calcState.connectMasters) calcState.connectMasters = [];
    const idx = calcState.connectMasters.findIndex(m=>m.name===name);
    let newTagRegistered = false; // NEW: чи з'явився зовсім новий тег у списку (тоді таки треба перемалювати)
    if(idx>-1){
      // повторний тап на вже вибраного майстра знімає вибір
      calcState.connectMasters.splice(idx,1);
      // прибираємо його ім'я з тегів цієї заявки (сам тег у Налаштуваннях лишається)
      const ti = calcState.tags.indexOf(name);
      if(ti>-1) calcState.tags.splice(ti,1);
    } else {
      // додаємо в кінець — порядок натискань визначає порядок літер у номері договору
      calcState.connectMasters.push({name, letter});
      // напарник одразу стає тегом заявки — не треба вписувати ім'я двічі
      if(!calcState.tags.includes(name)) calcState.tags.push(name);
      // якщо такого тега ще нема серед офіційних у Налаштуваннях — реєструємо його там же
      if(!settings.tags.includes(name)){ settings.tags.push(name); saveSettings(); newTagRegistered = true; }
    }
    // NEW: раніше тут завжди викликались renderMasterChips()/renderCalcTagChips(), які
    // перебудовували весь innerHTML і губили скрол/фокус (та сама причина, що й з тегами
    // вище). Тепер повне перемальовування тегів робимо лише тоді, коли справді з'явився
    // новий елемент списку — інакше просто оновлюємо класи "active" на місці.
    chip.classList.toggle('active');
    saveDailyMastersDefault(calcState.connectMasters); // NEW: запам'ятовуємо поточний вибір як "бригаду на сьогодні"
    if(newTagRegistered){
      renderCalcTagChips();
    } else {
      document.getElementById('tagsSummary').textContent = calcState.tags.length ? `— обрано: ${calcState.tags.length}` : '';
      document.querySelectorAll('#calcTagChips [data-calctag]').forEach(btn=>{
        btn.classList.toggle('active', calcState.tags.includes(btn.dataset.calctag));
      });
    }
  });

  document.getElementById('sendTicketBtn').addEventListener('click', shareCurrentTicket);
  document.getElementById('sendToDispatcherBtn').addEventListener('click', sendCurrentTicketToDispatcher);
  document.getElementById('copyTextBtn').addEventListener('click', copyTicketText);
  document.getElementById('sharePhotoBtn').addEventListener('click', sharePhoto);
  document.getElementById('saveTicketBtn').addEventListener('click', saveTicketFromForm);
  document.getElementById('cancelEditBtn').addEventListener('click', async ()=>{
    if(appNavigationPeek()?.key==='ticket-editor'){appNavigationBack();return;}
    syncFormToState(); // щоб hasUnsavedChanges бачила саме те, що зараз у полях, а не стан на момент відкриття
    // NEW: та сама кнопка тепер править і "Скасувати редагування" (для наявної
    // заявки), і "Назад до пошуку" (для нової заявки, відкритої з профілю/
    // пошуку) — текст підтвердження підбираємо залежно від того, що з двох
    const confirmMsg = editingTicketId ? 'Скасувати редагування? Незбережені зміни буде втрачено.' : 'Повернутись назад? Введені у заявку дані буде втрачено.';
    if(hasUnsavedChanges() && !await openConfirmModal({title:'Скасувати незбережені зміни?',message:confirmMsg,confirmLabel:'Не зберігати',danger:true})) return;
    if(await clearDraft()===false){formTouchedByUser=true;return;}
    cleanupUnsavedNewPhotos(); // NEW: не лишати в IndexedDB фото, зроблені в цьому сеансі, якщо заявку скасовано
    resetCalcForm(currentTicketDate); returnAfterTicketEdit();
  });
}

;