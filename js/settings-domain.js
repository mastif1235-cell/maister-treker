/* Canonical settings UI and catalog orchestration. */

function backfillAddressDictionariesFromTickets(){
  if(typeof MTAddressBook!=='undefined'){
    if(mtAddressBookChange(book=>{
      for(const ticket of tickets)if(typeof ticket.city==='string'&&ticket.city.trim())MTAddressBook.remember(book,ticket.city,typeof ticket.street==='string'?ticket.street:'');
    })){renderCityMgmtList();showToast('Адреси додано. Заявки не змінено; неоднозначні міста пропущено.');}
    return;
  }
  if(!settings.cities) settings.cities = [];
  if(!settings.streets) settings.streets = {};
  let addedCities = 0, addedStreets = 0;
  tickets.forEach(t=>{
    const city = (t.city||'').trim();
    const street = (t.street||'').trim();
    if(!city) return;
    if(!settings.cities.includes(city)){ settings.cities.push(city); addedCities++; }
    if(street){
      if(!settings.streets[city]) settings.streets[city] = [];
      if(!settings.streets[city].includes(street)){ settings.streets[city].push(street); addedStreets++; }
    }
  });
  saveSettings();
  renderCityMgmtList();
  showToast(addedCities || addedStreets ? `Додано міст: ${addedCities}, вулиць: ${addedStreets}` : 'Нічого нового не знайдено — довідники вже актуальні');
}
/* ---- Повний бекап у JSON (для перенесення на інший телефон або власне
   збереження на випадок втрати кешу/даних) ---- */

function showAppsScriptModal(){
  openModal('Код Apps Script', `
    <div class="report-text">${escapeHtml(APPS_SCRIPT_CODE)}</div>
    <button class="btn btn-accent btn-block" id="copyScriptBtn" style="margin-top:10px;">Копіювати код</button>
  `, {onOpen:()=>{
    document.getElementById('copyScriptBtn').onclick = async ()=>{
      try{ await navigator.clipboard.writeText(APPS_SCRIPT_CODE); showToast('Код скопійовано'); }
      catch(e){ showToast('Не вдалося скопіювати'); }
    };
  }});
}

