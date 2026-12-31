/* ---- Пасивний візуальний рендеринг заявок ----
   Читає готові дані та оновлює лише DOM. */
globalThis.MTTicketRendererRevision='runtime-9302';
function ticketDeliveryBadges(t){
  const legacy=ticketTableBadge(t);
  const report=globalThis.MTDispatcherReport,d=report?.delivery?.(t.id)||{state:'not_configured',code:'REPORT_NOT_CONFIGURED'};
  return legacy+(['disabled','not_configured'].includes(d.state)?'':`<span class="tc-sync-badge" data-dispatcher-ticket-status="${escapeHtml(t.id)}" data-delivery-state="${escapeHtml(d.code==='REPORT_VIEW_UNKNOWN'?'unknown':d.code==='REPORT_VIEW_PENDING'?'pending':d.state)}" title="${escapeHtml(d.code||'')}">${escapeHtml(report?.badge?.(t.id)||'Таблиця Д ⏳')}</span>`);
}
function ticketTableBadge(t,missing){
  let legacy;
  if(!getScriptUrl())legacy='';
  else{
    const conflict=getEntityConflict('ticket',t.id);
    legacy=conflict
      ? `<button type="button" data-table-badge="1" class="tc-sync-badge btn-danger resolve-sync-conflict-btn" data-id="${escapeHtml(t.id)}" title="${conflict.code==='TICKET_DETAILS_TOO_LONG'?'Деталі заявки завеликі для таблиці':conflict.code==='INVALID_INPUT'?'Виправте дані заявки':'Оберіть, яку версію зберегти'}">Таблиця ❌</button>`
      : isEntitySynced('ticket',t.id,missing)
      ? '<span data-table-badge="1" class="tc-sync-badge tc-sync-ok" title="Підтверджено сервером таблиці">Таблиця ✅</span>'
      : `<button type="button" data-table-badge="1" class="tc-sync-badge tc-sync-pending retry-sync-btn" data-id="${escapeHtml(t.id)}">Таблиця ⏳</button>`;
  }
  return legacy;
}
function dispatcherFailureDetails(t){
  const d=globalThis.MTDispatcherReport?.delivery?.(t.id);
  const date=/^(?:\d{2}\.\d{2}\.\d{4}|\d{4}-\d{2}-\d{2})$/.test(t.date||'')?t.date:'';
  const text=d?.state==='error'?JSON.stringify({ticket_id:String(t.id),date,attempts:d.attempts||0,error_code:/^[A-Z_]{1,64}$/.test(d.code||'')?d.code:'REPORT_ERROR',channel:'dispatcher',server_response:d.server_response||''}):'';
  return `<div class="tc-dispatcher-error" data-dispatcher-error="${escapeHtml(t.id)}" data-dispatcher-date="${date}" ${text?'':'hidden'}>${escapeHtml(text)}</div>`;
}
function renderDateNavVisibility(){
  const inSpecialMode = searchQuery.trim().length>0 || activeFilterTags.size>0;
  document.getElementById('dateNavBlock').classList.toggle('hidden', inSpecialMode);
  document.getElementById('modeSummaryBlock').classList.toggle('hidden', !inSpecialMode);
}

function renderDaySummary(){
  const dayTickets = ticketsForDate(currentTicketDate);
  const sum = dayTickets.reduce((s,t)=>s+Math.round((Number(t.sum)||0)*100),0)/100;
  document.getElementById('daySummary').textContent = dayTickets.length
    ? `${dayTickets.length} заявок · ${fmtMoney(sum)}`
    : 'заявок немає';
}

function renderEmptyTicketList(listEl){
  listEl.innerHTML = `<div class="empty-state"><div class="es-icon">🗂️</div>Заявок не знайдено</div>`;
}

function buildShowMoreTicketsButton(remaining){
  return `<button type="button" class="btn btn-block show-more-tickets-btn" style="margin:10px 0;">
      Показати ще ${Math.min(remaining, TICKET_LIST_PAGE_SIZE)} (залишилось ${remaining})
    </button>`;
}

