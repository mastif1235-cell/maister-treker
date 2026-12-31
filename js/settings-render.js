/* ---- Візуальний рендеринг екрана налаштувань ----
   Оновлює DOM налаштувань. */
let syncLastConfirmationAt=0;
function renderSyncLastConfirmation(confirmedAt){
  try{
    if(confirmedAt){
      syncLastConfirmationAt=confirmedAt;
      localStorage.setItem('syncLastConfirmationAt',String(confirmedAt));
    }else if(!syncLastConfirmationAt){
      syncLastConfirmationAt=Number(localStorage.getItem('syncLastConfirmationAt'))||0;
    }
  }catch(_storageError){ /* The receipt was already committed in the sync journal. */ }
  const label=document.getElementById('syncLastConfirmation');
  if(!label) return;
  const time=new Date(syncLastConfirmationAt);
  label.textContent=syncLastConfirmationAt>0 && Number.isFinite(time.getTime())
    ? `Останнє підтвердження від Таблиці на цьому пристрої: ${time.toLocaleString('uk-UA')}`
    : 'На цьому пристрої ще немає підтвердження від Таблиці.';
}

// Only navigation-relative timings. No credential data or persistent telemetry.
function renderSettingsScreen(){
  if(typeof mtRenderBackupRecoveryState==='function')mtRenderBackupRecoveryState();
  renderSyncLastConfirmation();
  // NEW (💰 Ціни): розділ додається в DOM ДО побудови хаба, щоб потрапити
  // у групу «Калькулятор і ціни», а не в «Інше».
  if(typeof MTPricingUI !== 'undefined' && MTPricingUI){ MTPricingUI.build(); MTPricingUI.render(); }
  ensureSettingsHub();
  globalThis.MTLocalSpeech?.renderSettings();
  globalThis.MTTinySpeech?.renderSettings();
  const cableEngine=document.getElementById('mtCableVoiceEngineSetting');if(cableEngine)cableEngine.value=settings.cableMeterVoiceEngine==='vosk'?'vosk':'tiny';
  const cableLanguage=document.getElementById('mtCableVoiceLanguageSetting');if(cableLanguage)cableLanguage.value=settings.cableMeterVoiceLanguage==='uk-UA'?'uk-UA':'ru-RU';
  document.getElementById('appVersionLabel').textContent = `Версія застосунку: ${APP_VERSION}`;
  document.getElementById('hourlyRateInput').value = settings.hourlyRate;
  renderDeletedTicketsList();
  renderThemeSettings();
  // NEW: стан захисту входу
  document.getElementById('appLockToggle').checked = !!settings.appLockEnabled;
  document.getElementById('appLockStatusDesc').textContent = settings.appLockEnabled ? 'Увімкнено' : 'Вимкнено';
  document.getElementById('appLockChangePwBtn').classList.toggle('hidden', !settings.appLockEnabled);
  document.getElementById('appLockBiometricRow').classList.toggle('hidden', !settings.appLockEnabled);
  document.getElementById('appLockBiometricToggle').checked = !!settings.appLockBiometricEnabled;
  document.getElementById('scriptUrlInput').value = settings.scriptUrl || '';
  document.getElementById('tgBotTokenInput').value = settings.tgBotToken || '';
  document.getElementById('tgBackupChatIdInput').value = settings.tgBackupChatId || '';
  document.getElementById('tgDisp1NameInput').value = (settings.tgDispatchers && settings.tgDispatchers[0] && settings.tgDispatchers[0].name) || '';
  document.getElementById('tgDisp1ChatIdInput').value = (settings.tgDispatchers && settings.tgDispatchers[0] && settings.tgDispatchers[0].chatId) || '';
  document.getElementById('tgDisp2NameInput').value = (settings.tgDispatchers && settings.tgDispatchers[1] && settings.tgDispatchers[1].name) || '';
  document.getElementById('tgDisp2ChatIdInput').value = (settings.tgDispatchers && settings.tgDispatchers[1] && settings.tgDispatchers[1].chatId) || '';
  document.getElementById('tgMyChatIdInput').value = settings.tgMyChatId || '';
  document.getElementById('syncHmacSecretInput').value = settings.syncHmacSecret || '';
  document.getElementById('shiftsScriptUrlInput').value = settings.shiftsScriptUrl || '';
  document.getElementById('vizitkaUrlInput').value = settings.vizitkaUrl || '';
  renderTagMgmtList();
  renderQuickDialMgmtList();
  renderCityMgmtList();
  renderCwMgmtList();
  renderMatMgmtList();
  renderWorkMgmtList();
  renderCableMgmtList();
  renderMasterMgmtList();
  renderDailyBackupList();
  const offlineStatus=document.getElementById('offlineMapSettingsStatus'),offlineMeta=window.MTOfflineMap?.readMeta?.();
  if(offlineStatus)offlineStatus.textContent=offlineMeta?`✅ Офлайн-карта встановлена · ${MTOfflineMap.formatBytes(offlineMeta.size)}`:'Офлайн-карта не встановлена';
  const mapTilerStatus=document.getElementById('mapTilerKeyStatus'),mapTilerClear=document.getElementById('mapTilerKeyClearBtn');
  if(document.getElementById('mapMarkerPreferencesEditor')?.closest?.('details')?.open)renderMapMarkerPreferences();
  if(mapTilerStatus)mapTilerStatus.textContent=window.MTMapTilerLocal?.hasKey?.()?'✅ MapTiler API key збережено на цьому пристрої':'Ключ ще не збережено';
  if(mapTilerClear)mapTilerClear.disabled=!window.MTMapTilerLocal?.hasKey?.();
  void renderBackupPasswordStatus();
  globalThis.MTDispatcherReport?.renderSettings?.();
}

