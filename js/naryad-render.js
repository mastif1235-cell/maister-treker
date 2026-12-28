/* ---- Пасивний рендеринг нарядів диспетчера ---- */
function naryadMatchesHtml(matches, escapeHtmlValue){
  if(!matches.length){
    return `<div class="empty-state" style="padding:20px 10px;">Збігів не знайдено — схоже, це нова заявка</div>`;
  }
  return matches.map(m=>{
    const o = m.ticket;
    const address = [o.city, o.address].filter(Boolean).join(', ') || '—';
    const badges = m.reasons.map(r=>`<span class="chip" style="pointer-events:none; ${r.strong ? 'background:rgba(63,191,111,0.18); color:#3fbf6f;' : ''}">${escapeHtmlValue(r.label)}</span>`).join(' ');
    return `
      <div class="card" style="margin-bottom:10px; padding:12px 14px;">
        <div class="row wrap" style="gap:4px; margin-bottom:6px;">${badges}</div>
        <div class="row between" style="margin-bottom:4px;">
          <strong>${escapeHtmlValue(o.date||'')} ${escapeHtmlValue(o.time||'')}</strong>
          <span style="font-size:12.5px; color:var(--text-dim);">${escapeHtmlValue(o.type||'')}</span>
        </div>
        <div style="font-size:13.5px; margin-bottom:2px;">📍 ${escapeHtmlValue(address)}</div>
        ${o.clientName ? `<div style="font-size:12.5px; color:var(--text-dim); margin-bottom:2px;">👤 ${escapeHtmlValue(o.clientName)}</div>` : ''}
        <button type="button" class="btn btn-sm btn-block open-address-btn" data-id="${o.id}">📍 Переглянути адресу</button>
      </div>`;
  }).join('');
}

function naryadScheduledDate(n){
  return n.date || String(n.createdAt||'').split(' ')[0];
}
function naryadSortDay(day){
  return String(day).split('.').reverse().join('-');
}
// A carried order is the original row. No midnight writes or copies.
function naryadItemDate(n, formatDateValue, today=formatDateValue(new Date())){
  const date=naryadScheduledDate(n)||today;
  if(n.done)return n.completedDay||date;
  return naryadSortDay(date)<naryadSortDay(today)?today:date;
}

function naryadQueueItemHtml(n, ticketList, escapeHtmlValue, label=''){
  const hasLinkedTicket = !!n.ticketId && ticketList.some(t=>String(t.id)===String(n.ticketId));
  return `
    <div class="card" style="margin-bottom:10px; padding:12px 14px;">
      ${label ? `<strong style="display:block;margin-bottom:6px;color:var(--accent)">${escapeHtmlValue(label)}</strong>` : ''}
      <div style="white-space:pre-wrap; font-size:13.5px; ${n.done ? 'text-decoration:line-through;color:var(--text-dim);' : ''}">${escapeHtmlValue(n.text)}</div>
      <div class="naryad-card-meta">додано ${escapeHtmlValue(n.createdAt||'')}</div>
      <div class="mt-action-grid naryad-action-grid ${n.done?(hasLinkedTicket?'naryad-actions-completed-linked':'naryad-actions-completed'):'naryad-actions-active'}">
        <button type="button" class="btn btn-sm naryad-queue-done-btn" data-id="${n.id}">${n.done ? '↩️ Повернути' : '✅ Виконано'}</button>
        ${n.done ? '' : `<button type="button" class="btn btn-sm naryad-queue-create-btn" data-id="${n.id}">➕ Заявка</button>`}
        ${n.done ? '' : `<button type="button" class="btn btn-sm naryad-queue-edit-btn" data-id="${n.id}">✏️ Редагувати</button>`}
        ${n.done&&hasLinkedTicket ? `<button type="button" class="btn btn-sm naryad-queue-edit-ticket-btn" data-ticket-id="${n.ticketId}">✏️ Редагувати заявку</button>` : ''}
        <button type="button" class="btn btn-sm naryad-queue-reschedule-btn" data-id="${n.id}">🔁 Перенести</button>
        <button type="button" class="btn btn-sm btn-danger naryad-queue-delete-btn" aria-label="Видалити наряд" data-id="${n.id}">🗑️</button>
        ${!n.done&&hasLinkedTicket ? `<button type="button" class="btn btn-sm naryad-queue-edit-ticket-btn naryad-action-wide" data-ticket-id="${n.ticketId}">✏️ Редагувати заявку</button>` : ''}
      </div>
    </div>`;
}

function naryadQueueListHtml(queue, date, ticketList, formatDateValue, escapeHtmlValue, all=false){
  const today=formatDateValue(new Date());
  const day=n=>naryadItemDate(n,formatDateValue,today);
  const rows=queue.filter(n=>all?!n.done:day(n)===date);
  if(!rows.length)return `<div class="empty-state">${all?'Активних нарядів немає':'На цю дату нарядів нема'}</div>`;
  rows.sort((a,b)=>Number(!!a.done)-Number(!!b.done) ||
    naryadSortDay(naryadScheduledDate(a)).localeCompare(naryadSortDay(naryadScheduledDate(b))) ||
    String(b.id).localeCompare(String(a.id),'en',{numeric:true}));
  return rows.map(n=>{
    const original=naryadScheduledDate(n);
    const label=!n.done && original && original!==day(n)
      ? `На сьогодні · перенесено з ${original}` : all ? `На ${day(n)}` : '';
    return naryadQueueItemHtml(n,ticketList,escapeHtmlValue,label);
  }).join('');
}
