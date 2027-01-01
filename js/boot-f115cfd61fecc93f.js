// js/tools-domain.js
/* Field tools. Data stays local except explicit address-coordinate sync and explicit Telegram sharing. */
const MT_TOOLS_DIAGNOSTICS_KEY='mtSavedDiagnosticsV1';
const MT_TOOLS_NETWORK_POINTS_KEY='mtNetworkPointsV1';
const MT_TOOLS_DRAFT_KEY='mtToolsCalculatorDraftV1';
const MT_TOOLS_OFFLINE_BOUNDS_KEY='mtOfflineAreaBoundsV1';
const MT_TOOLS_OFFLINE_AREAS_KEY='mtOfflineAreasV1';
let toolsView='home';
let toolsDiagnosticContext=null;
let toolsDiagnosticResult=null;
let toolsDiagnosticRunAt=null;
let toolsDiagnosticSaved=false;
let toolsReturnTab='tools';
let toolsCalculatorDraft=null;
let toolsOfflinePendingBounds=null;
let toolsOfflineEditingAreaId='';
let toolsOfflineImportAreaId='';
let toolsLastUserLocation=null;
let toolsMapReturnContext=null;
let toolsSelectedNetworkPointId='';
let toolsSpeedController=null;
let toolsSpeedStatus='';
let toolsOfflineReturnSettings=false;
let toolsMapFullscreen=false;
let toolsTicketLinkContext=null;
let toolsLinkCreationContext=null;
const toolsNetworkOpenCities=new Set();
const toolsNetworkOpenStreets=new Set();
const toolsNetworkTelegramSending=new Set();
let toolsDiagnostics=MTToolsCore.sanitizeDiagnostics(loadJSON(MT_TOOLS_DIAGNOSTICS_KEY,[]));
let toolsNetworkPoints=MTToolsCore.sanitizeNetworkPoints(loadJSON(MT_TOOLS_NETWORK_POINTS_KEY,[]));
function toolsLoadOfflineAreas(){
  let areas=MTToolsCore.sanitizeOfflineAreas(loadJSON(MT_TOOLS_OFFLINE_AREAS_KEY,[]));
  if(!areas.length){const legacy=loadJSON(MT_TOOLS_OFFLINE_BOUNDS_KEY,null),migrated=legacy&&MTToolsCore.normalizeOfflineArea({...legacy,name:'Робоча область'});if(migrated){areas=[migrated];toolsSaveLocal(MT_TOOLS_OFFLINE_AREAS_KEY,areas);}}
  return areas;
}
function toolsSaveOfflineAreas(value){return toolsSaveLocal(MT_TOOLS_OFFLINE_AREAS_KEY,MTToolsCore.sanitizeOfflineAreas(value));}

function toolsSaveLocal(key,value){
  if(globalThis.MTSingleWriterLock?.warn()===false)return false;
  try{localStorage.setItem(key,JSON.stringify(value));return true;}catch(_e){showToast('Не вдалося зберегти локальні дані');return false;}
}
function toolsSaveDiagnostics(){return toolsSaveLocal(MT_TOOLS_DIAGNOSTICS_KEY,toolsDiagnostics);}
function toolsSaveNetworkPoints(rows=toolsNetworkPoints){return toolsSaveLocal(MT_TOOLS_NETWORK_POINTS_KEY,rows);}
function toolsExportData(){return{diagnostics:MTToolsCore.sanitizeDiagnostics(toolsDiagnostics),networkPoints:MTToolsCore.sanitizeNetworkPoints(toolsNetworkPoints)};}
function toolsRestoreData(data={}){
  if(Array.isArray(data.diagnostics)){
    toolsDiagnostics=MTToolsCore.sanitizeDiagnostics(data.diagnostics);
    if(!toolsSaveDiagnostics())throw new Error('TOOLS_DIAGNOSTICS_WRITE_FAILED');
  }
  if(Array.isArray(data.networkPoints)){
    const rows=MTToolsCore.sanitizeNetworkPoints(data.networkPoints);
    if(rows.length!==data.networkPoints.length||new Set(rows.map(p=>p.id)).size!==rows.length)throw new Error('TOOLS_POINTS_INVALID');
    if(!toolsSaveNetworkPoints(rows))throw new Error('TOOLS_POINTS_WRITE_FAILED');
    toolsNetworkPoints=rows;
  }
  renderToolsScreen();
  return true;
}
function toolsPhotoOwnerRecords(){return toolsNetworkPoints.filter(point=>(point.photoKeys||[]).length||point.photoKey).map(point=>({photos:(point.photoKeys||[point.photoKey]).filter(Boolean)})).concat(typeof mtHomePhotoOwnerRecords==='function'?mtHomePhotoOwnerRecords(settings.homePassports):[]);}

function toolsHomeHtml(){
  return `<div class="tools-grid">
    <button type="button" class="btn" data-tools-view="nodes"><span class="tools-icon">📡</span>Вузли</button>
    <button type="button" class="btn" data-tools-view="map"><span class="tools-icon">🗺️</span>Карта</button>
    <button type="button" class="btn" data-tools-action="quick-diagnostics"><span class="tools-icon">🛠</span>Діагностика</button>
    <button type="button" class="btn" data-tools-view="ping"><span class="tools-icon">📶</span>Пінг</button>
    <button type="button" class="btn" data-tools-view="speedtest"><span class="tools-icon">⚡</span>Speedtest</button>
    <button type="button" class="btn" data-tools-action="cable-meter"><span class="tools-icon">📏</span>Лічильник кабелю</button>
    <button type="button" class="btn" data-tools-action="houses"><span class="tools-icon">🏢</span>Будинки</button>
    ${(settings&&settings.ai&&settings.ai.enabled&&settings.ai.showInTools)?'<button type="button" class="btn" data-tools-action="ai-assistant"><span class="tools-icon">🤖</span>AI Асистент</button>':''}
  </div>`;
}
function toolsBackButton(){return appNavigationCanGoBack()?appBackButtonHtml(toolsView==='offline'&&toolsOfflineReturnSettings?'Налаштування':'Назад'):'';}
function toolsNavigate(view){
  const from=toolsView;if(from===view)return renderToolsScreen(view);
  if(from==='map'&&view!=='map')MTOfflineMap?.resetViewMode?.();
  if(from==='ping'&&view!=='ping')toolsPingLeave?.();
  if(from==='speedtest'&&view!=='speedtest')toolsSpeedtestLeave?.();
  appNavigationPush(`tools-${view}`,()=>{if(toolsView==='map')MTOfflineMap?.resetViewMode?.();toolsView=from;switchTab('tools');});toolsView=view;renderToolsScreen(view);
}
function toolsOpenRootFromTab(){
  toolsCancelSpeedTest();toolsResumeTicketAddressInputs();toolsClearDiagnosticAddress();MTToolsMap?.destroyMap?.();
  MTOfflineMap?.resetViewMode?.();
  toolsMapFullscreen=false;document.body.classList.remove('tools-map-fullscreen-open');
  toolsOfflineReturnSettings=false;toolsOfflinePendingBounds=null;toolsOfflineEditingAreaId='';toolsOfflineImportAreaId='';toolsView='home';
}
function toolsLeaveOfflineSettings(dropNavigation=true){if(toolsView!=='offline'&&!toolsOfflineReturnSettings)return;MTToolsMap?.destroyMap?.();MTOfflineMap?.resetViewMode?.();toolsOfflineReturnSettings=false;toolsOfflinePendingBounds=null;toolsOfflineEditingAreaId='';toolsOfflineImportAreaId='';toolsView='home';if(dropNavigation)appNavigationDrop('tools-offline-settings');}
function openOfflineMapSettings(){MTOfflineMap?.resetViewMode?.();toolsOfflineReturnSettings=true;appNavigationPush('tools-offline-settings',()=>{toolsLeaveOfflineSettings(false);switchTab('settings');});toolsView='offline';switchTab('tools');renderToolsScreen('offline');}
function toolsContextHtml(){
  return toolsDiagnosticContext?.address
    ? `<div class="card" style="font-size:13px;"><div class="row wrap" style="justify-content:space-between;align-items:center;"><strong>📍 ${escapeHtml(toolsDiagnosticContext.address)}</strong><button type="button" class="btn btn-sm" data-tools-action="reset-diagnostic-address">✕ Скинути адресу</button></div><div style="color:var(--text-dim);margin-top:3px;">Результат збережеться лише після вашого підтвердження.</div></div>`
    : `<div class="card" style="font-size:13px;color:var(--text-dim);">Швидка діагностика без адреси. За замовчуванням результат ніде не зберігається.</div>`;
}

function toolsClearDiagnosticAddress(){toolsDiagnosticContext=null;toolsDiagnosticSaved=false;}
function toolsResumeTicketAddressInputs(){['f_city','f_street','f_house','f_apartment'].forEach(id=>{const input=document.getElementById(id);if(input)input.disabled=false;});}
function toolsSuspendTicketAddressInputs(){['f_city','f_street','f_house','f_apartment'].forEach(id=>{const input=document.getElementById(id);if(input){input.value='';input.disabled=true;}});}
function toolsLeaveDiagnostics(){if(toolsView!=='diagnostics')return;toolsCancelSpeedTest();toolsResumeTicketAddressInputs();toolsClearDiagnosticAddress();toolsView='home';}
function toolsResetDiagnosticAddress(){toolsClearDiagnosticAddress();renderToolsScreen('diagnostics');}
function toolsOpenDiagnostics(context=null,returnTab='tools',restore=null,origin='tickets'){
  if(returnTab==='tools')appNavigationPush('tools-diagnostics',()=>{toolsLeaveDiagnostics();switchTab('tools');renderToolsScreen('home');});
  else if(returnTab==='calculator')appNavigationPush('tools-diagnostics',toolsReturnToTicket);
  else if(returnTab==='tickets')appNavigationPush('tools-diagnostics',()=>{toolsLeaveDiagnostics();switchTab(origin);if(restore)restore();else renderAddressNav();});
  toolsDiagnosticContext=context;toolsDiagnosticResult=null;toolsDiagnosticRunAt=null;toolsDiagnosticSaved=false;toolsSpeedStatus='';toolsReturnTab=returnTab;toolsView='diagnostics';
  switchTab('tools');renderToolsScreen('diagnostics');
}
function openToolsDiagnosticsFromCalculator(){
  syncFormToState();
  if(!calcState.city||!calcState.street){showToast('Спочатку вкажіть місто та вулицю');return;}
  document.activeElement?.blur?.();
  toolsCalculatorDraft={state:JSON.parse(JSON.stringify(calcState)),editingTicketId,originalPhotoKeys:(calcOriginalPhotoKeys||[]).slice()};
  try{localStorage.setItem(MT_TOOLS_DRAFT_KEY,JSON.stringify(toolsCalculatorDraft));}catch(_e){}
  toolsSuspendTicketAddressInputs();
  const context={id:MTToolsCore.profileId(calcState),...MTToolsCore.profileParts(calcState),address:MTToolsCore.addressLabel(calcState),ticketId:editingTicketId||'',editorContext:true};
  toolsOpenDiagnostics(context,'calculator');
}
function toolsReturnToTicket(){
  toolsLeaveDiagnostics();
  let draft=toolsCalculatorDraft;try{draft=draft||JSON.parse(localStorage.getItem(MT_TOOLS_DRAFT_KEY)||'null');}catch(_e){}
  if(!draft?.state){showToast('Чернетку заявки не знайдено');return;}
  if(typeof appNavigationPeek==='function'&&appNavigationPeek()?.key==='tools-diagnostics')appNavigationDrop('tools-diagnostics');
  const backToEditor=typeof appNavigationPeek==='function'&&appNavigationPeek()?.key==='ticket-editor';
  // A diagnostic explicitly saved into a new prefilled ticket is user data,
  // even if the subscriber fields had never been typed into.
  const newDiagnostic=!draft.editingTicketId&&JSON.stringify(draft.state.diagnosticHistory||[])!==JSON.stringify(calcState.diagnosticHistory||[]);
  calcState=JSON.parse(JSON.stringify(draft.state));editingTicketId=draft.editingTicketId??null;calcOriginalPhotoKeys=Array.isArray(draft.originalPhotoKeys)?draft.originalPhotoKeys.slice():[];
  fillFormFromState();document.getElementById('saveTicketBtn').textContent=editingTicketId?'Оновити заявку':'Зберегти заявку';document.getElementById('cancelEditBtn').classList.toggle('hidden',!editingTicketId&&!backToEditor);
  switchTab('calculator');
  if(newDiagnostic){formTouchedByUser=true;saveDraftToLocalStorage();}
  showToast('Чернетку заявки відновлено');
}
function toolsClearCalculatorDraft(){
  toolsCalculatorDraft=null;
  try{localStorage.removeItem(MT_TOOLS_DRAFT_KEY);return true;}
  catch(_e){showToast('Не вдалося прибрати чернетку діагностики. Фото залишено.');return false;}
}
function openToolsDiagnosticsFromProfile(ids=[],restore=null,origin='tickets'){
  const list=tickets.filter(ticket=>ids.some(id=>String(id)===String(ticket.id)));
  if(!list.length){showToast('Профіль не знайдено');return;}
  toolsOpenDiagnostics({...MTToolsCore.profileFromTickets(list),ticketId:String(list[0].id)},'tickets',restore,origin);
}

function toolsMapHtml(objects=mtCompassMapObjects(tickets,toolsNetworkPoints,settings.homePassports,settings.addressBook)){
  const filters=MTToolsCore.MAP_CATEGORIES.map(category=>{
    const meta=MTToolsMap.CATEGORY_META[category];
    return `<button type="button" class="tools-map-filter active" data-map-filter="${escapeHtml(category)}" aria-pressed="true">${meta.icon} ${escapeHtml(meta.label)}</button>`;
  }).join('');
  return `<div id="toolsMapStatus" class="tools-map-status hidden" role="status"></div>
    <div class="tools-map-shell ${toolsMapFullscreen?'tools-map-fullscreen':''}"><div class="tools-map" id="toolsLeafletMap" aria-label="Інтерактивна карта об’єктів"></div><div class="tools-map-service-controls" aria-label="Дії карти"><button type="button" class="tools-map-floating-btn" data-tools-action="map-my-location" aria-label="Моє місце" title="Моє місце">🎯</button><button type="button" class="tools-map-floating-btn" data-tools-action="map-add-object" aria-label="Додати об’єкт" title="Додати об’єкт">＋</button></div><div class="tools-map-fullscreen-control"><button type="button" class="tools-map-floating-btn" data-tools-action="map-toggle-fullscreen" aria-label="${toolsMapFullscreen?'Вийти з повноекранної карти':'Відкрити карту на весь екран'}" title="${toolsMapFullscreen?'Вийти':'На весь екран'}">${toolsMapFullscreen?'✕':'⛶'}</button></div><div id="toolsMapEmptyState" class="tools-map-empty hidden"><strong>Офлайн-підкладка для цієї області не встановлена.</strong><div>Маркери доступні без підкладки. Керування офлайн-картою знаходиться в Налаштуваннях.</div></div></div>
    <div class="tools-map-filters" id="toolsMapFilters" aria-label="Фільтри об’єктів карти"><button type="button" class="tools-map-filter active" data-map-filter="all" aria-pressed="true">Усі</button><button type="button" class="tools-map-filter" data-map-filter="none" aria-pressed="false">Зняти всі</button>${filters}</div>
    ${objects.length?'':'<div class="card" style="font-size:12px;color:var(--text-dim);">Немає об’єктів із координатами. Додайте геолокацію до профілю або створіть точку мережі.</div>'}
    <div class="card tools-network-groups-card"><div class="row between wrap"><strong>Об’єкти мережі</strong><span class="tools-offline-map-meta">${toolsNetworkPoints.length}</span></div><div class="field" style="margin-top:8px;"><label>Пошук об’єктів</label><input type="search" role="searchbox" name="mt-internal-network-search" autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck="false" inputmode="search" id="toolsNetworkSearch" value="${escapeHtml(toolsNetworkSearch)}" placeholder="ID, тип, місто, вулиця, будинок, примітка"></div><div id="toolsNetworkGroups">${toolsNetworkGroupsHtml()}</div></div>
    <div class="row wrap tools-map-actions"><button type="button" class="btn" data-tools-action="map-bind-address" style="flex:1 0 100%;">📍 Прив’язати існуючу адресу</button></div>
    <details class="tools-map-info"><summary>ⓘ Про карту</summary><div>Звичайна підкладка: OpenStreetMap. Супутникова: MapTiler із власним ключем користувача. Постачальник плиток отримує лише координати видимої ділянки — без ПІБ, телефонів, адресного тексту, MAC, нотаток, фото чи історії.</div><p>Точки зберігаються на пристрої та входять у зашифрований експорт JSON. Надсилання точки в Telegram потребує підтвердження.</p></details>`;
}
function toolsNetworkGroupsHtml(){
  const query=String(toolsNetworkSearch||'').trim(),groups=MTToolsCore.groupNetworkPoints(toolsNetworkPoints,query);if(!groups.length)return '<div class="tools-network-empty">Нічого не знайдено.</div>';
  return groups.map(cityGroup=>{const cityKey=cityGroup.city,cityOpen=!!query||toolsNetworkOpenCities.has(cityKey),streets=cityGroup.streets.map(streetGroup=>{const streetKey=`${cityKey}\u0000${streetGroup.street}`,streetOpen=!!query||toolsNetworkOpenStreets.has(streetKey),items=streetGroup.points.map(point=>`<button type="button" class="tools-network-object ${String(point.id)===String(toolsSelectedNetworkPointId)?'selected':''}" data-point-id="${escapeHtml(point.id)}"><span><strong>${escapeHtml(point.name||point.type||'Без назви')}</strong><small>${escapeHtml([point.type,point.house,point.note].filter(Boolean).join(' · '))}</small></span><span>›</span></button>`).join('');return `<details class="tools-network-street" data-network-street="${escapeHtml(streetKey)}" ${streetOpen?'open':''}><summary>${escapeHtml(streetGroup.street)} <span>${streetGroup.count}</span></summary>${items}</details>`;}).join('');return `<details class="tools-network-city" data-network-city="${escapeHtml(cityKey)}" ${cityOpen?'open':''}><summary>${escapeHtml(cityGroup.city)} <span>${cityGroup.count}</span></summary>${streets}</details>`;}).join('');
}
function toolsOpenPointEditorFromMap(point,placement){
  toolsOpenNetworkPointEditor('',{type:'FOB',...point},{placement,returnView:'map',returnToLinking:!!toolsLinkCreationContext});
}
function toolsStartMapAddMode(point=null){
  const status=document.getElementById('toolsMapStatus');
  if(status){status.textContent=point?'Перетягніть робочий маркер за потреби.':'Натисніть місце на карті для нового об’єкта.';status.classList.remove('hidden');}
  const placement=MTToolsMap.startPointPlacement({initial:point,onPlace:toolsOpenPointEditorFromMap});
  if(!placement)showToast('Карта ще не готова');else if(!point)showToast('Торкніться карти, щоб додати об’єкт');
}
async function toolsLocateOnMap(){
  showToast('Визначаю ваше місце…');
  try{const point=await MTToolsCore.requestCurrentPosition(navigator.geolocation);toolsLastUserLocation=point;MTToolsMap.showUserLocation(point,point.accuracy);showToast(`Ваше місце${point.accuracy?` · точність ≈ ${Math.round(point.accuracy)} м`:''}`);}
  catch(error){const code=Number(error?.code);showToast(code===1?'Доступ до геолокації заборонено':code===3?'Час очікування GPS вичерпано':'Геолокація недоступна');}
}
function toolsToggleMapFullscreen(){
  toolsMapFullscreen=!toolsMapFullscreen;
  document.body.classList.toggle('tools-map-fullscreen-open',toolsMapFullscreen);
  const shell=document.querySelector('.tools-map-shell'),button=document.querySelector('[data-tools-action="map-toggle-fullscreen"]');
  shell?.classList.toggle('tools-map-fullscreen',toolsMapFullscreen);
  if(button){button.textContent=toolsMapFullscreen?'✕':'⛶';button.title=toolsMapFullscreen?'Вийти':'На весь екран';button.setAttribute('aria-label',toolsMapFullscreen?'Вийти з повноекранної карти':'Відкрити карту на весь екран');}
  MTToolsMap.invalidateSize?.();
}
function toolsBindAddressFromMap(){
  const profiles=MTToolsCore.listProfiles(tickets);if(!profiles.length){showToast('Немає існуючих адрес для прив’язки');return;}
  openModal('Прив’язати існуючу адресу',`<div style="font-size:12px;color:var(--text-dim);margin-bottom:8px;">Виберіть існуючий профіль. Координати не зміняться, доки ви явно не натиснете «Зберегти координати».</div><div class="field"><input type="search" role="searchbox" name="mt-internal-map-profile-search" inputmode="search" autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck="false" id="toolsAddressSearch" placeholder="Місто, вулиця, будинок, квартира або повна адреса"></div><div id="toolsAddressChoices" style="max-height:55vh;overflow:auto;"></div>`,{onOpen:root=>{
    const choices=document.getElementById('toolsAddressChoices'),input=document.getElementById('toolsAddressSearch');
    const render=query=>{const needle=String(query||'').trim().toLocaleLowerCase('uk'),matches=profiles.filter(profile=>!needle||[profile.city,profile.street,profile.house,profile.apartment,profile.address].some(value=>String(value||'').toLocaleLowerCase('uk').includes(needle))).slice(0,100);choices.innerHTML=matches.map(profile=>`<button type="button" class="btn btn-block tools-address-choice" data-profile-id="${escapeHtml(profile.id)}" style="margin-bottom:7px;text-align:left;">${escapeHtml(profile.address)}</button>`).join('')||'<div class="card">Нічого не знайдено.</div>';};
    render('');input.addEventListener('input',()=>render(input.value));root.onclick=event=>{const button=event.target.closest('.tools-address-choice');if(!button)return;const profile=profiles.find(item=>item.id===button.dataset.profileId);if(!profile)return;closeModal();toolsOpenAddressBindingPicker(profile);};
  }});
}
function toolsOpenAddressBindingPicker(profile){
  const list=tickets.filter(ticket=>MTToolsCore.profileId(ticket)===profile.id),source=MTToolsCore.latestPosition(list),initial=source&&(MTToolsCore.parseCoordinates(`${source.geoLat??''},${source.geoLng??''}`)||MTToolsCore.parseCoordinates(source.geoLink));let picker=null,lastGps=null;
  openModal('Вкажіть точку на карті',`<div style="font-size:12px;color:var(--text-dim);margin-bottom:8px;">${escapeHtml(profile.address)}. Натисніть карту або перетягніть маркер. GPS використовується лише після окремого натискання.</div><div id="toolsAddressPickerStatus" class="tools-map-status hidden"></div><div id="toolsAddressPicker" class="tools-map tools-map-picker"></div><div class="row wrap" style="margin-top:8px;"><button type="button" class="btn" id="toolsAddressPickerGps" style="flex:1;">🎯 Моє місце</button><button type="button" class="btn btn-accent" id="toolsAddressPickerSave" style="flex:1;">Зберегти координати</button><button type="button" class="btn" id="toolsAddressPickerCancel">Скасувати</button></div>`,{onClose:()=>MTToolsMap.destroyPicker(),onOpen:()=>{
    picker=MTToolsMap.mountPicker(document.getElementById('toolsAddressPicker'),{initial,statusNode:document.getElementById('toolsAddressPickerStatus')});
    document.getElementById('toolsAddressPickerCancel').onclick=closeModal;
    document.getElementById('toolsAddressPickerGps').onclick=async()=>{try{const point=await MTToolsCore.requestCurrentPosition(navigator.geolocation);lastGps=point;picker?.setPoint(point);showToast(point.accuracy?`Точність GPS ≈ ${Math.round(point.accuracy)} м`:'Точку GPS визначено');}catch(_error){showToast('Не вдалося отримати геолокацію');}};
    document.getElementById('toolsAddressPickerSave').onclick=async()=>{if(initial&&!picker?.hasChanged()){showToast('Поставте або перемістіть маркер');return;}const point=picker?.getPoint();if(!point){showToast('Вкажіть точку на карті');return;}const stamp=MTToolsCore.geoStamp(point,lastGps);if(!await mtCommitProfile(list.map(t=>t.id),ticket=>{ticket.geoLat=Number(point.lat.toFixed(6));ticket.geoLng=Number(point.lng.toFixed(6));ticket.geoLink=MTToolsCore.googleMapsUrl(ticket);Object.assign(ticket,stamp);}))return;closeModal();renderToolsScreen('map');showToast('✅ Координати адреси збережено');};
  }});
}
function toolsEditOfflineArea(id){const area=toolsLoadOfflineAreas().find(item=>item.id===id);if(!area)return;toolsOfflineEditingAreaId=id;toolsOfflinePendingBounds={...area};renderToolsScreen('offline');}
async function toolsDeleteOfflineArea(id){const areas=toolsLoadOfflineAreas(),area=areas.find(item=>item.id===id);if(!area||!await openConfirmModal({title:'Видалити збережену область?',message:`Буде видалено лише область «${area.name}». Встановлений PMTiles та інші дані залишаться.`,confirmLabel:'Видалити',danger:true}))return;toolsSaveOfflineAreas(areas.filter(item=>item.id!==id));if(toolsOfflineEditingAreaId===id){toolsOfflineEditingAreaId='';toolsOfflinePendingBounds=null;}renderToolsScreen('offline');showToast('Область видалено. Дані та PMTiles не змінено');}
function toolsShowOfflineArea(id){const area=toolsLoadOfflineAreas().find(item=>item.id===id);if(!area)return;MTToolsMap.drawBounds(area);document.getElementById('toolsOfflineSelectMap')?.scrollIntoView({behavior:'smooth',block:'center'});}
function toolsOpenOfflineMap(){MTOfflineMap.setViewMode('offline');toolsNavigate('map');}
function toolsImportOfflineArea(id){toolsOfflineImportAreaId=id;document.getElementById('toolsOfflineMapFile')?.click();}
function toolsExportOfflineArea(id){
  const area=toolsLoadOfflineAreas().find(item=>item.id===id);if(!area)return;
  const payload={format:'master-tracker-offline-area-v1',name:area.name,bounds:{minLat:area.minLat,minLng:area.minLng,maxLat:area.maxLat,maxLng:area.maxLng},zoom:{min:area.minZoom,max:area.maxZoom}};
  const blob=new Blob([JSON.stringify(payload,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),link=document.createElement('a');
  link.href=url;link.download=`master-tracker-area-${String(area.name||'area').replace(/[^a-zа-яіїє0-9_-]+/gi,'-').replace(/^-|-$/g,'')||'area'}.json`;link.click();setTimeout(()=>URL.revokeObjectURL(url),0);showToast('Параметри області експортовано. Це не файл карти.');
}
function toolsOpenProfileById(profileId){
  const profile=MTToolsCore.listProfiles(tickets).find(item=>item.id===profileId);
  if(!profile){showToast('Профіль не знайдено');return;}
  toolsMapReturnContext={profileId};appNavigationPush('map-profile',()=>{toolsMapReturnContext=null;closeModal();toolsView='map';switchTab('tools');});
  addrNavState={level:'tickets',city:profile.city,street:profile.street,house:profile.house||'(без номера)',apartment:profile.apartment||'(без кв.)'};
  addrNavSearchQuery='';switchTab('tickets');renderAddressNav();
}
function toolsMapReturnButtonHtml(){return toolsMapReturnContext?appBackButtonHtml('Назад до карти'):'';}
function toolsClearMapReturnContext(){toolsMapReturnContext=null;}
function toolsOpenMapObject(item){
  if(!item)return;
  if(item.kind==='network'){toolsSelectedNetworkPointId=String(item.id);toolsHighlightNetworkPointInList(item.id);appNavigationPush('map-network-point',()=>{closeModal();toolsView='map';switchTab('tools');});toolsShowNetworkPoint(item.id);return;}
  if(item.passport){openHomePassport(item,false,()=>{closeModal();toolsView='map';switchTab('tools');},'apartments');return;}
  if(item.profiles.length===1){toolsOpenProfileById(item.profiles[0].id);return;}
  openModal('Відомі квартири',item.profiles.map(profile=>`<button type="button" class="btn btn-block tools-map-profile" data-profile-id="${escapeHtml(profile.id)}" style="margin-bottom:8px;">${escapeHtml(profile.apartment?`кв. ${profile.apartment}`:profile.address)}</button>`).join(''),{onOpen:root=>root.addEventListener('click',event=>{const button=event.target.closest('.tools-map-profile');if(button){closeModal();toolsOpenProfileById(button.dataset.profileId);}})});
}
function openAbonentMapPointPicker(ids=[],returnTo=renderAddressNav){
  const list=tickets.filter(ticket=>ids.some(id=>String(id)===String(ticket.id)));
  if(!list.length){showToast('Профіль не знайдено');return;}
  const source=MTToolsCore.latestPosition(list);
  const initial=source&&(MTToolsCore.parseCoordinates(`${source.geoLat??''},${source.geoLng??''}`)||MTToolsCore.parseCoordinates(source.geoLink));
  let picker=null,lastGps=null;
  const closePicker=()=>{MTToolsMap.destroyPicker();closeModal();returnTo();};
  openModal(initial?'📍 Уточнити точку':'📍 Додати на карту',`<div style="font-size:12px;color:var(--text-dim);margin-bottom:8px;">Поставте маркер або перетягніть його. Google Maps посилання залишиться без змін.</div><div id="abonentMapPointStatus" class="tools-map-status hidden"></div><div id="abonentMapPointPicker" class="tools-map tools-map-picker"></div><div class="row wrap" style="margin-top:8px;"><button type="button" class="btn" id="abonentMapPointGps" style="flex:1;">🎯 Моє місце</button><button type="button" class="btn btn-accent" id="abonentMapPointSave" style="flex:1;">Зберегти точку</button><button type="button" class="btn" id="abonentMapPointCancel">Скасувати</button></div>`,{onClose:closePicker,onBack:closePicker,onOpen:()=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
    picker=MTToolsMap.mountPicker(document.getElementById('abonentMapPointPicker'),{initial,statusNode:document.getElementById('abonentMapPointStatus')});
    document.getElementById('abonentMapPointCancel').onclick=closePicker;
    document.getElementById('abonentMapPointGps').onclick=async()=>{try{lastGps=await MTToolsCore.requestCurrentPosition(navigator.geolocation);picker?.setPoint(lastGps);showToast(lastGps.accuracy?'Точність GPS ≈ '+Math.round(lastGps.accuracy)+' м':'Точність GPS невідома');}catch(_error){showToast('Не вдалося отримати геолокацію');}};
    document.getElementById('abonentMapPointSave').onclick=async()=>{
      if(!picker?.hasChanged()){showToast('Поставте або перемістіть маркер');return;}
      const point=picker?.getPoint();if(!point){showToast('Натисніть потрібне місце на карті');return;}
      const stamp=MTToolsCore.geoStamp(point,lastGps);if(!await mtCommitProfile(list.map(t=>t.id),ticket=>{
        ticket.geoLat=Number(point.lat.toFixed(6));ticket.geoLng=Number(point.lng.toFixed(6));
        ticket.geoLink=MTToolsCore.googleMapsUrl(ticket);Object.assign(ticket,stamp);
      }))return;
      closePicker();showToast('✅ Точку збережено');
    };
  }))});
}

function openTicketGeoPointPicker(){
  const draft=MTToolsCore.createGeoDraft(calcState),initial=draft.get();
  let picker=null,lastGps=null;
  const closePicker=()=>{MTToolsMap.destroyPicker();closeModal();};
  openModal('📍 Уточнити точку',`<div class="ticket-geo-picker-layout"><div class="ticket-geo-picker-help">Поставте маркер або перетягніть його. GPS працює лише після натискання. До збереження заявка не змінюється.</div><div id="ticketGeoPointStatus" class="tools-map-status hidden"></div><div id="ticketGeoPointPicker" class="tools-map tools-map-picker ticket-geo-picker-map"></div><div class="ticket-geo-picker-footer"><div id="ticketGeoPointCoords" class="ticket-geo-picker-coords">${initial?`${initial.lat.toFixed(6)}, ${initial.lng.toFixed(6)}`:'Точку ще не вибрано'}</div><div class="row wrap ticket-geo-picker-actions"><button type="button" class="btn" id="ticketGeoPointGps">🎯 Моє місцезнаходження</button><button type="button" class="btn btn-accent" id="ticketGeoPointSave">Зберегти точку</button><button type="button" class="btn" id="ticketGeoPointCancel">Скасувати</button></div></div></div>`,{overlayClass:'ticket-geo-picker-overlay',onClose:closePicker,onOpen:()=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
    const showPoint=point=>{draft.set(point);const node=document.getElementById('ticketGeoPointCoords');if(node&&point)node.textContent=`${Number(point.lat).toFixed(6)}, ${Number(point.lng).toFixed(6)}`;};
    picker=MTToolsMap.mountPicker(document.getElementById('ticketGeoPointPicker'),{engine:'maplibre',initial,statusNode:document.getElementById('ticketGeoPointStatus'),onChange:showPoint});
    document.getElementById('ticketGeoPointCancel').onclick=closePicker;
    document.getElementById('ticketGeoPointGps').onclick=async()=>{
      try{const point=await MTToolsCore.requestCurrentPosition(navigator.geolocation);lastGps=point;picker?.setPoint(point);showToast(point.accuracy?`Точність GPS ≈ ${Math.round(point.accuracy)} м`:'Точку GPS визначено');}
      catch(error){const code=Number(error?.code);showToast(code===1?'Доступ до геолокації заборонено':code===3?'Час очікування GPS вичерпано':'Не вдалося визначити місцезнаходження');}
    };
    document.getElementById('ticketGeoPointSave').onclick=()=>{
      if(!picker?.hasChanged()){showToast('Поставте або перемістіть маркер');return;}
      const point=picker.getPoint();if(!point){showToast('Натисніть потрібне місце на карті');return;}
      draft.set(point);const committed=draft.commit();if(MTToolsCore.parseCoordinates(committed.geoLink))committed.geoLink=MTToolsCore.googleMapsUrl(committed);
      setGeoLink(committed.geoLink,{lat:committed.geoLat,lng:committed.geoLng},MTToolsCore.geoStamp(point,lastGps));
      closePicker();showToast('✅ Точку збережено');
    };
  }))});
}

