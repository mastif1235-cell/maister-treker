/* ---- Пасивний візуальний рендеринг калькулятора ----
   Читає calcState/settings і оновлює лише DOM. */
function renderEquipmentList(){
  const wrap = document.getElementById('equipmentList');
  wrap.innerHTML = calcState.equipment.map((eq,i)=>`
    <div class="eq-row">
      <label><input type="checkbox" data-eqidx="${i}" class="eq-check" ${eq.checked?'checked':''}> ${escapeHtml(eq.label)}</label>
      <input type="text" inputmode="decimal" data-ticket-number="money" min="0" data-eqidx="${i}" class="eq-price" aria-label="Ціна обладнання: ${escapeHtml(eq.label)}" value="${ticketEquipmentPrice(calcState,eq)}" ${calcState.type==='Підключення'&&isTicketOnuEquipment(eq)?'disabled title="Включено у вартість підключення"':''}>
    </div>`).join('');
  updateEquipmentSummary();
  if(typeof mtRestoreNumberText==='function')mtRestoreNumberText();
}

// NEW: оновлює лише текст підсумку обладнання, не перебудовуючи інпути —
// щоб не збивати фокус/курсор під час введення ціни
function updateEquipmentSummary(){
  const checkedCount = calcState.equipment.filter(e=>e.checked).length;
  const sum = calcState.equipment.reduce((s,e)=> s + (e.checked ? ticketEquipmentPrice(calcState,e) : 0), 0);
  document.getElementById('equipmentSummary').textContent = checkedCount ? `— обрано: ${checkedCount}, ${fmtMoney(sum)}` : '';
}

// NEW: динамічний список кабелів (типи редагуються в Налаштуваннях) —
// замінює колишні жорстко закодовані поля UTP/Оптика
function renderCablesList(){
  const wrap = document.getElementById('cablesList');
  if(!calcState.cables || calcState.cables.length===0){
    wrap.innerHTML = `<div style="color:var(--text-faint); font-size:13px;">Типи кабелів не налаштовані — додайте у Налаштуваннях</div>`;
  } else {
    wrap.innerHTML = calcState.cables.map((c,i)=>`
      <div class="cab-row" data-cabidx="${i}">
        <span class="cab-label">${escapeHtml(c.label)}</span>
        <input type="text" inputmode="decimal" data-ticket-number="meters" data-cabidx="${i}" class="cab-meters" aria-label="Довжина кабелю, м: ${escapeHtml(c.label)}" placeholder="метри" min="0" value="${c.meters||0}">
        <span class="cab-x">м ×</span>
        <input type="text" inputmode="decimal" data-ticket-number="money" data-cabidx="${i}" class="cab-price" aria-label="Ціна кабелю, грн за метр: ${escapeHtml(c.label)}" placeholder="грн/м" min="0" value="${c.pricePerMeter||0}">
      </div>`).join('');
  }
  updateCablesSummary();
  if(typeof mtRestoreNumberText==='function')mtRestoreNumberText();
}

// NEW: оновлює лише текст підсумку кабелів, не перебудовуючи інпути —
// щоб не збивати фокус/курсор під час введення метрів чи ціни
function updateCablesSummary(){
  const sum = (calcState.cables||[]).reduce((s,c)=>s+mtMoney(safeNonNegativeNumber(c.meters)*safeNonNegativeNumber(c.pricePerMeter)),0);
  document.getElementById('cablesSummary').textContent = sum ? `— ${fmtMoney(sum)}` : '';
}