function bindSettingsScreen(){
  bindSettingsLocalListsControls();
  document.getElementById('mtCableVoiceEngineSetting')?.addEventListener('change',e=>{
    const prior=settings.cableMeterVoiceEngine;settings.cableMeterVoiceEngine=e.target.value==='vosk'?'vosk':'tiny';
    try{if(saveSettings()===false)throw Error('storage');}catch{settings.cableMeterVoiceEngine=prior;e.target.value=prior==='vosk'?'vosk':'tiny';showToast('Не вдалося зберегти розпізнавання.');}
  });
  document.getElementById('mtCableVoiceLanguageSetting')?.addEventListener('change',e=>{
    const prior=settings.cableMeterVoiceLanguage;settings.cableMeterVoiceLanguage=e.target.value==='uk-UA'?'uk-UA':'ru-RU';
    try{if(saveSettings()===false)throw Error('storage');}catch{settings.cableMeterVoiceLanguage=prior;e.target.value=prior==='uk-UA'?'uk-UA':'ru-RU';showToast('Не вдалося зберегти мову лічильника.');}
  });
  document.getElementById('backfillAddrBtn').addEventListener('click', backfillAddressDictionariesFromTickets);
  bindSettingsCoworkerControls();

  document.getElementById('hourlyRateInput').addEventListener('change', e=>{
    const rate=mtPriceInput(e.target);if(!Number.isFinite(rate))return;settings.hourlyRate = rate; saveSettings(); renderShiftStats();
  });
  /* NEW (💰 Ціни): старий блок «Ціни за замовчуванням» прибрано з екрана —
     він дублював ті самі три ціни, що й розділ «💰 Ціни», і було незрозуміло,
     де саме їх міняти. Єдине джерело правди не змінилось: це ті самі поля
     settings.defaultRepairCallFee / defaultTariff / defaultConnectFee, які
     тепер редагуються рівно в одному місці — у розділі «💰 Ціни». */
  document.getElementById('themeSwitch').addEventListener('change', e=>{
    settings.theme = e.target.checked ? 'dark' : 'light';
    saveSettings(); applyTheme();
  });
  document.getElementById('winterThemeSwitch')?.addEventListener('change',e=>{
    const prior=settings.winterThemeEnabled;
    settings.winterThemeEnabled=e.target.checked===true;
    try{
      if(saveSettings()===false)throw Error('storage');
    }catch(_error){
      settings.winterThemeEnabled=prior;
      showToast('Не вдалося зберегти тему.');
    }
    applyTheme();
  });
  document.querySelectorAll('[data-settings-theme]').forEach(btn=>btn.addEventListener('click',()=>{
    const theme=btn.dataset.settingsTheme;if(!['light','dark','winter'].includes(theme))return;
    const prior={theme:settings.theme,winter:settings.winterThemeEnabled};
    if(theme==='winter')settings.winterThemeEnabled=true;
    else{settings.theme=theme;settings.winterThemeEnabled=false;}
    try{if(saveSettings()===false)throw Error('storage');}
    catch(_error){settings.theme=prior.theme;settings.winterThemeEnabled=prior.winter;showToast('Не вдалося зберегти тему.');}
    applyTheme();
  }));
  document.getElementById('settingsRestoreFileBtn')?.addEventListener('click',mtSettingsRestoreFileChooser);
  // NEW: захист входу
  document.getElementById('appLockToggle').addEventListener('change', async e=>{
    if(e.target.checked){
      e.target.checked = false; // вмикаємо лише після того, як пароль реально встановлено
      openSetPasswordModal(true);
    } else {
      if(!await openConfirmModal({title:'Вимкнути захист входу?',message:'Пароль і налаштований відбиток буде видалено з цього пристрою.',confirmLabel:'Вимкнути захист',danger:true})){ e.target.checked = true; return; }
      settings.appLockEnabled = false;
      settings.appLockPasswordHash = '';
      settings.appLockPasswordKdf = '';
      settings.appLockPasswordSalt = '';
      settings.appLockPasswordIterations = 0;
      settings.appLockPasswordVerifier = '';
      settings.appLockBiometricEnabled = false;
      settings.appLockCredentialId = '';
      saveSettings();
      renderSettingsScreen();
    }
  });
  document.getElementById('appLockChangePwBtn').addEventListener('click', ()=> openSetPasswordModal(false));
  document.getElementById('appLockBiometricToggle').addEventListener('change', async e=>{
    if(e.target.checked){
      const ok = await registerBiometricCredential();
      if(ok){ settings.appLockBiometricEnabled = true; saveSettings(); showToast('✅ Відбиток налаштовано'); }
      else{ e.target.checked = false; }
    } else {
      settings.appLockBiometricEnabled = false;
      settings.appLockCredentialId = '';
      saveSettings();
    }
  });
  document.getElementById('scriptUrlInput').addEventListener('input', e=>{
    settings.scriptUrl = e.target.value.trim(); saveSettings();
    if(typeof syncEngine!=='undefined'&&syncEngine?.state?.authPaused)void syncEngine.resetAuthorization().catch(()=>showToast('Не вдалося поновити чергу'));
  });
  document.getElementById('syncHmacSecretInput').addEventListener('input', e=>{
    settings.syncHmacSecret = e.target.value.trim(); saveSettings();
    if(typeof syncEngine!=='undefined'&&syncEngine?.state?.authPaused)void syncEngine.resetAuthorization().catch(()=>showToast('Не вдалося поновити чергу'));
  });
  // NEW: налаштування Telegram-бота
  document.getElementById('tgBotTokenInput').addEventListener('input', e=>{
    settings.tgBotToken = e.target.value.trim(); saveSettings();
  });
  document.getElementById('tgBackupChatIdInput').addEventListener('input', e=>{
    settings.tgBackupChatId = e.target.value.trim(); saveSettings();
  });
  // NEW: два іменованих диспетчери — окремі поля імені й chat_id для кожного
  document.getElementById('tgDisp1NameInput').addEventListener('input', e=>{
    if(!settings.tgDispatchers) settings.tgDispatchers = [{name:'',chatId:''},{name:'',chatId:''}];
    settings.tgDispatchers[0].name = e.target.value.trim(); saveSettings();
  });
  document.getElementById('tgDisp1ChatIdInput').addEventListener('input', e=>{
    if(!settings.tgDispatchers) settings.tgDispatchers = [{name:'',chatId:''},{name:'',chatId:''}];
    settings.tgDispatchers[0].chatId = e.target.value.trim(); saveSettings();
  });
  document.getElementById('tgDisp2NameInput').addEventListener('input', e=>{
    if(!settings.tgDispatchers) settings.tgDispatchers = [{name:'',chatId:''},{name:'',chatId:''}];
    settings.tgDispatchers[1].name = e.target.value.trim(); saveSettings();
  });
  document.getElementById('tgDisp2ChatIdInput').addEventListener('input', e=>{
    if(!settings.tgDispatchers) settings.tgDispatchers = [{name:'',chatId:''},{name:'',chatId:''}];
    settings.tgDispatchers[1].chatId = e.target.value.trim(); saveSettings();
  });
  document.getElementById('tgMyChatIdInput').addEventListener('input', e=>{
    settings.tgMyChatId = e.target.value.trim(); saveSettings();
  });
  document.getElementById('tgTestBtn').addEventListener('click', ()=> sendTelegramTestMessage(settings.tgBackupChatId, 'група-архів'));
  document.getElementById('tgTestDisp1Btn').addEventListener('click', ()=>{
    const d = settings.tgDispatchers && settings.tgDispatchers[0];
    if(!d || !d.chatId){ showToast('Спочатку заповніть Chat ID диспетчера 1'); return; }
    sendTelegramTestMessage(d.chatId, d.name || 'диспетчер 1');
  });
  document.getElementById('tgTestDisp2Btn').addEventListener('click', ()=>{
    const d = settings.tgDispatchers && settings.tgDispatchers[1];
    if(!d || !d.chatId){ showToast('Спочатку заповніть Chat ID диспетчера 2'); return; }
    sendTelegramTestMessage(d.chatId, d.name || 'диспетчер 2');
  });
  document.getElementById('tgTestMonthlyBtn').addEventListener('click', sendMonthlyTelegramReportNow);
  document.getElementById('tgBulkExportBtn').addEventListener('click', bulkExportTicketsToTelegram);
  document.getElementById('tgResyncAllBtn').addEventListener('click', resyncAllTicketsToTelegram);
  document.getElementById('tgRestoreOneBtn').addEventListener('click', showRestoreFromTelegramModal);
  document.getElementById('shiftsScriptUrlInput').addEventListener('input', e=>{
    settings.shiftsScriptUrl = e.target.value.trim(); saveSettings();
  });
  document.getElementById('vizitkaUrlInput').addEventListener('input', e=>{
    settings.vizitkaUrl = e.target.value.trim(); saveSettings();
  });
  document.getElementById('loadCloudBtn').addEventListener('click', ()=>restoreFromGoogleSheets('tickets'));
  document.getElementById('restoreCloudBtn').addEventListener('click', ()=>restoreFromGoogleSheets('tickets'));
  document.getElementById('sendAllBtn').addEventListener('click', sendAllToCloud);
  document.getElementById('fullPushLocalDbBtn').addEventListener('click', e => mtSyncFullPushLocalDatabase({ button: e.currentTarget }));
  document.getElementById('loadShiftsCloudBtn').addEventListener('click', ()=>restoreFromGoogleSheets('shifts'));
  document.getElementById('restoreShiftsCloudBtn').addEventListener('click', ()=>restoreFromGoogleSheets('shifts'));
  document.getElementById('sendShiftsAllBtn').addEventListener('click', sendShiftsToCloud);
  document.getElementById('restoreFromSheetsBtn').addEventListener('click', ()=>restoreFromGoogleSheets('both'));
  document.getElementById('showScriptBtn').addEventListener('click', showAppsScriptModal);
  document.getElementById('exportJsonBtn').addEventListener('click', ()=>exportJsonBackup());
  document.getElementById('shareRecoveryBackupBtn').addEventListener('click', ()=>exportJsonBackup({share:true}));
  document.getElementById('resumeBackupSyncBtn').addEventListener('click', ()=>mtResumeBackupSync());
  document.getElementById('downloadExternalBackupNowBtn').addEventListener('click', ()=> downloadExternalDailyBackup());
  document.getElementById('openOfflineMapSettingsBtn').addEventListener('click', openOfflineMapSettings);
  const markerPanel=document.getElementById('mapMarkerPreferencesEditor')?.closest?.('details');
  markerPanel?.addEventListener('toggle',()=>{
    if(markerPanel.open)renderMapMarkerPreferences();
  });
  document.getElementById('mapMarkerPreferencesEditor').addEventListener('click', event=>{
    const button=event.target.closest('[data-marker-category]');if(!button)return;
    const category=button.dataset.markerCategory,prefs=normalizeMapMarkerPreferences(settings.mapMarkerPreferences,settings.mapMarkerPreset),item=prefs[category];if(!item)return;
    if(button.dataset.markerShape)item.shape=MAP_MARKER_SHAPES.includes(button.dataset.markerShape)?button.dataset.markerShape:item.shape;
    if(button.dataset.markerSize)item.size=MAP_MARKER_SIZES.includes(button.dataset.markerSize)?button.dataset.markerSize:item.size;
    settings.mapMarkerPreferences=prefs;saveSettings();renderMapMarkerPreferences();showToast('Вигляд мітки збережено');
  });
  document.getElementById('mapTilerKeyToggleBtn').addEventListener('click', ()=>{
    const input=document.getElementById('mapTilerKeyInput');
    input.type=input.type==='password'?'text':'password';
  });
  document.getElementById('mapTilerKeySaveBtn').addEventListener('click', ()=>{
    const input=document.getElementById('mapTilerKeyInput'),key=input.value.trim();
    if(!key){showToast('Вставте MapTiler API key');return;}
    if(!window.MTMapTilerLocal?.saveKey?.(key)){showToast('Не вдалося зберегти ключ на цьому пристрої');return;}
    input.value='';input.type='password';renderSettingsScreen();showToast('✅ Ключ збережено на цьому пристрої');
  });
  document.getElementById('mapTilerKeyClearBtn').addEventListener('click', async ()=>{
    if(!window.MTMapTilerLocal?.hasKey?.())return;
    if(!await openConfirmModal({title:'Очистити ключ MapTiler?',message:'Ключ буде видалено лише з цього пристрою. Звичайна карта залишиться доступною.',confirmLabel:'Очистити',danger:true}))return;
    window.MTMapTilerLocal.clearKey();window.MTMapTilerLocal.saveLayer('map');
    const input=document.getElementById('mapTilerKeyInput');input.value='';input.type='password';
    renderSettingsScreen();showToast('Ключ очищено. Звичайна карта залишається доступною');
  });
  document.getElementById('backupPasswordSaveBtn').addEventListener('click', saveBackupPasswordCredential);
  document.getElementById('backupPasswordChangeBtn').addEventListener('click', saveBackupPasswordCredential);
  document.getElementById('backupPasswordForgetBtn').addEventListener('click', forgetBackupPasswordCredential);
  document.getElementById('importJsonBtn').addEventListener('click', ()=> document.getElementById('jsonImportInput').click());
  document.getElementById('jsonImportInput').addEventListener('change', (e)=>{
    const file = e.target.files[0];
    handleJsonImportFile(file);
    e.target.value = ''; // щоб можна було обрати той самий файл повторно
  });
  document.getElementById('exportBtn').addEventListener('click', openExportModal);
  document.getElementById('importBtn').addEventListener('click', openImportModal);
  document.getElementById('repairTicketsBtn').addEventListener('click', repairCorruptedTickets);
  document.getElementById('dedupTicketsBtn').addEventListener('click', dedupTickets);
  document.getElementById('restoreBackupBtn').addEventListener('click', restoreFromBackup);
  // NEW: щоденні бекапи — завантажити як файл або відновити прямо з обраного дня
  document.getElementById('dailyBackupList').addEventListener('click', e=>{
    const dlBtn = e.target.closest('.daily-backup-download-btn');
    const restBtn = e.target.closest('.daily-backup-restore-btn');
    if(dlBtn) downloadDailyBackup(dlBtn.dataset.date);
    if(restBtn) restoreDailyBackup(restBtn.dataset.date);
  });
  document.getElementById('deletedTicketsList').addEventListener('click', e=>{
    const restoreBtn = e.target.closest('.restore-trash-btn');
    const purgeBtn = e.target.closest('.purge-trash-btn');
    if(restoreBtn) Promise.resolve(restoreDeletedTicket(restoreBtn.dataset.deletedAt)).catch(error=>globalThis.MTSafeError?.reportError?.(error,{scope:'trash-restore'}));
    if(purgeBtn) Promise.resolve(purgeDeletedTicket(purgeBtn.dataset.deletedAt)).catch(error=>globalThis.MTSafeError?.reportError?.(error,{scope:'trash-purge'}));
  });
  document.getElementById('clearAllBtn').addEventListener('click', async ()=>{
    if(!await openConfirmModal({title:'Очистити всю базу?',message:'Усі заявки, зміни та локальні фото буде видалено без можливості відновлення. Перед видаленням буде створено доступну локальну резервну копію.',confirmLabel:'Видалити всі дані',danger:true}))return;
    if(!await backupLocalData())return;
    const oldShifts=shifts,oldTickets=tickets;
    const retained=deletedTickets.concat(typeof toolsPhotoOwnerRecords==='function'?toolsPhotoOwnerRecords():[]);
    try{
      const draft=await readTicketDraft();
      if(draft?.state)retained.push(draft.state);
    }catch(_error){showToast('Перевірте чернетку перед очищенням');return;}
    tickets = [];
    if(!await mtBulkSave()){renderTicketsScreen();return;}
    shifts=[];
    if(!await saveShiftsSafely()){
      shifts=oldShifts;renderTicketsScreen();
      showToast('Очищення неповне. Фото залишено. Перевірте копію до очищення.');return;
    }
    const cleanup=await deleteUnreferencedTicketPhotos(oldTickets,retained);
    if(!cleanup.ok){showToast('Деякі фото залишилися у сховищі');renderTicketsScreen();renderShiftsScreen();return;}
    showToast('Видалення поставлено в безпечну пооб’єктну чергу; full sync не використовується');
    renderTicketsScreen(); renderShiftsScreen();
    showToast('Базу очищено');
  });

  bindSettingsCatalogControls();
}

/* ---------- Захист входу (пароль + опційно відбиток пальця) ----------
   Важливо чесно розуміти рівень захисту: це бар'єр від чужого погляду на
   екран (загублений/вкрадений телефон), а НЕ криптографічний захист від
   технічного втручання — будь-хто з доступом до консолі розробника в
   цьому ж браузері технічно може обійти екран блокування. Пароль
   зберігається як SHA-256 хеш, а не відкритим текстом, щоб він хоча б не
   був видний людині, яка просто відкриє налаштування чи експортований
   бекап. */
// NEW: встановлення чи зміна пароля захисту входу
