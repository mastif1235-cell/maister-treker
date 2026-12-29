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
