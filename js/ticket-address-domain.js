'use strict';

// Ticket address navigation and naryad workflows. Loaded after app.js.
// Dispatcher orders are free-form. Never borrow subscriber data from an old
// ticket, invent a street, or use the first of several different numbers.
// Only the pasted note and independently unambiguous fields are prefills.
function naryadPrefill(rawText, directorySettings={}){
  const masterNote=String(rawText??'');
  const result=masterNote?{masterNote}:{};
  const original=masterNote.normalize('NFC').replace(/[’‘ʼ]/g,"'").replace(/[–—‑]/g,'-').replace(/[\u00a0\u202f]/g,' ');
  // Ordinary, +380, +38 (0XX), legacy 80, spaces/dots/dashes. Do not
  // combine numbers across lines; mask matched spans before reading addresses.
  const phones=new Set();
  const phoneRe=/(?<![\d+])(?:(?:\+?3[ \t.-]*8|8)[ \t.-]*)?\(?[ \t]*0[ \t.-]*\d{2}[ \t]*\)?[ \t.-]*\d{3}[ \t.-]*\d{2}[ \t.-]*\d{2}(?!\d)/gu;
  const addressText=original.replace(phoneRe,(value,offset)=>{
    const preceding=original.slice(Math.max(0,offset-70),offset);
    const accountLabel=/(?:^|[^\p{L}])(?:л\.?[ \t]*с\.?|о\.?[ \t]*р\.?|(?:лицевой|особовий)[ \t]+(?:сч[её]т|рахунок)|(?:номер[ \t]+)?догов[оі]р(?:а|у)?|id|акаунт|лог[іи]н)[ \t:№#=.-]*$/iu;
    if(!accountLabel.test(preceding)) phones.add(phoneDigitsToMask(value));
    return '#'.repeat(value.length);
  });
  if(phones.size===1)result.phone=[...phones][0];
  // Use only active directory labels and explicit aliases. When an older
  // installation has no identity book, use its local city/street lists.
  const fold=s=>String(s??'').normalize('NFC').trim().toLocaleLowerCase('uk').replace(/[’‘ʼ]/g,"'").replace(/[–—‑]/g,'-').replace(/\s+/g,' ');
  const escapeReg=s=>s.replace(/[.*+?^\${}()|[\]\\]/g,'\\$&');
  let cities,streetsFor;
  let book=null;
  if(directorySettings.addressBook&&typeof MTAddressBook!=='undefined'){
    try{book=MTAddressBook.validate(directorySettings.addressBook);}catch(_){}
  }
  if(book){
    cities=book.cities.filter(c=>c.active);
    streetsFor=city=>book.streets.filter(s=>s.active&&s.cityId===city.id);
  }else{
    const labels=[...(Array.isArray(directorySettings.cities)?directorySettings.cities:[]),...Object.keys(directorySettings.streets||{})];
    const rows=values=>[...new Map(values.filter(v=>typeof v==='string'&&v.trim()).map(v=>[fold(v),{id:fold(v),name:v.trim(),aliases:[]}])).values()];
    cities=rows(labels);
    streetsFor=city=>rows(Object.entries(directorySettings.streets||{}).filter(([name])=>fold(name)===city.id).flatMap(([,values])=>Array.isArray(values)?values:[]));
  }
  const streetName=s=>fold(s).replace(/^(?:(?:вул(?:иця)?|ул(?:ица)?|просп(?:ект)?|пр[-.]?т|пров(?:улок)?|пер(?:еулок)?|бульв(?:ар)?|бул|шосе|шоссе|пл(?:оща|ощадь)?)[.\s]+)+/u,'');
  // Find full labels, not fuzzy/surname-only matches. A contained shorter
  // label (e.g. «Миколаївка» inside «Миколаївка 1») loses to its full label;
  // distinct matches or aliases of different identities are ambiguous.
  const choose=(rows,label)=>{
    const hits=[];
    for(const row of rows){
      for(const name of new Set([row.name,...(row.aliases||[])].map(label))){
        if(!name)continue;
        const expr=new RegExp('(?<![\\p{L}\\p{N}])'+escapeReg(name).replace(/ +/g,'[ \\t]+')+'(?![\\p{L}\\p{N}])','giu');
        for(const m of addressText.matchAll(expr))hits.push({row,start:m.index,end:m.index+m[0].length});
      }
    }
    const longest=hits.filter(h=>!hits.some(x=>x.start<=h.start&&x.end>=h.end&&(x.start<h.start||x.end>h.end)));
    const ids=new Set(longest.map(h=>h.row.id));
    return ids.size===1?{row:longest[0].row,hits:longest}:null;
  };
  const city=choose(cities,fold);
  if(city){
    result.city=city.row.name;
    const street=choose(streetsFor(city.row),streetName);
    if(street){
      result.street=street.row.name;
      // A house next to the whole street label, or an explicit house field.
      // Keep slash numbers (2/14), suffix letters and separately marked flats.
      const housePattern='(\\d{1,4}(?:[\\p{L}]|[ \\t]+[А-ЯІЇЄҐA-Z](?![\\p{L}\\p{N}]))?(?:[/-]\\d{1,4}[\\p{L}]?)?)(?![\\p{L}\\p{N}/-])';
      const houses=new Set();
      const normalizeHouse=s=>s.replace(/[ \t]/g,'').toLocaleUpperCase('uk');
      function addHouse(match,tail){
        // A separated lowercase letter may be a conjunction («12 а не 13»),
        // and an adjacent amount/unit is not a reliable house number.
        if(!match||/[ \t]\p{Ll}$/u.test(match[1])||/^[ \t]*(?:грн|метр(?:ів|ы|ов)?|м\b|uah)(?!\p{L})/iu.test(tail))return;
        houses.add(normalizeHouse(match[1]));
      }
      for(const hit of street.hits){
        const after=addressText.slice(hit.end);
        const match=after.match(new RegExp('^[ \\t,]*(?:(?:буд(?:инок)?|дом|д)\\.?[ \\t]*[:№]?[ \\t]*|№[ \\t]*)?'+housePattern,'iu'));
        addHouse(match,match?after.slice(match[0].length):'');
      }
      const explicitHouse=new RegExp('(?<![\\p{L}\\p{N}])(?:буд(?:инок)?|дом|д)\\.?[ \\t]*[:№]?[ \\t]*'+housePattern,'giu');
      for(const m of addressText.matchAll(explicitHouse))addHouse(m,addressText.slice(m.index+m[0].length));
      if(houses.size===1){
        result.house=[...houses][0];
        const flats=new Set();
        for(const m of addressText.matchAll(/(?<![\p{L}\p{N}])(?:кв(?:артира)?|апартаменти)\.?[ \t]*[:№]?[ \t]*(\d{1,4}[\p{L}]?)(?![\p{L}\p{N}\/-])/giu))flats.add(m[1].toLocaleUpperCase('uk'));
        if(flats.size===1)result.apartment=[...flats][0];
      }
    }
  }
  // A name is safe only when explicitly marked and bounded (not a fault
  // description or a surname that also happens to be a street).
  const names=new Set();
  for(const m of original.matchAll(/(?<![\p{L}])(?:ПІБ|ФИО|Ф\.І\.О\.?|ПІП|абонент|кл[іи]єнт|клиент)[ \t]*[:=][ \t]*([\p{L}][\p{L}'-]+(?:[ \t]+[\p{L}][\p{L}'-]+){1,2})(?=[ \t]*(?:$|[\n\r,;()]))/gimu)){
    names.add(m[1].replace(/[ \t]+/g,' ').trim());
  }
  if(names.size===1)result.clientName=[...names][0];
  return result;
}

function findNaryadMatches(rawText){
  const phoneKeys = extractPhoneCandidatesFromText(rawText);
  const naryadTokens = new Set(extractAddressTokens(rawText));
  // NEW: номер будинку типу "10 А" в тексті наряду розпадається на два
  // окремих слова ("10" і "а"), а в самій заявці зберігається як один
  // рядок — тому окремо будуємо "сирі" слова БЕЗ фільтра довжини (інакше
  // самотня літера "а" губиться) і додаємо ще й пари сусідніх слів, злиті
  // без пробілу, у порядку появи в тексті — щоб зловити обидва записи.
  const rawWords = String(rawText||'').toLowerCase().replace(/[.,№\/]/g,' ').split(/\s+/).filter(Boolean);
  const naryadHouseCandidates = new Set(rawWords);
  for(let i=0;i<rawWords.length-1;i++){ naryadHouseCandidates.add(rawWords[i]+rawWords[i+1]); }
  const results = [];
  tickets.forEach(t=>{
    const reasons = [];
    const tPhoneKey = normalizePhoneKey(t.phone);
    if(tPhoneKey && phoneKeys.includes(tPhoneKey)) reasons.push({label:'збіг за телефоном', strong:true});
    // NEW: збіг рахуємо лише за ВУЛИЦЕЮ + БУДИНКОМ, а не за містом/селом —
    // назва населеного пункту сама по собі нічого не каже (в одному селі можуть
    // бути десятки заявок на різних вулицях), тож раніше через неї спрацьовував
    // "можливий збіг" навіть для геть різних адрес в тому ж селі.
    const streetTokens = extractAddressTokens(t.street);
    const houseToken = t.house ? String(t.house).toLowerCase().replace(/\s+/g,'').trim() : '';
    // NEW: раніше вимагався збіг УСІХ слів вулиці — але диспетчери часто
    // скорочують багатослівні назви (напр. "Тараса Шевченка" пишуть просто
    // "Шевченка"). Тепер достатньо збігу останнього слова — в українських
    // назвах саме воно зазвичай прізвище, і саме так їх найчастіше скорочують.
    const streetMatch = streetTokens.length>0 && naryadTokens.has(streetTokens[streetTokens.length-1]);
    const houseMatch = houseToken && naryadHouseCandidates.has(houseToken);
    if(streetMatch && houseMatch) reasons.push({label:'можливий збіг за адресою', strong:false});
    if(reasons.length) results.push({ticket:t, reasons});
  });
  // спочатку надійні (телефон), потім лише "можливі"; в межах групи — новіші вище
  results.sort((a,b)=>{
    const aStrong = a.reasons.some(r=>r.strong) ? 1 : 0;
    const bStrong = b.reasons.some(r=>r.strong) ? 1 : 0;
    if(aStrong !== bStrong) return bStrong - aStrong;
    return ticketSortKey(b.ticket) - ticketSortKey(a.ticket) || String(b.ticket.id).localeCompare(String(a.ticket.id)); // NEW: числовий ключ замість текстового порівняння дати — див. ticketSortKey
  });
  return results;
}