function splitTicketContentForTechnicalDetails(content){
  const lines=String(content||'').split('\n').filter(line=>{
    return !/^\s*(?:🔧\s*)?MAC(?:\s+ONU)?\s*:/i.test(line)
      && !/^\s*📶\s*(?:Сигнал ONU\s*:)?\s*[-+]?\d+(?:[.,]\d+)?\s*dBm\s*$/i.test(line);
  });
  let anchor=-1;
  [/^\s*📞\s*Тел\s*:/i,/^\s*👤\s*Клієнт\s*:/i,/^\s*📍\s*Адреса\s*:/i,/^\s*🏙️\s*Місто\s*:/i].some(pattern=>{
    anchor=lines.findIndex(line=>pattern.test(line));
    return anchor>=0;
  });
  const splitAt=anchor>=0 ? anchor+1 : Math.min(lines.length,4);
  return {before:lines.slice(0,splitAt).join('\n'),after:lines.slice(splitAt).join('\n')};
}

function ticketDiagnosticHistoryHtml(ticket){
  const history=typeof MTToolsCore!=='undefined'?MTToolsCore.sanitizeDiagnostics(ticket?.diagnosticHistory||[]):(Array.isArray(ticket?.diagnosticHistory)?ticket.diagnosticHistory:[]);
  if(!history.length)return '';
  const statusLabel=status=>status==='ok'?'✅ Успішно':status==='offline'?'❌ Немає інтернету':'⚠ Часткова проблема';
  const records=history.slice().sort((a,b)=>String(b.timestamp).localeCompare(String(a.timestamp))).map(item=>{
    const r=item.result||{},resources=(r.resources||[]).map(resource=>`${resource.label}: ${resource.ok?'HTTP '+(resource.status||'OK'):resource.state==='timeout'?'таймаут':'обмежено'}`).join(' · ');
    const summary=[r.publicIp?`Public IP: ${r.publicIp}`:'Public IP: недоступно',r.latencyMs!==null&&r.latencyMs!==undefined?`Відгук: ${r.latencyMs} мс`:'',resources].filter(Boolean).join(' · ');
    return `<details style="margin-top:6px;"><summary>${escapeHtml(new Date(item.timestamp).toLocaleString('uk-UA'))} · ${escapeHtml(statusLabel(item.summaryStatus||r.summaryStatus))}</summary><div style="font-size:12px;color:var(--text-dim);margin-top:5px;">${escapeHtml(summary)}</div></details>`;
  }).join('');
  return `<div class="tc-diagnostic-history" style="margin-top:9px;padding:8px 10px;border:1px solid var(--border);border-radius:8px;"><strong>🛠 Історія діагностик</strong>${records}</div>`;
}

function ticketMaterialPresentation(ticket,content){
  const elements=[...(ticket.equipment||[]).filter(e=>e.checked!==false).map(e=>({label:String(e.label||''),qty:Number(e.consumption_qty??e.qty??1),unit:'шт.',cost:typeof mtEquipmentAmount==='function'?mtEquipmentAmount(ticket,e):Number(e.price)})),...(ticket.cables||[]).map(c=>({label:String(c.label||''),qty:Number(c.meters),unit:'м',cost:mtLine(c.meters,c.pricePerMeter)}))];
  const lines=String(content||'').split('\n').filter(line=>!elements.some(e=>e.label&&new RegExp('^[\\s🛠️🔌]*'+e.label.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'\\s*:','u').test(line)));
  const visible=elements.filter(e=>Number.isFinite(e.qty)&&e.qty>0);
  return {content:lines.filter(line=>!/^\s*(?:[-—–]\s*){3,}$/.test(line)).join('\n').trim(),html:visible.length?'<div class="tc-materials"><strong>Матеріали</strong>'+visible.map(e=>'<div>'+escapeHtml(e.label)+' — '+escapeHtml(e.qty)+' '+e.unit+(Number.isFinite(e.cost)&&e.cost>0?' — '+escapeHtml(fmtMoney(e.cost)):'')+'</div>').join('')+'</div>':''};
}