function renderMapMarkerPreferences(){
  const root=document.getElementById('mapMarkerPreferencesEditor');if(!root)return;
  const renderer=globalThis.MTMapMarkerRenderer,labels=renderer?.CATEGORIES||{private:{icon:'🏠',label:'Приватний будинок'},apartment:{icon:'🏢',label:'Багатоквартирний будинок'},FOB:{icon:'📦',label:'FOB'},'Муфта':{icon:'🔗',label:'Муфта'},'Вузол':{icon:'📡',label:'Вузол'},'Інше':{icon:'📍',label:'Інше'}};
  const shapes=[['drop','Крапля'],['pin','Класичний pin'],['badge','Круглий'],['contrast','Контрастний']];
  const sizes=[['small','Малий'],['medium','Середній'],['large','Великий']],prefs=normalizeMapMarkerPreferences(settings.mapMarkerPreferences,settings.mapMarkerPreset);
  root.innerHTML=MAP_MARKER_CATEGORIES.map(category=>{const current=prefs[category],meta=labels[category];return `<section class="map-marker-category"><strong>${meta.icon} ${escapeHtml(meta.label)}</strong><div class="map-marker-shapes" aria-label="Вигляд мітки ${escapeHtml(meta.label)}">${shapes.map(([shape,label])=>{const choice={shape,size:current.size},src=renderer?.dataUrl?.(category,choice,settings.mapMarkerPreset)||'',descriptor=renderer?.descriptor?.(category,choice,settings.mapMarkerPreset);return `<button type="button" class="map-marker-shape ${current.shape===shape?'active':''}" data-marker-category="${escapeHtml(category)}" data-marker-shape="${shape}" aria-pressed="${current.shape===shape}" title="${label}"><img class="map-marker-preview" style="height:${Math.round((descriptor?.height||48)*.72)}px" src="${src}" alt=""><small>${label}</small></button>`;}).join('')}</div><div class="map-marker-sizes" aria-label="Розмір мітки ${escapeHtml(meta.label)}">${sizes.map(([size,label])=>`<button type="button" class="btn btn-sm ${current.size===size?'btn-accent':''}" data-marker-category="${escapeHtml(category)}" data-marker-size="${size}" aria-pressed="${current.size===size}">${label}</button>`).join('')}</div></section>`;}).join('');
}

function renderTagMgmtList(){
  document.getElementById('tagMgmtList').innerHTML = settings.tags.map(tag=>
    `<span class="chip">${escapeHtml(tag)} <span class="chip-x remove-tag-btn" data-tag="${escapeHtml(tag)}">✕</span></span>`
  ).join('') || '<span style="color:var(--text-faint); font-size:13px;">Тегів немає</span>';
}
/* NEW: "Швидкий набір" — номери, які часто треба набрати (диспетчери тощо),
   керуються в Налаштуваннях, а самі кнопки показуються внизу вкладки
   «Заявки», під візиткою — тап одразу відкриває номеронабирач. */
function renderQuickDialMgmtList(){
  const wrap = document.getElementById('quickDialMgmtList');
  if(!wrap) return;
  const list = settings.quickDialContacts||[];
  wrap.innerHTML = list.length ? list.map((c,i)=>`
    <div class="settings-row" style="align-items:center;">
      <div><div class="sr-title">${escapeHtml(c.name)}</div><div style="font-size:12px; color:var(--text-dim);">${escapeHtml(c.phone)}</div></div>
      <button type="button" class="btn btn-sm btn-danger remove-quickdial-btn" data-idx="${i}">✕</button>
    </div>`).join('') : '<span style="color:var(--text-faint); font-size:13px;">Контактів ще немає</span>';
  renderQuickDialButtons();
}
function renderQuickDialButtons(){
  const card = document.getElementById('quickDialCard');
  const wrap = document.getElementById('quickDialButtons');
  if(!card || !wrap) return;
  const list = settings.quickDialContacts||[];
  card.classList.toggle('hidden', !list.length);
  wrap.innerHTML = list.map(c=>
    `<a href="tel:${escapeHtml(c.phone.replace(/[^\d+]/g,''))}" class="btn" style="flex:1 1 45%; text-decoration:none; text-align:center;">📞 ${escapeHtml(c.name)}</a>`
  ).join('');
}
function renderCityMgmtList(){
  if(typeof MTAddressBook!=='undefined'){
    mtAddressBookRenderCities();renderCityDatalist();renderStreetMgmtCitySelect();renderStreetMgmtList();return;
  }
  document.getElementById('cityMgmtList').innerHTML = (settings.cities||[]).map(city=>
    `<span class="chip">${escapeHtml(city)} <span class="chip-x remove-city-btn" data-city="${escapeHtml(city)}">✕</span></span>`
  ).join('') || '<span style="color:var(--text-faint); font-size:13px;">Міст ще немає</span>';
  renderCityDatalist();
  renderStreetMgmtCitySelect(); // NEW: список міст для керування вулицями завжди в курсі актуальних міст
  renderStreetMgmtList();
}
/* Підказки міст у полі "Місто" калькулятора (через <datalist> — рідна підтримка
   браузера: і підказки за першими буквами, і вільний ввід одночасно) */