function closeModal(){ if(typeof mtModalCleanup==='function')mtModalCleanup();document.getElementById('modalRoot').innerHTML=''; }
// NEW: "🔍 Повна заявка" на картці профілю абонента (де показано лише
// стислий перелік робіт) — просто показує оригінальний повний текст заявки
// для читання, без переходу в режим редагування.
function showFullTicketText(id){
  const t = tickets.find(x=>String(x.id)===String(id));
  if(!t) return;
  openModal(`${t.type||'Заявка'} · ${t.date||''} ${t.time||''}`, `<div style="white-space:pre-wrap; font-size:14px; line-height:1.5;">${escapeHtml(t.content || '(немає тексту)')}</div>`, {onClose: captureCompassAddressReturn(),onBack:captureCompassAddressReturn()});
}

// NEW: "Перевірити наряд" — вставляєш сирий текст від диспетчера (як у Telegram),
// показує, чи вже була заявка по цьому телефону/адресі. Не блокує нічого і
// нічого не створює сама — це просто підказка перед тим, як заводити нову заявку.
// NEW: перехід на "профіль абонента" (адреса з картками), а не одразу в саму
// заявку — так і з результатів пошуку, і з перевірки наряду. Якщо в заявки
// взагалі нема структурованої адреси (місто+вулиця), навігатором туди не
// потрапити — тоді відкриваємо саму заявку як запасний варіант.
function openAddressForTicket(id){
  const t = tickets.find(x=>String(x.id)===String(id));
  if(!t) return;
  const city = (t.city||'').trim();
  const street = (t.street||'').trim();
  if(!city || !street){ closeModal(); editTicket(id); return; }
  const house = (t.house||'').trim() || '(без номера)';
  const apartment = ticketApartmentKey(t); // NEW: без цього фільтр на рівні 'tickets' не знаходив жодної заявки
  addrNavSearchQuery = '';
  addrNavState = {level:'tickets', city, street, house, apartment};
  renderAddressNav();
}
// NEW: черга "сирих" нарядів від диспетчера (окремо від "Перевірити наряд" —
// той інструмент для одноразової перевірки збігів, а це — список того, що
// диспетчер скинув, а ти ще не встиг доїхати й перетворити на заявку).
// Кожен наряд прив'язаний до конкретної дати виконання (не дати додавання!)
// — диспетчер каже "це на післязавтра", ти одразу ставиш післязавтра, і коли
// доходить той день — наряд сам там і чекає.
// Підпис кнопки під датою — кількість ще не виконаних нарядів САМЕ на дату,
// яка зараз переглядається в календарі заявок (оновлюється разом з нею).
// Ліміт захищає localStorage від нескінченного росту. Ми ніколи не викидаємо
// активний наряд заради нового: спершу прибираємо лише давно виконані записи,
// а коли всі 200 ще актуальні — чесно просимо завершити/видалити потрібний.
const NARYAD_QUEUE_MAX = 200;
const NARYAD_DONE_RETENTION_MS = 30*24*60*60*1000;
function naryadQueueFingerprint(text,date){
  return `${String(date||'').trim()}|${String(text||'').trim().replace(/\s+/g,' ').toLowerCase()}`;
}
function findPendingNaryadDuplicate(text,date,exceptId){
  const key=naryadQueueFingerprint(text,date);
  return naryadQueue.find(item=>item&&!item.done&&String(item.id)!==String(exceptId===undefined?'':exceptId)&&naryadQueueFingerprint(item.text,naryadItemDate(item,formatDate))===key)||null;
}
function pruneCompletedNaryads(now=Date.now()){
  const cutoff=now-NARYAD_DONE_RETENTION_MS,before=naryadQueue.length;
  // Legacy "done" records have no reliable completion timestamp: preserve them
  // until the master removes them deliberately instead of guessing their age.
  naryadQueue=naryadQueue.filter(item=>!(item&&item.done===true&&Number.isFinite(Number(item.completedAt))&&Number(item.completedAt)>0&&Number(item.completedAt)<=cutoff));
  return before-naryadQueue.length;
}
function activeNaryadCount(){
  return naryadQueue.filter(item=>item && !item.done).length;
}
function updateNaryadQueueBtn(){
  const btn = document.getElementById('naryadQueueBtn');
  if(!btn) return;
  const pending = naryadQueue.filter(n=>!n.done && naryadItemDate(n, formatDate)===currentTicketDate).length;
  btn.textContent = pending ? `📋 Наряди на цю дату (${pending})` : '📋 Наряди від диспетчера';
}

// These sheets keep their scroll area within the visual viewport while the keyboard is open.
function positionFieldSheet(){
  const overlay = document.querySelector('.naryad-editor-overlay, .naryad-queue-overlay, .naryad-result-overlay, .address-nav-search-overlay, .compass-directory-overlay, .tools-point-editor-modal, .home-passport-overlay, .node-detail-overlay, .node-move-overlay');
  if(!overlay) return;
  const viewport = window.visualViewport;
  const height = viewport?.height || window.innerHeight;
  overlay.style.setProperty('--field-sheet-top', Math.round(viewport?.offsetTop || 0)+'px');
  overlay.style.setProperty('--field-sheet-height', Math.floor(height)+'px');
  overlay.classList.toggle('field-sheet-short',height<=460);
}
globalThis.visualViewport?.addEventListener('resize', positionFieldSheet);
globalThis.visualViewport?.addEventListener('scroll', positionFieldSheet);
globalThis.addEventListener?.('resize', positionFieldSheet);

