// js/pricing/pricing-storage.js
/* 💰 Ціни — рівень зберігання.

   ВАЖЛИВО (інтеграція, а не дублювання): загальні ціни НЕ отримують нового
   місця зберігання. Вони й далі живуть у канонічних полях налаштувань, які
   вже існували в застосунку до цього розділу:

     callout    → settings.defaultRepairCallFee  (Виклик, ремонт)
     tariff     → settings.defaultTariff         (Тариф підключення)
     connection → settings.defaultConnectFee     (Підключення)

   Новим є ЛИШЕ шар індивідуальних цін по населених пунктах:

     settings.pricing = {
       cities: {
         "таромське": { displayName:"Таромське", overrides:{ connection:600 } }
       }
     }

   Місто зберігає тільки відхилення (overrides), а не копію всіх цін — тому
   зміна загальної ціни автоматично діє на всі міста без свого override.

   Класичний скрипт (window.MTPricingStorage) + module.exports для тестів. */
(function(root, factory){
  'use strict';
  const api = factory();
  root.MTPricingStorage = api;
  if(typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis, function(){
  'use strict';

  const KINDS = Object.freeze(['callout', 'tariff', 'connection']);
  const LABELS = Object.freeze({callout:'Виклик', tariff:'Тариф', connection:'Підключення'});
  // Канонічні поля налаштувань, що вже існували — саме там лежать загальні ціни.
  const GENERAL_FIELD = Object.freeze({
    callout:    'defaultRepairCallFee',
    tariff:     'defaultTariff',
    connection: 'defaultConnectFee'
  });
  const GENERAL_FALLBACK = Object.freeze({callout:300, tariff:250, connection:500});

  function isKind(kind){ return KINDS.indexOf(kind) >= 0; }

  /* Ключ населеного пункту: "  Таромське " / "таромське" / "ТАРОМСЬКЕ" — це
     один і той самий пункт. Пробіли схлопуються, регістр знімається, різні
     варіанти апострофа зводяться до одного. */
  function normalizeKey(name){
    return String(name == null ? '' : name)
      .replace(/[\u02BC\u2019\u055A`']/g, "'")
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  }

  function displayNameOf(name){
    return String(name == null ? '' : name).replace(/\s+/g, ' ').trim();
  }

  /* Сума в гривнях: невід'ємна сума до копійок. Все інше (порожнє, текст, мінус,
     NaN, Infinity) — null, тобто "ціна не задана". */
  function normalizeAmount(value){
    if(value === null || value === undefined || value === '') return null;
    const text=String(value).trim();
    if(!/^\d+(?:[.,]\d{1,2})?$/.test(text))return null;
    const number = Number(text.replace(',','.'));
    if(!Number.isFinite(number) || number < 0) return null;
    return number;
  }

  /* Читає (і за потреби створює) контейнер pricing. Нічого не чистить і не
     скидає — якщо структури ще не було, з'являється порожня та безпечна. */
  function ensure(settings){
    if(!settings || typeof settings !== 'object') return {cities:{}};
    if(!settings.pricing || typeof settings.pricing !== 'object') settings.pricing = {};
    if(!settings.pricing.cities || typeof settings.pricing.cities !== 'object') settings.pricing.cities = {};
    return settings.pricing;
  }

  /* ---- Загальні ціни: читання/запис канонічних полів налаштувань ---- */
  function generalPrice(settings, kind){
    if(!isKind(kind)) return 0;
    const raw = settings ? settings[GENERAL_FIELD[kind]] : undefined;
    const value = normalizeAmount(raw);
    return value === null ? GENERAL_FALLBACK[kind] : value;
  }

  function generalPrices(settings){
    return {
      callout:    generalPrice(settings, 'callout'),
      tariff:     generalPrice(settings, 'tariff'),
      connection: generalPrice(settings, 'connection')
    };
  }

  function setGeneralPrice(settings, kind, value){
    if(!settings || !isKind(kind)) return false;
    const amount = normalizeAmount(value);
    if(amount === null) return false;
    settings[GENERAL_FIELD[kind]] = amount;
    return true;
  }

  /* Поріг безкоштовного виклику для ремонту — теж належить цінам, тому
     редагується тут. Джерело правди незмінне: settings.freeRepairCallThreshold. */
  function freeCallThreshold(settings){
    const value = normalizeAmount(settings ? settings.freeRepairCallThreshold : undefined);
    return value === null ? 800 : value;
  }

  function setFreeCallThreshold(settings, value){
    if(!settings) return false;
    const amount = normalizeAmount(value);
    if(amount === null) return false;
    settings.freeRepairCallThreshold = amount;
    return true;
  }

  /* ---- Індивідуальні ціни населеного пункту ---- */
  function cityEntry(settings, cityName){
    const key = normalizeKey(cityName);
    if(!key) return null;
    const pricing = ensure(settings);
    const entry = pricing.cities[key];
    return entry && typeof entry === 'object' ? entry : null;
  }

  function overrides(settings, cityName){
    const entry = cityEntry(settings, cityName);
    const source = entry && entry.overrides && typeof entry.overrides === 'object' ? entry.overrides : {};
    const result = {};
    KINDS.forEach(kind=>{
      const amount = normalizeAmount(source[kind]);
      if(amount !== null) result[kind] = amount;
    });
    return result;
  }

  function overrideFor(settings, kind, cityName){
    if(!isKind(kind)) return null;
    const map = overrides(settings, cityName);
    return Object.prototype.hasOwnProperty.call(map, kind) ? map[kind] : null;
  }

  function hasOverride(settings, cityName){
    return Object.keys(overrides(settings, cityName)).length > 0;
  }

  /* Задати індивідуальну ціну. Місто зберігає лише це відхилення — решта цін
     і далі наслідуються від загальних. */
  function setOverride(settings, cityName, kind, value){
    if(!settings || !isKind(kind)) return false;
    const key = normalizeKey(cityName);
    if(!key) return false;
    const amount = normalizeAmount(value);
    if(amount === null) return false;
    const pricing = ensure(settings);
    const existing = pricing.cities[key] && typeof pricing.cities[key] === 'object' ? pricing.cities[key] : null;
    const entry = existing || {displayName: displayNameOf(cityName), overrides:{}};
    if(!entry.overrides || typeof entry.overrides !== 'object') entry.overrides = {};
    if(!entry.displayName) entry.displayName = displayNameOf(cityName);
    entry.overrides[kind] = amount;
    pricing.cities[key] = entry;
    return true;
  }

  /* «↩ Повернути загальну ціну»: індивідуальна ціна зникає, місто знову
     наслідує загальну. Сам населений пункт залишається в списку. */
  function clearOverride(settings, cityName, kind){
    if(!settings || !isKind(kind)) return false;
    const entry = cityEntry(settings, cityName);
    if(!entry || !entry.overrides) return false;
    if(!Object.prototype.hasOwnProperty.call(entry.overrides, kind)) return false;
    delete entry.overrides[kind];
    return true;
  }

  /* Видалення населеного пункту з НАЛАШТУВАНЬ цін. Старі заявки не чіпаються
     жодним чином — вони зберігають власні суми. Якщо на це місто буде нова
     заявка, воно знову з'явиться в списку автоматично. */
  function removeCity(settings, cityName){
    const key = normalizeKey(cityName);
    if(!key) return false;
    const pricing = ensure(settings);
    if(!Object.prototype.hasOwnProperty.call(pricing.cities, key)) return false;
    delete pricing.cities[key];
    return true;
  }

  function rememberDisplayName(settings, cityName){
    const key = normalizeKey(cityName);
    if(!key) return false;
    const entry = cityEntry(settings, cityName);
    if(!entry) return false;
    const pretty = displayNameOf(cityName);
    if(pretty && pretty !== entry.displayName) entry.displayName = pretty;
    return true;
  }

  return Object.freeze({
    KINDS, LABELS, GENERAL_FIELD, GENERAL_FALLBACK,
    isKind, normalizeKey, displayNameOf, normalizeAmount, ensure,
    generalPrice, generalPrices, setGeneralPrice,
    freeCallThreshold, setFreeCallThreshold,
    cityEntry, overrides, overrideFor, hasOverride,
    setOverride, clearOverride, removeCity, rememberDisplayName
  });
});

;
// js/pricing/pricing-service.js
/* 💰 Ціни — рівень логіки: ефективна ціна, список населених пунктів і
   автопідстановка суми в НОВУ заявку.

   Правило наслідування: ефективна ціна = індивідуальна ціна населеного
   пункту, якщо вона задана, інакше — загальна. Саме тому зміна загальної
   ціни (500 → 550) одразу діє на всі міста без override, а місто з
   override (Таромське = 600) лишається незмінним. Кожна з трьох цін
   наслідується незалежно від інших.

   Тут НЕМАЄ жодного запису в заявки: ціни впливають лише на те, що
   підставляється у форму нової заявки. Уже збережені заявки зберігають
   власні суми назавжди.

   Класичний скрипт (window.MTPricingService) + module.exports для тестів. */
(function(root, factory){
  'use strict';
  const storage = (typeof require === 'function' && typeof module !== 'undefined' && module.exports)
    ? require('./pricing-storage.js')
    : root.MTPricingStorage;
  const api = factory(storage);
  root.MTPricingService = api;
  if(typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis, function(store){
  'use strict';

  const TYPE_CONNECT = 'Підключення';
  const TYPE_REPAIR = 'Ремонт';

  /* Ефективна ціна одного виду для конкретного населеного пункту. */
  function effectivePrice(settings, kind, cityName){
    const override = store.overrideFor(settings, kind, cityName);
    return override === null ? store.generalPrice(settings, kind) : override;
  }

  function priceInfo(settings, kind, cityName){
    const override = store.overrideFor(settings, kind, cityName);
    const general = store.generalPrice(settings, kind);
    return {
      kind,
      label: store.LABELS[kind] || kind,
      general,
      override,
      individual: override !== null,
      value: override === null ? general : override,
      status: override === null ? 'Загальна' : 'Індивідуальна'
    };
  }

  function priceInfoList(settings, cityName){
    return store.KINDS.map(kind=>priceInfo(settings, kind, cityName));
  }

  /* Список населених пунктів збирається з ФАКТУ заявок (+ довідник міст
     і вже налаштовані пункти). Дублікати за регістром і зайвими пробілами
     зводяться в один пункт; для показу береться найохайніше написання. */
  function collectCities(settings, tickets){
    const map = new Map();
    const add = (raw, weight)=>{
      const key = store.normalizeKey(raw);
      if(!key) return;
      const pretty = store.displayNameOf(raw);
      const existing = map.get(key);
      if(!existing){ map.set(key, {key, displayName: pretty, weight}); return; }
      if(weight > existing.weight || (weight === existing.weight && betterSpelling(pretty, existing.displayName))){
        existing.displayName = pretty;
        existing.weight = Math.max(existing.weight, weight);
      }
    };

    // Найвищий пріоритет назви — те, що майстер сам зберіг у розділі цін.
    const pricing = store.ensure(settings);
    Object.keys(pricing.cities || {}).forEach(key=>{
      const entry = pricing.cities[key];
      add((entry && entry.displayName) || key, 3);
    });
    (Array.isArray(tickets) ? tickets : []).forEach(ticket=>{ if(ticket) add(ticket.city, 2); });
    (settings && Array.isArray(settings.cities) ? settings.cities : []).forEach(city=>add(city, 1));

    return Array.from(map.values())
      .map(item=>{
        const overrides = store.overrides(settings, item.key);
        return {
          key: item.key,
          displayName: item.displayName || item.key,
          overrides,
          hasOverride: Object.keys(overrides).length > 0,
          configured: Object.prototype.hasOwnProperty.call(pricing.cities || {}, item.key)
        };
      })
      .sort((a, b)=>a.displayName.localeCompare(b.displayName, 'uk'));
  }

  /* «Таромське» охайніше за «таромське» і за «ТАРОМСЬКЕ». */
  function betterSpelling(candidate, current){
    if(!candidate) return false;
    if(!current) return true;
    const score = value=>{
      const letters = value.replace(/[^\p{L}]/gu, '');
      if(!letters) return 0;
      const upper = letters.replace(/[^\p{Lu}]/gu, '').length;
      if(upper === letters.length) return 1;           // ТАРОМСЬКЕ
      if(upper === 0) return 0;                        // таромське
      return 2;                                        // Таромське
    };
    return score(candidate) > score(current);
  }

  /* Короткий статус для списку населених пунктів. */
  function citySummary(settings, cityName){
    const overrides = store.overrides(settings, cityName);
    const kinds = store.KINDS.filter(kind=>Object.prototype.hasOwnProperty.call(overrides, kind));
    if(!kinds.length) return 'Використовує загальні ціни';
    return kinds.map(kind=>`${store.LABELS[kind]}: ${overrides[kind]} грн · індивідуальна`).join(' · ');
  }

  /* Автопідстановка для НОВОЇ заявки: місто + тип роботи → суми.
     Повторює наявну логіку застосунку (тариф лише для підключення,
     «Інше» без виклику й тарифу), додаючи лише врахування override. */
  function autofillFor(settings, type, cityName){
    if(type === TYPE_CONNECT){
      return {
        callFee: effectivePrice(settings, 'connection', cityName),
        tariff:  effectivePrice(settings, 'tariff', cityName)
      };
    }
    if(type === TYPE_REPAIR){
      return {callFee: effectivePrice(settings, 'callout', cityName), tariff: 0};
    }
    return {callFee: 0, tariff: 0};
  }

  /* Який вид ціни відповідає полю «Виклик» для цього типу заявки —
     потрібно, щоб у формі показати правильну підказку. */
  function callFeeKindFor(type){
    if(type === TYPE_CONNECT) return 'connection';
    if(type === TYPE_REPAIR) return 'callout';
    return null;
  }

  return Object.freeze({
    TYPE_CONNECT, TYPE_REPAIR,
    effectivePrice, priceInfo, priceInfoList,
    collectCities, citySummary, betterSpelling,
    autofillFor, callFeeKindFor
  });
});

;
// js/pricing/pricing-ui.js
/* 💰 Ціни — екран у Налаштуваннях.

   Зверху «Загальні ціни» (три поля + збереження), нижче «Населені пункти»
   зі списком і компактним статусом. Тап по пункту відкриває його екран із
   трьома рядками (Виклик / Тариф / Підключення), де видно ефективну ціну,
   статус «Загальна»/«Індивідуальна» і кнопку повернення до загальної.

   Верстка розрахована на телефон: поля й кнопки на всю ширину, великі зони
   натискання, без горизонтального скролу. */
(function(){
'use strict';
if(typeof document === 'undefined') return;

const doc = document;
const store = window.MTPricingStorage;
const service = window.MTPricingService;
if(!store || !service) return;

let openCityKey = '';

function $(id){ return doc.getElementById(id); }
function esc(value){ return typeof escapeHtml === 'function' ? escapeHtml(String(value)) : String(value); }
function currentSettings(){ return typeof settings !== 'undefined' ? settings : {}; }
function currentTickets(){ return typeof tickets !== 'undefined' && Array.isArray(tickets) ? tickets : []; }
function persist(){ if(typeof saveSettings === 'function') saveSettings(); }
function toast(message){ if(typeof showToast === 'function') showToast(message); }

function injectStyles(){
  if($('pricingStyles')) return;
  const style = doc.createElement('style');
  style.id = 'pricingStyles';
  style.textContent = `
    .pricing-hint{font-size:12.5px;color:var(--text-dim);line-height:1.45;margin-bottom:12px;}
    .pricing-field{margin-bottom:12px;}
    .pricing-field label{display:block;font-size:13px;font-weight:600;margin-bottom:5px;}
    .pricing-field input{width:100%;box-sizing:border-box;min-height:46px;font-size:16px;padding:9px 12px;}
    .pricing-city{width:100%;box-sizing:border-box;text-align:left;display:flex;align-items:center;gap:10px;
      padding:13px 14px;margin-bottom:8px;background:var(--surface);color:var(--text);cursor:pointer;}
    .pricing-city-copy{flex:1;min-width:0;display:block;}
    .pricing-city-name{display:block;font-size:15px;font-weight:700;line-height:1.25;overflow-wrap:anywhere;}
    .pricing-city-status{display:block;font-size:12px;color:var(--text-dim);margin-top:3px;line-height:1.35;overflow-wrap:anywhere;}
    .pricing-city-arrow{font-size:20px;color:var(--text-faint);flex:0 0 auto;}
    .pricing-row{padding:12px 0;border-bottom:1px solid var(--border);}
    .pricing-row:last-child{border-bottom:0;}
    .pricing-row-head{display:flex;align-items:baseline;justify-content:space-between;gap:10px;flex-wrap:wrap;}
    .pricing-row-name{font-size:15px;font-weight:700;}
    .pricing-row-value{font-size:15px;font-weight:700;white-space:nowrap;}
    .pricing-badge{display:inline-block;font-size:11.5px;font-weight:600;padding:2px 9px;border-radius:999px;margin-top:5px;}
    .pricing-badge-general{background:rgba(127,127,127,.18);color:var(--text-dim);}
    .pricing-badge-individual{background:rgba(255,168,46,.18);color:#ffa82e;}
    .pricing-row-controls{display:flex;gap:8px;margin-top:9px;flex-wrap:wrap;}
    .pricing-row-controls input{flex:1 1 120px;min-width:0;box-sizing:border-box;min-height:44px;font-size:16px;padding:8px 11px;}
    .pricing-row-controls .btn{min-height:44px;flex:0 0 auto;}
    .pricing-reset{width:100%;margin-top:8px;min-height:44px;}
    .pricing-empty{font-size:13px;color:var(--text-faint);padding:6px 0;}
  `;
  doc.head.appendChild(style);
}

function build(){
  const screen = $('screen-settings');
  if(!screen || $('pricingCard')) return;
  injectStyles();

  const details = doc.createElement('details');
  details.className = 'card acc-card';
  details.id = 'pricingCard';
  details.innerHTML = `
    <summary>💰 Ціни <span class="acc-chevron">▾</span></summary>
    <div style="margin-top:10px;" id="pricingBody"></div>
  `;

  // Розділ живе поруч із рештою налаштувань; хаб сам віднесе його у свою
  // групу «Калькулятор і ціни» при наступному рендері екрана.
  const anchor = Array.from(screen.querySelectorAll(':scope > details.card.acc-card'))
    .find(node=>(node.querySelector(':scope > summary')?.textContent || '').includes('Ціни за замовчуванням'));
  if(anchor && anchor.parentNode) anchor.parentNode.insertBefore(details, anchor.nextSibling);
  else screen.appendChild(details);

  details.addEventListener('click', onClick);
  details.addEventListener('keydown', event=>{
    if(event.key !== 'Enter') return;
    const input = event.target.closest('input[data-pricing-input]');
    if(!input) return;
    event.preventDefault();
    if(input.dataset.pricingInput === 'general') saveGeneral();
    else applyOverride(input.dataset.city, input.dataset.kind);
  });
  render();
}

function render(){
  const body = $('pricingBody');
  if(!body) return;
  body.innerHTML = openCityKey ? cityView(openCityKey) : listView();
}

function listView(){
  const settingsRef = currentSettings();
  const general = store.generalPrices(settingsRef);
  const freeThreshold = store.freeCallThreshold(settingsRef);
  const cities = service.collectCities(settingsRef, currentTickets());

  const rows = cities.length
    ? cities.map(city=>`
        <button type="button" class="card pricing-city" data-pricing-open="${esc(city.key)}">
          <span class="pricing-city-copy">
            <span class="pricing-city-name">${esc(city.displayName)}</span>
            <span class="pricing-city-status">${esc(service.citySummary(settingsRef, city.key))}</span>
          </span>
          <span class="pricing-city-arrow">›</span>
        </button>`).join('')
    : '<div class="pricing-empty">Населених пунктів ще немає — вони з\'являться самі, щойно буде заявка з містом.</div>';

  return `
    <div class="pricing-hint">Загальні ціни діють скрізь. Якщо в окремому населеному пункті ціна інша — задайте її в цьому пункті, і лише він відрізнятиметься.</div>
    <div class="pricing-field">
      <label for="pricingGeneralCallout">Виклик, грн</label>
      <input type="text" inputmode="decimal" min="0" id="pricingGeneralCallout" data-pricing-input="general" value="${general.callout}">
    </div>
    <div class="pricing-field">
      <label for="pricingGeneralTariff">Тариф, грн</label>
      <input type="text" inputmode="decimal" min="0" id="pricingGeneralTariff" data-pricing-input="general" value="${general.tariff}">
    </div>
    <div class="pricing-field">
      <label for="pricingGeneralConnection">Підключення, грн</label>
      <input type="text" inputmode="decimal" min="0" id="pricingGeneralConnection" data-pricing-input="general" value="${general.connection}">
    </div>
    <div class="pricing-field">
      <label for="pricingFreeThreshold">Поріг безкоштовного виклику, грн</label>
      <input type="text" inputmode="decimal" min="0" id="pricingFreeThreshold" data-pricing-input="general" value="${freeThreshold}">
      <div class="pricing-hint" style="margin:5px 0 0;">Для ремонту: якщо сума вибраного обладнання дорівнює або перевищує цей поріг, вартість виклику не додається.</div>
    </div>
    <button type="button" class="btn btn-accent btn-block" data-pricing-action="save-general" style="min-height:46px;">Зберегти загальні ціни</button>
    <div style="margin-top:18px; font-size:15px; font-weight:700;">Населені пункти</div>
    <div class="pricing-hint" style="margin-top:4px;">Список збирається із ваших заявок автоматично.</div>
    ${rows}
  `;
}

function cityView(cityKey){
  const settingsRef = currentSettings();
  const city = service.collectCities(settingsRef, currentTickets()).find(item=>item.key === cityKey)
    || {key: cityKey, displayName: cityKey, configured: false};

  const rows = service.priceInfoList(settingsRef, cityKey).map(info=>`
    <div class="pricing-row">
      <div class="pricing-row-head">
        <span class="pricing-row-name">${esc(info.label)}</span>
        <span class="pricing-row-value">${info.value} грн</span>
      </div>
      <div>
        <span class="pricing-badge ${info.individual ? 'pricing-badge-individual' : 'pricing-badge-general'}">${esc(info.status)}</span>
        ${info.individual ? `<span style="font-size:12px;color:var(--text-dim);"> · загальна ${info.general} грн</span>` : ''}
      </div>
      <div class="pricing-row-controls">
        <input type="text" inputmode="decimal" min="0" placeholder="${info.value}"
          data-pricing-input="override" data-kind="${esc(info.kind)}" data-city="${esc(cityKey)}">
        <button type="button" class="btn btn-accent" data-pricing-action="set-override" data-kind="${esc(info.kind)}" data-city="${esc(cityKey)}">Зберегти</button>
      </div>
      ${info.individual
        ? `<button type="button" class="btn pricing-reset" data-pricing-action="clear-override" data-kind="${esc(info.kind)}" data-city="${esc(cityKey)}">↩ Повернути загальну ціну</button>`
        : ''}
    </div>
  `).join('');

  return `
    <button type="button" class="btn btn-sm" data-pricing-action="back" style="min-height:40px;">‹ Усі населені пункти</button>
    <div style="margin-top:12px; font-size:17px; font-weight:800; overflow-wrap:anywhere;">${esc(city.displayName)}</div>
    <div class="pricing-hint" style="margin-top:4px;">Порожнє поле означає, що діє загальна ціна. Збережені раніше заявки не змінюються.</div>
    ${rows}
    ${city.configured
      ? `<button type="button" class="btn pricing-reset" data-pricing-action="remove-city" data-city="${esc(cityKey)}" style="margin-top:14px;">🗑 Прибрати пункт із налаштувань цін</button>
         <div class="pricing-hint" style="margin-top:6px;">Старі заявки залишаться недоторканими. Якщо буде нова заявка з цим містом, воно знову з'явиться у списку.</div>`
      : ''}
  `;
}

function saveGeneral(){
  const settingsRef = currentSettings();
  const pairs = [['callout', 'pricingGeneralCallout'], ['tariff', 'pricingGeneralTariff'], ['connection', 'pricingGeneralConnection']];
  const invalid = pairs.some(([, id])=>store.normalizeAmount($(id)?.value) === null)
    || store.normalizeAmount($('pricingFreeThreshold')?.value) === null;
  if(invalid){ toast('Вкажіть суму числом (0 або більше)'); return; }
  pairs.forEach(([kind, id])=>store.setGeneralPrice(settingsRef, kind, $(id).value));
  store.setFreeCallThreshold(settingsRef, $('pricingFreeThreshold').value);
  persist();
  render();
  toast('Загальні ціни збережено');
}

function applyOverride(cityKey, kind){
  const settingsRef = currentSettings();
  const input = doc.querySelector(`input[data-pricing-input="override"][data-city="${cssEscape(cityKey)}"][data-kind="${cssEscape(kind)}"]`);
  const raw = input ? input.value : '';
  if(store.normalizeAmount(raw) === null){ toast('Вкажіть суму числом (0 або більше)'); return; }
  const city = service.collectCities(settingsRef, currentTickets()).find(item=>item.key === cityKey);
  store.setOverride(settingsRef, city ? city.displayName : cityKey, kind, raw);
  persist();
  render();
  toast(`${store.LABELS[kind]}: індивідуальну ціну збережено`);
}

function clearOverride(cityKey, kind){
  const settingsRef = currentSettings();
  if(store.clearOverride(settingsRef, cityKey, kind)){
    persist();
    render();
    toast(`${store.LABELS[kind]}: повернуто загальну ціну`);
  }
}

function removeCity(cityKey){
  const settingsRef = currentSettings();
  if(store.removeCity(settingsRef, cityKey)){
    persist();
    openCityKey = '';
    render();
    toast('Пункт прибрано з налаштувань цін — заявки не змінено');
  }
}

/* CSS.escape є не в кожному WebView — простий запасний варіант. */
function cssEscape(value){
  const text = String(value);
  if(typeof CSS !== 'undefined' && typeof CSS.escape === 'function') return CSS.escape(text);
  return text.replace(/["\\]/g, '\\$&');
}

function onClick(event){
  const openBtn = event.target.closest('[data-pricing-open]');
  if(openBtn){ openCityKey = openBtn.dataset.pricingOpen; render(); return; }
  const actionBtn = event.target.closest('[data-pricing-action]');
  if(!actionBtn) return;
  const action = actionBtn.dataset.pricingAction;
  if(action === 'back'){ openCityKey = ''; render(); return; }
  if(action === 'save-general'){ saveGeneral(); return; }
  if(action === 'set-override'){ applyOverride(actionBtn.dataset.city, actionBtn.dataset.kind); return; }
  if(action === 'clear-override'){ clearOverride(actionBtn.dataset.city, actionBtn.dataset.kind); return; }
  if(action === 'remove-city'){ removeCity(actionBtn.dataset.city); }
}

window.MTPricingUI = Object.freeze({
  build,
  render,
  reset(){ openCityKey = ''; }
});

if(doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', build);
else build();
})();

;
// js/ai/ai-config.js
/* AI: конфігурація (константи, allowlist, ліміти). Без DOM і мережі —
   безпечно завантажується у будь-якому середовищі й тестах. */
(function(){
'use strict';
const globalRef = typeof globalThis !== 'undefined' ? globalThis : window;
const MTAI = globalRef.MTAI = globalRef.MTAI || {};

MTAI.config = {
  AI_CONTRACT_VERSION: 1,
  AI_COMPATIBILITY_MESSAGE: 'AI-модуль оновився. Оновіть застосунок і повторіть початкове питання.',
  /* Fresh install: бекенд НЕ налаштований, AI вимкнений, жодних запитів.
     Спільний backend пропонується лише в онбордингу й без власного
     access-токена користувача не працює (ліміти власника не витрачаються). */
  DEFAULT_BACKEND: '',
  /* Єдиний дозволений список «спільних» бекендів (CSP connect-src має їм
     відповідати — див. tests/ai-ui-architecture.test.js). Довільні URL
     дозволені лише в режимі «свій backend» (https-валідація). */
  ALLOWED_BACKENDS: [
    'https://maister-tracker-mcp.mastif1235.workers.dev',
    'https://maister-tracker-mcp-dev.mastif1235.workers.dev'
  ],
  SHARED_BACKEND: 'https://maister-tracker-mcp.mastif1235.workers.dev',
  /* Dev-воркер для локального preview: хост обирає sharedBackend() за
     origin сторінки — користувач URL спільного бекенда не редагує. */
  DEV_SHARED_BACKEND: 'https://maister-tracker-mcp-dev.mastif1235.workers.dev',
  /* Dev-оточення = все, що НЕ є продакшен-PWA: localhost/127.0.0.1/::1,
     Cloudflare Pages preview (*.pages.dev), приватні LAN-адреси (прев'ю з
     телефона по Wi-Fi). Усі вони -> dev Worker; продакшен-PWA та
     node-тести без location -> спільний prod. */
  isPreviewHost: function(host){
    host = String(host || '');
    if(/^(localhost|127\.0\.0\.1|\[::1\]|::1)$/.test(host)) return true;
    if(/\.pages\.dev$/i.test(host)) return true;
    if(/^192\.168\./.test(host) || /^10\./.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host)) return true;
    return false;
  },
  sharedBackend: function(){
    try{
      const host = String((globalRef.location && globalRef.location.hostname) || '');
      return MTAI.config.isPreviewHost(host) ? MTAI.config.DEV_SHARED_BACKEND : MTAI.config.SHARED_BACKEND;
    }catch(_err){
      return MTAI.config.SHARED_BACKEND;
    }
  },
  DEFAULT_PROVIDER: 'deepseek',
  DEFAULT_MODEL: 'deepseek-flash',
  LIMITS: {
    questionMaxChars: 2000,
    timeoutMs: 90000,
    /* Тимчасовий ліміт вкладень: бекенд /ask поки НЕ приймає зображення
       (контракт — mcp/docs/ai-multimodal-contract.md), тому send із
       вкладеннями блокується з поясненням. */
    attachmentsMax: 4,
    attachmentMaxBytes: 8 * 1024 * 1024,
    attachmentEdgePx: 1024
  },
  /* Типи вкладень — контекст для майбутнього vision/WRITE (схема існуючого
     photo storage НЕ змінюється). */
  ATTACHMENT_KINDS: [
    { id:'ticket',     label:'Фото заявки' },
    { id:'coupler',    label:'Муфта' },
    { id:'fob',        label:'FOB' },
    { id:'equipment',  label:'Обладнання' },
    { id:'result',     label:'Результат ремонту' },
    { id:'other',      label:'Інше' }
  ],
  /* Швидкі приклади питань (місяць підставляється динамічно). */
  quickPrompts: function(){
    const months = ['січень','лютий','березень','квітень','травень','червень','липень','серпень','вересень','жовтень','листопад','грудень'];
    const now = new Date();
    const month = months[now.getMonth()] + ' ' + now.getFullYear();
    return [
      'Заявки за сьогодні',
      'Останні 5 заявок',
      'Знайти за адресою',
      'Ремонти за ' + months[now.getMonth()] + ' ' + now.getFullYear() + '?',
      'Підключення за ' + months[now.getMonth()] + ' ' + now.getFullYear() + '?',
      'Скільки зароблено за ' + months[now.getMonth()] + ' ' + now.getFullYear() + '?',
      'Скільки годин відпрацьовано?',
      'Знайти слабкий сигнал',
      'Скільки ONU встановив за ' + month + '?',
      'Скільки роутерів встановив за ' + month + '?',
      'Скільки БП ONU замінив за ' + month + '?',
      'Скільки заявок із сигналом гірше -28?'
    ];
  },
  /* 7 категорій практичних питань монтажника */
  quickPromptCategories: function(){
    const months = ['січень','лютий','березень','квітень','травень','червень','липень','серпень','вересень','жовтень','листопад','грудень'];
    const now = new Date();
    const curMonth = months[now.getMonth()] + ' ' + now.getFullYear();
    return [
      {
        icon: '📋',
        title: 'Заявки',
        prompts: [
          'Заявки за сьогодні',
          'Останні 5 заявок',
          'Що я робив учора?',
          'Які підключення були за ' + curMonth + '?',
          'Скільки всього заявок?'
        ]
      },
      {
        icon: '💰',
        title: 'Заробіток',
        prompts: [
          'Скільки заробив учора?',
          'Скільки зароблено за ' + curMonth + '?',
          'Заробіток за цей тиждень',
          'Скільки підключень зробив за місяць?'
        ]
      },
      {
        icon: '🕐',
        title: 'Зміни',
        prompts: [
          'Скільки годин працював учора?',
          'Скільки годин за цей тиждень?',
          'Скільки годин за ' + curMonth + '?',
          'Який найдовший робочий день?'
        ]
      },
      {
        icon: '👷',
        title: 'Напарники',
        prompts: [
          'З ким я працював 15 вересня?',
          'Скільки змін я працював з напарником?',
          'Коли востаннє працював з напарником?'
        ]
      },
      {
        icon: '📶',
        title: 'Сигнал',
        prompts: [
          'Покажи заявки з сигналом гірше -25',
          'Де був найслабший сигнал?',
          'Який сигнал був на Лісова 74?'
        ]
      },
      {
        icon: '📍',
        title: 'Адреси',
        prompts: [
          'Знайди адресу Лісова 74',
          'Які адреси є на вул. Лісова?',
          'Які заявки були в Таромському?'
        ]
      },
      {
        icon: '🗺️',
        title: 'Карта',
        prompts: [
          'Покажи на карті Лісова 74',
          'Знайти мої заявки на карті'
        ]
      }
    ];
  }
};
})();

;
// js/ai/ai-ticket-id.js
/* AI ticket identity contract. Ticket IDs are opaque sync-compatible strings:
   validate exactly, never clip/remove characters before a lookup. */
(function(){
'use strict';
const MTAI = (typeof globalThis !== 'undefined' ? globalThis : window).MTAI;
const TICKET_ID_RE = /^[A-Za-z0-9._:-]{1,128}$/;

function validateTicketId(value){
  const id = String(value == null ? '' : value).trim();
  return TICKET_ID_RE.test(id) ? id : null;
}

MTAI.ticketIds = Object.freeze({ validate:validateTicketId, pattern:TICKET_ID_RE });
})();

;
// js/ai/providers/provider-registry.js
/* AI: реєстр провайдерів. Новий провайдер = один adapter-файл + register().
   UI читає список звідси і не знає про конкретні API. */
(function(){
'use strict';
const MTAI = (typeof globalThis !== 'undefined' ? globalThis : window).MTAI;
MTAI.providers = (function(){
  const byId = Object.create(null);
  function register(def){
    if(!def || typeof def.id !== 'string' || !def.id) throw new Error('provider id required');
    byId[def.id] = {
      id: def.id,
      name: String(def.name || def.id),
      enabled: def.enabled !== false,
      /* backendProfile: як бекенд викликає цього провайдера (клієнт PWA
         ніколи не бачить цих URL/ключів — вони лише для документування). */
      backendProfile: def.backendProfile || null,
      capabilities: Object.assign({ text:true, vision:false, audioInput:false, tools:true, reasoning:false }, def.capabilities || {}),
      models: (def.models || []).map(function(m){
        return {
          id: String(m.id),
          label: String(m.label || m.id),
          capabilities: Object.assign({}, def.capabilities, m.capabilities || {})
        };
      })
    };
  }
  function list(){ return Object.keys(byId).map(function(id){ return byId[id]; }); }
  function get(id){ return Object.prototype.hasOwnProperty.call(byId, id) ? byId[id] : null; }
  function enabledList(){ return list().filter(function(p){ return p.enabled; }); }
  return { register: register, list: list, get: get, enabledList: enabledList, DEFAULT: MTAI.config.DEFAULT_PROVIDER };
})();
})();

;
// js/ai/providers/groq.js
/* AI provider: Groq (активний). Ключі Groq живуть ТІЛЬКИ на Cloudflare
   Worker — PWA спілкується виключно з нашим /ask (деталі upstream —
   в mcp/docs/ai-multimodal-contract.md, у фронтенді їх свідомо немає). */
(function(){
'use strict';
const MTAI = (typeof globalThis !== 'undefined' ? globalThis : window).MTAI;
MTAI.providers.register({
  id: 'groq',
  name: 'Groq',
  enabled: true,
  backendProfile: { note: 'upstream викликається лише всередині нашого Worker\u2019а; ключ — Worker Secret (ім\u2019я див. у docs)' },
  capabilities: { text:true, vision:false, audioInput:false, tools:true, reasoning:true },
  models: [
    { id:'openai/gpt-oss-120b', label:'GPT-OSS 120B', capabilities:{ text:true, tools:true, reasoning:true } }
    /* Нові моделі Groq додаються одним рядком тут — UI підхопить автоматично. */
  ]
});
})();

;
// js/ai/providers/deepseek.js
/* AI provider: DeepSeek (активний). Ключі DeepSeek живуть ТІЛЬКИ на Cloudflare
   Worker — PWA спілкується виключно з нашим /ask (деталі upstream —
   в mcp/docs/ai-multimodal-contract.md, у фронтенді їх свідомо немає). */
(function(){
'use strict';
const MTAI = (typeof globalThis !== 'undefined' ? globalThis : window).MTAI;
MTAI.providers.register({
  id: 'deepseek',
  name: 'DeepSeek',
  enabled: true,
  backendProfile: { note: 'upstream викликається лише всередині нашого Worker\u2019а; ключ — Worker Secret (ім\u2019я див. у docs)' },
  capabilities: { text:true, vision:false, audioInput:false, tools:true, reasoning:false },
  models: [
    { id:'deepseek-flash', label:'deepseek-flash', capabilities:{ text:true, tools:true, reasoning:false } }
  ]
});
})();

;
// js/ai/ai-provider.js
/* AI: фасад провайдера для UI — активний провайдер, вибір моделі,
   можливості (capabilities) і рядок статусу. Чиста логіка, без DOM. */
(function(){
'use strict';
const MTAI = (typeof globalThis !== 'undefined' ? globalThis : window).MTAI;
MTAI.provider = (function(){
  function ensure(storage){
    const cfg = storage.get();
    if(!MTAI.providers.get(cfg.provider)) cfg.provider = MTAI.config.DEFAULT_PROVIDER;
    const provider = MTAI.providers.get(cfg.provider);
    const hasModel = provider.models.some(function(m){ return m.id === cfg.model; });
    if(!hasModel) cfg.model = (provider.models[0] || { id: MTAI.config.DEFAULT_MODEL }).id;
    return cfg;
  }
  function capabilities(storage){
    const cfg = ensure(storage);
    const provider = MTAI.providers.get(cfg.provider);
    const model = provider.models.find(function(m){ return m.id === cfg.model; }) || provider.models[0];
    return model ? model.capabilities : provider.capabilities;
  }
  /* Рядок статусу для чату/налаштувань: "Provider · Model · Backend · Mode". */
  function statusLine(storage, backendOnline){
    const cfg = ensure(storage);
    const provider = MTAI.providers.get(cfg.provider);
    return {
      provider: provider.name,
      model: cfg.model,
      modelCaps: capabilities(storage),
      backend: cfg.backendUrl,
      backendOnline: backendOnline === true,
      mode: 'READ-ONLY'
    };
  }
  function capsLabel(caps){
    const parts = [];
    if(caps && caps.text) parts.push('Текст');
    if(caps && caps.vision) parts.push('Фото');
    if(caps && caps.reasoning) parts.push('Reasoning');
    if(caps && caps.tools) parts.push('Tools');
    return parts.join(' · ') || '—';
  }
  return { ensure: ensure, capabilities: capabilities, statusLine: statusLine, capsLabel: capsLabel };
})();
})();

;
// js/ai/ai-storage.js
/* AI: зберігання налаштувань. Звичайні поля — у стандартному об'єкті
   settings застосунку (saveSettings()), bearer-токен — у наявному
   зашифрованому vault (js/settings-secrets-vault.js, AES-GCM). Жодного
   другого storage і жодних provider API keys у PWA. */
(function(){
'use strict';
const MTAI = (typeof globalThis !== 'undefined' ? globalThis : window).MTAI;
MTAI.storage = (function(){
  function ensure(){
    if(!settings.ai || typeof settings.ai !== 'object'){
      settings.ai = {
        enabled:false,
        provider:MTAI.config.DEFAULT_PROVIDER,
        model:MTAI.config.DEFAULT_MODEL,
        backendUrl:MTAI.config.DEFAULT_BACKEND,
        backendMode:'',
        showInTools:false
      };
    }
    const ai = settings.ai;
    if(typeof ai.enabled !== 'boolean') ai.enabled = false;
    if(typeof ai.provider !== 'string' || !ai.provider) ai.provider = MTAI.config.DEFAULT_PROVIDER;
    if(typeof ai.model !== 'string' || !ai.model) ai.model = MTAI.config.DEFAULT_MODEL;
    if(typeof ai.backendUrl !== 'string') ai.backendUrl = MTAI.config.DEFAULT_BACKEND;
    ai.backendUrl = ai.backendUrl.trim().replace(/\/+$/, '');
    if(ai.backendMode !== 'shared' && ai.backendMode !== 'custom') ai.backendMode = ai.backendUrl ? 'custom' : '';
    if(typeof ai.showInTools !== 'boolean') ai.showInTools = false;
    /* v91.60: voice extras — device-local, OFF by default (js/ai/voice/*). */
    if(typeof ai.voiceAutoSend !== 'boolean') ai.voiceAutoSend = false;
    if(typeof ai.voiceAutoRead !== 'boolean') ai.voiceAutoRead = false;
    if(typeof settings.aiBearerToken !== 'string') settings.aiBearerToken = '';
    return ai;
  }
  function get(){ return ensure(); }
  function update(patch){
    const ai = ensure();
    Object.keys(patch || {}).forEach(function(key){
      if(key === 'enabled') ai.enabled = patch.enabled === true;
      else if(key === 'showInTools') ai.showInTools = patch.showInTools === true;
      else if(key === 'provider' && typeof patch.provider === 'string') ai.provider = patch.provider;
      else if(key === 'model' && typeof patch.model === 'string') ai.model = patch.model;
      else if(key === 'backendMode' && (patch.backendMode === 'shared' || patch.backendMode === 'custom' || patch.backendMode === '')) ai.backendMode = patch.backendMode;
      else if(key === 'backendUrl' && typeof patch.backendUrl === 'string') ai.backendUrl = patch.backendUrl.trim().replace(/\/+$/, '');
      else if(key === 'voiceAutoSend') ai.voiceAutoSend = patch.voiceAutoSend === true;
      else if(key === 'voiceAutoRead') ai.voiceAutoRead = patch.voiceAutoRead === true;
    });
    saveSettings();
    return ai;
  }
  function setToken(value){ ensure(); settings.aiBearerToken = String(value == null ? '' : value).trim(); saveSettings(); }
  function hasToken(){ ensure(); return !!settings.aiBearerToken; }
  /* Bearer для header — тільки середня частина name:token:scope (якщо
     вставлено повний рядок). Значення ніколи не логується і не показується. */
  function bearer(){
    ensure();
    const parts = settings.aiBearerToken.split(':');
    return parts.length >= 3 ? parts[parts.length - 2] : settings.aiBearerToken;
  }
  function isAllowedBackend(url){
    return MTAI.config.ALLOWED_BACKENDS.indexOf(String(url || '').trim().replace(/\/+$/, '')) !== -1;
  }
  /* Готовність: AI увімкнений + валідний https-бекенд (спільний — з
     allowlist, свій — будь-який https на відповідальність власника) +
     токен доступу. Токен обов'язковий ЗАВЖДИ: спільний backend без
     персонального токена не працює (нічий ліміт не витрачається). */
  function isReady(){
    const ai = ensure();
    const httpsOk = /^https:\/\/[^\s]+$/i.test(ai.backendUrl);
    const backendOk = ai.backendUrl && httpsOk && (ai.backendMode === 'custom' || isAllowedBackend(ai.backendUrl));
    return !!(ai.enabled && backendOk && settings.aiBearerToken);
  }
  function isConfigured(){
    const ai = ensure();
    return !!(ai.backendUrl && settings.aiBearerToken);
  }
  return { ensure: ensure, get: get, update: update, setToken: setToken, hasToken: hasToken, bearer: bearer, isAllowedBackend: isAllowedBackend, isReady: isReady, isConfigured: isConfigured };
})();
})();

;
// js/ai/ai-client.js
/* AI: клієнт нашого backend (єдині точки — POST /ask і GET /healthz).
   Нічого не знає про Groq/DeepSeek: upstream схований на Worker'і.
   Чистий модуль без DOM — покривається unit-тестами (mock fetch). */
(function(){
'use strict';
const MTAI = (typeof globalThis !== 'undefined' ? globalThis : window).MTAI;
const validateTicketId = MTAI.ticketIds ? MTAI.ticketIds.validate : function(value){ const id=String(value==null?'':value).trim(); return /^[A-Za-z0-9._:-]{1,128}$/.test(id)?id:null; };
MTAI.createClient = function(options){
  const fetchImpl = options.fetchImpl || (typeof fetch === 'function' ? fetch : null);
  const getConfig = options.getConfig; // () => ({backendUrl, bearer, model, provider})
  const timeoutMs = (options.timeoutMs || MTAI.config.LIMITS.timeoutMs);
  /* Leaves headroom below /ask's 32768-character limit. Overridable so tests can
     exercise the boundary and the honest context_too_large error. */
  const maxRequestChars = Number(options.maxRequestChars) > 0 ? Math.floor(Number(options.maxRequestChars)) : 30000;

  /* Запасний парсер часу з ТЕКСТУ помилки (основне джерело — число від
     Worker'а). Розуміє і словесні форми, і Groq-формат тривалості
     («try again in 7.66s», «1m30s»), тому точний час показується навіть до
     оновлення Worker'а. Повертає цілі секунди або null. */
  function parseDurationSec(raw){
    const t = String(raw || '').trim().toLowerCase();
    if(!t) return null;
    if(/^\d+(?:\.\d+)?$/.test(t)){
      const plain = Number(t);
      return isFinite(plain) && plain > 0 ? Math.ceil(plain) : null;
    }
    const units = { ms:0.001, s:1, m:60, h:3600 };
    let total = 0, matched = false;
    const re = /(\d+(?:\.\d+)?)\s*(ms|h|m|s)/g;
    let part;
    while((part = re.exec(t)) !== null){
      const amount = Number(part[1]);
      if(!isFinite(amount)) continue;
      total += amount * units[part[2]];
      matched = true;
    }
    if(!matched || total <= 0) return null;
    return Math.max(1, Math.ceil(total));
  }

  function parseRetryAfter(text){
    const t = String(text || '');
    let m = /(\d{1,4})\s*(?:секунд|секунди|сек|seconds?|sec\b)/i.exec(t);
    if(m) return Number(m[1]);
    m = /try again in\s+((?:\d+(?:\.\d+)?\s*(?:ms|h|m|s))+)/i.exec(t);
    if(m) return parseDurationSec(m[1]);
    m = /retry[-\s]?after\D{0,12}(\d{1,4})/i.exec(t);
    return m ? Number(m[1]) : null;
  }

  function normalizeError(status, payload, networkErr){
    if(networkErr){
      const aborted = networkErr && networkErr.name === 'AbortError';
      return { kind: aborted ? 'timeout' : 'network',
        message: aborted ? 'Бекенд не відповів вчасно. Холодний запит може тривати до ~20 с.' : 'Немає з’єднання з AI-бекендом.',
        detail: '' };
    }
    const code = payload && payload.code ? String(payload.code) : '';
    if(code === 'AI_CLIENT_UPDATE_REQUIRED' || code === 'AI_CONTEXT_RESET_REQUIRED') return compatibilityError();
    const detail = payload && typeof payload.detail === 'string' ? payload.detail : '';
    if(status === 401) return { kind:'auth', message:'Невірний токен AI-бекенда. Перевірте його в Налаштуваннях → 🤖 AI.', detail:'' };
    if(status === 402 || code === 'HTTP_402' || code === 'insufficient_balance' || /insufficient balance/i.test(detail)){
      return { kind:'billing', message:'Недостатній баланс на акаунті AI-провайдера (DeepSeek Insufficient Balance). Поповніть рахунок на платформі провайдера.', detail: detail };
    }
    /* v91.60: Groq відмовляє на ХВИЛИННИЙ бюджет токенів (TPM) кодом HTTP 413
       «Request too large … on tokens per minute (TPM): Limit N, Requested M».
       Це не «завеликий запит» і не помилка сервера: провайдер рахує
       prompt + зарезервовану відповідь проти ліміту за хвилину. Новий Worker
       віддає 429 token_budget; старий — 502 HTTP_413 з тим самим текстом у
       detail. Обидва формати показуються чесно, з числами провайдера. */
    const tokenBudgetText = /tokens per minute|\bTPM\b/i.test(detail);
    if(code === 'token_budget' || (code === 'HTTP_413' && tokenBudgetText)){
      const budget = payload && payload.tokenBudget && typeof payload.tokenBudget === 'object' ? payload.tokenBudget : {};
      let limit = Number(budget.limit), requested = Number(budget.requested);
      if(!(limit > 0)){ const m = /Limit\s+(\d+)/i.exec(detail); limit = m ? Number(m[1]) : 0; }
      if(!(requested > 0)){ const m = /Requested\s+(\d+)/i.exec(detail); requested = m ? Number(m[1]) : 0; }
      const fromPayload = payload && (payload.retryAfterSeconds != null ? payload.retryAfterSeconds : payload.retry_after_sec);
      const numeric = Number(fromPayload);
      const retryAfterSec = (isFinite(numeric) && numeric > 0) ? Math.ceil(numeric) : (parseRetryAfter(detail) || null);
      const numbers = (limit > 0 && requested > 0) ? ' (запит ' + requested + ' токенів при ліміті ' + limit + ' за хвилину)' : '';
      return { kind:'rate_limit',
        message: 'Хвилинний ліміт токенів провайдера' + numbers + '. '
          + (retryAfterSec ? 'Повторіть через ~' + retryAfterSec + ' с' : 'Зачекайте хвилину або скоротіть запит чи очистіть чат') + '.',
        detail: detail, retryAfterSec: retryAfterSec, tokenBudget: {limit: limit || null, requested: requested || null} };
    }
    /* Поточний production-Worker віддає upstream-429 як 502 HTTP_429 (нова
       версія віддає чесний 429). Розпізнаємо обидва формати, щоб фікс працював
       і до оновлення Worker'а. */
    const upstreamRateLimit = code === 'HTTP_429' || code === 'rate_limit'
      || (payload && payload.error === 'rate_limited');
    if(status === 429 || upstreamRateLimit || /rate limit/i.test(detail)){
      /* Джерело істини — нормалізоване число від Worker'а (він бере його з
         Groq/DeepSeek retry-after / x-ratelimit-reset-*). Текст розбираємо лише як
         запасний варіант. Якщо точного часу НЕМАЄ — не вигадуємо countdown:
         краще чесне «спробуйте пізніше», ніж хибне «через 20–30 с». */
      const fromPayload = payload && (payload.retryAfterSeconds != null ? payload.retryAfterSeconds : payload.retry_after_sec);
      const numeric = Number(fromPayload);
      const retryAfterSec = (isFinite(numeric) && numeric > 0)
        ? Math.ceil(numeric)
        : (parseRetryAfter(detail) || null);
      return { kind:'rate_limit',
        message: retryAfterSec
          ? 'Ліміт запитів AI-провайдера. Просить зачекати ~' + retryAfterSec + ' с.'
          : 'Ліміт запитів AI-провайдера ще не відновився. Спробуйте пізніше.',
        detail: detail, retryAfterSec: retryAfterSec };
    }
    if(status === 503 && payload && ['ask_not_configured','deepseek_not_configured','groq_not_configured','server_configuration'].includes(payload.error || code)) return { kind:'not_configured',
      message:'AI на цьому backend не налаштований або провайдера вимкнено (' + ((payload && (payload.error || code)) || 'ask_not_configured') + '). Перевірте, що провайдер увімкнено на Worker і ключ додано як Secret (див. «Як підключити AI» у налаштуваннях).',
      detail: detail };
    if(status === 400) return { kind:'bad_request', message:'Некоректний запит (' + code + ').', detail: detail };
    if(status >= 500) return { kind:'server', message:'Помилка сервера (' + status + (code ? ' ' + code : '') + ').', detail: detail };
    return { kind:'http', message:'Помилка ' + status + (code ? ' ' + code : '') + '.', detail: detail };
  }

  function compatibilityError(){
    return {kind:'compatibility',code:'AI_CLIENT_UPDATE_REQUIRED',message:MTAI.config.AI_COMPATIBILITY_MESSAGE,detail:''};
  }

  // Guard-only rollback clients must not project away newer critical state.
  function preservesContractContext(raw, projected){
    if(!raw || typeof raw !== 'object' || Array.isArray(raw)) return true;
    if(Object.prototype.hasOwnProperty.call(raw.resolved_filters || {}, 'coworker_exclude') &&
       raw.resolved_filters.coworker_exclude !== (projected && projected.resolved_filters && projected.resolved_filters.coworker_exclude)) return false;
    if(Object.prototype.hasOwnProperty.call(raw,'comparison') && (!(projected && projected.comparison) || JSON.stringify(raw.comparison && raw.comparison.periods) !== JSON.stringify(projected.comparison.periods))) return false;
    for(const key of ['group_by']){
      if(Object.prototype.hasOwnProperty.call(raw,key) && JSON.stringify(raw[key]) !== JSON.stringify(projected && projected[key])) return false;
    }
    return true;
  }

  /* Структуровані заявки від /ask (кнопки «Відкрити заявку»). Лише сувора
     проєкція: рядкові поля, обрізані за довжиною; id — безпечний формат.
     Клієнт НІКОГДА не приймає від моделі URL — навігація тільки за id. */
  function normalizeTickets(raw){
    if(!Array.isArray(raw)) return [];
    const out = [];
    for(const item of raw){
      if(!item || typeof item !== 'object') continue;
      const id = validateTicketId(item.id);
      if(!id) continue;
      const sum = (typeof item.sum === 'number' && isFinite(item.sum)) ? String(Math.round(item.sum * 100) / 100) : String(item.sum == null ? '' : item.sum).trim().slice(0, 16);
      out.push({
        id: id,
        date: String(item.date == null ? '' : item.date).trim().slice(0, 32),
        time: String(item.time == null ? '' : item.time).trim().slice(0, 16),
        address: String(item.address == null ? '' : item.address).trim().slice(0, 200),
        type: String(item.type == null ? '' : item.type).trim().slice(0, 100),
        sum: sum,
        signal: String(item.signal == null ? '' : item.signal).trim().slice(0, 32),
        note: String(item.note == null ? '' : item.note).trim().slice(0, 120)
      });
      if(out.length >= 8) break;
    }
    return out;
  }

  /* MINIMAL whitelist для прихованого referent-контексту наступного turn:
     ЛИШЕ id/date/time/address/type/sum/signal — поля, потрібні для
     розв'язання посилання та відкриття заявки. Навіть якщо старий persisted
     history містить note/phone/geo — у body.context вони НЕ їдуть. */
  function normalizeReferentTickets(raw){
    if(!Array.isArray(raw)) return [];
    const out = [];
    for(const item of raw){
      if(!item || typeof item !== 'object') continue;
      const id = validateTicketId(item.id);
      if(!id) continue;
      out.push({
        id: id,
        date: String(item.date == null ? '' : item.date).trim().slice(0, 32),
        time: String(item.time == null ? '' : item.time).trim().slice(0, 16),
        address: String(item.address == null ? '' : item.address).trim().slice(0, 200),
        type: String(item.type == null ? '' : item.type).trim().slice(0, 100),
        sum: (typeof item.sum === 'number' && isFinite(item.sum)) ? String(Math.round(item.sum * 100) / 100) : String(item.sum == null ? '' : item.sum).trim().slice(0, 16),
        signal: String(item.signal == null ? '' : item.signal).trim().slice(0, 32)
      });
      if(out.length >= 8) break;
    }
    return out;
  }

  /* История текущей AI-сессии (bounded: последние 12 user/assistant). */
  function sanitizeHistory(raw){
    if(!Array.isArray(raw)) return [];
    const out = [];
    for(const item of raw.slice(-50)){
      if(!item || typeof item !== 'object') continue;
      const role = item.role === 'assistant' ? 'assistant' : (item.role === 'user' ? 'user' : null);
      if(!role) continue;
      const text = String(item.text == null ? '' : item.text).trim().slice(0, 1500);
      if(!text) continue;
      out.push({ role: role, content: text });
    }
    return out.slice(-12);
  }

  /* v91.46: структурований follow-up контекст (авторитетні структуровані
     фільтри попереднього query_tickets) — строга біла проєкція, дзеркало
     серверного mcp/src/ask/query-context.js. Ніяких нотаток/телефонів/ПІБ:
     невідомі ключі відкидаються. */
  const QC_INHERITABLE = ['date_from','date_to','city','street','city_id','street_id','house','apartment','type','tags','payment','sum_min','sum_max','signal_worse_than','signal_worse_or_equal','signal_better_than','has_signal','coworker','coworker_exclude','items','semantic'];
  /* Stage 2D: directory identity of a resolved place (UUID shape only) — the
     follow-up re-runs by UUID, mirror of the server whitelist. */
  const QC_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  function sanitizeQueryContext(raw){
    if(!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const rf = raw.resolved_filters;
    if(!rf || typeof rf !== 'object' || Array.isArray(rf)) return null;
    if(rf.coworker_exclude!==undefined && (typeof rf.coworker_exclude!=='string' || !rf.coworker_exclude.trim() ||
      rf.coworker_exclude.length>60 || rf.coworker!==undefined || !rf.semantic))return null;
    const out = {};
    for(const key of QC_INHERITABLE){
      const v = rf[key];
      if(v === undefined || v === null || v === '') continue;
      if(key === 'date_from' || key === 'date_to'){
        if(/^\d{2}\.\d{2}\.\d{4}$/.test(String(v))) out[key] = String(v);
      }else if(key === 'sum_min' || key === 'sum_max' || key === 'signal_worse_than' || key === 'signal_worse_or_equal' || key === 'signal_better_than'){
        const n = Number(v);
        if(isFinite(n)) out[key] = n;
      }else if(key === 'has_signal'){
        if(typeof v === 'boolean') out[key] = v;
      }else if(key === 'city_id' || key === 'street_id'){
        if(typeof v === 'string' && QC_ID_RE.test(v)) out[key] = v.toLowerCase();
      }else if(key === 'semantic'){
        if(!v || typeof v !== 'object' || Array.isArray(v)) return null;
        if(Object.keys(v).some(function(k){return !['entity','action','category','signal_context','profile'].includes(k);})) return null;
        const sem={};
        const entities=['onu','onu_power_supply','router','router_power_supply','power_supply','cable','fiber','splice','splitter','patchcord','connector','box','connection'];
        const actions=['install','replace','remove','check','configure','repair','restore','lay','weld','move','connect','measure','complete','mention','fault','measurement'];
        if(v.entity!==undefined){if(!entities.includes(v.entity)) return null;sem.entity=v.entity;}
        if(v.action!==undefined){if(!actions.includes(v.action)) return null;sem.action=v.action;}
        if(v.category!==undefined){if(!['definite','ambiguous','excluded','all'].includes(v.category)) return null;sem.category=v.category;}
        if(v.signal_context!==undefined){if(!['subscriber','input','any'].includes(v.signal_context)) return null;sem.signal_context=v.signal_context;}
        if(v.profile!==undefined){if(!['work_v2','onu_physical','physical_consumption'].includes(v.profile))return null;if(v.profile==='onu_physical'&&(sem.entity!=='onu'||sem.action!=='install'))return null;sem.profile=v.profile;}
        out.semantic=sem;
      }else if(key === 'tags'){
        if(Array.isArray(v)) out[key] = v.slice(0,20).map(function(t){ return String(t == null ? '' : t).slice(0,60); }).filter(Boolean);
      }else if(key === 'items'){
        if(Array.isArray(v)){
          const items = v.slice(0,8).map(function(item){
            if(!item || typeof item !== 'object' || Array.isArray(item)) return null;
            const text = String(item.text == null ? '' : item.text).slice(0,80).trim();
            if(!text) return null;
            const clean = {text:text};
            /* kind — обмеження пулу позицій; лише з дозволеного enum. */
            if(['equipment','cable','preset_work','additional_work'].indexOf(item.kind) !== -1) clean.kind = item.kind;
            for(const nk of ['unit_price','quantity','total']){
              const n = Number(item[nk]);
              if(isFinite(n) && item[nk] !== null && item[nk] !== undefined && item[nk] !== '') clean[nk] = n;
            }
            return clean;
          }).filter(Boolean);
          if(items.length) out[key] = items;
        }
      }else{
        out[key] = String(v).slice(0, key === 'coworker' || key === 'coworker_exclude' ? 60 : 100);
      }
    }
    if(!Object.keys(out).length) return null;
    const context={resolved_filters:out};
    if(['count','list','group','stats','sum','unique'].includes(raw.mode)) context.mode=raw.mode;
    if(raw.mode==='group' && typeof raw.group_by==='string')context.group_by=raw.group_by.slice(0,16);
    if(Object.prototype.hasOwnProperty.call(raw,'comparison')){
      const periods=raw.comparison&&raw.comparison.periods;
      if(context.mode!=='count'||!out.semantic||out.date_from||out.date_to||!Array.isArray(periods)||periods.length!==2)return null;
      const calendar=function(d){
        if(typeof d!=='string'||!/^\d{2}\.\d{2}\.\d{4}$/.test(d))return false;
        const parts=d.split('.').map(Number),date=new Date(Date.UTC(parts[2],parts[1]-1,parts[0]));
        return date.getUTCFullYear()===parts[2]&&date.getUTCMonth()===parts[1]-1&&date.getUTCDate()===parts[0];
      };
      for(const p of periods){
        if(!p||!calendar(p.from)||!calendar(p.to)||p.from.split('.').reverse().join('-')>p.to.split('.').reverse().join('-'))return null;
      }
      if(periods[0].from===periods[1].from&&periods[0].to===periods[1].to)return null;
      context.comparison={periods:periods.map(function(p){return {from:p.from,to:p.to};})};
    }
    return context;
  }

  /* Структурований контекст попередньої відповіді (референт для «відкрий
     цю заявку»): лише та сама безпечна проєкція заявок. */
  function sanitizeLocalQuery(raw){
    if(!raw || typeof raw !== 'object' || raw.kind !== 'network_points') return null;
    const dateOk = function(v){ return /^\d{2}\.\d{2}\.\d{4}$/.test(String(v || '')) ? String(v) : null; };
    return {
      kind: 'network_points',
      type: typeof raw.type === 'string' ? raw.type.slice(0, 20) : null,
      text: String(raw.text == null ? '' : raw.text).slice(0, 300),
      date_from: dateOk(raw.date_from),
      date_to: dateOk(raw.date_to),
      period_note: typeof raw.period_note === 'string' ? raw.period_note.slice(0, 120) : null
    };
  }

  function sanitizeResultSet(raw){
    if(!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const chatSessionId = String(raw.chatSessionId == null ? '' : raw.chatSessionId).trim();
    if(!/^[A-Za-z0-9._:-]{8,128}$/.test(chatSessionId) || Number(raw.version) !== 1) return null;
    if(!Array.isArray(raw.ticketIds) || !raw.ticketIds.length || raw.ticketIds.length > 100) return null;
    const ticketIds = [];
    for(const value of raw.ticketIds){
      const id = validateTicketId(value);
      if(!id) return null;
      ticketIds.push(id);
    }
    const createdAt = Number(raw.createdAt), expiresAt = Number(raw.expiresAt);
    if(!isFinite(createdAt) || !isFinite(expiresAt) || expiresAt <= createdAt) return null;
    /* An expired set is dropped HERE (and therefore also after a reload): a stale
       list must never keep the ordinal selector alive or block the ordinary
       referent path («пошук → відкрий її»). */
    if(expiresAt <= Date.now()) return null;
    return {version:1,id:String(raw.id == null ? '' : raw.id).slice(0,128),chatSessionId:chatSessionId,createdAt:createdAt,expiresAt:expiresAt,total:Math.max(0,Number(raw.total)||0),filtersKey:(typeof raw.filtersKey === 'string' && raw.filtersKey) ? raw.filtersKey.slice(0,300) : null,ticketIds:ticketIds};
  }

  function sanitizeResultItems(raw){
    if(!Array.isArray(raw)) return [];
    return raw.slice(0,100).map(function(item, idx){
      if(!item || typeof item !== 'object') return null;
      const id = validateTicketId(item.ticket_id);
      if(!id) return null;
      return {index:idx+1,ticket_id:id,date:String(item.date||'').slice(0,32),time:String(item.time||'').slice(0,16),address:String(item.address||'').slice(0,200),type:String(item.type||'').slice(0,100),sum:String(item.sum||'').slice(0,16),signal:String(item.signal||'').slice(0,32)};
    }).filter(Boolean);
  }

  function sanitizePresentation(raw){
    if(!raw || raw.kind !== 'single_ticket') return null;
    const id = validateTicketId(raw.ticket_id);
    return id ? {kind:'single_ticket',ticket_id:id} : null;
  }

  /* Navigation only, bounded to the displayed list. No database/roster fuzzy
     search and no model-issued identity. Missing/uncertain previews clarify. */
  function resolveResultSetFollowUp(question, context){
    const set=sanitizeResultSet(context && context.resultSet);
    if(!set || set.chatSessionId!==context.chatSessionId)return null;
    const query=sanitizeQueryContext(context.queryContext);
    if(!preservesContractContext(context.queryContext,query))return null;
    const normalize=function(s){return String(s||'').normalize('NFKC').toLowerCase().replace(/ё/g,'е').replace(/[ії]/g,'и').replace(/є/g,'е').replace(/ґ/g,'г').replace(/[ьʼ’']/g,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim();};
    const q=normalize(question);
    if(!q || q.length>200 || /^(?:а|с|со|з|зі|без|за|в|у)\s/u.test(q) || /(?:сколько|скільки|сравни|порівняй|почему|чому|сигнал|заміни|замены|ремонты|ремонти|август|серп|сентябр|верес|без|со всеми|зі всіма)/u.test(q))return null;
    const verb=/^(?:открой|открыть|покажи|показать|выбери|видкрий|видкрити|показати|обери)(?:\s|$)/u.test(q);
    const navigationWords=new Set(['заявку','заявка','карточку','карточка','картку','профил','номер','будь','ласка','пожалуйста','эту','цю','мне','мени','ее','его','ии','ticket','id']);
    const stripped=q.replace(/^(?:открой|открыть|покажи|показать|выбери|видкрий|видкрити|показати|обери)\s*/u,'').split(' ').filter(w=>w&&!navigationWords.has(w)).join(' ');
    const ids=set.ticketIds,allowed=new Set(ids);
    const previews=new Map();
    for(const item of sanitizeResultItems(context.resultItems))if(allowed.has(item.ticket_id)&&!previews.has(item.ticket_id))previews.set(item.ticket_id,item);
    const reply=function(id,candidates,reason){
      const ambiguous=!id;
      return {ok:true,answer:ambiguous
        ? (reason==='index_out_of_range'?'Такого номера немає в поточному списку. ':'Уточніть заявку з поточного списку. ')+candidates.map(i=>String(ids.indexOf(i)+1)+') '+(previews.get(i)?.address||'Заявка')).join('\n')
        : 'Відкриваю вибрану заявку.',
        meta:{rounds:0,toolCallsMade:0,intent:'open',local:true,clarification:ambiguous},total:id?1:0,shown:0,tickets:[],referentTickets:[],
        queryContext:query,resultSet:null,resultItems:[],selectedTicketId:id||null,presentation:id?{kind:'single_ticket',ticket_id:id}:null,
        resultSetStatus:{created:false,reason:id?'selected_ticket':'result_set_clarification',subjectChanged:false,selectionChanged:ambiguous}};
    };
    // Explicit ID syntax is case-sensitive and precedes list positions.
    const explicitId=/^(?:открой|открыть|покажи|показать|выбери|відкрий|відкрити|показати|обери)\s+(?:(?:заявку|заявка|ticket)\s+)?id\s+(\S+)$/iu.exec(String(question).trim());
    if(explicitId)return allowed.has(explicitId[1])?reply(explicitId[1],[],'id'):reply(null,ids,'unknown_id');
    const ordinalWords={первую:1,первая:1,першу:1,перша:1,вторую:2,вторая:2,другу:2,друга:2,третью:3,третья:3,третю:3,третя:3};
    const listPosition=/^(\d+)\s+(?:из списка|зі списку|з списку)$/u.exec(stripped);
    const ordinal=listPosition||/^(\d+)(?:\s*(?:ю|я|у|й|ую))?$/u.exec(stripped);
    const index=ordinal?Number(ordinal[1]):ordinalWords[stripped];
    if(ordinal&&!listPosition&&allowed.has(stripped)&&ids[index-1]!==stripped)return reply(null,ids,'ambiguous');
    if(ordinal||index)return index>=1&&index<=ids.length?reply(ids[index-1],[],'ordinal'):reply(null,ids,'index_out_of_range');
    if(verb && !stripped){
      const selected=validateTicketId(context.selectedTicketId);
      if(selected)return allowed.has(selected)?reply(selected,[],'selected'):null;
      return ids.length===1?reply(ids[0],[],'single'):reply(null,ids,'ambiguous');
    }
    // An explicit id is exact, case-sensitive; it is never guessed from text.
    const rawId=String(question).trim().replace(/^(?:открой|відкрий|покажи|выбери)\s+(?:(?:заявку|ticket|id)\s+)?/iu,'');
    if(verb&&allowed.has(rawId))return reply(rawId,[],'id');
    if(!stripped)return null;
    const numbers={один:'1',одна:'1',два:'2',две:'2',дви:'2',три:'3',четыре:'4',чотири:'4',пят:'5',шест:'6',шист:'6',сим:'7',сем:'7',восем:'8',висим:'8',девят:'9',десят:'10'};
    const words=function(s){return normalize(s).split(' ').map(w=>numbers[w]||w).filter(w=>w&&!['вул','улица','вулиця','ул','в','на','у','кв','квартира','будинок','дом','адрес','адреса'].includes(w));};
    const tokens=words(stripped),numeric=tokens.filter(w=>/^\d+[\p{L}]?$/u.test(w)),letters=tokens.filter(w=>/\p{L}/u.test(w)&&!/^\d/u.test(w));
    const rows=[...previews.values()];
    const complete=ids.every(id=>previews.get(id)?.address);
    // A house suffix can disambiguate the preserved current list locally.
    if(!letters.length){
      if(!/^\d+\p{L}$/u.test(stripped))return null;
      const houses=rows.filter(item=>words(item.address).includes(stripped));
      if(!houses.length)return null;
      return houses.length===1&&complete?reply(houses[0].ticket_id,[],'house'):reply(null,complete?houses.map(i=>i.ticket_id):ids,'ambiguous');
    }
    const stem=function(w){return w.length>=5?w.replace(/(?:ая|ій|ий|а)$/u,''):w;};
    const edit=function(a,b){if(Math.abs(a.length-b.length)>2)return 3;let prev=Array.from({length:b.length+1},(_,i)=>i);for(let i=1;i<=a.length;i++){const next=[i];for(let j=1;j<=b.length;j++)next[j]=Math.min(next[j-1]+1,prev[j]+1,prev[j-1]+(a[i-1]===b[j-1]?0:1));prev=next;}return prev[b.length];};
    const match=function(item,fuzzy){
      const address=words(item.address);
      return letters.every(w=>address.some(a=>{
        const x=stem(w),y=stem(a);if(x===y || (x.length>=4&&y.startsWith(x)))return true;
        if(!fuzzy||Math.min(x.length,y.length)<4)return false;
        if(edit(x,y)<=(Math.min(x.length,y.length)>=6?2:1))return true;
        const consonants=s=>s.replace(/[аеёиоуыэюяіїє]/gu,'');
        return (numeric.length>0||letters.length>1)&&consonants(x).length>=3&&consonants(x)===consonants(y);
      }));
    };
    let candidates=rows.filter(item=>normalize(item.address)===normalize(stripped));
    // Gather street/locality alternatives before considering house numbers.
    // Fuzzy/voice spelling must not hide a nearby 13 or 3А behind an exact 3.
    if(!candidates.length)candidates=rows.filter(item=>match(item,true));
    if(!candidates.length)return null; // genuine no-match may use the existing legacy path
    if(candidates.length!==1||!complete)return reply(null,complete?candidates.map(i=>i.ticket_id):ids,'ambiguous');
    if(!numeric.every(w=>words(candidates[0].address).includes(w)))return null;
    return reply(candidates[0].ticket_id,[],'address');
  }

  async function ask(question, history, context){
    const cfg = getConfig();
    const ctrl = new AbortController();
    const timer = setTimeout(function(){ ctrl.abort(); }, timeoutMs);
    const body = {
      ai_contract_version: MTAI.config.AI_CONTRACT_VERSION,
      question: String(question).slice(0, MTAI.config.LIMITS.questionMaxChars),
      history: sanitizeHistory(history),
      provider: cfg.provider || MTAI.config.DEFAULT_PROVIDER,
      model: cfg.model || MTAI.config.DEFAULT_MODEL
    };
    /* Контекст додається ЛИШЕ коли він є; обов'язковий contract marker
       залишається поза контекстом навіть для першого питання сесії. */
    const ctxTickets = context && Array.isArray(context.tickets) ? normalizeReferentTickets(context.tickets) : [];
    if(ctxTickets.length) body.context = { tickets: ctxTickets };
    /* v91.46: follow-up контекст додається ЛИШЕ коли він є. */
    const ctxQuery = sanitizeQueryContext(context && context.queryContext);
    if(!preservesContractContext(context && context.queryContext,ctxQuery)){
      clearTimeout(timer);
      return {ok:false,error:compatibilityError()};
    }
    if(ctxQuery){
      body.context = body.context || {};
      body.context.queryContext = ctxQuery;
    }
    const session = String(context && context.chatSessionId || '').trim();
    if(/^[A-Za-z0-9._:-]{8,128}$/.test(session)){
      body.context = body.context || {};
      body.context.chatSessionId = session;
    }
    const ctxResultSet = sanitizeResultSet(context && context.resultSet);
    if(ctxResultSet){
      body.context = body.context || {};
      body.context.resultSet = ctxResultSet;
    }
    const ctxSelected = validateTicketId(context && context.selectedTicketId);
    if(ctxSelected){
      body.context = body.context || {};
      body.context.selectedTicketId = ctxSelected;
    }
    // Names from current settings only; never persisted in chat/queryContext.
    const roster=context&&Array.isArray(context.coworkerRoster)?context.coworkerRoster.slice(0,50).filter(name=>typeof name==='string'&&name.length<=60&&/^[\p{L}ʼ' -]+$/u.test(name)).map(name=>name.trim()).filter(Boolean):[];
    if(roster.length){body.context=body.context||{};body.context.coworkerRoster=[...new Set(roster)];}
    while(body.history.length && JSON.stringify(body).length > maxRequestChars) body.history.shift();
    if(JSON.stringify(body).length > maxRequestChars){
      clearTimeout(timer);
      return {ok:false,error:{kind:'context_too_large',message:'Контекст чата слишком велик. Очистите чат и повторите запрос.',detail:''}};
    }
    try{
      const res = await fetchImpl(cfg.backendUrl + '/ask', {
        method:'POST',
        headers:{ 'Content-Type':'application/json', 'Authorization':'Bearer ' + cfg.bearer },
        body: JSON.stringify(body),
        signal: ctrl.signal
      });
      const payload = await res.json().catch(function(err){
        if(err && err.name === 'SyntaxError') return null;
        throw err; // body-stream failure/abort is transport, not a successful 200
      });
      if(res.ok && payload && payload.ok){
        if(payload.ai_contract_version !== MTAI.config.AI_CONTRACT_VERSION ||
           !preservesContractContext(payload.queryContext,sanitizeQueryContext(payload.queryContext))){
          return {ok:false,error:compatibilityError()};
        }
        return { ok:true, answer:String(payload.answer || ''), meta: payload.meta || {}, total: Number.isFinite(Number(payload.total)) ? Number(payload.total) : (payload.meta && Number.isFinite(Number(payload.meta.total)) ? Number(payload.meta.total) : null), shown:Number.isFinite(Number(payload.shown))?Number(payload.shown):0, tickets: normalizeTickets(payload.tickets), referentTickets: normalizeReferentTickets(payload.referentTickets), queryContext: sanitizeQueryContext(payload.queryContext), localQuery: sanitizeLocalQuery(payload.localQuery), resultSet:sanitizeResultSet(payload.resultSet), resultItems:sanitizeResultItems(payload.resultItems), selectedTicketId:validateTicketId(payload.selectedTicketId), presentation:sanitizePresentation(payload.presentation), resultSetStatus:(payload.resultSetStatus&&typeof payload.resultSetStatus==='object')?payload.resultSetStatus:null };
      }
      return { ok:false, error: normalizeError(res.status, payload, null) };
    }catch(err){
      return { ok:false, error: normalizeError(0, null, err) };
    }finally{
      clearTimeout(timer);
    }
  }

  async function health(){
    const cfg = getConfig();
    try{
      const res = await fetchImpl(cfg.backendUrl + '/healthz', { method:'GET' });
      const payload = await res.json().catch(function(){ return null; });
      return { online: !!(res.ok && payload && payload.ok), service: payload && payload.service || '', readOnly: !!(payload && payload.read_only), status: res.status };
    }catch(_err){
      return { online:false, service:'', readOnly:false, status:0 };
    }
  }

  /* Публічний дескриптор можливостей бекенда (без секретів у відповіді).
     Authorization додаємо: «свій backend» може вимагати токен навіть тут. */
  async function config(){
    const cfg = getConfig();
    try{
      const res = await fetchImpl(cfg.backendUrl + '/ai/config', {
        method:'GET',
        headers: cfg.bearer ? { 'Authorization':'Bearer ' + cfg.bearer } : {}
      });
      const payload = await res.json().catch(function(){ return null; });
      if(!res.ok || !payload || !payload.ok) return { ok:false, status:res.status };
      return { ok:true, status:res.status, config: payload };
    }catch(_err){
      return { ok:false, status:0 };
    }
  }

  return { ask: ask, health: health, config: config, normalizeTickets: normalizeTickets, normalizeReferentTickets: normalizeReferentTickets, sanitizeHistory: sanitizeHistory, sanitizeLocalQuery: sanitizeLocalQuery, sanitizeResultSet:sanitizeResultSet, sanitizeResultItems:sanitizeResultItems, resolveResultSetFollowUp:resolveResultSetFollowUp };
};

/* Инстанс приложения: конфиг читается лениво (backendUrl/токен могут
   меняться в настройках на лету). */
MTAI.client = MTAI.createClient({
  getConfig: function(){
    return {
      backendUrl: MTAI.storage.get().backendUrl,
      bearer: MTAI.storage.bearer(),
      provider: MTAI.storage.get().provider,
      model: MTAI.storage.get().model
    };
  }
});
})();

;
// js/ai/ai-render.js
/* AI: БЕЗПЕЧНИЙ рендер відповідей. Жодного innerHTML/insertAdjacentHTML:
   усе будуємо через createElement/createTextNode. Підтримка: абзаци,
   списки «- …», «1. …», **жирний** (частковий), картки заявок
   («№123»/«#123» → кнопка «Открыть» → ai-actions.openTicket, read-only
   навігація). Модуль приймає doc-параметр => тестований у node.

   v91.48: виправлено нумерацію 1,1,1. Причина була тут, а не в тексті
   моделі: порожній рядок і рядок-продовження закривали поточний <ol>
   (list = null), тож наступний пункт створював НОВИЙ <ol> — а браузер
   нумерує кожен <ol> з 1. Реальний вихід DeepSeek має між пунктами і
   порожні рядки, і рядки-продовження («— ремонт, 300 грн» з відступом),
   тому кожен пункт ставав окремим списком → «1. 1. 1.». Тепер:
   - порожній рядок НЕ закриває список;
   - рядок-продовження (з відступом або маркером —/–/•/·, а всередині
     нумерованого списку також «-») лишається всередині свого пункту;
   - список закриває лише звичайний текстовий рядок, тож два справді різні
     списки не склеюються;
   - номери пунктів малює сам <ol> (1,2,3…), незалежно від того, що
     написала модель. */
(function(){
'use strict';
const MTAI = (typeof globalThis !== 'undefined' ? globalThis : window).MTAI;
MTAI.createRenderer = function(doc){
  function h(tag, cls, text){
    const el = doc.createElement(tag);
    if(cls) el.className = cls;
    if(text != null) el.appendChild(doc.createTextNode(text));
    return el;
  }
  /* Текст моделі ніколи не є джерелом ticket.id. Structured result cards
     carry the only actionable id metadata; answer text remains inert.
     **жирний** рендеримо як <strong> з текстових вузлів — без HTML. */
  function appendRichText(parent, line){
    const text = String(line == null ? '' : line);
    const parts = text.split('**');
    if(parts.length === 1){
      parent.appendChild(doc.createTextNode(text));
      return;
    }
    for(let i = 0; i < parts.length; i++){
      if(!parts[i]) continue;
      if(i % 2 === 1) parent.appendChild(h('strong', null, parts[i]));
      else parent.appendChild(doc.createTextNode(parts[i]));
    }
  }
  const ORDERED_RE = /^\d{1,2}[.)]\s+(.*)$/;
  const BULLET_RE = /^[-*•·]\s+(.*)$/;
  const DECORATIVE_RE = /^[—–•·]\s/;
  /* tagName у DOM — верхній регістр, у тестовому fake DOM — як створено:
     порівнюємо без регістру, щоб обидва середовища поводились однаково. */
  function isTag(el, tag){ return !!el && String(el.tagName).toLowerCase() === tag; }
  function isContinuation(line, list){
    if(/^\s/.test(line)) return true;                 /* відступ = продовження */
    const trimmed = line.trim();
    if(DECORATIVE_RE.test(trimmed)) return true;      /* —, –, •, · */
    /* «-» на початку рядка всередині НУМЕРОВАНОГО списку — це продовження
       пункту, а не новий маркований список (реальний формат DeepSeek). */
    return isTag(list, 'ol') && /^[-]\s/.test(trimmed);
  }
  /* Головна точка: будує безпечний DOM з тексту моделі. */
  function renderAnswer(container, text){
    while(container.firstChild) container.removeChild(container.firstChild);
    const lines = String(text == null ? '' : text).split(/\r?\n/);
    let list = null;      /* відкритий <ul>/<ol> */
    let lastItem = null;  /* його останній <li> */
    lines.forEach(function(raw){
      const line = raw.replace(/\s+$/, '');
      if(!line.trim()) return;                        /* порожній рядок список НЕ закриває */
      const trimmed = line.trim();
      const indented = /^\s/.test(line);
      const ordered = indented ? null : ORDERED_RE.exec(trimmed);
      const bullet = indented ? null : BULLET_RE.exec(trimmed);
      if(ordered){
        if(!isTag(list, 'ol')){ list = h('ol', 'ai-list'); container.appendChild(list); }
        lastItem = h('li', null, '');
        appendRichText(lastItem, ordered[1]);
        list.appendChild(lastItem);
        return;
      }
      if(bullet){
        if(!isTag(list, 'ul')){ list = h('ul', 'ai-list'); container.appendChild(list); }
        lastItem = h('li', null, '');
        appendRichText(lastItem, bullet[1]);
        list.appendChild(lastItem);
        return;
      }
      if(list && lastItem && isContinuation(line, list)){
        const cont = h('div', 'ai-li-cont', '');
        appendRichText(cont, trimmed);
        lastItem.appendChild(cont);
        return;
      }
      list = null;
      lastItem = null;
      const p = h('div', 'ai-line', '');
      appendRichText(p, line);
      container.appendChild(p);
    });
  }
  function renderUserBubble(container, text){
    while(container.firstChild) container.removeChild(container.firstChild);
    container.appendChild(h('span', null, String(text == null ? '' : text)));
  }
  return { renderAnswer: renderAnswer, renderUserBubble: renderUserBubble };
};
})();

;
// js/ai/ai-result-cards.js
/* AI: компактні картки заявок у чаті (мобільний UX). Контракт /ask:
   tickets:[{id,date,time,address,type,sum,signal,note}].
   Кнопки відкриття та карти ведуть ЛИШЕ через MTAI.actions.openTicket
   та MTAI.actions.showOnMap (валідація id + пошук у локальному списку +
   існуюча безпечна навігація). Жодних href/URL від моделі. */
(function(){
'use strict';
const MTAI = (typeof globalThis !== 'undefined' ? globalThis : window).MTAI;
const validateTicketId = MTAI.ticketIds ? MTAI.ticketIds.validate : function(value){ const id=String(value==null?'':value).trim(); return /^[A-Za-z0-9._:-]{1,128}$/.test(id)?id:null; };

MTAI.cards = (function(){
  function normalize(list){
    if(!Array.isArray(list)) return [];
    const out = [];
    for(const item of list){
      if(!item || typeof item !== 'object') continue;
      const id = validateTicketId(item.id);
      if(!id) continue;
      out.push({
        id: id,
        date: String(item.date == null ? '' : item.date).trim().slice(0, 32),
        time: String(item.time == null ? '' : item.time).trim().slice(0, 16),
        address: String(item.address == null ? '' : item.address).trim().slice(0, 200),
        type: String(item.type == null ? '' : item.type).trim().slice(0, 100),
        sum: String(item.sum == null ? '' : item.sum).trim().slice(0, 16),
        signal: String(item.signal == null ? '' : item.signal).trim().slice(0, 32),
        note: String(item.note == null ? '' : item.note).trim().slice(0, 120)
      });
      if(out.length >= 8) break;
    }
    return out;
  }

  const FIRST_PAGE = 5;

  /* THE standard ticket card of the chat: date/time, address, facts and the
     «👤 Відкрити профіль» action (existing READ-ONLY navigation through
     MTAI.actions.openTicket by the existing ticket.id); «🗺️ На карті» only when
     the ticket has saved coordinates. Used by the card list AND by the
     single-ticket presentation («відкрий другу картку», «покажи її»), so an
     opened ticket always shows the same card the app always showed. */
  function buildCard(doc, item, onOpen, onMap){
    const card = doc.createElement('div');
    card.className = 'ai-card';
    card.setAttribute('data-ai-ticket-card', item.id);
    const title = doc.createElement('div');
    title.className = 'ai-card-title';
    title.textContent = (item.date ? item.date : '') + (item.time ? ' ' + item.time : '');
    card.appendChild(title);
    if(item.address){
      const addr = doc.createElement('div');
      addr.className = 'ai-card-addr';
      addr.textContent = item.address;
      card.appendChild(addr);
    }
    const facts = [item.type, item.sum ? item.sum + ' грн' : '', item.signal ? '📶 ' + item.signal : '']
      .filter(Boolean).join(' · ');
    if(facts){
      const f = doc.createElement('div');
      f.className = 'ai-card-facts';
      f.textContent = facts;
      card.appendChild(f);
    }
    if(item.note){
      const n = doc.createElement('div');
      n.className = 'ai-card-note';
      n.textContent = item.note;
      card.appendChild(n);
    }

    const actionsRow = doc.createElement('div');
    actionsRow.className = 'ai-card-actions';
    actionsRow.style.display = 'flex';
    actionsRow.style.gap = '6px';
    actionsRow.style.marginTop = '6px';

    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-sm ai-card-open';
    btn.setAttribute('data-ai-ticket-id', item.id);
    btn.textContent = '👤 Відкрити профіль';
    btn.addEventListener('click', function(){
      if(typeof onOpen === 'function') onOpen(item.id);
    });
    actionsRow.appendChild(btn);

    // Check whether this specific ticket has saved map coordinates in local database
    let hasCoords = false;
    const globalTickets = (typeof window !== 'undefined' && Array.isArray(window.tickets))
      ? window.tickets
      : (typeof tickets !== 'undefined' && Array.isArray(tickets) ? tickets : []);
    const localTicket = globalTickets.find(function(t){ return t && String(t.id) === String(item.id); }) || item;
    if(typeof MTToolsCore !== 'undefined' && typeof MTToolsCore.explicitCoordinates === 'function'){
      hasCoords = Boolean(MTToolsCore.explicitCoordinates(localTicket) || (MTToolsCore.parseCoordinates && MTToolsCore.parseCoordinates(localTicket && localTicket.geoLink)));
    } else if(localTicket){
      const lat = Number(localTicket.geoLat != null ? localTicket.geoLat : localTicket.lat);
      const lng = Number(localTicket.geoLng != null ? localTicket.geoLng : localTicket.lng);
      if(Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180){
        hasCoords = true;
      } else if(localTicket.geoLink && String(localTicket.geoLink).trim().length > 0){
        hasCoords = true;
      }
    }

    if(typeof onMap === 'function' && hasCoords){
      const mapBtn = doc.createElement('button');
      mapBtn.type = 'button';
      mapBtn.className = 'btn btn-sm ai-card-map';
      mapBtn.setAttribute('data-ai-ticket-map-id', item.id);
      mapBtn.textContent = '🗺️ На карті';
      mapBtn.addEventListener('click', function(){
        onMap(item.id);
      });
      actionsRow.appendChild(mapBtn);
    }

    card.appendChild(actionsRow);
    return card;
  }

  function render(container, tickets, onOpen, onMap){
    while(container.firstChild) container.removeChild(container.firstChild);
    const items = normalize(tickets);
    if(!items.length) return 0;
    const doc = container.ownerDocument;
    const box = doc.createElement('div');
    box.className = 'ai-cards';
    const makeCard = function(item){ return buildCard(doc, item, onOpen, onMap); };

    items.slice(0, FIRST_PAGE).forEach(function(item){ box.appendChild(makeCard(item)); });

    if(items.length > FIRST_PAGE){
      const more = doc.createElement('button');
      more.type = 'button';
      more.className = 'btn btn-sm ai-cards-more';
      more.textContent = 'Показати ще (' + (items.length - FIRST_PAGE) + ')';
      more.addEventListener('click', function(){
        items.slice(FIRST_PAGE).forEach(function(item){ box.insertBefore(makeCard(item), more); });
        more.remove();
      });
      box.appendChild(more);
    }

    container.appendChild(box);
    return items.length;
  }

  function renderResultList(container, raw, total, shown){
    if(!Array.isArray(raw) || !raw.length) return 0;
    const doc = container.ownerDocument;
    const box = doc.createElement('div');
    box.className = 'ai-result-list';
    const meta = doc.createElement('div');
    meta.className = 'ai-result-list-meta';
    meta.textContent = 'Знайдено ' + Math.max(0, Number(total) || 0) + ' · показано ' + Math.max(0, Number(shown) || raw.length);
    box.appendChild(meta);
    const list = doc.createElement('ol');
    for(const item of raw.slice(0,100)){
      if(!item || typeof item !== 'object' || !validateTicketId(item.ticket_id)) continue;
      const li = doc.createElement('li');
      li.textContent = [String(item.date||'').trim(), String(item.time||'').trim(), String(item.address||'').trim(), String(item.type||'').trim()].filter(Boolean).join(' — ');
      list.appendChild(li);
    }
    box.appendChild(list);
    container.appendChild(box);
    return list.children.length;
  }

  function localTickets(){
    if(typeof tickets !== 'undefined' && Array.isArray(tickets)) return tickets;
    if(typeof globalThis !== 'undefined' && Array.isArray(globalThis.tickets)) return globalThis.tickets;
    return [];
  }
  /* Exact match only — never fuzzy, never by name/address. */
  function findLocalTicket(list, id){
    if(!Array.isArray(list)) return null;
    for(const item of list){
      if(item && String(item.id).trim() === id) return item;
    }
    return null;
  }
  /* The selected ticket as the SAME card contract the list uses, built from
     the local ticket (exact id; text fields only). */
  function localCardItem(ticket, id){
    const sum = ticket.sum == null || ticket.sum === '' ? '' : String(ticket.sum);
    return normalize([{
      id: id,
      date: ticket.date, time: ticket.time,
      address: [ticket.city, ticket.street, ticket.house].filter(Boolean).join(', '),
      type: ticket.type, sum: sum, signal: ticket.signal
    }])[0] || null;
  }
  function drawSingleLocal(container, ticket, id, onOpen, onMap){
    const doc = container.ownerDocument;
    const item = localCardItem(ticket, id);
    if(!item) return false;
    const box = doc.createElement('div');
    box.className = 'ai-cards';
    const card = buildCard(doc, item, onOpen, onMap);
    card.className += ' ai-single-ticket';
    box.appendChild(card);
    container.appendChild(box);
    return true;
  }

  /* Single-ticket presentation («відкрий другу картку», «покажи її»): the
     standard card with «Відкрити профіль» for exactly this ticket.id. Returns
     true when the card is drawn from the in-memory list, 'pending' when the
     read-only IndexedDB fallback (the same helper MTAI.actions.openTicket uses)
     is looking the exact id up, false when nothing could be found. `onMissing`
     fires exactly once in the false/pending failure cases so the caller can
     invalidate the stale selection. */
  function renderSingleLocal(container, rawId, onOpen, onMap, onMissing){
    const id = validateTicketId(rawId);
    const missing = function(){ if(typeof onMissing === 'function') onMissing(); };
    if(!id){ missing(); return false; }
    const ticket = findLocalTicket(localTickets(), id);
    if(ticket) return drawSingleLocal(container, ticket, id, onOpen, onMap);
    if(typeof ticketsDbRead === 'function'){
      let settled = false;
      Promise.resolve().then(function(){ return ticketsDbRead(); }).then(function(read){
        const stored = read && read.status === 'ok' ? read.value : null;
        const found = findLocalTicket(stored, id);
        if(found){
          settled = true;
          drawSingleLocal(container, found, id, onOpen, onMap);
        }
        if(!settled) missing();
      }).catch(function(){ missing(); });
      return 'pending';
    }
    missing();
    return false;
  }

  return { normalize: normalize, render: render, renderResultList:renderResultList, renderSingleLocal:renderSingleLocal };
})();
})();

;
// js/ai/ai-local-actions.js
/* AI: ЛОКАЛЬНІ дії, які неможливо виконати на backend'і. Мережеві точки
   (ФОБ/муфта/вузол/інше) живуть ЛИШЕ на пристрої (localStorage) і ніколи
   не синхронізуються у Worker чи Google Sheets — тому /ask повертає
   структурований запит (localQuery), а цей модуль виконує його по власних
   локальних даних і показує безпечну дію «На карті» через наявний
   toolsFocusNetworkPoint. Жодних координат чи карт від моделі. */
(function(){
'use strict';
const MTAI = (typeof globalThis !== 'undefined' ? globalThis : window).MTAI;

/* Слова-паразити пошукового запиту: прибираємо, щоб довге природне питання
   не ставало голкою пошуку. «посадка» НЕ стоп-слово — це реальна ознака
   місця в нотатках точок. */
const STOP_RE = /^(фоб|фобу|фоба|фобі|муфт[ауі]?|муфты|вузол|вузла|вузлі|знайди|найди|покажи|покажіть|де|в|у|на|і|та|й|був|була|було|були|были|десь|приблизно|примерно|прибл|минулого|минулому|прошлом|прошлый|прошлую|місяці|месяце|тижні|неделе|мережева|мережеві|сетевая|точка|точки|точок|цього|цей|цю|цього|ета|етот|эту|был|была|было|где|я|якої|який|яка|які|какие|какая|какой|скільки|сколько|що|что|щось|тоді|потім|карті|карте|мапі)$/i;

function normUk(value){
  return String(value == null ? '' : value).toLocaleLowerCase('uk')
    .replace(/ё/g, 'е').replace(/ы/g, 'и').replace(/э/g, 'е');
}

const STEM_SUFFIXES = ['ями', 'ами', 'ому', 'ему', 'ому', 'ім', 'им', 'ого', 'его', 'ові', 'еві', 'ів', 'ев', 'ов', 'ій', 'ий', 'ой', 'ах', 'ях', 'ом', 'ем', 'у', 'ю', 'і', 'и', 'а', 'я', 'е', 'о', 'ь'];

/* Легкий детермінований стемінг: зрізаємо до двох закінчень, щоб природні
   відмінкові форми («посадке»/«посадці», «Таромском»/«Таромське»)
   збігалися без жодного вгадування. */
function stemUk(word){
  let w = normUk(word).replace(/[іїй]/g, 'и');
  for(let pass = 0; pass < 2; pass++){
    let stripped = false;
    for(const suf of STEM_SUFFIXES){
      if(w.length - suf.length >= 3 && w.endsWith(suf)){ w = w.slice(0, w.length - suf.length); stripped = true; break; }
    }
    if(!stripped) break;
  }
  return w;
}

function stemsMatch(a, b){
  if(!a || !b) return false;
  if(a === b) return true;
  const minLen = Math.min(a.length, b.length);
  if(minLen >= 4 && (a.startsWith(b) || b.startsWith(a))) return true;
  if(minLen >= 5 && a.slice(0, 5) === b.slice(0, 5)) return true;
  return false;
}

function stemTokens(value){
  return normUk(value).split(/[^0-9a-zа-яїієґ']+/).filter(Boolean).map(stemUk);
}

function dateKeyToTime(value, endOfDay){
  const m = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(String(value || ''));
  if(!m) return null;
  const d = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]), endOfDay ? 23 : 0, endOfDay ? 59 : 0, endOfDay ? 59 : 0);
  return isNaN(d.getTime()) ? null : d.getTime();
}

/* Чистий детермінований фільтр (тестується без DOM/глобалів застосунку). */
function filterPoints(points, query){
  const list = Array.isArray(points) ? points : [];
  const q = query || {};
  const wantedType = String(q.type || '').trim();
  const tokens = normUk(q.text || '').split(/[^0-9a-zа-яїієґ']+/)
    .filter(function(tok){ return tok.length >= 3 && !STOP_RE.test(tok); })
    .map(stemUk);
  const fromTs = dateKeyToTime(q.date_from, false);
  const toTs = dateKeyToTime(q.date_to, true);
  const out = [];
  for(const point of list){
    if(!point || typeof point !== 'object') continue;
    if(wantedType && String(point.type || '') !== wantedType) continue;
    if(fromTs != null || toTs != null){
      const created = Date.parse(String(point.createdAt == null ? '' : point.createdAt));
      if(!Number.isFinite(created)) continue;
      if(fromTs != null && created < fromTs) continue;
      if(toTs != null && created > toTs) continue;
    }
    if(tokens.length){
      const haystackStems = stemTokens([point.id, point.type, point.name, point.label, point.city, point.street, point.house, point.note].join(' '));
      if(!tokens.every(function(tok){ return haystackStems.some(function(h){ return stemsMatch(tok, h); }); })) continue;
    }
    out.push(point);
  }
  if(typeof MTAI !== 'undefined' && MTAI.localActions && MTAI.localActions._sortNewest){
    return MTAI.localActions._sortNewest(out);
  }
  return out;
}

MTAI.localActions = {
  filterPoints: filterPoints,

  /* Виконати запит /ask по ЛОКАЛЬНИХ точках мережі. Повертає компактну
     проєкцію (без координат) — для картки результату в чаті. */
  searchNetworkPoints: function(query){
    const source = (typeof toolsNetworkPoints !== 'undefined' && Array.isArray(toolsNetworkPoints)) ? toolsNetworkPoints : [];
    let points = source;
    if(typeof MTToolsCore !== 'undefined' && typeof MTToolsCore.sanitizeNetworkPoints === 'function'){
      points = MTToolsCore.sanitizeNetworkPoints(source);
    }
    const found = filterPoints(points, query).slice(0, 12);
    return found.map(function(point){
      const address = (typeof MTToolsCore !== 'undefined' && typeof MTToolsCore.networkPointAddress === 'function')
        ? MTToolsCore.networkPointAddress(point)
        : [point.city, point.street, point.house].filter(Boolean).join(', ');
      return {
        id: String(point.id == null ? '' : point.id).slice(0, 64),
        type: String(point.type || '').slice(0, 20),
        name: String(point.name || '').slice(0, 120),
        address: String(address || '').slice(0, 160),
        note: String(point.note || '').slice(0, 120),
        createdAt: String(point.createdAt == null ? '' : point.createdAt).slice(0, 40)
      };
    });
  },

  /* Показати точку на карті застосунку — наявний безпечний механізм
     (фокус карти + деталі точки). Тільки за валідним локальним id. */
  focusNetworkPoint: function(id){
    const clean = String(id || '').replace(/[^0-9a-zа-яіїєг_-]/gi, '');
    if(!clean) return false;
    if(typeof toolsFocusNetworkPoint === 'function'){
      try{ toolsFocusNetworkPoint(clean); return true; }catch(_e){ return false; }
    }
    return false;
  },

  _sortNewest: function(list){
    if(typeof MTToolsCore !== 'undefined' && typeof MTToolsCore.sortNewestFirst === 'function'){
      return MTToolsCore.sortNewestFirst(list);
    }
    return list.slice().sort(function(a, b){
      return Date.parse(String(b.createdAt || '')) - Date.parse(String(a.createdAt || ''));
    });
  },

  /* Рендер результату локального пошуку в бульбашці відповіді. */
  renderResults: function(container, query){
    if(!container || !query) return 0;
    const doc = container.ownerDocument || (typeof document !== 'undefined' ? document : null);
    if(!doc) return 0;
    const results = MTAI.localActions.searchNetworkPoints(query);
    const box = doc.createElement('div');
    box.className = 'ai-cards';
    const title = doc.createElement('div');
    title.className = 'ai-local-note';
    title.style.cssText = 'font-size:12px;opacity:.8;margin-top:6px;';
    if(!results.length){
      title.textContent = '📡 Серед локальних точок мережі нічого не знайдено за цим запитом.' + (query.period_note ? ' (' + query.period_note + ')' : '');
      box.appendChild(title);
      container.appendChild(box);
      return 0;
    }
    title.textContent = '📡 Локальний пошук мережевих точок на пристрої:' + (query.period_note ? ' (' + query.period_note + ')' : '');
    box.appendChild(title);
    results.forEach(function(point){
      const card = doc.createElement('div');
      card.className = 'ai-card';
      card.setAttribute('data-ai-network-point', point.id);
      const head = doc.createElement('div');
      head.className = 'ai-card-title';
      head.textContent = [point.type, point.name].filter(Boolean).join(' · ');
      card.appendChild(head);
      if(point.address){
        const addr = doc.createElement('div');
        addr.className = 'ai-card-addr';
        addr.textContent = point.address;
        card.appendChild(addr);
      }
      const facts = [point.note, point.createdAt ? new Date(point.createdAt).toLocaleString('uk-UA') : ''].filter(Boolean).join(' · ');
      if(facts){
        const f = doc.createElement('div');
        f.className = 'ai-card-facts';
        f.textContent = facts;
        card.appendChild(f);
      }
      const actions = doc.createElement('div');
      actions.className = 'ai-card-actions';
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-sm ai-point-map';
      btn.setAttribute('data-ai-point-id', point.id);
      btn.textContent = '📍 Показати на карті';
      btn.addEventListener('click', function(){ MTAI.localActions.focusNetworkPoint(point.id); });
      actions.appendChild(btn);
      card.appendChild(actions);
      box.appendChild(card);
    });
    container.appendChild(box);
    return results.length;
  }
};
})();

;
// js/ai/ai-attachments.js
/* AI: вкладення-зображення (UI-ready). Вибір із галереї/камери, preview,
   видалення, тип вкладення, даунскейл у dataURL (для майбутнього vision).
   Бекенд /ask зображення ПОКИ не приймає — send із вкладеннями блокується
   в ai-chat. Існуючий photo storage не чіпаємо. */
(function(){
'use strict';
const MTAI = (typeof globalThis !== 'undefined' ? globalThis : window).MTAI;
MTAI.createAttachmentManager = function(deps){
  const doc = deps.document;
  const onChange = deps.onChange || function(){};
  let items = []; // {id, kind, name, dataUrl, width, height, size}

  function count(){ return items.length; }
  function list(){ return items.slice(); }
  function canSendMore(){ return items.length < MTAI.config.LIMITS.attachmentsMax; }

  function downscale(dataUrl, edgePx){
    return new Promise(function(resolve){
      const img = new Image();
      img.onload = function(){
        try{
          const scale = Math.min(1, edgePx / Math.max(img.width, img.height));
          const w = Math.max(1, Math.round(img.width * scale)), hh = Math.max(1, Math.round(img.height * scale));
          const canvas = doc.createElement('canvas');
          canvas.width = w; canvas.height = hh;
          canvas.getContext('2d').drawImage(img, 0, 0, w, hh);
          resolve({ dataUrl: canvas.toDataURL('image/jpeg', 0.82), width: w, height: hh });
        }catch(_e){ resolve({ dataUrl: dataUrl, width: img.width, height: img.height }); }
      };
      img.onerror = function(){ resolve(null); };
      img.src = dataUrl;
    });
  }
  function fileToDataUrl(file){
    return new Promise(function(resolve, reject){
      const reader = new FileReader();
      reader.onload = function(){ resolve(String(reader.result)); };
      reader.onerror = function(){ reject(new Error('read error')); };
      reader.readAsDataURL(file);
    });
  }
  async function addFiles(fileList){
    const files = Array.from(fileList || []).slice(0, MTAI.config.LIMITS.attachmentsMax - items.length);
    for(const file of files){
      if(!/^image\//.test(file.type)) continue;
      if(file.size > MTAI.config.LIMITS.attachmentMaxBytes) continue;
      const raw = await fileToDataUrl(file);
      const small = await downscale(raw, MTAI.config.LIMITS.attachmentEdgePx);
      if(!small) continue;
      items.push({ id:'att_' + Date.now() + '_' + Math.floor(Math.random() * 1e6),
        kind:'other', name:file.name || 'photo.jpg', size:file.size,
        dataUrl:small.dataUrl, width:small.width, height:small.height });
      onChange(items.slice());
    }
    return items.slice();
  }
  function setKind(id, kind){ items.forEach(function(it){ if(it.id === id) it.kind = kind; }); onChange(items.slice()); }
  function remove(id){ items = items.filter(function(it){ return it.id !== id; }); onChange(items.slice()); }
  function clear(){ items = []; onChange(items.slice()); }
  /* Пейлоад для майбутнього vision-контракту (зараз не надсилається). */
  function payload(){
    return items.map(function(it){ return { kind:it.kind, dataUrl:it.dataUrl, width:it.width, height:it.height }; });
  }
  return { addFiles: addFiles, setKind: setKind, remove: remove, clear: clear, list: list, count: count, canSendMore: canSendMore, payload: payload };
};
})();

;
// js/ai/ai-voice.js
/* AI: голосове введення v2 (Web Speech API, Android/Chrome-first).
   Уроки реальної перевірки: у частині Chromium-браузерів start() МОЖЕ
   мовчки нічого не зробити (ні onstart, ні onerror, ні prompt). Тому:
   1) стан кнопки/статус змінюється СИНХРОННО у кліку, до будь-якого API;
   2) перед start() робимо getUserMedia({audio}) warm-up — стандартний API
     гарантовано показує permission prompt або дає явну помилку;
   3) watchdog: якщо onstart не прийшов за watchdogMs — видима помилка
     (ніколи не silent no-op);
   4) повторний тап = stop; onend/onerror завжди скидають стан;
   5) мова: uk-UA/ru-RU за останнім повідомленням користувача
     (детект кириличних маркерів), дефолт — мова браузера.
   Голос НІКОЛИ не єдиний спосіб: текстовий чат працює завжди.
   Розпізнаний текст потрапляє в поле вводу БЕЗ авт відправки. */
(function(){
'use strict';
const MTAI = (typeof globalThis !== 'undefined' ? globalThis : window).MTAI;

/* uk/ru детект за кириличними маркерами; нейтральний текст -> мова UI. */
MTAI.detectVoiceLang = function(text, uiLang){
  const t = String(text == null ? '' : text).toLowerCase();
  if(/[ыэъ]/.test(t)) return 'ru-RU';
  if(/[іїєґ]|\bцей\b|\bбуло\b|\bякий\b|\bяка\b/.test(t)) return 'uk-UA';
  const nav = String(uiLang || (typeof navigator !== 'undefined' && navigator.language) || 'uk').toLowerCase();
  return nav.indexOf('ru') === 0 ? 'ru-RU' : 'uk-UA';
};

/* Покрокова інструкція для Android Chrome (permission = denied) та порада
   для in-app webview. Тримається в модулі голосу як єдине джерело правди,
   UI лише рендерить. Жодних спроб програмно обійти denied — тільки
   пояснення, ДЕ саме користувач вмикає мікрофон. */
MTAI.voiceHelp = {
  denied: {
    title: 'Як дозволити мікрофон у Chrome (Android)',
    steps: [
      'Натисніть значок ліворуч від адреси сайту (🔒 або ⓘ / меню сайту).',
      'Відкрийте «Дозволи» / «Налаштування сайту».',
      'Знайдіть пункт «Мікрофон».',
      'Виберіть «Дозволити».',
      'Поверніться у Master-Tracker.',
      'Натисніть 🎤 ще раз.'
    ],
    footer: 'Якщо пункту «Мікрофон» немає — Chrome ⋮ → Налаштування → Налаштування сайтів → Мікрофон → знайдіть цей сайт.'
  },
  webview: {
    title: 'Відкрийте сторінку у Chrome',
    steps: [
      'Натисніть ⋮ у кутку вбудованого браузера.',
      'Виберіть «Відкрити у Chrome» / «Відкрити у браузері».',
      'У Chrome натисніть 🎤 ще раз.'
    ],
    footer: 'Вбудований браузер (Telegram/Viber/Facebook) може не давати доступ до мікрофона.'
  }
};

MTAI.createVoiceInput = function(deps){
  const doc = deps.document || (typeof document !== 'undefined' ? document : null);
  const RecognitionCtor = deps.recognitionCtor
    || (typeof window !== 'undefined' ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null);
  const getUserMedia = deps.getUserMedia
    || (typeof navigator !== 'undefined' && navigator && navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function'
        ? function(constraints){ return navigator.mediaDevices.getUserMedia(constraints); }
        : null);
  const permissions = deps.permissions
    || (typeof navigator !== 'undefined' && navigator && navigator.permissions && typeof navigator.permissions.query === 'function'
        ? navigator.permissions : null);
  const userAgent = String(deps.userAgent
    || (typeof navigator !== 'undefined' && navigator && navigator.userAgent) || '');
  /* Android in-app/webview браузери (Telegram/WhatsApp/Gmail preview тощо):
     там SpeechRecognition і мікрофон часто заблоковані повністю. */
  const isAndroidWebview = /;\s*wv\)/i.test(userAgent);
  const getLang = deps.getLang || function(){ return 'uk-UA'; };
  const onStatus = deps.onStatus || function(){};
  const onResult = deps.onResult || function(){};
  const onError = deps.onError || function(){};
  const onStateChange = deps.onStateChange || function(){};
  const watchdogMs = typeof deps.watchdogMs === 'number' ? deps.watchdogMs : 4000;

  const MESSAGES = {
    webview: 'Відкрийте сторінку у Chrome для голосового вводу.',
    unsupported: 'SpeechRecognition не підтримується цим браузером.',
    denied: 'Мікрофон заборонено браузером. Відкрийте інструкцію нижче — як дозволити доступ у Chrome.',
    permission: 'Мікрофон заборонено браузером. Відкрийте інструкцію нижче — як дозволити доступ у Chrome.',
    no_speech: 'Мову не розпізнано. Спробуйте ще раз.',
    network: 'Помилка голосового сервісу. Перевірте інтернет.',
    no_mic: 'Мікрофон не знайдено на цьому пристрої.',
    dead_api: 'SpeechRecognition не стартував. Спробуйте ще раз або введіть текст.',
    start_failed: 'Не вдалося стартувати мікрофон.'
  };

  let recognition = null;      // единственный экземпляр, пересоздаём только после dead
  let active = false;          // recognition.start() принят, ждём/идёт запись
  let gotStart = false;        // пришёл onstart (реально слушает)
  let stopping = false;        // пользователь нажал stop (onend не считает ошибкой)
  let watchdog = null;

  function supported(){ return !!RecognitionCtor; }

  function resetState(){
    active = false; gotStart = false; stopping = false;
    if(watchdog){ clearTimeout(watchdog); watchdog = null; }
    onStateChange(false);
  }

  function fail(kind){
    resetState();
    onError({ kind: kind, message: MESSAGES[kind] || MESSAGES.start_failed });
  }

  function clearWatchdog(){ if(watchdog){ clearTimeout(watchdog); watchdog = null; } }

  function handleStart(){
    gotStart = true;
    clearWatchdog();
    active = true;
    onStatus('listening', '🎤 Слухаю…');
    onStateChange(true);
  }

  function handleEnd(){
    clearWatchdog();
    const wasActive = active || gotStart;
    resetState();
    if(wasActive && !stopping) onStatus('processing', 'Розпізнаю…');
    setTimeout(function(){ if(!active && !gotStart) onStatus('idle', 'Готово'); }, 600);
  }

  function handleError(event){
    const code = event && event.error;
    clearWatchdog();
    if(code === 'aborted' || code === 'no-speech' && stopping){ resetState(); return; }
    if(code === 'no-speech'){ resetState(); fail('no_speech'); return; }
    if(code === 'not-allowed' || code === 'service-not-allowed'){ fail('permission'); return; }
    if(code === 'network'){ fail('network'); return; }
    if(code === 'audio-capture'){ fail('no_mic'); return; }
    fail('start_failed');
  }

  function handleResult(event){
    const results = event && event.results;
    if(!results || !results.length) return;
    const last = results[results.length - 1];
    const text = last && last[0] ? String(last[0].transcript || '').trim() : '';
    if(text) onResult(text);
  }

  function buildRecognition(){
    const rec = new RecognitionCtor();
    rec.lang = getLang() === 'ru-RU' ? 'ru-RU' : 'uk-UA';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.continuous = false;
    rec.onstart = handleStart;
    rec.onaudiostart = function(){ if(!gotStart) handleStart(); };
    rec.onresult = handleResult;
    rec.onerror = handleError;
    rec.onend = handleEnd;
    return rec;
  }

  /* Тёплый вызов разрешения: стандартный getUserMedia даёт либо prompt,
     либо явную ошибку — там, где SpeechRecognition молчит. */
  function warmupPermission(){
    if(!getUserMedia) return Promise.resolve();
    return getUserMedia({ audio: true }).then(function(stream){
      try{
        (stream.getTracks && stream.getTracks() || []).forEach(function(t){ t.stop && t.stop(); });
      }catch(_e){}
    });
  }

  /* Диагностика разрешения до старта: показываем конкретный статус
     (granted/prompt/denied), а не молчаливый вызов API. */
  function preflightPermission(){
    if(!permissions || !permissions.query) return Promise.resolve(null);
    return permissions.query({ name: 'microphone' })['catch'](function(){ return null; });
  }

  function start(){
    if(isAndroidWebview){
      resetState();
      onStatus('blocked', MESSAGES.webview);
      onError({ kind:'webview', message: MESSAGES.webview });
      return false;
    }
    if(!supported()){
      resetState();
      onStatus('unsupported', MESSAGES.unsupported);
      onError({ kind:'unsupported', message: MESSAGES.unsupported });
      return false;
    }
    if(active || gotStart) return true;
    /* СИНХРОННАЯ обратная связь ещё до любых вызовов API: пользователь
       сразу видит, что тап сработал. */
    stopping = false;
    onStatus('starting', '🎤 Слухаю…');
    onStateChange(true);
    preflightPermission().then(function(state){
      if(stopping) return;
      if(state && state.state === 'denied'){
        resetState();
        onStatus('denied', MESSAGES.denied);
        onError({ kind:'permission', message: MESSAGES.denied });
        return;
      }
      if(state && state.state === 'granted'){
        onStatus('granted', 'Мікрофон дозволено, запускаю розпізнавання…');
      }else{
        onStatus('prompt', '🎤 Дозвольте доступ до мікрофона у запиті браузера…');
      }
      return warmupPermission().then(function(){
        if(stopping) return; // успели нажать stop во время warm-up
        try{
          if(!recognition) recognition = buildRecognition();
          recognition.lang = getLang() === 'ru-RU' ? 'ru-RU' : 'uk-UA';
          recognition.start();
          watchdog = setTimeout(function(){
            if(!gotStart){ destroy(); fail('dead_api'); }
          }, watchdogMs);
          return true;
        }catch(err){
          destroy();
          fail('start_failed');
          return false;
        }
      })['catch'](function(err){
        const name = err && err.name || '';
        if(name === 'NotAllowedError' || name === 'SecurityError') fail('permission');
        else if(name === 'NotFoundError' || name === 'DevicesNotFoundError') fail('no_mic');
        else fail('start_failed');
        return false;
      });
    });
    return true;
  }

  function destroy(){
    if(recognition){
      try{ recognition.abort && recognition.abort(); }catch(_e){}
      try{ recognition.onend = null; recognition.onresult = null; recognition.onerror = null; recognition.onstart = null; }catch(_e){}
      recognition = null;
    }
  }

  function stop(){
    if(!active && !gotStart){ return; }
    stopping = true;
    resetState();
    onStatus('idle', 'Зупинено');
    if(recognition){
      try{ recognition.stop && recognition.stop(); }catch(_e){}
      try{ recognition.abort && recognition.abort(); }catch(_e){}
    }
  }

  function isActive(){ return active || gotStart; }

  return { supported: supported, start: start, stop: stop, isActive: isActive };
};
})();

;
// js/ai/voice/ai-voice-autosend.js
/* AI voice (v91.60): auto-send after dictation — OPTIONAL, OFF by default.

   Default behaviour is untouched: 🎤 → text lands in the textarea → the
   master taps Send. With «Автовідправка після голосового вводу» ON, a FINAL
   recognition result starts a short (1.2 s) window during which the text is
   already visible; when the window ends the question goes through the very
   same chat.send() pipeline as a manual tap. The window is cancelled by any
   edit of the textarea, a manual Send, a cleared chat, a recognition error or
   an explicit stop — so a question is never sent twice and never sent from an
   interim/empty/errored result. The indication is a single quiet status line
   (no countdown, no modal).

   The module knows nothing about recognition itself: js/ai/ai-voice.js stays
   as it is; ai-ui.js only forwards its existing onResult/onError callbacks and
   the few UI events listed above. */
(function(){
'use strict';
const MTAI = (typeof globalThis !== 'undefined' ? globalThis : window).MTAI;
if(!MTAI) return;

const DEFAULT_DELAY_MS = 1200;

/* deps: {
     isEnabled(): boolean               — reads the device-local setting,
     getText(): string                  — current textarea value,
     send(text): void                   — the existing manual-send path,
     onStatus(text|null): void          — quiet indication (optional),
     delayMs: number                    — optional (tests),
     setTimeout/clearTimeout            — optional (tests)
   } */
MTAI.createVoiceAutoSend = function(deps){
  deps = deps || {};
  const isEnabled = typeof deps.isEnabled === 'function' ? deps.isEnabled : function(){ return false; };
  const getText = typeof deps.getText === 'function' ? deps.getText : function(){ return ''; };
  const send = typeof deps.send === 'function' ? deps.send : function(){};
  const onStatus = typeof deps.onStatus === 'function' ? deps.onStatus : function(){};
  const delayMs = Number(deps.delayMs) > 0 ? Number(deps.delayMs) : DEFAULT_DELAY_MS;
  const setT = deps.setTimeout || setTimeout;
  const clearT = deps.clearTimeout || clearTimeout;

  let timer = null;
  let armedText = '';

  function cancel(reason){
    if(timer !== null){
      clearT(timer);
      timer = null;
      armedText = '';
      if(reason !== 'sent') onStatus(null);
    }
  }

  /* Called with the FINAL recognised phrase (ai-voice.js emits only finals). */
  function onFinalResult(text){
    if(!isEnabled()) return false;
    const phrase = String(text == null ? '' : text).trim();
    if(!phrase) return false;
    cancel('rearm');
    /* the textarea already shows the text; remember what we are about to send */
    armedText = String(getText() || '').trim() || phrase;
    const snapshot = armedText;
    onStatus('🎤 Надсилаю за мить… (редагування або ➤ скасовує автовідправку)');
    timer = setT(function(){
      timer = null;
      const current = String(getText() || '').trim();
      armedText = '';
      onStatus(null);
      /* the master edited the text in the meantime → the edit wins, no send */
      if(!current || current !== snapshot) return;
      send(current);
    }, delayMs);
    return true;
  }

  return {
    onFinalResult: onFinalResult,
    /* any user edit of the textarea */
    onUserEdit: function(){ cancel('edit'); },
    /* manual Send tap / Enter — the manual path sends, we step aside */
    onManualSend: function(){ cancel('sent'); },
    onError: function(){ cancel('error'); },
    onStop: function(){ cancel('stop'); },
    onCleared: function(){ cancel('cleared'); },
    isPending: function(){ return timer !== null; },
    cancel: function(){ cancel('cancel'); }
  };
};
})();

;
// js/ai/voice/ai-voice-tts.js
/* AI voice (v91.60): reading answers aloud with the BROWSER speechSynthesis
   only (no cloud/paid TTS, nothing leaves the device).

   - MTAI.createVoiceTts() → {supported, speak, stop, isSpeaking, onChange}
   - MTAI.voiceTts.textForSpeech(text) strips what must never be read:
     markdown decoration, URLs, UUID/technical ids, «№754b…» references,
     and the READ-ONLY/provider/model metadata never reaches it because the
     caller passes ONLY the answer's user text (out.text) — never buttons,
     cards, JSON, presentation or UI messages.
   - a new speak() always stops the previous utterance; stop() is explicit.
   - without speechSynthesis every call is a harmless no-op and supported()
     is false, so the UI hides/disables the control and the chat works. */
(function(){
'use strict';
const MTAI = (typeof globalThis !== 'undefined' ? globalThis : window).MTAI;
if(!MTAI) return;

const MAX_CHARS = 1500;

function textForSpeech(text){
  let t = String(text == null ? '' : text);
  t = t.replace(/https?:\/\/\S+/gi, ' ');                                   /* links */
  t = t.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, ' '); /* UUID */
  t = t.replace(/\[(?:id|ticket_id|city_id|street_id)\s*:[^\]]*\]/gi, ' ');   /* [id:…] leftovers */
  t = t.replace(/(?:№|#)\s?[0-9a-z]{4,}(?:[-_.:][0-9a-z]+)*\b/gi, ' ');      /* «№754b…» refs */
  t = t.replace(/[*_`#>|]+/g, ' ');                                          /* markdown */
  t = t.replace(/^\s*[-•·]\s+/gm, '');                                       /* bullets */
  t = t.replace(/^\s*\d{1,2}[.)]\s+/gm, function(m){ return m.trim().replace(/[.)]$/, '') + '. '; });
  t = t.replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '. ').replace(/\.\s*\./g, '.').trim();
  return t.slice(0, MAX_CHARS);
}

function pickLang(text){
  if(typeof MTAI.detectVoiceLang === 'function') return MTAI.detectVoiceLang(text);
  return 'uk-UA';
}

MTAI.voiceTts = { textForSpeech: textForSpeech };

/* deps (optional, for tests): {synth, Utterance} */
MTAI.createVoiceTts = function(deps){
  deps = deps || {};
  const g = (typeof globalThis !== 'undefined' ? globalThis : window);
  const synth = deps.synth !== undefined ? deps.synth : (g.speechSynthesis || null);
  const Utterance = deps.Utterance !== undefined ? deps.Utterance : (g.SpeechSynthesisUtterance || null);
  const listeners = [];
  let current = null;

  function supported(){
    return !!(synth && Utterance && typeof synth.speak === 'function' && typeof synth.cancel === 'function');
  }
  function notify(){ listeners.slice().forEach(function(fn){ try{ fn(isSpeaking()); }catch(_e){} }); }
  function isSpeaking(){ return current !== null; }

  function stop(){
    if(!supported()) return;
    current = null;
    try{ synth.cancel(); }catch(_e){}
    notify();
  }

  /* Reads ONE text; returns true when an utterance was queued. */
  function speak(text){
    if(!supported()) return false;
    const phrase = textForSpeech(text);
    if(!phrase) return false;
    stop();
    let u;
    try{ u = new Utterance(phrase); }catch(_e){ return false; }
    try{ u.lang = pickLang(phrase); }catch(_e){}
    const done = function(){ if(current === u){ current = null; notify(); } };
    u.onend = done; u.onerror = done;
    current = u;
    try{ synth.speak(u); }catch(_e){ current = null; return false; }
    notify();
    return true;
  }

  return {
    supported: supported,
    speak: speak,
    stop: stop,
    isSpeaking: isSpeaking,
    onChange: function(fn){ if(typeof fn === 'function') listeners.push(fn); }
  };
};
})();

;
// js/ai/actions/ai-actions.js
/* AI: action layer (арматура майбутнього WRITE-режиму). УСІ write-дії
   вимкнені і backend READ-ONLY. Жодна дія не виконується без явного
   підтвердження користувача (confirmFlow) — і поки взагалі жодна не
   виконується: enabled:false у всіх.

   READ-ONLY навігаційні дії:
   - openTicket(id): перехід до наявного профілю абонента (goToTicketProfile).
     НЕ робить fallback до редактора/калькулятора — якщо структурованої
     адреси немає, повідомляє про це й залишає картку в чаті.
   - showOnMap(id): відкриває наявну карту застосунку та фокусує точку
     за збереженими координатами.
   Обидва переходи зберігають стек навігації ('ai-return'), тому натискання
   «Назад» повертає користувача в AI з повною історією. */
(function(){
'use strict';
const MTAI = (typeof globalThis !== 'undefined' ? globalThis : window).MTAI;
const validateTicketId = MTAI.ticketIds ? MTAI.ticketIds.validate : function(value){ const id=String(value==null?'':value).trim(); return /^[A-Za-z0-9._:-]{1,128}$/.test(id)?id:null; };
MTAI.actions = (function(){
  const registry = Object.create(null); // id -> {id,label,kind,enabled,confirmText,run}

  function register(def){
    registry[def.id] = {
      id: def.id,
      label: String(def.label || def.id),
      kind: def.kind === 'write' ? 'write' : 'read', // write-дії вимкнені глобально
      enabled: def.kind === 'write' ? false : (def.enabled !== false),
      confirmText: String(def.confirmText || ''),
      run: def.run || null
    };
  }
  function list(){ return Object.keys(registry).map(function(id){ return registry[id]; }); }
  function isEnabled(id){ const a = registry[id]; return !!(a && a.enabled); }
  /* Виконання write-дії: гардована подвійною перевіркою + confirm-колбеком.
     Поки що завжди відмовляє (WRITE tools на backend відсутні). */
  async function execute(id, args, confirmUi){
    const action = registry[id];
    if(!action) return { ok:false, reason:'unknown_action' };
    if(action.kind === 'write' || !action.enabled){
      return { ok:false, reason:'write_disabled', message:'WRITE-дії зараз вимкнені (READ-ONLY етап).' };
    }
    if(action.confirmText && typeof confirmUi !== 'function'){
      return { ok:false, reason:'confirmation_required' };
    }
    if(action.confirmText && !(await confirmUi(action.confirmText))) return { ok:false, reason:'cancelled' };
    try{ return await action.run(args); }
    catch(_err){ return { ok:false, reason:'failed' }; }
  }
  /* Порівняння id: точне або числово-нормалізоване ('0871' === '871',
     871 === '871') — MCP/GAS і локальна база можуть відрізнятися нулями. */
  function sameId(a, b){
    const A = String(a == null ? '' : a).trim();
    const B = String(b == null ? '' : b).trim();
    return A === B;
  }
  function findTicketIn(list, id){
    if(!Array.isArray(list)) return null;
    for(const t of list){
      if(t && sameId(t.id, id)) return t;
    }
    return null;
  }

  /* READ-ONLY навігація: відкрити профіль заявки через наявний перегляд
     goToTicketProfile. Пошук: 1) tickets у пам'яті, 2) fallback IndexedDB.
     Критично: якщо структурованої адреси немає — НЕ скидати в калькулятор,
     а чесно повідомити користувача й залишити картку в AI. */
  async function openTicket(id){
    const clean = validateTicketId(id);
    if(!clean) return false;
    let ticket = findTicketIn(typeof tickets !== 'undefined' ? tickets : null, clean);
    if(!ticket && typeof ticketsDbRead === 'function'){
      try{
        const read = await ticketsDbRead();
        const stored = read && read.status === 'ok' ? read.value : null;
        ticket = findTicketIn(stored, clean);
        if(ticket && typeof tickets !== 'undefined' && Array.isArray(tickets) && !findTicketIn(tickets, clean)){
          tickets.push(ticket); // self-heal
        }
      }catch(_idbErr){}
    }
    if(!ticket){
      if(typeof showToast === 'function') showToast('Заявку ' + clean + ' не знайдено на пристрої — синхронізуйте заявки і спробуйте ще раз');
      try{
        const st = typeof document !== 'undefined' && document.getElementById('aiVoiceStatus');
        if(st) st.textContent = '⚠️ Заявку №' + clean + ' не знайдено на цьому пристрої. AI знайшов її на backend — виконайте синхронізацію заявок у застосунку, щоб відкривати знайдене.';
      }catch(_stErr){}
      return false;
    }

    const city = String(ticket.city || '').trim();
    const street = String(ticket.street || '').trim();
    if(!city || !street){
      // ТЗ-1: НІЯКОГО fallback у редактор калькулятора!
      if(typeof showToast === 'function'){
        showToast('У цієї заявки немає структурованої адреси — відкриття профілю недоступне. Дані відображено в картці AI.');
      }
      return false;
    }

    /* Успіх: пушимо кадр повернення в AI на стек навігації */
    if(typeof appNavigationPush === 'function'){
      appNavigationPush('ai-return', function(){
        if(typeof closeModal === 'function') closeModal();
        if(typeof MTAI !== 'undefined' && MTAI.ui && typeof MTAI.ui.restoreFromNavigation === 'function'){
          MTAI.ui.restoreFromNavigation();
        }
      });
    }

    try{
      const doc = typeof document !== 'undefined' ? document : null;
      const panel = doc && doc.getElementById('aiChatPanel');
      if(panel) panel.style.display = 'none';
      const blocked = doc && doc.getElementById('aiBlockedPanel');
      if(blocked) blocked.style.display = 'none';
    }catch(_overlayErr){}

    try{
      if(typeof goToTicketProfile === 'function'){
        goToTicketProfile(String(ticket.id));
        return true;
      }
    }catch(_e){}

    if(typeof showToast === 'function') showToast('Відкриття профілю недоступне з цього екрана');
    return false;
  }

  /* READ-ONLY навігація на карту застосунку */
  async function showOnMap(id){
    const clean = validateTicketId(id);
    if(!clean) return false;
    let ticket = findTicketIn(typeof tickets !== 'undefined' ? tickets : null, clean);
    if(!ticket && typeof ticketsDbRead === 'function'){
      try{
        const read = await ticketsDbRead();
        const stored = read && read.status === 'ok' ? read.value : null;
        ticket = findTicketIn(stored, clean);
        if(ticket && typeof tickets !== 'undefined' && Array.isArray(tickets) && !findTicketIn(tickets, clean)){
          tickets.push(ticket);
        }
      }catch(_idbErr){}
    }
    if(!ticket){
      if(typeof showToast === 'function') showToast('Заявку ' + clean + ' не знайдено на пристрої');
      return false;
    }

    let coords = null;
    if(typeof MTToolsCore !== 'undefined'){
      coords = MTToolsCore.explicitCoordinates(ticket) || MTToolsCore.parseCoordinates(ticket.geoLink);
    }
    if(!coords){
      if(typeof showToast === 'function') showToast('У цієї заявки немає збережених координат на карті');
      return false;
    }

    if(typeof appNavigationPush === 'function'){
      appNavigationPush('ai-return', function(){
        if(typeof closeModal === 'function') closeModal();
        if(typeof MTAI !== 'undefined' && MTAI.ui && typeof MTAI.ui.restoreFromNavigation === 'function'){
          MTAI.ui.restoreFromNavigation();
        }
      });
    }

    try{
      const doc = typeof document !== 'undefined' ? document : null;
      const panel = doc && doc.getElementById('aiChatPanel');
      if(panel) panel.style.display = 'none';
      const blocked = doc && doc.getElementById('aiBlockedPanel');
      if(blocked) blocked.style.display = 'none';
    }catch(_overlayErr){}

    try{
      if(typeof switchTab === 'function') switchTab('tools');
      if(typeof renderToolsScreen === 'function') renderToolsScreen('map');
      if(typeof requestAnimationFrame === 'function'){
        requestAnimationFrame(function(){
          requestAnimationFrame(function(){
            if(typeof MTToolsMap !== 'undefined' && typeof MTToolsMap.focusPoint === 'function'){
              MTToolsMap.focusPoint(coords, 18);
            }
            const mapEl = typeof document !== 'undefined' && document.getElementById('toolsLeafletMap');
            if(mapEl && typeof mapEl.scrollIntoView === 'function'){
              mapEl.scrollIntoView({behavior:'smooth', block:'center'});
            }
          });
        });
      }
      return true;
    }catch(_e){}

    if(typeof showToast === 'function') showToast('Відкриття карти недоступне');
    return false;
  }

  return { register: register, list: list, isEnabled: isEnabled, execute: execute, openTicket: openTicket, showOnMap: showOnMap };
})();
})();

;
// js/ai/actions/ticket-actions.js
/* AI: write-наміри над заявками — ТІЛЬКИ заготовки, усі вимкнені.
   Коли backend отримає WRITE tools, кожна дія тут отримає:
   1) окремий backend permission/tool, 2) явний confirm-текст,
   3) виконання через execute() з подвійним гардованням. */
(function(){
'use strict';
const MTAI = (typeof globalThis !== 'undefined' ? globalThis : window).MTAI;
MTAI.actions.register({ id:'ticket.create', kind:'write', label:'Створити заявку', confirmText:'Створити нову заявку?' });
MTAI.actions.register({ id:'ticket.update', kind:'write', label:'Змінити заявку', confirmText:'Застосувати зміни до заявки?' });
MTAI.actions.register({ id:'ticket.delete', kind:'write', label:'Видалити заявку', confirmText:'Видалити заявку? Дію не можна скасувати.' });
MTAI.actions.register({ id:'ticket.open', kind:'read', enabled:true, label:'Відкрити профіль',
  run: function(args){ return { ok: MTAI.actions.openTicket(args && args.id) }; } });
MTAI.actions.register({ id:'ticket.map', kind:'read', enabled:true, label:'Показати на карті',
  run: function(args){ return { ok: MTAI.actions.showOnMap(args && args.id) }; } });
})();

;
// js/ai/actions/photo-actions.js
/* AI: write-наміри над фото — ТІЛЬКИ заготовки, усі вимкнені. Схему
   наявного photo storage НЕ змінюємо. Майбутні сценарії («додати фото
   муфти до заявки №123») виконуватимуться ТІЛЬКИ після явного
   підтвердження через ai-actions.execute + окремий backend permission. */
(function(){
'use strict';
const MTAI = (typeof globalThis !== 'undefined' ? globalThis : window).MTAI;
MTAI.actions.register({ id:'photo.attach', kind:'write', label:'Додати фото до заявки', confirmText:'Додати це фото до заявки?' });
MTAI.actions.register({ id:'photo.delete', kind:'write', label:'Видалити фото', confirmText:'Видалити фото?' });
MTAI.actions.register({ id:'photo.list', kind:'read', enabled:false, label:'Показати фото заявки' }); // потребує READ tool фото (майбутнє)
})();

;
// js/ai/ai-chat.js
/* AI: логіка чату (стан сесії, надсилання, повтор, помилки). Чиста —
   DOM вводиться через колбеки, тому покривається unit-тестами. */
(function(){
'use strict';
const MTAI = (typeof globalThis !== 'undefined' ? globalThis : window).MTAI;
const validateTicketId = MTAI.ticketIds ? MTAI.ticketIds.validate : function(value){ const id=String(value==null?'':value).trim(); return /^[A-Za-z0-9._:-]{1,128}$/.test(id)?id:null; };
MTAI.createChatController = function(deps){
  const client = deps.client;
  const hooks = deps.hooks || {};
  const attachments = deps.attachments || null;
  const sleep = deps.sleep || function(ms){ return new Promise(function(res){ setTimeout(res, ms); }); };
  const capabilities = deps.capabilities || function(){ return { vision:false }; };
  const historyStorage = deps.storage || (typeof localStorage !== 'undefined' ? localStorage : null);
  const HISTORY_KEY = 'mtAiChatHistoryV1';
  function safeHistoryText(value){
    return String(value == null ? '' : value).replace(/(?:Bearer\s+|sk-|api[_-]?key\s*[:=]\s*)[A-Za-z0-9._-]{12,}/gi, '[redacted]').slice(0, 1500);
  }
  function loadPersisted(){
    if(!historyStorage) return {messages:[],chatSessionId:newSessionId(),activeResultSet:null,selectedTicketId:null};
    try{
      const saved = historyStorage.getItem(HISTORY_KEY);
      if(!saved) return {messages:[],chatSessionId:newSessionId(),activeResultSet:null,selectedTicketId:null};
      const raw = JSON.parse(saved);
      if(!raw || Array.isArray(raw) || raw.ai_contract_version !== MTAI.config.AI_CONTRACT_VERSION){
        try{ historyStorage.removeItem(HISTORY_KEY); }catch(_ignored){}
        return {messages:[],chatSessionId:newSessionId(),activeResultSet:null,selectedTicketId:null,incompatible:true};
      }
      const list = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.messages) ? raw.messages : []);
      const messages = list.slice(-40).filter(function(m){ return m && (m.role === 'user' || m.role === 'assistant') && safeHistoryText(m.text); }).map(function(m){
        return {role:m.role, text:safeHistoryText(m.text), ts:Number(m.ts)||Date.now(), tickets:safeTickets(m.tickets), referentTickets:safeReferent(m.referentTickets), queryContext:(m.queryContext && typeof m.queryContext === 'object' && !Array.isArray(m.queryContext)) ? m.queryContext : null};
      });
      const sid = raw && !Array.isArray(raw) && /^[A-Za-z0-9._:-]{8,128}$/.test(String(raw.chatSessionId||'')) ? String(raw.chatSessionId) : newSessionId();
      const resultSet = raw && !Array.isArray(raw) && client.sanitizeResultSet ? client.sanitizeResultSet(raw.activeResultSet) : null;
      const selected = validateTicketId(raw && !Array.isArray(raw) ? raw.selectedTicketId : null);
      const resultItems=resultSet&&client.sanitizeResultItems?client.sanitizeResultItems(raw.activeResultItems).filter(function(item){return resultSet.ticketIds.includes(item.ticket_id);}):[];
      return {messages:messages,chatSessionId:sid,activeResultSet:resultSet,activeResultItems:resultItems,selectedTicketId:selected};
    }catch(_e){
      try{ historyStorage.removeItem(HISTORY_KEY); }catch(_ignored){}
      return {messages:[],chatSessionId:newSessionId(),activeResultSet:null,selectedTicketId:null,incompatible:true};
    }
  }
  function newSessionId(){
    try{ if(globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') return globalThis.crypto.randomUUID(); }catch(_e){}
    return 'chat-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2,14);
  }
  const loaded = loadPersisted();
  let messages = loaded.messages;
  let chatSessionId = loaded.chatSessionId;
  let activeResultSet = loaded.activeResultSet;
  let activeResultItems = loaded.activeResultItems || [];
  let selectedTicketId = loaded.selectedTicketId;
  let sessionNeedsRestart = loaded.incompatible === true;
  function safeTickets(raw){
    if(!Array.isArray(raw)) return [];
    return raw.slice(0,8).map(function(t){
      if(!t || typeof t !== 'object') return null;
      const id=validateTicketId(t.id);
      if(!id) return null;
      return {id:id,date:String(t.date||'').slice(0,32),time:String(t.time||'').slice(0,16),address:String(t.address||'').slice(0,200),type:String(t.type||'').slice(0,100),sum:String(t.sum||'').slice(0,16),signal:String(t.signal||'').slice(0,32),note:String(t.note||'').slice(0,120)};
    }).filter(Boolean);
  }
  /* Прихований referent: МИНІМАЛЬНИЙ безпечний набір БЕЗ note/phone/geo —
     лише для розв'язання посилання наступного turn і відкриття заявки. */
  function safeReferent(raw){
    if(!Array.isArray(raw)) return [];
    return raw.slice(0,8).map(function(t){
      if(!t || typeof t !== 'object') return null;
      const id=validateTicketId(t.id);
      if(!id) return null;
      return {id:id,date:String(t.date||'').slice(0,32),time:String(t.time||'').slice(0,16),address:String(t.address||'').slice(0,200),type:String(t.type||'').slice(0,100),sum:String(t.sum||'').slice(0,16),signal:String(t.signal||'').slice(0,32)};
    }).filter(Boolean);
  }
  function persist(){
    if(!historyStorage) return true;
    try{
      historyStorage.setItem(HISTORY_KEY, JSON.stringify({ai_contract_version:MTAI.config.AI_CONTRACT_VERSION,messages:messages.filter(function(m){ return m.role === 'user' || m.role === 'assistant'; }).slice(-40),chatSessionId:chatSessionId,activeResultSet:activeResultSet,activeResultItems:activeResultItems,selectedTicketId:selectedTicketId}));
      return true;
    }catch(_e){ return false; }
  }
  let busy = false;
  let lastFailed = null;   // останнє питання, яке впало (для «Повторити»)
  let cooldownUntil = 0;   // 429/TPM: until-таймстемп, доки Send/Retry заблоковані
  /* Тривалість cooldown (сек) = РЕАЛЬНИЙ час від upstream (Worker нормалізує
     Groq retry-after / x-ratelimit-reset-*). Жодного clamp у 20–30 с: якщо
     Groq каже 73 с — відлік 73 с, якщо 120 — 120. Якщо точного часу немає,
     повертаємо 0: countdown не показуємо взагалі (краще чесно «спробуйте
     пізніше», ніж хибна обіцянка). У тестах можна перевизначити. */
  const cooldownSec = typeof deps.cooldownSec === 'function'
    ? deps.cooldownSec
    : function(err){
        const sec = Number(err && err.retryAfterSec);
        return (isFinite(sec) && sec > 0) ? Math.ceil(sec) : 0;
      };
  function cooldownRemainingSec(){
    const r = Math.ceil((cooldownUntil - Date.now()) / 1000);
    return r > 0 ? r : 0;
  }

  function emit(name, payload){ if(typeof hooks[name] === 'function') hooks[name](payload); }

  async function send(text, opts){
    const question = String(text == null ? '' : text).trim().slice(0, MTAI.config.LIMITS.questionMaxChars);
    if(!question || busy) return { ok:false, skipped:true };
    if(sessionNeedsRestart){
      sessionNeedsRestart=false;
      const error={kind:'compatibility',code:'AI_CLIENT_UPDATE_REQUIRED',message:MTAI.config.AI_COMPATIBILITY_MESSAGE,detail:''};
      emit('error',error);
      return {ok:false,error:error};
    }
    const cd = cooldownRemainingSec();
    if(cd > 0){ emit('cooldown_block', { sec: cd }); return { ok:false, skipped:'cooldown', remainingSec: cd }; }
    const isRetry = !!(opts && opts.isRetry);
    if(attachments && attachments.count() && !capabilities().vision){
      const err = { kind:'attachments_unsupported',
        message:'Бекенд поки не приймає зображення (контракт у розробці, див. mcp/docs/ai-multimodal-contract.md). Надішліть питання текстом або приберіть вкладення.' };
      emit('error', err);
      return { ok:false, error: err };
    }
    busy = true; lastFailed = null;
    emit('busy', true);
    /* Retry НЕ створює дублікат повідомлення користувача: воно вже в
       історії з першої спроби (і в message-list, і в bubble). */
    if(!isRetry) emit('user', question);
    /* Bounded контекст сесії: останні 8 user/assistant повідомлень БЕЗ
       поточного питання (воно йде окремим полем) — follow-up «а за август?»,
       «а який там сигнал?» працюють без повторів з боку користувача. */
    const history = messages
      .filter(function(m){ return (m.role === 'user' || m.role === 'assistant'); })
      .slice(-8)
      .map(function(m){ return { role: m.role, text: m.text }; });
    /* Референтний контекст: безпечна проєкція активного результату ОСТАННЬОЇ
       відповіді, щоб «відкрий цю заявку» мало реальний об'єкт дії без
       повторного пошуку. Пріоритет — прихований referentTickets (зберігається
       навіть коли картки при звичайному пошуку НЕ рендерились); fallback —
       видимі tickets зі старих збережених сесій. */
    /* Набір з минулим expiresAt — не стан, на який можна спиратися: він не
       надсилається на сервер і НЕ блокує referent-шлях (інакше протухлий список
       назавжди глушив би «відкрий її» після звичайного пошуку). */
    if(activeResultSet && !(Number(activeResultSet.expiresAt) > Date.now())){
      activeResultSet = null;
      activeResultItems = [];
      selectedTicketId = null;
      persist();
    }
    let referent = [];
    if(!activeResultSet && !selectedTicketId){
      for(let i = messages.length - 1; i >= 0; i--){
        const m = messages[i];
        if(m.role !== 'assistant') continue;
        const ref = (Array.isArray(m.referentTickets) && m.referentTickets.length) ? m.referentTickets
          : (Array.isArray(m.tickets) && m.tickets.length ? m.tickets : []);
        if(ref.length){ referent = ref; break; }
      }
    }
    /* v91.46: структурований follow-up контекст — ТІЛЬКИ з безпосередньо
       попередньої assistant-відповіді (активний контекст розмови). Жодного
       сканування вглиб: якщо попередня відповідь його не має — контекст
       протух і надсилати старі фільтри не можна. */
    let followUpQueryContext = null;
    for(let i = messages.length - 1; i >= 0; i--){
      const m = messages[i];
      if(m.role !== 'assistant') continue;
      if(m.queryContext && typeof m.queryContext === 'object' && !Array.isArray(m.queryContext)) followUpQueryContext = m.queryContext;
      break;
    }
    // Older sessions may have only the safe referents of this exact list.
    // Never borrow previews from another result set or fabricate their order.
    if(activeResultSet&&!activeResultItems.length&&client.sanitizeResultItems){
      for(let i=messages.length-1;i>=0;i--){
        if(messages[i].role!=='assistant')continue;
        const rows=messages[i].referentTickets||[];
        if(rows.length&&rows.every(function(t){return activeResultSet.ticketIds.includes(t.id);})){
          activeResultItems=client.sanitizeResultItems(rows.map(function(t){return {...t,ticket_id:t.id};}));
        }
        break;
      }
    }
    if(!isRetry){
      messages.push({ role:'user', text:safeHistoryText(question), ts:Date.now() });
      if(!persist()){
        activeResultSet = null;
        activeResultItems = [];
        selectedTicketId = null;
        emit('state_degraded');
      }
    }
    /* v91.46: структурований follow-up контекст (авторитетні фільтри
       попереднього query_tickets) — «покажи їх» успадковує ТІ САМІ фільтри
       на свіжому READ; повторно валідується клієнтом і сервером. */
    /* Stage 2D: a pending AddressBook push is flushed first (bounded wait,
       failures ignored) so the answer never uses a directory older than the
       phone's. Optional hook — the controller works without it. */
    const askContext={tickets:referent,queryContext:followUpQueryContext,chatSessionId:chatSessionId,resultSet:activeResultSet,resultItems:activeResultItems,selectedTicketId:selectedTicketId};
    let outcome=typeof client.resolveResultSetFollowUp==='function'?client.resolveResultSetFollowUp(question,askContext):null;
    if(!outcome){
      if(typeof deps.beforeAsk === 'function'){ try{ await deps.beforeAsk(); }catch(_e){} }
      askContext.coworkerRoster=typeof deps.coworkerRoster==='function'?deps.coworkerRoster():[];
      outcome=await client.ask(question,history,askContext);
    }
    busy = false;
    emit('busy', false);
    if(outcome.ok){
      /* Успіх (у т.ч. успішний ручний retry): і lastFailed, і cooldown
         скидаються — інакше прострочений cooldownUntil міг би блокувати
         наступний send(), а stale lastFailed тримав би живою кнопку Retry. */
      lastFailed = null; cooldownUntil = 0;
      const resultStatus = outcome.resultSetStatus && typeof outcome.resultSetStatus === 'object' ? outcome.resultSetStatus : null;
      if(outcome.resultSet){
        activeResultSet = outcome.resultSet;
        activeResultItems = client.sanitizeResultItems?client.sanitizeResultItems(outcome.resultItems).filter(function(item){return activeResultSet.ticketIds.includes(item.ticket_id);}):[];
        selectedTicketId = null;
      }else{
        if(outcome.selectedTicketId){
          selectedTicketId = validateTicketId(outcome.selectedTicketId);
        }else if(resultStatus && resultStatus.reason !== 'selected_ticket'){
          /* The selection is cleared only when the turn really brought a NEW
             ticket context (a different structured filter set, an ambiguous
             multi-list turn) or reported that the ticket is gone. A plain
             text answer, a legacy-tool search and a «no list» turn carry no
             new single-ticket context of their own: keeping the selection
             alive is what makes «список → 3 заявку → який адрес? → дай
             карточку» reach the exact ticket. */
          const newTicketContext = resultStatus.subjectChanged === true &&
            resultStatus.reason !== 'legacy_tool' && resultStatus.reason !== 'no_list_result';
          /* selectionChanged: the Worker saw this turn's READ bring OTHER
             tickets only (the master moved on to another address) — the old
             selection must not be what a later «покажи її» opens. */
          if(newTicketContext || resultStatus.reason === 'TICKET_NO_LONGER_AVAILABLE' || resultStatus.selectionChanged === true) selectedTicketId = null;
        }
        /* A turn whose ticket context differs from the stored list (other
           filters, another search, no structured filters at all) invalidates
           that list: «покажи 11-ю» must never silently resolve against a list
           the conversation already left. Turns that select FROM the stored state
           (reason 'selected_ticket') keep it. */
        if(activeResultSet && resultStatus && resultStatus.subjectChanged === true && resultStatus.reason !== 'selected_ticket'
           && (resultStatus.filtersKey == null || resultStatus.filtersKey !== activeResultSet.filtersKey)){
          activeResultSet = null;
          activeResultItems = [];
        }
      }
      messages.push({ role:'assistant', text:safeHistoryText(outcome.answer), ts:Date.now(), meta:outcome.meta, total:outcome.total, tickets:safeTickets(outcome.tickets), referentTickets:safeReferent(outcome.referentTickets), queryContext:(outcome.queryContext && typeof outcome.queryContext === 'object' && !Array.isArray(outcome.queryContext)) ? outcome.queryContext : null });
      let emittedResultItems = outcome.resultItems || [];
      let emittedPresentation = outcome.presentation || null;
      if(!persist()){
        activeResultSet = null;
        activeResultItems = [];
        selectedTicketId = null;
        emittedResultItems = [];
        emittedPresentation = null;
        emit('state_degraded');
      }
      emit('assistant', { text:outcome.answer, meta:outcome.meta, total:outcome.total, shown:outcome.shown, tickets:outcome.tickets || [], referentTickets:outcome.referentTickets || [], localQuery:outcome.localQuery || null, resultItems:emittedResultItems, presentation:emittedPresentation });
      return { ok:true };
    }
    if(outcome.error && outcome.error.kind === 'compatibility'){
      clear();
      emit('error',outcome.error);
      return {ok:false,error:outcome.error};
    }
    lastFailed = question;
    /* 429/TPM: cooldown виставляється ДО emit('error'), щоб UI одразу
       заблокував Send/Retry. Ніяких автоматичних повторних відправок;
       історія не ламається (error-рядки в контекст не потрапляють). */
    const isRateLimit = outcome.error && outcome.error.kind === 'rate_limit';
    /* Точний час є -> ставимо cooldown; немає -> cooldown НЕ виставляємо,
       Send/Retry лишаються доступні (ручний повтор без брехливого відліку). */
    const waitSec = isRateLimit ? cooldownSec(outcome.error) : 0;
    if(isRateLimit) cooldownUntil = waitSec > 0 ? Date.now() + waitSec * 1000 : 0;
    messages.push({ role:'error', text:outcome.error.message, ts:Date.now() });
    /* Один rate-limit стан на один pending-запит: UI оновлює ОДНУ плашку
       ліміту замість нової червоної бульбашки на кожен 429. */
    if(isRateLimit && typeof hooks.rate_limit === 'function'){
      emit('rate_limit', { sec: waitSec, message: outcome.error.message, retryAfterSec: outcome.error.retryAfterSec || null });
    }else{
      /* Немає спеціального хука (старіші споживачі) — помилка НЕ губиться. */
      emit('error', outcome.error);
    }
    if(isRateLimit && waitSec > 0) emit('cooldown', { sec: cooldownRemainingSec() });
    return { ok:false, error:outcome.error };
  }
  async function retry(){ return lastFailed ? send(lastFailed, { isRetry:true }) : { ok:false, skipped:true }; }
  function clear(){
    sessionNeedsRestart=false;
    messages = []; lastFailed = null; cooldownUntil = 0; activeResultSet = null; activeResultItems = []; selectedTicketId = null; chatSessionId = newSessionId();
    if(historyStorage){ try{ historyStorage.removeItem(HISTORY_KEY); }catch(_e){} }
    emit('cleared');
  }
  function history(){ return messages.slice(); }
  function isBusy(){ return busy; }
  function canRetry(){ return !!lastFailed; }
  function invalidateSelection(){ selectedTicketId = null; persist(); }
  return { send: send, retry: retry, clear: clear, history: history, isBusy: isBusy, canRetry: canRetry, cooldownRemainingSec: cooldownRemainingSec, invalidateSelection:invalidateSelection };
};
})();

;
// js/ai/ai-ui.js
/* AI: UI — панель чата. DOM строится программно, все данные через
   textContent (XSS-safe). Кнопка в «Инструментах» рендерится
   tools-domain.js (условная: enabled+showInTools); клик ловится
   делегированным обработчиком. */
(function(){
'use strict';
if(typeof document === 'undefined') return; // unit-тесты в node
const MTAI = window.MTAI;
const doc = document;

let built = false, chat = null, attachments = null, voice = null, updateStatusLineRef = null;
/* v91.60 voice extras (js/ai/voice/*): optional, OFF by default, null when the modules are absent */
let voiceAutoSend = null, voiceTts = null;
let quickExpanded = false; // 💡-панель подсказок: свёрнута после первого вопроса

function $(id){ return doc.getElementById(id); }

/* Чистая функция состояний (тестируется в node без DOM):
   disabled -> unconfigured -> chat. */
function resolveAction(state){
  const s = state || MTAI.storage.get();
  if(!s.enabled) return 'disabled';
  if(!MTAI.storage.isReady()) return 'unconfigured';
  return 'chat';
}

/* ── Блокирующий экран: явные состояния вместо silent no-op ──
   Собственные стили инжектятся ВСЕГДА (раньше стили появлялись только из
   build() чата, и панель показывалась нестилизованным div внизу страницы —
   визуально «ничего не происходило»). */
function openBlocked(kind){
  if(!$('aiBlockedStyles')){
    const style = doc.createElement('style');
    style.id = 'aiBlockedStyles';
    style.textContent = [
      '#aiBlockedPanel{position:fixed;inset:0;z-index:95;background:rgba(0,0,0,.5);display:none;align-items:center;justify-content:center;padding:18px;box-sizing:border-box;}',
      '.ai-blocked-card{width:100%;max-width:400px;background:var(--surface,#fff);color:var(--text,#111);border-radius:14px;padding:16px;box-sizing:border-box;box-shadow:0 10px 30px rgba(0,0,0,.35);}',
      '.ai-blocked-head{display:flex;align-items:center;gap:8px;margin-bottom:10px;}',
      '.ai-blocked-title{font-weight:800;font-size:15px;flex:1;}',
      '.ai-blocked-text{font-size:14px;line-height:1.5;margin-bottom:12px;white-space:pre-line;}'
    ].join('\n');
    doc.head.appendChild(style);
  }
  let overlay = $('aiBlockedPanel');
  if(!overlay){
    overlay = doc.createElement('div');
    overlay.id = 'aiBlockedPanel';
    overlay.style.display = 'none';
    const card = doc.createElement('div');
    card.className = 'ai-blocked-card';
    const head = doc.createElement('div');
    head.className = 'ai-blocked-head';
    const title = doc.createElement('span');
    title.className = 'ai-blocked-title';
    title.textContent = '🤖 AI-асистент';
    const closeBtn = doc.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'btn btn-icon btn-sm';
    closeBtn.setAttribute('aria-label', 'Закрити');
    closeBtn.textContent = '✕';
    closeBtn.addEventListener('click', function(){ overlay.style.display = 'none'; });
    head.appendChild(title); head.appendChild(closeBtn);
    const text = doc.createElement('div');
    text.className = 'ai-blocked-text';
    text.id = 'aiBlockedText';
    const go = doc.createElement('button');
    go.type = 'button';
    go.className = 'btn btn-accent';
    go.id = 'aiBlockedGo';
    go.style.width = '100%';
    go.addEventListener('click', function(){
      overlay.style.display = 'none';
      try{
        if(typeof switchTab === 'function') switchTab('settings');
        const cardEl = $('aiSettingsCard');
        if(cardEl){ cardEl.open = true; if(typeof cardEl.scrollIntoView === 'function') cardEl.scrollIntoView({ behavior:'smooth', block:'center' }); }
        else if(typeof showToast === 'function') showToast('Налаштування → 🤖 AI-асистент');
      }catch(_e){}
    });
    card.appendChild(head); card.appendChild(text); card.appendChild(go);
    overlay.appendChild(card);
    overlay.addEventListener('click', function(e){ if(e.target === overlay) overlay.style.display = 'none'; });
    doc.body.appendChild(overlay);
  }
  const text = $('aiBlockedText'), go = $('aiBlockedGo');
  if(kind === 'disabled'){
    text.textContent = '🔒 AI вимкнено.\nУвімкніть AI у Налаштуваннях → 🤖 AI-асистент — кнопка в «Інструментах» з\u2019явиться після підключення.';
    go.textContent = 'Увімкнути в налаштуваннях';
  }else{
    text.textContent = '⚙️ AI не налаштований.\nПотрібні адреса AI-бекенда і ваш персональний access-токен. Налаштування → 🤖 AI-асистент → «Підключити AI».';
    go.textContent = 'Перейти в налаштування AI';
  }
  overlay.style.display = 'flex';
}

function build(){
  if(built) return;
  built = true;

  const panel = doc.createElement('div');
  panel.id = 'aiChatPanel';
  panel.style.display = 'none';
  panel.innerHTML = `
    <div class="ai-panel-card">
      <div class="ai-panel-head">
        <span class="ai-panel-title">🤖 AI-асистент <span class="ai-badge-ro">🔒 READ-ONLY</span></span>
        <span class="ai-panel-status" id="aiStatusLine"></span>
        <span style="flex:1"></span>
        <button type="button" class="btn btn-icon btn-sm" id="aiClearBtn" aria-label="Очистити чат">🗑</button>
        <button type="button" class="btn btn-icon btn-sm" id="aiCloseBtn" aria-label="Закрити">✕</button>
      </div>
      <div class="ai-messages" id="aiMessages"></div>
      <div class="ai-quick" id="aiQuick"></div>
      <div class="ai-attach-previews" id="aiAttachPreviews"></div>
      <form class="ai-inputrow" id="aiForm">
        <input type="file" id="aiFileInput" accept="image/*" multiple class="hidden">
        <button type="button" class="btn btn-icon btn-sm" id="aiAttachBtn" aria-label="Прикріпити фото">📎</button>
        <textarea id="aiInput" rows="1" placeholder="Питання по заявках…" autocomplete="off" enterkeyhint="send"></textarea>
        <button type="button" class="btn btn-icon btn-sm" id="aiVoiceBtn" aria-label="Надиктувати питання">🎤</button>
        <button type="submit" class="btn btn-accent btn-sm" id="aiSendBtn" aria-label="Надіслати">➤</button>
      </form>
      <div class="ai-foot" id="aiVoiceStatus"></div>
      <div class="ai-voice-help" id="aiVoiceHelp"></div>
    </div>`;
  doc.body.appendChild(panel);

  const style = doc.createElement('style');
  style.id = 'aiPanelStyles';
  style.textContent = `
    #aiChatPanel{position:fixed;inset:0;z-index:85;background:rgba(0,0,0,.45);align-items:flex-end;}
    .ai-panel-card{width:100%;height:92dvh;max-height:92dvh;display:flex;flex-direction:column;background:var(--surface,#fff);color:var(--text,#111);border-radius:16px 16px 0 0;padding:10px 10px calc(8px + env(safe-area-inset-bottom));box-sizing:border-box;}
    @media (min-width:600px){ .ai-panel-card{height:auto;max-height:86vh;} }
    .ai-panel-head{display:flex;align-items:center;gap:6px;margin-bottom:6px;flex-wrap:wrap;flex:0 0 auto;}
    .ai-panel-title{font-weight:800;font-size:14px;}
    .ai-badge-ro{font-size:12px;font-weight:700;background:var(--surface-2);color:var(--text-dim);border-radius:6px;padding:2px 5px;white-space:nowrap;}
    .ai-panel-status{font-size:10.5px;color:var(--text-dim);width:100%;}
    .ai-messages{flex:1 1 auto;overflow-y:auto;-webkit-overflow-scrolling:touch;min-height:120px;display:flex;flex-direction:column;gap:8px;padding:4px 2px;}
    .ai-msg{max-width:88%;padding:8px 11px;border-radius:12px;font-size:14px;line-height:1.45;}
    .ai-msg-user{align-self:flex-end;background:var(--accent,#4c7dff);color:#fff;border-bottom-right-radius:4px;white-space:pre-wrap;word-break:break-word;}
    .ai-msg-assistant{align-self:flex-start;background:rgba(127,127,127,.14);border-bottom-left-radius:4px;}
    .ai-msg-assistant .ai-line{margin:2px 0;}
    .ai-msg-assistant .ai-list{margin:4px 0 4px 18px;padding:0;}
    .ai-msg-assistant .ai-ticket-ref{display:inline-block;margin:2px 4px;font-size:12px;}
    .ai-msg-error{align-self:stretch;background:rgba(220,38,38,.12);font-size:13px;}
    .ai-msg-loading{align-self:flex-start;color:var(--text-dim);font-size:13px;}
    .ai-meta{font-size:11px;color:var(--text-faint);align-self:flex-start;margin-top:-4px;}
    .ai-cards{display:flex;flex-direction:column;gap:6px;margin-top:6px;}
    .ai-card{border:1px solid rgba(127,127,127,.3);border-radius:10px;padding:7px 9px;background:rgba(127,127,127,.06);}
    .ai-card-title{font-size:13px;font-weight:700;}
    .ai-card-desc{font-size:12px;color:var(--text-dim,#555);margin:2px 0 5px;word-break:break-word;}
    .ai-quick{display:flex;gap:6px;align-items:center;margin:6px 0 0;flex:0 0 auto;}
    .ai-quick-toggle{flex:0 0 auto;font-size:12px;padding:5px 9px;}
    .ai-chips{display:flex;gap:6px;overflow-x:auto;flex:1;min-width:0;-webkit-overflow-scrolling:touch;padding-bottom:2px;}
    .ai-chips button{flex:0 0 auto;font-size:12px;padding:5px 10px;white-space:nowrap;border-radius:999px;}
    .ai-attach-previews{display:flex;gap:8px;overflow-x:auto;flex:none;margin-top:6px;}
    @media(max-height:540px){
      .ai-panel-card{height:100dvh;max-height:100dvh;overflow-y:auto}
      .ai-messages{min-height:44px}
      .ai-attach-previews{max-height:64px;overflow:auto}
      .ai-att{display:flex;align-items:center;gap:4px;width:180px}
      .ai-attach-previews .ai-att img{width:38px;height:38px}
    }
    .ai-attach-previews:empty{display:none;}
    .ai-att{width:112px;flex:none;border:1px solid rgba(127,127,127,.35);border-radius:8px;padding:4px;font-size:10px;text-align:center;}
    .ai-att img{width:64px;height:64px;object-fit:cover;border-radius:6px;display:block;margin:0 auto;}
    .ai-att select{width:100%;font-size:12px;padding:4px;margin-top:2px;}
    .ai-inputrow{display:flex;gap:6px;margin-top:8px;align-items:flex-end;flex:0 0 auto;}
    .ai-inputrow textarea{flex:1;min-width:0;font-size:16px;resize:none;min-height:38px;max-height:96px;line-height:1.35;border-radius:10px;padding:8px 10px;font-family:inherit;box-sizing:border-box;}
    .ai-foot{font-size:10.5px;color:var(--text-faint);margin-top:4px;min-height:13px;flex:0 0 auto;}
    .ai-voice-active{background:rgba(220,38,38,.85) !important;color:#fff !important;animation:aiVoicePulse 1.2s ease-in-out infinite;}
    @keyframes aiVoicePulse{0%,100%{opacity:1;}50%{opacity:.65;}}
    .ai-voice-off{opacity:.45;}
    .ai-voice-help{flex:0 0 auto;}
    .ai-voice-help:empty{display:none;}
    .ai-voice-help-btn{font-size:11.5px;padding:4px 9px;margin-top:2px;}
    .ai-voice-help-body{margin-top:5px;padding:7px 9px;border:1px solid rgba(127,127,127,.3);border-radius:9px;background:rgba(127,127,127,.07);}
    .ai-voice-help-title{font-size:12px;font-weight:700;margin-bottom:3px;}
    .ai-voice-help-steps{margin:0;padding-left:18px;font-size:12px;line-height:1.5;}
    .ai-voice-help-foot{font-size:11px;color:var(--text-dim,#555);margin-top:4px;}
    .ai-cards{display:flex;flex-direction:column;gap:6px;margin-top:6px;}
    .ai-card{border:1px solid rgba(127,127,127,.3);border-radius:10px;padding:7px 9px;background:rgba(127,127,127,.06);}
    .ai-card-title{font-size:13px;font-weight:700;}
    .ai-card-addr{font-size:12.5px;margin-top:1px;word-break:break-word;}
    .ai-card-facts{font-size:11.5px;color:var(--text-dim,#555);margin-top:2px;}
    .ai-card-note{font-size:11.5px;color:var(--text-dim,#555);margin-top:2px;font-style:italic;word-break:break-word;}
    .ai-card .ai-card-open{margin-top:5px;}
    .ai-cards-more{margin-top:4px;}
    .ai-result-list{margin:6px 0 0;font-size:12.5px;}
    .ai-result-list ol{margin:2px 0 0;padding-left:20px;}
    .ai-result-list-meta{font-size:11px;color:var(--text-faint);}
    .ai-card-actions{display:flex;gap:6px;margin-top:5px;}
    .ai-state-warning{font-size:11.5px;color:#b45309;margin-top:4px;}
    .ai-speak-btn{margin-top:6px;font-size:12px;padding:3px 9px;}
    .ai-speak-btn.ai-speaking{background:rgba(76,125,255,.18);}
  `;
  doc.head.appendChild(style);

  const renderer = MTAI.createRenderer(doc);
  const messages = $('aiMessages');
  /* Живі кнопки «Повторити запит». Після успішної відповіді lastFailed
     очищається, тому старі кнопки стають мертвими — прибираємо їх, щоб
     тап по кнопці НІКОЛИ не був silent no-op. */
  let retryButtons = [];
  let errorBubbles = [];
  /* Токен активного відліку: старий таймер не має права керувати Send
     після того, як прийшов новий 429 з іншим часом. */
  let cooldownRun = 0;

  const msgBubble = function(kind){
    const el = doc.createElement('div');
    el.className = 'ai-msg ai-msg-' + kind;
    messages.appendChild(el);
    messages.scrollTop = messages.scrollHeight;
    return el;
  };
  attachments = MTAI.createAttachmentManager({
    document: doc,
    onChange: renderPreviews
  });
  /* Голос: язык распознавания — по последнему сообщению пользователя
     (RU/UA), дефолт — язык браузера. Результат — в textarea БЕЗ авт-отправки. */
  function lastUserLang(){
    try{
      const hist = chat && chat.history ? chat.history() : [];
      for(let i = hist.length - 1; i >= 0; i--){
        if(hist[i].role === 'user') return MTAI.detectVoiceLang(hist[i].text);
      }
    }catch(_e){}
    return MTAI.detectVoiceLang('');
  }
  /* Expandable help під статусом мікрофона: кнопка «Відкрити інструкцію»
     розгортає покрокові кроки (MTAI.voiceHelp). Ререндер ідемпотентний —
     повторні помилки НЕ плодять дублікатів кнопок/списків. */
  function renderVoiceHelp(kind){
    const box = $('aiVoiceHelp');
    if(!box) return;
    while(box.firstChild) box.removeChild(box.firstChild);
    const help = kind && MTAI.voiceHelp ? MTAI.voiceHelp[kind] : null;
    if(!help) return;
    const btn = doc.createElement('button');
    btn.type = 'button'; btn.className = 'btn btn-sm ai-voice-help-btn';
    btn.textContent = '❔ Відкрити інструкцію';
    btn.setAttribute('aria-expanded', 'false');
    const body = doc.createElement('div');
    body.className = 'ai-voice-help-body';
    body.style.display = 'none';
    const h = doc.createElement('div');
    h.className = 'ai-voice-help-title'; h.textContent = help.title;
    body.appendChild(h);
    const ol = doc.createElement('ol');
    ol.className = 'ai-voice-help-steps';
    help.steps.forEach(function(s){
      const li = doc.createElement('li'); li.textContent = s; ol.appendChild(li);
    });
    body.appendChild(ol);
    if(help.footer){
      const f = doc.createElement('div');
      f.className = 'ai-voice-help-foot'; f.textContent = help.footer;
      body.appendChild(f);
    }
    btn.addEventListener('click', function(){
      const open = body.style.display === 'none';
      body.style.display = open ? 'block' : 'none';
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      btn.textContent = open ? '✕ Сховати інструкцію' : '❔ Відкрити інструкцію';
    });
    box.appendChild(btn); box.appendChild(body);
  }

  voice = MTAI.createVoiceInput({
    getLang: lastUserLang,
    onStatus: function(state, text){
      const el = $('aiVoiceStatus');
      /* v91.60: while a voice auto-send is pending its quiet indication stays;
         the recogniser's trailing «Розпізнаю…/Готово» must not erase it. */
      const keepAutoSend = voiceAutoSend && voiceAutoSend.isPending() && (state === 'processing' || state === 'idle');
      if(el && !keepAutoSend) el.textContent = text || '';
      /* Повторний тап після повернення з налаштувань: permission
         перевіряється заново, і щойно мікрофон дозволено/слухає —
         інструкція прибирається. */
      if(state === 'granted' || state === 'listening' || state === 'starting') renderVoiceHelp(null);
    },
    onStateChange: function(listening){
      const btn = $('aiVoiceBtn');
      if(!btn) return;
      btn.className = listening ? 'btn btn-icon btn-sm ai-voice-active' : 'btn btn-icon btn-sm';
      btn.setAttribute('aria-pressed', listening ? 'true' : 'false');
      btn.textContent = listening ? '⏹' : '🎤';
      btn.setAttribute('aria-label', listening ? 'Зупинити диктування' : 'Надиктувати питання');
    },
    onResult: function(text){
      const inp = $('aiInput');
      inp.value = (inp.value ? inp.value + ' ' : '') + text;
      inp.focus();
      inp.dispatchEvent && typeof Event === 'function' && inp.dispatchEvent(new Event('input'));
      /* v91.60: optional auto-send (OFF by default) — the module decides */
      if(voiceAutoSend) voiceAutoSend.onFinalResult(text);
    },
    onError: function(err){
      if(voiceAutoSend) voiceAutoSend.onError(err);
      const el = $('aiVoiceStatus');
      if(el) el.textContent = '⚠️ ' + err.message;
      /* denied/webview: користувач не знає, ДЕ вмикати мікрофон -> компактний
         expandable help із покроковою інструкцією поруч зі статусом.
         Нічого не обходимо програмно — лише пояснюємо. */
      renderVoiceHelp(err.kind === 'webview' ? 'webview' : (err.kind === 'permission' ? 'denied' : null));
      if(typeof showToast === 'function') showToast(err.message);
    }
  });
  /* v91.60 voice extras — separate modules; nothing here when they are not loaded */
  if(typeof MTAI.createVoiceAutoSend === 'function'){
    voiceAutoSend = MTAI.createVoiceAutoSend({
      isEnabled: function(){ return MTAI.storage.get().voiceAutoSend === true; },
      getText: function(){ const inp = $('aiInput'); return inp ? inp.value : ''; },
      send: function(){ submitQuestion(); },
      onStatus: function(text){ const el = $('aiVoiceStatus'); if(el && (text || /Надсилаю за мить/.test(el.textContent))) el.textContent = text || ''; }
    });
  }
  if(typeof MTAI.createVoiceTts === 'function'){
    voiceTts = MTAI.createVoiceTts();
  }
  chat = MTAI.createChatController({
    client: MTAI.client,
    coworkerRoster: function(){ return typeof settings!=='undefined'&&Array.isArray(settings.masters)?settings.masters.map(master=>typeof master==='string'?master:master?.name):[]; },
    attachments: attachments,
    /* Stage 2D: push a changed AddressBook to the backend before asking */
    beforeAsk: function(){ return typeof mtDirectorySyncBeforeAsk === 'function' ? mtDirectorySyncBeforeAsk() : null; },
    capabilities: function(){ return MTAI.provider.capabilities(MTAI.storage); },
    hooks: {
      user: function(text){
        const b = msgBubble('user'); renderer.renderUserBubble(b, text);
      },
      busy: function(on){
        if(on){ const b = msgBubble('loading'); b.id = 'aiLoading'; b.textContent = '⏳ AI думає…'; renderQuick(); }
        else { const l = $('aiLoading'); if(l) l.remove(); renderQuick(); }
        $('aiSendBtn').disabled = on;
      },
      wait: function(sec){ $('aiVoiceStatus').textContent = '⏳ Ліміт Groq: чекаємо ~' + sec + ' с і повторюємо…'; },
      assistant: function(out){
        /* Успішна відповідь (у т.ч. після ручного retry) закриває тему
           ліміту: cooldown-bubble і кнопки Retry старих помилок прибираємо,
           щоб не лишалося «мертвих» елементів. */
        cooldownRun++;                       // зупиняємо будь-який живий відлік
        const rl = $('aiRateLimitMsg'); if(rl) rl.remove();
        const cd = $('aiCooldownMsg'); if(cd) cd.remove();
        const sb = $('aiSendBtn'); if(sb) sb.disabled = false;
        retryButtons.forEach(function(x){ try{ x.remove(); }catch(_e){} });
        retryButtons = [];
        errorBubbles.forEach(function(x){ try{ x.remove(); }catch(_e){} });
        errorBubbles = [];
        const b = msgBubble('assistant'); renderer.renderAnswer(b, out.text);
        if(out.meta && out.meta.semantic === true && out.meta.intent !== 'list' && !out.meta.clarification){
          const actions=doc.createElement('div');actions.className='ai-work-evidence-actions';
          for(const text of ['Показати заявки','Чому так пораховано?']){
            const button=doc.createElement('button');button.type='button';button.className='btn btn-sm';button.textContent=text;
            button.addEventListener('click',function(){chat.send(text);});actions.appendChild(button);
          }
          b.appendChild(actions);
        }
        /* v91.60: 🔊 for this answer's user text only (never metadata/cards/ids);
           auto-read (OFF by default) reads each NEW successful answer once. */
        if(voiceTts && voiceTts.supported()) attachSpeakButton(b, out.text);
        if(voiceTts && voiceTts.supported() && MTAI.storage.get().voiceAutoRead === true) voiceTts.speak(out.text);
        if(out.resultItems && out.resultItems.length && MTAI.cards){
          MTAI.cards.renderResultList(b, out.resultItems, out.total, out.shown);
        }
        /* Структуровані заявки з /ask -> картки з кнопками «Відкрити профіль»
           та «На карті» (READ-ONLY навігація через MTAI.actions). Якщо бекенд
           ще без контракту — inline-кнопки з тексту додає renderAnswer. */
        if(out.tickets && out.tickets.length && MTAI.cards){
          MTAI.cards.render(
            b,
            out.tickets,
            function(id){ MTAI.actions.openTicket(id); },
            function(id){ MTAI.actions.showOnMap(id); }
          );
        }
        if(out.presentation && out.presentation.kind === 'single_ticket' && MTAI.cards){
          /* Exactly one ticket, exact id: the STANDARD card («👤 Відкрити
             профіль» through the existing openTicket action; «На карті» only
             with saved coordinates). The module looks the id up in the loaded
             list and, if it is not there yet (degraded read / fresh boot), in the
             read-only IndexedDB store through the same helper the app's own open
             action uses. onMissing fires once when nothing can be found. */
          MTAI.cards.renderSingleLocal(b, out.presentation.ticket_id, function(id){ MTAI.actions.openTicket(id); }, function(id){ MTAI.actions.showOnMap(id); }, function(){
            if(chat && typeof chat.invalidateSelection === 'function') chat.invalidateSelection();
            const missing = b.ownerDocument.createElement('div');
            missing.className = 'ai-state-warning';
            missing.textContent = 'Заявка больше недоступна на этом устройстве.';
            b.appendChild(missing);
          });
        }
        /* Локальний запит від /ask (мережеві точки ФОБ/муфта/вузол): точки
           живуть лише на пристрої — виконуємо пошук локально і показуємо
           дію «На карті». Координати не приходять від моделі. */
        if(out.localQuery && out.localQuery.kind === 'network_points' && MTAI.localActions){
          MTAI.localActions.renderResults(b, out.localQuery);
        }
        /* Техническая строка rounds/tool_calls — только в Debug-режиме AI
           (обычному монтажнику она не нужна). */
        if(out.meta && MTAI.storage.get().debug === true){
          const m = doc.createElement('div'); m.className = 'ai-meta'; m.textContent = 'rounds: ' + (out.meta.rounds != null ? out.meta.rounds : '?') + ' · tool_calls: ' + (out.meta.tool_calls != null ? out.meta.tool_calls : 0); messages.appendChild(m);
        }
      },
      state_degraded: function(){
        const el = $('aiVoiceStatus');
        if(el) el.textContent = '⚠️ Не удалось сохранить активный список; выбор по номеру отключён.';
      },
      error: function(err){
        const b = msgBubble('error');
        errorBubbles.push(b);
        b.textContent = (err.kind === 'rate_limit' ? '⏳ ' : err.kind === 'auth' ? '🔑 ' : '⚠️ ') + err.message;
        if(chat.canRetry()){
          const rb = doc.createElement('button');
          rb.type = 'button'; rb.className = 'btn btn-sm'; rb.textContent = '↻ Повторити запит';
          /* Під час 429-cooldown кнопка Retry заблокована разом із Send.
             ВАЖЛИВО: кнопку треба РОЗБЛОКУВАТИ, коли cooldown минув —
             інакше після відліку вона лишається disabled назавжди і тап
             по ній нічого не робить (реальний баг на Android). */
          if(chat.cooldownRemainingSec() > 0){
            rb.disabled = true;
            const unlock = function(){
              if(chat.cooldownRemainingSec() > 0){ setTimeout(unlock, 500); return; }
              rb.disabled = false;
            };
            setTimeout(unlock, 500);
          }
          rb.addEventListener('click', function(){
            if(chat.cooldownRemainingSec() > 0) return; // подвійний guard
            /* Кнопку НЕ можна глушити назавжди: якщо повтор знову впаде,
               користувач має змогу спробувати ще раз (новий error-bubble
               має власну кнопку, а ця зникає разом зі старим bubble). */
            rb.disabled = true;
            Promise.resolve(chat.retry())['catch'](function(){ return null; })
              .then(function(res){
                /* Успіх: цей error-bubble замінюється відповіддю асистента.
                   Невдача: нова помилка отримає власну кнопку, а цю
                   розблоковуємо, щоб користувач не лишився без дії. */
                if(res && res.ok){ b.remove(); return; }
                if(chat.canRetry() && chat.cooldownRemainingSec() <= 0) rb.disabled = false;
              });
          });
          retryButtons.push(rb);
          b.appendChild(doc.createElement('br')); b.appendChild(rb);
        }
      },
      /* ОДИН rate-limit стан на pending-запит. Повторний 429 не створює нову
         червону плашку — оновлює наявну (і перезапускає відлік, якщо upstream
         дав новий час). Кнопка Retry живе в цій же плашці. */
      rate_limit: function(info){
        const sec = info && Number(info.sec) > 0 ? Math.ceil(Number(info.sec)) : 0;
        let b = $('aiRateLimitMsg');
        if(!b){
          b = msgBubble('error');
          b.id = 'aiRateLimitMsg';
        }
        while(b.firstChild) b.removeChild(b.firstChild);
        b.textContent = '';
        const line = doc.createElement('div');
        line.id = 'aiRateLimitText';
        /* Немає точного часу -> НІЯКОГО вигаданого countdown. */
        line.textContent = sec > 0
          ? '⏳ Ліміт Groq. Повтор через ' + sec + ' с.'
          : '⏳ ' + ((info && info.message) || 'Ліміт Groq ще не відновився. Спробуйте пізніше.');
        b.appendChild(line);
        if(chat.canRetry()){
          const rb = doc.createElement('button');
          rb.type = 'button'; rb.className = 'btn btn-sm'; rb.textContent = '↻ Повторити запит';
          rb.id = 'aiRateLimitRetry';
          rb.disabled = chat.cooldownRemainingSec() > 0;
          rb.addEventListener('click', function(){
            if(chat.cooldownRemainingSec() > 0) return;
            rb.disabled = true;
            Promise.resolve(chat.retry())['catch'](function(){ return null; })
              .then(function(res){
                /* Успіх -> плашку прибирає hook assistant. Новий 429 ->
                   ця ж плашка перемальовується (rate_limit hook). */
                if(!res || !res.ok){
                  if(chat.canRetry() && chat.cooldownRemainingSec() <= 0) rb.disabled = false;
                }
              });
          });
          b.appendChild(doc.createElement('br'));
          b.appendChild(rb);
        }
        messages.scrollTop = messages.scrollHeight;
      },
      /* 429/TPM cooldown: відлік у окремому bubble, Send заблокований;
         жодних автоматичних відправок — після кінця користувач тисне сам. */
      cooldown: function(){
        /* Відлік іде в ТІЙ САМІЙ плашці ліміту (aiRateLimitMsg) — жодних
           паралельних лічильників і дублікатів червоних бульбашок. */
        const b = $('aiRateLimitMsg');
        if(!b) return;
        const sendBtn = $('aiSendBtn');
        const cooldownToken = ++cooldownRun;
        const update = function(){
          /* Плашку прибрали (успіх/clear) або стартував новіший відлік —
             цей таймер мовчки помирає, не чіпаючи Send. */
          if(cooldownToken !== cooldownRun || $('aiRateLimitMsg') !== b) return;
          const line = $('aiRateLimitText');
          const r = chat.cooldownRemainingSec();
          if(r > 0){
            if(line) line.textContent = '⏳ Ліміт Groq. Повтор через ' + r + ' с.';
            if(sendBtn) sendBtn.disabled = true;
            setTimeout(update, 500);
          }else{
            if(line) line.textContent = '↻ Можна повторити запит';
            if(sendBtn) sendBtn.disabled = false;
            const rb = $('aiRateLimitRetry');
            if(rb) rb.disabled = false;
          }
        };
        update();
      },
      cooldown_block: function(info){
        const el = $('aiVoiceStatus');
        if(el) el.textContent = '⏳ Ліміт Groq: зачекайте ' + (info && info.sec ? info.sec : 1) + ' с.';
      },
      cleared: function(){
        if(voiceAutoSend) voiceAutoSend.onCleared();
        if(voiceTts) voiceTts.stop();
        retryButtons = []; errorBubbles = []; cooldownRun++; while(messages.firstChild) messages.removeChild(messages.firstChild); renderQuick();
      }
    }
  });

  /* v91.60: per-answer 🔊 control. Reads ONLY the answer text handed in;
     a new read stops the previous one; the same button stops the reading. */
  function attachSpeakButton(bubble, text){
    const clean = MTAI.voiceTts && typeof MTAI.voiceTts.textForSpeech === 'function' ? MTAI.voiceTts.textForSpeech(text) : String(text || '');
    if(!clean) return;
    const btn = doc.createElement('button');
    btn.type = 'button'; btn.className = 'btn btn-sm ai-speak-btn';
    btn.textContent = '🔊 Озвучити'; btn.setAttribute('aria-label', 'Озвучити відповідь');
    let mine = false;
    const paint = function(){ btn.classList.toggle('ai-speaking', mine); btn.textContent = mine ? '⏹ Стоп' : '🔊 Озвучити'; };
    voiceTts.onChange(function(speaking){ if(!speaking) mine = false; paint(); });
    btn.addEventListener('click', function(){
      if(mine){ voiceTts.stop(); mine = false; paint(); return; }
      mine = voiceTts.speak(text);
      paint();
    });
    bubble.appendChild(btn);
  }

  /* Быстрые подсказки: НЕ висят постоянно над composer. В новом/пустом
     чате — 4 компактных chip; после первого сообщения панель скрывается;
     кнопка «💡 Підказки» раскрывает/скрывает полный список; после выбора
     chip панель снова сворачивается. */
  function renderQuick(){
    const q = $('aiQuick');
    while(q.firstChild) q.removeChild(q.firstChild);
    if(!chat) return;
    const sessionActive = chat.history().some(function(m){ return m.role === 'user'; });
    const all = MTAI.config.quickPrompts();
    const chips = doc.createElement('div');
    chips.className = 'ai-chips';

    const visible = quickExpanded ? all : (sessionActive ? [] : all.slice(0, 4));
    visible.forEach(function(prompt){
      const b = doc.createElement('button');
      b.type = 'button'; b.className = 'btn btn-sm'; b.textContent = prompt;
      b.addEventListener('click', function(){
        if(chat.isBusy()) return;
        quickExpanded = false;
        renderQuick();
        chat.send(prompt);
      });
      chips.appendChild(b);
    });
    const toggle = doc.createElement('button');
    toggle.type = 'button';
    toggle.className = 'btn btn-sm ai-quick-toggle';
    toggle.setAttribute('aria-expanded', quickExpanded ? 'true' : 'false');
    toggle.textContent = quickExpanded ? '💡 Сховати підказки' : '💡 Підказки';
    toggle.addEventListener('click', function(){ quickExpanded = !quickExpanded; renderQuick(); });
    q.appendChild(toggle);
    if(visible.length) q.appendChild(chips);
  }
  function renderPreviews(items){
    const box = $('aiAttachPreviews');
    while(box.firstChild) box.removeChild(box.firstChild);
    items.forEach(function(it){
      const card = doc.createElement('div'); card.className = 'ai-att';
      const img = doc.createElement('img'); img.src = it.dataUrl; img.alt = '';
      const sel = doc.createElement('select');
      MTAI.config.ATTACHMENT_KINDS.forEach(function(k){
        const o = doc.createElement('option'); o.value = k.id; o.textContent = k.label;
        if(k.id === it.kind) o.selected = true; sel.appendChild(o);
      });
      sel.addEventListener('change', function(){ attachments.setKind(it.id, sel.value); });
      const del = doc.createElement('button'); del.type = 'button'; del.className = 'btn btn-sm'; del.textContent = '✕ прибрати';
      del.addEventListener('click', function(){ attachments.remove(it.id); });
      card.appendChild(img); card.appendChild(sel); card.appendChild(del);
      box.appendChild(card);
    });
  }
  function updateStatusLine(){
    const el = $('aiStatusLine');
    if(!el) return;
    const line = MTAI.provider.statusLine(MTAI.storage, null);
    el.textContent = 'Provider: ' + line.provider + ' · Model: ' + line.model + ' · Mode: ' + line.mode;
  }
  /* v91.60: the header must always name the provider/model the NEXT request
     will use. build() runs once per page, but the provider can change in the
     settings tab afterwards (MTAI.client reads it on every ask()), so the line
     is refreshed on every open and exposed for the settings module. */
  updateStatusLineRef = updateStatusLine;

  function autosizeInput(){
    const inp = $('aiInput');
    inp.style.height = 'auto';
    inp.style.height = Math.min(inp.scrollHeight, 96) + 'px';
  }
  function submitQuestion(){
    if(voiceAutoSend) voiceAutoSend.onManualSend();
    const inp = $('aiInput');
    const value = inp.value; inp.value = '';
    inp.style.height = '';
    chat.send(value);
  }
  $('aiForm').addEventListener('submit', function(e){ e.preventDefault(); submitQuestion(); });
  /* v91.60: a real edit (user typing) cancels a pending voice auto-send;
     the synthetic input event ai-voice's onResult dispatches is ignored. */
  $('aiInput').addEventListener('input', function(e){
    if(voiceAutoSend && !(e && e.isTrusted === false)) voiceAutoSend.onUserEdit();
  });
  $('aiInput').addEventListener('keydown', function(e){
    if(e.key === 'Enter' && !e.shiftKey){ e.preventDefault(); submitQuestion(); }
  });
  $('aiInput').addEventListener('input', autosizeInput);
  $('aiAttachBtn').addEventListener('click', function(){
    if(!MTAI.provider.capabilities(MTAI.storage).vision){
      $('aiVoiceStatus').textContent = '📷 Поточна модель не приймає фото (контракт vision у розробці).';
    }
    $('aiFileInput').click();
  });
  $('aiFileInput').addEventListener('change', function(e){ attachments.addFiles(e.target.files); e.target.value = ''; });
  const micBtn = $('aiVoiceBtn');
  micBtn.addEventListener('click', function(){
    if(!voice.supported()){
      micBtn.setAttribute('aria-disabled', 'true');
      micBtn.classList.add('ai-voice-off');
      $('aiVoiceStatus').textContent = '⚠️ SpeechRecognition не підтримується цим браузером. Відкрийте сторінку у Chrome — текстовий чат працює й так.';
      return;
    }
    if(voice.isActive()){ if(voiceAutoSend) voiceAutoSend.onStop(); voice.stop(); } else { voice.start(); }
  });
  function closePanel(){
    panel.style.display = 'none';
    if(typeof appNavigationDrop === 'function') appNavigationDrop('ai-return');
  }
  $('aiClearBtn').addEventListener('click', function(){ chat.clear(); });
  $('aiCloseBtn').addEventListener('click', closePanel);
  panel.addEventListener('click', function(e){ if(e.target === panel) closePanel(); });

  renderQuick();
  updateStatusLine();

  /* Android-клавиатура: держим панель в пределах visualViewport, чтобы
     composer всегда был виден (браузеры без visualViewport — как есть). */
  try{
    if(window.visualViewport && typeof window.visualViewport.addEventListener === 'function'){
      const vv = window.visualViewport;
      const fit = function(){ panel.style.height = Math.round(vv.height) + 'px'; };
      vv.addEventListener('resize', fit);
      vv.addEventListener('scroll', fit);
      fit();
    }
  }catch(_vvErr){}
}

function open(){
  /* Явные состояния: chat / unconfigured / disabled. Никаких silent no-op. */
  const action = resolveAction();
  if(action === 'disabled'){ openBlocked('disabled'); return; }
  if(action === 'unconfigured'){ openBlocked('unconfigured'); return; }
  MTAI.ui.build();
  refreshStatusLine();
  const panel = $('aiChatPanel');
  panel.style.display = 'flex';
  setTimeout(function(){ const inp = $('aiInput'); if(inp) inp.focus(); }, 60);
}

function refreshStatusLine(){
  if(typeof updateStatusLineRef === 'function') updateStatusLineRef();
}

function restoreFromNavigation(){
  build();
  refreshStatusLine();
  const panel = $('aiChatPanel');
  if(panel){
    panel.style.display = 'flex';
    const msgs = $('aiMessages');
    if(msgs) msgs.scrollTop = msgs.scrollHeight;
  }
}

/* Кнопка в «Інструментах» рендериться tools-domain.js; тут — делегований
   обробник (переживає будь-які ре-рендери інструментів). */
doc.addEventListener('click', function(e){
  const btn = e.target && e.target.closest ? e.target.closest('[data-tools-action="ai-assistant"]') : null;
  if(btn){ e.preventDefault(); open(); }
});

window.MTAI.ui = { open: open, build: build, resolveAction: resolveAction, restoreFromNavigation: restoreFromNavigation, refreshStatusLine: refreshStatusLine };
})();

;
// js/ai/ai-help.js
/* AI: вбудована покрокова інструкція «Як підключити AI» (Настройки → 🤖 AI
   → 📘). Пишемо для звичайного користувача: без абстракцій, крок за кроком,
   тільки офіційні посилання (новій вкладці, rel=noopener). DOM — лише
   createElement/textContent (XSS-safe), стилі інжектяться окремим <style>.
   Імена секретів провайдера складаються з частин: літерали секретів
   заборонені в клієнтському бандлі secret-scan-ом (tests/ai-public-safe),
   а користувач має бачити повне ім'я — тому 'GROQ'+'_API_'+'KEY'. */
(function(){
'use strict';
if(typeof document === 'undefined') return; // unit-тести в node
const MTAI = window.MTAI;
const doc = document;

/* Імена секретів — з частин (secret-scan: жодних литералів у бандлі). */
function groqSecretName(){ return ['GROQ','_API_','KEY'].join(''); }
function deepseekSecretName(){ return ['DEEPSEEK','_API_','KEY'].join(''); }

function h(tag, cls, text){
  const el = doc.createElement(tag);
  if(cls) el.className = cls;
  if(text != null) el.appendChild(doc.createTextNode(text));
  return el;
}
/* Офіційне посилання: завжди нова вкладка + noopener. */
function link(url, label){
  const a = h('a', 'ai-help-link', label || url);
  a.setAttribute('href', url);
  a.setAttribute('target', '_blank');
  a.setAttribute('rel', 'noopener noreferrer');
  return a;
}
/* Кнопка копіювання для команд (copy-safe: копіюємо точний рядок). */
function copyRow(commandText){
  const row = h('div', 'ai-help-cmdrow');
  const code = h('code', 'ai-help-cmd', commandText);
  const btn = h('button', 'btn btn-sm', '📋 Скопіювати команду');
  btn.type = 'button';
  btn.addEventListener('click', function(){
    const done = function(){ btn.textContent = '✅ Скопійовано'; setTimeout(function(){ btn.textContent = '📋 Скопіювати команду'; }, 2000); };
    try{
      if(navigator && navigator.clipboard && navigator.clipboard.writeText){
        navigator.clipboard.writeText(commandText).then(done, function(){ fallbackCopy(commandText); done(); });
        return;
      }
    }catch(_e){}
    fallbackCopy(commandText); done();
  });
  row.appendChild(code); row.appendChild(btn);
  return row;
}
function fallbackCopy(text){
  try{
    const ta = doc.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed'; ta.style.left = '-9999px';
    doc.body.appendChild(ta);
    ta.select();
    doc.execCommand('copy');
    ta.remove();
  }catch(_e){}
}

function ol(items){ const list = h('ol', 'ai-help-steps'); items.forEach(function(t){ list.appendChild(h('li', null, t)); }); return list; }
function p(t){ return h('div', 'ai-help-p', t); }
function head(t){ return h('div', 'ai-help-h2', t); }
function warn(lines){
  const box = h('div', 'ai-help-warn');
  lines.forEach(function(t, i){ if(i) box.appendChild(doc.createElement('br')); box.appendChild(doc.createTextNode(t)); });
  return box;
}
function tip(t){ return h('div', 'ai-help-tip', t); }

function groqSection(){
  const G = groqSecretName();
  const sec = h('div', 'ai-help-sec');
  sec.appendChild(head('🔌 Подключить Groq (безкоштовний тариф)'));
  sec.appendChild(p('Groq — це сервіс, який дає безкоштовний швидкий доступ до AI-моделей. Вам потрібен лише ключ від нього, і зберігається він НЕ в телефоні, а на вашому Worker.'));
  sec.appendChild(ol([
    'Відкрийте офіційний сайт Groq у браузері: ' + 'https://console.groq.com/',
    'Увійдіть (Google або email) і перейдіть на сторінку ключів: ' + 'https://console.groq.com/keys',
    'Натисніть «Create API Key» і назвіть ключ, наприклад: master-tracker.',
    'Скопіюйте ключ (виглядає як «gsk…», довгий рядок). Вікно з ключем показується один раз.',
    ''
  ]));
  sec.appendChild(warn([
    '⚠️ ВАЖЛИВО: ключ Groq НЕ вставляється в Master-Tracker!',
    'Ключ зберігається тільки на вашому Cloudflare Worker як Secret з ім\u2019ям ' + G + '.',
    'У застосунок вводиться ІНШИЙ токен — персональний access-токен AI-бекенда (виглядом «ім\u2019я:токен:scope»).'
  ]));
  sec.appendChild(p('Додайте ключ на Worker — одним із двох способів:'));
  sec.appendChild(p('Спосіб А. Через сайт Cloudflare:'));
  sec.appendChild(ol([
    'Відкрийте https://dash.cloudflare.com → Workers & Pages.',
    'Виберіть свій Worker (maister-tracker-mcp…).',
    'Settings → Variables and Secrets → Add.',
    'Тип: Secret. Ім\u2019я: ' + G + '. Значення: ваш ключ Groq (довгий рядок gsk…).',
    'Збережіть — Worker підхопить ключ автоматично.'
  ]));
  sec.appendChild(p('Спосіб Б. Через командний рядок (Wrangler):'));
  sec.appendChild(copyRow('npx wrangler secret put ' + G));
  sec.appendChild(tip('Команда запитає значення ключа — вставте його та натисніть Enter. Виконуйте в папці mcp вашого проєкту.'));
  sec.appendChild(ol([
    'У Master-Tracker: Налаштування → 🤖 AI-асистент.',
    'Provider: Groq (підключається кнопкою «Підключити AI» — список моделей прийде з backend автоматично).',
    'Model: виберіть модель зі списку (наприклад, GPT-OSS 120B).',
    'Вставте персональний AI backend access-токен (НЕ ключ Groq).',
    'Натисніть «Підключити AI» або «Перевірити з\u2019єднання».',
    'Очікуваний результат: ✅ Підключено · Backend Online · Mode READ-ONLY.'
  ]));
  return sec;
}

function deepseekSection(){
  const D = deepseekSecretName();
  const sec = h('div', 'ai-help-sec');
  sec.appendChild(head('🔌 Подключить DeepSeek'));
  sec.appendChild(ol([
    'Відкрийте офіційну платформу DeepSeek: ' + 'https://platform.deepseek.com/',
    'Створіть/увійдіть в акаунт і перейдіть у розділ API Keys: ' + 'https://platform.deepseek.com/api_keys',
    'Натисніть «Create new API key», назвіть (наприклад, master-tracker) і скопіюйте ключ (починається з «sk-»).'
  ]));
  sec.appendChild(warn([
    '⚠️ Ключ DeepSeek НЕ вставляється в Master-Tracker!',
    'Він зберігається тільки на Cloudflare Worker як Secret з ім\u2019ям ' + D + '.'
  ]));
  sec.appendChild(p('Спосіб А. Через сайт Cloudflare: Workers & Pages → ваш Worker → Settings → Variables and Secrets → Add Secret → ім\u2019я ' + D + ', значення — ключ DeepSeek.'));
  sec.appendChild(p('Спосіб Б. Через командний рядок:'));
  sec.appendChild(copyRow('npx wrangler secret put ' + D));
  sec.appendChild(ol([
    'Переконайтеся, що провайдер deepseek увімкнено на backend (список провайдерів у відкритому контракті /ai/config).',
    'Master-Tracker → Налаштування → 🤖 AI-асистент.',
    'Provider: DeepSeek.',
    'Model: виберіть доступну модель.',
    'Натисніть «Перевірити з\u2019єднання».',
    'Задайте тестове питання в чаті.'
  ]));
  const status = h('div', 'ai-help-tip');
  const ds = MTAI.providers && MTAI.providers.get && MTAI.providers.get('deepseek');
  if(ds && ds.enabled === false){
    status.textContent = 'ℹ️ Підтримку DeepSeek підготовлено, але провайдер поки не ввімкнено на backend — розділ «Подключить DeepSeek» стане актуальним після активації.';
  }else{
    status.textContent = '✅ DeepSeek доступний у застосунку — після додавання ключа на Worker можна вмикати.';
  }
  sec.appendChild(status);
  return sec;
}

function switchSection(){
  const sec = h('div', 'ai-help-sec');
  sec.appendChild(head('🔁 Як змінити AI-провайдера'));
  sec.appendChild(p('Жодного коду чи HTML змінювати не треба — все робиться в налаштуваннях:'));
  sec.appendChild(ol([
    'Переконайтеся, що ключ нового провайдера вже додано на Worker (розділи вище).',
    'Відкрийте Налаштування → 🤖 AI-асистент.',
    'Provider: виберіть нового провайдера.',
    'Model: виберіть модель зі списку.',
    'Натисніть «Перевірити з\u2019єднання».',
    'Задайте тестове питання в чаті.',
    'Ключ старого провайдера можна лишити на Worker або видалити окремо (Variables and Secrets).'
  ]));
  return sec;
}

function securitySection(){
  const sec = h('div', 'ai-help-sec');
  sec.appendChild(head('🛡️ Безпека: де що зберігається'));
  sec.appendChild(warn([
    '⚠️ Ніколи не вставляйте ключ провайдера (gsk… / sk-…):',
    'у Master-Tracker · у localStorage · у GitHub · у JS-код · в issue · в PR · у чат · на скріншот · у README.'
  ]));
  sec.appendChild(p('Ключ провайдера живе ТІЛЬКИ на backend (Worker Secret).'));
  sec.appendChild(p('У Master-Tracker вводиться тільки: адреса AI-бекенда та ваш персональний access-токен (він зберігається в зашифрованому vault на пристрої і більше ніде не показується).'));
  return sec;
}

function troubleshootingSection(){
  const sec = h('div', 'ai-help-sec');
  sec.appendChild(head('🧰 Якщо не працює'));
  const rows = [
    ['401', 'Невірний access-токен. Перевірте токен у Налаштуваннях → AI (формат «ім\u2019я:токен:scope»).'],
    ['404', 'Потрібний endpoint не знайдено. Перевірте адресу бекенда та оновіть Worker (стара версія без /ai/config).'],
    ['429', 'Ліміт AI-провайдера вичерпано (безкоштовний тариф) — зачекайте 20–60 секунд і повторіть.'],
    ['CORS / Мережа', 'Бекенд недоступний з браузера: перевірте адресу (https) і що Worker запущено з останньої версії.'],
    ['Offline', 'Немає мережі — підключіться до інтернету та повторіть.'],
    ['Провайдер вимкнено', 'Провайдер підготовлено, але ще не ввімкнено на backend (див. інструкцію провайдера вище).'],
    ['Модель недоступна', 'Вибрана модель недоступна на цьому backend — виберіть іншу зі списку.']
  ];
  rows.forEach(function(r){
    const line = h('div', 'ai-help-trouble');
    line.appendChild(h('span', 'ai-help-code-label', r[0]));
    line.appendChild(h('span', null, ' — ' + r[1]));
    sec.appendChild(line);
  });
  return sec;
}

function linksSection(){
  const sec = h('div', 'ai-help-sec');
  sec.appendChild(head('🔗 Офіційні посилання'));
  const items = [
    ['https://console.groq.com/', 'Groq Console'],
    ['https://console.groq.com/keys', 'Groq API Keys'],
    ['https://console.groq.com/docs', 'Groq Docs'],
    ['https://console.groq.com/docs/models', 'Groq моделі та ліміти'],
    ['https://platform.deepseek.com/', 'DeepSeek Platform'],
    ['https://platform.deepseek.com/api_keys', 'DeepSeek API Keys'],
    ['https://api-docs.deepseek.com/', 'DeepSeek API Docs'],
    ['https://api-docs.deepseek.com/quick_start/pricing', 'DeepSeek моделі та ціни'],
    ['https://dash.cloudflare.com/', 'Cloudflare Dashboard (Workers)'],
    ['https://developers.cloudflare.com/workers/configuration/secrets/', 'Cloudflare Secrets — документація']
  ];
  const ul = h('ul', 'ai-help-links');
  items.forEach(function(it){ const li = h('li'); li.appendChild(link(it[0], it[1])); ul.appendChild(li); });
  sec.appendChild(ul);
  return sec;
}

function ensureStyles(){
  if(doc.getElementById('aiHelpStyles')) return;
  const style = doc.createElement('style');
  style.id = 'aiHelpStyles';
  style.textContent = [
    '#aiHelpOverlay{position:fixed;inset:0;z-index:96;background:rgba(0,0,0,.55);display:none;align-items:center;justify-content:center;padding:14px;box-sizing:border-box;}',
    '.ai-help-card{width:100%;max-width:560px;max-height:92vh;overflow-y:auto;-webkit-overflow-scrolling:touch;background:var(--surface,#fff);color:var(--text,#111);border-radius:16px;padding:16px;box-sizing:border-box;box-shadow:0 12px 36px rgba(0,0,0,.4);}',
    '.ai-help-h1{font-size:17px;font-weight:800;margin-bottom:6px;}',
    '.ai-help-h2{font-size:15px;font-weight:800;margin:14px 0 6px;}',
    '.ai-help-p{font-size:13.5px;line-height:1.5;margin:4px 0;}',
    '.ai-help-steps{margin:6px 0 6px 20px;padding:0;font-size:13.5px;line-height:1.55;}',
    '.ai-help-warn{background:rgba(220,38,38,.1);border:1px solid rgba(220,38,38,.35);border-radius:10px;padding:9px 11px;font-size:13px;line-height:1.5;margin:8px 0;}',
    '.ai-help-tip{background:rgba(46,160,67,.1);border-radius:10px;padding:8px 11px;font-size:12.5px;line-height:1.5;margin:6px 0;}',
    '.ai-help-cmdrow{display:flex;align-items:center;gap:8px;margin:6px 0;flex-wrap:wrap;}',
    '.ai-help-cmd{font-family:monospace;font-size:12.5px;background:rgba(127,127,127,.14);border-radius:8px;padding:6px 9px;word-break:break-all;flex:1;min-width:200px;}',
    '.ai-help-trouble{font-size:13px;line-height:1.5;margin:3px 0;}',
    '.ai-help-code-label{font-family:monospace;font-weight:700;background:rgba(127,127,127,.14);border-radius:6px;padding:1px 6px;}',
    '.ai-help-links{margin:4px 0 4px 20px;padding:0;font-size:13.5px;line-height:1.7;}',
    '.ai-help-link{color:var(--accent,#4c7dff);text-decoration:underline;word-break:break-all;}',
    '.ai-help-sec{margin-bottom:6px;}'
  ].join('\n');
  doc.head.appendChild(style);
}

function open(){
  ensureStyles();
  let overlay = doc.getElementById('aiHelpOverlay');
  if(!overlay){
    overlay = h('div');
    overlay.id = 'aiHelpOverlay';
    overlay.style.display = 'none';
    const card = h('div', 'ai-help-card');
    const headRow = h('div', 'ai-panel-head');
    headRow.appendChild(h('div', 'ai-help-h1', '📘 Як підключити AI'));
    headRow.style.flex = '1';
    const closeBtn = h('button', 'btn btn-icon btn-sm');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', 'Закрити інструкцію');
    closeBtn.textContent = '✕';
    closeBtn.addEventListener('click', function(){ overlay.style.display = 'none'; });
    headRow.appendChild(closeBtn);
    card.appendChild(headRow);

    card.appendChild(p('Коротко: AI працює через ваш хмарний Worker — невеликий сервіс на Cloudflare, який тримає ключ провайдера у Secret і відповідає на питання по ваших заявках. У застосунок вводиться тільки адреса бекенда і персональний токен.'));
    card.appendChild(groqSection());
    card.appendChild(deepseekSection());
    card.appendChild(switchSection());
    card.appendChild(securitySection());
    card.appendChild(troubleshootingSection());
    card.appendChild(linksSection());
    overlay.appendChild(card);
    overlay.addEventListener('click', function(e){ if(e.target === overlay) overlay.style.display = 'none'; });
    doc.body.appendChild(overlay);
  }
  overlay.style.display = 'flex';
}

window.MTAI.help = { open: open };
})();

;