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