// Головний список — з навігацією по днях (як і на екрані "Заявки"), щоб
// можна було глянути наперед чи назад, не виходячи звідси.
function showNaryadQueue(date,all=false,scroll=0){
  if(pruneCompletedNaryads()) saveNaryadQueue();
  let viewDate = date || currentTicketDate;

  const bodyHtml = `
    <div class="row" style="gap:6px; align-items:center; margin-bottom:12px;">
      <button type="button" class="btn btn-icon" id="naryadQueuePrevDayBtn">‹</button>
      <div style="flex:1; text-align:center; font-weight:700;" id="naryadQueueDateLabel">${escapeHtml(viewDate)}</div>
      <button type="button" class="btn btn-icon" id="naryadQueueNextDayBtn">›</button>
    </div>
    <button type="button" class="btn btn-block" id="naryadQueueAddBtn">➕ Додати наряд</button>
    <button type="button" class="btn btn-block" style="margin-top:8px" id="naryadAllBtn"></button>
    <div id="naryadActiveCount" role="status" style="margin-top:8px"></div>
    <div id="naryadQueueListArea" style="margin-top:10px;"></div>`;
  openModal('Наряди від диспетчера', bodyHtml, {overlayClass:'naryad-queue-overlay',onOpen: (rootEl)=>{
    positionFieldSheet();
    const toggle=document.getElementById('naryadAllBtn');
    const list=document.getElementById('naryadQueueListArea');
    const refresh=()=>{
      const count=activeNaryadCount();
      const today=formatDate(new Date());
      const daily=naryadQueue.filter(n=>!n.done&&naryadItemDate(n,formatDate,today)===viewDate).length;
      document.getElementById('naryadActiveCount').textContent=all
        ? `Активних за всі дати: ${count} з ${NARYAD_QUEUE_MAX}`
        : `На ${viewDate} активних: ${daily}`;
      document.getElementById('naryadQueueDateLabel').textContent=all?'Усі активні':viewDate;
      toggle.textContent=all?'До списку на сьогодні':`Усі активні за всі дати (${count})`;
      for(const id of ['naryadQueuePrevDayBtn','naryadQueueNextDayBtn']){
        document.getElementById(id).disabled=all;
      }
      list.innerHTML=naryadQueueListHtml(naryadQueue,viewDate,tickets,formatDate,escapeHtml,all);
    };
    list.onLocalDayChanged=(prev,today)=>{
      if(viewDate===prev)viewDate=today;
      refresh();
    };
    toggle.addEventListener('click',()=>{
      all=!all;
      if(!all)viewDate=formatDate(new Date());
      refresh();
    });
    refresh();
    if(scroll)rootEl.scrollTop=scroll;
    document.getElementById('naryadQueuePrevDayBtn').addEventListener('click', ()=>{ viewDate = shiftDate(viewDate,-1); refresh(); });
    document.getElementById('naryadQueueNextDayBtn').addEventListener('click', ()=>{ viewDate = shiftDate(viewDate,1); refresh(); });
    // NEW: поле вводу — окрема "на весь екран" модалка (див. showAddNaryadModal
    // нижче), а не тісний textarea поруч зі списком
    document.getElementById('naryadQueueAddBtn').addEventListener('click', ()=> showAddNaryadModal(all?formatDate(new Date()):viewDate));
    rootEl.addEventListener('click', async e=>{
      const editTicketBtn = e.target.closest('.naryad-queue-edit-ticket-btn');
      if(editTicketBtn){
        // Наряд уже пов'язаний зі збереженою заявкою: відкриваємо саме її
        // стандартним шляхом editTicket, без створення другої форми чи нового ID.
        closeModal();
        editTicket(editTicketBtn.dataset.ticketId);
        return;
      }
      const editNaryadBtn = e.target.closest('.naryad-queue-edit-btn');
      if(editNaryadBtn){
        // Редагуємо саме вихідний наряд у черзі, не створюючи нового запису.
        showAddNaryadModal(viewDate, editNaryadBtn.dataset.id);
        return;
      }
      const doneBtn = e.target.closest('.naryad-queue-done-btn');
      if(doneBtn){
        const n = naryadQueue.find(x=>String(x.id)===doneBtn.dataset.id);
        if(n){
          if(n.done && activeNaryadCount()>=NARYAD_QUEUE_MAX){
            document.getElementById('naryadActiveCount').textContent='Ліміт активних нарядів вичерпано. Спочатку завершіть один із них.';
            return;
          }
          const previous={...n};
          if(n.done)delete n.completedDay;
          else n.completedDay=naryadItemDate(n,formatDate);
          n.done=!n.done;
          if(n.done)n.completedAt=Date.now();else delete n.completedAt;
          if(!saveNaryadQueue()){
            delete n.completedAt;
            delete n.completedDay;
            Object.assign(n,previous);
            document.getElementById('naryadActiveCount').textContent='Не вдалося зберегти статус. Перевірте вільне місце.';
            return;
          }
          refresh(); updateNaryadQueueBtn();
        }
        return;
      }
      const delBtn = e.target.closest('.naryad-queue-delete-btn');
      if(delBtn){
        if(!await openConfirmModal({title:'Прибрати наряд з черги?',message:'Наряд буде видалено з локальної черги. Це не впливає на вже створену заявку.',confirmLabel:'Прибрати',danger:true})) return showNaryadQueue(viewDate,all);
        const previous=naryadQueue;
        naryadQueue = naryadQueue.filter(x=>String(x.id)!==delBtn.dataset.id);
        const saved=saveNaryadQueue();
        if(!saved)naryadQueue=previous;
        showNaryadQueue(viewDate,all);
        if(!saved)document.getElementById('naryadActiveCount').textContent='Не вдалося видалити наряд.';
        updateNaryadQueueBtn();
        return;
      }
      const rescheduleBtn = e.target.closest('.naryad-queue-reschedule-btn');
      if(rescheduleBtn){ showRescheduleNaryadModal(rescheduleBtn.dataset.id); return; }
      const createBtn = e.target.closest('.naryad-queue-create-btn');
      if(createBtn){
        const n = naryadQueue.find(x=>String(x.id)===createBtn.dataset.id);
        if(!n) return;
        // Позначку "виконано" ставимо після збереження заявки, а не тут:
        // форму можна закрити без збереження, і тоді наряд має лишитися в черзі.
        if(n.pendingTicketId&&tickets.some(t=>t.id===n.pendingTicketId)){
          if(mtFinishOrder(n.id,n.pendingTicketId)){refresh();updateNaryadQueueBtn();}
          return;
        }
        if(n.pendingTicketId&&ticketsStorageDegraded){showToast('Дочекайтесь відновлення заявок');return;}
        const prefill = naryadPrefill(n.text, settings);
        const scroll=rootEl.scrollTop,origin=document.querySelector('.tab-btn.active')?.dataset.tab||'tickets';
        const restore=()=>showNaryadQueue(viewDate,all,scroll);
        showTicketTypePicker(type=>{
          startNewTicketFlow(type,prefill,null,n.id);
          const back=()=>{editReturnNodeState=null;switchTab(origin);restore();};
          editReturnNodeState=back;
          appNavigationPush('ticket-editor',back,{},leaveTicketEditorGuard);
          const cancel=document.getElementById('cancelEditBtn');
          cancel.textContent='⬅ Назад до нарядів';cancel.classList.remove('hidden');
        },restore);
      }
    });
  }});
}
// NEW: окрема модалка лише для вставки тексту наряду — поле вводу займає
// майже весь екран (замість тісного блоку поряд зі списком), плюс швидкий
// вибір дати виконання (Сьогодні/Завтра/Післязавтра або довільна дата).
function showAddNaryadModal(defaultDate, editingNaryadId){
  const editingNaryad = editingNaryadId
    ? naryadQueue.find(n=>String(n.id)===String(editingNaryadId))
    : null;
  if(editingNaryadId && !editingNaryad) return;
  const today = formatDate(new Date());
  const initialDate = editingNaryad ? naryadItemDate(editingNaryad, formatDate) : (defaultDate || today);
  const isEditing = !!editingNaryad;
  const bodyHtml = `
    <div class="naryad-editor-fields">
      <textarea id="addNaryadInput" class="naryad-editor-textarea" placeholder="Встав сюди текст наряду від диспетчера…">${escapeHtml(editingNaryad ? editingNaryad.text : '')}</textarea>
      <div class="row naryad-editor-dates" style="gap:6px; margin-top:10px;">
        <button type="button" class="btn btn-sm addNaryadDateBtn" data-date="${today}" style="flex:1;">Сьогодні</button>
        <button type="button" class="btn btn-sm addNaryadDateBtn" data-date="${shiftDate(today,1)}" style="flex:1;">Завтра</button>
        <button type="button" class="btn btn-sm addNaryadDateBtn" data-date="${shiftDate(today,2)}" style="flex:1;">Післязавтра</button>
      </div>
      <div class="field" style="margin-top:10px;">
        <label for="addNaryadDateInput">Дата виконання</label>
        <input type="date" id="addNaryadDateInput" value="${ddmmyyyyToIso(initialDate)}">
      </div>
    </div>
    <div id="naryadEditorError" role="alert" hidden style="flex:none;font-size:14px;font-weight:600;overflow:auto;max-height:22vh"></div>
    <button type="button" class="btn btn-block btn-accent" id="addNaryadSaveBtn">${isEditing ? '✅ Зберегти зміни' : '✅ Додати в чергу'}</button>`;
  openModal(isEditing ? 'Редагувати наряд' : 'Новий наряд', bodyHtml, {overlayClass:'naryad-editor-overlay',initialFocus:'#addNaryadInput',onClose: ()=> showNaryadQueue(initialDate), onOpen: ()=>{
    positionFieldSheet();
    document.querySelectorAll('.addNaryadDateBtn').forEach(btn=>{
      btn.addEventListener('click', ()=>{ document.getElementById('addNaryadDateInput').value = ddmmyyyyToIso(btn.dataset.date); });
    });
    document.getElementById('addNaryadSaveBtn').addEventListener('click', ()=>{
      const text = document.getElementById('addNaryadInput').value.trim();
      const errorBox=document.getElementById('naryadEditorError');
      const warn=message=>{errorBox.textContent=message;errorBox.hidden=false;};
      const storageError='Не збережено. Скопіюйте текст, перевірте вільне місце й повторіть спробу.';
      if(!text){ warn('Встав текст наряду'); return; }
      const selected=isoToDdmmyyyy(document.getElementById('addNaryadDateInput').value)||initialDate;
      const chosenDate=naryadItemDate({date:selected},formatDate);
      if(editingNaryad){
        const duplicate=findPendingNaryadDuplicate(text,chosenDate,editingNaryad.id);
        if(duplicate){ warn('Такий активний наряд уже є в черзі'); return; }
        // Зберігаємо той самий об'єкт: ID, createdAt, done і ticketId не
        // змінюються. Оновлюються лише поля, доступні у формі створення.
        const previous={...editingNaryad};
        editingNaryad.text = text;
        if(selected!==initialDate)editingNaryad.date=selected;
        if(!saveNaryadQueue()){
          delete editingNaryad.date;
          Object.assign(editingNaryad,previous);
          warn(storageError);
          return;
        }
        updateNaryadQueueBtn();
        showToast('Наряд оновлено');
        showNaryadQueue(chosenDate);
        return;
      }
      const pruned=pruneCompletedNaryads();
      if(pruned)saveNaryadQueue();
      if(findPendingNaryadDuplicate(text,chosenDate)){
        showToast('Такий активний наряд уже є в черзі');
        showNaryadQueue(chosenDate);
        return;
      }
      if(activeNaryadCount()>=NARYAD_QUEUE_MAX){
        warn(`Уже є ${NARYAD_QUEUE_MAX} активних нарядів за всі дати. Скопіюйте текст і завершіть один з попередніх нарядів.`);
        return;
      }
      const now = new Date();
      const beforeAdd=naryadQueue;
      naryadQueue=beforeAdd.concat({id: `${Date.now()}_${Math.random().toString(36).slice(2,8)}`, text, date: selected, createdAt: `${formatDate(now)} ${formatTime(now)}`, done: false});
      if(!saveNaryadQueue()){
        naryadQueue=beforeAdd;
        warn(storageError);
        return;
      }
      updateNaryadQueueBtn();
      // NEW: одразу перевіряємо, чи це вже знайомий абонент (за телефоном
      // чи адресою з тексту наряду) — наряд у будь-якому разі вже додано,
      // це лише підказка з можливістю одразу перейти в профіль і глянути
      // попередні заявки, перш ніж їхати на об'єкт.
      try{
        const matches = findNaryadMatches(text);
        if(matches.length){ showNaryadMatchResultsModal(matches, chosenDate); return; }
      }catch(_){
        showNaryadQueue(chosenDate);
        document.getElementById('naryadActiveCount').textContent='Наряд додано. Перевірити збіги не вдалося.';
        return;
      }
      showNaryadQueue(chosenDate);
    });
  }});
}
// NEW: результат перевірки збігів одразу після додавання наряду — той самий
// вигляд карток, що й у "Перевірити наряд", з кнопкою переходу в профіль
// абонента для перегляду попередніх заявок.
function showNaryadMatchResultsModal(matches, continueDate){
  const bodyHtml = `
    <div style="font-size:12.5px; color:var(--text-faint); margin-bottom:10px;">Наряд уже додано в чергу. Знайдено схожі заявки — можливо, це той самий абонент:</div>
    <div>${naryadMatchesHtml(matches, escapeHtml)}</div>
    <button type="button" class="btn btn-block" id="naryadMatchContinueBtn" style="margin-top:10px;">➡️ До черги нарядів</button>`;
  openModal('⚠️ Знайдено збіг', bodyHtml, {overlayClass:'naryad-result-overlay',onClose: ()=> showNaryadQueue(continueDate), onOpen: (rootEl)=>{
    positionFieldSheet();
    document.getElementById('naryadMatchContinueBtn').addEventListener('click', ()=> showNaryadQueue(continueDate));
    rootEl.addEventListener('click', e=>{
      const btn = e.target.closest('.open-address-btn');
      if(btn) openAddressForTicket(btn.dataset.id);
    });
  }});
}
// NEW: "🔁 Перенести" на нарядi — абонент попросив на інший день, тож
// потрібно швидко перекласти цей самий наряд на нову дату, не видаляючи й
// не створюючи заново.
function showRescheduleNaryadModal(id){
  const n = naryadQueue.find(x=>String(x.id)===String(id));
  if(!n) return;
  const today = formatDate(new Date());
  const curDate = naryadItemDate(n, formatDate);
  const preview = n.text.length>200 ? n.text.slice(0,200)+'…' : n.text;
  const bodyHtml = `
    <div style="font-size:13px; color:var(--text-dim); margin-bottom:10px; white-space:pre-wrap;">${escapeHtml(preview)}</div>
    <div style="font-size:12.5px; color:var(--text-faint); margin-bottom:10px;">Зараз стоїть на: ${escapeHtml(curDate)}</div>
    <div class="row" style="gap:6px;">
      <button type="button" class="btn btn-sm rescheduleNaryadDateBtn" data-date="${today}" style="flex:1;">Сьогодні</button>
      <button type="button" class="btn btn-sm rescheduleNaryadDateBtn" data-date="${shiftDate(today,1)}" style="flex:1;">Завтра</button>
      <button type="button" class="btn btn-sm rescheduleNaryadDateBtn" data-date="${shiftDate(today,7)}" style="flex:1;">+ Тиждень</button>
    </div>
    <div class="field" style="margin-top:10px;">
      <label>Або оберіть дату</label>
      <input type="date" id="rescheduleNaryadDateInput" value="${ddmmyyyyToIso(curDate)}">
    </div>
    <button type="button" class="btn btn-block btn-accent" id="rescheduleNaryadSaveBtn" style="margin-top:12px;">✅ Перенести</button>`;
  openModal('Перенести наряд', bodyHtml, {overlayClass:'naryad-result-overlay',onClose: ()=> showNaryadQueue(curDate), onOpen: ()=>{
    positionFieldSheet();
    document.querySelectorAll('.rescheduleNaryadDateBtn').forEach(btn=>{
      btn.addEventListener('click', ()=>{ document.getElementById('rescheduleNaryadDateInput').value = ddmmyyyyToIso(btn.dataset.date); });
    });
    document.getElementById('rescheduleNaryadSaveBtn').addEventListener('click', ()=>{
      const newDate = isoToDdmmyyyy(document.getElementById('rescheduleNaryadDateInput').value);
      if(!newDate){ showToast('Оберіть дату'); return; }
      const target=naryadItemDate({date:newDate},formatDate);
      if(!n.done && findPendingNaryadDuplicate(n.text,target,n.id)){
        showNaryadQueue(target);
        document.getElementById('naryadActiveCount').textContent='Там уже є такий наряд. Дату не змінено.';
        return;
      }
      const previous={...n};
      n.date = newDate;
      if(n.done)n.completedDay=newDate;
      if(!saveNaryadQueue()){
        delete n.date;
        delete n.completedDay;
        Object.assign(n,previous);
        showNaryadQueue(curDate);
        document.getElementById('naryadActiveCount').textContent='Не вдалося зберегти нову дату.';
        return;
      }
      updateNaryadQueueBtn();
      showNaryadQueue(naryadItemDate(n,formatDate));
    });
  }});
}


