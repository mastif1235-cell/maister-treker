// js/sync-full-push.js
/* =====================================================================
   МАЙСТЕР-ТРЕКЕР — ручна повна відправка локальної бази (пункт 11,
   аудит v91.27)

   Окрема РУЧНА дія в налаштуваннях синхронізації: надсилає ВСЮ поточну
   локальну базу (заявки + зміни) у Google Sheets — не лише невідправлені
   зміни. Ніколи не запускається автоматично.

   Чому не серверний syncAll/syncAllTickets/syncAllShifts: сервер навмисно
   відхиляє ці дії кодом ADMIN_RECOVERY_REQUIRED (GAS-CONTRACT.md) — повна
   заміна таблиць не зберігає revision/tombstone стану і могла б знищити
   свіжіші хмарні дані. Тому повна відправка йде тим самим безпечним
   шляхом, що й звичайна синхронізація: кожен запис окремою мутацією
   через журнал (MTSyncEngineCore/Engine) під захистом серверного CAS по
   revision. Наслідки:
   - хмарні таблиці НЕ замінюються цілком і не очищаються;
   - якщо хмарний запис свіжіший за локальний — сервер повертає STALE,
     хмарна версія лишається недоторканою (звіт покаже «хмара новіша»), а
     локальна версія паркується в журналі як конфлікт (⚠️ на картці) —
     користувач сам обирає, яку версію лишити;
   - CONFLICT/TOMBSTONED/REVISION_GAP потрапляють у журнал конфліктів,
     а не перезаписують хмару мовчки;
   - offline/мережеві помилки лишають мутації в журналі — вони
     надсилаються автоматично, коли з'явиться зв'язок.
   ===================================================================== */

let mtSyncFullPushRunning = false;

function mtSyncFullPushKey(engine, entity, id){
  if(engine && engine.core && typeof engine.core.key === 'function') return engine.core.key(entity, id);
  return entity + ':' + String(id);
}

/* Записи, які журнал уже вважає видаленими (tombstone) або які мають
   невирішений конфлікт, НЕ чіпаємо: enqueue tombstone-запису кидає
   TOMBSTONED, а перезапис конфлікту ламала б семантику його вирішення.
   Вони лишаються користувачу для явного розбору в черзі синхронізації. */
function mtSyncFullPushSelect(engine, entity, items){
  const chosen = [];
  const skipped = { tombstoned: 0, conflict: 0 };
  (Array.isArray(items) ? items : []).forEach(item => {
    if(!item || typeof item !== 'object') return;
    const record = engine.state && engine.state.records ? engine.state.records[mtSyncFullPushKey(engine, entity, item.id)] : null;
    if(record && record.tombstone){ skipped.tombstoned++; return; }
    if(record && record.conflict){ skipped.conflict++; return; }
    chosen.push(item);
  });
  return { chosen, skipped };
}

function mtSyncFullPushBlankStats(){
  return { total: 0, sent: 0, cloudNewer: 0, conflicts: 0, failed: 0, queued: 0 };
}

function mtSyncFullPushClassifyResult(entry){
  const result = entry && entry.result;
  if(result && result.ok){
    const outcome = String((result.result && result.result.outcome) || '');
    if(outcome === 'STALE') return 'cloudNewer';
    return 'sent'; // APPLIED / IDEMPOTENT_SUCCESS
  }
  const code = String((result && result.result && result.result.code) || '');
  if(code === 'CONFLICT' || code === 'TOMBSTONED' || code === 'REVISION_GAP') return 'conflicts';
  return 'failed';
}

