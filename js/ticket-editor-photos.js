/* Editor photo input and preview. Classic-script API; existing photo storage helpers are reused. */
function renderPhotoPreview(){
  const wrap = document.getElementById('photoPreviewWrap');
  const cameraBtn = document.getElementById('photoCameraBtn');
  const galleryBtn = document.getElementById('photoGalleryBtn');
  const photos = calcState.photos || [];
  wrap.innerHTML = photos.map((p, i)=>`
    <div class="photo-thumb-wrap">
      <img class="photo-thumb" id="photoPreview${i}" src="">
      <button type="button" class="photo-remove" data-idx="${i}" aria-label="Видалити фото ${i+1}"><span aria-hidden="true">✕</span></button>
    </div>`).join('');
  const fallbackFileIds = (calcState.tgPhotoFileIds && calcState.tgPhotoFileIds.length)
    ? calcState.tgPhotoFileIds
    : (calcState.tgPhotoFileId ? [calcState.tgPhotoFileId] : []);
  photos.forEach((p, i)=>{
    const img = document.getElementById('photoPreview'+i);
    const fallbackId = fallbackFileIds[i] || null;
    const resolved = getPhotoCached(p, (val)=>{ if(img) img.src = val; }, fallbackId);
    if(img) img.src = resolved || '';
  });
  const full = photos.length >= 3;
  if(cameraBtn) cameraBtn.disabled = full;
  if(galleryBtn) galleryBtn.disabled = full;
  const count = document.getElementById('ticketPhotoCount');
  if(count) count.textContent = photos.length + '/3';
}

// One batch per editor generation. A late callback must never mutate a new form.
let mtPhotoBatch;
function mtCurrentPhotos(){
  if(!mtPhotoBatch || mtPhotoBatch.session!==formSessionId)
    mtPhotoBatch={session:formSessionId,pending:new Set(),errors:0};
  return mtPhotoBatch;
}
async function mtWaitPhotos(){
  const batch=mtCurrentPhotos();
  while(batch.pending.size)await Promise.all([...batch.pending]);
  if(batch.session!==formSessionId)return false;
  if(batch.errors){
    if(!await openConfirmModal({title:'Не всі фото додано',message:'Не вдалося додати фото: '+batch.errors+'. Зберегти без них?',confirmLabel:'Зберегти без них'}))return false;
    batch.errors=0;
    return mtWaitPhotos();
  }
  return true;
}
function handlePhotoFile(file,onAttached){
  if(!file)return;
  if(document.getElementById('saveTicketBtn')?.disabled){showToast('Триває збереження. Фото не додано.');return;}
  const batch=mtCurrentPhotos();
  if((calcState.photos||[]).length+batch.pending.size>=3){showToast('Максимум 3 фото на заявку');return;}
  const task=(async()=>{
    const img=new Image(),url=URL.createObjectURL(file);
    try{
      img.src=url;await img.decode();
      if(batch.session!==formSessionId)return;
      const canvas=document.createElement('canvas'),scale=Math.min(1,800/img.width);
      canvas.width=Math.max(1,Math.round(img.width*scale));
      canvas.height=Math.max(1,Math.round(img.height*scale));
      canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);
      const data=canvas.toDataURL('image/jpeg',0.72);
      if(!data.startsWith('data:image/'))throw Error('PHOTO_ENCODE');
      const key=await storePhoto(data);
      if(!key)throw Error('PHOTO_STORE');
      if(batch.session!==formSessionId||calcState.photos.length>=3){await deletePhotoKey(key);return;}
      photoCacheSet(key,data);
      calcState.photos.push(key);
      calcState.photo=calcState.photos[0];
      formTouchedByUser=true;
      renderPhotoPreview();
      onAttached?.();
      if(await saveDraftToLocalStorage()===false)draftWarning();
    }finally{URL.revokeObjectURL(url);}
  })().catch(()=>{
    if(batch.session===formSessionId){batch.errors++;showToast('Фото не додано. Перевірте файл і вільне місце.');}
  }).finally(()=>batch.pending.delete(task));
  batch.pending.add(task);
  return task;
}

async function mtPhotoRetained(key){
  try{
    if(!MTSingleWriterLock.warn()||ticketsStorageDegraded||!ticketsDb)return true;
    const rescue=await draftRescueTransaction('readonly');
    const disk=await ticketsDbRead();
    if(!rescue.ok||disk.status!=='ok'||!MTSingleWriterLock.warn())return true;
    const snapshots=['ticketDraft','mtToolsCalculatorDraftV1','mtNetworkPointsV1','mtSavedDiagnosticsV1',
      'deletedTickets','pendingTicketsFallback','settings'].map(k=>JSON.parse(localStorage.getItem(k)||'null'));
    if(snapshots.some(value=>value!==null&&typeof value!=='object'))return true;
    if(snapshots.slice(0,2).some(value=>value!==null&&!value.state))return true;
    if(Object.keys(localStorage).some(k=>k.startsWith('mtDraftQuarantine:')))return true;
    return MTBackupBlocks.refs([snapshots,rescue.value,disk.value,tickets,deletedTickets,calcState,
      toolsCalculatorDraft,toolsDiagnostics,toolsPhotoOwnerRecords(),settings.homePassports]).includes(key);
  }catch{return true;}
}