function renderCityDatalist(){
  const dl = document.getElementById('cityDatalist');
  if(!dl) return;
  dl.innerHTML = (settings.cities||[]).map(c=>`<option value="${escapeHtml(c)}"></option>`).join('');
}
// NEW: підказки вулиць у полі "Вулиця" — окремий список для кожного міста
// (щоб «Шевченка» в Дніпрі не підмішувалась до «Шевченка» в Кам'янському),
// оновлюється щоразу при зміні поля "Місто"
function renderStreetDatalist(city){
  const dl = document.getElementById('streetDatalist');
  if(!dl) return;
  const list = (settings.streets && settings.streets[city]) || [];
  dl.innerHTML = list.map(s=>`<option value="${escapeHtml(s)}"></option>`).join('');
}
/* NEW: керування вулицями в Налаштуваннях — окремий список для кожного міста,
   можна дописати вручну або видалити помилково внесене */
let streetMgmtSelectedCity = '';
function renderStreetMgmtCitySelect(){
  if(typeof MTAddressBook!=='undefined'){mtAddressBookRenderSelect();return;}
  const sel = document.getElementById('streetMgmtCitySelect');
  if(!sel) return;
  const cities = (settings.cities||[]).slice().sort((a,b)=>a.localeCompare(b,'uk'));
  if(!cities.includes(streetMgmtSelectedCity)) streetMgmtSelectedCity = cities[0] || '';
  sel.innerHTML = cities.length
    ? cities.map(c=>`<option value="${escapeHtml(c)}" ${c===streetMgmtSelectedCity?'selected':''}>${escapeHtml(c)}</option>`).join('')
    : `<option value="">— спершу додайте місто —</option>`;
}
function renderStreetMgmtList(){
  if(typeof MTAddressBook!=='undefined'){mtAddressBookRenderStreets();return;}
  const wrap = document.getElementById('streetMgmtList');
  if(!wrap) return;
  const city = streetMgmtSelectedCity;
  const streets = (city && settings.streets && settings.streets[city]) || [];
  wrap.innerHTML = streets.length
    ? streets.map(s=>`<span class="chip">${escapeHtml(s)} <span class="chip-x remove-street-btn" data-street="${escapeHtml(s)}">✕</span></span>`).join('')
    : `<span style="color:var(--text-faint); font-size:13px;">${city ? 'Вулиць ще немає' : 'Спершу додайте місто вище'}</span>`;
}
// NEW: одноразово підтягує місто/вулицю з уже наявних заявок (з будь-яких, де ці поля
// фактично заповнені — включно з заявками з таблиць, якщо для них дозаповнили адресу вручну)

function renderCwMgmtList(){
  document.getElementById('cwMgmtList').innerHTML = settings.coworkers.map(cw=>
    `<span class="chip">${escapeHtml(cw)} <span class="chip-x remove-cw-btn" data-cw="${escapeHtml(cw)}">✕</span></span>`
  ).join('') || '<span style="color:var(--text-faint); font-size:13px;">Список порожній</span>';
}
function renderMasterMgmtList(){
  const wrap = document.getElementById('masterMgmtList');
  if(!settings.masters || settings.masters.length===0){
    wrap.innerHTML = '<span style="color:var(--text-faint); font-size:13px;">Майстрів немає</span>'; return;
  }
  wrap.innerHTML = settings.masters.map((m,i)=>`
    <div class="row" style="gap:8px; align-items:center;">
      <input type="text" class="master-name-inp" data-idx="${i}" value="${escapeHtml(m.name)}" placeholder="Ім'я" style="flex:2;">
      <input type="text" class="master-letter-inp" data-idx="${i}" value="${escapeHtml(m.letter)}" placeholder="Літера" maxlength="3" style="flex:1; text-transform:uppercase;">
      <button type="button" class="btn btn-icon btn-sm remove-master-btn" data-idx="${i}">✕</button>
    </div>`).join('');
}
function renderMatMgmtList(){
  const wrap = document.getElementById('matMgmtList');
  if(!settings.materials || settings.materials.length===0){
    wrap.innerHTML = '<span style="color:var(--text-faint); font-size:13px;">Матеріалів немає</span>'; return;
  }
  wrap.innerHTML = settings.materials.map((m,i)=>`
    <div class="row" style="gap:8px; align-items:center;">
      <input type="text" class="mat-label-inp" data-idx="${i}" value="${escapeHtml(m.label)}" style="flex:2;">
      <input type="text" inputmode="decimal" class="mat-price-inp" data-idx="${i}" value="${m.price}" min="0" style="flex:1;">
      <button type="button" class="btn btn-icon btn-sm remove-mat-btn" data-idx="${i}">✕</button>
    </div>`).join('');
}
function renderWorkMgmtList(){
  const wrap = document.getElementById('workMgmtList');
  if(!settings.workTypes || settings.workTypes.length===0){
    wrap.innerHTML = '<span style="color:var(--text-faint); font-size:13px;">Робіт немає</span>'; return;
  }
  wrap.innerHTML = settings.workTypes.map((w,i)=>`
    <div class="row" style="gap:8px; align-items:center;">
      <input type="text" class="work-label-inp" data-idx="${i}" value="${escapeHtml(w.label)}" style="flex:2;">
      <input type="text" inputmode="decimal" class="work-price-inp" data-idx="${i}" value="${w.price}" min="0" style="flex:1;">
      <button type="button" class="btn btn-icon btn-sm remove-work-btn" data-idx="${i}">✕</button>
    </div>`).join('');
}
// NEW: керування списком типів кабелів (аналогічно матеріалам/роботам)
function renderCableMgmtList(){
  const wrap = document.getElementById('cableMgmtList');
  if(!settings.cableTypes || settings.cableTypes.length===0){
    wrap.innerHTML = '<span style="color:var(--text-faint); font-size:13px;">Типів кабелю немає</span>'; return;
  }
  wrap.innerHTML = settings.cableTypes.map((c,i)=>`
    <div class="row" style="gap:8px; align-items:center;">
      <input type="text" class="cable-label-inp" data-idx="${i}" value="${escapeHtml(c.label)}" style="flex:2;">
      <input type="text" inputmode="decimal" class="cable-price-inp" data-idx="${i}" value="${c.pricePerMeter}" min="0" style="flex:1;">
      <button type="button" class="btn btn-icon btn-sm remove-cable-btn" data-idx="${i}">✕</button>
    </div>`).join('');
}