function mtSyncFullPushReportHtml(report){
  const line = (label, s) =>
    `<p style="margin:0 0 6px;"><strong>${label}:</strong> надіслано ${s.sent} із ${s.total}` +
    (s.cloudNewer ? `; у хмарі новіше — не перезаписано: ${s.cloudNewer}` : '') +
    (s.conflicts ? `; конфлікти: ${s.conflicts}` : '') +
    (s.failed ? `; помилки відправки: ${s.failed}` : '') +
    (s.queued ? `; лишилось у черзі: ${s.queued}` : '') +
    '.</p>';
  let html = `<div style="font-size:13px; line-height:1.5;">` +
    line('Заявки', report.ticket) + line('Зміни', report.shift);
  if(report.skippedTombstoned || report.skippedConflict){
    html += `<p style="margin:0 0 6px; color:var(--text-dim);">Пропущено без відправки: видалені в хмарі — ${report.skippedTombstoned}, з невирішеним конфліктом — ${report.skippedConflict}. Їх можна розібрати в черзі синхронізації.</p>`;
  }
  const problems = report.ticket.conflicts + report.ticket.failed + report.shift.conflicts + report.shift.failed;
  const queued = report.ticket.queued + report.shift.queued;
  const cloudNewer = report.ticket.cloudNewer + report.shift.cloudNewer;
  if(queued && !report.wasOnline){
    html += `<p style="margin:0;">Немає з'єднання: усі мутації збережені в журналі й надішлються автоматично, коли інтернет з'явиться.</p>`;
  }else if(problems){
    html += `<p style="margin:0;">⚠️ Не все надіслано. Хмарні дані, які виявились свіжішими, НЕ перезаписані. Решта лишиться в черзі та повториться автоматично.</p>`;
  }else if(cloudNewer){
    html += `<p style="margin:0;">✅ Відправку завершено. Для ${cloudNewer} запис(ів) у хмарі виявилась свіжіша версія — вона НЕ перезаписана, локальна копія для них не застосовувалась. Ці записи позначені ⚠️ Конфлікт: відкрийте кожен і оберіть, яку версію лишити.</p>`;
  }else{
    html += `<p style="margin:0;">✅ Усю локальну базу надіслано.</p>`;
  }
  return html + '</div>';
}