// Split only the local display copy. Stored content and dispatcher text are
// untouched. Materials precede the existing payment/total/note tail once.
function ticketWorkContentPresentation(content){
  const lines=String(content||'').split('\n');
  const closing=lines.findIndex(line=>/^\s*(?:[💳💵💰🧾🆓]\s*)?(?:Оплата|Сума|Разом|ІТОГО|ИТОГО|Всього)\s*:/iu.test(line)||/^\s*📝/u.test(line));
  return closing<0?{work:lines.join('\n'),closing:''}:{work:lines.slice(0,closing).join('\n').trim(),closing:lines.slice(closing).join('\n').trim()};
}

// NEW: стислий опис виконаної роботи (обладнання/кабелі/роботи/нотатка) БЕЗ
// імені, телефону, адреси — для картки під "профілем абонента", де ці дані
// вже показані один раз вище, а не в кожній заявці окремо.
function renderTicketCard(t, opts={}){
  const isOther = t.type === 'Інше';
  const incidentInProfile=opts.workOnly&&!!globalThis.MTTicketIncident?.is(t);
  const tagsHtml = (t.tags||[]).map(tag=>`<span class="chip">${escapeHtml(tag)}</span>`).join('');
  const sub = t.nodeWorkPointId?('📡 '+(t.nodeWorkLabel||'Вузол')):isOther || opts.workOnly ? '' : [t.city, t.address].filter(Boolean).join(', '); // NEW: у шапці лишили тільки адресу — ім'я/телефон і так є в повному тексті нижче (Розгорнути)
  const signalText = isOther ? '' : formatOnuSignal(t.signal);
  const hasTechnicalDetails=!isOther&&!!(t.macAddress || signalText);
  const linkedPoints=isOther&&!t.nodeWorkPointId?[]:(typeof toolsNetworkPoints!=='undefined'?toolsNetworkPoints:[]).filter(point=>(Array.isArray(t.networkPointIds)?t.networkPointIds:[]).map(String).includes(String(point.id)));
  const dayNum = opts.dailyNumber===undefined?getDailyTicketNumber(t):opts.dailyNumber; // NEW: № заявки за день
  const mapsUrl=isOther?'':typeof MTToolsCore!=='undefined'?MTToolsCore.googleMapsUrl(t):t.geoLink;
  const geoBtn = mapsUrl ? `<a href="${escapeHtml(mapsUrl)}" target="_blank" rel="noopener" class="btn btn-sm" style="text-decoration:none;">🗺️ Відкрити в Google Maps</a>` : '';
  // NEW: opts.workOnly — режим для картки "профілю абонента" (навігатор адрес):
  // замість повного тексту заявки (де є ім'я/телефон/адреса) показуємо лише
  // короткий перелік виконаних робіт — решта вже видно один раз у шапці профілю.
  const materialPresentation=isOther?{content:String(t.otherNote||t.note||''),html:''}:ticketMaterialPresentation(t,opts.workOnly ? buildWorkSummaryLines(t).join('\n') : String(t.content||''));
  const displayContent = materialPresentation.content;
  const workContent=isOther?{work:displayContent,closing:''}:ticketWorkContentPresentation(displayContent);
  const detailContent = (isOther||opts.workOnly) ? {before:workContent.work,after:''} : splitTicketContentForTechnicalDetails(workContent.work);
  const diagnosticHtml=!isOther&&!opts.workOnly?ticketDiagnosticHistoryHtml(t):'';
  const hasContent = !!(detailContent.before || detailContent.after || workContent.closing);
  // Індикатор синхронізації показується лише якщо синхронізація взагалі налаштована.
  // ✅ означає, що canonical sync engine отримав читабельне підтвердження
  // або відновив його через підписаний getEntityState після втраченої відповіді.
  const syncBadge = ticketDeliveryBadges(t);
  // NEW: та сама логіка для бекапу в Telegram-групу, що й вище для Google
  // Таблиці — показуємо статус, і якщо ще не надіслано, даємо кнопку "повторити"
  // прямо на картці (а не мовчки ховаємо індикатор, як було раніше).
  let tgBadge = '';
  if((settings.tgBotToken||'').trim() && (settings.tgBackupChatId||'').trim() && t.content){
    tgBadge = t.tgBackupAmbiguous
      ? `<button type="button" class="tc-sync-badge tc-sync-pending tg-open-btn" data-id="${t.id}" title="Відповідь Telegram втрачено. Автоматичний повтор вимкнено, щоб не створити дубль." style="border:none; cursor:pointer;">Telegram ⏳</button><button type="button" class="tc-sync-badge tc-sync-pending retry-tg-ambiguous-btn" data-id="${t.id}" title="Надіслати копію ще раз (можливий дубль)" style="border:none; cursor:pointer;">🔁 Копію ще раз</button>`
      : t.tgBackedUp
      ? `<button type="button" class="tc-sync-badge tc-sync-ok tg-open-btn" data-id="${t.id}" title="Відкрити цю заявку в Telegram" style="border:none; cursor:pointer;">Telegram ✅</button>`
      : `<button type="button" class="tc-sync-badge tc-sync-pending retry-tg-btn" data-id="${t.id}" title="Натисніть, щоб повторити спробу" style="border:none; cursor:pointer;">Telegram ⏳</button>`;
  }
  const hasPhotos=!!((t.photos&&t.photos.length)||t.photo);
  const photoBadge=hasPhotos?`<button type="button" class="tc-photo-badge tc-photo-toggle-btn" data-id="${t.id}" data-photo-keys='${escapeHtml(JSON.stringify((t.photos&&t.photos.length)?t.photos:[t.photo]))}' data-tg-file-ids='${escapeHtml(JSON.stringify((t.tgPhotoFileIds&&t.tgPhotoFileIds.length)?t.tgPhotoFileIds:(t.tgPhotoFileId?[t.tgPhotoFileId]:[])))}'>📷 Фото${(t.photos&&t.photos.length>1) ? ` (${t.photos.length})` : ''}</button>`:'';
  // NEW: у шапці лишили тільки статус заявки + адресу; все інше (час, сума,
  // номер договору, логін/пароль, опис, нотатка майстра) сховано всередину
  // одного блоку tc-details, який розгортається кнопкою "▼ Розгорнути"
  return `
  <div class="ticket-card" data-id="${t.id}" data-workonly="${opts.workOnly ? '1' : '0'}">
    ${opts.workOnly ? `<button type="button" class="tc-expand-btn abonent-ticket-summary" data-id="${t.id}" aria-expanded="false" aria-label="Розгорнути заявку">
      <span class="abonent-ticket-main"><span class="tc-type">${escapeHtml(globalThis.MTTicketIncident?.is(t)?'🚨 Масова аварія':t.type||'Заявка')}</span><span class="tc-time">${escapeHtml(t.date)} ${escapeHtml(t.time||'')}</span></span>
      <span class="abonent-ticket-right">${isOther?'':`<span class="tc-sum tabular">${t.amountUnknown?'Сума невідома':fmtMoney(t.sum)}</span>`}<span aria-hidden="true" class="abonent-ticket-chevron"></span></span>
    </button>` : `<div class="tc-head">
      <div style="flex:1; min-width:0;">
        <div class="tc-type">${dayNum ? `<span class="tc-num">${dayNum}</span>` : ''}${escapeHtml(globalThis.MTTicketIncident?.is(t)?'🚨 Масова аварія':t.type||'Заявка')}</div>
        ${sub ? `<div class="tc-sub">${escapeHtml(sub)}</div>` : ''}
      </div>
      <div style="text-align:right; flex-shrink:0;">
        <div class="tc-time">${escapeHtml(t.date)} ${escapeHtml(t.time||'')}</div>
        ${isOther ? '' : `<div class="tc-sum tabular">${t.amountUnknown?'Сума невідома':fmtMoney(t.sum)}</div>`}
      </div>
    </div>`}
    ${!opts.workOnly&&isOther&&displayContent ? `<div class="tc-content tc-note-preview">${escapeHtml(displayContent.slice(0,160))}${displayContent.length>160?'…':''}</div>` : ''}
    ${(opts.workOnly||!isOther)&&(syncBadge || tgBadge || photoBadge) ? `<div class="tc-status-row">${syncBadge}${tgBadge}${photoBadge}</div>` : ''}
    ${!opts.workOnly&&!(isOther&&opts.expanded&&opts.suppressExpandToggle)&&(isOther || opts.workOnly || hasContent || materialPresentation.html || diagnosticHtml || hasTechnicalDetails || t.contractNumber || t.login || t.password || t.masterNote || (t.tags||[]).length || linkedPoints.length) ? `<button type="button" class="tc-expand-btn" data-id="${t.id}">${isOther&&opts.expanded?'▲ Згорнути':'▼ Розгорнути'}</button>` : ''}
    <div class="tc-details${!opts.workOnly&&isOther&&opts.expanded?'':' tc-collapsed'}" id="tcc-${t.id}">
      ${dispatcherFailureDetails(t)}
      ${(t.contractNumber && !isOther && !opts.workOnly) ? `<div class="tc-sub" style="color:var(--accent);">📄 № ${escapeHtml(t.contractNumber)}</div>` : ''}
      ${detailContent.before ? `<div class="tc-content">${escapeHtml(detailContent.before)}</div>` : ''}
      ${!opts.workOnly&&isOther&&(syncBadge || tgBadge || photoBadge) ? `<div class="tc-status-row">${syncBadge}${tgBadge}${photoBadge}</div>` : ''}
      ${((t.macAddress || signalText) && !isOther && !opts.workOnly) ? `<div class="tc-tech" style="margin-top:8px; font-size:13.5px; line-height:1.55; color:var(--text-dim);">
        ${t.macAddress ? `<div>MAC: <span style="font-family:var(--mono);">${escapeHtml(t.macAddress)}</span></div>` : ''}
        ${signalText ? `<div>📶 Сигнал ONU: ${escapeHtml(normalizeOnuSignal(t.signal))} dBm</div>` : ''}
      </div>` : ''}
      ${((t.login || t.password) && !isOther && !opts.workOnly) ? `<div class="tc-creds" style="margin-top:8px; padding:8px 10px; border-radius:8px; background:var(--surface-2); border:1px solid var(--accent); font-size:14px; line-height:1.5;">
        ${t.login ? `👤 <strong>Логін:</strong> <span style="font-family:var(--mono);">${escapeHtml(t.login)}</span>` : ''}${t.login && t.password ? '<br>' : ''}${t.password ? `🔑 <strong>Пароль:</strong> <button type="button" class="btn btn-sm mt-reveal" data-ticket-key="${escapeHtml(String(t.id))}" aria-label="Показати пароль на 10 секунд">Показати</button>` : ''}
      </div>` : ''}
      ${(!opts.workOnly&&linkedPoints.length)?`<div class="tc-network-links"><strong>📡 Об’єкти мережі</strong>${linkedPoints.map(point=>`<div class="row between"><button type="button" class="btn btn-sm ticket-network-open" data-point-id="${escapeHtml(point.id)}">${escapeHtml(point.type)} · ${escapeHtml((typeof MTToolsCore!=='undefined'&&MTToolsCore.networkPointAddress(point))||point.name||point.id)}</button>${t.nodeWorkPointId===point.id?'':`<button type="button" class="btn btn-sm btn-danger ticket-network-unlink" data-ticket-id="${escapeHtml(t.id)}" data-point-id="${escapeHtml(point.id)}">Відв’язати</button>`}</div>`).join('')}</div>`:''}
      ${detailContent.after ? `<div class="tc-content">${escapeHtml(detailContent.after)}</div>` : ''}
      ${materialPresentation.html}
      ${workContent.closing ? `<div class="tc-content">${escapeHtml(workContent.closing)}</div>` : ''}
      ${diagnosticHtml}
      ${globalThis.MTCableMeter?.records(t).length?'<div class="tc-network-links"><strong>📏 Мітки кабелю (довідково)</strong>'+MTCableMeter.records(t).map(r=>'<div>'+escapeHtml(MTCableMeter.description(r))+'</div>').join('')+'</div>':''}
      ${!isOther&&t.masterNote ? `<div class="tc-master-note" style="margin-top:8px; padding:8px 10px; border-radius:8px; background:var(--surface-2); border:1px dashed var(--text-dim); font-size:13px; color:var(--text-dim);">🔒 <strong>Тільки для вас:</strong> ${escapeHtml(t.masterNote)}</div>` : ''}
      ${!isOther&&(t.tags||[]).length?`<div class="tc-tags" style="margin-top:9px;">${tagsHtml}</div>`:''}
      ${opts.workOnly ? `<button type="button" class="btn btn-sm view-full-ticket-btn" data-id="${t.id}" style="margin-top:8px;">🔍 Повна заявка</button>` : ''}
    </div>
    ${hasPhotos ? `<div class="tc-photo-wrap hidden row wrap" style="gap:8px;" id="tcp-${t.id}"></div>` : ''}
    <div class="tc-actions">
      <button type="button" class="btn btn-sm edit-ticket-btn" data-id="${t.id}">✏️ Редагувати</button>
      ${opts.workOnly
        ? `<button type="button" class="btn btn-sm jump-to-date-btn" data-id="${t.id}" title="Перейти на цю дату в списку заявок">🗓️ На дату</button>`
        : isOther?'':`<button type="button" class="btn btn-sm goto-profile-btn" data-id="${t.id}" title="Перейти до профілю абонента">👤 В профіль</button>`}
      ${opts.workOnly ? '' : geoBtn}
      <button type="button" class="btn btn-sm share-ticket-btn" data-id="${t.id}">📤 Переслати</button>
      ${opts.workOnly&&!incidentInProfile ? `<button type="button" class="btn btn-sm tg-dispatcher-btn" data-id="${t.id}" title="Надіслати диспетчеру через Telegram-бота">✈️ Диспетчеру</button>` : ''}
      ${opts.workOnly&&!incidentInProfile ? `<button type="button" class="btn btn-sm copy-ticket-btn" data-id="${t.id}">📄 Копіювати</button>` : ''}
      ${incidentInProfile?'':`<button type="button" class="btn btn-sm btn-danger delete-ticket-btn" data-id="${t.id}">🗑️ Видалити</button>`}
    </div>
  </div>`;
}