function toolsNetworkHtml(nodesOnly=false){
  const query=String(nodesOnly?toolsNodeSearch:toolsNetworkSearch||''),list=MTToolsCore.searchNetworkPoints(nodesOnly?toolsNetworkPoints.filter(point=>point.type==='Вузол'):toolsNetworkPoints,query).sort((a,b)=>String(b.updatedAt).localeCompare(String(a.updatedAt)));
  return `${nodesOnly?'':toolsBackButton()}<button type="button" class="btn btn-accent btn-block" data-tools-action="new-network-point">＋ Додати ${nodesOnly?'вузол':'точку'}</button>
    <div class="field" style="margin-top:10px;"><input type="search" role="searchbox" name="mt-internal-network-list-search" inputmode="search" autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck="false" id="toolsNetworkSearch" value="${escapeHtml(query)}" placeholder="Пошук: тип, місто, вулиця, примітка"></div>
    <div style="margin-top:8px;">${list.length?list.map(point=>`<button type="button" class="btn btn-block tools-network-open" data-point-id="${escapeHtml(point.id)}" style="height:auto;min-height:58px;margin-bottom:8px;text-align:left;justify-content:space-between;"><span>📡 <strong>${escapeHtml(point.name||point.type||'Без назви')}</strong><small style="display:block;color:var(--text-dim);">${escapeHtml(MTToolsCore.networkPointAddress(point)||`${point.lat.toFixed(5)}, ${point.lng.toFixed(5)}`)}${point.note?` · ${escapeHtml(point.note.slice(0,50))}`:''}</small></span><span>›</span></button>`).join(''):'<div class="card">Нічого не знайдено.</div>'}</div>`;
}
let toolsNetworkSearch='',toolsNodeSearch='';
function toolsRenderTicketNetworkLinks(){
  const root=document.getElementById('calcNetworkPointLinks');if(!root)return;calcState.networkPointIds=MTToolsCore.networkPointIds(calcState.networkPointIds);
  const points=calcState.networkPointIds.map(id=>toolsNetworkPoints.find(point=>String(point.id)===id)).filter(Boolean);
  root.innerHTML=points.length?points.map(point=>`<div class="row between calc-network-link"><button type="button" class="btn btn-sm calc-network-open" data-point-id="${escapeHtml(point.id)}">${escapeHtml(point.type)} · ${escapeHtml(MTToolsCore.networkPointAddress(point)||point.name||point.id)}</button><button type="button" class="btn btn-sm btn-danger calc-network-unlink" data-point-id="${escapeHtml(point.id)}" aria-label="Відв’язати">✕</button></div>`).join(''):'<span style="font-size:12px;color:var(--text-faint);">Об’єкти не прив’язані</span>';
  root.querySelectorAll('.calc-network-open').forEach(button=>button.onclick=()=>{appNavigationPush('calculator-network-point',closeModal);toolsShowNetworkPoint(button.dataset.pointId);});
  root.querySelectorAll('.calc-network-unlink').forEach(button=>button.onclick=async()=>{if(!await openConfirmModal({title:'Відв’язати об’єкт?',message:'Об’єкт буде відв’язано лише від цієї заявки. Сам об’єкт не видаляється.',confirmLabel:'Відв’язати',danger:true}))return;calcState.networkPointIds=MTToolsCore.unlinkNetworkPoint(calcState.networkPointIds,button.dataset.pointId);toolsRenderTicketNetworkLinks();formTouchedByUser=true;});
}
function toolsLinkNetworkPointToTicket(id){
  const point=toolsNetworkPoints.find(item=>String(item.id)===String(id));if(!point)return false;
  calcState.networkPointIds=MTToolsCore.linkNetworkPoint(calcState.networkPointIds,point.id);appNavigationDrop('ticket-network-preview');toolsTicketLinkContext=null;closeModal();toolsRenderTicketNetworkLinks();formTouchedByUser=true;return true;
}
function toolsShowNetworkPointOnMap(point,returnToLinking=false){
  if(!point)return false;
  if(returnToLinking){const state=toolsCaptureTicketLinkContext();appNavigationDrop('ticket-network-preview');appNavigationPush('ticket-network-map',()=>toolsOpenTicketNetworkPointPicker(state),state);}
  closeModal();toolsView='map';toolsSelectedNetworkPointId=String(point.id);switchTab('tools');requestAnimationFrame(()=>requestAnimationFrame(()=>{MTToolsMap.focusPoint(point,18);toolsHighlightNetworkPointInList(point.id);document.getElementById('toolsLeafletMap')?.scrollIntoView({behavior:'smooth',block:'center'});}));return true;
}
function toolsTicketNetworkPointPreviewHtml(point){
  const view=MTToolsCore.networkPointPreviewData(point),rows=[['Тип об’єкта',view.type],['Назва',view.name],['Ідентифікатор',view.id],['Коротка позначка',view.label],['Повна адреса',view.address],['Місто',view.city],['Вулиця',view.street],['Будинок / орієнтир',view.house],['Координати',view.coordinates]];
  return `<div class="tools-network-preview">${appBackButtonHtml('Назад до списку')}<div class="card">${rows.filter(row=>row[1]).map(row=>`<div class="tools-result-row"><span>${escapeHtml(row[0])}</span><strong>${escapeHtml(row[1])}</strong></div>`).join('')}${view.note?`<div class="tools-network-preview-note"><span>Примітка</span><div>${escapeHtml(view.note)}</div></div>`:''}</div><div id="ticketNetworkPointPreviewPhotos" class="tools-point-photo-grid"><span class="tools-network-preview-photo-empty">Фото недоступне</span></div><div class="row wrap tools-network-preview-actions"><button type="button" class="btn" id="ticketNetworkPointPreviewMapBtn">Показати на карті</button><button type="button" class="btn btn-accent" id="ticketNetworkPointPreviewLinkBtn">Прив’язати до заявки</button><button type="button" class="btn" id="ticketNetworkPointPreviewCloseBtn">Закрити</button></div></div>`;
}
async function toolsPopulateTicketNetworkPointPreviewPhotos(point,returnTo=null){
  const root=document.getElementById('ticketNetworkPointPreviewPhotos'),keys=MTToolsCore.networkPointPreviewData(point).photoKeys;if(!root||!keys.length)return;
  let rendered=0;
  for(let index=0;index<keys.length;index++){
    const data=await resolvePhotoAsync(keys[index],null);if(!root.isConnected||!data)continue;
    const button=document.createElement('button'),image=document.createElement('img');button.type='button';button.className='tools-point-photo-view';button.dataset.photoIndex=String(index);button.setAttribute('aria-label',`Відкрити фото ${index+1}`);image.src=data;image.alt=`Фото об’єкта ${index+1}`;button.appendChild(image);root.appendChild(button);rendered++;
  }
  if(rendered)root.querySelector('.tools-network-preview-photo-empty')?.remove();
  root.querySelectorAll('.tools-point-photo-view').forEach(button=>button.onclick=()=>toolsOpenNetworkPhotoViewer(point.id,button.dataset.photoIndex,returnTo));
}
// Local address-to-node link; never reassign or mutate historical tickets.
function toolsAddressNodeHtml(address){
  const valid=MTToolsCore.nodeAddress(address);if(!valid)return '';
  let link;
  try{link=MTToolsCore.nodeLinkFor(settings.addressNodeLinks,valid);}catch(_e){return '<small>Зв’язок з вузлом недоступний</small>';}
  const point=link&&toolsNetworkPoints.find(p=>p.id===link.pointId&&p.type==='Вузол');
  const encoded=escapeHtml(JSON.stringify(valid));
  return `<div class="row abonent-node-row"><button type="button" class="btn btn-block" data-address-node="${encoded}">${point?'📡 '+escapeHtml(point.name||'Вузол'):link?'⚠️ Вузол недоступний':'📡 Прив’язати вузол'}</button>${point?`<button class="btn btn-sm" type="button" aria-label="Змінити вузол" data-address-node-edit="${encoded}">✏️</button>`:''}</div>`;
}
function toolsSetAddressNode(address,pointId){
  const valid=MTToolsCore.nodeAddress(address);if(!valid)return false;
  if(pointId&&!toolsNetworkPoints.some(point=>point.id===pointId&&point.type==='Вузол'))return false;
  const before=settings.addressNodeLinks;
  try{
    settings.addressNodeLinks=MTToolsCore.setNodeLink(before,valid,pointId);
    if(saveSettings()===false)throw Error('SETTINGS_WRITE_FAILED');
    return true;
  }catch(_error){settings.addressNodeLinks=before;showToast('Не вдалося зберегти зв’язок з вузлом');return false;}
}
function toolsOpenAddressNodePicker(address,returnTo=renderAddressNav){
  const valid=MTToolsCore.nodeAddress(address);if(!valid)return false;
  let link;
  try{link=MTToolsCore.nodeLinkFor(settings.addressNodeLinks,valid);}catch(_e){showToast('Збережені зв’язки пошкоджено');return false;}
  const close=()=>{appNavigationDrop('address-node-picker');returnTo();};
  appNavigationPush('address-node-picker',returnTo);
  openModal('Прив’язати вузол',`<div class="card">${escapeHtml(MTToolsCore.addressLabel(valid))}<div class="field"><input type="search" id="addressNodeSearch" placeholder="Пошук вузла" aria-label="Пошук вузла" autocomplete="off"></div></div><div id="addressNodeChoices" class="tools-network-point-choices"></div><div class="row wrap">${link?'<button type="button" class="btn btn-danger" id="addressNodeUnlink">Відв’язати</button>':''}<button type="button" class="btn" data-modal-cancel>Скасувати</button></div>`,{onClose:close,onBack:close,onOpen:body=>{
    const input=body.querySelector('#addressNodeSearch'),root=body.querySelector('#addressNodeChoices');
    const save=id=>{if(toolsSetAddressNode(valid,id)){showToast(id?'Вузол прив’язано':'Вузол відв’язано');close();}};
    const render=()=>{const list=MTToolsCore.sortNewestFirst(MTToolsCore.searchNetworkPoints(toolsNetworkPoints.filter(point=>point.type==='Вузол'),input.value));root.innerHTML=list.map(point=>`<button type="button" class="btn btn-block address-node-choice" data-point-id="${escapeHtml(point.id)}"><span><strong>${escapeHtml(point.name||'Вузол')}</strong><small>${escapeHtml(MTToolsCore.networkPointAddress(point))}</small></span>${link?.pointId===point.id?'✓':'›'}</button>`).join('')||'<div class="card">Вузлів не знайдено. Створіть вузол у розділі «Інструменти → Вузли».</div>';root.querySelectorAll('.address-node-choice').forEach(button=>button.onclick=()=>save(button.dataset.pointId));};
    input.oninput=render;body.querySelector('[data-modal-cancel]').onclick=close;const unlink=body.querySelector('#addressNodeUnlink');if(unlink)unlink.onclick=()=>save('');render();
  }});return true;
}
function toolsOpenAddressNode(address,returnTo=renderAddressNav){
  const valid=MTToolsCore.nodeAddress(address);if(!valid)return false;
  let link;
  try{link=MTToolsCore.nodeLinkFor(settings.addressNodeLinks,valid);}catch(_e){showToast('Збережені зв’язки пошкоджено');return false;}
  const point=link&&toolsNetworkPoints.find(p=>p.id===link.pointId&&p.type==='Вузол');
  if(!point)return toolsOpenAddressNodePicker(valid,returnTo);
  toolsShowNetworkPoint(point.id,returnTo);return true;
}

// Node work stays an ordinary «Інше» note for totals/reports, with a stable local object reference.
function toolsTicketEditorReserved(){return document.getElementById('screen-calculator')?.classList.contains('active')||!!toolsTicketLinkContext||!!toolsLinkCreationContext;}
function toolsStartNodeWork(point,returnTo){
  if(toolsTicketEditorReserved()){showToast('Спочатку збережіть або закрийте поточну заявку.');return false;}
  if(!point||point.type!=='Вузол'||!toolsNetworkPoints.some(p=>p.id===point.id&&p.type==='Вузол'))return false;
  const currentTab=document.querySelector('.tab-btn.active')?.dataset.tab||'tools',currentView=toolsView;
  const back=()=>{editReturnNodeState=null;toolsView=currentView;switchTab(currentTab);if(returnTo)returnTo();else toolsShowNetworkPoint(point.id);};
  const prefill={city:point.city||'',street:point.street||'',house:point.house||'',nodeWorkPointId:point.id,nodeWorkLabel:point.name||'Вузол',networkPointIds:[point.id]};
  startNewTicketFlow('Інше',prefill,null);
  editReturnNodeState=back;
  appNavigationPush('ticket-editor',back,{},leaveTicketEditorGuard);
  const cancel=document.getElementById('cancelEditBtn');cancel.textContent='⬅ Назад до вузла';cancel.classList.remove('hidden');
  return true;
}
function toolsNodeWorkEditorHint(){
  const other=document.getElementById('otherNoteWrap'),choice=document.getElementById('f_type');if(!other||!choice)return;
  let hint=document.getElementById('nodeWorkEditorHint');
  if(!hint){hint=document.createElement('div');hint.id='nodeWorkEditorHint';hint.className='card';other.before(hint);}
  hint.classList.toggle('hidden',!calcState.nodeWorkPointId);
  choice.disabled=!!calcState.nodeWorkPointId;
  if(!calcState.nodeWorkPointId){hint.textContent='';return;}
  const point=toolsNetworkPoints.find(p=>p.id===calcState.nodeWorkPointId&&p.type==='Вузол');
  hint.replaceChildren();
  const name=document.createElement('strong');name.textContent='📡 '+(point?.name||calcState.nodeWorkLabel||'Вузол');hint.appendChild(name);
  const address=MTToolsCore.networkPointAddress(point||calcState);
  if(address){const location=document.createElement('div');location.textContent=address;hint.appendChild(location);}
}
function toolsOpenTicketNetworkPointPreview(id){
  const point=toolsNetworkPoints.find(item=>String(item.id)===String(id));if(!point)return false;
  const context=toolsCaptureTicketLinkContext();appNavigationPush('ticket-network-preview',()=>toolsOpenTicketNetworkPointPicker(context),context);
  const closePreview=()=>{appNavigationDrop('ticket-network-preview');toolsTicketLinkContext=null;closeModal();};
  openModal('Деталі об’єкта',toolsTicketNetworkPointPreviewHtml(point),{onClose:closePreview,onOpen:()=>{
    document.getElementById('ticketNetworkPointPreviewMapBtn').onclick=()=>toolsShowNetworkPointOnMap(point,true);
    document.getElementById('ticketNetworkPointPreviewLinkBtn').onclick=()=>toolsLinkNetworkPointToTicket(point.id);
    document.getElementById('ticketNetworkPointPreviewCloseBtn').onclick=closePreview;
    toolsPopulateTicketNetworkPointPreviewPhotos(point);
  }});return true;
}
function toolsCaptureTicketLinkContext(){
  const input=document.getElementById('ticketNetworkPointSearch'),list=document.getElementById('ticketNetworkPointChoices');
  if(input)toolsTicketLinkContext={ticketId:String(editingTicketId||'draft'),query:input.value,scrollTop:list?.scrollTop||0};
  return appNavigationState(toolsTicketLinkContext||{ticketId:String(editingTicketId||'draft'),query:'',scrollTop:0});
}
function toolsOpenTicketNetworkPointPicker(context=null){
  toolsTicketLinkContext=appNavigationState(context||{ticketId:String(editingTicketId||'draft'),query:'',scrollTop:0});
  const rank=point=>{let score=0;if(String(point.city||'').toLocaleLowerCase('uk')===String(calcState.city||'').toLocaleLowerCase('uk'))score+=2;if(String(point.street||'').toLocaleLowerCase('uk')===String(calcState.street||'').toLocaleLowerCase('uk'))score+=4;return score;};
  openModal('Прив’язати об’єкт',`<button type="button" class="btn btn-accent btn-block" id="ticketNetworkPointCreateBtn" style="margin-bottom:10px;">➕ Створити об’єкт</button><div class="field"><input type="search" role="searchbox" name="mt-internal-point-link-search" inputmode="search" autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck="false" id="ticketNetworkPointSearch" value="${escapeHtml(toolsTicketLinkContext.query||'')}" placeholder="Тип, місто, вулиця, адреса або примітка"></div><div id="ticketNetworkPointChoices" class="tools-network-point-choices"></div>`,{onClose:()=>{toolsTicketLinkContext=null;appNavigationDropPrefix('ticket-network-');closeModal();},onOpen:()=>{const input=document.getElementById('ticketNetworkPointSearch'),root=document.getElementById('ticketNetworkPointChoices'),render=()=>{const list=MTToolsCore.sortNewestFirst(MTToolsCore.searchNetworkPoints(toolsNetworkPoints,input.value)).sort((a,b)=>rank(b)-rank(a)).slice(0,150);root.innerHTML=list.map(point=>{const meta=MTToolsCore.networkPointPickerMeta(point);return `<div class="ticket-network-choice-row" data-point-row="${escapeHtml(point.id)}"><button type="button" class="btn ticket-network-choice" data-point-id="${escapeHtml(point.id)}"><span class="ticket-network-choice-copy"><span>${escapeHtml(point.type)} · ${escapeHtml(MTToolsCore.networkPointAddress(point)||point.name||point.id)}</span>${meta?`<small>${escapeHtml(meta)}</small>`:''}</span>${calcState.networkPointIds?.includes(String(point.id))?'<span>✅</span>':''}</button><button type="button" class="btn ticket-network-preview" data-point-id="${escapeHtml(point.id)}" aria-label="Переглянути деталі ${escapeHtml(point.name||point.type||point.id)}" title="Деталі">👁</button></div>`;}).join('')||'<div class="card">Нічого не знайдено.</div>';root.querySelectorAll('.ticket-network-choice').forEach(button=>button.onclick=()=>toolsLinkNetworkPointToTicket(button.dataset.pointId));root.querySelectorAll('.ticket-network-preview').forEach(button=>button.onclick=()=>toolsOpenTicketNetworkPointPreview(button.dataset.pointId));requestAnimationFrame(()=>{root.scrollTop=Number(toolsTicketLinkContext?.scrollTop)||0;const selected=toolsTicketLinkContext?.newPointId&&[...root.querySelectorAll('[data-point-row]')].find(row=>row.dataset.pointRow===String(toolsTicketLinkContext.newPointId));selected?.classList.add('selected');selected?.scrollIntoView({block:'nearest'});});};input.oninput=()=>{toolsTicketLinkContext.query=input.value;toolsTicketLinkContext.scrollTop=0;render();};document.getElementById('ticketNetworkPointCreateBtn').onclick=toolsStartTicketNetworkPointCreation;render();}});
}
function toolsStartTicketNetworkPointCreation(){
  const context=toolsCaptureTicketLinkContext();toolsLinkCreationContext=context;closeModal();appNavigationPush('ticket-network-create',()=>{toolsLinkCreationContext=null;toolsOpenTicketNetworkPointPicker(context);},context);toolsView='map';switchTab('tools');requestAnimationFrame(()=>toolsStartMapAddMode());
}
function toolsReturnToTicketLinking(newPointId=''){
  const context=appNavigationState(toolsLinkCreationContext||toolsTicketLinkContext||{});context.newPointId=String(newPointId||'');toolsLinkCreationContext=null;appNavigationDrop('ticket-network-create');switchTab('calculator');toolsOpenTicketNetworkPointPicker(context);
}

function renderToolsScreen(view,initialView=null){
  const nextView=view||toolsView;toolsView=nextView;
  const root=document.getElementById('toolsScreenRoot');if(!root)return;
  if(nextView==='map')MTToolsMap?.captureView?.();
  else MTToolsMap?.destroyMap?.();
  if(toolsView==='diagnostics')root.innerHTML=toolsDiagnosticsHtml();
  else if(toolsView==='ping')root.innerHTML=toolsPingHtml();
  else if(toolsView==='speedtest')root.innerHTML=toolsSpeedtestHtml();
  else if(toolsView==='map'){
    const objects=mtCompassMapObjects(tickets,toolsNetworkPoints,settings.homePassports,settings.addressBook);
    root.innerHTML=toolsMapHtml(objects);
    const container=document.getElementById('toolsLeafletMap');
    requestAnimationFrame(()=>container&&container.isConnected!==false&&MTToolsMap.mount(container,objects,{
      filterRoot:document.getElementById('toolsMapFilters'),statusNode:document.getElementById('toolsMapStatus'),emptyStateNode:document.getElementById('toolsMapEmptyState'),markerPreset:settings.mapMarkerPreset,markerPreferences:settings.mapMarkerPreferences,initialView,onSelect:toolsOpenMapObject,onAddHere:point=>toolsStartMapAddMode(point)
    }));
  }
  else if(toolsView==='network'||toolsView==='nodes')root.innerHTML=toolsNetworkHtml(toolsView==='nodes');
  else if(toolsView==='offline'){
    root.innerHTML=(typeof toolsOfflineDownloadHtml==='function'?toolsOfflineDownloadHtml():'')+toolsOfflineHtml();requestAnimationFrame(()=>{MTToolsMap.mount(document.getElementById('toolsOfflineSelectMap'),[],{statusNode:document.getElementById('toolsOfflineSelectStatus')});if(toolsOfflinePendingBounds)setTimeout(()=>MTToolsMap.drawBounds(toolsOfflinePendingBounds),0);});
  }
  else{toolsView='home';root.innerHTML=toolsHomeHtml();}
  if(toolsView==='offline'&&typeof toolsInitOfflineDownloadUi==='function')toolsInitOfflineDownloadUi();
}
function bindToolsScreen(){
  const root=document.getElementById('toolsScreenRoot');
  root.addEventListener('click',event=>{
    const viewButton=event.target.closest('[data-tools-view]');if(viewButton){toolsNavigate(viewButton.dataset.toolsView);return;}
    const router=event.target.closest('[data-router-ip]');if(router){window.open(`http://${router.dataset.routerIp}`,'_blank','noopener');return;}
    const point=event.target.closest('.tools-network-open');if(point){toolsShowNetworkPoint(point.dataset.pointId);return;}
    const groupedPoint=event.target.closest('.tools-network-object');if(groupedPoint){toolsFocusNetworkPoint(groupedPoint.dataset.pointId);return;}
    const action=event.target.closest('[data-tools-action]')?.dataset.toolsAction;
    if(action?.startsWith('offline-download-')){void toolsOfflineDownloadAction(action);return;}
    if(action==='quick-diagnostics')toolsOpenDiagnostics(null,'tools');
    else if(action==='cable-meter')mtOpenCableMeter(false);
    else if(action==='houses')openHomeDirectory();
    else if(action==='ai-assistant'){ if(window.MTAI&&MTAI.ui)MTAI.ui.open(); }
    else if(action==='run-diagnostics')runToolsDiagnostics();
    else if(action==='copy-diagnostics')toolsCopyDiagnostic();
    else if(action==='attach-diagnostics')toolsAttachDiagnostics();
    else if(action==='save-diagnostics')toolsSaveCurrentDiagnostic();
    else if(action==='reset-diagnostic-address')toolsResetDiagnosticAddress();
    else if(action==='run-speed-test')toolsRunSpeedTest();
    else if(action==='ping-start')toolsPingStart();
    else if(action==='ping-stop')toolsPingStop();
    else if(action==='ping-preset'){const preset=event.target.closest('[data-ping-preset]');const input=document.getElementById('toolsPingTarget');if(preset&&input){input.value=preset.dataset.pingPreset;input.focus();}}
    else if(action==='speed-start')toolsSpeedtestStart();
    else if(action==='speed-stop')toolsSpeedtestStop();
    else if(action==='cancel-speed-test')toolsCancelSpeedTest();
    else if(action==='return-to-ticket')toolsReturnToTicket();
    else if(action==='new-network-point')toolsOpenNetworkPointEditor('',toolsView==='nodes'?{type:'Вузол'}:{},{returnView:toolsView});
    else if(action==='map-add-object')toolsStartMapAddMode();
    else if(action==='map-my-location')toolsLocateOnMap();
    else if(action==='map-toggle-fullscreen')toolsToggleMapFullscreen();
    else if(action==='map-add-at-location'&&toolsLastUserLocation)toolsStartMapAddMode(toolsLastUserLocation);
    else if(action==='map-use-online'){MTOfflineMap.setMode('online');renderToolsScreen('map');}
    else if(action==='map-bind-address')toolsBindAddressFromMap();
    else if(action==='select-offline-bounds')toolsStartOfflineBoundsSelection();
    else if(action==='save-offline-area')toolsSaveOfflineArea();
    else if(action==='show-offline-area')toolsShowOfflineArea(event.target.closest('[data-area-id]')?.dataset.areaId);
    else if(action==='open-offline-map')toolsOpenOfflineMap();
    else if(action==='edit-offline-area')toolsEditOfflineArea(event.target.closest('[data-area-id]')?.dataset.areaId);
    else if(action==='delete-offline-area')toolsDeleteOfflineArea(event.target.closest('[data-area-id]')?.dataset.areaId);
    else if(action==='import-offline-area')toolsImportOfflineArea(event.target.closest('[data-area-id]')?.dataset.areaId);
    else if(action==='export-offline-area')toolsExportOfflineArea(event.target.closest('[data-area-id]')?.dataset.areaId);
    else if(action==='offline-map-guide')toolsOpenOfflineMapGuide(event.target.closest('[data-area-id]')?.dataset.areaId||'');
    else if(action==='import-offline-map'){toolsOfflineImportAreaId='';document.getElementById('toolsOfflineMapFile')?.click();}
    else if(action==='delete-offline-map')toolsDeleteOfflineMap();
    else if(action==='offline-settings-back')appNavigationBack();
  });
  root.addEventListener('change',event=>{
    if(event.target.id==='toolsOfflineMapFile'){const file=event.target.files?.[0];event.target.value='';toolsPrepareOfflineMap(file);}
    if(event.target.id==='toolsMapBaseMode'){event.target.value==='offline'?MTOfflineMap.setViewMode('offline'):MTOfflineMap.setMode(event.target.value);renderToolsScreen(toolsView);}
  });
  root.addEventListener('toggle',event=>{const street=event.target.closest?.('[data-network-street]');if(street){street.open?toolsNetworkOpenStreets.add(street.dataset.networkStreet):toolsNetworkOpenStreets.delete(street.dataset.networkStreet);return;}const city=event.target.closest?.('[data-network-city]');if(city)city.open?toolsNetworkOpenCities.add(city.dataset.networkCity):toolsNetworkOpenCities.delete(city.dataset.networkCity);},true);
  root.addEventListener('input',event=>{if(event.target.id==='toolsNetworkSearch'){if(toolsView==='nodes')toolsNodeSearch=event.target.value;else toolsNetworkSearch=event.target.value;renderToolsScreen(toolsView);const input=document.getElementById('toolsNetworkSearch');input?.focus();input?.setSelectionRange(input.value.length,input.value.length);}});
  window.addEventListener('online',()=>{if(toolsView==='map'&&MTOfflineMap.getMode()==='auto'&&!MTToolsMap.handleConnectivityChange?.())renderToolsScreen('map');});
  window.addEventListener('offline',()=>{if(toolsView==='map'&&MTOfflineMap.getMode()==='auto'&&!MTToolsMap.handleConnectivityChange?.())renderToolsScreen('map');});
  document.getElementById('calcDiagnosticsBtn').addEventListener('click',openToolsDiagnosticsFromCalculator);
  document.getElementById('calcNetworkPointAddBtn')?.addEventListener('click',toolsOpenTicketNetworkPointPicker);
}