async function mtSyncFullPushLocalDatabase(options = {}){
  const button = options.button || null;
  if(mtSyncFullPushRunning){ showToast('Повна відправка вже виконується'); return false; }
  if(typeof getScriptUrl !== 'function' || !getScriptUrl()){ showToast('Спочатку вкажіть URL Apps Script у налаштуваннях'); return false; }
  if(typeof syncEngine === 'undefined' || !syncEngine){ showToast('Синхронізація тимчасово недоступна — зміни збережено локально'); return false; }
  const localTickets = (typeof tickets !== 'undefined' && Array.isArray(tickets)) ? tickets : [];
  const localShifts = (typeof shifts !== 'undefined' && Array.isArray(shifts)) ? shifts : [];
  if(!localTickets.length && !localShifts.length){ showToast('Локальна база порожня — надсилати нічого'); return false; }

  const confirmed = await openConfirmModal({
    title: 'Повна відправка локальної бази в хмару?',
    message: `У Google Sheets буде надіслана ВСЯ локальна база: ${localTickets.length} заявок і ${localShifts.length} змін — не лише невідправлені зміни. ` +
      'Таблиці НЕ замінюються цілком: кожен запис іде окремо через безпечний журнал синхронізації. ' +
      'Якщо запис у хмарі свіжіший за локальний — він НЕ буде перезаписаний (хмарна версія збережеться, а застосунок повідомить про це у звіті). ' +
      'Операція може тривати кілька хвилин залежно від розміру бази.',
    confirmLabel: 'Надіслати всю базу',
    danger: true
  });
  if(!confirmed) return false;

  mtSyncFullPushRunning = true;
  if(button) button.disabled = true;
  showToast(`Надсилаю всю локальну базу: ${localTickets.length} заявок, ${localShifts.length} змін…`);

  // Тимчасова інструментація transport.send ЛИШЕ на час операції: журнал
  // мутацій і рушій не змінюються, це тільки збір результатів для звіту.
  const transport = syncEngine.transport;
  const originalSend = transport && typeof transport.send === 'function' ? transport.send : null;
  const tracked = [];
  if(originalSend){
    transport.send = function(item){
      const promise = originalSend.call(transport, item);
      return Promise.resolve(promise).then(result => {
        try{ tracked.push({ entity: item.entity, id: String(item.id), result }); }catch(_e){}
        return result;
      }, error => {
        try{ tracked.push({ entity: item.entity, id: String(item.id), result: { ok: false, result: { code: 'NETWORK', message: String(error && error.message || error) } } }); }catch(_e){}
        throw error;
      });
    };
  }

  try{
    const ticketSelection = mtSyncFullPushSelect(syncEngine, 'ticket', localTickets);
    const shiftSelection = mtSyncFullPushSelect(syncEngine, 'shift', localShifts);
    const report = {
      ticket: mtSyncFullPushBlankStats(),
      shift: mtSyncFullPushBlankStats(),
      skippedTombstoned: ticketSelection.skipped.tombstoned + shiftSelection.skipped.tombstoned,
      skippedConflict: ticketSelection.skipped.conflict + shiftSelection.skipped.conflict,
      wasOnline: typeof navigator === 'undefined' ? true : navigator.onLine !== false
    };
    if(ticketSelection.chosen.length) await syncEngine.recordDiff('ticket', [], ticketSelection.chosen);
    if(shiftSelection.chosen.length) await syncEngine.recordDiff('shift', [], shiftSelection.chosen);
    await syncEngine.flush();
    // Якщо перший flush завершився до постановки другої партії в журнал —
    // один повторний прохід забирає решту (offline/помилки лишаються в черзі).
    if(syncEngine.pendingCount && syncEngine.pendingCount() > 0 && (typeof navigator === 'undefined' || navigator.onLine !== false)){
      await syncEngine.flush();
    }

    // Локальні дублікати ID дають одну мутацію журналу, тож у звіті теж
    // рахуємо унікальні сутності (total збігається з сумами результатів).
    const seen = new Set();
    const expected = [];
    ticketSelection.chosen.forEach(item => expected.push({ entity: 'ticket', id: String(item.id) }));
    shiftSelection.chosen.forEach(item => expected.push({ entity: 'shift', id: String(item.id) }));
    expected.forEach(entry => {
      const key = entry.entity + ':' + entry.id;
      if(seen.has(key)) return;
      seen.add(key);
      const bucket = report[entry.entity];
      bucket.total++;
      const attempts = tracked.filter(t => t.entity === entry.entity && t.id === entry.id);
      if(!attempts.length){ bucket.queued++; return; }
      bucket[mtSyncFullPushClassifyResult(attempts[attempts.length - 1])]++;
    });

    if(typeof openModal === 'function'){
      openModal('Повна відправка локальної бази', mtSyncFullPushReportHtml(report), {});
    }else{
      showToast(`Надіслано заявок: ${report.ticket.sent}, змін: ${report.shift.sent}`);
    }
    if(typeof renderSyncQueueBanner === 'function') renderSyncQueueBanner();
    return true;
  }catch(error){
    globalThis.MTSafeError?.reportError?.(error, { scope: 'sync-full-push' });
    showToast('❌ Повна відправка не вдалася — дані збережено локально, черга продовжить автоматично');
    return false;
  }finally{
    if(originalSend) transport.send = originalSend;
    mtSyncFullPushRunning = false;
    if(button) button.disabled = false;
  }
}

;
// js/qr-share-domain.js
/* Canonical QR/dogovor UI. Loaded after app state, before security adapters. */
const LNET_CONTACTS={phone:'+380 (67) 568-20-22',viber:'+380 (73) 568-20-22 (Viber)',site:'lnet.com.ua',schedule:'Пн — Пт: 09:00 — 18:00\nСб: 09:00 — 16:00\nНд: Вихідний'};

// QR is independent from maps and is loaded only by a QR action.
let mtQrCodeLoadPromise=null;
function loadQrCodeLibrary(){
  if(typeof qrcode==='function')return Promise.resolve(qrcode);
  if(mtQrCodeLoadPromise)return mtQrCodeLoadPromise;
  mtQrCodeLoadPromise=new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    script.src=new URL('qrcode.js',document.baseURI).href;
    script.async=true;
    script.onload=()=>typeof qrcode==='function'?resolve(qrcode):reject(new Error('QR_LIBRARY_UNAVAILABLE'));
    script.onerror=()=>reject(new Error('QR_LIBRARY_LOAD_FAILED'));
    document.head.appendChild(script);
  }).catch(error=>{mtQrCodeLoadPromise=null;throw error;});
  return mtQrCodeLoadPromise;
}