function showNaryadChecker(){
  const bodyHtml = `
    <textarea id="naryadInput" placeholder="Встав сюди текст наряду від диспетчера…" style="min-height:90px;"></textarea>
    <button type="button" class="btn btn-block" id="naryadCheckBtn" style="margin-top:8px;">🔎 Перевірити</button>
    <div style="font-size:11.5px; color:var(--text-faint); margin-top:6px;">Збіг за телефоном — надійний. Збіг за адресою — лише підказка: за одним будинком можуть жити різні абоненти.</div>
    <div id="naryadResults" style="margin-top:14px;"></div>
    <div style="font-size:11.5px; color:var(--text-faint); margin:14px 0 6px;">Якщо збігів немає — це нова заявка:</div>
    <div class="row" style="gap:8px;">
      <button type="button" class="btn btn-block" id="naryadNewConnectBtn" style="flex:1;">🔌 Підключення</button>
      <button type="button" class="btn btn-block" id="naryadNewRepairBtn" style="flex:1;">🛠️ Ремонт</button>
    </div>
    <button type="button" class="btn btn-block" id="naryadBackBtn" style="margin-top:8px;">⬅ Назад до пошуку</button>`;
  openModal('Перевірити наряд', bodyHtml, {overlayClass:'naryad-result-overlay',onClose: renderAddressNav, onOpen: (rootEl)=>{
    positionFieldSheet();
    const runCheck = ()=>{
      const text = document.getElementById('naryadInput').value.trim();
      const resultsEl = document.getElementById('naryadResults');
      if(!text){ resultsEl.innerHTML = ''; return; }
      resultsEl.innerHTML = naryadMatchesHtml(findNaryadMatches(text), escapeHtml);
    };
    document.getElementById('naryadCheckBtn').addEventListener('click', runCheck);
    rootEl.addEventListener('click', e=>{
      const btn = e.target.closest('.open-address-btn');
      if(btn){ openAddressForTicket(btn.dataset.id); }
    });
    // Same conservative offline prefill as the queue. The entire pasted order
    // is private masterNote, never a public dispatcher note.
    const startFromNaryad = type=>{
      const rawText = document.getElementById('naryadInput').value.trim();
      startNewTicketFlow(type,naryadPrefill(rawText,settings),{...addrNavState});
    };
    document.getElementById('naryadNewConnectBtn').addEventListener('click', ()=> startFromNaryad('Підключення'));
    document.getElementById('naryadNewRepairBtn').addEventListener('click', ()=> startFromNaryad('Ремонт'));
    document.getElementById('naryadBackBtn').addEventListener('click', renderAddressNav);
  }});
}

/* ---------- Навігатор адрес: Місто → Вулиця → Будинок → Заявки ---------- */
// NEW: чотирирівневий пошук по факту заявок (а не по довіднику settings.cities/streets,
// щоб туди потрапляло геть усе, включно з тим, що було записано до автопрописки).
// Заявки, відновлені з хмари (cloudImported), потрапляють сюди лише якщо для них
// вручну дозаповнили місто й вулицю (поля city/street/house видно й редагуються
// навіть у "сирому" режимі) — критерій саме заповненість полів, а не сам прапорець.
let addrNavState = {level:'city', city:null, street:null, house:null, apartment:null};
let addrNavSearchQuery = '';
// NEW: якщо заявку відкрили на редагування з профілю абонента (навігатор
// адрес) — запам'ятовуємо, куди повернутись після скасування/збереження,
// замість того, щоб завжди приземлятись на звичайний список "Заявки".
let editReturnAddrState = null,editReturnNodeState=null;
function captureCompassAddressReturn(){
  const state={...addrNavState},query=addrNavSearchQuery,scroll=document.getElementById('addrNavResultsArea')?.scrollTop||0,tab=document.querySelector('[data-abonent-tab][aria-selected=true]')?.dataset.abonentTab,panelScroll=document.querySelector('[data-abonent-panel]:not([hidden])')?.scrollTop||0;
  return ()=>{addrNavState={...state};addrNavSearchQuery=query;renderAddressNav();if(tab)document.querySelector('[data-abonent-tab="'+tab+'"]')?.click();requestAnimationFrame(()=>{const root=document.getElementById('addrNavResultsArea');if(root)root.scrollTop=scroll;const panel=document.querySelector('[data-abonent-panel]:not([hidden])');if(panel)panel.scrollTop=panelScroll;});};
}
function pushAddressNavigation(){
  const state={addrNavState:{...addrNavState},query:addrNavSearchQuery,scrollTop:document.getElementById('addrNavResultsArea')?.scrollTop||0};
  appNavigationPush('address-level',saved=>{addrNavState={...saved.addrNavState};addrNavSearchQuery=saved.query||'';renderAddressNav();requestAnimationFrame(()=>{const root=document.getElementById('addrNavResultsArea');if(root)root.scrollTop=Number(saved.scrollTop)||0;});},state);
}
function returnAfterTicketEdit(){
  if(editReturnNodeState){const back=editReturnNodeState;editReturnNodeState=null;editReturnAddrState=null;back();return;}
  switchTab('tickets');
  if(editReturnAddrState){
    addrNavState = editReturnAddrState;
    editReturnAddrState = null;
    renderAddressNav();
  }
}

// NEW: маленький пікер типу заявки — використовується і на головній кнопці
// "+ Заявка", і на кнопці створення заявки в профілі абонента, і на кнопці
// створення заявки прямо з екрана пошуку навігатора адрес.
// General voice tickets intentionally dormant after field trials (2026-12-25).
// This test-only switch preserves isolated regressions; normal sessions never
// expose the button. Legacy voice drafts still load the parser.
function mtTicketVoiceEntryEnabled(){
  try{return sessionStorage.getItem('mtTicketVoiceDevTest')==='1';}catch{return false;}
}
let mtTicketVoiceLoad;
function mtLoadTicketVoice(){
  if(globalThis.MTTicketVoice)return Promise.resolve(globalThis.MTTicketVoice);
  if(mtTicketVoiceLoad)return mtTicketVoiceLoad;
  mtTicketVoiceLoad=new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    script.src='js/ticket-voice.js?runtime='+encodeURIComponent(globalThis.MTAppRuntimeRevision||'');
    script.onload=()=>globalThis.MTTicketVoice?resolve(globalThis.MTTicketVoice):reject(new Error('Voice module unavailable'));
    script.onerror=()=>{script.remove();reject(new Error('Voice module unavailable'));};
    document.head.appendChild(script);
  }).catch(e=>{mtTicketVoiceLoad=null;throw e;});
  return mtTicketVoiceLoad;
}
function showTicketTypePicker(onPick, onCancel, {voice=false}={}){
  openModal('Оберіть тип заявки', `
    <div style="display:flex; flex-direction:column; gap:10px;">
      <button type="button" class="btn btn-block ticket-type-pick-btn" data-type="Підключення">🔌 Підключення</button>
      <button type="button" class="btn btn-block ticket-type-pick-btn" data-type="Ремонт">🛠️ Ремонт</button>
      <button type="button" class="btn btn-block ticket-type-pick-btn" data-type="Інше">📋 Інше</button>
      ${voice ? '<button type="button" class="btn btn-block ticket-type-pick-btn" data-type="Масова аварія">🚨 Масова аварія</button>' : ''}
      ${voice && mtTicketVoiceEntryEnabled() ? '<button type="button" class="btn btn-block ticket-voice-launch" id="voiceTicketFab">🎙 Надиктувати заявку</button>' : ''}
    </div>`, {onClose: onCancel || closeModal, onOpen: (rootEl)=>{
    const voiceButton=rootEl.querySelector('#voiceTicketFab');
    voiceButton?.addEventListener('click',async()=>{
      voiceButton.disabled=true;
      try{
        const voice=await mtLoadTicketVoice();
        if(!voiceButton.isConnected)return;
        closeModal();voice.open();
      }catch{if(voiceButton.isConnected)showToast('Диктування недоступне. Ручна заявка працює як звичайно.');}
      finally{voiceButton.disabled=false;}
    });
    rootEl.querySelectorAll('.ticket-type-pick-btn').forEach(btn=>{
      btn.addEventListener('click', ()=>{ closeModal(); onPick(btn.dataset.type); });
    });
  }});
}

// NEW: відкриває порожню форму заявки з уже обраним типом і (за наявності)
// підставленими даними абонента з профілю. Якщо передано returnState —
// запам'ятовуємо, куди повернутись (як і при редагуванні з профілю), і
// показуємо кнопку "Назад" замість "Скасувати редагування", бо це нова
// заявка, а не редагування наявної.
function startNewTicketFlow(type, prefill, returnState, naryadIdToComplete){
  editReturnNodeState=null;editReturnAddrState=null;
  closeModal(); // на випадок, якщо запуск стався з модалки пошуку/профілю
  const seeded=prefill||{};
  if(type!=='Масова аварія'&&!seeded.nodeWorkPointId&&!seeded.geoLink&&seeded.geoLat==null){
    const geo=mtHomeGeoPrefill(seeded);if(geo)prefill={...seeded,...geo};
  }
  resetCalcForm(formatDate(new Date()), type==='Масова аварія'?{type:'Інше',massIncident:MTTicketIncident.empty(),masterNote:prefill?.masterNote||''}:Object.assign({type}, prefill||{}));
  naryadPendingCompletionId = naryadIdToComplete || null;
  if(returnState){
    editReturnAddrState = {...returnState};
    const cancelBtn = document.getElementById('cancelEditBtn');
    cancelBtn.textContent = '⬅ Назад до пошуку';
    cancelBtn.classList.remove('hidden');
  }
  switchTab('calculator');
}

// NEW: один будинок може мати кілька квартир з РІЗНИМИ абонентами — тому
// "профіль" будується не просто на рівні будинку, а на рівні будинок+квартира.
// Якщо квартира не вказана, всі такі заявки потрапляють в один спільний
// "профіль" (приватний будинок без поділу на квартири).