/* Offline cable mark calculator. The persisted record belongs to one ticket. */
function mtRenderCableMeasurements(){
  const root=document.getElementById('ticketCableMeasurements');if(!root||!globalThis.MTCableMeter)return;
  root.replaceChildren();const rows=MTCableMeter.records(calcState),pending=MTCableMeter.pendingRecords(calcState);
  if(!rows.length&&!pending.length)return;
  const heading=document.createElement('strong');heading.textContent='📏 Збережені мітки';root.append(heading);
  for(const row of pending){
    const card=document.createElement('div');card.className='cable-meter-pending';card.dataset.pendingCableId=row.id;
    const text=document.createElement('div');text.textContent=[row.kind,Number.isInteger(row.fiberCount)?row.fiberCount+(row.fiberCount===1?' волокно':[2,3,4].includes(row.fiberCount)?' волокна':' волокон'):'',MTCableMeter.format(row.start)+' м · Очікує кінцеву мітку'].filter(Boolean).join(' · ');
    const actions=document.createElement('div');actions.className='cable-meter-pending-actions';
    const resume=document.createElement('button');resume.type='button';resume.className='btn btn-accent';resume.textContent='Додати кінцеву мітку';resume.onclick=()=>mtOpenCableMeter(true,row.id);
    const remove=document.createElement('button');remove.type='button';remove.className='btn';remove.textContent='×';remove.setAttribute('aria-label','Видалити незавершений замір');
    remove.onclick=async()=>{if(!await openConfirmModal({title:'Видалити початкову мітку?',message:'Незавершений замір буде видалено. Оплата не зміниться.',confirmLabel:'Видалити'}))return;calcState.cablePendingMeasurements=MTCableMeter.pendingRecords(calcState).filter(r=>r.id!==row.id);formTouchedByUser=true;mtRenderCableMeasurements();saveDraftToLocalStorage();};
    actions.append(resume,remove);card.append(text,actions);root.append(card);
  }
  for(const row of rows){
    const line=document.createElement('div');line.className='row between';line.style.cssText='margin-top:6px;gap:8px;align-items:center';
    const text=document.createElement('span');text.textContent=MTCableMeter.description(row);text.style.cssText='flex:1;overflow-wrap:anywhere';
    const remove=document.createElement('button');remove.type='button';remove.className='btn btn-sm';remove.textContent='×';remove.setAttribute('aria-label','Видалити замір '+MTCableMeter.description(row));
    remove.onclick=async()=>{if(!await openConfirmModal({title:'Видалити замір?',message:'Видаляються лише мітки. Оплачені метри та сума не зміняться; за потреби виправте їх у списку кабелів.',confirmLabel:'Видалити'}))return;calcState.cableMeasurements=MTCableMeter.records(calcState).filter(r=>r.id!==row.id);formTouchedByUser=true;mtRenderCableMeasurements();saveDraftToLocalStorage();};
    line.append(text,remove);root.append(line);
  }
  if(!ticketUsesRawEditor(calcState)){
    for(const kind of new Set(rows.map(r=>r.kind).filter(Boolean))){
      const target=MTCableMeter.billingTarget(calcState,kind,0,'measured');
      if(!target.ok||target.before===target.after)continue;
      const button=document.createElement('button');button.type='button';button.className='btn btn-sm btn-block';button.style.marginTop='8px';
      button.textContent=kind+': оплата за мітками '+MTCableMeter.format(target.after)+' м (зараз '+MTCableMeter.format(target.before)+' м)';
      button.onclick=async()=>{if(!await openConfirmModal({title:'Перерахувати оплату за мітками?',message:kind+': '+MTCableMeter.format(target.before)+' → '+MTCableMeter.format(target.after)+' м. Це замінить раніше введені платні метри цього кабелю. Інші матеріали й ціни не зміняться.',confirmLabel:'Перерахувати'}))return;
        const current=MTCableMeter.billingTarget(calcState,kind,0,'measured');if(!current.ok)return;current.cable.meters=current.after;formTouchedByUser=true;renderCablesList();computeTotal();mtRenderCableMeasurements();saveDraftToLocalStorage();};
      root.append(button);
    }
  }
}
function mtCableEditorEligible(state){return state?.type==='Підключення'||state?.type==='Ремонт';}
function mtCableAddToEditor(result,kind,paid=0,measurementId=null,recordedAt=null,fibers=null,strategy=paid>0?'measured':'record',pendingId=null){
  if(!mtCableEditorEligible(calcState)){showToast('Оберіть заявку «Підключення» або «Ремонт».');return false;}
  if(strategy!=='record'&&ticketUsesRawEditor(calcState)){showToast('У відновленій сирій заявці можна зберегти мітки без зміни суми.');return false;}
  const row={id:pendingId||measurementId||MTSyncEngineRuntime.uuid(),start:result.start,end:result.end,direction:result.direction,kind,fiberCount:fibers,billableMeters:paid,recordedAt:recordedAt||new Date().toISOString()};
  const added=pendingId?MTCableMeter.completePending(calcState,row,strategy):MTCableMeter.addWithBilling(calcState,row,strategy);
  if(!added.ok){showToast(added.reason==='kind'?'Оберіть наявний тип кабелю для платних метрів.':added.reason==='duplicate'?'Цей замір уже додано до заявки.':'Не вдалося додати замір. Перевірте метри, максимум 50 замірів.');return false;}
  formTouchedByUser=true;mtRenderCableMeasurements();
  if(added.changed){renderCablesList();computeTotal();}
  saveDraftToLocalStorage();
  document.getElementById('ticketCableMeterBtn')?.closest('details')?.setAttribute('open','');
  showToast(added.changed?'Замір додано. Оплачувані метри оновлено. Перевірте суму й збережіть заявку.':'Замір додано. Оплата не змінена. Збережіть заявку.');return true;
}
/* Voice mode is opt-in, local-only, and only lives inside this open dialog. */
function mtCableMeterVoice(body,callbacks){
  const el=id=>body.querySelector('#'+id),button=el('cableMeterVoiceStart'),status=el('cableMeterVoiceStatus');
  const language=settings.cableMeterVoiceLanguage==='uk-UA'?'uk-UA':'ru-RU';
  const fields=Array.from(body.querySelectorAll('[data-cable-voice-field]'));
  const NativeRec=[globalThis.SpeechRecognition,globalThis.webkitSpeechRecognition].find(C=>typeof C?.available==='function');let Rec=NativeRec;
  const synth=globalThis.speechSynthesis,Utterance=globalThis.SpeechSynthesisUtterance;
  let session=0,running=false,rec=null,utterance=null,restart=null,timeout=null,expiry=null,disposed=false,target=null,pendingMark=null;
  const isTiny=()=>Rec===globalThis.MTTinySpeech?.Recognition;
  const review=el('cableVoiceReview');
  function clearReview(){pendingMark=null;review?.classList.add('hidden');}
  function confirmMark(){const p=pendingMark;clearReview();if(!p||disposed||document.hidden)return;const ok=callbacks.setField(p.field,p.mark);say(ok?callbacks.fieldLabel(p.field)+': '+MTCableMeter.format(p.mark)+' м · підтверджено.':'Мітку не додано.');}
  if(review){el('cableVoiceConfirm').onclick=confirmMark;el('cableVoiceReject').onclick=()=>{clearReview();say('Відхилено. Мітка без змін.');};}
  const say=text=>{status.textContent=text;};
  const options=()=>({langs:[language],processLocally:true,quality:'command'});
  const alive=id=>running&&session===id&&!disposed&&body.isConnected&&!document.hidden;
  const localVoice=()=>synth?.getVoices?.().find(v=>v.localService===true&&v.lang.toLowerCase().startsWith(language.slice(0,2).toLowerCase()));
  const nativeSupport=()=>{try{return !!Rec&&'processLocally' in new Rec();}catch{return false;}};
  const clear=()=>{clearTimeout(restart);clearTimeout(timeout);clearTimeout(expiry);restart=timeout=expiry=null;};
  function controls(){
    for(const b of fields){const active=running&&target===b.dataset.cableVoiceField;b.textContent=active?'■':'🎙';b.setAttribute('aria-pressed',String(active));b.disabled=!!el(b.dataset.cableVoiceField)?.disabled;}
    button.textContent=running&&!target?'■ Зупинити':'🎙 Стежити за залишком';button.disabled=false;
  }
  function stop(reason='Голосовий режим вимкнено.'){
    ++session;running=false;target=null;clear();clearReview();const current=rec;rec=null;
    if(current){current.onresult=current.onend=current.onerror=current.onaudiostart=null;try{current.abort();}catch{}}
    if(utterance){utterance.onend=utterance.onerror=null;utterance=null;try{synth.cancel();}catch{}}
    controls();if(reason)say(reason);
  }
  function beforeRestart(id){if(alive(id)){restart=setTimeout(()=>listen(id),250);}}
  function speak(id,text){
    if(!alive(id))return;
    const voice=localVoice();if(!voice||!Utterance||typeof synth?.speak!=='function'){
      say(text+' · Озвучення недоступне, результат на екрані.');restart=setTimeout(()=>listen(id),1200);return;
    }
    let u;try{u=new Utterance(text);u.lang=language;u.voice=voice;utterance=u;}catch{stop('Не вдалося підготувати локальний голос.');return;}
    const done=()=>{if(!alive(id)||utterance!==u)return;clearTimeout(timeout);utterance=null;beforeRestart(id);};
    u.onend=done;u.onerror=()=>{if(alive(id)&&utterance===u){utterance=null;clearTimeout(timeout);say(text+' · Озвучення недоступне.');restart=setTimeout(()=>listen(id),1200);}};
    say(text);timeout=setTimeout(()=>{if(alive(id)&&utterance===u)stop('Озвучення не відповідає.');},12000);
    try{synth.speak(u);}catch{stop('Не вдалося озвучити.');}
  }
  function listen(id){
    if(!alive(id))return;
    if(!target&&!callbacks.planValid()){stop('Введіть початкову мітку та довжину. Для них є окремі 🎙.');return;}
    let r,transcript=null,ending=false;try{r=new Rec();r.processLocally=true;r.lang=language;r.continuous=false;r.interimResults=false;r.maxAlternatives=1;}catch{stop('Локальний мікрофон недоступний.');return;}
    rec=r;say(target?'Запускаємо мікрофон: '+callbacks.fieldLabel(target)+'…':'Запускаємо мікрофон…');
    timeout=setTimeout(()=>{if(alive(id)&&rec===r)stop('Мікрофон не відповідає. Перевірте доступ.');},(isTiny()||Rec===globalThis.MTLocalSpeech?.Recognition)?45000:10000);
    r.onaudiostart=()=>{if(!alive(id)||rec!==r||ending)return;clearTimeout(timeout);say(target?'Слухаю: '+callbacks.fieldLabel(target)+'. Назвіть лише число.':'Слухаю. Назвіть поточну мітку або запитайте про залишок.');timeout=setTimeout(()=>{if(alive(id)&&rec===r)stop(target?'Не почув число. Натисніть 🎙 та повторіть.':'Пауза прослуховування. Натисніть «Стежити за залишком».');},target?20000:180000);};
    r.onresult=e=>{
      if(!alive(id)||rec!==r||ending)return;
      const final=Array.from(e.results||[]).filter(x=>x.isFinal);
      if(!final.length)return;
      transcript=final.map(x=>x[0]?.transcript||'').join(' ').trim();ending=true;clearTimeout(timeout);
      say('Розпізнаю…');try{r.stop();}catch{stop('Не вдалося завершити запис.');return;}
      if(rec===r)timeout=setTimeout(()=>{if(alive(id)&&rec===r)stop('Мікрофон не завершив запис.');},4000);
    };
    r.onerror=e=>{
      if(!alive(id)||rec!==r)return;
      if(e.error==='no-speech'){if(target){stop('Не почув число. Натисніть 🎙 та повторіть.');return;}clearTimeout(timeout);timeout=setTimeout(()=>{if(alive(id)&&rec===r)stop('Мікрофон не завершив запис.');},4000);return;}
      stop(e.error==='not-allowed'?'Дозвольте мікрофон у браузері.':e.error==='network'||e.error==='service-not-allowed'?'Локальне розпізнавання недоступне. Онлайн не вмикаємо.':'Помилка локального мікрофона: '+String(e.error||'невідома'));
    };
    r.onend=()=>{
      if(!alive(id)||rec!==r)return;rec=null;clearTimeout(timeout);
      if(!transcript){if(target)stop('Не почув число. Натисніть 🎙 та повторіть.');else beforeRestart(id);return;}
      const command=isTiny()?MTCableMeter.tinyVoiceCommand(transcript):MTCableMeter.voiceCommand(transcript);
      if(target){
        const field=target,label=callbacks.fieldLabel(field);
        if(isTiny()&&command?.type==='mark'){
          stop('');pendingMark={field,mark:command.mark};
          el('cableVoiceCandidate').textContent=label+': '+MTCableMeter.format(command.mark)+' м';
          review.classList.remove('hidden');say('Почув: «'+transcript.slice(0,120)+'». Перевірте мітку.');return;
        }
        const ok=command?.type==='mark'&&callbacks.setField(field,command.mark);stop(ok?label+': '+MTCableMeter.format(command.mark)+' м · перевірте число.':'Почув: «'+transcript.slice(0,120)+'». Не вдалося визначити одне число. Повторіть.');return;
      }
      if(command?.type==='stop'){stop();return;}
      const ru=language==='ru-RU';
      const reply=command?callbacks.command(command,language):null;
      speak(id,reply||(ru?'Не распознал одну метку. Повтори число.':'Не розпізнав одну мітку. Повтори число.'));
    };
    try{r.start();}catch{stop('Локальний запис не запустився.');}
  }
  async function start(field=null){
    if(running){const same=target===field;if(same&&field&&isTiny()&&rec?.status==='listening'){clearTimeout(timeout);say('Розпізнаю…');rec.stop();return;}stop();if(same)return;}
    clearReview();
    if(field&&(!callbacks.fieldLabel(field)||el(field)?.disabled))return;
    if(!field&&!callbacks.planValid()){say('Спочатку введіть початкову мітку та потрібну довжину. Натисніть 🎙 біля поля.');return;}
    // A field microphone is independent of Android's numeric keyboard and TTS.
    if(document.activeElement?.tagName==='INPUT')document.activeElement.blur();
    target=field;running=true;const id=++session;controls();say('Перевіряємо локальний пакет…');
    timeout=setTimeout(()=>{if(alive(id))stop('Не вдалося підтвердити локальний пакет.');},12000);
    let available;try{const preferred=settings.cableMeterVoiceEngine!=='vosk'&&globalThis.MTTinySpeech&&await MTTinySpeech.available()==='available';Rec=preferred?MTTinySpeech.Recognition:(globalThis.MTLocalSpeech?await MTLocalSpeech.pickRecognition(language,NativeRec,'command'):NativeRec);if(!alive(id))return;if(!nativeSupport()){stop('Локальне розпізнавання недоступне.');return;}available=await Rec.available(options());}catch{if(alive(id))stop('Перевірка локального пакета недоступна.');return;}
    if(!alive(id))return;clearTimeout(timeout);
    if(available!=='available'){stop(available==='downloadable'?'Мовний пакет ще не встановлено. Завантажте його в Налаштування → Голос офлайн.':available==='downloading'?'Мовний пакет завантажується.':'Локального пакета для цієї мови немає.');return;}
    expiry=setTimeout(()=>{if(alive(id))stop('Голосовий режим завершено через 15 хвилин.');},900000);listen(id);
  }
  button.onclick=()=>start();
  for(const b of fields)b.onclick=()=>start(b.dataset.cableVoiceField);
  const hidden=()=>{if(document.hidden)stop('Голосовий режим зупинено: екран неактивний.');};
  const pageEnd=()=>stop();
  function dispose(){if(disposed)return;disposed=true;stop('');observer.disconnect();document.removeEventListener('visibilitychange',hidden);globalThis.removeEventListener('pagehide',pageEnd);}
  const observer=new MutationObserver(()=>{if(!body.isConnected)dispose();});
  observer.observe(document.getElementById('modalRoot'),{childList:true,subtree:true});
  document.addEventListener('visibilitychange',hidden);globalThis.addEventListener('pagehide',pageEnd);
  controls();return {stop,stopIfRunning:()=>{if(running)stop();else clearReview();},hasPending:()=>!!pendingMark,dispose};
}
// Ownership is derived from the ticket. Keep the standalone source intact
// until and after commit so cancellation or a failed save cannot lose it.
function mtFreeCableRows(){
  const all=settings.cableMeterHistory||[];
  const used=new Set(),seen=new Set();
  for(const t of [...tickets,...deletedTickets,calcState]){
    for(const row of [...MTCableMeter.records(t),...MTCableMeter.pendingRecords(t)])used.add(row.id);
  }
  const records=MTCableMeter.records({cableMeasurements:all});
  for(const row of records){if(seen.has(row.id))used.add(row.id);seen.add(row.id);}
  return records.filter(row=>!used.has(row.id)).reverse();
}
function mtStandaloneCablePendingRows(){
  return MTCableMeter.pendingRecords({cableMeasurements:settings.cableMeterHistory,cablePendingMeasurements:settings.cableMeterPendingHistory});
}
function mtOpenCableMeter(fromEditor=false,pendingId=null,openHistory=false){
  if(fromEditor){syncFormToState();if(!mtCableEditorEligible(calcState)){showToast('Цей замір можна додати до підключення або ремонту.');return;}}
  const pending=pendingId?(fromEditor?MTCableMeter.pendingRecords(calcState):mtStandaloneCablePendingRows()).find(row=>row.id===pendingId):null;
  if(pendingId&&!pending){showToast('Початкову мітку вже завершено або видалено.');return;}
  const kinds=[...new Set((typeof getCableTypesConfig==='function'?getCableTypesConfig():[]).map(v=>String(v.label||'').trim()).filter(Boolean))];
  if(pending?.kind&&!kinds.includes(pending.kind))kinds.push(pending.kind);
  openModal('📏 Лічильник кабелю',`
    ${!fromEditor?'<nav class="cable-meter-tabs" aria-label="Розділи лічильника"><button class="btn btn-accent" type="button" id="cableMeterTabCalc" aria-pressed="true">Розрахунок</button><button class="btn" type="button" id="cableMeterTabHistory" aria-pressed="false">Історія</button></nav>':''}
    <section id="cableMeterCalcScreen">
    ${fromEditor&&!pending?`<section class="cable-meter-block cable-free-picker"><button type="button" class="btn btn-block" id="cableFromHistory" aria-expanded="false" aria-controls="cableFreePanel">З історії кабелю</button>
      <div id="cableFreePanel" class="hidden"><div class="field"><label for="cableFreeQuery">Пошук заміру</label><input id="cableFreeQuery" type="search" autocomplete="off" placeholder="Мітка, метри, дата"></div>
      <div id="cableFreeCount" role="status"></div><div id="cableFreeRows"></div>
      <div class="cable-history-pages" id="cableFreePager"><button type="button" class="btn btn-sm" id="cableFreePrev">Назад</button><span id="cableFreePage"></span><button type="button" class="btn btn-sm" id="cableFreeNext">Далі</button></div>
      <div class="cable-history-actions"><button type="button" class="btn btn-accent" id="cableFreeAdd" disabled>Додати вибрані</button><button type="button" class="btn" id="cableFreeCalc" disabled>До розрахунку</button></div>
      </div></section>`:''}
    <section class="cable-meter-block"><h4>Розрахунок</h4>
    <div class="cable-meter-mode-buttons" role="group" aria-label="Режим розрахунку"><button type="button" class="btn btn-accent" id="cableMeterModeActual" aria-pressed="true"><strong>Дві мітки</strong><span>Фактичні метри</span></button><button type="button" class="btn" id="cableMeterModePlan" aria-pressed="false"><strong>План</strong><span>Скільки залишилось</span></button></div>
    <div id="cableMeterMarks">
      <div class="field" id="cableMeterStartWrap" style="min-width:0"><label for="cableMeterStart">Початкова, м</label><div class="cable-meter-voice-input"><input id="cableMeterStart" type="text" inputmode="decimal" autocomplete="off" placeholder="1412"><button type="button" class="btn cable-meter-field-mic" data-cable-voice-field="cableMeterStart" aria-label="Диктувати: Початкова мітка" title="Диктувати: Початкова мітка" aria-pressed="false">🎙</button></div></div>
      <div class="field" id="cableMeterEndWrap" style="min-width:0"><label id="cableMeterEndLabel" for="cableMeterEnd">Кінцева мітка, м</label><div class="cable-meter-voice-input"><input id="cableMeterEnd" type="text" inputmode="decimal" autocomplete="off" placeholder="—"><button type="button" class="btn cable-meter-field-mic" data-cable-voice-field="cableMeterEnd" aria-label="Диктувати: Кінцева або поточна мітка" title="Диктувати: Кінцева або поточна мітка" aria-pressed="false">🎙</button></div></div>
    </div>
    <div id="cableMeterPlanFields" class="hidden"><div class="field" id="cableMeterDirectionWrap" style="min-width:0;align-items:center"><span id="cableMeterDirectionLabel" class="cable-meter-direction-label">Напрям</span><input type="hidden" id="cableMeterDirection" value="up"><div class="cable-meter-direction" role="group" aria-labelledby="cableMeterDirectionLabel"><button type="button" class="btn btn-accent" id="cableMeterDirectionUp" data-direction="up" aria-label="На збільшення" aria-pressed="true">↑</button><button type="button" class="btn" id="cableMeterDirectionDown" data-direction="down" aria-label="На зменшення" aria-pressed="false">↓</button></div></div>
    <div class="field" id="cableMeterPlanWrap" style="min-width:0"><label for="cableMeterPlan">Довжина, м</label><div class="cable-meter-voice-input"><input id="cableMeterPlan" type="text" inputmode="decimal" autocomplete="off" placeholder="400"><button type="button" class="btn cable-meter-field-mic" data-cable-voice-field="cableMeterPlan" aria-label="Диктувати: Потрібна довжина" title="Диктувати: Потрібна довжина" aria-pressed="false">🎙</button></div></div></div>
    <div id="cableMeterVoiceStatus" class="ticket-voice-hint cable-meter-voice-status" role="status" aria-live="polite">Натисніть 🎙 біля поля та назвіть число.</div>
    <div id="cableVoiceReview" class="cable-meter-block hidden"><strong id="cableVoiceCandidate"></strong><div class="cable-history-actions"><button class="btn btn-accent" type="button" id="cableVoiceConfirm">Підтвердити</button><button class="btn" type="button" id="cableVoiceReject">Відхилити</button></div></div>
    <div id="cableMeterResult" class="card" role="status" style="margin:4px 0 10px;text-align:center;line-height:1.45"></div>
    <div id="cableMeterProgress" class="hidden"><button class="btn btn-block" type="button" id="cableMeterProgressToggle" aria-expanded="false" aria-controls="cableMeterProgressFields">Скільки залишилось?</button><div id="cableMeterProgressFields" class="hidden" style="margin-top:8px"></div><button type="button" class="btn btn-block" id="cableMeterVoiceStart" style="margin-top:8px">🎙 Стежити за залишком</button></div>

    </section>
    <section class="cable-meter-block"><h4>Дані кабелю</h4>
    <div class="cable-meter-data-grid">
      <div class="field"><label for="cableMeterKind">Тип кабелю</label><select id="cableMeterKind"><option value="">Не вказано</option>${kinds.map(k=>'<option value="'+escapeHtml(k)+'"'+(k==='Оптика'?' selected':'')+'>'+escapeHtml(k)+'</option>').join('')}</select></div>
      <div class="field"><label for="cableMeterFibers">Волокон, шт.</label><select id="cableMeterFibers"><option value="">Не вказано</option><option value="1" selected>1 волокно</option><option value="2">2 волокна</option><option value="4">4 волокна</option><option value="8">8 волокон</option><option value="12">12 волокон</option><option value="other">Інше</option></select></div>
    </div><div class="field hidden" id="cableMeterFiberOtherWrap"><label for="cableMeterFiberOther">Вкажіть кількість волокон</label><input id="cableMeterFiberOther" type="text" inputmode="numeric" autocomplete="off" maxlength="4" placeholder="Наприклад, 24"></div><div id="cableMeterFiberHint" class="ticket-voice-hint hidden" role="status">Вкажіть ціле число від 1 до 9999.</div>
    <div id="cableMeterBillingWrap" class="hidden">
      <div class="field"><label for="cableMeterBilling">Які метри оплачуються?</label><select id="cableMeterBilling">
        <option value="none">Лише облік · 0 платних метрів</option>
        <option value="all">Усі фактичні метри</option>
        <option value="freeLimit">Тільки понад безкоштовний ліміт</option>
        <option value="manual">Вказати платні метри вручну</option>
      </select></div>
      <div class="field hidden" id="cableMeterBillingAmountWrap"><label id="cableMeterBillingLabel" for="cableMeterBillingAmount">Безкоштовні метри</label><input id="cableMeterBillingAmount" type="text" inputmode="decimal" autocomplete="off" placeholder="Наприклад, 50"></div>
      <div class="field hidden" id="cableMeterBillingStrategyWrap"><label for="cableMeterBillingStrategy">Оплата в заявці</label><select id="cableMeterBillingStrategy"><option value="measured">Тільки платні метри з усіх замірів</option><option value="append">Додати до наявних платних метрів</option></select></div>
      <div id="cableMeterBillingResult" class="ticket-voice-hint" role="status"></div>
    </div>
    </section>
    <section class="cable-meter-block"><h4>Збереження</h4>
    <button type="button" class="btn btn-accent btn-block" id="cableMeterAttach" disabled>${fromEditor?'Додати до заявки':'Обрати заявку'}</button>
    ${!fromEditor?'<button type="button" class="btn btn-block" id="cableMeterSaveHistory" disabled>Зберегти в історію без заявки</button>':''}
    </section></section>
    ${!fromEditor?`
      <section id="cableMeterPick" class="cable-meter-block hidden"><h4>Прив’язка до заявки</h4><button type="button" id="cableMeterPickBack" class="btn btn-block">Повернутися до розрахунку</button><label for="cableMeterTicketQuery">Пошук заявки за адресою</label><input id="cableMeterTicketQuery" type="search" autocomplete="off"><div id="cableMeterTicketChoices"></div></section>
      <section id="cableMeterHistoryScreen" class="hidden">
      <section id="cableMeterPendingList" class="cable-meter-block hidden"></section>
      <section class="cable-meter-block"><h4>Історія замірів</h4>
        <div class="field cable-history-search"><label for="cableMeterHistoryQuery">Пошук адреси, дати, мітки або кабелю</label><input id="cableMeterHistoryQuery" type="search" autocomplete="off" placeholder="Наприклад, Центральна 83"></div>
        <div class="cable-meter-data-grid cable-history-filters"><div class="field"><label for="cableMeterHistorySort">Сортування</label><select id="cableMeterHistorySort"><option value="newest">Найновіші</option><option value="oldest">Найстаріші</option><option value="address">За адресою</option><option value="fibers">За волокнами</option><option value="meters">За метражем</option></select></div><div class="field"><label for="cableMeterHistoryFiberFilter">Волокон</label><select id="cableMeterHistoryFiberFilter"><option value="">Усі</option><option value="unknown">Не вказано</option></select></div></div>
        <div id="cableMeterHistoryCount" role="status"></div>
        <div class="cable-history-actions cable-history-main-actions">
          <button type="button" class="btn" id="cableMeterHistoryAll">Вибрати всі знайдені</button><button type="button" class="btn" id="cableMeterHistoryNone">Скинути</button>
          <button type="button" class="btn btn-accent" id="cableMeterHistoryShare" disabled>Поділитися</button><button type="button" class="btn" id="cableMeterHistoryCopy" disabled>Копіювати</button>
          <button type="button" class="btn" id="cableHistoryBind" disabled>Прив’язати до заявки</button><button type="button" class="btn btn-danger" id="cableHistoryDelete" disabled>Видалити</button>
        </div>
        <details class="hidden" id="cableMeterHistoryPreviewWrap"><summary>Попередній перегляд тексту</summary><textarea id="cableMeterHistoryPreview" readonly rows="4" aria-label="Текст вибраних замірів"></textarea></details>
      </section>
      <section class="cable-meter-block"><div id="cableMeterHistory"></div>
        <div class="cable-history-pages"><button type="button" class="btn btn-sm" id="cableMeterHistoryPrev">Назад</button><span id="cableMeterHistoryPage"></span><button type="button" class="btn btn-sm" id="cableMeterHistoryMore">Далі</button></div>
      </section></section>`:''}
  `,{onOpen:body=>{
    const $=id=>body.querySelector('#'+id);
    let result=null,billing=null,progressOpen=false,voice=null,measurement=null,meterMode='actual';
    if(pending){
      $('cableMeterStart').value=String(pending.start);$('cableMeterKind').value=pending.kind;
      const savedFibers=String(pending.fiberCount??'');
      if(['','1','2','4','8','12'].includes(savedFibers))$('cableMeterFibers').value=savedFibers;
      else {$('cableMeterFibers').value='other';$('cableMeterFiberOther').value=savedFibers;}
    }
    const canSavePending=()=>meterMode==='actual'&&result.ok&&result.end===null&&!Number.isNaN(fibers());

    const fibers=()=>{const value=$('cableMeterFibers').value;return value==='other'?(MTCableMeter.fiberCount($('cableMeterFiberOther').value)??NaN):MTCableMeter.fiberCount(value);};
    const signature=()=>JSON.stringify([result.start,result.end,result.direction,$('cableMeterKind').value,fibers()]);
    const currentMeasurement=()=>{const sig=signature();if(measurement?.sig!==sig)measurement={sig,id:MTSyncEngineRuntime.uuid(),recordedAt:new Date().toISOString()};return measurement;};
    const update=()=>{
      const planning=meterMode==='plan';
      for(const [id,active] of [['cableMeterModeActual',!planning],['cableMeterModePlan',planning]]){$(id).classList.toggle('btn-accent',active);$(id).setAttribute('aria-pressed',String(active));}
      $('cableMeterFiberOtherWrap').classList.toggle('hidden',$('cableMeterFibers').value!=='other');
      $('cableMeterPlanFields').classList.toggle('hidden',!planning);
      $('cableMeterVoiceStart').classList.toggle('hidden',!planning);
      $('cableMeterMarks').classList.toggle('cable-meter-plan-layout',planning);
      const endParent=planning?$('cableMeterProgressFields'):$('cableMeterMarks');
      const planParent=planning?$('cableMeterMarks'):$('cableMeterPlanFields');
      if($('cableMeterEndWrap').parentElement!==endParent)endParent.append($('cableMeterEndWrap'));
      if($('cableMeterDirectionWrap').parentElement!==planParent)planParent.append($('cableMeterDirectionWrap'));
      if($('cableMeterPlanWrap').parentElement!==planParent)planParent.append($('cableMeterPlanWrap'));
      const up=$('cableMeterDirection').value==='up';
      for(const [id,active] of [['cableMeterDirectionUp',up],['cableMeterDirectionDown',!up]]){$(id).classList.toggle('btn-accent',active);$(id).setAttribute('aria-pressed',String(active));}
      $('cableMeterProgress').classList.toggle('hidden',!planning);
      $('cableMeterProgressFields').classList.toggle('hidden',!progressOpen);
      $('cableMeterProgressToggle').setAttribute('aria-expanded',String(progressOpen));
      $('cableMeterProgressToggle').textContent=progressOpen?'Приховати контроль залишку':'Скільки залишилось?';
      $('cableMeterEndLabel').textContent=planning?'Поточна або фактична кінцева мітка, м':'Кінцева, м';
      $('cableMeterEndWrap').querySelector('[data-cable-voice-field]').setAttribute('aria-label',planning?'Диктувати: Поточна мітка':'Диктувати: Кінцева мітка');
      result=MTCableMeter.calculate({start:$('cableMeterStart').value,end:!planning||progressOpen?$('cableMeterEnd').value:'',direction:planning?$('cableMeterDirection').value:'auto',plan:planning?$('cableMeterPlan').value:''});
      const root=$('cableMeterResult');root.replaceChildren();
      const line=(label,value,primary=false)=>{const item=document.createElement('div');const strong=document.createElement('strong');strong.textContent=value;if(primary){strong.style.fontSize='1.65em';strong.style.display='block';}item.append(document.createTextNode(label),strong);root.append(item);};
      if(!result.ok)line('',({invalid:'Введіть невід’ємні числа (до 3 знаків після коми).',start:'Введіть початкову мітку.',direction:'Напрямок не відповідає введеним міткам.',negative:'Розрахована кінцева мітка менша за 0.'})[result.error]);
      else{
        if(result.target!==null)line('Потрібна кінцева мітка: ',MTCableMeter.format(result.target),true);
        if(result.plan!==null&&result.target===null)line('','Оберіть ↑ або ↓ для планування.');
        if(result.actual!==null){line('Розмотано: ',MTCableMeter.format(result.actual)+' м',!planning);line('Напрямок: ',result.direction==='up'?'Збільшення':result.direction==='down'?'Зменшення':'—');}
        if(result.remaining!==null)line(result.over>0?'Перевищено: ':'Залишилось: ',MTCableMeter.format(result.over||result.remaining)+' м');
        if(result.plan===null&&result.actual===null)line('',!planning?'Збережіть початкову мітку, кінцеву додайте після прокладання.':'Введіть потрібну довжину або кінцеву мітку.');
      }
      const actualValid=result.ok&&result.actual>0,mode=$('cableMeterBilling').value,kind=$('cableMeterKind').value;
      $('cableMeterBillingWrap').classList.toggle('hidden',!actualValid);
      $('cableMeterBillingAmountWrap').classList.toggle('hidden',!['freeLimit','manual'].includes(mode));
      $('cableMeterBillingLabel').textContent=mode==='freeLimit'?'Безкоштовний ліміт, м':'Платні метри, м';
      billing=actualValid?MTCableMeter.billing(result.actual,mode,$('cableMeterBillingAmount').value):null;
      const fiberValid=!Number.isNaN(fibers());$('cableMeterFiberHint').classList.toggle('hidden',fiberValid);
      const strategy=mode==='none'?'record':$('cableMeterBillingStrategy').value;
      $('cableMeterBillingStrategyWrap').classList.toggle('hidden',mode==='none');
      const valid=fiberValid&&!!billing?.ok&&(strategy==='record'||!!kind);
      const btn=$('cableMeterAttach');
      const partial=canSavePending();
      btn.disabled=fromEditor?(!valid&&!partial):(!valid||!!pending);
      if(!fromEditor){
        const save=$('cableMeterSaveHistory');
        const saved=actualValid&&measurement?.sig===signature()&&MTCableMeter.records({cableMeasurements:settings.cableMeterHistory}).some(r=>r.id===measurement.id);
        save.disabled=(!actualValid&&!partial)||!fiberValid||saved;
        save.textContent=partial?(pending?'Оновити початкову мітку':'Зберегти початкову мітку'):saved?'✓ Збережено в історії':pending?'Завершити замір':'Зберегти в історію без заявки';
        btn.classList.toggle('hidden',!!pending||partial);
        save.classList.toggle('btn-accent',partial||!!pending);
        $('cableMeterTabHistory').textContent='Історія'+(mtStandaloneCablePendingRows().length?' · '+mtStandaloneCablePendingRows().length:'');
      }
      btn.textContent=fromEditor&&partial?(pending?'Оновити початкову мітку':'Зберегти початкову мітку'):(fromEditor?(pending?'Завершити замір':'Додати до заявки'):'Обрати заявку')+(valid&&billing.paid>0?' · '+(strategy==='append'?'+':'')+MTCableMeter.format(billing.paid)+' платних м':'');
      let info=billing?.ok?'Фактично '+MTCableMeter.format(result.actual)+' м · до оплати '+MTCableMeter.format(billing.paid)+' м · без оплати '+MTCableMeter.format(billing.free)+' м':actualValid?'Вкажіть коректну кількість метрів.':'';
      if(billing?.ok&&strategy!=='record'&&!kind)info+=' · Оберіть тип кабелю.';
      if(fromEditor&&billing?.ok&&strategy!=='record'&&kind){
        const target=MTCableMeter.billingTarget(calcState,kind,billing.paid,strategy);
        if(target.ok)info+=' · У заявці: '+MTCableMeter.format(target.before)+' м → '+MTCableMeter.format(target.after)+' платних м.';
        else {info+=' · Оберіть наявний тип кабелю.';btn.disabled=true;}
      }
      $('cableMeterBillingResult').textContent=info;
    };
    const planState=end=>({start:$('cableMeterStart').value,end,plan:$('cableMeterPlan').value,direction:$('cableMeterDirection').value});
    voice=mtCableMeterVoice(body,{
      fieldLabel:field=>({cableMeterStart:'Початкова мітка',cableMeterEnd:meterMode==='plan'?'Поточна мітка':'Кінцева мітка',cableMeterPlan:'Потрібна довжина'})[field]||'',
      setField:(field,mark)=>{if(!['cableMeterStart','cableMeterEnd','cableMeterPlan'].includes(field)||!Number.isFinite(mark)||mark<0||$(field).disabled||(field==='cableMeterPlan'&&mark===0))return false;$(field).value=String(mark);update();return true;},
      planValid:()=>{const r=MTCableMeter.calculate(planState(''));return meterMode==='plan'&&r.ok&&r.target!==null;},
      command:(cmd,lang)=>{
        if(cmd.type==='mark'){
          const next=MTCableMeter.calculate(planState(String(cmd.mark)));
          if(!next.ok)return lang==='ru-RU'?'Метка '+cmd.mark+' не соответствует направлению. Повтори.':'Мітка '+cmd.mark+' не відповідає напрямку. Повтори.';
          progressOpen=true;$('cableMeterEnd').value=String(cmd.mark);update();
          return MTCableMeter.voiceReply(next,lang);
        }
        return MTCableMeter.voiceReply(MTCableMeter.calculate(planState(progressOpen?$('cableMeterEnd').value:'')),lang,cmd.type);
      }
    });
    for(const id of ['cableMeterDirectionUp','cableMeterDirectionDown'])$(id).onclick=()=>{voice.stopIfRunning();$('cableMeterDirection').value=$(id).dataset.direction;update();};
    $('cableMeterProgressToggle').onclick=()=>{voice.stopIfRunning();progressOpen=!progressOpen;update();};
    const switchMeterMode=next=>{if(meterMode===next)return;voice.stopIfRunning();meterMode=next;progressOpen=false;update();};
    $('cableMeterModeActual').onclick=()=>switchMeterMode('actual');$('cableMeterModePlan').onclick=()=>switchMeterMode('plan');
    $('cableMeterFibers').addEventListener('change',()=>{update();if($('cableMeterFibers').value==='other')$('cableMeterFiberOther').focus();});
    for(const key of ['cableMeterStart','cableMeterPlan','cableMeterEnd'])$(key).addEventListener('input',()=>voice.stopIfRunning());
    for(const id of ['cableMeterStart','cableMeterEnd','cableMeterPlan','cableMeterDirection','cableMeterBilling','cableMeterBillingAmount','cableMeterBillingStrategy','cableMeterKind','cableMeterFibers','cableMeterFiberOther']){
      $(id).addEventListener('input',update);$(id).addEventListener('change',update);
    }
    let selectedRow=null,historyBindIds=null;
    function attachFreeBatch(target,ids){
      voice.stopIfRunning();
      if(globalThis.MTSingleWriterLock?.canWrite?.()===false){showToast('Редагування в іншій вкладці.');return;}
      if(target&&tickets.filter(t=>String(t.id)===String(target.id)).length!==1){showToast('Не вдалося однозначно знайти заявку.');return;}
      syncFormToState();
      const switching=!!target&&String(editingTicketId)!==String(target.id);
      if(switching&&formTouchedByUser&&hasUnsavedChanges()){showToast('Спочатку збережіть поточну чернетку.');return;}
      const state=switching?target:calcState;
      if(!mtCableEditorEligible(state)){showToast('Оберіть заявку «Підключення» або «Ремонт».');return;}
      const next=MTCableMeter.prepareFreeBatch(state,mtFreeCableRows(),ids);
      if(!next){showToast('Замір уже використано або досягнуто максимуму 50 замірів.');return;}
      if(switching)loadTicketIntoForm(target);
      calcState.cableMeasurements=next;
      formTouchedByUser=true;mtRenderCableMeasurements();saveDraftToLocalStorage();
      closeModal();switchTab('calculator');
      document.getElementById('ticketCableMeterBtn')?.closest('details')?.setAttribute('open','');
      requestAnimationFrame(()=>document.getElementById('ticketCableMeterBtn')?.scrollIntoView({block:'center'}));
      showToast('Замірів додано: '+ids.length+'. Оплата не змінена. Збережіть заявку.');
    }
    function loadHistoryRow(r){
      voice.stopIfRunning();selectedRow=r;
      meterMode='actual';progressOpen=false;
      $('cableMeterStart').value=r?.start??'';
      $('cableMeterEnd').value=r?.end??'';
      $('cableMeterBilling').value='none';
      const kind=$('cableMeterKind');
      if(r){if(!Array.from(kind.options).some(o=>o.value===r.kind))kind.add(new Option(r.kind,r.kind));kind.value=r.kind;}
      const f=String(r?.fiberCount??'');
      $('cableMeterFibers').value=['','1','2','4','8','12'].includes(f)?f:'other';$('cableMeterFiberOther').value=f;
      for(const id of ['Start','End','Kind','Fibers','FiberOther','ModePlan'])$('cableMeter'+id).disabled=!!r;
      for(const mic of body.querySelectorAll('[data-cable-voice-field]'))mic.disabled=!!r;
      update();measurement=r?{id:r.id,recordedAt:r.recordedAt,sig:signature()}:null;
    }
    const history=$('cableFromHistory');
    if(history){
      let page=0,chosen=new Set();const size=8;
      const getRows=()=>mtFreeCableRows().sort((a,b)=>(Date.parse(b.recordedAt)||0)-(Date.parse(a.recordedAt)||0));
      const selectStatus=()=>{
        $('cableFreeCount').textContent='Вибрано: '+chosen.size;
        $('cableFreeAdd').disabled=!chosen.size;
        $('cableFreeCalc').disabled=chosen.size!==1;
      };
      function renderFree(){
        const q=$('cableFreeQuery').value.trim().toLocaleLowerCase('uk');
        const all=getRows(),valid=new Set(all.map(r=>r.id));
        for(const id of chosen)if(!valid.has(id))chosen.delete(id);
        const rows=all.filter(r=>!q||[MTCableMeter.historyDate(r),MTCableMeter.description(r)].join(' ').toLocaleLowerCase('uk').includes(q));
        const pages=Math.max(1,Math.ceil(rows.length/size));page=Math.min(page,pages-1);
        const root=$('cableFreeRows');root.replaceChildren();
        for(const r of rows.slice(page*size,(page+1)*size)){
          const card=document.createElement('label');card.className='card cable-history-row';
          const box=document.createElement('input');box.type='checkbox';box.checked=chosen.has(r.id);box.dataset.freeCableId=r.id;
          const info=document.createElement('span'),title=document.createElement('strong'),desc=document.createElement('span');
          title.textContent=MTCableMeter.format(r.start)+' → '+MTCableMeter.format(r.end)+' · '+MTCableMeter.format(r.meters)+' м';
          desc.textContent=[r.kind,r.fiberCount?String(r.fiberCount)+' вол.':'',MTCableMeter.historyDate(r)].filter(Boolean).join(' · ');
          info.append(title,desc);card.append(box,info);root.append(card);
          box.onchange=()=>{box.checked?chosen.add(r.id):chosen.delete(r.id);selectStatus();};
        }
        if(!rows.length)root.textContent='Немає вільних замірів.';
        $('cableFreePage').textContent=(page+1)+' / '+pages;$('cableFreePager').classList.toggle('hidden',pages===1);
        $('cableFreePrev').disabled=page===0;$('cableFreeNext').disabled=page+1>=pages;selectStatus();
      }
      function toggle(open){history.setAttribute('aria-expanded',String(open));$('cableFreePanel').classList.toggle('hidden',!open);if(open){clear.classList.toggle('hidden',!selectedRow);renderFree();}}
      history.onclick=()=>toggle(history.getAttribute('aria-expanded')!=='true');
      $('cableFreeQuery').oninput=()=>{page=0;renderFree();};
      $('cableFreePrev').onclick=()=>{page--;renderFree();};$('cableFreeNext').onclick=()=>{page++;renderFree();};
      $('cableFreeAdd').onclick=()=>attachFreeBatch(null,[...chosen]);
      $('cableFreeCalc').onclick=()=>{const row=getRows().find(r=>chosen.has(r.id));if(!row||chosen.size!==1)return;loadHistoryRow(row);history.textContent='З історії · '+MTCableMeter.format(row.meters)+' м';toggle(false);};
      // A separate measurement can still be entered by opening the picker again and clearing its selection.
      const clear=document.createElement('button');clear.type='button';clear.className='btn btn-sm btn-block hidden';clear.textContent='Новий замір';
      clear.onclick=()=>{chosen.clear();loadHistoryRow(null);history.textContent='З історії кабелю';toggle(false);};
      $('cableFreePanel').append(clear);
    }
    function attach(target){
      if(historyBindIds){attachFreeBatch(target,historyBindIds);return;}
      if(selectedRow&&(!mtFreeCableRows().some(r=>r.id===selectedRow.id)||measurement?.sig!==signature())){
        showToast('Замір уже використано або змінено.');return;
      }
      update();if($('cableMeterAttach').disabled)return;
      if(canSavePending()){
        const id=pending?.id||MTSyncEngineRuntime.uuid();
        if(!MTCableMeter.savePending(calcState,{id,start:result.start,kind:$('cableMeterKind').value,fiberCount:fibers(),recordedAt:pending?.recordedAt||new Date().toISOString()})){showToast('Не вдалося зберегти мітку. Максимум 50 замірів.');return;}
        formTouchedByUser=true;mtRenderCableMeasurements();saveDraftToLocalStorage();
        closeModal();switchTab('calculator');document.getElementById('ticketCableMeterBtn')?.closest('details')?.setAttribute('open','');requestAnimationFrame(()=>document.getElementById('ticketCableMeterBtn')?.scrollIntoView({block:'center'}));
        showToast('Початкову мітку додано. Збережіть заявку й поверніться після прокладання.');return;
      }
      if(!result.ok||!(result.actual>0)||!billing?.ok)return;const measured={...result},kind=$('cableMeterKind').value,paid=billing.paid,strategy=$('cableMeterBilling').value==='none'?'record':$('cableMeterBillingStrategy').value;
      const m=currentMeasurement();
      if(target){
        if(tickets.filter(t=>String(t.id)===String(target.id)).length!==1){showToast('Не вдалося однозначно знайти заявку.');return;}
        if(pending&&String(editingTicketId)!==String(target.id)){showToast('Завершіть замір у початковій заявці.');return;}
        // Validate against the same expanded catalog the editor will use.
        const targetState=String(editingTicketId)===String(target.id)?calcState:{...target,cables:mtEditorCableRows(target)};
        if(!mtCableEditorEligible(targetState)){showToast('Оберіть заявку «Підключення» або «Ремонт».');return;}
        if(strategy!=='record'&&ticketUsesRawEditor(targetState)){showToast('У відновленій сирій заявці можна зберегти мітки без зміни суми.');return;}
        if(MTCableMeter.records(targetState).some(r=>r.id===m.id)){showToast('Цей замір уже додано до заявки.');return;}
        if(MTCableMeter.records(targetState).length+MTCableMeter.pendingRecords(targetState).filter(r=>!pending||pending.id!==r.id).length>=MTCableMeter.MAX){showToast('Максимум 50 замірів.');return;}
        if(strategy!=='record'&&!MTCableMeter.billingTarget(targetState,kind,paid,strategy).ok){showToast('Оберіть наявний тип кабелю для платних метрів.');return;}
        if(formTouchedByUser){syncFormToState();if(hasUnsavedChanges()&&String(editingTicketId)!==String(target.id)){showToast('Спочатку збережіть поточну чернетку або додайте замір до неї.');return;}}
        if(String(editingTicketId)!==String(target.id))loadTicketIntoForm(target);
      }else if(!fromEditor)syncFormToState();
      if(mtCableAddToEditor(measured,kind,paid,pending?.id||m.id,pending?.recordedAt||m.recordedAt,fibers(),strategy,pending?.id||null)){closeModal();switchTab('calculator');requestAnimationFrame(()=>document.getElementById('ticketCableMeterBtn')?.scrollIntoView({block:'center'}));}
    }
    $('cableMeterAttach').onclick=()=>{if(voice.hasPending()){showToast('Спочатку підтвердьте або відхиліть почуту мітку.');return;}voice.stopIfRunning();if(fromEditor){attach(null);return;}$('cableMeterPickBack').textContent='Повернутися до розрахунку';showCableScreen('pick');renderChoices();$('cableMeterTicketQuery').focus();};
    const address=t=>[t.city,t.address||[t.street,t.house,t.apartment?'кв. '+t.apartment:''].filter(Boolean).join(' ')].filter(Boolean).join(', ');
    const choose=(root,label,fn)=>{const button=document.createElement('button');button.type='button';button.className='btn btn-block';button.style.marginTop='6px';button.textContent=label;button.onclick=fn;root.append(button);};
    function renderChoices(){
      const root=$('cableMeterTicketChoices');if(!root)return;root.replaceChildren();
      if(mtCableEditorEligible(calcState)&&(editingTicketId!=null||calcState.city||calcState.address||calcState.street||formTouchedByUser))
        choose(root,'＋ До поточної заявки / чернетки',()=>attach(null));
      const q=$('cableMeterTicketQuery').value.trim().toLocaleLowerCase('uk');
      const matches=tickets.filter(t=>mtCableEditorEligible(t)&&address(t)&&(!q||address(t).toLocaleLowerCase('uk').includes(q))).slice().sort((a,b)=>ticketSortKey(b)-ticketSortKey(a) || String(b.id).localeCompare(String(a.id))).slice(0,40);
      for(const t of matches)choose(root,address(t)+' · '+t.date+' '+t.time,()=>attach(t));
      if(!matches.length){const empty=document.createElement('div');empty.textContent='Немає заявок за цією адресою.';root.append(empty);}
    }
    let selected=new Set(),historyPage=0,visibleRows=[],historyCache=null;const pageSize=8;
    function historyIndex(){
      if(!historyCache){const free=new Set(mtFreeCableRows().map(r=>r.id));historyCache=MTCableMeter.historyRows(settings.cableMeterHistory,tickets,address).map(row=>({...row,attachable:!row.linked&&free.has(row.id),searchText:[row.address,MTCableMeter.historyDate(row),MTCableMeter.description(row)].join(' ').toLocaleLowerCase('uk')}));}
      return historyCache;
    }
    function showCableScreen(screen){
      voice.stopIfRunning();
      $('cableMeterCalcScreen').classList.toggle('hidden',screen!=='calc');
      $('cableMeterHistoryScreen').classList.toggle('hidden',screen!=='history');
      $('cableMeterPick').classList.toggle('hidden',screen!=='pick');
      for(const [id,active] of [['cableMeterTabCalc',screen!=='history'],['cableMeterTabHistory',screen==='history']]){
        $(id).classList.toggle('btn-accent',active);$(id).setAttribute('aria-pressed',String(active));
      }
      body.scrollTop=0;
      if(screen==='history'){historyCache=null;renderHistory();}
    }
    function refreshHistorySelection(){
      const selectedRows=visibleRows.filter(row=>selected.has(row.key));
      $('cableMeterHistoryCount').textContent='Записів: '+visibleRows.length+' · Вибрано: '+selectedRows.length;
      $('cableMeterHistoryShare').disabled=$('cableMeterHistoryCopy').disabled=!selectedRows.length;
      $('cableHistoryBind').disabled=!selectedRows.length||selectedRows.some(r=>!r.attachable);
      $('cableHistoryDelete').disabled=deletingHistory||!selectedRows.length;
      const preview=$('cableMeterHistoryPreview');preview.value=selectedRows.length?MTCableMeter.historyText(selectedRows):'';
      $('cableMeterHistoryPreviewWrap').classList.toggle('hidden',!selectedRows.length);
      for(const checkbox of $('cableMeterHistory').querySelectorAll('input[type=checkbox]'))checkbox.checked=selected.has(checkbox.dataset.historyKey);
    }
    function renderHistory(){
      const root=$('cableMeterHistory');if(!root)return;root.replaceChildren();
      const q=$('cableMeterHistoryQuery').value.trim().toLocaleLowerCase('uk');
      const all=historyIndex();
      const pendingList=$('cableMeterPendingList'),pendingRows=mtStandaloneCablePendingRows().slice().reverse();
      pendingList.replaceChildren();pendingList.classList.toggle('hidden',!pendingRows.length);
      if(pendingRows.length){
        const heading=document.createElement('h4');heading.textContent='Незавершені заміри · '+pendingRows.length;pendingList.append(heading);
        for(const row of pendingRows){
          const card=document.createElement('div');card.className='cable-meter-pending';card.dataset.freePendingId=row.id;
          const caption=document.createElement('strong');caption.textContent=MTCableMeter.format(row.start)+' м → …';
          const desc=document.createElement('div');desc.textContent=[row.kind,row.fiberCount?row.fiberCount+' вол.':'',MTCableMeter.historyDate(row)].filter(Boolean).join(' · ');
          const actions=document.createElement('div');actions.className='cable-meter-pending-actions';
          const resume=document.createElement('button');resume.type='button';resume.className='btn btn-sm';resume.textContent='Продовжити';resume.onclick=()=>{voice.dispose();mtOpenCableMeter(false,row.id);};
          const remove=document.createElement('button');remove.type='button';remove.className='btn btn-sm';remove.textContent='Видалити';remove.onclick=async()=>{
            voice.dispose();
            if(!await openConfirmModal({title:'Видалити початкову мітку?',message:'Незавершений замір буде видалено. Оплата не зміниться.',confirmLabel:'Видалити'})){mtOpenCableMeter(false,null,true);return;}
            const old=settings.cableMeterPendingHistory;
            settings.cableMeterPendingHistory=mtStandaloneCablePendingRows().filter(r=>r.id!==row.id);
            try{if(saveSettings()===false)throw Error('storage');}
            catch{settings.cableMeterPendingHistory=old;showToast('Не вдалося видалити мітку. Повторіть.');}
            mtOpenCableMeter(false,null,true);
          };
          actions.append(resume,remove);card.append(caption,desc,actions);pendingList.append(card);
        }
      }
      const filter=$('cableMeterHistoryFiberFilter'),previous=filter.value;
      const presets=[1,2,4,8,12],counts=[...new Set([...presets,...all.map(r=>r.fiberCount).filter(Number.isInteger)])].sort((a,b)=>a-b);
      filter.replaceChildren(new Option('Усі',''));
      for(const n of counts)filter.append(new Option(String(n),String(n)));
      filter.append(new Option('Інше','other'),new Option('Не вказано','unknown'));
      if(Array.from(filter.options).some(o=>o.value===previous))filter.value=previous;
      visibleRows=all.filter(row=>(!q||row.searchText.includes(q))&&(!filter.value||(filter.value==='unknown'?!Number.isInteger(row.fiberCount):filter.value==='other'?Number.isInteger(row.fiberCount)&&!presets.includes(row.fiberCount):String(row.fiberCount)===filter.value)));
      const sort=$('cableMeterHistorySort').value;
      if(sort==='oldest')visibleRows.reverse();
      else if(sort==='address')visibleRows.sort((a,b)=>a.address.localeCompare(b.address,'uk'));
      else if(sort==='fibers')visibleRows.sort((a,b)=>(a.fiberCount??Infinity)-(b.fiberCount??Infinity));
      else if(sort==='meters')visibleRows.sort((a,b)=>b.meters-a.meters);
      const pages=Math.max(1,Math.ceil(visibleRows.length/pageSize));historyPage=Math.min(historyPage,pages-1);
      for(const row of visibleRows.slice(historyPage*pageSize,(historyPage+1)*pageSize)){
        const card=document.createElement('label');card.className='card cable-history-row';
        const checkbox=document.createElement('input');checkbox.type='checkbox';checkbox.dataset.historyKey=row.key;
        const info=document.createElement('span'),title=document.createElement('strong'),desc=document.createElement('span');
        title.textContent=row.address+' · '+MTCableMeter.historyDate(row);desc.textContent=MTCableMeter.description(row);info.append(title,desc);card.append(checkbox,info);root.append(card);
        checkbox.onchange=()=>{checkbox.checked?selected.add(row.key):selected.delete(row.key);refreshHistorySelection();};
      }
      if(!visibleRows.length)root.textContent=all.length?'За вибраними фільтрами замірів немає.':'Збережених замірів поки немає.';
      $('cableMeterHistoryPrev').disabled=historyPage===0;$('cableMeterHistoryMore').disabled=historyPage+1>=pages;$('cableMeterHistoryPage').textContent=(historyPage+1)+' / '+pages;
      refreshHistorySelection();
    }
    // Delete the exact selected measurements, not a ticket or its paid cable rows.
    // A linked standalone source must also be removed; otherwise it would
    // immediately reappear as a free measurement when the ticket is updated.
    let deletingHistory=false;
    async function deleteHistory(){
      if(deletingHistory)return;
      const chosen=visibleRows.filter(row=>selected.has(row.key));
      if(!chosen.length)return;
      deletingHistory=true;
      $('cableHistoryDelete').disabled=true;
      try{
      const ids=new Set(chosen.map(row=>row.id));
      const ticketIds=new Set(chosen.filter(row=>row.linked).map(row=>JSON.parse(row.key)[1]));
      const blocked='Спочатку збережіть або закрийте чернетку цієї заявки.';
      const touchesDraft=draft=>!!draft?.state&&(ticketIds.has(String(draft.editingTicketId))||
        [...MTCableMeter.records(draft.state),...MTCableMeter.pendingRecords(draft.state)].some(row=>ids.has(row.id)));
      async function checkDrafts(){
        if(touchesDraft({state:calcState,editingTicketId}))return false;
        const storedTools=JSON.parse(localStorage.getItem(MT_TOOLS_DRAFT_KEY)||'null');
        return !touchesDraft(toolsCalculatorDraft)&&!touchesDraft(storedTools)&&!touchesDraft(await readTicketDraft());
      }
      function validate(){
        const current=MTCableMeter.historyRows(settings.cableMeterHistory,tickets,address);
        if(ids.size!==chosen.length)return false;
        for(const row of chosen){
          const matches=current.filter(r=>r.key===row.key);
          if(matches.length!==1||JSON.stringify(matches[0])!==JSON.stringify(
            Object.fromEntries(Object.entries(row).filter(([key])=>key!=='attachable'&&key!=='searchText'))))return false;
          const owners=tickets.filter(t=>MTCableMeter.records(t).some(r=>r.id===row.id));
          if(row.linked){
            const id=JSON.parse(row.key)[1];
            if(owners.length!==1||String(owners[0].id)!==id||
              tickets.filter(t=>String(t.id)===id).length!==1||
              owners[0].cableMeasurements.filter(r=>r?.id===row.id).length!==1)return false;
          }else if(owners.length||!mtFreeCableRows().some(r=>r.id===row.id))return false;
          if(tickets.some(t=>MTCableMeter.pendingRecords(t).some(r=>r.id===row.id))||deletedTickets.some(t=>[...MTCableMeter.records(t),...MTCableMeter.pendingRecords(t)].some(r=>r.id===row.id)))return false;
        }
        return true;
      }
      try{if(!await checkDrafts()){showToast(blocked);return;}}catch(_){showToast('Не вдалося перевірити чернетку. Замір не видалено.');return;}
      if(!validate()){showToast('Замір змінено або належить іншій заявці. Оновіть історію.');return;}
      voice.dispose();
      const linked=chosen.filter(r=>r.linked).length;
      const confirmed=await openConfirmModal({title:'Видалити заміри кабелю?',message:
        'Вибрано: '+chosen.length+'. '+(linked?'Із відповідних заявок також зникнуть мітки ('+linked+'). ':'')+
        'Самі заявки, платні метри та суми не зміняться.',confirmLabel:'Видалити',danger:true});
      if(!confirmed){mtOpenCableMeter(false,null,true);return;}
      let notice='';
      try{
        if(!await checkDrafts())throw Error('DRAFT');
        if(!validate()||globalThis.MTSingleWriterLock?.warn()===false)throw Error('STALE');
        const previous=settings.cableMeterHistory;
        const next=(Array.isArray(previous)?previous:[]).filter(row=>!ids.has(row?.id));
        const sourceChanged=next.length!==(previous||[]).length;
        // Persist source removal first: interruption cannot resurrect the
        // standalone source after successful removal from the linked ticket.
        if(sourceChanged){
          settings.cableMeterHistory=next;
          try{if(saveSettings()===false)throw Error('STORAGE');}
          catch(err){settings.cableMeterHistory=previous;throw err;}
        }
        const changed=tickets.filter(t=>ticketIds.has(String(t.id)));
        const before=changed.map(t=>({t,rows:t.cableMeasurements}));
        for(const t of changed)t.cableMeasurements=t.cableMeasurements.filter(row=>!chosen.some(r=>r.linked&&JSON.parse(r.key)[1]===String(t.id)&&r.id===row?.id));
        const delivery={ids:changed.map(t=>t.id)};
        if(changed.length&&!await saveTickets(undefined,delivery)){
          // The ticket write may have made a journal entry. Restore the
          // original rows through the same durable path; do not claim success.
          before.forEach(({t,rows})=>{t.cableMeasurements=rows;});
          const rolledBack=await saveTickets();
          if(rolledBack&&sourceChanged){
            settings.cableMeterHistory=previous;
            try{if(saveSettings()===false)throw Error('STORAGE');}
            catch(_){settings.cableMeterHistory=next;throw Error('ROLLBACK');}
          }
          throw Error(rolledBack?'STORAGE':'ROLLBACK');
        }
        // The deletion is committed. Independent failures cannot roll it back.
        if(changed.length){
          if(delivery.notice!==undefined)notice=delivery.notice?' '+delivery.notice:'';
          else for(const t of changed){
            try{if(await recordDispatcherTicketChange(t,'upsert'))notice=' Перевірте Таблицю Д.';}
            catch{notice=' Перевірте Таблицю Д.';}
          }
          try{renderTicketsScreen();}catch{notice+=' Оновіть список заявок.';}
        }
        try{mtOpenCableMeter(false,null,true);}catch{notice+=' Відкрийте історію знову.';}
        showToast('Замірів видалено: '+chosen.length+'.'+notice);return;
      }catch(err){
        mtOpenCableMeter(false,null,true);
        showToast(err.message==='DRAFT'?blocked:err.message==='STALE'?'Дані змінилися. Оновіть історію.':err.message==='ROLLBACK'?'Запис не підтверджено. Не закривайте застосунок, перевірте історію.':'Не вдалося зберегти видалення. Перевірте історію й повторіть.');
      }
      }finally{deletingHistory=false;if(body.isConnected)refreshHistorySelection();}
    }
    async function copyHistory(){
      const preview=$('cableMeterHistoryPreview');if(!preview.value)return;
      try{await navigator.clipboard.writeText(preview.value);showToast('Текст скопійовано.');}catch{$('cableMeterHistoryPreviewWrap').open=true;preview.focus();preview.select();showToast('Виділіть і скопіюйте текст.');}
    }
    if(!fromEditor){
      $('cableMeterSaveHistory').onclick=()=>{
        if(voice.hasPending()){showToast('Спочатку підтвердьте або відхиліть почуту мітку.');return;}voice.stopIfRunning();update();if($('cableMeterSaveHistory').disabled)return;
        const old=settings.cableMeterHistory,oldPending=settings.cableMeterPendingHistory;
        const list=MTCableMeter.records({cableMeasurements:old}),pendingRows=mtStandaloneCablePendingRows(),partial=canSavePending();
        if(pending&&!pendingRows.some(r=>r.id===pending.id)){showToast('Початкову мітку вже завершено або видалено.');return;}
        if(partial&&!pending&&pendingRows.length>=MTCableMeter.MAX){showToast('Максимум 50 незавершених замірів.');return;}
        if(!partial&&list.length>=MTCableMeter.HISTORY_MAX){showToast(pending?'Історія заповнена. Початкова мітка збережена.':'Історія заповнена. Збережіть замір у заявці.');return;}
        const m=pending||currentMeasurement();
        const row={id:m.id,start:result.start,kind:$('cableMeterKind').value,fiberCount:fibers(),recordedAt:m.recordedAt};
        if(partial){
          const next=MTCableMeter.pendingRecords({cablePendingMeasurements:[row]});
          if(next.length!==1)return;
          settings.cableMeterPendingHistory=pendingRows.filter(r=>r.id!==m.id).concat(next);
        }else{
          const normalized=MTCableMeter.records({cableMeasurements:[{...row,end:result.end,direction:result.direction,billableMeters:0}]});
          if(normalized.length!==1||list.some(r=>r.id===m.id))return;
          settings.cableMeterHistory=list.concat(normalized);
          if(pending)settings.cableMeterPendingHistory=pendingRows.filter(r=>r.id!==m.id);
        }
        try{if(saveSettings()===false)throw Error('storage');}catch{settings.cableMeterHistory=old;settings.cableMeterPendingHistory=oldPending;showToast('Не вдалося зберегти замір. Повторіть.');return;}
        if(partial||pending){voice.dispose();mtOpenCableMeter(false,null,true);showToast(partial?'Початкову мітку збережено.':'Замір завершено без заявки.');return;}
        historyCache=null;showToast('Замір збережено без заявки. Оплату не змінено.');update();
      };
      $('cableMeterTabCalc').onclick=()=>{historyBindIds=null;showCableScreen('calc');};
      $('cableMeterTabHistory').onclick=()=>{historyBindIds=null;showCableScreen('history');};
      $('cableMeterPickBack').onclick=()=>{const back=historyBindIds?'history':'calc';historyBindIds=null;showCableScreen(back);};
      $('cableHistoryBind').onclick=()=>{
        const rows=visibleRows.filter(r=>selected.has(r.key));if(!rows.length||rows.some(r=>!r.attachable))return;
        historyBindIds=rows.map(r=>r.id);$('cableMeterPickBack').textContent='Повернутися до історії';
        showCableScreen('pick');renderChoices();$('cableMeterTicketQuery').focus();
      };
      $('cableMeterTicketQuery').oninput=renderChoices;
      const resetFilter=()=>{selected.clear();historyPage=0;renderHistory();};
      $('cableMeterHistoryQuery').oninput=resetFilter;
      $('cableMeterHistoryFiberFilter').onchange=resetFilter;
      $('cableMeterHistorySort').onchange=()=>{historyPage=0;renderHistory();};
      $('cableMeterHistoryAll').onclick=()=>{selected=new Set(visibleRows.map(r=>r.key));refreshHistorySelection();};
      $('cableMeterHistoryNone').onclick=()=>{selected.clear();refreshHistorySelection();};
      $('cableMeterHistoryMore').onclick=()=>{historyPage++;renderHistory();};
      $('cableMeterHistoryPrev').onclick=()=>{historyPage=Math.max(0,historyPage-1);renderHistory();};
      $('cableMeterHistoryCopy').onclick=copyHistory;
      $('cableHistoryDelete').onclick=deleteHistory;
      $('cableMeterHistoryShare').onclick=async()=>{
        voice.stopIfRunning();const text=$('cableMeterHistoryPreview').value;if(!text)return;
        try{if(typeof navigator.share==='function'){await navigator.share({title:'Заміри кабелю',text});return;}}catch(e){if(e?.name==='AbortError')return;}
        await copyHistory();
      };
    }
    update();
    if(!fromEditor&&openHistory)showCableScreen('history');
  }});
}