function renderThemeSettings(){
  const normal=document.getElementById('themeSwitch');
  const winter=document.getElementById('winterThemeSwitch');
  if(normal){normal.checked=settings.theme==='dark';normal.disabled=settings.winterThemeEnabled===true;}
  if(winter)winter.checked=settings.winterThemeEnabled===true;
  const choice=settings.winterThemeEnabled?'winter':settings.theme==='dark'?'dark':'light';
  document.querySelectorAll?.('[data-settings-theme]').forEach(btn=>{
    const on=btn.dataset.settingsTheme===choice;btn.classList.toggle('btn-accent',on);btn.setAttribute('aria-pressed',String(on));
  });
}

function applyTheme(){
  const winter=settings.winterThemeEnabled===true;
  const root=document.documentElement;
  root.setAttribute('data-theme', winter?'dark':settings.theme);
  if(winter)root.setAttribute('data-holiday','winter');
  else root.removeAttribute('data-holiday');
  const meta = document.querySelector('meta[name="theme-color"]');
  if(meta) meta.setAttribute('content', winter?'#102A41':settings.theme==='dark'?'#14181C':'#EEF1F3');
  renderThemeSettings();
}

/* ---- Навігаційний центр налаштувань ----
   Перегруповує наявні <details> у тематичні блоки, не змінюючи їхні id,
   обробники чи логіку збереження. Усі реальні поля лишаються тими самими. */
let settingsHubInitialized = false;
let settingsHubCurrentKey = '';