function openAddressNavigator(){
  addrNavState = {level:'city', city:null, street:null, house:null, apartment:null};
  addrNavSearchQuery = ''; // NEW
  renderAddressNav();
}


function compassTabsHtml(active){
  return '<div class="compass-tabs" role="tablist" aria-label="Компас">'+[['addresses','Адреси'],['houses','Будинки'],['nodes','Вузли']].map(([id,label])=>`<button type="button" class="btn ${active===id?'btn-accent':''}" role="tab" aria-selected="${active===id}" data-compass-tab="${id}">${label}</button>`).join('')+'</div>';
}
function bindCompassTabs(body){
  body.querySelectorAll('[data-compass-tab]').forEach(button=>button.onclick=()=>{
    if(button.getAttribute('aria-selected')==='true')return;
    const tab=button.dataset.compassTab;
    if(tab==='addresses')openAddressNavigator();
    else if(tab==='houses')openHomeDirectory('',true);
    else if(tab==='nodes')openCompassNodes();
  });
}
function openCompassNodes(query='',scrollTop=0){
  openModal('Вузли',compassTabsHtml('nodes')+`<div class="row compass-search"><input id="compassNodesSearch" type="search" aria-label="Пошук вузла" placeholder="Назва, місто, вулиця, номер" autocomplete="off" value="${escapeHtml(query)}"><button type="button" class="btn btn-icon" id="compassClearNodes" aria-label="Очистити пошук">✕</button></div><button type="button" class="btn btn-accent btn-block" id="compassNewNode">＋ Додати вузол</button><div id="compassNodeRows"></div>`,{overlayClass: 'compass-directory-overlay',onOpen:body=>{
    positionFieldSheet();bindCompassTabs(body);
    const input=body.querySelector('#compassNodesSearch'),root=body.querySelector('#compassNodeRows'),captureBack=()=>{const query=input.value,scroll=root.scrollTop;return ()=>openCompassNodes(query,scroll);};
    const search=MTToolsCore.nodeSearch(toolsNetworkPoints);
    const row=point=>`<button type="button" class="btn btn-block home-directory-row compass-node-row" data-point-id="${escapeHtml(point.id)}"><span><strong>📡 ${escapeHtml(point.name||'Вузол')}</strong><small>${escapeHtml(MTToolsCore.networkPointAddress(point)||point.note||'')}</small></span><span>›</span></button>`;
    let generation=0;
    root.onclick=event=>{
      const button=event.target.closest('[data-point-id]');
      if(button&&root.contains(button))toolsShowNetworkPoint(button.dataset.pointId,captureBack());
    };
    const render=()=>{
      const list=search(input.value),current=++generation,top=scrollTop||root.scrollTop;
      scrollTop=0;
      root.innerHTML=list.length?'':'<div class="empty-state">Вузлів не знайдено</div>';
      function append(start){
        if(current!==generation||(start&&root.isConnected===false))return;
        root.insertAdjacentHTML('beforeend',list.slice(start,start+100).map(row).join(''));
        if(!start)root.scrollTop=top;
        if(start+100<list.length)requestAnimationFrame(()=>append(start+100));
      }
      // Restore deep scroll synchronously on Back.
      if(top){root.insertAdjacentHTML('beforeend',list.map(row).join(''));root.scrollTop=top;}
      else if(list.length)append(0);
    };
    input.oninput=render;body.querySelector('#compassClearNodes').onclick=()=>{input.value='';render();input.focus();};body.querySelector('#compassNewNode').onclick=()=>toolsOpenNetworkPointEditor('',{type:'Вузол'},{returnTo:captureBack()});render();
  }});
}
function renderAddressNav(){
  const isProfile = addrNavState.level==='tickets';
  const title = isProfile ? 'Абонент' : addrNavTitle();
  const searchLabel = {
    city:'Пошук населеного пункту',
    street:'Пошук вулиці',
    house:'Пошук будинку',
    profiles:'Пошук квартири'
  }[addrNavState.level];
  const nestedProfile=isProfile&&['address-house-passport','address-node-subscriber'].includes(appNavigationPeek()?.key);
  const backButton = !nestedProfile&&(!toolsMapReturnContext||['address-house-passport','address-node-subscriber'].includes(appNavigationPeek()?.key))&&appNavigationCanGoBack()?appBackButtonHtml():'';
  const checkerButton = '<button type="button" class="btn btn-block" id="openNaryadCheckerBtn">📋 Перевірити наряд</button>';
  const topHtml = `
    ${addrNavState.level==='city'?compassTabsHtml('addresses'):''}
    ${searchLabel ? `<div class="row address-nav-search">
      <input type="search" role="searchbox" name="mt-internal-profile-search" inputmode="search" id="addrNavSearchInput" placeholder="${searchLabel}" aria-label="${searchLabel}" value="${escapeHtml(addrNavSearchQuery)}" autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck="false">
      <button type="button" class="btn btn-icon" id="addrNavClearSearchBtn" title="Очистити пошук">✕</button>
    </div>
    <div class="row address-nav-actions">${backButton}${checkerButton}</div>` : isProfile ? `<div class="row abonent-nav-actions">${backButton}${checkerButton}</div>` : `${backButton}<div style="margin-bottom:12px;">${checkerButton}</div>`}
    <div id="addrNavResultsArea">${addrNavResultsAreaHtml()}</div>`;
  openModal(title, topHtml, {
    overlayClass:searchLabel?'address-nav-search-overlay':isProfile?'abonent-profile-overlay':'',onBack:nestedProfile?()=>appNavigationBack():null,
    onClose:()=>{if(['address-house-passport','address-node-subscriber'].includes(appNavigationPeek()?.key)){appNavigationBack();return;}appNavigationDropPrefix('address-');appNavigationDrop('map-profile');if(typeof toolsClearMapReturnContext==='function')toolsClearMapReturnContext();closeModal();},
    onOpen:rootEl=>{if(searchLabel){rootEl.closest('.modal-overlay').classList.add('compass-directory-overlay');positionFieldSheet();}bindCompassTabs(rootEl);attachAddressNavHandlers(rootEl);}
  });
}

// Local, private house notes. Do not write tickets, dispatcher reports or AI payloads.
function openHomeDirectory(query='',fromCompass=false,scope={},previous=null,scrollTop=0){
  const index=mtDirectoryNavigation();
  const city=index.find(item=>item.cityKey===scope.cityKey);
  const street=index.find(item=>item.cityKey===scope.cityKey&&item.streetKey===scope.streetKey);
  const scoped=index.filter(item=>(!city||item.cityKey===city.cityKey)&&(!street||item.streetKey===street.streetKey));
  const searchLabel=street?'Пошук будинку':city?'Пошук вулиці':'Пошук населеного пункту';
  const title=street?city.cityLabel+', '+street.streetLabel:city?city.cityLabel:'Будинки';
  const back=previous||(street?()=>openHomeDirectory('',fromCompass,{cityKey:city.cityKey}):city?()=>openHomeDirectory('',fromCompass):null);
  const path=city?`<div class="home-directory-crumbs"><button type="button" class="btn btn-sm" data-house-scope="all">Усі міста</button><button type="button" class="btn btn-sm" data-house-scope="city">${escapeHtml(city.cityLabel)}</button>${street?`<span>${escapeHtml(street.streetLabel)}</span>`:''}</div>`:'';
  openModal(title,(fromCompass?compassTabsHtml('houses'):'')+`<div class="row compass-search"><input id="homeDirectorySearch" type="search" autocomplete="off" placeholder="${searchLabel}" aria-label="${searchLabel}" value="${escapeHtml(query)}"><button type="button" class="btn btn-icon" id="homeDirectoryClear" aria-label="Очистити пошук">✕</button></div>${path}<div id="homeDirectoryRows"></div>`,{
    overlayClass:'compass-directory-overlay',onBack:back,
    onOpen:body=>{
      positionFieldSheet();bindCompassTabs(body);
      const input=body.querySelector('#homeDirectorySearch'),root=body.querySelector('#homeDirectoryRows');
      const captureReturn=()=>{const query=input.value,scroll=root.scrollTop;return Object.assign(()=>openHomeDirectory(query,fromCompass,scope,previous,scroll),{parent:previous,scope});};
      const render=()=>{
        const q=addrHistoryKey(input.value);
        if(street){
          const visible=scoped.filter(item=>addrHistoryKey(item.address.house).includes(q));
          root.innerHTML=`<small class="home-passport-hint">Будинків: ${visible.length}</small>`+visible.map(item=>`<button type="button" class="btn btn-block home-directory-row" data-address="${escapeHtml(JSON.stringify(item.address))}"><span><strong>🏢 буд. ${escapeHtml(item.address.house)}</strong><small>Квартир за заявками: ${item.apartments.length} · ${item.saved?'Є паспорт':'Без паспорта'}</small></span><span>›</span></button>`).join('');
          root.querySelectorAll('[data-address]').forEach(button=>button.onclick=()=>openHomePassport(JSON.parse(button.dataset.address),false,captureReturn()));
          if(!visible.length)root.innerHTML+='<div class="empty-state">Будинків не знайдено</div>';
        }else{
          const groups=new Map(),key=city?'streetKey':'cityKey',name=city?'streetLabel':'cityLabel';
          for(const item of scoped){if(!groups.has(item[key]))groups.set(item[key],{name:item[name],count:0,aliases:new Set()});const group=groups.get(item[key]);group.count++;group.aliases.add(city?item.address.street:item.address.city);}
          const visible=[...groups.entries()].filter(([,group])=>[group.name,...group.aliases].some(label=>addrHistoryKey(label).includes(q)));
          root.innerHTML=visible.map(([id,group])=>`<button type="button" class="btn btn-block home-directory-group home-directory-row" data-house-group="${escapeHtml(id)}"><span><strong>${city?'🛣️':'🏙️'} ${escapeHtml(group.name)}</strong><small>Будинків: ${group.count}</small></span><span>›</span></button>`).join('')||'<div class="empty-state">Нічого не знайдено</div>';
          root.querySelectorAll('[data-house-group]').forEach(button=>button.onclick=()=>openHomeDirectory('',fromCompass,city?{cityKey:city.cityKey,streetKey:button.dataset.houseGroup}:{cityKey:button.dataset.houseGroup},captureReturn()));
        }
      };
      const restoreAncestor=level=>{
        for(let prior=previous;prior?.scope;prior=prior.parent){
          if(level==='city'?prior.scope.cityKey===city.cityKey&&!prior.scope.streetKey:!prior.scope.cityKey)return prior();
        }
        if(level==='city'&&!street)return;
        openHomeDirectory('',fromCompass,level==='city'?{cityKey:city.cityKey}:{});
      };
      body.querySelectorAll('[data-house-scope]').forEach(button=>button.onclick=()=>restoreAncestor(button.dataset.houseScope));
      input.oninput=()=>{root.scrollTop=0;render();};body.querySelector('#homeDirectoryClear').onclick=()=>{input.value='';root.scrollTop=0;render();input.focus();};render();root.scrollTop=scrollTop;
    }
  });
}