;
// js/tools-network-points.js
/* Network point editor, details, photos and Telegram actions. Shared state stays in tools-domain.js. */
function toolsNetworkPointPhotoSignature(point){return JSON.stringify((point.photoKeys||[point.photoKey]).filter(Boolean));}
function toolsNetworkPointTelegramText(point){
  const address=MTToolsCore.networkPointAddress(point),location=`https://www.google.com/maps?q=${point.lat},${point.lng}`;
  const metadata={schema:'master-tracker-network-point-v1',id:String(point.id),networkPointType:point.type||'',city:point.city||'',street:point.street||'',house:point.house||'',note:point.note||'',lat:point.lat,lng:point.lng,createdAt:point.createdAt,updatedAt:point.updatedAt};
  return [`📡 ${point.name||point.type}`,address?`Адреса: ${address}`:'',point.note?`Примітка: ${point.note}`:'',`Дата: ${new Date(point.updatedAt).toLocaleString('uk-UA')}`,`Координати: ${point.lat}, ${point.lng}`,location,'NETWORK_POINT_JSON',JSON.stringify(metadata)].filter(Boolean).join('\n');
}
function toolsOpenNetworkPointEditor(id='',defaults={},options={}){
  const existing=toolsNetworkPoints.find(point=>point.id===id)||defaults||{};
  const isNew=!existing.id;
  const cities=[...new Set([...(settings.cities||[]),...tickets.map(ticket=>ticket.city)].filter(Boolean))].sort();
  const streets=[...new Set([...Object.values(settings.streets||{}).flat(),...tickets.map(ticket=>ticket.street)].filter(Boolean))].sort();
  let pointEditorDirty=false;const removedPhotos=new Set();
  const closePointEditor=()=>{if(pointEditorDirty&&!confirm('Повернутись назад? Незбережені дані об’єкта буде втрачено.'))return;document.getElementById('toolsScreenRoot')?.classList.remove('tools-map-editor-open');options.placement?.cancel?.();MTToolsMap.destroyPicker();closeModal();if(options.returnToLinking)toolsReturnToTicketLinking();else if(options.returnTo)options.returnTo();};
  openModal(existing.id?'Редагувати точку':existing.type==='Вузол'?'Новий вузол':'Нова точка мережі',`
    <div class="field"><label>Тип</label><select id="toolsPointType">${MTToolsCore.NETWORK_POINT_TYPES.map(type=>`<option ${type===(existing.type||'FOB')?'selected':''}>${escapeHtml(type)}</option>`).join('')}</select></div>
    <div class="field-row"><div class="field"><label>Місто</label><input id="toolsPointCity" name="mt-internal-point-city" autocomplete="off" autocorrect="off" spellcheck="false" list="toolsPointCities" value="${escapeHtml(existing.city||'')}"><datalist id="toolsPointCities">${cities.map(value=>`<option value="${escapeHtml(value)}">`).join('')}</datalist></div><div class="field"><label>Вулиця</label><input id="toolsPointStreet" name="mt-internal-point-street" autocomplete="off" autocorrect="off" spellcheck="false" list="toolsPointStreets" value="${escapeHtml(existing.street||'')}"><datalist id="toolsPointStreets">${streets.map(value=>`<option value="${escapeHtml(value)}">`).join('')}</datalist></div></div>
    <div class="field-row"><div class="field"><label>Будинок / орієнтир</label><input id="toolsPointHouse" name="mt-internal-point-location" autocomplete="off" autocorrect="off" spellcheck="false" value="${escapeHtml(existing.house||'')}"></div><div class="field"><label>Коротка позначка</label><input id="toolsPointLabel" name="mt-internal-point-label" autocomplete="off" value="${escapeHtml(existing.label||'')}"></div></div>
    <div class="field-row"><div class="field"><label>Широта</label><input id="toolsPointLat" inputmode="decimal" value="${existing.lat??''}" placeholder="Широта"></div><div class="field"><label>Довгота</label><input id="toolsPointLng" inputmode="decimal" value="${existing.lng??''}" placeholder="Довгота"></div></div>
    <div id="toolsPointCoordinatesHint" class="tools-point-coordinate-hint" role="status">Координати обов’язкові: введіть вручну, виберіть на карті або визначте поточне місце.</div>
    <div class="row wrap" style="margin:-2px 0 12px;"><button type="button" class="btn" id="toolsPointLocateBtn" style="flex:1;">◎ Поточне місце</button><button type="button" class="btn" id="toolsPointPickBtn" style="flex:1;">🗺 Вказати на карті</button></div>
    <div id="toolsPointPickerPanel" class="hidden tools-map-picker-panel"><div id="toolsPointPickerStatus" class="tools-map-status hidden" role="status"></div><div class="tools-point-map-help">Торкніться карти, щоб вибрати точку. Для прокручування форми проведіть за межами карти.</div><div class="row tools-point-map-actions"><button type="button" class="btn btn-accent" id="toolsPointUseMapBtn" style="flex:1;">Використати цю точку</button><button type="button" class="btn" id="toolsPointCancelMapBtn">Закрити карту</button></div><div id="toolsPointPickerMap" class="tools-map tools-map-picker" aria-label="Вибір координат точки"></div></div>
    <div class="field"><label>Примітка</label><textarea id="toolsPointNote">${escapeHtml(existing.note||'')}</textarea></div>
    ${isNew?'':`<div class="field"><label>Збережені фото</label><div id="toolsPointExistingPhotos" class="tools-point-existing-photos">${(existing.photoKeys||[existing.photoKey]).filter(Boolean).map((key,index)=>`<div class="tools-point-existing-photo" data-photo-key="${escapeHtml(key)}"><img class="tools-point-existing-photo-preview" data-photo-preview-key="${escapeHtml(key)}" alt="Фото ${index+1}"><span>Фото ${index+1}</span><button type="button" class="btn btn-sm btn-danger tools-point-photo-remove" data-photo-key="${escapeHtml(key)}">🗑 Видалити</button></div>`).join('')||'<span style="color:var(--text-faint);font-size:12px;">Фото немає</span>'}</div></div>`}
    <div class="field"><label>Фото (до 3)</label><input type="file" id="toolsPointPhoto" accept="image/*" multiple></div>
    <div class="tools-point-editor-footer row wrap"><button type="button" class="btn btn-accent" id="toolsPointSaveBtn" style="flex:1;">Зберегти</button><button type="button" class="btn" id="toolsPointCancelBtn" style="flex:1;">Скасувати</button></div>`,{overlayClass:options.placement?'tools-point-editor-overlay':'tools-point-editor-modal',onClose:closePointEditor,onBack:closePointEditor,onOpen:()=>{
      const latInput=document.getElementById('toolsPointLat'),lngInput=document.getElementById('toolsPointLng'),panel=document.getElementById('toolsPointPickerPanel');
      let mapPicker=null;
      const coordsHint=document.getElementById('toolsPointCoordinatesHint');
      const resetCoordsError=()=>{coordsHint.classList.remove('is-error');latInput.removeAttribute('aria-invalid');lngInput.removeAttribute('aria-invalid');coordsHint.textContent='Координати обов’язкові: введіть вручну, виберіть на карті або визначте поточне місце.';};
      latInput.addEventListener('input',resetCoordsError);lngInput.addEventListener('input',resetCoordsError);
      if(!options.placement&&typeof positionFieldSheet==='function')positionFieldSheet();
      const inputPoint=()=>MTToolsCore.parseCoordinates(`${latInput.value.replace(',','.')},${lngInput.value.replace(',','.')}`);
      const writePoint=point=>{latInput.value=Number(point.lat).toFixed(6);lngInput.value=Number(point.lng).toFixed(6);pointEditorDirty=true;resetCoordsError();};
      options.placement?.onChange?.(writePoint);
      document.getElementById('modalBody').addEventListener('input',()=>{pointEditorDirty=true;});
      document.getElementById('modalBody').addEventListener('change',()=>{pointEditorDirty=true;});
      document.querySelectorAll('[data-photo-preview-key]').forEach(async image=>{const data=await resolvePhotoAsync(image.dataset.photoPreviewKey,null);if(data)image.src=data;});
      document.querySelectorAll('.tools-point-photo-remove').forEach(button=>button.onclick=()=>{if(!confirm('Прибрати фото після збереження змін?'))return;removedPhotos.add(button.dataset.photoKey);pointEditorDirty=true;button.parentElement?.remove();});
      if(options.placement){document.getElementById('toolsScreenRoot')?.classList.add('tools-map-editor-open');setTimeout(()=>document.getElementById('toolsLeafletMap')?.scrollIntoView({block:'start'}),0);}
      document.getElementById('toolsPointCancelBtn').onclick=closePointEditor;
      const pickBtn=document.getElementById('toolsPointPickBtn');
      const closePicker=()=>{MTToolsMap.destroyPicker();mapPicker=null;panel.classList.add('hidden');pickBtn.textContent='🗺 Вказати на карті';};
      pickBtn.onclick=()=>{
        if(!panel.classList.contains('hidden')){closePicker();return;}
        panel.classList.remove('hidden');pickBtn.textContent='✕ Закрити карту';
        mapPicker=MTToolsMap.mountPicker(document.getElementById('toolsPointPickerMap'),{initial:inputPoint(),statusNode:document.getElementById('toolsPointPickerStatus')});
        if(!mapPicker){closePicker();showToast('Модуль карти недоступний');return;}
        panel.scrollIntoView({block:'nearest'});
      };
      document.getElementById('toolsPointCancelMapBtn').onclick=closePicker;
      document.getElementById('toolsPointUseMapBtn').onclick=()=>{
        const point=mapPicker?.getPoint();if(!point){showToast('Натисніть потрібне місце на карті');return;}
        writePoint(point);closePicker();showToast('Координати вибрано');
      };
      document.getElementById('toolsPointLocateBtn').onclick=()=>{
        if(!navigator.geolocation){showToast('Геолокація не підтримується');return;}
        showToast('Визначаю координати…');
        navigator.geolocation.getCurrentPosition(position=>{
          const point={lat:position.coords.latitude,lng:position.coords.longitude};writePoint(point);mapPicker?.setPoint(point);showToast('Поточне місце визначено');
        },()=>{coordsHint.textContent='Не вдалося отримати геолокацію. Дозвольте доступ або введіть координати вручну.';coordsHint.classList.add('is-error');showToast('Не вдалося отримати геолокацію');},{enableHighAccuracy:true,timeout:15000,maximumAge:30000});
      };
      const savePoint=async()=>{
        const saveButton=document.getElementById('toolsPointSaveBtn');if(saveButton.disabled)return;saveButton.disabled=true;
        const now=new Date(),type=document.getElementById('toolsPointType').value,label=document.getElementById('toolsPointLabel').value.trim(),base={...existing,name:[type,label].filter(Boolean).join(' '),type,city:document.getElementById('toolsPointCity').value,street:document.getElementById('toolsPointStreet').value,house:document.getElementById('toolsPointHouse').value,label,lat:document.getElementById('toolsPointLat').value.replace(',','.'),lng:document.getElementById('toolsPointLng').value.replace(',','.'),note:document.getElementById('toolsPointNote').value};
        const normalized=MTToolsCore.normalizeNetworkPoint(base,now);if(!normalized){saveButton.disabled=false;closePicker();coordsHint.textContent='Вкажіть широту та довготу (наприклад 48.123456, 35.123456) або виберіть місце.';coordsHint.classList.add('is-error');latInput.setAttribute('aria-invalid','true');lngInput.setAttribute('aria-invalid','true');coordsHint.scrollIntoView({block:'center'});showToast('Вкажіть коректні координати');return;}
        const files=Array.from(document.getElementById('toolsPointPhoto').files||[]);
        const keys=(existing.photoKeys||[existing.photoKey]).filter(key=>key&&!removedPhotos.has(key));
        const added=[];
        const priorLabel=saveButton.textContent;
        saveButton.textContent='Зберігаю…';let committed=false;
        try{
          if(keys.length+files.length>3){showToast('Об’єкт може мати до трьох фото. Виберіть менше.');return;}
          for(const file of files){
            const key=await toolsStoreCompressedPhoto(file);
            if(!key)throw Error('PHOTO_FAILED');
            added.push(key);
          }
          if(saveButton.isConnected===false)return;
          normalized.photoKeys=[...new Set([...keys,...added])];
          normalized.photoKey=normalized.photoKeys[0]||'';
          const at=toolsNetworkPoints.findIndex(point=>point.id===normalized.id);
          if(!isNew&&at<0)throw Error('POINT_CHANGED');
          const next=toolsNetworkPoints.slice();
          if(at>=0)next[at]=normalized;else next.push(normalized);
          if(!toolsSaveNetworkPoints(next))return;
          toolsNetworkPoints=next;
          committed=true;
          for(const key of removedPhotos){try{if(!toolsPhotoKeyStillUsed(key,normalized.id))await deletePhotoKey(key);}catch(_error){showToast('Не вдалося очистити фото');}}
        }catch(_error){showToast('Не вдалося зберегти точку та фото. Повторіть спробу.');return;}
        finally{
          saveButton.disabled=false;saveButton.textContent=priorLabel;
          if(!committed)for(const key of added){
            try{if(!toolsPhotoKeyStillUsed(key,null))await deletePhotoKey(key);}catch(_error){showToast('Не вдалося очистити тимчасове фото');}
          }
        }
        document.getElementById('toolsScreenRoot')?.classList.remove('tools-map-editor-open');options.placement?.cancel?.();MTToolsMap.destroyPicker();closeModal();if(options.returnToLinking)toolsReturnToTicketLinking(normalized.id);else if(options.returnTo)options.returnTo();else renderToolsScreen(options.returnView||'map');showToast('Точку збережено локально');
      };
      document.getElementById('toolsPointSaveBtn').onclick=savePoint;
    }});
}
async function toolsSendNetworkPointTelegram(point,options={}){
  const current=toolsNetworkPoints.find(item=>String(item.id)===String(point?.id));if(!current)return false;
  if(options.manual!==true)return false;
  const destination=String(settings.tgBackupChatId||'').trim();
  if(!destination||!settings.tgBotToken){showToast('Налаштуйте чат Telegram для цієї дії');return false;}
  const linked=!!telegramNetworkMessageLink(current.telegramChatId,current.telegramMessageId);
  if(linked&&String(current.telegramChatId)!==destination){
    showToast('Чат змінився. Оновлення старої публікації заблоковано.');return false;
  }
  const snapshot=JSON.stringify(current);
  if(!await openConfirmModal({title:'Передати мережеву точку?',message:'Чат '+destination+' отримає адресу, координати, опис і фото об’єкта «'+current.name+'».',confirmLabel:'Надіслати'}))return false;
  if(!toolsNetworkPoints.includes(current)||snapshot!==JSON.stringify(current)||destination!==String(settings.tgBackupChatId||'').trim()){
    showToast('Точка або одержувач змінилися. Перевірте ще раз.');return false;
  }
  const hasReference=!!telegramNetworkMessageLink(current.telegramChatId,current.telegramMessageId);if(hasReference&&!options.updateExisting&&!options.republish)return true;
  if(toolsNetworkTelegramSending.has(current.id)){showToast('Відправлення вже виконується');return false;}toolsNetworkTelegramSending.add(current.id);
  try{
    const chatId=String(settings.tgBackupChatId||'').trim();if(!String(settings.tgBotToken||'').trim()||!chatId){current.telegramSendPending=true;toolsSaveNetworkPoints();showToast('Точку збережено. Telegram не налаштовано');return false;}
    const text=toolsNetworkPointTelegramText(current),photos=(current.photoKeys||[current.photoKey]).filter(Boolean),photoSignature=toolsNetworkPointPhotoSignature(current);
    const refs=(current.telegramMediaRefs||[]).map(ref=>({...ref}));let mediaOk=true,legacyRemoval=false;
    if(hasReference&&!options.republish){
      const result=await editTelegramTextMessage(current.telegramChatId,current.telegramMessageId,text);
      current.telegramSendPending=!result.ok;
      let legacyKeys=[];try{legacyKeys=JSON.parse(current.telegramPhotoSignature||'[]');}catch(_error){legacyKeys=[];}const previouslyTracked=new Set(refs.map(ref=>ref.photoKey)),untrackedLegacy=legacyKeys.filter(key=>!previouslyTracked.has(key));
      for(const ref of refs.filter(ref=>!photos.includes(ref.photoKey))){const deleted=await deleteTelegramMessageById(current.telegramChatId,ref.messageId);if(deleted.ok)refs.splice(refs.findIndex(item=>item.photoKey===ref.photoKey&&item.messageId===ref.messageId),1);else mediaOk=false;}
      const tracked=new Set(refs.map(ref=>ref.photoKey));
      for(const key of photos.filter(key=>!tracked.has(key)&&!legacyKeys.includes(key))){const sent=await sendTelegramPhotoMessage(current.telegramChatId,key,`${current.name||current.type} · фото`);if(sent.ok&&sent.messageId)refs.push({photoKey:key,messageId:sent.messageId});else mediaOk=false;}
      legacyRemoval=untrackedLegacy.some(key=>!photos.includes(key));
      current.telegramMediaRefs=refs;current.telegramMediaUpdatePending=!result.ok||!mediaOk||legacyRemoval;
      if(result.ok&&mediaOk&&!legacyRemoval)current.telegramPhotoSignature=photoSignature;
      toolsSaveNetworkPoints();
      if(!result.ok)showToast('Об’єкт збережено локально, але Telegram не вдалося оновити.');
      else if(current.telegramMediaUpdatePending)showToast('Текст синхронізовано. Фото збережено в Майстер-Трекері, але старе Telegram-медіа без message ID неможливо безпечно змінити.');
      else showToast('✅ Публікацію Telegram оновлено');
      return result.ok&&mediaOk&&!legacyRemoval;
    }
    const firstResult=await sendToTelegramChat(chatId,text,null,null);const newRefs=[];if(firstResult.ok){for(const key of photos){const sent=await sendTelegramPhotoMessage(chatId,key,`${current.name||current.type} · фото`);if(sent.ok&&sent.messageId)newRefs.push({photoKey:key,messageId:sent.messageId});else mediaOk=false;}}
    if(firstResult.ok&&telegramNetworkMessageLink(firstResult.chatId,firstResult.messageId)){current.telegramChatId=String(firstResult.chatId);current.telegramMessageId=Number(firstResult.messageId);current.telegramMediaRefs=newRefs;current.telegramSendPending=false;current.telegramMediaUpdatePending=!mediaOk;current.telegramPhotoSignature=JSON.stringify(newRefs.map(ref=>ref.photoKey));}else current.telegramSendPending=true;
    toolsSaveNetworkPoints();showToast(firstResult.ok&&mediaOk?'✅ Точку надіслано в Telegram':firstResult.ok?'Точку надіслано, але не всі фото синхронізовано':'Об’єкт збережено локально, але не вдалося надіслати в Telegram');return firstResult.ok&&mediaOk;
  }finally{toolsNetworkTelegramSending.delete(current.id);}
}
function toolsStoreCompressedPhoto(file){
  return new Promise(resolve=>{const reader=new FileReader();reader.onabort=reader.onerror=()=>resolve(null);reader.onload=event=>{const image=new Image();image.onerror=()=>resolve(null);image.onload=async()=>{try{const scale=Math.min(1,800/image.width),canvas=document.createElement('canvas');canvas.width=Math.round(image.width*scale);canvas.height=Math.round(image.height*scale);canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);resolve(await storePhoto(canvas.toDataURL('image/jpeg',.72)));}catch(_error){resolve(null);}};image.src=event.target.result;};reader.readAsDataURL(file);});
}
function toolsPhotoKeyStillUsed(key,removedPointId){
  const inAnotherPoint=toolsNetworkPoints.some(point=>String(point.id)!==String(removedPointId)&&(point.photoKeys||[point.photoKey]).filter(Boolean).includes(key));
  const inTicket=tickets.some(ticket=>(ticket.photos||[ticket.photo]).filter(Boolean).includes(key));
  const inPassport=typeof mtHomePhotoOwnerRecords==='function'&&mtHomePhotoOwnerRecords(settings.homePassports).some(row=>row.photos.includes(key));
  const inTrash=typeof deletedTickets!=='undefined'&&deletedTickets.some(ticket=>(ticket.photos||[ticket.photo]).filter(Boolean).includes(key));
  return inAnotherPoint||inTicket||inPassport||inTrash;
}
function toolsDropDeletedNetworkPointFromDraft(id){
  // Заявка може бути відкрита в редакторі або лежати в чернетці: після
  // видалення обʼєкта прибираємо його id і там, інакше наступне збереження
  // заявки повернуло б звʼязок із точки, якої вже немає.
  const target=String(id===undefined||id===null?'':id);
  if(!target)return;
  if(typeof calcState==='object'&&calcState)calcState.networkPointIds=MTToolsCore.unlinkNetworkPoint(calcState.networkPointIds,target);
  const draft=typeof toolsCalculatorDraft==='object'&&toolsCalculatorDraft?toolsCalculatorDraft:null;
  if(draft&&draft.state)draft.state.networkPointIds=MTToolsCore.unlinkNetworkPoint(draft.state.networkPointIds,target);
  if(draft&&typeof MT_TOOLS_DRAFT_KEY!=='undefined'){try{localStorage.setItem(MT_TOOLS_DRAFT_KEY,JSON.stringify(draft));}catch(_e){}}
  if(typeof toolsRenderTicketNetworkLinks==='function'){try{toolsRenderTicketNetworkLinks();}catch(_e){}}
}
async function toolsDeleteNetworkPoint(id,returnTo=null){
  const previous=toolsNetworkPoints,outcome=MTToolsCore.removeNetworkPoint(previous,id);if(!outcome.removed)return false;
  const linked=MTToolsCore.ticketsForNetworkPoint(tickets,id),previousLinks=linked.map(ticket=>({ticket,ids:(ticket.networkPointIds||[]).slice()}));
  MTToolsCore.removeNetworkPointLinks(tickets,id);
  let linksSaved=false;
  try{
    if(linked.length){
      if(!await saveTickets())throw Error('LINK_WRITE_FAILED');
      linksSaved=true;
    }
    if(!toolsSaveNetworkPoints(outcome.points))throw Error('POINT_WRITE_FAILED');
  }catch(_error){
    previousLinks.forEach(item=>item.ticket.networkPointIds=item.ids);
    if(linksSaved){
      let restored=false;
      try{restored=await saveTickets();}catch(_rollbackError){}
      if(!restored)throw Error('LINK_ROLLBACK_FAILED');
    }
    return false;
  }
  toolsNetworkPoints=outcome.points;
  toolsDropDeletedNetworkPointFromDraft(id);
  const photoKeys=[...new Set((outcome.removed.photoKeys||[outcome.removed.photoKey]).filter(Boolean))];
  for(const key of photoKeys){if(!toolsPhotoKeyStillUsed(key,id))await deletePhotoKey(key);}
  closeModal();if(returnTo)returnTo();else renderToolsScreen(toolsView);showToast('Об’єкт видалено');return true;
}
function toolsConfirmDeleteNetworkPoint(id,returnTo=null){
  const point=toolsNetworkPoints.find(item=>String(item.id)===String(id));if(!point)return;
  const linked=MTToolsCore.ticketsForNetworkPoint(tickets,id).length;
  const subscriberCount=MTToolsCore.nodeLinks(settings.addressNodeLinks).filter(link=>link.pointId===String(id)).length;
  openModal('Видалити об’єкт',`<p style="margin:0 0 14px;">Видалити цей об’єкт?${point.type==='Вузол'?`<br>Абонентів: ${subscriberCount}. Заявок: ${linked}. Історія робіт залишиться. Прив’язки абонентів залишаться з позначкою недоступного вузла.`:''}${linked?`<br><strong>Цей об’єкт пов’язаний з ${linked} заявками.</strong> Заявки залишаться, буде видалено лише зв’язок.`:''}</p><div class="row wrap"><button type="button" class="btn btn-danger" id="toolsPointDeleteConfirmBtn" style="flex:1;">Видалити</button><button type="button" class="btn" id="toolsPointDeleteCancelBtn" style="flex:1;">Скасувати</button></div>`,{onClose:()=>toolsShowNetworkPoint(point.id,returnTo),onBack:()=>toolsShowNetworkPoint(point.id,returnTo),onOpen:()=>{
    document.getElementById('toolsPointDeleteCancelBtn').onclick=()=>toolsShowNetworkPoint(point.id,returnTo);
    document.getElementById('toolsPointDeleteConfirmBtn').onclick=async event=>{const btn=event.currentTarget;btn.disabled=true;
      const warn=text=>{
        if(!btn.isConnected)return;
        let note=btn.parentElement.previousElementSibling;
        if(!note?.classList.contains('field-error')){
          note=document.createElement('div');note.className='field-error';note.setAttribute('role','alert');
          btn.parentElement.before(note);
        }
        note.textContent=text;
      };
      try{if(!await toolsDeleteNetworkPoint(point.id,returnTo))warn('Не вдалося видалити. Спробуйте ще раз.');}
      catch{warn('Перевірте стан об’єкта та сховища.');}
      finally{btn.disabled=false;}};
  }});
}
async function toolsOpenNetworkPhotoViewer(pointId,startIndex=0,returnTo=null){
  const point=toolsNetworkPoints.find(item=>String(item.id)===String(pointId)),keys=(point?.photoKeys||[point?.photoKey]).filter(Boolean);if(!keys.length)return;
  return toolsOpenLocalPhotoViewer(keys,startIndex,returnTo,'Фото об’єкта');
}
async function toolsOpenLocalPhotoViewer(keys,startIndex=0,returnTo=null,title='Фото об’єкта'){
  const invokingBody=document.getElementById('modalBody');if(!keys.length)return;
  const images=(await Promise.all(keys.map(key=>resolvePhotoAsync(key,null)))).filter(Boolean);if(!images.length||invokingBody?.isConnected===false)return;let index=Math.max(0,Math.min(images.length-1,Number(startIndex)||0)),zoom=1;
  openModal(title,`<div class="tools-photo-viewer"><div class="tools-photo-viewer-stage" id="toolsPhotoViewerStage"><img id="toolsPhotoViewerImage" alt="Фото об’єкта"></div><div class="row wrap tools-photo-viewer-controls"><button class="btn" id="toolsPhotoPrev">‹</button><button class="btn" id="toolsPhotoZoomOut">−</button><button class="btn" id="toolsPhotoZoomReset">100%</button><button class="btn" id="toolsPhotoZoomIn">＋</button><button class="btn" id="toolsPhotoNext">›</button></div></div>`,{onClose:returnTo||closeModal,onBack:returnTo||closeModal,overlayClass:'tools-photo-viewer-overlay',onOpen:()=>{const image=document.getElementById('toolsPhotoViewerImage'),stage=document.getElementById('toolsPhotoViewerStage'),draw=(resetScroll=false)=>{image.src=images[index];image.style.width=`${zoom*100}%`;image.classList.toggle('zoomed',zoom>1);document.getElementById('toolsPhotoZoomReset').textContent=`${Math.round(zoom*100)}%`;if(resetScroll){stage.scrollTop=0;stage.scrollLeft=0;}};const move=delta=>{index=(index+delta+images.length)%images.length;zoom=1;draw(true);};document.getElementById('toolsPhotoPrev').onclick=()=>move(-1);document.getElementById('toolsPhotoNext').onclick=()=>move(1);document.getElementById('toolsPhotoZoomOut').onclick=()=>{zoom=Math.max(1,zoom-.5);draw(zoom===1);};document.getElementById('toolsPhotoZoomIn').onclick=()=>{zoom=Math.min(4,zoom+.5);draw();};document.getElementById('toolsPhotoZoomReset').onclick=()=>{zoom=1;draw(true);};image.ondblclick=()=>{zoom=zoom===1?2:1;draw(zoom===1);};let touchX=null;stage.ontouchstart=event=>{touchX=event.touches.length===1?event.touches[0].clientX:null;};stage.ontouchend=event=>{if(zoom!==1||touchX===null||event.changedTouches.length!==1)return;const delta=event.changedTouches[0].clientX-touchX;if(Math.abs(delta)>50)move(delta>0?-1:1);touchX=null;};draw(true);}});
}
function toolsMoveNetworkPoint(id,returnTo=null){
  const point=toolsNetworkPoints.find(item=>item.id===id);if(!point)return;let picker=null;
  const back=()=>{MTToolsMap.destroyPicker();toolsShowNetworkPoint(id,returnTo);};
  openModal('Перемістити на карті',`<div id="toolsMovePointStatus" class="tools-map-status hidden"></div><div class="row wrap" style="margin-bottom:8px;"><button class="btn btn-accent" id="toolsMovePointSave" style="flex:1;">Зберегти нове місце</button><button class="btn" id="toolsMovePointCancel">Скасувати</button></div><div id="toolsMovePointMap" class="tools-map tools-map-picker"></div>`,{overlayClass:'node-move-overlay',onClose:back,onBack:back,onOpen:()=>{
    positionFieldSheet();
    document.getElementById('toolsMovePointCancel').onclick=back;
    document.getElementById('toolsMovePointSave').onclick=async()=>{if(!picker?.hasChanged()){showToast('Перемістіть маркер або торкніться карти');return;}const next=picker.getPoint(),previous={lat:point.lat,lng:point.lng,updatedAt:point.updatedAt};point.lat=next.lat;point.lng=next.lng;point.updatedAt=new Date().toISOString();if(!toolsSaveNetworkPoints()){Object.assign(point,previous);return;}back();showToast('✅ Нове місце збережено');};
    const map=document.getElementById('toolsMovePointMap');requestAnimationFrame(()=>requestAnimationFrame(()=>{if(map.isConnected)picker=MTToolsMap.mountPicker(map,{initial:point,statusNode:document.getElementById('toolsMovePointStatus')});}));
  }});
}
function toolsShowNetworkPoint(id,returnTo=null,activeTab='data',savedScroll=0){
  const point=toolsNetworkPoints.find(item=>item.id===id);if(!point){if(returnTo)returnTo();return;}
  toolsSelectedNetworkPointId=String(point.id);toolsHighlightNetworkPointInList(point.id);
  const modalNavigationKey=appNavigationPeek()?.key||'';
  const closePointDetails=()=>{if(!returnTo&&modalNavigationKey&&modalNavigationKey!=='tools-nodes')appNavigationDrop(modalNavigationKey);closeModal();if(returnTo)returnTo();};
  const address=MTToolsCore.networkPointAddress(point),telegramLink=telegramNetworkMessageLink(point.telegramChatId,point.telegramMessageId),telegramLabel=telegramLink?'✈️ Оновити в Telegram':point.telegramSendPending?'✈️ Повторити відправлення':'✈️ Надіслати в Telegram',linked=MTToolsCore.ticketsForNetworkPoint(tickets,point.id);
  const node=point.type==='Вузол',title=(node&&!String(point.name).startsWith('📡')?'📡 ':'')+(point.name||point.type||'Точка мережі');
  let subscribers=[];if(node)try{subscribers=MTToolsCore.nodeLinks(settings.addressNodeLinks).filter(link=>link.pointId===point.id);}catch(_error){}
  const subscriberRows=subscribers.map(link=>`<button type="button" class="btn btn-block home-directory-row" data-node-subscriber="${escapeHtml(JSON.stringify(link))}"><span><strong>${link.apartment?'🚪':'🏠'} ${escapeHtml(MTToolsCore.addressLabel(link))}</strong></span><span>›</span></button>`).join('')||'<div class="empty-state">Прив’язаних абонентів немає.</div>';
  const history=linked.map(ticket=>`<button type="button" class="btn btn-block tools-linked-ticket" data-ticket-id="${escapeHtml(ticket.id)}"><span><strong>${escapeHtml(ticket.nodeWorkPointId?'Робота на вузлі':ticket.type||'Заявка')}</strong><small>${escapeHtml(ticket.date||'')} ${escapeHtml(ticket.time||'')}</small>${ticket.nodeWorkPointId&&ticket.otherNote?`<small>${escapeHtml(ticket.otherNote.slice(0,100))}</small>`:''}</span><span aria-hidden="true">›</span></button>`).join('')||'<div class="empty-state">Заявок поки немає.</div>';
  openModal(title,`<div class="node-detail-heading">${address?'<strong>'+escapeHtml(address)+'</strong>':''}<small>📍 ${point.lat.toFixed(6)}, ${point.lng.toFixed(6)}</small></div>${node?'<button type="button" class="btn btn-accent btn-block" id="toolsNodeTicketBtn">＋ Заявка на вузлі</button>':''}<div class="node-detail-tabs ${node?'node-three-tabs':''}" role="tablist" aria-label="Об’єкт"><button type="button" role="tab" class="btn" data-node-tab="data">Дані</button><button type="button" role="tab" class="btn" data-node-tab="tickets">Заявки ${linked.length}</button>${node?'<button type="button" role="tab" class="btn" data-node-tab="subscribers">Абоненти '+subscribers.length+'</button>':''}</div>
  <div class="node-detail-panels"><section data-node-panel="data" role="tabpanel">
  <div class="row wrap node-detail-actions"><button type="button" class="btn" id="toolsPointMapBtn">📍 Показати на карті</button><button type="button" class="btn" id="toolsPointMoveBtn">↔ Перемістити на карті</button><button type="button" class="btn" id="toolsPointRouteBtn">🗺 Маршрут</button><button type="button" class="btn" id="toolsPointEditBtn">✏️ Редагувати</button></div>
  ${point.note?`<div class="card node-detail-note">${escapeHtml(point.note)}</div>`:''}<div id="toolsPointPhotoPreview" class="tools-point-photo-grid"></div><small class="home-passport-hint">Створено: ${escapeHtml(new Date(point.createdAt).toLocaleString('uk-UA'))}<br>Оновлено: ${escapeHtml(new Date(point.updatedAt).toLocaleString('uk-UA'))}</small>
  <div class="node-detail-extra">${telegramLink?`<button type="button" class="btn btn-block" id="toolsPointTelegramOpenBtn">Відкрити в Telegram</button>`:''}<button type="button" class="btn btn-block" id="toolsPointTelegramBtn">${telegramLabel}</button><button type="button" class="btn btn-danger btn-block" id="toolsPointDeleteBtn">Видалити об’єкт</button></div>
  </section><section data-node-panel="tickets" role="tabpanel">${history}</section>${node?'<section data-node-panel="subscribers" role="tabpanel">'+subscriberRows+'</section>':''}</div>`,{overlayClass:'node-detail-overlay',onClose:closePointDetails,onBack:(returnTo||modalNavigationKey==='tools-nodes')?closePointDetails:appNavigationCanGoBack()?()=>appNavigationBack():closePointDetails,onOpen:async()=>{
    positionFieldSheet();
    const body=document.getElementById('modalBody');
    const pickTab=tab=>{activeTab=tab;body.querySelectorAll('[data-node-tab]').forEach(button=>{const active=button.dataset.nodeTab===tab;button.classList.toggle('btn-accent',active);button.setAttribute('aria-selected',String(active));});body.querySelectorAll('[data-node-panel]').forEach(panel=>panel.hidden=panel.dataset.nodePanel!==tab);};
    body.querySelectorAll('[data-node-tab]').forEach(button=>button.onclick=()=>pickTab(button.dataset.nodeTab));pickTab(activeTab);
    const currentScroll=()=>body.querySelector('[data-node-panel]:not([hidden])')?.scrollTop||0;
    const reopen=()=>toolsShowNetworkPoint(id,returnTo,activeTab,currentScroll());
    const restoreScroll=body.querySelector('[data-node-panel]:not([hidden])');if(restoreScroll)restoreScroll.scrollTop=savedScroll;
    const work=document.getElementById('toolsNodeTicketBtn');if(work)work.onclick=()=>toolsStartNodeWork(point,()=>toolsShowNetworkPoint(id,returnTo,'tickets'));
    document.getElementById('toolsPointMapBtn').onclick=()=>{const previousTab=document.querySelector('.tab-btn.active')?.dataset.tab||'tools',previousView=toolsView,scroll=currentScroll();appNavigationPush('node-detail-map',()=>{toolsView=previousView;switchTab(previousTab);toolsShowNetworkPoint(id,returnTo,activeTab,scroll);});toolsShowNetworkPointOnMap(point);};
    document.getElementById('toolsPointRouteBtn').onclick=()=>window.open(`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${point.lat},${point.lng}`)}`,'_blank','noopener');
    document.getElementById('toolsPointMoveBtn').onclick=()=>toolsMoveNetworkPoint(id,returnTo);
    document.getElementById('toolsPointEditBtn').onclick=()=>{const scroll=currentScroll();toolsOpenNetworkPointEditor(id,{},{returnView:toolsView,returnTo:()=>toolsShowNetworkPoint(id,returnTo,activeTab,scroll)});};
    document.getElementById('toolsPointDeleteBtn').onclick=()=>toolsConfirmDeleteNetworkPoint(id,returnTo);
    const openTelegramButton=document.getElementById('toolsPointTelegramOpenBtn');if(openTelegramButton)openTelegramButton.onclick=()=>window.open(telegramLink,'_blank','noopener');
    document.getElementById('toolsPointTelegramBtn').onclick=async event=>{const button=event.currentTarget,oldText=button.textContent;button.disabled=true;button.textContent='Оновлення…';await toolsSendNetworkPointTelegram(point,{manual:true,updateExisting:!!telegramLink});if(button.isConnected){button.disabled=false;button.textContent=oldText;}else if(!document.getElementById('modalOverlay'))reopen();};
    body.querySelectorAll('.tools-linked-ticket').forEach(button=>button.onclick=()=>{if(toolsTicketEditorReserved()){showToast('Спочатку збережіть або закрийте поточну заявку.');return;}const ticketId=button.dataset.ticketId,previousTab=document.querySelector('.tab-btn.active')?.dataset.tab||'tools',previousView=toolsView,scroll=currentScroll();const back=()=>{editReturnNodeState=null;toolsView=previousView;switchTab(previousTab);toolsShowNetworkPoint(id,returnTo,'tickets',scroll);};closeModal();editTicket(ticketId);editReturnAddrState=null;editReturnNodeState=back;appNavigationPush('ticket-editor',back,{},leaveTicketEditorGuard);const cancel=document.getElementById('cancelEditBtn');cancel.textContent='⬅ Назад до вузла';cancel.classList.remove('hidden');});
    body.querySelectorAll('[data-node-subscriber]').forEach(button=>button.onclick=()=>{
      const address=JSON.parse(button.dataset.nodeSubscriber),scroll=currentScroll(),restore=()=>toolsShowNetworkPoint(id,returnTo,'subscribers',scroll);
      appNavigationPush('address-node-subscriber',restore);
      addrNavState={level:'tickets',city:address.city,street:address.street,house:address.house,apartment:address.apartment||'(без кв.)',passportCanonical:!!address.apartment&&mtHomePassportEligible(address)};addrNavSearchQuery='';renderAddressNav();
    });
    const root=document.getElementById('toolsPointPhotoPreview'),photos=(point.photoKeys||[point.photoKey]).filter(Boolean);
    for(let index=0;index<photos.length;index++){const data=await resolvePhotoAsync(photos[index],null);if(root?.isConnected&&data)root.insertAdjacentHTML('beforeend',`<button class="tools-point-photo-view" data-photo-index="${index}" aria-label="Відкрити фото"><img src="${data}" alt="Фото точки"></button>`);}
    root?.querySelectorAll('.tools-point-photo-view').forEach(button=>button.onclick=()=>{const scroll=currentScroll();toolsOpenNetworkPhotoViewer(id,button.dataset.photoIndex,()=>toolsShowNetworkPoint(id,returnTo,activeTab,scroll));});
  }});
}
function toolsHighlightNetworkPointInList(id){document.querySelectorAll('.tools-network-object').forEach(button=>button.classList.toggle('selected',String(button.dataset.pointId)===String(id)));}
function toolsFocusNetworkPoint(id){const point=toolsNetworkPoints.find(item=>String(item.id)===String(id));if(!point)return;toolsSelectedNetworkPointId=String(id);MTToolsMap.focusPoint(point,18);toolsHighlightNetworkPointInList(id);document.getElementById('toolsLeafletMap')?.scrollIntoView({behavior:'smooth',block:'center'});toolsShowNetworkPoint(point.id);}

;
// js/tools-offline-ui.js
/* Offline area and PMTiles installation UI. Mode/navigation and storage remain in their existing owners. */
function toolsBoundsLabel(header={}){
  return `${Number(header.minLat).toFixed(4)}, ${Number(header.minLon).toFixed(4)} → ${Number(header.maxLat).toFixed(4)}, ${Number(header.maxLon).toFixed(4)}`;
}
async function toolsPrepareOfflineMap(file,areaId=toolsOfflineImportAreaId){
  if(!file)return;
  if(MTOfflineMap.readJournal?.()){showToast('Спочатку видаліть незавершене завантаження карти');return;}
  const fileName=String(file.name||'').toLowerCase();
  if(fileName.endsWith('.json')){
    let isAreaParameters=false;
    try{if(file.size<=1024*1024){const parsed=JSON.parse(await file.text());isAreaParameters=parsed?.format==='master-tracker-offline-area-v1';}}catch(_e){}
    showToast(isAreaParameters?'Це файл параметрів області, а не офлайн-карта.\nДля офлайн-підкладки потрібен файл .pmtiles.':'Потрібен файл офлайн-карти у форматі .pmtiles.');return;
  }
  if(!fileName.endsWith('.pmtiles')){showToast('Потрібен файл офлайн-карти у форматі .pmtiles.');return;}
  if(!MTOfflineMap?.supported?.()){showToast('Цей браузер не підтримує локальне сховище офлайн-карти');return;}
  showToast('Перевіряю PMTiles…');
  try{
    const [info,quota]=await Promise.all([MTOfflineMap.inspectFile(file),MTOfflineMap.quotaFor(file.size)]),area=toolsLoadOfflineAreas().find(item=>item.id===areaId),overlap=area?MTToolsCore.offlineBoundsOverlap(area,info.header):null;
    if(quota.enough===false){showToast('Недостатньо вільного місця для цієї карти');return;}
    const quotaText=quota.available===null?'Доступний обсяг браузер не повідомив.':`Орієнтовно вільно: ${MTOfflineMap.formatBytes(quota.available)}.`;
    const matchText=area?(overlap>=.65?`✅ Файл відповідає області «${escapeHtml(area.name)}».`:`⚠️ Межі файла помітно відрізняються від області «${escapeHtml(area.name)}» (${Math.round(overlap*100)}% покриття). Імпорт дозволений, але перевірте територію.`):'Файл буде встановлено як активна офлайн-підкладка без прив’язки до збереженої області.';
    openModal('Офлайн-карта',`<div class="card" style="font-size:13px;line-height:1.55;"><strong>${escapeHtml(info.fileName)}</strong><br>Розмір: ${escapeHtml(MTOfflineMap.formatBytes(info.size))}<br>Територія: ${escapeHtml(toolsBoundsLabel(info.header))}<br>Масштаби: Z${info.header.minZoom}–Z${info.header.maxZoom}<br><span style="color:var(--text-dim);">${escapeHtml(quotaText)}</span><div class="tools-map-status" style="margin-top:8px;">${matchText}</div></div><div class="row" style="margin-top:10px;"><button type="button" class="btn btn-accent" id="toolsOfflineMapConfirmBtn" style="flex:1;">Встановити офлайн-карту</button><button type="button" class="btn" id="toolsOfflineMapCancelBtn">Скасувати</button></div>`,{onOpen:()=>{
      document.getElementById('toolsOfflineMapCancelBtn').onclick=closeModal;
      document.getElementById('toolsOfflineMapConfirmBtn').onclick=async event=>{
        const button=event.currentTarget;button.disabled=true;button.textContent='Зберігаю…';
        try{await MTOfflineMap.install(file,info,{areaId:area?.id||''});toolsOfflineImportAreaId='';closeModal();renderToolsScreen('offline');showToast('✅ Офлайн-карту встановлено');}
        catch(error){button.disabled=false;button.textContent='Спробувати ще';showToast(error?.message==='OFFLINE_MAP_BUSY'?'Карта вже змінюється в іншій вкладці.':'Не вдалося зберегти карту. Попередню карту не змінено');}
      };
    }});
  }catch(error){
    const message=String(error?.message||'');
    showToast(message==='PMTILES_TILE_TYPE_UNSUPPORTED'?'Цей тип плиток PMTiles не підтримується. Потрібен vector MVT або raster PMTiles v3.':'Потрібен коректний файл офлайн-карти PMTiles v3.');
  }
}
async function toolsDeleteOfflineMap(){
  if(!await openConfirmModal({title:'Видалити офлайн-карту?',message:'Буде видалено лише офлайн-карту. Заявки, точки, фото й налаштування залишаться.',confirmLabel:'Видалити',danger:true}))return;
  const ok=typeof MTOfflineDownloader!=='undefined'?await MTOfflineDownloader.remove():await MTOfflineMap.remove();
  if(ok){renderToolsScreen(toolsView==='offline'?'offline':'map');showToast('Офлайн-карту видалено');}else showToast('Не вдалося видалити офлайн-карту');
}
function toolsOfflineSelectionHtml(value){
  if(!value)return '<div style="font-size:12px;color:var(--text-dim);">Область ще не вибрана.</div>';
  const estimate=MTToolsCore.estimateOfflineArea(value,value.minZoom||10,value.maxZoom||16),large=(estimate?.bytes||0)>500*1024*1024;
  const editing=toolsLoadOfflineAreas().find(item=>item.id===toolsOfflineEditingAreaId);
  return `<div class="card" style="margin-top:10px;"><strong>${editing?'Змінити область':'Нова область'}</strong><div class="field" style="margin-top:8px;"><label>Назва регіону</label><input id="toolsOfflineAreaName" value="${escapeHtml(value.name||editing?.name||'')}" placeholder="Наприклад: Дніпро"></div><div class="tools-offline-map-meta">Область вибрана ✅ · Zoom ${value.minZoom}–${value.maxZoom}</div>${large?'<div class="tools-map-status" style="margin-top:8px;">⚠️ Область може займати понад 500 МБ. Зменште її або максимальний zoom.</div>':''}<details class="tools-offline-more"><summary>Технічна інформація</summary><div class="tools-offline-map-meta">BBox: ${escapeHtml(toolsBoundsLabel({minLat:value.minLat,minLon:value.minLng,maxLat:value.maxLat,maxLon:value.maxLng}))}<br>Орієнтовно ${estimate?.tiles||0} плиток / ${escapeHtml(MTOfflineMap.formatBytes(estimate?.bytes||0))}</div></details><button type="button" class="btn btn-accent btn-block" data-tools-action="save-offline-area" style="margin-top:9px;">Зберегти область</button></div>`;
}
function toolsOpenOfflineMapGuide(areaId=''){
  const area=toolsLoadOfflineAreas().find(item=>item.id===areaId),areaDetails=area?`<div class="tools-map-status" style="margin-top:9px;"><strong>${escapeHtml(area.name)}</strong><br>BBox: ${escapeHtml(`${area.minLng},${area.minLat},${area.maxLng},${area.maxLat}`)}<br>Zoom: Z${area.minZoom}–Z${area.maxZoom}</div>`:'';
  openModal('Як отримати файл .pmtiles?',`<div class="card" style="font-size:13px;line-height:1.55;"><strong>1. Межі — не карта</strong><br>JSON містить лише назву, координати меж і zoom. Він не містить плиток і не перетворюється на карту.<br><br><strong>2. Підготуйте файл окремо</strong><br>Потрібен готовий <strong>PMTiles v3</strong> із vector MVT або raster-плитками з власного чи ліцензованого джерела. Офіційний PMTiles CLI може вирізати область лише з уже наявного сумісного PMTiles-архіву.<br><br><strong>3. Імпортуйте файл</strong><br>Застосунок перевірить формат, межі й доступне місце, а потім збереже карту локально на цьому пристрої.${areaDetails}</div><div class="tools-map-status" style="margin-top:10px;">Застосунок не завантажує плитки масово з OpenStreetMap або MapTiler і не надсилає ключ MapTiler у файл області.</div><a class="btn btn-block" style="margin-top:10px;text-decoration:none;text-align:center;" href="https://docs.protomaps.com/pmtiles/cli" target="_blank" rel="noopener noreferrer">Офіційна документація PMTiles CLI</a><div class="row wrap" style="margin-top:10px;"><button type="button" class="btn btn-accent" id="toolsOfflineGuideImportBtn" style="flex:1;">Вибрати готовий .pmtiles</button>${area?'<button type="button" class="btn" id="toolsOfflineGuideExportBtn">Зберегти межі (.json)</button>':''}<button type="button" class="btn" id="toolsOfflineGuideCloseBtn">Закрити</button></div>`,{onOpen:()=>{
    document.getElementById('toolsOfflineGuideCloseBtn').onclick=closeModal;
    document.getElementById('toolsOfflineGuideImportBtn').onclick=()=>{closeModal();toolsImportOfflineArea(area?.id||'');};
    const exportButton=document.getElementById('toolsOfflineGuideExportBtn');if(exportButton)exportButton.onclick=()=>{closeModal();toolsExportOfflineArea(area.id);};
  }});
}
function toolsOfflineAreasHtml(areas=[]){
  const installed=MTOfflineMap.readMeta?.();if(!areas.length)return `<div class="card"><strong>${installed?'✅ Офлайн-карта встановлена':'Офлайн-карта не встановлена'}</strong><div style="font-size:12px;color:var(--text-dim);margin-top:6px;">Збережених областей ще немає.</div></div>`;
  return `<div class="card"><div>${areas.map((area,index)=>{const linked=installed?.areaId===area.id;return `<div class="tools-offline-area-row"><div><strong>${index+1}. ${escapeHtml(area.name)}</strong><div class="tools-offline-map-meta">${linked?`✅ Офлайн-карта встановлена · ${escapeHtml(MTOfflineMap.formatBytes(installed.size))} · Zoom ${installed.header.minZoom}–${installed.header.maxZoom}`:'Карта не встановлена'}</div></div>${linked?`<div class="row wrap tools-offline-primary-actions"><button type="button" class="btn btn-sm" data-tools-action="open-offline-map">Відкрити</button><button type="button" class="btn btn-sm" data-tools-action="import-offline-area" data-area-id="${escapeHtml(area.id)}">Замінити</button><button type="button" class="btn btn-sm btn-danger" data-tools-action="delete-offline-map">Видалити</button></div>`:`<button type="button" class="btn btn-accent btn-block tools-offline-install" data-tools-action="import-offline-area" data-area-id="${escapeHtml(area.id)}">Вибрати файл .pmtiles і встановити</button>`}<details class="tools-offline-more"><summary>Технічна інформація</summary><div class="tools-offline-map-meta">BBox: ${escapeHtml(toolsBoundsLabel({minLat:area.minLat,minLon:area.minLng,maxLat:area.maxLat,maxLon:area.maxLng}))}<br>Zoom ${area.minZoom}–${area.maxZoom}</div><div class="row wrap"><button type="button" class="btn btn-sm" data-tools-action="show-offline-area" data-area-id="${escapeHtml(area.id)}">Показати межі</button><button type="button" class="btn btn-sm" data-tools-action="edit-offline-area" data-area-id="${escapeHtml(area.id)}">Змінити межі</button><button type="button" class="btn btn-sm" data-tools-action="offline-map-guide" data-area-id="${escapeHtml(area.id)}">Про формат PMTiles</button><button type="button" class="btn btn-sm" data-tools-action="export-offline-area" data-area-id="${escapeHtml(area.id)}">Зберегти параметри (.json)</button><button type="button" class="btn btn-sm btn-danger" data-tools-action="delete-offline-area" data-area-id="${escapeHtml(area.id)}">Видалити область</button></div></details></div>`;}).join('')}</div></div>`;
}
function toolsOfflineHtml(){
  const areas=toolsLoadOfflineAreas(),shown=toolsOfflinePendingBounds,installed=MTOfflineMap.readMeta?.(),mode=MTOfflineMap.getMode?.()||'auto';
  return `${toolsBackButton()}<input type="file" id="toolsOfflineMapFile" accept=".pmtiles,application/octet-stream,.json,application/json" class="hidden"><div class="card"><div class="row between wrap"><strong>Офлайн-карта</strong><select id="toolsMapBaseMode" class="tools-map-mode" aria-label="Режим підкладки"><option value="auto" ${mode==='auto'?'selected':''}>Авто</option><option value="online" ${mode==='online'?'selected':''}>Онлайн</option><option value="offline" ${mode==='offline'?'selected':''}>Офлайн</option></select></div>${!areas.length?`<div class="tools-offline-map-meta" style="margin-top:7px;">${installed?'✅ Офлайн-карта встановлена':'Спочатку додайте область'}</div>`:''}</div>${toolsOfflineAreasHtml(areas)}
    <div class="card"><strong>Додати область</strong><div style="font-size:12px;color:var(--text-dim);margin:6px 0;">Вкажіть zoom, натисніть «Вибрати область» і поставте дві протилежні точки прямокутника.</div><div class="field-row"><div class="field"><label>Мін. zoom</label><input id="toolsOfflineMinZoom" type="number" min="0" max="22" value="${shown?.minZoom||10}"></div><div class="field"><label>Макс. zoom</label><input id="toolsOfflineMaxZoom" type="number" min="0" max="22" value="${shown?.maxZoom||16}"></div></div><button type="button" class="btn btn-accent btn-block" data-tools-action="select-offline-bounds">▱ Вибрати область</button><div id="toolsOfflineSelection">${toolsOfflineSelectionHtml(shown)}</div></div>
    <div id="toolsOfflineSelectStatus" class="tools-map-status hidden"></div><div id="toolsOfflineSelectMap" class="tools-map"></div>`;
}
function toolsStartOfflineBoundsSelection(){
  const minZoom=Number(document.getElementById('toolsOfflineMinZoom')?.value||10),maxZoom=Number(document.getElementById('toolsOfflineMaxZoom')?.value||16),status=document.getElementById('toolsOfflineSelectStatus');
  if(status){status.textContent='Натисніть дві протилежні точки прямокутника.';status.classList.remove('hidden');}
  MTToolsMap.selectBounds(bounds=>{toolsOfflinePendingBounds={...bounds,minZoom,maxZoom};const selection=document.getElementById('toolsOfflineSelection');if(selection)selection.innerHTML=toolsOfflineSelectionHtml(toolsOfflinePendingBounds,false);if(status)status.textContent='Прямокутник вибрано. Перевірте розмір і натисніть «Зберегти вибір області».';});
}
function toolsSaveOfflineArea(){
  if(!toolsOfflinePendingBounds){showToast('Спочатку виберіть область');return;}const name=document.getElementById('toolsOfflineAreaName')?.value.trim();if(!name){showToast('Вкажіть назву області');return;}
  const areas=toolsLoadOfflineAreas(),at=areas.findIndex(item=>item.id===toolsOfflineEditingAreaId),base=at>=0?areas[at]:{},area=MTToolsCore.normalizeOfflineArea({...base,...toolsOfflinePendingBounds,name});
  const finish=next=>{if(toolsSaveOfflineAreas(next)){toolsOfflinePendingBounds=null;toolsOfflineEditingAreaId='';closeModal();renderToolsScreen('offline');showToast('✅ Область збережена');}};
  if(at>=0){areas[at]=area;finish(areas);return;}
  const duplicateAt=areas.findIndex(item=>MTToolsCore.offlineAreaDuplicate(item,area));if(duplicateAt<0){areas.push(area);finish(areas);return;}
  const duplicate=areas[duplicateAt];openModal('Схожа область вже існує',`<div class="card">«${escapeHtml(duplicate.name)}» має таку саму назву або майже ті самі межі.</div><div class="row wrap" style="margin-top:10px;"><button type="button" class="btn btn-accent" id="toolsOfflineDuplicateReplace">Замінити існуючу</button><button type="button" class="btn" id="toolsOfflineDuplicateNew">Зберегти як нову</button><button type="button" class="btn" id="toolsOfflineDuplicateCancel">Скасувати</button></div>`,{onOpen:()=>{
    document.getElementById('toolsOfflineDuplicateReplace').onclick=()=>{areas[duplicateAt]=MTToolsCore.normalizeOfflineArea({...duplicate,...toolsOfflinePendingBounds,name,id:duplicate.id,createdAt:duplicate.createdAt});finish(areas);};
    document.getElementById('toolsOfflineDuplicateNew').onclick=()=>{areas.push(area);finish(areas);};
    document.getElementById('toolsOfflineDuplicateCancel').onclick=closeModal;
  }});
}

;
// js/tools-offline-download-ui.js
/* One simple catalog region. Progress updates only these small DOM nodes:
   never remount the map or rerender tickets on a network chunk. */
let toolsOfflineDownloadSubscribed=false;
function toolsOfflineDownloadHtml(){return '<section class="card tools-offline-download" id="toolsOfflineDownloadCard" aria-label="Офлайн-карта"></section>';}
function toolsOfflineAccessHtml(){
  const access=mtOfflineMapTokenStatus();
  return `<div class="tools-offline-download-meta"><strong>Доступ до офлайн-карти</strong><br>${access.configured?(access.persistent?'✅ Доступ налаштовано':'Доступ лише в цій сесії. Після перезапуску введіть токен знову.'):'Введіть окремий токен цього телефону.'}</div><div class="tools-offline-download-actions"><button type="button" class="btn" data-tools-action="offline-download-token">${access.configured?'Замінити токен':'Ввести токен'}</button>${access.configured?'<button type="button" class="btn" data-tools-action="offline-download-token-delete">Видалити токен</button>':''}</div>`;
}
function toolsOfflineDownloadMessage(code){
  const accessErrors={DOWNLOAD_AUTH:'Немає доступу до карти. Введіть або замініть токен цього телефону.',DOWNLOAD_RATE_LIMIT:'Забагато запитів. Спробуйте продовжити через хвилину.',DOWNLOAD_TIMEOUT:'Сервер доступу не відповів вчасно. Спробуйте продовжити.'};
  if(accessErrors[code])return accessErrors[code];
  const messages={HOSTING_UNCONFIGURED:'Завантаження ще не налаштовано.',MANIFEST_UNAVAILABLE:'Не вдалося отримати опис карти. Встановлена карта працює без нього.',MANIFEST_INVALID:'Некоректний опис карти.',MANIFEST_URL:'Некоректна адреса карти.',DOWNLOAD_QUOTA:'Недостатньо вільного місця для офлайн-карти.',DOWNLOAD_UNSUPPORTED:'Цей браузер не підтримує потокову офлайн-карту. Доступний ручний імпорт у Налаштуваннях.',OPFS_SYNC_UNAVAILABLE:'Цей браузер не підтримує потоковий запис. Доступний ручний імпорт.',ALREADY_CURRENT:'Карта вже актуальна.',STOPPED:'Завантаження призупинено.',OFFLINE_MAP_BUSY:'Карта вже змінюється в іншій вкладці.',PARTIAL_MISSING:'Незавершений файл втрачено. Видаліть незавершене й завантажте знову.',RESUME_MANIFEST_CHANGED:'Версія карти змінилася. Видаліть незавершене й завантажте нову карту.',RESUME_STATUS:'Сервер не підтвердив продовження. Незавершений файл збережено.',RESUME_RANGE:'Сервер повернув некоректний діапазон. Незавершений файл збережено.',RESUME_CHANGED:'Файл на сервері змінився. Видаліть незавершене й завантажте знову.',DELETE_FAILED:'Не вдалося видалити карту.'};
  if(String(code).startsWith('INTEGRITY_'))return 'Не вдалося перевірити офлайн-карту. Попередня карта не змінена.';
  return messages[code]||(code?(navigator.onLine===false?'Немає мережі. Завантаження призупинено.':'Завантаження призупинено. Перевірте мережу та спробуйте продовжити.'): '');
}
function toolsUpdateOfflineDownloadUi(state=MTOfflineDownloader.snapshot()){
  const node=document.getElementById('toolsOfflineDownloadCard');if(!node)return;
  const item=MTOfflineMapCatalog[0],m=state.manifest,j=state.journal,active=state.active;
  const downloading=['checking','downloading','stopping','verifying'].includes(state.phase),ready=active?.mapId===item.id;
  const title=state.phase==='checking'?'Перевіряю доступність карти…':state.phase==='verifying'?'Перевірка офлайн-карти':state.phase==='downloading'?'Завантаження офлайн-карти':state.phase==='stopping'?'Зупиняю завантаження…':j?'Завантаження призупинено':ready?'✅ Офлайн-карта готова':'Офлайн-карта';
  const signature=JSON.stringify([state.phase,state.message,state.configured,state.busy,ready,active?.version,m?.version,!!j,state.quota,mtOfflineMapTokenStatus()]);
  if(node.dataset.signature!==signature){
    node.dataset.signature=signature;
    const button=(action,label,disabled=false)=>`<button type="button" class="btn" data-tools-action="${action}" ${disabled?'disabled':''}>${label}</button>`;
    let buttons=downloading?button('offline-download-stop','Зупинити',state.phase==='stopping'):j?`${button('offline-download-start','Продовжити',state.busy||state.phase==='broken'||!state.configured)}${button('offline-download-discard','Видалити незавершене')}`:ready?`${button('open-offline-map','Відкрити')}${button('offline-download-start','Оновити',!state.configured||!MTOfflineDownloader.supported())}${button('offline-download-delete','Видалити')}`:button('offline-download-start','Завантажити',!state.configured||!MTOfflineDownloader.supported());
    if(j&&active)buttons+=button('open-offline-map','Відкрити попередню карту');
    const date=ready?new Date(active.updatedAt||active.importedAt).toLocaleDateString('uk-UA'):'';
    node.innerHTML=`<strong role="status">${escapeHtml(title)}</strong><div class="tools-offline-download-title">${escapeHtml(m?.title||item.title)}</div><div class="tools-offline-download-meta">≈ ${((ready?active.size:m?.size||item.size)/1000000).toFixed(1)} МБ · Деталізація: до будинків${m?.version||active?.version?`<br>Версія: ${escapeHtml(m?.version||active.version)}`:''}${date?`<br>Оновлено: ${escapeHtml(date)}`:''}</div>${j?'<progress id="toolsOfflineDownloadProgress" max="100" value="0" aria-label="Прогрес завантаження"></progress><div id="toolsOfflineDownloadBytes"></div>':''}<div class="tools-offline-download-actions">${buttons}</div><div class="tools-offline-download-meta">${escapeHtml(!state.configured?'Завантаження ще не налаштовано.':toolsOfflineDownloadMessage(state.message))}</div>${state.quota?`<div class="tools-offline-download-meta">Потрібно із запасом: ${escapeHtml(MTOfflineMap.formatBytes(state.quota.required))}. ${state.quota.available===null?'Браузер не повідомив доступний обсяг.':`Орієнтовно доступно: ${escapeHtml(MTOfflineMap.formatBytes(state.quota.available))}.`} Оцінка браузера не гарантує фізично вільне місце.</div>`:''}<details class="tools-offline-more"><summary>Про карту</summary><div class="tools-offline-download-meta">${escapeHtml(m?.source||active?.source||'Protomaps / OpenStreetMap')} · ${escapeHtml(m?.license||active?.license||'ODbL')}<br>© OpenStreetMap contributors<br>Native Z${m?.minZoom??active?.header?.minZoom??0}–Z${m?.maxZoom??active?.header?.maxZoom??15}; показ до Z18 (overzoom, без нових деталей).<br>Після завантаження карта працює без інтернету, доки браузер зберігає її дані.</div></details>`;
  }
  if(!node.querySelector('[data-tools-action="offline-download-token"]'))node.insertAdjacentHTML('beforeend',toolsOfflineAccessHtml());
  if(j){
    const percent=Math.floor(j.downloadedBytes/j.totalSize*100);
    const progress=document.getElementById('toolsOfflineDownloadProgress');if(progress)progress.value=percent;
    const bytes=document.getElementById('toolsOfflineDownloadBytes');if(bytes)bytes.textContent=`${percent}% · ${(j.downloadedBytes/1000000).toFixed(1)} МБ / ${(j.totalSize/1000000).toFixed(1)} МБ`;
  }
}
function toolsInitOfflineDownloadUi(){
  if(!toolsOfflineDownloadSubscribed){toolsOfflineDownloadSubscribed=true;MTOfflineDownloader.subscribe(toolsUpdateOfflineDownloadUi);}
  toolsUpdateOfflineDownloadUi();void MTOfflineDownloader.refresh();
}
async function toolsOfflineDownloadAction(action){
  if(action==='offline-download-token'){
    openModal('Доступ до офлайн-карти','<div class="field"><label for="offlineMapTokenInput">Окремий токен цього телефону</label><input id="offlineMapTokenInput" type="password" autocomplete="off" spellcheck="false" maxlength="128" placeholder="Токен доступу"></div><p>Це не пароль застосунку і не токен AI. Токен не входить до резервних копій.</p><button type="button" class="btn btn-accent btn-block" id="offlineMapTokenSave">Зберегти</button>',{onOpen:()=>{
      document.getElementById('offlineMapTokenSave').onclick=async event=>{
        const button=event.currentTarget,input=document.getElementById('offlineMapTokenInput');button.disabled=true;
        try{if(!input.value.trim())throw new Error('MAP_TOKEN_INVALID');await mtOfflineMapTokenSet(input.value);input.value='';closeModal();toolsUpdateOfflineDownloadUi();}
        catch(error){input.value='';button.disabled=false;showToast(error.message==='MAP_TOKEN_INVALID'?'Некоректний токен доступу.':'Не вдалося змінити збережений токен. Спробуйте знову.');}
      };
    }});return;
  }
  if(action==='offline-download-token-delete'){
    if(!await openConfirmModal({title:'Видалити токен?',message:'Встановлена офлайн-карта залишиться доступною.',confirmLabel:'Видалити',danger:true}))return;
    try{await mtOfflineMapTokenSet('');toolsUpdateOfflineDownloadUi();}catch(_e){showToast('Не вдалося видалити збережений токен.');}return;
  }
  if(action==='offline-download-start'){void MTOfflineDownloader.start();return;}
  if(action==='offline-download-stop'){await MTOfflineDownloader.stop();return;}
  if(action==='offline-download-discard'){
    if(await openConfirmModal({title:'Видалити незавершене?',message:'Встановлена карта й інші дані залишаться.',confirmLabel:'Видалити',danger:true}))try{await MTOfflineDownloader.discard();}catch(_e){showToast('Не вдалося видалити незавершений файл');}return;
  }
  if(action==='offline-download-delete'&&await openConfirmModal({title:'Видалити офлайн-карту Дніпропетровської області?',message:'Заявки, точки, фото й налаштування залишаться.',confirmLabel:'Видалити',danger:true})){
    if(await MTOfflineDownloader.remove()){renderToolsScreen(toolsView);showToast('Офлайн-карту видалено');}else showToast('Не вдалося видалити офлайн-карту');
  }
}

;
// js/tools-diagnostics-ui.js
/* Diagnostic presentation and explicit result actions. Session state and network execution retain their existing owners. */
function toolsDiagnosticResultsHtml(){
  if(!toolsDiagnosticResult)return `<div class="card tools-status-card"><div class="tools-status-line"><span>Інтернет</span><strong>Перевірка не запускалась</strong></div><div class="tools-status-note" style="margin-top:6px;">Натисніть «Запустити діагностику».</div></div>`;
  const r=MTToolsCore.sanitizeDiagnosticResult(toolsDiagnosticResult);
  const internet=r.online&&r.internetStatus!=='offline'?'✅ Є':'❌ Немає';
  const speed=[[r.downloadMbps!==null?'Завантаження':null,r.downloadMbps!==null?`${r.downloadMbps} Мбіт/с`:null],[r.uploadMbps!==null?'Відвантаження':null,r.uploadMbps!==null?`${r.uploadMbps} Мбіт/с`:null]].filter(row=>row[0]);
  const actions=toolsDiagnosticContext?.ticketId||toolsDiagnosticContext?.editorContext
    ? `<button type="button" class="btn btn-accent" data-tools-action="save-diagnostics" style="flex:1;" ${toolsDiagnosticSaved?'disabled':''}>${toolsDiagnosticSaved?'✅ Збережено':'Зберегти в заявку'}</button>`
    : `<button type="button" class="btn" data-tools-action="attach-diagnostics" style="flex:1;">Прив'язати до адреси</button>`;
  return `<div class="card tools-status-card">
      <div class="tools-status-line"><span>Інтернет</span><strong>${internet}</strong></div>
      ${speed.map(row=>`<div class="tools-status-line"><span>${row[0]}</span><strong>${row[1]}</strong></div>`).join('')}
      ${speed.length?'':`<div class="tools-status-note" style="margin-top:6px;">Не вдалося виміряти швидкість</div>`}
      ${r.latencyMs!==null?`<div class="tools-status-note" style="margin-top:6px;">Відгук: ${r.latencyMs} мс</div>`:''}
    </div>
    <div class="row wrap"><button type="button" class="btn" data-tools-action="copy-diagnostics" style="flex:1;">📋 Скопіювати</button>${actions}</div>`;
}
function toolsSpeedTestHtml(){
  if(!toolsSpeedStatus&&!toolsSpeedController)return '';
  return `<div class="row wrap" style="margin-top:10px;align-items:center;gap:8px;"><span id="toolsSpeedStatus" class="tools-status-note">${escapeHtml(toolsSpeedStatus)}</span>${toolsSpeedController?'<button type="button" class="btn btn-sm" data-tools-action="cancel-speed-test">Скасувати</button>':''}</div>`;
}
function toolsDiagnosticsHtml(){
  return `${toolsBackButton()}${toolsContextHtml()}
    <button type="button" class="btn btn-accent btn-block" data-tools-action="run-diagnostics" id="toolsRunDiagnosticsBtn">▶ Запустити діагностику</button>
    <div id="toolsDiagnosticsResults" style="margin-top:12px;">${toolsDiagnosticResultsHtml()}</div>
    ${toolsSpeedTestHtml()}
    ${toolsReturnTab==='calculator'?'<button type="button" class="btn btn-accent btn-block" data-tools-action="return-to-ticket" style="margin-top:12px;">← Повернутися до заявки</button>':''}
    <div class="card" style="margin-top:12px;"><strong>Роутер</strong>
      <div class="tools-router-grid">${['192.168.0.1','192.168.1.1','192.168.100.1'].map(ip=>`<button type="button" class="btn" data-router-ip="${ip}">${ip}</button>`).join('')}</div>
      <div class="tools-status-note" style="margin-top:8px;">Натисніть адресу, щоб відкрити сторінку роутера.</div>
    </div>`;
}

function toolsProfileDiagnosticsHtml(list=[]){
  const profile=MTToolsCore.profileFromTickets(list),combined=[...toolsDiagnostics.filter(item=>item.profileId===profile.id),...list.flatMap(ticket=>MTToolsCore.sanitizeDiagnostics(ticket.diagnosticHistory||[]))],history=[...new Map(combined.map(item=>[item.id,item])).values()].sort((a,b)=>String(b.timestamp).localeCompare(String(a.timestamp)));
  const latest=history[0],previous=history[1],comparison=latest&&previous?MTToolsCore.diagnosticComparison(latest,previous):[];
  const historyHtml=history.slice(0,5).map(item=>{
    const result=item.result||{},metrics=[result.latencyMs!==null&&result.latencyMs!==undefined?`Відгук ${result.latencyMs} мс`:'',result.downloadMbps!==null&&result.downloadMbps!==undefined?`${result.downloadMbps} Mbps`:''].filter(Boolean).join(' · ');
    return `<div style="font-size:11.5px;color:var(--text-dim);margin-top:4px;">${escapeHtml(new Date(item.timestamp).toLocaleString('uk-UA'))}${metrics?` — ${escapeHtml(metrics)}`:''}</div>`;
  }).join('');
  const ids=escapeHtml(JSON.stringify(list.map(ticket=>ticket.id)));
  return `<div style="margin-top:10px;padding-top:10px;border-top:1px solid var(--border);">
    <div class="row between"><strong style="font-size:13px;">🛠 Діагностика</strong><button type="button" class="btn btn-sm abonent-diagnostics-btn" data-ids="${ids}">Запустити</button></div>
    ${latest?`<div style="font-size:12px;color:var(--text-dim);margin-top:7px;">Історія:</div>${historyHtml}${comparison.map(item=>`<div style="font-size:12px;margin-top:3px;">${escapeHtml(item.label)}: ${item.from} → ${item.to} ${item.unit}</div>`).join('')}`:'<div style="font-size:12px;color:var(--text-faint);margin-top:7px;">Збережених результатів немає</div>'}
  </div>`;
}
function toolsAttachDiagnostics(){
  const profiles=MTToolsCore.listProfiles(tickets);
  if(!profiles.length){showToast('Немає існуючих адрес для прив’язки');return;}
  openModal('Прив’язати діагностику',`<div class="field"><label>Пошук існуючої адреси</label><input type="search" id="toolsDiagnosticsProfileSearch" name="mt-internal-profile-search" role="searchbox" inputmode="search" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="Місто, вулиця, будинок, квартира або адреса"></div><div id="toolsDiagnosticsProfileChoices" style="max-height:52vh;overflow:auto;"></div>`,{onOpen:root=>{
    const input=document.getElementById('toolsDiagnosticsProfileSearch'),choices=document.getElementById('toolsDiagnosticsProfileChoices');
    const render=query=>{const needle=String(query||'').trim().toLocaleLowerCase('uk'),matches=profiles.filter(profile=>!needle||[profile.city,profile.street,profile.house,profile.apartment,profile.address].some(value=>String(value||'').toLocaleLowerCase('uk').includes(needle))).slice(0,100);choices.innerHTML=matches.map(profile=>`<button type="button" class="btn btn-block tools-profile-choice" data-profile-id="${escapeHtml(profile.id)}" style="margin-bottom:8px;text-align:left;justify-content:flex-start;">📍 ${escapeHtml(profile.address)}</button>`).join('')||'<div class="card">Нічого не знайдено.</div>';};
    render('');input.addEventListener('input',()=>render(input.value));root.addEventListener('click',event=>{const button=event.target.closest('.tools-profile-choice');if(!button)return;const profile=profiles.find(item=>item.id===button.dataset.profileId);toolsDiagnosticContext=profile?{...profile,ticketId:String(profile.tickets?.[0]?.id||'')}:null;closeModal();renderToolsScreen('diagnostics');});
  }});
}
function toolsDiagnosticTicketResult(result){
  // У заявку йде лише короткий результат: інтернет, швидкість і відгук.
  // Ресурси перевірки, IP і службові деталі лишаються поза історією заявки.
  const r=MTToolsCore.sanitizeDiagnosticResult(result);
  return {online:r.online,internetStatus:r.internetStatus,summaryStatus:r.summaryStatus,latencyMs:r.latencyMs,downloadMbps:r.downloadMbps,uploadMbps:r.uploadMbps};
}
async function toolsSaveCurrentDiagnostic(){
  if(!toolsDiagnosticResult||toolsDiagnosticSaved)return;
  const ticketId=String(toolsDiagnosticContext?.ticketId||''),ticket=ticketId?tickets.find(item=>String(item.id)===ticketId):null;
  const draft=toolsDiagnosticContext?.editorContext?toolsCalculatorDraft:null;
  if(!ticket&&!draft?.state){showToast('Заявку для збереження не знайдено');return;}
  const record=MTToolsCore.makeDiagnosticRecord(toolsDiagnosticTicketResult(toolsDiagnosticResult),toolsDiagnosticContext,toolsDiagnosticRunAt||new Date());
  const previousTicket=ticket&&Array.isArray(ticket.diagnosticHistory)?ticket.diagnosticHistory.slice():[];
  const previousDraft=draft?.state&&Array.isArray(draft.state.diagnosticHistory)?draft.state.diagnosticHistory.slice():[];
  if(ticket)ticket.diagnosticHistory=MTToolsCore.appendDiagnosticHistory(previousTicket,record);
  if(draft?.state){draft.state.diagnosticHistory=MTToolsCore.appendDiagnosticHistory(previousDraft,record);try{localStorage.setItem(MT_TOOLS_DRAFT_KEY,JSON.stringify(draft));}catch(_e){if(ticket)ticket.diagnosticHistory=previousTicket;draft.state.diagnosticHistory=previousDraft;showToast('Не вдалося зберегти діагностику в чернетку');return;}}
  if(!ticket||await saveTickets()){toolsDiagnosticSaved=true;showToast('Діагностику збережено в заявку');renderToolsScreen('diagnostics');}
  else{ticket.diagnosticHistory=previousTicket;if(draft?.state){draft.state.diagnosticHistory=previousDraft;try{localStorage.setItem(MT_TOOLS_DRAFT_KEY,JSON.stringify(draft));}catch(_e){}}}
}
async function toolsCopyDiagnostic(){
  if(!toolsDiagnosticResult)return;
  const report=MTToolsCore.diagnosticReport(toolsDiagnosticResult,toolsDiagnosticContext,toolsDiagnosticRunAt||new Date());
  try{await navigator.clipboard.writeText(report);showToast('Діагностику скопійовано');}catch(_e){showToast('Не вдалося скопіювати');}
}

;
// js/tools-diagnostics-network.js
/* Browser speed diagnostics. Loaded after tools-domain.js. */
async function runToolsDiagnostics(){
  if(toolsSpeedController)return;
  const button=document.getElementById('toolsRunDiagnosticsBtn');
  toolsSpeedController=new AbortController();toolsSpeedStatus='Перевірка інтернету…';toolsDiagnosticSaved=false;
  if(button){button.disabled=true;button.textContent='⏳ Повна діагностика…';}
  try{
    const network=await MTToolsCore.runBrowserDiagnostics({fetch,timeoutMs:5000,now:()=>performance.now(),navigatorOnline:navigator.onLine});
    if(toolsSpeedController.signal.aborted)return;
    const labels={prepare:'Підготовка оцінки швидкості…',latency:'Відгук…',download:'Швидкість завантаження…',upload:'Швидкість відвантаження…',processing:'Обробка результатів…'};
    let speed;
    try{speed=await MTToolsCore.runBrowserSpeedTest({fetch,signal:toolsSpeedController.signal,requestTimeoutMs:7000,totalTimeoutMs:20000,onProgress:stage=>{toolsSpeedStatus=labels[stage]||'Браузерна оцінка швидкості…';const node=document.getElementById('toolsSpeedStatus');if(node)node.textContent=toolsSpeedStatus;}});}
    catch(_error){speed={speedStatus:'error',summaryStatus:'warning',resources:[{label:'Браузерна оцінка швидкості',ok:false,state:'unavailable',detail:'Вимірювання недоступне'}]};}
    if(toolsSpeedController.signal.aborted||speed.speedStatus==='cancelled')return;
    toolsDiagnosticResult=MTToolsCore.mergeDiagnosticResults(network,speed);toolsDiagnosticRunAt=new Date();toolsSpeedStatus=speed.speedStatus==='success'?'Діагностику завершено':'Не вдалося виміряти швидкість';
  }finally{toolsSpeedController=null;if(toolsView==='diagnostics')renderToolsScreen('diagnostics');}
  if(toolsDiagnosticResult&&(toolsDiagnosticContext?.ticketId||toolsDiagnosticContext?.editorContext))await toolsSaveCurrentDiagnostic();
}
async function toolsRunSpeedTest(){
  if(toolsSpeedController)return;toolsSpeedController=new AbortController();toolsSpeedStatus='Підготовка…';renderToolsScreen('diagnostics');
  const labels={prepare:'Підготовка…',latency:'Відгук…',download:'Завантаження…',upload:'Відвантаження…',processing:'Обробка результатів…'};
  try{
    const result=await MTToolsCore.runBrowserSpeedTest({fetch,signal:toolsSpeedController.signal,requestTimeoutMs:7000,totalTimeoutMs:20000,onProgress:stage=>{toolsSpeedStatus=labels[stage]||'Вимірювання…';const node=document.getElementById('toolsSpeedStatus');if(node)node.textContent=toolsSpeedStatus;}});
    toolsDiagnosticResult=result;toolsDiagnosticRunAt=new Date();toolsDiagnosticSaved=false;
    toolsSpeedStatus=result.speedStatus==='success'?'Вимірювання завершено':result.speedStatus==='cancelled'?'Тест скасовано':'Не вдалося виміряти швидкість';
  }catch(_error){toolsSpeedStatus='Не вдалося виконати перевірку швидкості';}
  finally{toolsSpeedController=null;if(toolsView==='diagnostics')renderToolsScreen('diagnostics');}
  if(toolsView==='diagnostics'&&toolsDiagnosticResult?.speedStatus!=='cancelled'&&(toolsDiagnosticContext?.ticketId||toolsDiagnosticContext?.editorContext))await toolsSaveCurrentDiagnostic();
}
function toolsCancelSpeedTest(){if(!toolsSpeedController)return;toolsSpeedController?.abort();toolsSpeedStatus='Тест скасовується…';const node=document.getElementById('toolsSpeedStatus');if(node)node.textContent=toolsSpeedStatus;}

;
// js/tools-network-utils.js
/* Shared validation/formatting for the network tools (Пінг + Speedtest).
   Pure logic, no DOM: safe to unit-test in Node. UI strings stay human
   (the compact-tools contract: no protocol jargon in what the fitter sees). */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.MTNetUtils=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';

  const IPV4_RE=/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
  const HOSTNAME_RE=/^(?=.{1,253}$)(?!-)[a-z0-9-]{1,63}(?<!-)(\.(?!-)[a-z0-9_-]{1,63}(?<!-))*$/i;
  /* Values that must never be probed, fetched or passed anywhere. */
  const BANNED_SCHEME_RE=/^(?:javascript|data|file|blob|vbscript|about):/i;

  function isValidIPv4(value){
    const match=IPV4_RE.exec(String(value==null?'':value).trim());
    return !!match&&match.slice(1).every(part=>Number(part)<=255);
  }

  function isPrivateIPv4(value){
    const match=IPV4_RE.exec(String(value==null?'':value).trim());
    if(!match||match.slice(1).some(part=>Number(part)>255))return false;
    const first=Number(match[1]),second=Number(match[2]);
    if(first===10||first===127||first===0)return true;
    if(first===192&&second===168)return true;
    if(first===172&&second>=16&&second<=31)return true;
    if(first===169&&second===254)return true;
    return false;
  }

  function isValidIpv6(value){
    const text=String(value==null?'':value).trim().replace(/^\[|\]$/g,'');
    if(!text||!text.includes(':'))return false;
    try{new URL('http://['+text+']/');return true;}catch(_error){return false;}
  }

  function isPrivateIpv6(value){
    const text=String(value==null?'':value).trim().replace(/^\[|\]$/g,'').toLowerCase();
    return text==='::1'||text.startsWith('fe80:')||text.startsWith('fc')||text.startsWith('fd');
  }

  /* One entry point for the ping target field. Never throws. Returns
     {ok:true, kind, host, local, note?} or {ok:false, error:<human UA>}.
     kind: 'ipv4' | 'ipv6' | 'hostname' | 'local-ipv4' | 'local-ipv6'.
     URLs are reduced to their hostname (the path is ignored, not fetched);
     schemes that cannot be a network target are rejected outright. */
  function parseTargetInput(raw){
    let text=String(raw==null?'':raw).trim();
    if(!text)return{ok:false,error:'Введіть IP-адресу або домен'};
    if(BANNED_SCHEME_RE.test(text))return{ok:false,error:'Таке значення перевірити не можна. Введіть IP або домен'};
    if(/^[a-z][a-z0-9+.-]*:\/\//i.test(text)){
      let parsed=null;
      try{parsed=new URL(text);}catch(_error){return{ok:false,error:'Не вдалося розпізнати адресу. Введіть IP або домен'};}
      const host=parsed.hostname;
      if(!host)return{ok:false,error:'Не вдалося розпізнати домен. Введіть IP або домен'};
      const inner=parseTargetInput(host);
      const path=parsed.pathname&&parsed.pathname!=='/'?parsed.pathname:'';
      if(inner.ok&&path)inner.note='Перевіряється лише '+host+' (шлях "'+path+'" ігнорується)';
      return inner;
    }
    const hasBrackets=text.includes(']');
    let port=null;
    const portMatch=/^(.+):(\d{1,5})$/.exec(text);
    if(portMatch&&!hasBrackets){
      const left=portMatch[1].replace(/^\[|\]$/g,'');
      const portNum=Number(portMatch[2]);
      if(portNum>=1&&portNum<=65535&&(isValidIPv4(left)||HOSTNAME_RE.test(left))){
        text=left;port=String(portNum); // порт полезен только локальной HTTP-проверке
      }
    }
    const bare=text.replace(/^\[|\]$/g,'');
    if(IPV4_RE.test(bare)){
      if(!isValidIPv4(bare))return{ok:false,error:'Некоректна IPv4-адреса'};
      const local=isPrivateIPv4(bare);
      const result={ok:true,kind:local?'local-ipv4':'ipv4',host:bare,local};
      if(port)result.port=port;
      return result;
    }
    if(bare.includes(':')||hasBrackets){
      if(!isValidIpv6(bare))return{ok:false,error:'Некоректна IPv6-адреса'};
      const local=isPrivateIpv6(bare);
      return{ok:true,kind:local?'local-ipv6':'ipv6',host:bare,local};
    }
    /* Digit-only dotted values (1.2.3, 1.2.3.4.5) are broken IPs, not hostnames. */
    if(/^\d+(\.\d+)+$/.test(bare))return{ok:false,error:'Некоректна IPv4-адреса'};
    if(!HOSTNAME_RE.test(text))return{ok:false,error:'Некоректний домен або IP. Приклади: 1.1.1.1, google.com'};
    const result={ok:true,kind:'hostname',host:text.toLowerCase(),local:false};
    if(port)result.port=port;
    return result;
  }

  /* The external probe service never sees the phone's LAN: callers must route
     local targets to the local device check instead. This predicate is the
     single source of that decision. */
  function isLocalTarget(parsed){return !!parsed&&parsed.ok===true&&parsed.local===true;}

  const MS_SCALE=['мс','с'];
  function formatMs(value){
    if(!Number.isFinite(value))return '—';
    if(value>=1000)return (value/1000).toFixed(value>=10000?0:1).replace('.',',')+' с';
    return String(Math.round(value))+' мс';
  }

  /* Engine reports bits per second; the UI speaks Мбіт/с. */
  function bpsToMbps(bps){
    if(!Number.isFinite(bps)||bps<=0)return null;
    return Math.round(bps/1e6*10)/10;
  }

  return{IPV4_RE,HOSTNAME_RE,isValidIPv4,isPrivateIPv4,isValidIpv6,isPrivateIpv6,parseTargetInput,isLocalTarget,formatMs,bpsToMbps};
});