const SETTINGS_HUB_SECTIONS = [
  {key:'data', icon:'💾', title:'Копії та відновлення', sub:'Файли, Google Диск, знімки'},
  {key:'sync', icon:'🔄', title:'Підключення', sub:'Google, Таблиця Д, Telegram, AI'},
  {key:'calculator', icon:'💰', title:'Тарифи й калькулятор', sub:'Ціни, ставка, роботи, матеріали'},
  {key:'address', icon:'📍', title:'Адреси та контакти', sub:'Міста, вулиці, майстри, напарники'},
  {key:'maps', icon:'🗺️', title:'Карта й офлайн', sub:'Карта, мітки, голос лічильника'},
  {key:'app', icon:'⚙️', title:'Вигляд застосунку', sub:'Світла, темна, зимова тема'},
  {key:'security', icon:'🔐', title:'Безпека', sub:'Захист входу, відбиток'},
  {key:'maintenance', icon:'🛠️', title:'Обслуговування', sub:'Кошик, експорт, діагностика'},
];
let settingsHubHomeScroll=0;
function settingsHubStableKey(card){
  return card.dataset.settingsSection || (card.id==='pricingCard'?'calculator':card.id==='aiSettingsCard'?'sync':'');
}
function settingsHubCardOrder(card){
  if(card.id==='pricingCard')return 0;
  if(card.id==='aiSettingsCard')return 3;
  return Number(card.dataset.settingsOrder)||0;
}
function renderSettingsBackupStatus(){
  const root=document.getElementById('settingsHubBackupStatus');if(!root)return;
  let receipt=null,daily='';
  try{receipt=JSON.parse(localStorage.getItem('mtSettingsBackupReceiptV1')||'null');daily=localStorage.getItem('externalDailyBackupDate')||'';}catch(_){}
  const kinds={daily:'Без фото · JSON',json:'З фото · JSON',large:'З фото · MTB2',verified:'З фото · MTB2 (перевірено)'};
  const checked=receipt?.checked,prepared=receipt?.prepared;
  const matched=receipt?.kind==='large'&&prepared&&checked&&prepared.sha256===checked.sha256&&
    prepared.size===checked.size&&prepared.exportedAt===checked.exportedAt&&/^[a-f0-9]{64}$/.test(checked.sha256);
  const at=Number(receipt?.at),kind=kinds[matched?'verified':receipt?.kind==='verified'?'large':receipt?.kind];
  const when=date=>new Date(date).toLocaleString('uk-UA',{dateStyle:'short',timeStyle:'short'});
  root.querySelector('[data-copy-local]').textContent=kind&&Number.isFinite(at)&&at>0?((matched?'Перевірено: ':'Файл підготовлено: ')+when(matched?checked.at:at)+' · '+kind):daily?'Без фото: '+daily+' · файл створено':'Файл ще не створено на цьому пристрої';
  if(checked&&!kind)root.querySelector('[data-copy-local]').textContent='Перевірено файл '+when(checked.exportedAt)+' ('+String(checked.sha256).slice(0,8)+')';
  else if(checked&&!matched)root.querySelector('[data-copy-local]').textContent+=' · Попередня перевірка іншого файла '+when(checked.exportedAt)+' ('+String(checked.sha256).slice(0,8)+')';
  const drive=document.getElementById('monthlyDriveBackupStatus'),driveAt=Number(drive?.dataset?.mtConfirmedAt);
  const driveLabel=drive?.dataset?.mtConnected==='1'?(Number.isFinite(driveAt)&&driveAt>0?when(driveAt):'ще немає підтвердження'):'не підключено';
  root.querySelector('[data-copy-drive]').textContent='Диск: '+driveLabel;
  const saved=document.getElementById('backupPasswordChangeBtn');
  root.querySelector('[data-copy-password]').textContent=saved&&!saved.classList.contains('hidden')?'🔐 Пароль є':'🔐 Пароль не задано';
}
function mtRecordSettingsBackupReceipt(kind,file){
  if(!['daily','json','large','verified'].includes(kind))return;
  const key='mtSettingsBackupReceiptV1';
  let prev={};
  try{prev=JSON.parse(localStorage.getItem(key))||{};}catch{}
  const record=kind==='verified'?{...prev,checked:{...file,at:Date.now()}}:
    {kind,at:Date.now(),prepared:kind==='large'?file:undefined,checked:prev.checked};
  try{localStorage.setItem(key,JSON.stringify(record));}catch(_){try{localStorage.removeItem(key);}catch{}}

  renderSettingsBackupStatus();
}
function mtRevealSettingsControl(id,key='data',invoke=false){
  const node=document.getElementById(id);if(!node)return false;
  if(!document.getElementById('screen-settings')?.classList.contains('active'))switchTab('settings');
  if(settingsHubCurrentKey!==key)openSettingsHubSection(key);
  let part=node.parentElement;
  while(part){if(part.tagName==='DETAILS')part.open=true;part=part.parentElement;}
  node.scrollIntoView?.({block:'center',behavior:'smooth'});
  if(invoke)node.click();
  return true;
}
function mtSettingsRestoreFileChooser(){
  openModal('Відновити з файла','<p>Оберіть формат вашої копії.</p><div class="mt-action-grid"><button type="button" class="btn" data-restore-mode="json">📄 .json</button><button type="button" class="btn" data-restore-mode="mtbackup">📦 .mtbackup</button></div><p class="muted">Відновлення потребує пароля. Перед заміною даних застосунок запитає підтвердження.</p>',{onOpen:body=>body.querySelectorAll('[data-restore-mode]').forEach(btn=>btn.onclick=()=>{const id=btn.dataset.restoreMode==='json'?'importJsonBtn':'largeRestore';closeModal();mtRevealSettingsControl(id,'data',true);})});
}
function mtSettingsFullCopyChooser(){
  openModal('Повна копія з фото','<div class="mt-action-grid"><button type="button" class="btn btn-accent" data-copy-mode="large">📦 MTB2 до 1 ГіБ</button><button type="button" class="btn" data-copy-mode="drive">☁️ Google Диск</button><button type="button" class="btn" data-copy-mode="json">📄 JSON до 120 МіБ</button></div><p class="muted">Зберігайте пароль окремо. Для великих копій рекомендовано MTB2.</p>',{onOpen:body=>body.querySelectorAll('[data-copy-mode]').forEach(btn=>btn.onclick=()=>{const mode=btn.dataset.copyMode;closeModal();if(mode==='large')mtRevealSettingsControl('largeSave','data',true);else if(mode==='json')mtRevealSettingsControl('exportJsonBtn','data',true);else{const now=document.getElementById('monthlyDriveBackupNow');mtRevealSettingsControl(now&&!now.hidden?'monthlyDriveBackupNow':'monthlyDriveBackupEnable','data',false);}})});
}