async function showVizitka(){
  const url=(settings.vizitkaUrl||'').trim();if(!url){showToast('Спершу вкажіть URL візитки в Налаштуваннях');return;}
  let dataUrl='';try{const Qr=await loadQrCodeLibrary(),qr=new Qr(0,'M');qr.addData(url);qr.make();dataUrl=qr.createDataURL(6);}catch(_e){showToast('Не вдалося завантажити генератор QR-коду');return;}
  openModal('Візитка LNET',`<div class="qr-wrap"><img src="${dataUrl}" alt="QR візитка"><strong>${escapeHtml(new URL(url).host)}</strong><div class="qr-hint">Дайте абоненту відсканувати камерою — відкриється сторінка з контактами диспетчера: натискання на телефон відкриє дзвінок, на Viber — Viber, на пошту — лист.</div><button type="button" class="btn btn-block" id="openVizitkaLinkBtn">🔗 Відкрити контакти LNET</button></div>`,{onOpen:()=>{document.getElementById('openVizitkaLinkBtn').onclick=showVizitkaContacts;}});
}

// The customer QR still uses its configured URL. This app preview only reads
// the bundled public card and keeps the original tickets screen underneath it.
function showVizitkaContacts(){
  openModal('Контакти LNET',`
    <div id="vizitkaContacts" class="vizitka-contacts" aria-live="polite">Завантаження контактів…</div>
  `,{
    overlayClass:'vizitka-overlay',
    onClose:()=>{
      closeModal();document.getElementById('showVizitkaBtn')?.focus({preventScroll:true});
    },
    onOpen:body=>{
      const back=document.getElementById('modalCloseBtn');
      back.textContent='←';back.setAttribute('aria-label','Назад до заявок');
      void loadVizitkaContacts(body.querySelector('#vizitkaContacts'));
    }
  });
}

async function loadVizitkaContacts(container){
  try{
    const response=await fetch(new URL('lnet-card.html',document.baseURI),{redirect:'error'});
    if(!response.ok)throw new Error('CARD_UNAVAILABLE');
    const doc=new DOMParser().parseFromString(await response.text(),'text/html');
    const items=[...doc.querySelectorAll('.contacts > a,.contacts > .hours')];
    if(!items.length)throw new Error('CARD_EMPTY');
    const content=items.map(item=>{
      if(item.tagName!=='A'){
        const hours=document.createElement('p');
        const schedule=item.querySelector('p');
        hours.textContent=[item.querySelector('h2')?.textContent,...(schedule?[...schedule.childNodes].map(node=>node.textContent.trim()).filter(Boolean):[])].filter(Boolean).join(' · ');
        return hours;
      }
      const url=new URL(item.getAttribute('href'));
      const external=url.protocol==='https:' && ['lnet.com.ua','maps.app.goo.gl'].includes(url.hostname) && !url.username && !url.password && !url.port;
      if(!external&&!['tel:','viber:','mailto:'].includes(url.protocol))throw new Error('CARD_LINK_INVALID');
      const anchor=document.createElement('a');
      anchor.href=url.href;
      const label=item.querySelector('.label'),phone=item.querySelector('.phone-number');
      if(url.protocol==='tel:')anchor.classList.add('vizitka-primary');
      if(label&&url.hostname!=='maps.app.goo.gl'){
        const caption=document.createElement('span'),value=document.createElement('strong');
        caption.textContent=label.textContent.trim();
        value.textContent=phone?.textContent.trim()||[...item.childNodes].filter(node=>node!==label).map(node=>node.textContent.trim()).filter(Boolean).join(' ');
        anchor.append(caption,value);
      }else anchor.textContent=[...item.childNodes].map(node=>node.textContent.trim()).filter(Boolean).join(' · ');
      if(external){anchor.target='_blank';anchor.rel='noopener noreferrer';}
      return anchor;
    });
    if(container.isConnected)container.replaceChildren(...content);
  }catch(_error){
    if(container.isConnected)container.textContent='Не вдалося відкрити контакти. Поверніться до заявок і спробуйте знову.';
  }
}

