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
  {key:'address', icon:'📍', title:'Адреси', sub:'Міста та вулиці', match:['Міста','Вулиці']},
  {key:'calculator', icon:'🧮', title:'Калькулятор і ціни', sub:'Теги, матеріали, роботи, кабелі та тарифи', match:['Теги','Матеріали','Роботи з переліку','Типи кабелів','Ціни за замовчуванням','Ціни']},
  {key:'people', icon:'👷', title:'Люди і контакти', sub:'Майстри, напарники, швидкий набір, візитка й договір', match:['Напарники','Майстри','Візитка та договір','Швидкий набір']},
  {key:'sync', icon:'☁️', title:'Синхронізація', sub:'Google для заявок, змін і окремого звіту', match:['Синхронізація — Заявки','Синхронізація — Зміни','Звіт диспетчеру']},
  {key:'telegram', icon:'✈️', title:'Telegram', sub:'Диспетчери, архів і звіти', match:['Telegram-бот']},
  {key:'security', icon:'🔐', title:'Безпека', sub:'Пароль та відбиток пальця', match:['Захист входу']},
  {key:'data', icon:'💾', title:'Дані та резервні копії', sub:'Кошик, імпорт, експорт, карти і бекапи', match:['Кошик','Дані','Офлайн-карта','Вигляд міток карти','Супутникова карта','Щоденні бекапи']},
  {key:'voice', icon:'🎙', title:'Голос офлайн', sub:'Мовні пакети для заявок і лічильника', match:['Голос офлайн']},
  {key:'app', icon:'⚙️', title:'Застосунок', sub:'Ставка, тема та загальні параметри', match:['Параметри']},
  {key:'ai', icon:'🤖', title:'AI-асистент', sub:'Питання по заявках, режим READ-ONLY', match:['AI-асистент']},
];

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
  const summary = detailsEl.querySelector(':scope > summary');
  return summary ? summary.textContent.replace('▾','').trim() : '';
}

function settingsHubSectionFor(detailsEl){
  const text = settingsHubSummaryText(detailsEl);
  return SETTINGS_HUB_SECTIONS.find(section => section.match.some(part => text.includes(part))) || null;
}

function decorateSettingsHubSummaries(detailsList){
  detailsList.forEach(details=>{
    const summary = details.querySelector(':scope > summary');
    if(!summary || summary.dataset.hubIconized==='1') return;
    const text = summary.textContent.replace('▾','').trim();
    const match = SETTINGS_HUB_ITEM_ICONS.find(([part])=>text.includes(part));
    if(match && !text.startsWith(match[1])) summary.insertAdjacentText('afterbegin', `${match[1]} `);
    summary.dataset.hubIconized = '1';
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
    .settings-hub-grid{display:grid;grid-template-columns:1fr;gap:10px;}
    .settings-hub-card{width:100%;text-align:left;cursor:pointer;display:flex;align-items:center;gap:12px;padding:14px;background:var(--surface);color:var(--text);}
    .settings-hub-card:active{transform:scale(.985);}
    .settings-hub-icon{font-size:23px;line-height:1;width:32px;text-align:center;flex:0 0 32px;}
    .settings-hub-copy{min-width:0;flex:1;}
    .settings-hub-title{font-size:15px;font-weight:700;line-height:1.25;}
    .settings-hub-sub{font-size:12px;color:var(--text-dim);margin-top:3px;line-height:1.35;}
    .settings-hub-arrow{font-size:20px;color:var(--text-faint);}
    .settings-hub-head{display:flex;align-items:center;gap:10px;margin-bottom:12px;}
    .settings-hub-head-copy{min-width:0;flex:1;}
    .settings-hub-head-title{font-size:17px;font-weight:800;line-height:1.2;}
    .settings-hub-head-sub{font-size:12px;color:var(--text-dim);margin-top:2px;}
    .settings-hub-content > .acc-card{margin-bottom:10px;}
    #settingsHubPage{padding-bottom:calc(130px + env(safe-area-inset-bottom));}
    .settings-hub-content{padding-bottom:24px;}
    .settings-hub-parking{display:none!important;}
  `;
  document.head.appendChild(style);

  const home = document.createElement('div');
  home.id = 'settingsHubHome';
  home.innerHTML = `
    <div class="settings-hub-intro">Оберіть розділ — усі звичні налаштування залишилися на місці, тільки тепер вони згруповані.</div>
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
  page.querySelector('#settingsHubBackBtn').addEventListener('click', closeSettingsHubSection);

  settingsHubInitialized = true;
}

function openSettingsHubSection(key){
  ensureSettingsHub();
  const home = document.getElementById('settingsHubHome');
  const page = document.getElementById('settingsHubPage');
  const content = document.getElementById('settingsHubContent');
  const parking = document.getElementById('settingsHubParking');
  if(!home || !page || !content || !parking) return;

  while(content.firstChild) parking.appendChild(content.firstChild);

  const section = SETTINGS_HUB_SECTIONS.find(item=>item.key===key);
  const candidates = Array.from(parking.querySelectorAll(':scope > details.card.acc-card'));
  const selected = key==='other'
    ? candidates.filter(details=>!settingsHubSectionFor(details))
    : candidates.filter(details=>settingsHubSectionFor(details)?.key===key);

  selected.forEach(details=>{
    details.open = false;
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

  const screens = document.querySelector('main.screens');
  if(screens) screens.scrollTop = 0;
}

function closeSettingsHubSection(){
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

  const screens = document.querySelector('main.screens');
  if(screens) screens.scrollTop = 0;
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