const SETTINGS_HUB_ITEM_ICONS = [
  ['Теги','🏷️'],
  ['Міста','🏙️'],
  ['Вулиці','🛣️'],
  ['Напарники','🤝'],
  ['Майстри','👷'],
  ['Матеріали','📦'],
  ['Роботи з переліку','🛠️'],
  ['Типи кабелів','🔌'],
  ['Ціни за замовчуванням','💰'],
  ['Параметри','⚙️'],
  ['Захист входу','🔐'],
  ['Візитка та договір','📇'],
  ['Синхронізація — Заявки','☁️'],
  ['Синхронізація — Зміни','🔄'],
  ['Кошик','🗑️'],
  ['Дані','💾'],
  ['Щоденні бекапи','🗄️'],
  ['Офлайн-карта','🗺️'],
  ['Вигляд міток карти','📍'],
  ['Супутникова карта','🛰️'],
];

function settingsHubSummaryText(detailsEl){
  const summary=detailsEl.querySelector(':scope > summary');
  return summary?summary.textContent.replace('▾','').trim():'';
}
function settingsHubSectionFor(detailsEl){
  return SETTINGS_HUB_SECTIONS.find(section=>section.key===settingsHubStableKey(detailsEl))||null;
}
function decorateSettingsHubSummaries(detailsList){
  detailsList.forEach(details=>{
    const summary=details.querySelector(':scope > summary');
    if(!summary||summary.dataset.hubIconized==='1')return;
    const text=settingsHubSummaryText(details);
    const match=SETTINGS_HUB_ITEM_ICONS.find(([part])=>text.includes(part));
    // Text already prefixed by an icon must never receive a second one.
    if(match&&/^[\p{L}\p{N}]/u.test(text))summary.insertAdjacentText('afterbegin',match[1]+' ');
    summary.dataset.hubIconized='1';
  });
}
function ensureSettingsHub(){
  if(settingsHubInitialized) return;
  const screen = document.getElementById('screen-settings');
  const version = document.getElementById('appVersionLabel');
  if(!screen || !version) return;

  const allDetails = Array.from(screen.querySelectorAll(':scope > details.card.acc-card'));
  if(!allDetails.length) return;
  decorateSettingsHubSummaries(allDetails);

  const style = document.createElement('style');
  style.id = 'settingsHubStyles';
  style.textContent = `
    .settings-hub-intro{font-size:12.5px;color:var(--text-dim);margin:2px 2px 12px;}
    .settings-hub-grid{display:grid;grid-template-columns:1fr;gap:6px;}
    .settings-hub-card{width:100%;text-align:left;cursor:pointer;display:flex;align-items:center;gap:10px;padding:9px 11px;margin:0;min-height:54px;background:var(--surface);color:var(--text);}
    .settings-hub-card:active{transform:scale(.985);}
    .settings-hub-icon{font-size:23px;line-height:1;width:32px;text-align:center;flex:0 0 32px;}
    .settings-hub-copy{min-width:0;flex:1;}
    .settings-hub-title{display:block;font-size:15px;font-weight:700;line-height:1.25;}
    .settings-hub-sub{display:block;font-size:12px;color:var(--text-dim);margin-top:3px;line-height:1.35;}
    .settings-hub-arrow{font-size:20px;color:var(--text-faint);}
    .settings-hub-head{display:flex;align-items:center;gap:10px;margin-bottom:12px;}
    .settings-hub-head-copy{min-width:0;flex:1;}
    .settings-hub-head-title{font-size:17px;font-weight:800;line-height:1.2;}
    .settings-hub-head-sub{font-size:12px;color:var(--text-dim);margin-top:2px;}
    .settings-hub-content > .acc-card{margin-bottom:10px;}
    #settingsHubPage{padding-bottom:24px;}
    #settingsHubHome #appVersionLabel{font-size:12px;text-align:center;margin:10px 0 0;}
    .settings-backup-summary{margin-bottom:10px;padding:12px;}
    .settings-hub-backup-title{font-size:16px;font-weight:750;}
    .settings-hub-backup-local{font-size:13px;margin:7px 0;overflow-wrap:anywhere;}
    .settings-hub-backup-meta{display:flex;justify-content:space-between;gap:6px;margin-top:8px;font-size:12px;color:var(--text-dim);flex-wrap:wrap;}
    .settings-hub-backup-meta span{min-width:0;overflow-wrap:anywhere;}
    #screen-settings .mt-settings-sub{margin:10px 0;padding:8px;border:1px solid var(--border);border-radius:10px;}
    #screen-settings .mt-settings-sub>summary{font-weight:700;}
    #screen-settings .mt-settings-danger{border-top:1px solid var(--border);margin-top:10px;padding-top:8px;}
    #screen-settings .settings-hub-content{overflow-wrap:anywhere;}
    .settings-hub-content{padding-bottom:24px;}
    .settings-hub-parking{display:none!important;}
  `;
  document.head.appendChild(style);

  const home = document.createElement('div');
  home.id = 'settingsHubHome';
  home.innerHTML = `
    <div class="card settings-backup-summary" id="settingsHubBackupStatus">
      <div class="settings-hub-backup-title">💾 Стан копій</div>
      <div class="settings-hub-backup-local" data-copy-local aria-live="polite"></div>
      <div class="mt-action-grid"><button type="button" class="btn btn-accent" id="settingsQuickDaily">📄 Без фото</button><button type="button" class="btn" id="settingsQuickFull">📦 З фото</button></div>
      <div class="settings-hub-backup-meta"><span data-copy-drive></span><span data-copy-password></span></div>
    </div>
    <div class="settings-hub-grid"></div>
  `;

  const page = document.createElement('div');
  page.id = 'settingsHubPage';
  page.className = 'hidden';
  page.innerHTML = `
    <div class="card settings-hub-head">
      <button type="button" class="btn btn-icon btn-sm" id="settingsHubBackBtn" aria-label="Назад до налаштувань">‹</button>
      <div class="settings-hub-head-copy">
        <div class="settings-hub-head-title" id="settingsHubPageTitle"></div>
        <div class="settings-hub-head-sub" id="settingsHubPageSub"></div>
      </div>
    </div>
    <div class="settings-hub-content" id="settingsHubContent"></div>
  `;

  const parking = document.createElement('div');
  parking.id = 'settingsHubParking';
  parking.className = 'settings-hub-parking';

  screen.insertBefore(home, version.nextSibling);
  screen.insertBefore(page, home.nextSibling);
  home.appendChild(version);
  screen.appendChild(parking);
  allDetails.forEach(details => parking.appendChild(details));

  const unmatched = allDetails.filter(details => !settingsHubSectionFor(details));
  const sections = SETTINGS_HUB_SECTIONS.slice();
  if(unmatched.length){
    sections.push({key:'other', icon:'🧩', title:'Інше', sub:'Інші параметри застосунку', match:[]});
  }

  const grid = home.querySelector('.settings-hub-grid');
  grid.innerHTML = sections.map(section => `
    <button type="button" class="card settings-hub-card" data-settings-hub="${section.key}">
      <span class="settings-hub-icon">${section.icon}</span>
      <span class="settings-hub-copy">
        <span class="settings-hub-title">${section.title}</span>
        <span class="settings-hub-sub">${section.sub}</span>
      </span>
      <span class="settings-hub-arrow">›</span>
    </button>
  `).join('');

  grid.addEventListener('click', e=>{
    const btn = e.target.closest('[data-settings-hub]');
    if(btn) openSettingsHubSection(btn.dataset.settingsHub);
  });
  page.querySelector('#settingsHubBackBtn').addEventListener('click', ()=>closeSettingsHubSection());
  home.querySelector('#settingsQuickDaily').addEventListener('click',async e=>{
    const btn=e.currentTarget;btn.disabled=true;
    try{await downloadExternalDailyBackup();}finally{btn.disabled=false;renderSettingsBackupStatus();}
  });
  home.querySelector('#settingsQuickFull').addEventListener('click',mtSettingsFullCopyChooser);
  if(typeof MutationObserver!=='undefined'){
    const observer=new MutationObserver(renderSettingsBackupStatus);
    ['monthlyDriveBackupStatus','backupPasswordChangeBtn'].forEach(id=>{
      const el=document.getElementById(id);if(el)observer.observe(el,{attributes:true,childList:true,characterData:true,subtree:true});
    });
  }
  window.addEventListener('popstate',event=>{
    if(settingsHubCurrentKey&&!event.state?.mtSettingsHub)closeSettingsHubSection(false);
    else if(event.state?.mtSettingsHub&&document.getElementById('screen-settings')?.classList.contains('active'))openSettingsHubSection(event.state.mtSettingsHub,false);
  });

  settingsHubInitialized = true;
  renderSettingsBackupStatus();
}