;
// js/tools-ping.js
/* Пінг: execution logic only, no DOM.
   - external target → the Globalping community probes (PROBE → TARGET, anonymous free tier);
   - local/private target → a direct device check from this phone (PHONE → DEVICE), which is a
     reachability+latency probe, NOT a protocol-level echo; the UI must never claim otherwise.
   - preset public targets → continuous HTTPS monitoring from this phone (tools-ping-ui «Нагляд»).
   All network I/O goes through an injected fetch so tests run fully offline. */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.MTPing=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';

  const API_BASE='https://api.globalping.org/v1';
  /* Пресетні публічні цілі перевіряються НАПРЯМУКУ з телефону через HTTPS:
     жодного стороннього сервісу, жодних крос-доменних сюрпризів, працює завжди.
     Це перевірка доступності (HTTP/HTTPS), а не ICMP-пінг — UI чесно це
     називає (у «Деталі»). Решта цілей — через Globalping (зовнішні вузли). */
  const DIRECT_HOSTS={'1.1.1.1':'https://1.1.1.1/','1.0.0.1':'https://1.0.0.1/','8.8.8.8':'https://8.8.8.8/','8.8.4.4':'https://8.8.4.4/','google.com':'https://google.com/generate_204','dns.google':'https://dns.google/'};
  const DIRECT_ATTEMPTS=3, DIRECT_TIMEOUT_MS=4000;
  /* A few sensible European vantage points; the probe network picks an
     available probe per country (never a hardcoded probe id). Ukraine first,
     then two nearby European countries; if none of them is available the API
     call falls back to three probes worldwide. */
  const PROBE_LOCATIONS=[{country:'UA',limit:1},{country:'PL',limit:1},{country:'DE',limit:1}];
  /* Нагляд (безперервний моніторинг): ціль ~1 проба/с, таймаут проби ~3.5 с,
     «помітно високий» пінг для жовтого рядка. */
  const MONITOR_INTERVAL_MS=1000, MONITOR_TIMEOUT_MS=3500, MONITOR_SLOW_MS=400;

  function countryName(code){
    return COUNTRY_NAMES[String(code||'').toUpperCase()]||String(code||'').toUpperCase();
  }

  function sleep(ms,signal){
    return new Promise(resolve=>{
      const timer=setTimeout(resolve,ms);
      if(signal)signal.addEventListener('abort',()=>{clearTimeout(timer);resolve();},{once:true});
    });
  }

  /* Сон, який переривається сигналом; слухач знімається завжди — без витоків
     під час багатогодинного моніторингу. */
  function sleepInterruptible(ms,signal){
    return new Promise(resolve=>{
      if(signal&&signal.aborted)return resolve();
      const timer=setTimeout(done,ms);
      function done(){clearTimeout(timer);if(signal)signal.removeEventListener('abort',done);resolve();}
      if(signal)signal.addEventListener('abort',done,{once:true});
    });
  }

  function createMonitorStats(){
    return{total:0,success:0,failed:0,minMs:null,avgMs:null,maxMs:null,sumMs:0,lossPct:0};
  }
  /* Одна спроба оновлює агрегати всієї сесії (DOM-обмеження на журнал не
     впливає: лічильники рахують усі спроби від старту). */
  function recordMonitorAttempt(stats,ok,ms){
    stats.total++;
    if(ok&&ms!=null){
      stats.success++;
      stats.sumMs+=ms;
      stats.minMs=stats.minMs==null?ms:Math.min(stats.minMs,ms);
      stats.maxMs=stats.maxMs==null?ms:Math.max(stats.maxMs,ms);
      stats.avgMs=Math.round(stats.sumMs/stats.success);
    }else stats.failed++;
    stats.lossPct=stats.total?Math.round(stats.failed/stats.total*1000)/10:0;
    return stats;
  }
  function snapshotMonitorStats(stats){
    return{total:stats.total,success:stats.success,failed:stats.failed,minMs:stats.minMs,avgMs:stats.avgMs,maxMs:stats.maxMs,lossPct:stats.lossPct};
  }

  /* Одна проба нагляду → мс або null (мережева помилка/таймаут — НЕ фатальна
     помилка сесії, просто «Немає відповіді»). */
  async function monitorProbe(host,options={}){
    const fetchFn=options.fetch||globalThis.fetch,signal=options.signal;
    const now=options.now||Date.now;
    const timeoutMs=Math.max(300,Number(options.timeoutMs)||MONITOR_TIMEOUT_MS);
    const url=DIRECT_HOSTS[host]||('https://'+host+'/');
    const reqController=typeof AbortController==='function'?new AbortController():null;
    const timer=setTimeout(()=>reqController&&reqController.abort(),timeoutMs);
    const onAbort=()=>reqController&&reqController.abort();
    if(signal)signal.addEventListener('abort',onAbort,{once:true});
    const started=now();
    try{
      /* no-cors: потрібен лише факт відповіді та час — opaque-відповідь
         підходить і не вимагає від цілі спеціальних дозволів */
      const response=await fetchFn(url,{cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',mode:'no-cors',signal:reqController?reqController.signal:undefined});
      if(!response)throw new Error('no response');
      return Math.max(1,now()-started);
    }catch(_error){return null;}
    finally{
      clearTimeout(timer);
      if(signal)signal.removeEventListener('abort',onAbort);
    }
  }

  /* Безперервний нагляд: одна проба → пауза до повної секунди → наступна.
     Жодних перекритих запитів, жодного busy-loop; цикл живе поки сигнал
     активний. Мережеві збої/таймаути/офлайн лише рахуються — сесія триває
     до «Зупинити» (abort знімає поточну пробу БЕЗ запису «Немає відповіді»). */
  async function runMonitor(host,options={}){
    const signal=options.signal;
    const intervalMs=Math.max(50,Number(options.intervalMs)||MONITOR_INTERVAL_MS);
    const timeoutMs=Math.max(300,Number(options.timeoutMs)||MONITOR_TIMEOUT_MS);
    const onAttempt=options.onAttempt||function(){};
    const now=options.now||Date.now;
    const stats=createMonitorStats();
    let seq=0;
    while(!signal||!signal.aborted){
      const started=now();
      seq++;
      const ms=await monitorProbe(host,{fetch:options.fetch,signal,timeoutMs,now});
      if(signal&&signal.aborted)break; /* ручний Stop не зараховується */
      recordMonitorAttempt(stats,ms!=null,ms);
      onAttempt({seq,ok:ms!=null,ms:ms==null?null:ms,stats:snapshotMonitorStats(stats)});
      const elapsed=now()-started;
      const wait=intervalMs-elapsed;
      if(wait>0)await sleepInterruptible(wait,signal);
    }
    return snapshotMonitorStats(stats);
  }

  const COUNTRY_NAMES={UA:'Україна',PL:'Польща',DE:'Німеччина',CZ:'Чехія',SK:'Словаччина',RO:'Румунія',HU:'Угорщина',MD:'Молдова',LT:'Литва',LV:'Латвія',EE:'Естонія',AT:'Австрія',NL:'Нідерланди',BE:'Бельгія',FR:'Франція',GB:'Велика Британія',FI:'Фінляндія',SE:'Швеція',NO:'Норвегія',DK:'Данія',IT:'Італія',ES:'Іспанія',PT:'Португалія',BG:'Болгарія',RS:'Сербія',US:'США',CA:'Канада'};
  const POLL_INTERVAL_MS=1000, POLL_DEADLINE_MS=25000;

  function countryName(code){
    return COUNTRY_NAMES[String(code||'').toUpperCase()]||String(code||'').toUpperCase();
  }

  function sleep(ms,signal){
    return new Promise(resolve=>{
      const timer=setTimeout(resolve,ms);
      if(signal)signal.addEventListener('abort',()=>{clearTimeout(timer);resolve();},{once:true});
    });
  }

  async function readJson(fetchFn,url,init){
    let response,body=null;
    try{response=await fetchFn(url,init);}
    catch(error){return{networkError:error,aborted:!!(init&&init.signal&&init.signal.aborted)};}
    try{body=await response.json();}catch(_error){}
    return{status:response.status,ok:response.ok,body};
  }

  /* POST the measurement; on "no probes in those countries" retry worldwide. */
  async function createMeasurement(fetchFn,host,signal){
    const base={type:'ping',target:host,measurementOptions:{packets:3}};
    let attempt=await readJson(fetchFn,API_BASE+'/measurements',{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify(Object.assign({limit:3,locations:PROBE_LOCATIONS},base)),signal});
    if(attempt.networkError)return attempt;
    if(!attempt.ok&&(attempt.status===400||attempt.status===422)){
      attempt=await readJson(fetchFn,API_BASE+'/measurements',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify(Object.assign({limit:3},base)),signal});
    }
    return attempt;
  }

  async function pollMeasurement(fetchFn,id,signal){
    const deadline=Date.now()+POLL_DEADLINE_MS;
    while(Date.now()<deadline){
      await sleep(POLL_INTERVAL_MS,signal);
      if(signal&&signal.aborted)return{aborted:true};
      const attempt=await readJson(fetchFn,API_BASE+'/measurements/'+encodeURIComponent(id),{signal});
      if(attempt.networkError)return attempt;
      if(!attempt.ok)return{status:attempt.status,ok:false};
      if(attempt.body&&attempt.body.status==='in-progress')continue;
      return{ok:true,measurement:attempt.body};
    }
    return{ok:false,timeout:true};
  }

  /* Defensive normalization: the probe payload is untrusted input.
     stats.avg is the round-trip average in ms; loss arrives as a percent. */
  function normalizeMeasurement(measurement){
    const rows=[],summarySamples=[];
    for(const entry of (measurement&&measurement.results)||[]){
      const probe=entry&&entry.probe||{},result=entry&&entry.result||{};
      const label=countryName(probe.country);
      const where=[probe.city,probe.network].filter(Boolean).join(' · ');
      if(result.status&&result.status!=='done'){
        rows.push({label,where,failed:true,error:String(result.error||result.status||'')});
        continue;
      }
      const stats=result.stats||{};
      const avg=Number(stats.avg),min=Number(stats.min),max=Number(stats.max);
      let lossPct=null;
      if(typeof stats.loss==='number')lossPct=Math.round(stats.loss);
      else if(Number.isFinite(Number(stats.drops))&&Number(stats.total)>0)lossPct=Math.round(100*Number(stats.drops)/Number(stats.total));
      if(!Number.isFinite(avg)){rows.push({label,where,failed:true,error:'порожня відповідь'});continue;}
      summarySamples.push({avg,min:Number.isFinite(min)?min:avg,max:Number.isFinite(max)?max:avg,lossPct});
      rows.push({label,where,avgMs:Math.round(avg),minMs:Number.isFinite(min)?Math.round(min):null,maxMs:Number.isFinite(max)?Math.round(max):null,lossPct,failed:false});
    }
    let summary=null;
    if(summarySamples.length){
      const avgs=summarySamples.map(item=>item.avg);
      summary={
        minMs:Math.round(Math.min(...summarySamples.map(item=>item.min))),
        avgMs:Math.round(avgs.reduce((sum,value)=>sum+value,0)/avgs.length),
        maxMs:Math.round(Math.max(...summarySamples.map(item=>item.max))),
        lossPct:Math.max(...summarySamples.map(item=>item.lossPct==null?0:item.lossPct))
      };
    }
    return{rows,summary};
  }

  /* External (public target) check. The phone's connection quality is NOT
     what this measures — it measures the target from the probe network. */
  async function runExternal(host,options={}){
    const fetchFn=options.fetch||globalThis.fetch,signal=options.signal;
    const created=await createMeasurement(fetchFn,host,signal);
    if(created.aborted)return{ok:false,cancelled:true};
    if(created.networkError)return{ok:false,error:'Сервіс зовнішньої перевірки недоступний: запит не пройшов (мережа, VPN або блокувальник контенту). Спробуйте ще раз або перевірте пресетні цілі',detail:API_BASE+' · '+(created.networkError&&created.networkError.message||'network error')};
    if(created.status===429||created.status===403)return{ok:false,error:'Занадто багато перевірок поспіль. Спробуйте за кілька хвилин'};
    if(!created.ok||!created.body||!created.body.id)return{ok:false,error:'Не вдалося розпочати зовнішню перевірку',detail:'HTTP '+created.status};
    const polled=await pollMeasurement(fetchFn,created.body.id,signal);
    if(polled.aborted)return{ok:false,cancelled:true};
    if(polled.networkError)return{ok:false,error:'Сервіс зовнішньої перевірки недоступний',detail:String(polled.networkError&&polled.networkError.message||'')};
    if(polled.timeout)return{ok:false,error:'Час очікування зовнішньої перевірки вичерпано',detail:'poll deadline'};
    if(!polled.ok)return{ok:false,error:'Сервіс зовнішньої перевірки недоступний',detail:'HTTP '+polled.status};
    const normalized=normalizeMeasurement(polled.measurement);
    if(!normalized.rows.length)return{ok:false,error:'Зовнішні вузли не відповіли',detail:'empty results'};
    return Object.assign({ok:true},normalized);
  }

  /* Local device (router/ONU) reachability from THIS phone over the home
     network. Browsers gate such requests behind a permission; a denial is
     indistinguishable from "no answer" here, so the UI wording covers both. */
  async function runLocal(host,options={}){
    const fetchFn=options.fetch||globalThis.fetch,timeoutMs=Math.max(500,Number(options.timeoutMs)||3000);
    const controller=typeof AbortController==='function'?new AbortController():null;
    const timer=setTimeout(()=>controller&&controller.abort(),timeoutMs);
    if(options.signal)options.signal.addEventListener('abort',()=>controller&&controller.abort(),{once:true});
    const target=(host.includes(':')?'['+host+']':host)+(options.port?':'+options.port:'');
    const started=Date.now();
    try{
      const init={mode:'no-cors',cache:'no-store',signal:controller?controller.signal:undefined};
      try{init.targetAddressSpace='local';}catch(_error){}
      await fetchFn('http://'+target+'/',init);
      return{ok:true,ms:Date.now()-started,kind:'local'};
    }catch(error){
      if(options.signal&&options.signal.aborted)return{ok:false,cancelled:true};
      if(controller&&controller.signal.aborted)return{ok:false,error:'Пристрій не відповів ('+Math.round(timeoutMs/1000)+' с)',detail:'timeout'};
      return{ok:false,error:'Пристрій не відповідає',detail:String(error&&error.message||error)};
    }finally{clearTimeout(timer);}
  }

  /* Пряма HTTPS-перевірка з цього телефону: N спроб, час до відповіді.
     Розумні DNS/IP мають валідні TLS-сертифікати з IP-SAN (1.1.1.1, 8.8.8.8),
     google.com відповідає 204 на /generate_204 — статус не важливий, важливий
     факт відповіді та час. */
  async function runDirectHttps(host,options={}){
    const fetchFn=options.fetch||globalThis.fetch,signal=options.signal;
    const url=DIRECT_HOSTS[host]||('https://'+host+'/');
    const attempts=Math.max(1,Number(options.attempts)||DIRECT_ATTEMPTS);
    const timeoutMs=Math.max(500,Number(options.timeoutMs)||DIRECT_TIMEOUT_MS);
    const times=[];
    for(let index=0;index<attempts;index++){
      if(signal&&signal.aborted)return{ok:false,cancelled:true};
      const reqController=typeof AbortController==='function'?new AbortController():null;
      const timer=setTimeout(()=>reqController&&reqController.abort(),timeoutMs);
      const onAbort=()=>reqController&&reqController.abort();
      if(signal)signal.addEventListener('abort',onAbort,{once:true});
      const started=Date.now();
      try{
        /* no-cors: потрібен лише факт відповіді та час — opaque-відповідь
           підходить і не вимагає від цілі спеціальних дозволів */
        const response=await fetchFn(url,{cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',mode:'no-cors',signal:reqController?reqController.signal:undefined});
        if(!response)throw new Error('no response');
        times.push(Date.now()-started);
      }catch(_error){/* спроба не пройшла — рахуємо як без відповіді */}
      finally{
        clearTimeout(timer);
        if(signal)signal.removeEventListener('abort',onAbort);
      }
    }
    if(signal&&signal.aborted)return{ok:false,cancelled:true};
    if(!times.length){
      return{ok:false,error:'Ціль не відповіла на HTTPS-запити з цього телефону ('+attempts+' спроб)',detail:url};
    }
    return{
      ok:true,kind:'direct',url,
      attempts,success:times.length,
      minMs:Math.min(...times),
      avgMs:Math.round(times.reduce((sum,value)=>sum+value,0)/times.length),
      maxMs:Math.max(...times)
    };
  }

  /* Router used by the UI: a local/private target NEVER goes to the external
     probe service — it goes to the direct device check instead. Preset
     public targets go to the direct-from-phone HTTPS check (reliable, no
     third-party service); everything else goes to the external probe network. */
  async function run(host,options={}){
    const utils=options.utils||(typeof MTNetUtils!=='undefined'?MTNetUtils:null);
    const parsed=utils.parseTargetInput(host);
    if(!parsed.ok)return{ok:false,invalid:true,error:parsed.error};
    const normalized=String(parsed.host).toLowerCase();
    if(parsed.local){
      const runOptions=Object.assign({},options,{port:parsed.port||null});
      return runLocal(parsed.host,runOptions);
    }
    if(!options.noDirect&&Object.prototype.hasOwnProperty.call(DIRECT_HOSTS,normalized)){
      const direct=await runDirectHttps(normalized,options);
      if(direct.ok)direct.host=normalized;
      return direct;
    }
    return runExternal(parsed.host,options);
  }

  return{API_BASE,PROBE_LOCATIONS,DIRECT_HOSTS,MONITOR_INTERVAL_MS,MONITOR_TIMEOUT_MS,MONITOR_SLOW_MS,countryName,createMeasurement,pollMeasurement,normalizeMeasurement,runExternal,runLocal,runDirectHttps,createMonitorStats,recordMonitorAttempt,runMonitor,run};
});

;
// js/tools-ping-ui.js
/* Пінг: презентація і стан екрана. Головний режим — «Нагляд»: безперервні
   HTTPS-проби з цього телефону (~1/с) з live-журналом і статистикою сесії;
   пропадання інтернету лише рахується і НЕ зупиняє моніторинг. Разові
   перевірки (Globalping для довільних цілей, локальні пристрої) працюють
   як і раніше. Стан сесій живе тут; tools-domain лише рендерить екран. */
let toolsPingState=null;   // разові перевірки (external/local/direct one-shot)
let toolsPingMonitor=null; // сесія нагляду {running,controller,host,stats}

function toolsPingHtml(){
  const st=toolsPingState||{},mon=toolsPingMonitor||{};
  const running=!!mon.running||!!(st&&st.running); // «Зупинити» і під час разової перевірки
  const repeat=!running&&mon.host!=null;
  return `${toolsBackButton()}
  <div class="card">
    <strong>Ціль перевірки</strong>
    <div class="field" style="margin-top:6px;"><input type="text" id="toolsPingTarget" inputmode="url" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="1.1.1.1 або google.com" value="${escapeHtml(st.target||mon.host||'')}"></div>
    <div class="tools-router-grid" style="margin-top:8px;">
      <button type="button" class="btn" data-tools-action="ping-preset" data-ping-preset="1.1.1.1">1.1.1.1</button>
      <button type="button" class="btn" data-tools-action="ping-preset" data-ping-preset="8.8.8.8">8.8.8.8</button>
      <button type="button" class="btn" data-tools-action="ping-preset" data-ping-preset="google.com">google.com</button>
    </div>
    <div id="toolsPingAction" style="margin-top:10px;">${toolsPingActionButtonHtml(running,repeat)}</div>
    ${mon.running?`<div class="tools-status-note" style="margin-top:8px;">Нагляд за <strong>${escapeHtml(mon.host)}</strong> — орієнтовно раз на секунду.</div>`:''}
  </div>
  <div class="card" style="margin-top:12px;">
    <div id="toolsPingStats">${toolsPingStatsHtml(mon.stats)}</div>
  </div>
  <div class="card" style="margin-top:12px;">
    <div id="toolsPingLog" class="tools-ping-log" aria-live="polite"></div>
  </div>
  <div id="toolsPingResults" style="margin-top:12px;">${toolsPingResultsHtml(st.last)}</div>
  <details class="card" style="margin-top:12px;">
    <summary class="tools-status-note">Деталі</summary>
    <div class="tools-status-note" style="margin-top:6px;">Пресетні цілі (1.1.1.1, 8.8.8.8, google.com тощо) перевіряються безперервно з цього телефону через HTTPS: це перевірка доступності, а не ICMP-пінг; час у рядку — час відповіді сервера.</div>
    <div class="tools-status-note" style="margin-top:4px;">Зовнішня перевірка довільних цілей виконується через Globalping — мережу відкритих вузлів. Ціль перевірки бачать ці вузли.</div>
    <div class="tools-status-note" style="margin-top:4px;">Для локальних адрес (192.168.x.x, 10.x.x.x) Android може запросити дозвіл на доступ до локальної мережі.</div>
  </details>`;
}
function toolsPingActionButtonHtml(running,repeat){
  if(running)return '<button type="button" class="btn btn-block" data-tools-action="ping-stop">■ Зупинити</button>';
  return `<button type="button" class="btn btn-accent btn-block" data-tools-action="ping-start">${repeat?'▶ Почати знову':'▶ Почати моніторинг'}</button>`;
}

/* Статистика всієї сесії (усі спроби від старту, навіть ті, чиї рядки вже
   прибрані з журналу). Min/avg/max — тільки по успішних відповідях. */
function toolsPingStatsHtml(stats){
  if(!stats)return '<div class="tools-status-note">Моніторинг ще не запускався. Виберіть ціль і натисніть «Почати моніторинг» — відповіді з’являтимуться у журналі приблизно раз на секунду.</div>';
  const cell=(label,value)=>`<div class="tools-status-note">${label}<br><strong style="font-size:15px;color:var(--text);">${value}</strong></div>`;
  return `<div class="tools-router-grid">
      ${cell('Перевірок',stats.total)}
      ${cell('Успішних',stats.success)}
      ${cell('Без відповіді',stats.failed)}
      ${cell('Втрати',stats.lossPct+'%')}
      ${cell('Мін',stats.minMs==null?'—':stats.minMs+' мс')}
      ${cell('Сер',stats.avgMs==null?'—':stats.avgMs+' мс')}
      ${cell('Макс',stats.maxMs==null?'—':stats.maxMs+' мс')}
    </div>`;
}

/* Live-журнал: рядок з'являється одразу після спроби; у DOM тримаємо останні
   ~100 рядків (старі прибираємо), автоскрол працює лише коли читач унизу. */
function toolsPingLogCap(logEl,max){
  let removed=0;
  while(logEl.children.length>max){logEl.removeChild(logEl.firstChild);removed++;}
  return removed;
}
function toolsPingLogShouldStick(logEl){
  return logEl.scrollTop+logEl.clientHeight>=logEl.scrollHeight-40;
}
function toolsPingMonitorAppendRow(logEl,host,entry){
  const stick=logEl.children.length===0||toolsPingLogShouldStick(logEl);
  const line=document.createElement('div');
  line.className='tools-ping-line '+(entry.ok?(entry.ms>=MTPing.MONITOR_SLOW_MS?'tools-ping-slow':'tools-ping-ok'):'tools-ping-fail');
  line.textContent=entry.ok?('#'+entry.seq+' Відповідь від '+host+': '+entry.ms+' мс'):('#'+entry.seq+' Немає відповіді');
  logEl.appendChild(line);
  toolsPingLogCap(logEl,100);
  if(stick)logEl.scrollTop=logEl.scrollHeight;
}

function toolsPingResultsHtml(last){
  if(!last)return '<div class="card tools-status-card"><div class="tools-status-note">Перевірку ще не запускали.</div></div>';
  const result=last.result||{};
  if(!result.ok){
    const detail=result.detail?`<div class="tools-status-note" style="margin-top:4px;">Технічні подробиці: ${escapeHtml(String(result.detail).slice(0,160))}</div>`:'';
    return `<div class="card tools-status-card"><div class="tools-status-line"><span>${escapeHtml(last.target)}</span><strong>❌</strong></div><div class="tools-status-note" style="margin-top:6px;">${escapeHtml(result.error||'Не вдалося виконати перевірку')}</div>${detail}</div>`;
  }
  if(last.kind==='local'){
    const head=result.ok
      ?`<div class="tools-status-line"><span>Пристрій у мережі</span><strong>✅ Так</strong></div>
        <div class="tools-status-note" style="margin-top:6px;">Відгук: ~${Math.round(result.ms)} мс</div>`
      :'<div class="tools-status-line"><span>Пристрій у мережі</span><strong>❌ Не відповідає</strong></div>';
    return `<div class="card tools-status-card">${head}<div class="tools-status-note" style="margin-top:6px;">Перевірено з цього телефону. Це перевірка доступності пристрою, а не пакетний відгук мережі.</div></div>`;
  }
  if(last.kind==='direct'){
    if(!result.ok){
      const detail=result.detail?`<div class="tools-status-note" style="margin-top:4px;">Технічні подробиці: ${escapeHtml(String(result.detail).slice(0,160))}</div>`:'';
      return `<div class="card tools-status-card"><div class="tools-status-line"><span>${escapeHtml(last.target)}</span><strong>❌</strong></div><div class="tools-status-note" style="margin-top:6px;">${escapeHtml(result.error||'Ціль не відповіла')}</div>${detail}<div class="tools-status-note" style="margin-top:6px;">HTTPS-перевірка з цього телефону (не ICMP-пінг).</div></div>`;
    }
    const failed=result.attempts-result.success;
    return `<div class="card tools-status-card">
      <div class="tools-status-line"><span>${escapeHtml(last.target)}</span><strong>✅ Доступний</strong></div>
      <div class="tools-status-note" style="margin-top:4px;">Успішних спроб: ${result.success}/${result.attempts}${failed?` (без відповіді: ${failed})`:''}</div>
      <div class="tools-router-grid" style="margin-top:10px;">
        <div class="tools-status-note">Мін<br><strong style="font-size:15px;color:var(--text);">${Math.round(result.minMs)} мс</strong></div>
        <div class="tools-status-note">Сер<br><strong style="font-size:15px;color:var(--text);">${Math.round(result.avgMs)} мс</strong></div>
        <div class="tools-status-note">Макс<br><strong style="font-size:15px;color:var(--text);">${Math.round(result.maxMs)} мс</strong></div>
      </div>
      <div class="tools-status-note" style="margin-top:8px;">HTTPS-перевірка з цього телефону — час відповіді сервера, не ICMP-пінг.</div>
    </div>`;
  }
  const rows=(result.rows||[]).map(row=>{
    if(row.failed)return `<div class="tools-status-line"><span>${escapeHtml(row.label)}${row.where?` <span class="tools-status-note">· ${escapeHtml(row.where)}</span>`:''}</span><strong>— не відповів</strong></div>`;
    const loss=row.lossPct==null?'':` · втрати ${row.lossPct}%`;
    return `<div class="tools-status-line"><span>${escapeHtml(row.label)}${row.where?` <span class="tools-status-note">· ${escapeHtml(row.where)}</span>`:''}</span><strong>${Math.round(row.avgMs)} мс${loss}</strong></div>`;
  }).join('');
  const summary=result.summary?`<div class="tools-router-grid" style="margin-top:10px;">
      <div class="tools-status-note">Мін<br><strong style="font-size:15px;color:var(--text);">${Math.round(result.summary.minMs)} мс</strong></div>
      <div class="tools-status-note">Сер<br><strong style="font-size:15px;color:var(--text);">${Math.round(result.summary.avgMs)} мс</strong></div>
      <div class="tools-status-note">Макс<br><strong style="font-size:15px;color:var(--text);">${Math.round(result.summary.maxMs)} мс</strong></div>
      <div class="tools-status-note">Втрати<br><strong style="font-size:15px;color:var(--text);">${result.summary.lossPct}%</strong></div>
    </div>`:'';
  return `<div class="card tools-status-card">
      <div class="tools-status-line"><span>${escapeHtml(last.target)}</span><strong>${result.summary?'✅':'⚠️ частково'}</strong></div>
      ${rows}
      ${summary}
      <div class="tools-status-note" style="margin-top:8px;">Виміряно зовнішніми вузлами Globalping — не з цього телефону.</div>
    </div>`;
}

function toolsPingMonitorStart(host){
  if(toolsPingMonitor&&toolsPingMonitor.running)return;
  if(typeof MTPing==='undefined'||typeof MTPing.runMonitor!=='function'){showToast('Службовий модуль недоступний');return;}
  /* Нова сесія нагляду — чистий екран: one-shot-стан нейтралізуємо, щоб стара
     ціль/результат разової перевірки не змішувалися з новим моніторингом
     (поле показує host монітора, стара картка результату не показується). */
  const st1=toolsPingState;
  if(st1&&st1.running&&st1.controller)st1.controller.abort(); // на випадок залишеної разової перевірки
  toolsPingState={running:false,controller:null,target:host,last:null};
  const controller=typeof AbortController==='function'?new AbortController():null;
  toolsPingMonitor={running:true,controller,host,stats:MTPing.createMonitorStats()};
  if(toolsPingViewActive())renderToolsScreen('ping'); // нова чиста сесія: порожній журнал, нульова статистика
  const logEl=document.getElementById('toolsPingLog'),statsEl=document.getElementById('toolsPingStats');
  MTPing.runMonitor(host,{
    fetch:(typeof fetch==='function')?fetch:undefined, // vm/тести: той самий глобальний fetch, що бачить UI
    signal:controller?controller.signal:null,
    intervalMs:MTPing.MONITOR_INTERVAL_MS,
    timeoutMs:MTPing.MONITOR_TIMEOUT_MS,
    onAttempt:entry=>{
      const st=toolsPingMonitor;
      if(!st||st.controller!==controller)return; // застаріла сесія після Stop
      st.stats=entry.stats;
      if(logEl)toolsPingMonitorAppendRow(logEl,st.host,entry);
      if(statsEl)statsEl.innerHTML=toolsPingStatsHtml(entry.stats);
    }
  }).then(()=>{
    const st=toolsPingMonitor;
    if(st&&st.controller===controller){st.running=false;st.controller=null;toolsPingRefreshAction();}
  });
}
/* Оновлюємо лише кнопку — журнал і статистика лишаються на екрані. */
function toolsPingRefreshAction(){
  const container=document.getElementById('toolsPingAction');
  if(container)container.innerHTML=toolsPingActionButtonHtml(!!(toolsPingMonitor&&toolsPingMonitor.running),!!(toolsPingMonitor&&toolsPingMonitor.host));
}
async function toolsPingStart(){
  if(toolsPingMonitor&&toolsPingMonitor.running)return;
  const input=document.getElementById('toolsPingTarget');
  const raw=input?input.value:'';
  const utils=typeof MTNetUtils!=='undefined'?MTNetUtils:null;
  const parsed=utils?utils.parseTargetInput(raw):{ok:false,error:'Службовий модуль недоступний'};
  if(!parsed.ok){showToast(parsed.error||'Некоректна адреса');return;}
  const directHosts=typeof MTPing!=='undefined'&&MTPing.DIRECT_HOSTS?MTPing.DIRECT_HOSTS:null;
  if(!parsed.local&&directHosts&&Object.prototype.hasOwnProperty.call(directHosts,parsed.host)){
    toolsPingMonitorStart(parsed.host); // безперервний нагляд
    return;
  }
  await toolsPingRunOnce(raw,parsed); // локальні та довільні публічні цілі — як раніше
}
async function toolsPingRunOnce(raw,parsed){
  if(typeof navigator!=='undefined'&&navigator.onLine===false){showToast('Немає з\'єднання — перевірка потребує інтернету');return;}
  /* Разова перевірка деактивує відображуваний стан старого нагляду (host/stats),
     щоб завершений моніторинг не впливав на one-shot UI і кнопку Stop. */
  toolsPingMonitor={running:false,controller:null,host:null,stats:null};
  const controller=typeof AbortController==='function'?new AbortController():null;
  toolsPingState={running:true,controller,target:parsed.host,last:toolsPingState&&toolsPingState.last};
  renderToolsScreen('ping');
  const fetchImpl=(typeof fetch==='function')?fetch:null;
  /* run() валидирует сам — передаём сырой ввод, чтобы порт ( host:8080 ) дошёл до локальной проверки */
  const result=await MTPing.run(raw,{fetch:fetchImpl,signal:controller?controller.signal:null});
  if(!toolsPingState||toolsPingState.controller!==controller)return; // сесію замінено (старт монітора) — не перезаписуємо
  toolsPingState={running:false,controller:null,target:parsed.host,last:{kind:parsed.local?'local':(result.kind==='direct'?'direct':'external'),target:parsed.host,result}};
  if(toolsPingViewActive()){
    renderToolsScreen('ping');
    if(result.ok)showToast('Перевірку завершено');
  }
  /* екран закрили (leave) або сесію замінили — результат просто не малюємо */
}
function toolsPingStop(){
  /* Stop діє на РЕАЛЬНО активну операцію, а не на залишковий стан:
     активний one-shot → перерисовка one-shot UI; активний нагляд → лише
     кнопка (журнал і статистика лишаються). Старий mon.host сам по собі
     вибір гілки не визначає. */
  const st=toolsPingState;
  const mon=toolsPingMonitor;
  if(st&&st.running&&st.controller){ // зараз іде разова перевірка
    st.controller.abort();
    st.running=false;
    if(toolsPingViewActive())renderToolsScreen('ping');
    return;
  }
  if(mon&&mon.running&&mon.controller){ // зараз іде нагляд
    mon.controller.abort(); // миттєво: цикл і поточна проба
    mon.running=false;mon.controller=null;
    if(toolsPingViewActive())toolsPingRefreshAction();
    return;
  }
  if(toolsPingViewActive())renderToolsScreen('ping'); // нічого активного — нормалізуємо екран
}
function toolsPingMonitorState(){return toolsPingMonitor;} // доступ для тестів/діагностики (у браузері — теж глобальна функція)
function toolsPingOneShotState(){return toolsPingState;} // доступ для тестів/діагностики

function toolsPingLeave(){
  if(toolsPingState&&toolsPingState.controller)toolsPingState.controller.abort();
  toolsPingState=toolsPingState?{running:false,controller:null,target:toolsPingState.target,last:toolsPingState.last}:null;
  const mon=toolsPingMonitor;
  if(mon&&mon.running&&mon.controller)mon.controller.abort(); // закриття екрана зупиняє нагляд
  if(mon){mon.running=false;mon.controller=null;}
}
function toolsPingViewActive(){return typeof toolsView!=='undefined'&&toolsView==='ping';}

;
// js/tools-speedtest.js
/* Speedtest: власний адаптивний multi-stream рушій поверх speed.cloudflare.com
   (__down/__up — ті самі ендпоинти, що використовує Cloudflare у браузері).
   Чому не @cloudflare/speedtest: (1) його packet loss-фаза вимагає TURN
   (__turn-creds тепер 404) і ЛЮБА помилка одного subtest'а фатально вбиває
   весь тест; (2) короткі фіксовані чанки не встигають стабілізуватись на
   300–1000 Мбіт/с. Тут: часові вікна (~8 с завантаження, ~6 с відвантаження),
   до 6 паралельних потоків, жорсткі ліміти часу/об'єму, а кожна фаза
   незалежна — невдача відвантаження/відгуку не стирає успішне завантаження.
   Packet loss не вимірюється і не імітується. */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.MTSpeedtest=api;
})(typeof globalThis!=='undefined'?globalThis:function(){return{};},function(){
  'use strict';

  const DEFAULTS={
    warmupBytes:250e3,      // прогрів з'єднання (не враховується у вимірюванні)
    probeBytes:1e6,         // розвідний запит для вибору потоків/чанків
    latencyProbes:8,
    latencyTimeoutMs:4000,
    loadedLatencyProbes:3,
    downloadWindowMs:8000,  // орієнтир по часу, а не по одному файлу
    downloadMaxBytes:400e6, // жорсткий ліміт об'єму
    downloadRoundsMax:12,
    uploadWindowMs:6000,
    uploadMaxBytes:150e6,
    uploadRoundsMax:12,
    requestTimeoutMs:15000,
    now:()=>(typeof performance!=='undefined'?performance.now():Date.now())
  };

  const downUrl=bytes=>`https://speed.cloudflare.com/__down?bytes=${bytes}&_=${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const upUrl=bytes=>`https://speed.cloudflare.com/__up?_=${Date.now()}-${Math.random().toString(36).slice(2)}`;

  function chooseDownShape(mbps){
    if(mbps>=250)return{streams:6,chunk:32e6};
    if(mbps>=100)return{streams:4,chunk:16e6};
    if(mbps>=30)return{streams:3,chunk:8e6};
    if(mbps>=8)return{streams:2,chunk:4e6};
    return{streams:1,chunk:2e6};
  }
  function chooseUpShape(mbps){
    if(mbps>=150)return{streams:3,chunk:12e6};
    if(mbps>=40)return{streams:2,chunk:8e6};
    if(mbps>=10)return{streams:2,chunk:3e6};
    return{streams:1,chunk:1e6};
  }

  /* Кумулятивна шкала (час,байти) швидкість рахуємо після прогрівного вікна —
     перші частки секунди занижують середнє на повільному старті TCP/TLS. */
  function makeTimeline(){
    const points=[{t:0,bytes:0}];
    let total=0;
    return{
      add(bytes,t){total+=bytes;points.push({t,bytes:total});},
      total:()=>total,
      speed(warmupMs=1000){
        const end=points[points.length-1];
        if(end.bytes<=0||end.t<=0)return null;
        const baseT=Math.min(warmupMs,end.t*0.25);
        let base=points[0];
        for(const p of points){if(p.t<=baseT)base=p;else break;}
        const dt=(end.t-base.t)/1000;
        if(dt<=0.15)return null;
        return Math.round((end.bytes-base.bytes)*8/dt/1e4)/100; // Мбіт/с, 0.1
      }
    };
  }

  async function create(options={}){
    const cfg=Object.assign({},DEFAULTS,options);
    const now=cfg.now;
    const fetchFn=options.fetch||globalThis.fetch;
    const onStage=options.onStage||function(){};
    const onLive=options.onLive||function(){};
    const onFinish=options.onFinish||function(){};
    const onError=options.onError||function(){};

    let controller=null,paused=false,running=false;

    /* Один запит з таймаутом; для завантаження байти рахуються по мірі
       надходження (reader), щоб живий спидометр і швидкість були чесними. */
    async function downloadOnce(url,timeoutMs,signal,onBytes){
      const reqController=typeof AbortController==='function'?new AbortController():null;
      const timer=setTimeout(()=>reqController&&reqController.abort(),timeoutMs);
      const onAbort=()=>reqController&&reqController.abort();
      if(signal)signal.addEventListener('abort',onAbort,{once:true});
      try{
        const response=await fetchFn(url,{cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',signal:reqController?reqController.signal:undefined});
        if(!response.ok)throw new Error('HTTP_'+response.status);
        if(!response.body||typeof response.body.getReader!=='function'){
          const buffer=await response.arrayBuffer();
          if(onBytes)onBytes(buffer.byteLength,now());
          return{ok:true,bytes:buffer.byteLength};
        }
        const reader=response.body.getReader();
        let bytes=0;
        for(;;){
          const chunk=await reader.read();
          if(chunk.done)break;
          bytes+=chunk.value.byteLength;
          if(onBytes)onBytes(chunk.value.byteLength,now());
          if(signal&&signal.aborted){try{reader.cancel();}catch(_e){}return{ok:false,bytes};}
        }
        return{ok:true,bytes};
      }finally{
        clearTimeout(timer);
        if(signal)signal.removeEventListener('abort',onAbort);
      }
    }

    let upPayload=null;
    async function uploadOnce(bytes,timeoutMs,signal){
      if(!upPayload||upPayload.length<bytes)upPayload=new Uint8Array(bytes);
      const reqController=typeof AbortController==='function'?new AbortController():null;
      const timer=setTimeout(()=>reqController&&reqController.abort(),timeoutMs);
      const onAbort=()=>reqController&&reqController.abort();
      if(signal)signal.addEventListener('abort',onAbort,{once:true});
      try{
        const response=await fetchFn(upUrl(bytes),{method:'POST',headers:{'content-type':'application/octet-stream'},body:upPayload.subarray(0,bytes),cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',signal:reqController?reqController.signal:undefined});
        if(!response.ok)throw new Error('HTTP_'+response.status);
        try{if(response.arrayBuffer)await response.arrayBuffer();}catch(_e){} // чекаємо підтвердження прийому
        return{ok:true,bytes};
      }finally{
        clearTimeout(timer);
        if(signal)signal.removeEventListener('abort',onAbort);
      }
    }

    async function latencyProbe(timeoutMs,signal){
      const started=now();
      const reqController=typeof AbortController==='function'?new AbortController():null;
      const timer=setTimeout(()=>reqController&&reqController.abort(),timeoutMs);
      const onAbort=()=>reqController&&reqController.abort();
      if(signal)signal.addEventListener('abort',onAbort,{once:true});
      try{
        const response=await fetchFn(downUrl(0),{cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',signal:reqController?reqController.signal:undefined});
        if(!response.ok)throw new Error('HTTP_'+response.status);
        try{if(response.arrayBuffer)await response.arrayBuffer();}catch(_e){}
        return Math.max(1,Math.round(now()-started));
      }catch(_error){return null;}
      finally{
        clearTimeout(timer);
        if(signal)signal.removeEventListener('abort',onAbort);
      }
    }

    function median(values){
      const sorted=[...values].sort((a,b)=>a-b);
      return sorted[Math.floor((sorted.length-1)/2)];
    }

    async function run(){
      running=true;
      controller=typeof AbortController==='function'?new AbortController():null;
      const signal=controller?controller.signal:null;
      const aborted=()=>!signal||signal.aborted;
      const result={ok:false,provider:'cloudflare',downloadMbps:null,uploadMbps:null,latencyMs:null,jitterMs:null,loadedLatencyMs:null,bytesDown:0,bytesUp:0,downloadOk:false,uploadOk:false,latencyOk:false,warnings:[]};
      try{
        /* Підготовка: прогрів (у вимірювання не йде, невдача не фатальна) */
        onStage('Підготовка…','prepare');
        try{await downloadOnce(downUrl(cfg.warmupBytes),cfg.requestTimeoutMs,signal,null);}catch(_error){}

        /* Перевірка відгуку (без навантаження) */
        onStage('Перевірка відгуку…','latency');
        const samples=[];
        for(let i=0;i<cfg.latencyProbes&&!aborted();i++){
          const ms=await latencyProbe(cfg.latencyTimeoutMs,signal);
          if(ms!=null)samples.push(ms);
        }
        if(!aborted()){
          if(samples.length){
            result.latencyOk=true;
            result.latencyMs=median(samples);
            if(samples.length>1){
              let sum=0;
              for(let i=1;i<samples.length;i++)sum+=Math.abs(samples[i]-samples[i-1]);
              result.jitterMs=Math.round(sum/(samples.length-1));
            }
          }else result.warnings.push('відгук виміряти не вдалося');
        }
        if(aborted())return;

        /* Завантаження: розвідка → адаптивні паралельні раунди в часовому вікні */
        onStage('Завантаження…','download');
        const downTimeline=makeTimeline();
        const downStart=now();
        let lastLive=0;
        const downOnBytes=(bytes,t)=>{
          downTimeline.add(bytes,t-downStart);
          const tNow=now();
          if(tNow-lastLive>250){
            lastLive=tNow;
            const live=downTimeline.speed(400);
            if(live)onLive(live,'download');
          }
        };
        let probeSpeed=null;
        try{
          const probeStart=now();
          const probe=await downloadOnce(downUrl(cfg.probeBytes),cfg.requestTimeoutMs,signal,(bytes,t)=>{downTimeline.add(bytes,t-downStart);});
          if(probe.ok){
            const elapsed=Math.max(1,now()-probeStart);
            probeSpeed=probe.bytes*8/(elapsed/1000)/1e6;
          }
        }catch(_error){}
        if(aborted())return;
        if(probeSpeed==null){
          result.warnings.push('завантаження виміряти не вдалося');
        }else{
          const shape=chooseDownShape(probeSpeed);
          let rounds=0;
          while(!aborted()&&rounds<cfg.downloadRoundsMax&&(now()-downStart)<cfg.downloadWindowMs&&downTimeline.total()+shape.chunk*shape.streams<=cfg.downloadMaxBytes){
            const attempts=[];
            for(let s=0;s<shape.streams;s++)attempts.push(downloadOnce(downUrl(shape.chunk),cfg.requestTimeoutMs,signal,downOnBytes).catch(()=>({ok:false,bytes:0})));
            const settled=await Promise.all(attempts);
            const good=settled.filter(item=>item.ok);
            if(!good.length)break; // мережа відвалилась — беремо те, що встигли наміряти
            rounds++;
          }
          if(aborted())return;
          const speed=downTimeline.speed(Math.min(1000,(now()-downStart)*0.25));
          if(speed!=null&&downTimeline.total()>0){
            result.downloadOk=true;
            result.downloadMbps=Math.max(1,Math.round(speed*10)/10);
            result.bytesDown=downTimeline.total();
          }else result.warnings.push('завантаження виміряти не вдалося');
          /* Відгук під навантаженням: короткі проби під час каналу, що завантажується */
          if(result.downloadOk){
            const loaded=[];
            for(let i=0;i<cfg.loadedLatencyProbes&&!aborted();i++){
              const ms=await latencyProbe(cfg.latencyTimeoutMs,signal);
              if(ms!=null)loaded.push(ms);
            }
            if(loaded.length)result.loadedLatencyMs=median(loaded);
          }
        }
        if(aborted())return;

        /* Відвантаження: та сама схема, невдача не стирає завантаження */
        onStage('Відвантаження…','upload');
        let upProbeSpeed=null;
        try{
          const probeStart=now();
          const probe=await uploadOnce(cfg.probeBytes,cfg.requestTimeoutMs,signal);
          const elapsed=Math.max(1,now()-probeStart);
          upProbeSpeed=probe.bytes*8/(elapsed/1000)/1e6;
        }catch(_error){}
        if(aborted())return;
        if(upProbeSpeed==null){
          result.warnings.push('відвантаження виміряти не вдалося');
        }else{
          const shape=chooseUpShape(upProbeSpeed);
          const upStart=now();
          let rounds=0;
          while(!aborted()&&rounds<cfg.uploadRoundsMax&&(now()-upStart)<cfg.uploadWindowMs&&result.bytesUp+shape.chunk*shape.streams<=cfg.uploadMaxBytes){
            const attempts=[];
            for(let s=0;s<shape.streams;s++)attempts.push(uploadOnce(shape.chunk,cfg.requestTimeoutMs,signal).catch(()=>({ok:false,bytes:0})));
            const settled=await Promise.all(attempts);
            const good=settled.filter(item=>item.ok);
            for(const item of good)result.bytesUp+=item.bytes;
            if(!good.length)break;
            onLive(null,'upload');
            rounds++;
          }
          if(aborted())return;
          const elapsed=(now()-upStart)/1000;
          if(result.bytesUp>0&&elapsed>0.2){
            result.uploadOk=true;
            result.uploadMbps=Math.max(1,Math.round(result.bytesUp*8/elapsed/1e4)/100);
          }else result.warnings.push('відвантаження виміряти не вдалося');
        }

        const measured=[result.downloadOk,result.uploadOk,result.latencyOk].filter(Boolean).length;
        if(!measured){
          onError('Не вдалося виміряти швидкість: мережа недоступна');
          return;
        }
        result.ok=measured===3?'full':'partial';
        onStage('Готово');
        onFinish(result);
      }catch(error){
        if(aborted()||paused)return;
        onError(String(error&&error.message||error));
      }finally{running=false;}
    }

    return{
      play(){if(paused||running)return;run();},
      pause(){paused=true;try{controller&&controller.abort();}catch(_e){}},
      isRunning(){return running;}
    };
  }

  return{DEFAULTS,downUrl,upUrl,chooseDownShape,chooseUpShape,makeTimeline,create};
});

;
// js/tools-speedtest-edge.js
/* Optional Cloudflare edge metadata for the Speedtest result. Never measures speed. */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.MTSpeedtestEdge=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const TRACE_URL='https://speed.cloudflare.com/cdn-cgi/trace';
  const COLOS={KBP:['Київ','UA'],WAW:['Варшава','PL'],FRA:['Франкфурт','DE'],AMS:['Амстердам','NL'],PRG:['Прага','CZ'],VIE:['Відень','AT'],BUD:['Будапешт','HU'],OTP:['Бухарест','RO']};
  const COUNTRIES={UA:'Україна',PL:'Польща',DE:'Німеччина',NL:'Нідерланди',CZ:'Чехія',AT:'Австрія',RO:'Румунія',HU:'Угорщина'};

  function parseCloudflareTrace(body){
    if(typeof body!=='string'||body.length>8192)return null;
    const fields=Object.create(null);
    for(const line of body.split(/\r?\n/)){
      const equal=line.indexOf('=');
      if(equal<1)continue;
      const field=line.slice(0,equal);
      if(field==='colo'||field==='loc')fields[field]=line.slice(equal+1).trim().toUpperCase();
    }
    const colo=fields.colo;
    if(!/^[A-Z0-9]{3}$/.test(colo||''))return null;
    const visitorCountryCode=/^[A-Z]{2}$/.test(fields.loc||'')?fields.loc:'';
    const known=COLOS[colo];
    const countryCode=known?.[1]||'';
    // `loc` describes the visitor IP, not the country of the `colo` data center.
    return{provider:'Cloudflare',colo,countryCode,city:known?.[0]||'',country:COUNTRIES[countryCode]||countryCode,visitorCountryCode};
  }

  async function fetchCloudflareEdgeInfo({fetchFn=globalThis.fetch,signal,timeoutMs=4000}={}){
    if(typeof fetchFn!=='function'||signal?.aborted)return null;
    const controller=new AbortController();
    const abort=()=>controller.abort();
    const timer=setTimeout(abort,timeoutMs);
    signal?.addEventListener('abort',abort,{once:true});
    try{
      if(signal?.aborted)return null;
      const response=await fetchFn(TRACE_URL,{cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',signal:controller.signal});
      if(!response?.ok||typeof response.text!=='function')return null;
      return parseCloudflareTrace(await response.text());
    }catch(_error){return null;}
    finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);}
  }
  return{TRACE_URL,parseCloudflareTrace,fetchCloudflareEdgeInfo};
});

;
// js/tools-speedtest-ui.js
/* Speedtest: presentation and screen state. The Cloudflare engine only
   measures; everything drawn here is ours (own dial, own wording). Packet
   loss is intentionally absent — there is no honest source for it yet. */
let toolsSpeedtestState=null; // {running, handle, stage, liveMbps, last:{result}|null}
let toolsSpeedtestRunId=0;

function toolsSpeedtestDialHtml(valueMbps,active){
  const radius=52,circumference=2*Math.PI*radius;
  const scale=Math.max(0,Math.min(1,Math.log10(1+Math.max(0,Number(valueMbps)||0))/Math.log10(1001))); // лог-шкала до 1000 Мбіт/с
  const offset=circumference*(1-scale);
  return `<svg viewBox="0 0 120 120" class="tools-speed-dial" role="img" aria-label="Індикатор швидкості">
    <circle cx="60" cy="60" r="${radius}" fill="none" stroke="var(--border)" stroke-width="8"></circle>
    <circle cx="60" cy="60" r="${radius}" fill="none" stroke="var(--accent)" stroke-width="8" stroke-linecap="round"
      class="tools-speed-dial-arc" stroke-dasharray="${circumference.toFixed(1)}" stroke-dashoffset="${offset.toFixed(1)}"
      transform="rotate(-90 60 60)"></circle>
  </svg>`;
}

function toolsSpeedtestHtml(){
  const st=toolsSpeedtestState||{};
  const running=!!st.running;
  const value=st.liveMbps||((st.last&&st.last.result&&st.last.result.downloadMbps)||null);
  return `${toolsBackButton()}
  <div class="card" style="text-align:center;">
    ${toolsSpeedtestDialHtml(value,running)}
    <div style="margin-top:-84px;margin-bottom:52px;">
      <div id="toolsSpeedDialValue" style="font-size:34px;font-weight:700;">${value!=null?value:'—'}</div>
      <div class="tools-status-note">Мбіт/с</div>
    </div>
    <div id="toolsSpeedStage" class="tools-status-note" style="min-height:18px;">${escapeHtml(st.stage||(running?'Підготовка…':''))}</div>
    ${running
      ?'<button type="button" class="btn btn-block" data-tools-action="speed-stop" style="margin-top:10px;">■ Зупинити</button>'
      :'<button type="button" class="btn btn-accent btn-block" data-tools-action="speed-start" style="margin-top:10px;">▶ Почати тест</button>'}
  </div>
  <div id="toolsSpeedResults" style="margin-top:12px;">${toolsSpeedtestResultsHtml(st.last)}</div>
  <details class="card" style="margin-top:12px;">
    <summary class="tools-status-note">Деталі</summary>
    <div class="tools-status-note" style="margin-top:6px;">Тест виконується через мережу Cloudflare (speed.cloudflare.com): завантаження ~8 с і відвантаження ~6 с у кілька паралельних потоків, щоб стабільно вимірювати 100–1000 Мбіт/с; це цільові вікна — на дуже швидких лініях фаза може завершитися раніше, якщо спрацює ліміт об'єму (~400 МБ отримано / ~150 МБ надіслано). Packet loss не вимірюється.</div>
  </details>`;
}

function toolsSpeedtestResultsHtml(last){
  if(!last)return '<div class="card tools-status-card"><div class="tools-status-note">Тест ще не запускався. Вимірювання виконується з цього телефону.</div></div>';
  const r=last.result||{};
  if(!r.downloadMbps&&!r.uploadMbps&&!r.latencyMs){
    const detail=r.detail?`<div class="tools-status-note" style="margin-top:4px;">Технічні подробиці: ${escapeHtml(String(r.detail).slice(0,160))}</div>`:'';
    return `<div class="card tools-status-card"><div class="tools-status-note">${escapeHtml(r.error||'Не вдалося виміряти швидкість')}</div>${detail}</div>`;
  }
  const row=(label,value,unit)=>value==null?'':`<div class="tools-status-line"><span>${label}</span><strong>${value} ${unit}</strong></div>`;
  const loaded=r.loadedLatencyMs!=null?row('Під навантаженням',r.loadedLatencyMs,'мс'):'';
  const partial=(r.warnings&&r.warnings.length&&r.ok==='partial')?`<div class="tools-status-note" style="margin-top:4px;">⚠️ ${escapeHtml(r.warnings.join('; '))} — решта метрик виміряна успішно.</div>`:'';
  const bytes=(r.bytesDown||r.bytesUp)?`<div class="tools-status-note" style="margin-top:4px;">Передано: ↓${Math.round((r.bytesDown||0)/1e6)} МБ / ↑${Math.round((r.bytesUp||0)/1e6)} МБ</div>`:'';
  const edge=last.edgeInfo;
  const edgePlace=edge?(edge.city?`${edge.city} (${edge.colo})`:edge.colo):'';
  const server=`Cloudflare${edgePlace?' · '+edgePlace:''}${edge?.country?' · '+edge.country:''} · Автоматично`;
  return `<div class="card tools-status-card">
      ${row('Завантаження',r.downloadMbps,'Мбіт/с')}
      ${row('Відвантаження',r.uploadMbps,'Мбіт/с')}
      ${row('Відгук',r.latencyMs,'мс')}
      ${loaded}
      ${row('Стабільність',r.jitterMs,'мс')}
      ${partial}
      ${bytes}
      <div class="tools-status-note" style="margin-top:8px;">Сервер: ${escapeHtml(server)}</div>
    </div>
    <button type="button" class="btn btn-accent btn-block" data-tools-action="speed-start" style="margin-top:10px;">Повторити</button>`;
}

async function toolsSpeedtestStart(){
  if(toolsSpeedtestState&&toolsSpeedtestState.running)return;
  if(typeof navigator!=='undefined'&&navigator.onLine===false){showToast('Немає з\'єднання — тест потребує інтернету');return;}
  if(typeof MTSpeedtest==='undefined'){showToast('Не вдалося завантажити вимірювач');return;}
  toolsSpeedtestState?.edgeController?.abort();
  const runId=++toolsSpeedtestRunId;
  const edgeController=new AbortController();
  toolsSpeedtestState={running:true,handle:null,stage:'Підготовка…',liveMbps:null,last:toolsSpeedtestState&&toolsSpeedtestState.last,runId,edgeController,edgeInfo:null};
  if(toolsSpeedtestViewActive())renderToolsScreen('speedtest');
  if(typeof MTSpeedtestEdge!=='undefined'){
    MTSpeedtestEdge.fetchCloudflareEdgeInfo({signal:edgeController.signal}).then(info=>{
      const st=toolsSpeedtestState;
      if(!st||st.runId!==runId||!info)return;
      st.edgeInfo=info;
      if(st.last&&st.last.runId===runId){st.last.edgeInfo=info;if(toolsSpeedtestViewActive())renderToolsScreen('speedtest');}
    });
  }
  try{
    const handle=await MTSpeedtest.create({
      onStage:(text,type)=>{const st=toolsSpeedtestState;if(!st||st.runId!==runId)return;st.stage=text;if(toolsSpeedtestViewActive())toolsSpeedtestUpdateLive(null,text);},
      onLive:mbps=>{const st=toolsSpeedtestState;if(!st||st.runId!==runId)return;st.liveMbps=mbps;if(toolsSpeedtestViewActive())toolsSpeedtestUpdateLive(mbps,null);},
      onFinish:result=>{
        const st=toolsSpeedtestState||{};
        if(st.runId!==runId)return;
        toolsSpeedtestState={running:false,handle:null,stage:'Готово',liveMbps:null,last:{result,edgeInfo:st.edgeInfo,runId},runId,edgeController,edgeInfo:st.edgeInfo};
        if(toolsSpeedtestViewActive())renderToolsScreen('speedtest');
      },
      onError:message=>{
        const st=toolsSpeedtestState||{};
        if(st.runId!==runId)return;
        toolsSpeedtestState={running:false,handle:null,stage:'',liveMbps:null,last:{result:{error:message||'Не вдалося виміряти швидкість'},runId},runId,edgeController};
        if(toolsSpeedtestViewActive())renderToolsScreen('speedtest');
      }
    });
    const st=toolsSpeedtestState;
    if(!st||!st.running){handle.pause();return;} // пользователь ушёл/отменил во время подготовки
    st.handle=handle;
    handle.play();
  }catch(error){
    if(toolsSpeedtestState?.runId!==runId)return;
    toolsSpeedtestState={running:false,handle:null,stage:'',liveMbps:null,last:{result:{error:'Не вдалося завантажити вимірювач',detail:String(error&&error.message||error)},runId},runId,edgeController};
    if(toolsSpeedtestViewActive())renderToolsScreen('speedtest');
  }
}
function toolsSpeedtestStop(){
  const st=toolsSpeedtestState;
  st?.edgeController?.abort();
  if(st&&st.handle)st.handle.pause(); // незавершённый тест не превращается в результат (engine wrapper игнорирует onFinish после pause)
  toolsSpeedtestState={running:false,handle:null,stage:'',liveMbps:null,last:st?st.last:null};
  if(toolsSpeedtestViewActive())renderToolsScreen('speedtest');
}
function toolsSpeedtestLeave(){
  const st=toolsSpeedtestState;
  if(st?.running)st.edgeController?.abort();
  if(st&&st.running&&st.handle)st.handle.pause();
  if(st&&st.running)toolsSpeedtestState={running:false,handle:null,stage:'',liveMbps:null,last:st.last};
}
/* Точечные обновления во время теста — без перерисовки экрана. */
function toolsSpeedtestUpdateLive(mbps,stage){
  const dial=document.querySelector('#toolsScreenRoot .tools-speed-dial-arc');
  if(dial&&mbps!=null){
    const scale=Math.max(0,Math.min(1,Math.log10(1+Math.max(0,mbps))/Math.log10(1001)));
    const circumference=2*Math.PI*52;
    dial.style.strokeDashoffset=String(circumference*(1-scale));
  }
  if(mbps!=null){const valueNode=document.getElementById('toolsSpeedDialValue');if(valueNode)valueNode.textContent=String(mbps);}
  if(stage!=null){const stageNode=document.getElementById('toolsSpeedStage');if(stageNode)stageNode.textContent=stage;}
}
function toolsSpeedtestViewActive(){return typeof toolsView!=='undefined'&&toolsView==='speedtest';}

;