function renderPresetWorksList(){
  const wrap = document.getElementById('presetWorksList');
  if(!calcState.presetWorks || calcState.presetWorks.length===0){
    wrap.innerHTML = `<div style="color:var(--text-faint); font-size:13px;">Список робіт порожній — додайте у Налаштуваннях</div>`;
  } else {
    wrap.innerHTML = calcState.presetWorks.map((w,i)=>`
      <div class="eq-row" data-pwidx="${i}" style="align-items:center; gap:8px;">
        <label style="flex:1;"><input type="checkbox" data-pwidx="${i}" class="pw-check" ${w.checked?'checked':''}> ${escapeHtml(w.label)}</label>
        <input type="text" inputmode="decimal" data-ticket-number="quantity" data-pwidx="${i}" class="pw-qty" aria-label="Кількість: ${escapeHtml(w.label)}" value="${w.qty||1}" style="width:52px;" title="Кількість">
        <span style="color:var(--text-dim); font-size:12px;">×</span>
        <input type="text" inputmode="decimal" data-ticket-number="money" min="0" data-pwidx="${i}" class="pw-price" aria-label="Ціна роботи: ${escapeHtml(w.label)}" value="${w.price}" style="width:70px;" title="Ціна">
      </div>`).join('');
  }
  const checkedCount = (calcState.presetWorks||[]).filter(w=>w.checked).length;
  const sum = (calcState.presetWorks||[]).reduce((s,w)=>s+(w.checked?mtMoney(safeNonNegativeNumber(w.price)*safeWorkQuantity(w.qty)):0),0);
  document.getElementById('presetWorksSummary').textContent = checkedCount ? `— обрано: ${checkedCount}, разом: ${fmtMoney(sum)}` : '';
  if(typeof mtRestoreNumberText==='function')mtRestoreNumberText();
}

function renderAdditionalWorkList(){
  const wrap = document.getElementById('additionalWorkList');
  if(calcState.additionalWork.length===0){
    wrap.innerHTML = `<div style="color:var(--text-faint); font-size:13px; margin-bottom:8px;">Додаткових робіт немає</div>`;
    document.getElementById('additionalWorkSummary').textContent = '';
    return;
  }
  wrap.innerHTML = calcState.additionalWork.map((w,i)=>`
    <div class="aw-row" data-awidx="${i}">
      <input type="text" class="aw-desc" aria-label="Опис додаткової роботи ${i+1}" placeholder="Опис роботи" value="${escapeHtml(w.desc)}">
      <input type="text" inputmode="decimal" data-ticket-number="money" class="aw-sum" aria-label="Сума додаткової роботи ${i+1}, грн" placeholder="Сума" min="0" value="${w.sum}">
      <button type="button" class="btn btn-icon btn-sm aw-remove">✕</button>
    </div>`).join('');
  const sum = calcState.additionalWork.reduce((s,w)=>s+safeNonNegativeNumber(w.sum),0);
  document.getElementById('additionalWorkSummary').textContent = `— ${calcState.additionalWork.length}, ${fmtMoney(sum)}`;
  if(typeof mtRestoreNumberText==='function')mtRestoreNumberText();
}

function renderMasterChips(){
  const wrap = document.getElementById('calcMasterChips');
  if(!settings.masters || settings.masters.length===0){
    wrap.innerHTML = `<span style="color:var(--text-faint); font-size:13px;">Додайте майстрів у Налаштуваннях</span>`;
    return;
  }
  // Кілька майстрів можуть робити одне підключення разом — вибір
  // множинний. Звіряємо по імені, а не по літері: у різних майстрів
  // літера може збігатися (наприклад, двоє з однаковою першою літерою
  // прізвища), і звірка по літері підсвічувала б їх обох одразу.
  wrap.innerHTML = settings.masters.map(m=>{
    const active = (calcState.connectMasters||[]).some(x=>x.name===m.name);
    return `<button type="button" class="chip ${active?'active':''}" data-master-letter="${escapeHtml(m.letter)}" data-master-name="${escapeHtml(m.name)}">${escapeHtml(m.name)}</button>`;
  }).join('');
}

function renderCalcTagChips(){
  const wrap = document.getElementById('calcTagChips');
  if(settings.tags.length===0){
    wrap.innerHTML = `<span style="color:var(--text-faint); font-size:13px;">Додайте теги в Налаштуваннях</span>`;
  } else {
    wrap.innerHTML = settings.tags.map(tag=>{
      const active = calcState.tags.includes(tag);
      return `<button type="button" class="chip ${active?'active':''}" data-calctag="${escapeHtml(tag)}">${escapeHtml(tag)}</button>`;
    }).join('');
  }
  document.getElementById('tagsSummary').textContent = calcState.tags.length ? `— обрано: ${calcState.tags.length}` : '';
}