function openSettingsHubSection(key,recordHistory=true){
  key=({people:'address',telegram:'sync',ai:'sync',voice:'maps'})[key]||key;
  ensureSettingsHub();
  const home = document.getElementById('settingsHubHome');
  const page = document.getElementById('settingsHubPage');
  const content = document.getElementById('settingsHubContent');
  const parking = document.getElementById('settingsHubParking');
  if(!home || !page || !content || !parking) return;

  const screens=document.querySelector('main.screens');
  if(!settingsHubCurrentKey){settingsHubHomeScroll=screens?.scrollTop||0;}
  if(recordHistory&&document.getElementById('screen-settings')?.classList.contains('active')){
    if(history.state?.mtSettingsHub)history.replaceState({...history.state,mtSettingsHub:key},'');
    else history.pushState({...history.state,mtSettingsHub:key},'');
  }
  while(content.firstChild) parking.appendChild(content.firstChild);

  const section = SETTINGS_HUB_SECTIONS.find(item=>item.key===key);
  const candidates = Array.from(parking.querySelectorAll(':scope > details.card.acc-card'));
  const selected = key==='other'
    ? candidates.filter(details=>!settingsHubSectionFor(details))
    : candidates.filter(details=>settingsHubSectionFor(details)?.key===key);

  selected.sort((a,b)=>settingsHubCardOrder(a)-settingsHubCardOrder(b));
  selected.forEach(details=>{
    details.open = selected.length===1;
    content.appendChild(details);
  });

  document.getElementById('settingsHubPageTitle').textContent = section ? `${section.icon} ${section.title}` : '🧩 Інше';
  document.getElementById('settingsHubPageSub').textContent = section ? section.sub : 'Інші параметри застосунку';
  // NEW (💰 Ціни): список населених пунктів будується з довідника міст і заявок,
  // а вони змінюються протягом сесії (місто щойно додали в «Адреси», з'явилась
  // нова заявка). Тому розділ перемальовується щоразу при відкритті, інакше
  // показувався б застарілий знімок з моменту старту застосунку.
  if(typeof MTPricingUI !== 'undefined' && MTPricingUI) MTPricingUI.render();
  home.classList.add('hidden');
  document.getElementById('appVersionLabel').classList.add('hidden');
  page.classList.remove('hidden');
  settingsHubCurrentKey = key;

  if(screens) screens.scrollTop = 0;
}