/* ---- Фільтр за тегами ---- */
function renderTagFilterChips(){
  const counts = {};
  tickets.forEach(t=>(t.tags||[]).forEach(tag=>{ counts[tag]=(counts[tag]||0)+1; }));
  // NEW: показуємо лише офіційні теги з Налаштувань — а не будь-які, що
  // колись потрапили в t.tags (наприклад, лишились від видаленого тега).
  const allTags = settings.tags;
  const wrap = document.getElementById('tagFilterChips');
  wrap.innerHTML = allTags.map(tag=>{
    const active = activeFilterTags.has(tag);
    return `<span class="chip ${active?'active':''}" style="display:inline-flex; align-items:center; gap:6px; padding-right:6px;">
      <button type="button" data-tag="${escapeHtml(tag)}" style="background:none; border:none; color:inherit; font:inherit; padding:0;">${escapeHtml(tag)} ${counts[tag]?`· ${counts[tag]}`:''}</button>
      <button type="button" data-deltag="${escapeHtml(tag)}" title="Видалити цей тег зі всіх заявок" style="background:none; border:none; color:var(--text-dim); font-size:14px; padding:0 2px; line-height:1;">✕</button>
    </span>`;
  }).join('') || '<span style="color:var(--text-faint); font-size:13px;">Тегів ще немає</span>';
}
