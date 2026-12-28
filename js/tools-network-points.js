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