function openHomePassport(address,edit=false,returnTo=renderAddressNav,activeTab='data',apartmentScroll=0){
  const valid=mtHomePassportAddress(address);
  if(!valid)return;
  let rows,match,house;
  try{
    const view=mtDirectoryView();
    if(view.invalid)throw Error('INVALID_HOME_PASSPORTS');
    house=view.houses.get(view.identity(valid));
    if(!house)return;
    // Editors own their rows even when the directory is reused.
    rows=mtHomePassportRows(settings.homePassports);
    match=view.lookup(valid);
    if(match.ambiguous)throw Error('AMBIGUOUS');
  }catch(_e){showToast('Не вдалося відкрити паспорт. Дані не змінено.');return;}
  const row=match.row;
  const photoKeys=row?.photoKeys||[];
  let picker=null,saving=false,removedPhotos=new Set();
  const form=edit;

  const header=`<div class="home-passport-address"><strong>🏢 ${escapeHtml([valid.city,valid.street,valid.house].join(', '))}</strong><small>Спільні дані для всіх квартир багатоквартирного будинку.</small></div>`;
  const content=form?
    `<div class="field"><label for="homePassport-geo">📍 Геолокація будинку</label><input id="homePassport-geo" type="text" autocomplete="off" placeholder="Координати або посилання" value="${row?.geoLat!=null?escapeHtml(row.geoLat+', '+row.geoLng):''}">
      <div class="home-passport-actions"><button type="button" class="btn" id="homePassportGps">🎯 Моє місце</button><button type="button" class="btn" id="homePassportPick">🗺️ Вказати на карті</button></div>
      <div id="homePassportPickerPanel" class="hidden tools-map-picker-panel"><div id="homePassportMapStatus" class="tools-map-status hidden"></div><div class="home-passport-actions"><button type="button" class="btn btn-accent" id="homePassportUsePoint">Використати точку</button><button type="button" class="btn" id="homePassportCancelPoint">Закрити карту</button></div><div id="homePassportPickerMap" class="tools-map tools-map-picker" aria-label="Карта будинку"></div></div></div>
      <div class="field"><label>📷 Фото будинку (до 6)</label><div id="homePassportExistingPhotos" class="tools-point-existing-photos">${photoKeys.map((key,i)=>`<div class="tools-point-existing-photo"><img data-house-photo-key="${escapeHtml(key)}" alt="Фото ${i+1}"><button type="button" class="btn btn-sm" data-house-remove-photo="${escapeHtml(key)}">✕ Прибрати</button></div>`).join('')}</div><input type="file" id="homePassportPhotos" accept="image/*" multiple></div>
      ${MT_HOME_PASSPORT_FIELDS.map(([id,label,placeholder,max])=>`<div class="field"><label for="homePassport-${id}">${escapeHtml(label)}</label><textarea id="homePassport-${id}" rows="2" maxlength="${max}" placeholder="${escapeHtml(placeholder)}">${escapeHtml(row?.[id]||'')}</textarea></div>`).join('')}
      <small class="home-passport-hint">Лише для майстра. Не передається диспетчеру. Не записуйте паролі й секретні коди доступу.</small>
      <p role="alert" class="field-error" id="passportSaveError" hidden></p><div class="home-passport-actions"><button type="button" class="btn" data-modal-cancel>Скасувати</button><button type="button" class="btn btn-accent" id="saveHomePassport">Зберегти</button></div>`:
    `<div class="node-detail-tabs home-passport-tabs" role="tablist" aria-label="Паспорт будинку"><button type="button" class="btn" role="tab" data-passport-tab="data">Дані</button><button type="button" class="btn" role="tab" data-passport-tab="apartments">Квартири ${house?.apartments.length||0}</button><button type="button" class="btn" role="tab" data-passport-tab="photos">Фото ${photoKeys.length}</button></div><div class="home-passport-panels node-detail-panels"><section data-passport-panel="data" role="tabpanel"><div class="home-passport-actions home-passport-top-actions"><button class="btn" type="button" id="showHomeOnMap">${row?.geoLat!=null?'🗺️ На карті':'📍 Додати точку'}</button><button class="btn btn-accent" type="button" id="editHomePassport">${row?'Редагувати':'Додати паспорт'}</button></div><div class="home-passport-summary">${row?MT_HOME_PASSPORT_FIELDS.filter(([id])=>row[id]).map(([id,label])=>`<div><small>${escapeHtml(label)}</small><span>${escapeHtml(row[id])}</span></div>`).join(''):'<div class="empty-state">Ключі та технічні дані ще не додані.</div>'}
      ${row?.geoLat!=null?'<div><small>📍 Геолокація будинку</small><span>'+escapeHtml(row.geoLat+', '+row.geoLng)+'</span></div>':''}
      </div>${row?'<button class="btn btn-block" type="button" id="deleteHomePassport">Видалити паспорт</button>':''}</section>
      <section class="home-passport-apartments" data-passport-panel="apartments" role="tabpanel"><div class="row between"><strong>Квартири за заявками</strong><span>${house?.apartments.length||0}</span></div>
      ${(house?.apartments||[]).map(item=>`<button type="button" class="btn btn-block home-directory-row home-apartment-row" data-apartment-address="${escapeHtml(JSON.stringify(item.address))}"><span><strong>${item.unassigned?'📋 Без номера квартири':'🚪 Кв. '+escapeHtml(item.address.apartment)}</strong><small>${escapeHtml(item.name||'Ім’я не вказано')}${item.connected?' · Є заявка підключення':''}</small></span><span>›</span></button>`).join('')||'<small class="home-passport-hint">Заявок по квартирах більше немає.</small>'}</section>
      <section data-passport-panel="photos" role="tabpanel"><button type="button" class="btn btn-accent btn-block" id="editHomePhotos">📷 Додати або змінити фото</button><div class="tools-point-photo-grid home-passport-photo-grid">${photoKeys.map((key,i)=>`<button type="button" class="btn" data-house-photo-index="${i}"><img data-house-photo-key="${escapeHtml(key)}" alt="Фото ${i+1}"></button>`).join('')||'<div class="empty-state">Фото ще немає</div>'}</div></section></div>`;
  const commit=next=>{
    const old=settings.homePassports;
    settings.homePassports=next;
    try{if(saveSettings()===false)throw Error('STORE');}
    catch(_error){settings.homePassports=old;
      const note=document.getElementById('passportSaveError'),message='Не вдалося зберегти паспорт. Спробуйте ще раз.';
      if(note){note.hidden=false;note.textContent=message;note.scrollIntoView({block:'nearest'});}
      else showToast(message);
      return false;}
    return true;
  };
  let dirty=false;
  const closePicker=()=>{picker?.destroy?.();MTToolsMap.destroyPicker();picker=null;};
  const back=()=>{if(saving)return;if(form){if(dirty&&!confirm('Повернутись без збереження змін паспорта?'))return;closePicker();openHomePassport(address,false,returnTo,activeTab);}else returnTo();};
  openModal('Паспорт будинку',header+content,{
    overlayClass:'home-passport-overlay',onClose:back,onBack:back,
    onOpen:body=>{
      positionFieldSheet();
      body.querySelectorAll('[data-house-photo-key]').forEach(async img=>{const data=await resolvePhotoAsync(img.dataset.housePhotoKey,null);if(data&&img.isConnected)img.src=data;});
      if(form){
        const geo=body.querySelector('#homePassport-geo'),panel=body.querySelector('#homePassportPickerPanel');
        const writePoint=point=>{if(!geo.isConnected)return;geo.value=Number(point.lat).toFixed(6)+', '+Number(point.lng).toFixed(6);dirty=true;};
        const hidePicker=()=>{closePicker();panel.classList.add('hidden');};
        body.querySelector('#homePassportPick').onclick=()=>{
          if(!panel.classList.contains('hidden')){hidePicker();return;}
          panel.classList.remove('hidden');
          const initial=MTToolsCore.parseCoordinates(geo.value)||mtCompassMapObjects(tickets,[],settings.homePassports,settings.addressBook).find(item=>item.passport&&item.id===mtHomeIdentity(valid,settings.addressBook));
          picker=MTToolsMap.mountPicker(body.querySelector('#homePassportPickerMap'),{initial,statusNode:body.querySelector('#homePassportMapStatus')});
          if(!picker){hidePicker();showToast('Модуль карти недоступний');return;}
          panel.scrollIntoView({block:'nearest'});
        };
        body.querySelector('#homePassportCancelPoint').onclick=hidePicker;
        body.querySelector('#homePassportUsePoint').onclick=()=>{const point=picker?.getPoint();if(!point){showToast('Виберіть місце на карті');return;}writePoint(point);hidePicker();};
        body.querySelector('#homePassportGps').onclick=async()=>{try{const point=await MTToolsCore.requestCurrentPosition(navigator.geolocation);if(!geo.isConnected)return;writePoint(point);picker?.setPoint(point);showToast('Геолокацію визначено');}catch(_error){if(geo.isConnected)showToast('Не вдалося отримати геолокацію');}};
        body.querySelectorAll('[data-house-remove-photo]').forEach(button=>button.onclick=()=>{removedPhotos.add(button.dataset.houseRemovePhoto);button.parentElement.remove();dirty=true;});
        body.addEventListener('change',()=>{dirty=true;});
        body.addEventListener('input',()=>{dirty=true;});
        body.querySelector('[data-modal-cancel]').onclick=back;
        body.querySelector('#saveHomePassport').onclick=async()=>{
          if(saving)return;
          const next={...(row?{city:row.city,street:row.street,house:row.house}:valid),updatedAt:new Date().toISOString()};
          for(const [id] of MT_HOME_PASSPORT_FIELDS)next[id]=body.querySelector('#homePassport-'+id).value.trim();
          const geoText=geo.value.trim();
          if(geoText){const coords=MTToolsCore.parseCoordinates(geoText);if(!coords){showToast('Вкажіть широту та довготу будинку');return;}next.geoLat=coords.lat;next.geoLng=coords.lng;}
          const files=Array.from(body.querySelector('#homePassportPhotos').files||[]),keep=photoKeys.filter(key=>!removedPhotos.has(key)),added=[];
          if(keep.length+files.length>6){showToast('До шести фото будинку. Виберіть менше.');return;}
          if(!MT_HOME_PASSPORT_FIELDS.some(([id])=>next[id])&&!geoText&&!keep.length&&!files.length){showToast('Додайте дані, точку або фото.');return;}
          saving=true;const saveButton=body.querySelector('#saveHomePassport');saveButton.disabled=true;const priorLabel=saveButton.textContent;
        saveButton.textContent='Зберігаю…';let committed=false;
          try{
            for(const file of files){const key=await toolsStoreCompressedPhoto(file);if(!key)throw Error('PHOTO_FAILED');added.push(key);}
            if(!body.isConnected)return;
            next.photoKeys=[...keep,...added];
            const updated=rows.slice();
            if(match.index>=0)updated[match.index]=next;else updated.push(next);
            mtHomePassportRows(updated);
            if(!commit(updated))return;
            committed=true;
            for(const key of removedPhotos){try{if(!toolsPhotoKeyStillUsed(key,null))await deletePhotoKey(key);}catch(_error){}}
            closePicker();showToast('Паспорт збережено');openHomePassport(address,false,returnTo,activeTab);
          }catch(_error){showToast('Не вдалося зберегти паспорт та фото. Повторіть спробу.');}
          finally{saving=false;saveButton.disabled=false;saveButton.textContent=priorLabel;if(!committed)for(const key of added){try{if(!toolsPhotoKeyStillUsed(key,null))await deletePhotoKey(key);}catch(_error){}}}
        };
      }else{
        const select=tab=>{activeTab=tab;body.querySelectorAll('[data-passport-tab]').forEach(button=>{const active=button.dataset.passportTab===tab;button.classList.toggle('btn-accent',active);button.setAttribute('aria-selected',String(active));});body.querySelectorAll('[data-passport-panel]').forEach(panel=>panel.hidden=panel.dataset.passportPanel!==tab);};
        body.querySelectorAll('[data-passport-tab]').forEach(button=>button.onclick=()=>select(button.dataset.passportTab));select(activeTab);
        const apartmentPanel=body.querySelector('[data-passport-panel="apartments"]');
        if(apartmentScroll&&apartmentPanel)apartmentPanel.scrollTop=apartmentScroll;
        body.querySelector('#editHomePassport').onclick=()=>openHomePassport(address,true,returnTo,activeTab);
        body.querySelector('#editHomePhotos').onclick=()=>openHomePassport(address,true,returnTo,'photos');
        body.querySelectorAll('[data-house-photo-index]').forEach(btn=>btn.onclick=()=>toolsOpenLocalPhotoViewer(photoKeys,Number(btn.dataset.housePhotoIndex),()=>openHomePassport(address,false,returnTo,'photos'),'Фото будинку'));
        body.querySelector('#showHomeOnMap').onclick=()=>{
          const point=MTToolsCore.explicitCoordinates(row);
          if(!point){openHomePassport(address,true,returnTo);document.getElementById('homePassportPick')?.click();return;}
          const origin=document.querySelector('.screen.active')?.id?.replace('screen-','')||'tickets',previousTools=toolsView;
          closeModal();
          appNavigationPush('house-show-map',()=>{toolsView=previousTools;switchTab(origin);openHomePassport(address,false,returnTo,'data');});
          toolsView='map';switchTab('tools');renderToolsScreen('map',{...point,zoom:18,focusCategory:'apartment'});
        };
        body.querySelectorAll('[data-apartment-address]').forEach(button=>button.onclick=()=>{
          const target=JSON.parse(button.dataset.apartmentAddress);
          const position=apartmentPanel?.scrollTop||0;
          appNavigationPush('address-house-passport',()=>openHomePassport(address,false,returnTo,'apartments',position));
          addrNavState={level:'tickets',...target,passportCanonical:true};addrNavSearchQuery='';renderAddressNav();
        });
        const deleteBtn=body.querySelector('#deleteHomePassport');
        if(deleteBtn)deleteBtn.onclick=async()=>{
          if(await openConfirmModal({title:'Видалити паспорт?',message:'Фото та дані паспорта буде видалено. Заявки й фото абонентів залишаться без змін.',confirmLabel:'Видалити',danger:true})){
            if(commit(rows.filter((_row,i)=>i!==match.index))){for(const key of photoKeys){try{if(!toolsPhotoKeyStillUsed(key,null))await deletePhotoKey(key);}catch(_error){}}showToast('Паспорт видалено');returnTo();return;}
          }
          openHomePassport(address,false,returnTo);
        };
      }
    }
  });
}