function buildDogovorText(address,login,password,contractNumber){return['LNET — інтернет-провайдер',formatUaDate(new Date()),contractNumber?`№ договору: ${contractNumber}`:'',LNET_CONTACTS.site,'',`Адреса підключення: ${address}`,'','Особистий кабінет:',`Логін: ${login}`,`Пароль: ${password}`,'',`Особистий рахунок: ${login}`,`Сайт: ${LNET_CONTACTS.site}`,'','Контакти:',LNET_CONTACTS.phone,LNET_CONTACTS.viber,'','Графік роботи:',LNET_CONTACTS.schedule].filter(Boolean).join('\n');}

async function showDogovor(id,restore=null){
  const t=tickets.find(x=>String(x.id)===String(id));if(!t)return;
  if(!t.login&&!t.password&&!await openConfirmModal({title:'Сформувати договір без облікових даних?',message:'У цій заявці ще не вказано логін і пароль. Додайте їх у калькуляторі при редагуванні або продовжіть без них.',confirmLabel:'Сформувати',cancelLabel:'Скасувати'})){restore?.();return;}
  const rawAddress=[t.city,t.address].filter(Boolean).join(', '),address=rawAddress||'—',login=t.login||'—',password=t.password||'—',contractNumber=t.contractNumber||'',text=buildDogovorText(address,login,password,contractNumber);let qrDataUrl='';
  try{const Qr=await loadQrCodeLibrary(),qr=new Qr(0,'M');qr.addData(securityQrBuildContractUrl({address:rawAddress,login:t.login,password:t.password,number:contractNumber,date:t.date}));qr.make();qrDataUrl=qr.createDataURL(8);}catch(_e){showToast('QR-код договору недоступний — текст договору можна скопіювати або надіслати');}
  const passwordWarning=t.password
    ? '<p id="dogovorPasswordWarning" class="qr-hint">Договір містить пароль абонента. Він є в QR-коді й потрапить у копію, повідомлення або друк. Показуйте чи передавайте їх лише цьому абонентові.</p>'
    : '';
  const body=`<div class="dogovor-card"><div class="dg-title">LNET — інтернет-провайдер</div><div class="dg-date">${escapeHtml(formatUaDate(new Date()))}</div>${contractNumber?`<div class="dg-site">№ ${escapeHtml(contractNumber)}</div>`:''}<div class="dg-site">${escapeHtml(LNET_CONTACTS.site)}</div><hr class="dg-sep"><div class="dg-label">Адреса підключення:</div><div class="dg-value">${escapeHtml(address)}</div><div class="dg-cabinet"><div class="dg-label">Логін:</div><div class="dg-value" style="margin-bottom:0;">${escapeHtml(login)}</div><div class="dg-label">Пароль:</div><div class="dg-value" style="margin-bottom:0;">${escapeHtml(password)}</div></div><div class="dg-label" style="text-align:center;">Особистий рахунок:</div><div class="dg-account">${escapeHtml(login)}</div><div class="dg-label">Сайт:</div><div class="dg-value">${escapeHtml(LNET_CONTACTS.site)}</div><hr class="dg-sep"><div class="dg-contacts"><strong>Контакти:</strong><br>${escapeHtml(LNET_CONTACTS.phone)}<br>${escapeHtml(LNET_CONTACTS.viber)}</div><div class="dg-schedule"><strong>Графік роботи:</strong><br>${escapeHtml(LNET_CONTACTS.schedule).replace(/\n/g,'<br>')}</div>${passwordWarning}${qrDataUrl?`<div class="qr-wrap" style="margin-top:14px;"><img src="${qrDataUrl}" alt="QR договору" style="width:220px; height:220px;"><div class="qr-hint">QR веде на локальну viewer-сторінку; дані абонента містяться тільки після # і не надсилаються хосту.</div></div>`:''}</div><div class="row wrap" style="margin-top:14px;"><button type="button" class="btn" style="flex:1;" id="copyDogovorBtn"${t.password?' aria-describedby="dogovorPasswordWarning"':''}>📄 Копіювати текст</button><button type="button" class="btn" style="flex:1;" id="shareDogovorBtn"${t.password?' aria-describedby="dogovorPasswordWarning"':''}>📤 Поділитися</button></div><button type="button" class="btn btn-block" id="printDogovorPdfBtn"${t.password?' aria-describedby="dogovorPasswordWarning"':''} style="margin-top:8px;">🖨️ Сформувати PDF-лист</button>`;
  openModal('Договір',body,{onClose:restore,onBack:restore,onOpen:()=>{document.getElementById('copyDogovorBtn').onclick=async()=>{try{await navigator.clipboard.writeText(text);showToast('Скопійовано');}catch(_e){showToast('Не вдалося скопіювати');}};document.getElementById('shareDogovorBtn').onclick=async()=>{if(navigator.share){try{await navigator.share({title:'Договір LNET',text});}catch(_e){}}else showToast('Поділитися не підтримується цим браузером');};document.getElementById('printDogovorPdfBtn').onclick=()=>printDogovorAsPdf({address,login,password,contractNumber});}});
}