function updateCallFeeLabel(){
  document.getElementById('callFeeLabel').textContent = callFeeLabelFor(getEffectiveType()) + ', грн';
}

/* Показує/ховає зелений бейдж з координатами під полем адреси */
function renderGeoBadge(){
  const badge = document.getElementById('geoBadge');
  const linkEl = document.getElementById('geoLink');
  const coordsEl = document.getElementById('geoCoordinates');
  const btn = document.getElementById('geoBtn');
  if(!badge||!linkEl||!coordsEl||!btn)return;
  const coords=typeof MTToolsCore!=='undefined'&&(MTToolsCore.explicitCoordinates(calcState)||MTToolsCore.parseCoordinates(calcState.geoLink));
  const candidate=String((typeof MTToolsCore!=='undefined'?MTToolsCore.googleMapsUrl(calcState):calcState.geoLink)||'').trim();
  // A blank/relative URL must never resolve against location.href: on HTTPS
  // that would turn the application itself into an apparently saved location.
  let mapsUrl='';
  try{
    if(/^https:\/\//i.test(candidate)){
      const url=new URL(candidate);
      if(url.protocol==='https:'&&url.hostname)mapsUrl=url.href;
    }
  }catch(_e){}
  if(mapsUrl){
    coordsEl.textContent=coords?`${coords.lat.toFixed(6)}, ${coords.lng.toFixed(6)}`:'Збережене посилання Google Maps';
    if(coords&&calcState.geoSource==='house')coordsEl.textContent+=' · З адреси';
    if(coords&&calcState.geoSource!=='house'&&Number.isSafeInteger(calcState.geoRecordedAt)&&calcState.geoRecordedAt>0&&calcState.geoRecordedAt<=8640000000000000){
      const gps=calcState.geoSource==='gps',accuracy=Number(calcState.geoAccuracy);
      const origin=gps?(Number.isFinite(accuracy)&&accuracy>0?'GPS ±'+Math.ceil(accuracy)+' м':'GPS без точності'):calcState.geoSource==='manual'?'Мапа':calcState.geoSource==='house'?'З адреси':'Вставлено';
      coordsEl.textContent+=' · '+origin+' · '+new Date(calcState.geoRecordedAt).toLocaleString('uk-UA',{dateStyle:'short',timeStyle:'short'});
    }
    linkEl.href=mapsUrl;
    badge.classList.remove('hidden');
    btn.textContent='📍 Уточнити';
    btn.title='Уточнити збережену геолокацію';
    btn.style.background = 'var(--success)';
    btn.style.color = '#fff';
  } else {
    badge.classList.add('hidden');
    linkEl.removeAttribute('href');
    coordsEl.textContent='';
    btn.textContent='☐ Додати геолокацію';
    btn.title='Додати геолокацію';
    btn.style.background = '';
    btn.style.color = '';
  }
}

function renderCalcDiagnosticsStatus(){
  const root=document.getElementById('calcDiagnosticsStatus');if(!root)return;
  const summary=typeof MTToolsCore!=='undefined'?MTToolsCore.diagnosticStatus(calcState.diagnosticHistory||[]):{latest:null,count:0,status:'none'};
  if(!summary.latest){root.textContent='Діагностика ще не виконувалась';return;}
  const label=summary.status==='ok'?'✅ Діагностику виконано':summary.status==='offline'?'❌ Діагностика: немає інтернету':'⚠ Діагностика: є зауваження',when=new Date(summary.latest.timestamp);
  root.innerHTML=`<strong>${label}</strong>${escapeHtml(Number.isNaN(when.getTime())?'':when.toLocaleString('uk-UA',{dateStyle:'short',timeStyle:'short'}))}${summary.count>1?` · Історія: ${summary.count} перевірки`:''}`;
}