function attachAddressNavHandlers(rootEl){
  // NEW: пошук — оновлюємо лише результати (не весь модал), щоб не губити фокус/курсор у полі вводу
  const searchInput = document.getElementById('addrNavSearchInput');
  const refreshAddrNavResults = ()=>{
    const results = document.getElementById('addrNavResultsArea');
    results.innerHTML = addrNavResultsAreaHtml();
    results.scrollTop = 0;
  };
  if(searchInput){
    searchInput.addEventListener('input', ()=>{
      addrNavSearchQuery = searchInput.value;
      refreshAddrNavResults();
    });
  }
  const clearSearchBtn = document.getElementById('addrNavClearSearchBtn');
  if(clearSearchBtn){
    clearSearchBtn.addEventListener('pointerdown',event=>{
      if(document.activeElement===searchInput)event.preventDefault();
    });
    clearSearchBtn.addEventListener('click', ()=>{
      addrNavSearchQuery = '';
      searchInput.value = '';
      refreshAddrNavResults();
      searchInput.focus({preventScroll:true});
    });
  }
  const naryadBtn = document.getElementById('openNaryadCheckerBtn');
  if(naryadBtn) naryadBtn.addEventListener('click', showNaryadChecker);

  rootEl.addEventListener('keydown',e=>{
    const tab=e.target.closest('[data-abonent-tab]');
    if(!tab||!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
    const tabs=[...tab.closest('[role="tablist"]').querySelectorAll('[data-abonent-tab]')];
    const index=tabs.indexOf(tab), next=e.key==='Home'?0:e.key==='End'?tabs.length-1:(index+(e.key==='ArrowLeft'?-1:1)+tabs.length)%tabs.length;
    e.preventDefault();tabs[next].focus();tabs[next].click();
  });
  rootEl.addEventListener('click', e=>{
    const addressNode=e.target.closest('[data-address-node],[data-address-node-edit]');
    if(addressNode){
      try{
        const address=JSON.parse(addressNode.dataset.addressNode||addressNode.dataset.addressNodeEdit);
        const returnTo=captureCompassAddressReturn();
        if(addressNode.hasAttribute('data-address-node-edit'))toolsOpenAddressNodePicker(address,returnTo);
        else toolsOpenAddressNode(address,returnTo);
      }catch(_error){showToast('Не вдалося відкрити вузол');}
      return;
    }
    const passport=e.target.closest('[data-house-passport]');
    if(passport){try{openHomePassport(JSON.parse(passport.dataset.housePassport),false,captureCompassAddressReturn());}catch(_e){}return;}
    const tab=e.target.closest('[data-abonent-tab]');
    if(tab){
      const profile=tab.closest('.abonent-profile');
      if(!profile)return;
      const target=tab.dataset.abonentTab;
      profile.querySelectorAll('[data-abonent-tab]').forEach(btn=>{
        const active=btn===tab;
        btn.classList.toggle('active',active);
        btn.setAttribute('aria-selected',String(active));
      });
      profile.querySelectorAll('[data-abonent-panel]').forEach(panel=>{panel.hidden=panel.dataset.abonentPanel!==target;});
      return;
    }
    const crumb = e.target.closest('.addr-nav-crumb');
    if(crumb){
      const to = crumb.dataset.crumb;
      for(let i=appNavigationStack.length-1;i>=0;i--){
        const step=appNavigationStack[i];
        if(step.key!=='address-level')break;
        if(step.state.addrNavState?.level===to){
          // A breadcrumb opens the entire level. Ordinary Back restores its filter.
          step.state.query="";step.state.scrollTop=0;
          appNavigationStack.splice(i+1);
          appNavigationBack();return;
        }
      }
      pushAddressNavigation();
      if(to==='city') addrNavState = {level:'city', city:null, street:null, house:null, apartment:null};
      else if(to==='street'){ addrNavState.level='street'; addrNavState.street=null; addrNavState.house=null; addrNavState.apartment=null; }
      else if(to==='house'){ addrNavState.level='house'; addrNavState.house=null; addrNavState.apartment=null; }
      else if(to==='profiles'){ addrNavState.level='profiles'; addrNavState.apartment=null; }
      addrNavSearchQuery = '';
      renderAddressNav(); return;
    }
    const cityBtn = e.target.closest('.addr-nav-city-btn');
    if(cityBtn){ pushAddressNavigation(); addrNavSearchQuery = '';addrNavState = {level:'street', city:cityBtn.dataset.city, street:null, house:null, apartment:null}; renderAddressNav(); return; }
    const streetBtn = e.target.closest('.addr-nav-street-btn');
    if(streetBtn){pushAddressNavigation(); addrNavSearchQuery = '';addrNavState.level='house'; addrNavState.street=streetBtn.dataset.street; addrNavState.house=null; addrNavState.apartment=null; renderAddressNav(); return; }
    const houseBtn = e.target.closest('.addr-nav-house-btn');
    if(houseBtn){
      pushAddressNavigation();
      addrNavSearchQuery = '';
      addrNavState.house = houseBtn.dataset.house;
      // NEW: якщо в цьому будинку заявки лише по одній квартирі (чи квартира
      // взагалі не використовується) — одразу показуємо профіль, не змушуючи
      // тапати зайвий раз; якщо квартир кілька — спершу список профілів.
      const groups = getApartmentGroupsForHouse(addrNavState.city, addrNavState.street, addrNavState.house);
      if(groups.size <= 1){
        addrNavState.apartment = groups.size ? [...groups.keys()][0] : '(без кв.)';
        addrNavState.level = 'tickets';
      } else {
        addrNavState.level = 'profiles';
        addrNavState.apartment = null;
      }
      renderAddressNav(); return;
    }
    const profileBtn = e.target.closest('.addr-profile-btn');
    if(profileBtn){
      pushAddressNavigation();
      // NEW: результати пошуку несуть повну адресу в data-*, а кнопки
      // всередині одного будинку (рівень 'profiles') — лише квартиру
      if(profileBtn.dataset.city) addrNavState.city = profileBtn.dataset.city;
      if(profileBtn.dataset.street) addrNavState.street = profileBtn.dataset.street;
      if(profileBtn.dataset.house) addrNavState.house = profileBtn.dataset.house;
      addrNavState.apartment = profileBtn.dataset.apartment;
      addrNavState.level = 'tickets';
      addrNavSearchQuery = '';
      renderAddressNav(); return;
    }
    // NEW: фото абонента підвантажується лише за тапом на кнопку — не сама
    // собою при відкритті профілю, і не зберігається на телефоні окремо від
    // звичайного кешу фото заявок (той самий IndexedDB, що й завжди). Кнопку
    // тепер можна натиснути повторно, щоб знову приховати фото — раніше вона
    // ховалась назавжди після першого показу.
    const photoBtn = e.target.closest('.abonent-photo-btn');
    if(photoBtn){
      const wrap = document.getElementById(photoBtn.dataset.wrapId);
      if(!wrap) return;
      // NEW: галерея фото з УСІХ заявок за адресою (не одне фото) — той самий
      // підхід, що й у toggleTicketCardPhoto: підвантажуємо всі паралельно,
      // кожне у своїй мініатюрі, тап по мініатюрі відкриває на весь екран.
      if(!wrap.classList.contains('hidden')){
        wrap.classList.add('hidden');
        photoBtn.textContent = photoBtn.dataset.origLabel || photoBtn.textContent;
        return;
      }
      if(wrap.dataset.loaded === '1'){
        wrap.classList.remove('hidden');
        photoBtn.textContent = '🔼 Сховати фото';
        return;
      }
      let keys = [], fileIds = [];
      try{ keys = JSON.parse(photoBtn.dataset.photoKeys || '[]'); }catch(err){ keys = []; }
      try{ fileIds = JSON.parse(photoBtn.dataset.tgFileIds || '[]'); }catch(err){ fileIds = []; }
      keys = keys.filter(Boolean);
      if(!keys.length) return;
      photoBtn.dataset.origLabel = photoBtn.textContent;
      photoBtn.disabled = true; photoBtn.textContent = '⏳ Завантаження…';
      Promise.all(keys.map((key, i)=> resolvePhotoAsync(key, fileIds[i] || null))).then(values=>{
        photoBtn.disabled = false;
        const loadedAny = values.some(Boolean);
        if(!loadedAny){ photoBtn.textContent = '📷 Не вдалося завантажити, спробувати ще раз'; return; }
        wrap.innerHTML = values.map((val,i)=> val ? `<img src="${val}" class="tc-photo-thumb" data-full="${val}" alt="фото ${i+1}" style="width:96px; height:96px; object-fit:cover; border-radius:10px; cursor:pointer;">` : '').join('');
        wrap.dataset.loaded = '1';
        wrap.classList.remove('hidden');
        photoBtn.textContent = '🔼 Сховати фото';
      });
      return;
    }
    // NEW: редагування даних абонента (адреса/ПІБ/телефон/логін/пароль/договір)
    // прямо з профілю — застосується одразу до всіх заявок за цією адресою
    const editProfileBtn = e.target.closest('.abonent-edit-btn');
    if(editProfileBtn){
      const profile=mtReadProfileFields(editProfileBtn.dataset.profile);
      if(profile)showEditAbonentProfile(JSON.stringify(profile),captureCompassAddressReturn());
      return;
    }
    const diagnosticsBtn = e.target.closest('.abonent-diagnostics-btn');
    if(diagnosticsBtn){
      let ids=[];
      try{ids=JSON.parse(diagnosticsBtn.dataset.ids||'[]');}catch(_e){ids=[];}
      const restore=captureCompassAddressReturn(),origin=document.querySelector('.tab-btn.active')?.dataset.tab||'tickets';
      closeModal();
      openToolsDiagnosticsFromProfile(ids,restore,origin);
      return;
    }
    // NEW: "➕ Заявка" в профілі — та сама форма створення заявки, але з уже
    // підставленими даними абонента; повертаємось сюди ж після збереження
    const newTicketBtn = e.target.closest('.abonent-new-ticket-btn');
    if(newTicketBtn){
      const prefill=mtReadProfileFields(newTicketBtn.dataset.prefill);
      if(!prefill)return;
      if(toolsTicketEditorReserved()){showToast('Спочатку поверніться до поточної заявки.');return;}
      const restore=captureCompassAddressReturn(),origin=document.querySelector('.tab-btn.active')?.dataset.tab||'tickets';const back=()=>{editReturnNodeState=null;switchTab(origin);restore();};
      showTicketTypePicker(type=>{startNewTicketFlow(type,prefill,null);editReturnAddrState=null;editReturnNodeState=back;appNavigationPush('ticket-editor',back,{},leaveTicketEditorGuard);const cancel=document.getElementById('cancelEditBtn');cancel.textContent='⬅ Назад до абонента';cancel.classList.remove('hidden');},restore);
      return;
    }
    // NEW: редагування геолокації прямо з профілю — не лише "Перейти"
    const geoEditBtn = e.target.closest('.abonent-geo-edit-btn');
    if(geoEditBtn){
      let ids = [];
      try{ ids = JSON.parse(geoEditBtn.dataset.ids || '[]'); }catch(err){ ids = []; }
      openAbonentGeoEditModal(ids, geoEditBtn.dataset.geoLink || '',captureCompassAddressReturn());
      return;
    }
    const mapPointBtn = e.target.closest('.abonent-map-point-btn');
    if(mapPointBtn){
      let ids = [];
      try{ ids = JSON.parse(mapPointBtn.dataset.ids || '[]'); }catch(err){ ids = []; }
      openAbonentMapPointPicker(ids,captureCompassAddressReturn());
      return;
    }
    // NEW: редагування примітки про абонента прямо з профілю — без заходу
    // у повне "Редагувати абонента"
    const noteEditBtn = e.target.closest('.abonent-note-edit-btn');
    if(noteEditBtn){
      let ids = [];
      try{ ids = JSON.parse(noteEditBtn.dataset.ids || '[]'); }catch(err){ ids = []; }
      openAbonentNoteEditModal(ids, noteEditBtn.dataset.note || '',captureCompassAddressReturn());
      return;
    }
    // NEW: "🔍 Повна заявка" — лише перегляд оригінального тексту, без edit-режиму
    const viewFullBtn = e.target.closest('.view-full-ticket-btn');
    if(viewFullBtn){ showFullTicketText(viewFullBtn.dataset.id); return; }
    // NEW: "🗓️ На дату" — перейти в основний список заявок на день, коли
    // саме ця заявка була зроблена (замість гортати вручну по днях)
    const jumpDateBtn = e.target.closest('.jump-to-date-btn');
    if(jumpDateBtn){
      const t = tickets.find(x=>String(x.id)===String(jumpDateBtn.dataset.id));
      if(t){const back=captureCompassAddressReturn(),origin=document.querySelector('.tab-btn.active')?.dataset.tab||'tickets';appNavigationPush('address-ticket-date',()=>{switchTab(origin);back();});currentTicketDate = t.date; closeModal(); switchTab('tickets'); renderTicketsScreen(); }
      return;
    }
    // NEW: далі — ті самі дії, що й на звичайних картках заявок у списку
    const editBtn = e.target.closest('.edit-ticket-btn');
    if(editBtn){
      if(toolsTicketEditorReserved()){showToast('Спочатку поверніться до поточної заявки.');return;}
      const restore=captureCompassAddressReturn(),origin=document.querySelector('.tab-btn.active')?.dataset.tab||'tickets';const back=()=>{editReturnNodeState=null;switchTab(origin);restore();};
      closeModal();editTicket(editBtn.dataset.id);editReturnAddrState=null;editReturnNodeState=back;appNavigationPush('ticket-editor',back,{},leaveTicketEditorGuard);return;
    }
    const shareBtn = e.target.closest('.share-ticket-btn');
    if(shareBtn){ shareTicket(shareBtn.dataset.id,captureCompassAddressReturn()); return; }
    const tgBtn = e.target.closest('.tg-dispatcher-btn');
    if(tgBtn){ sendTicketToDispatcher(tgBtn.dataset.id,captureCompassAddressReturn()); return; }
    const tgOpenBtn = e.target.closest('.tg-open-btn');
    if(tgOpenBtn){ openTicketInTelegram(tgOpenBtn.dataset.id); return; }
    const retryTgBtn = e.target.closest('.retry-tg-btn');
    if(retryTgBtn){ retryTelegramBackup(retryTgBtn.dataset.id); return; }
    const retryTgAmbiguousBtn = e.target.closest('.retry-tg-ambiguous-btn'); // NEW: явний повтор для «неоднозначної» копії
    if(retryTgAmbiguousBtn){ forceRetryTelegramBackup(retryTgAmbiguousBtn.dataset.id); return; }
    const retrySyncBtn = e.target.closest('.retry-sync-btn');
    if(retrySyncBtn){ retrySyncTicket(retrySyncBtn.dataset.id); return; }
    const copyBtn = e.target.closest('.copy-ticket-btn');
    if(copyBtn){ copyTicketCardText(copyBtn.dataset.id); return; }
    const dgBtn = e.target.closest('.contract-ticket-btn');
    if(dgBtn){ showDogovor(dgBtn.dataset.id,captureCompassAddressReturn()); return; }
    const gotoProfileBtn = e.target.closest('.goto-profile-btn'); // NEW: для "loose"-заявок без структурованої адреси, показаних тут же
    if(gotoProfileBtn){ goToTicketProfile(gotoProfileBtn.dataset.id); return; }
    const delBtn = e.target.closest('.delete-ticket-btn');
    if(delBtn){ Promise.resolve(deleteTicket(delBtn.dataset.id)).then(()=>renderAddressNav()).catch(error=>globalThis.MTSafeError?.reportError?.(error,{scope:'ticket-delete-from-profile'})); return; }
    const photoBadgeBtn = e.target.closest('.tc-photo-toggle-btn');
    if(photoBadgeBtn){ toggleTicketCardPhoto(photoBadgeBtn, rootEl); return; }
    const photoThumb = e.target.closest('.tc-photo-thumb');
    if(photoThumb){ openTicketPhotoFullscreen(photoThumb.dataset.full,captureCompassAddressReturn()); return; }
    const expBtn = e.target.closest('.tc-expand-btn');
    if(expBtn){
      const id = expBtn.dataset.id;
      // NEW: та сама заявка може одночасно бути відрендерена і тут (у модалці),
      // і на екрані "Заявки" позаду — тоді на сторінці двоє елементів з
      // однаковим id. document.getElementById бере ПЕРШИЙ у документі, що міг
      // бути прихованою фоновою карткою — тому шукаємо лише всередині цієї
      // модалки (rootEl), щоб точно розгортати саме те, що бачить користувач.
      const contentEl = rootEl.querySelector('[id="tcc-'+id+'"]');
      if(!contentEl) return;
      const collapsed = contentEl.classList.toggle('tc-collapsed');
      if(expBtn.classList.contains('abonent-ticket-summary')){
        expBtn.setAttribute('aria-expanded',String(!collapsed));
        expBtn.setAttribute('aria-label',collapsed?'Розгорнути заявку':'Згорнути заявку');
      }else expBtn.textContent = collapsed ? '▼ Розгорнути' : '▲ Згорнути';
    }
  });
}

function mtReadProfileFields(raw){
  let fields;
  try{fields=JSON.parse(raw);}catch(_){return null;}
  if(!fields||typeof fields!=='object')return null;
  if(Object.hasOwn(fields,'accountTicketKey')){
    const key=fields.accountTicketKey;
    const source=key===null?null:tickets.find(t=>String(t.id)===key);
    if(key!==null&&!source){showToast('Відкрийте профіль повторно');return null;}
    fields.password=source?.password||'';
    delete fields.accountTicketKey;
  }
  return fields;
}