function printDogovorAsPdf({address,login,password,contractNumber}){
  const scheduleHtml=escapeHtml(LNET_CONTACTS.schedule).replace(/\n/g,'<br>'),printHtml=`<!DOCTYPE html><html><head><meta charset="utf-8"><title>Договір LNET</title><style>body{font-family:Arial,Helvetica,sans-serif;color:#111;padding:28px}h1{font-size:19px;margin:0 0 4px}.date{font-size:12px;color:#555;margin-bottom:18px}.row{margin-bottom:12px}.label{font-weight:700;font-size:11.5px;color:#555;text-transform:uppercase}.value{font-size:15px;margin-top:2px}hr{border:none;border-top:1px solid #ccc;margin:16px 0}.footer{margin-top:26px;padding-top:14px;border-top:2px solid #111;font-size:12.5px;color:#333}.footer a{color:#0a5;word-break:break-all}.footer .big{font-weight:700;font-size:14px}</style></head><body><h1>LNET — Договір на підключення</h1><div class="date">${escapeHtml(formatUaDate(new Date()))}${contractNumber?' · № '+escapeHtml(contractNumber):''}</div><div class="row"><div class="label">Адреса підключення</div><div class="value">${escapeHtml(address)}</div></div><div class="row"><div class="label">Логін</div><div class="value">${escapeHtml(login)}</div></div><div class="row"><div class="label">Пароль</div><div class="value">${escapeHtml(password)}</div></div><div class="row"><div class="label">Особистий рахунок</div><div class="value">${escapeHtml(login)}</div></div><hr><div class="row"><div class="label">Контакти</div><div class="value">${escapeHtml(LNET_CONTACTS.phone)}, ${escapeHtml(LNET_CONTACTS.viber)}</div></div><div class="row"><div class="label">Графік роботи</div><div class="value">${scheduleHtml}</div></div><div class="footer"><div class="big">Повний текст договору (публічна оферта)</div>Офіційна юридична копія договору та всі документи — на сайті LNET:<br><a href="https://lnet.com.ua/dokumenti/">https://lnet.com.ua/dokumenti/</a></div></body></html>`;
  const iframe=document.createElement('iframe');iframe.style.cssText='position:fixed; right:0; bottom:0; width:0; height:0; border:0;';document.body.appendChild(iframe);const doc=iframe.contentWindow.document;doc.open();doc.write(printHtml);doc.close();iframe.onload=()=>{try{iframe.contentWindow.focus();iframe.contentWindow.print();}catch(_e){showToast('Не вдалося відкрити друк — спробуйте ще раз');}setTimeout(()=>iframe.remove(),1500);};
}

;