function closeSettingsHubSection(recordHistory=true){
  const home = document.getElementById('settingsHubHome');
  const page = document.getElementById('settingsHubPage');
  const content = document.getElementById('settingsHubContent');
  const parking = document.getElementById('settingsHubParking');
  if(!home || !page || !content || !parking) return;

  while(content.firstChild) parking.appendChild(content.firstChild);
  page.classList.add('hidden');
  home.classList.remove('hidden');
  document.getElementById('appVersionLabel').classList.remove('hidden');
  settingsHubCurrentKey = '';
  renderSettingsBackupStatus();
  const screens = document.querySelector('main.screens');
  if(screens&&document.getElementById('screen-settings')?.classList.contains('active'))screens.scrollTop=settingsHubHomeScroll;
  if(recordHistory&&history.state?.mtSettingsHub)history.back();
}
function renderAddressSuggestionMenu(kind){
  const target=document.getElementById('f_'+kind);
  if(calcState?._voiceDirectoryOnly&&!globalThis.MTTicketVoice){
    const state=calcState;
    mtLoadTicketVoice().then(()=>{
      if(calcState===state&&document.activeElement===target)renderAddressSuggestionMenu(kind);
    }).catch(()=>{});
    return;
  }
  const cityInput=document.getElementById('f_city'),input=document.getElementById(kind==='city'?'f_city':'f_street'),menu=document.getElementById(kind==='city'?'citySuggestions':'streetSuggestions');
  if(!input||!menu||!globalThis.MTAddressSuggestions)return;
  if(calcState?._voiceDirectoryOnly){
    const chosen=calcState._voiceAddressSelection?.city;
    const query=(input.value.trim()||calcState._voiceAddressQueries?.[kind]||'').slice(0,110);
    const values=MTTicketVoice.draftOptions(kind,{city:cityInput.value,street:input.value,query,selectedCity:chosen});
    menu.replaceChildren(...values.map((item,i)=>{
      const button=document.createElement('button');
      button.type='button';button.setAttribute('role','option');
      button.dataset.addressSuggestion=kind;button.dataset.value=item.name;button.dataset.addressId=item.id;
      const aliases=(item.aliases||[]).slice(0,2).join(', ');
      const duplicate=values.some(o=>o.id!==item.id&&o.name===item.name);
      button.textContent=item.name+(aliases?' · '+aliases:'')+(duplicate?' (#'+(i+1)+')':'');
      return button;
    }));
  }else{
    const values=kind==='city'?MTAddressSuggestions.cities(settings,tickets,input.value):MTAddressSuggestions.streets(settings,tickets,cityInput?.value,input.value);
    menu.innerHTML=values.map(value=>`<button type="button" role="option" data-address-suggestion="${kind}" data-value="${escapeHtml(value)}">${escapeHtml(value)}</button>`).join('');
  }
  const values=menu.children;
  menu.classList.toggle('hidden',!values.length);input.setAttribute('aria-expanded',String(values.length>0));
  if(values.length)positionAddressSuggestionMenu(menu);
}
function positionAddressSuggestionMenu(menu){
  if(!menu||menu.classList.contains('hidden'))return;
  const input=document.querySelector(`[aria-controls="${menu.id}"]`),viewport=window.visualViewport;
  if(!input)return;
  const height=viewport?.height||window.innerHeight,visibleTop=viewport?.offsetTop||0;
  const tabbarTop=document.querySelector('nav.tabbar')?.getBoundingClientRect().top??window.innerHeight;
  const visibleBottom=Math.min(visibleTop+height,tabbarTop);
  const bottomInset=Math.max(0,window.innerHeight-visibleBottom);
  const maxHeight=Math.min(320,Math.max(0,visibleBottom-visibleTop-16)*.34);
  menu.style.setProperty('--address-suggestions-bottom',`${Math.ceil(bottomInset+8)}px`);
  menu.style.setProperty('--address-suggestions-max-height',`${Math.floor(maxHeight)}px`);
  const inputRect=input.getBoundingClientRect(),trayTop=visibleBottom-maxHeight-8;
  if(inputRect.top<visibleTop+8||inputRect.bottom>trayTop-8)input.scrollIntoView({block:'center',inline:'nearest'});
}
function repositionAddressSuggestionMenus(){document.querySelectorAll('.address-suggestions:not(.hidden)').forEach(positionAddressSuggestionMenu);}
function closeAddressSuggestionMenus(){['city','street'].forEach(kind=>{const input=document.getElementById(`f_${kind}`),menu=document.getElementById(`${kind}Suggestions`);menu?.classList.add('hidden');input?.setAttribute('aria-expanded','false');});}
