/* ---- Пасивний рендеринг навігатора адресів і профілю абонента ----
   Будує дані та HTML без обробників, мережі або зміни стану. */

// Mass incidents are references in history, never separate bills or subscriber records.
function addrHistoryKey(value){
  return String(value??'').normalize('NFC').trim().toLocaleLowerCase('uk')
    .replace(/[’‘ʼ]/g,"'").replace(/[–—‑]/g,'-').replace(/\s+/g,' ');
}
// A passport belongs to a house, never to an individual subscriber/ticket.
const MT_HOME_PASSPORT_FIELDS=[
  ['entrances','Під’їзди','Наприклад, 1-й під’їзд з двору, 2-й з вулиці',500],
  ['access','Ключі та доступ','У кого ключі від підвалу, горища, технічного поверху; по під’їздах',500],
  ['point','Розташування обладнання','Муфта, бокс, вузол, поверх або під’їзд',500],
  ['entry','Ввід та маршрут кабелю','Де заходить оптика, шахта, стояк, маршрут',500],
  ['note','Примітки майстра','Що важливо знати при наступному виїзді',1000]
];
const mtHomePassportAddress=value=>{
  const fields=['city','street','house'];
  if(!value||!fields.every(k=>typeof value[k]==='string'&&value[k].trim()&&value[k].length<=240))return null;
  const address=Object.fromEntries(fields.map(k=>[k,value[k].trim()]));
  return address.house==='(без номера)'?null:address;
};
const mtHomePassportKey=address=>JSON.stringify(['city','street','house'].map(k=>addrHistoryKey(address[k])));
function mtHomePassportRows(value){
  if(value===undefined)return [];
  if(!Array.isArray(value)||value.length>5000)throw Error('INVALID_HOME_PASSPORTS');
  const keys=new Set();
  return value.map(row=>{
    const address=mtHomePassportAddress(row);
    if(!address||typeof row.updatedAt!=='string')throw Error('INVALID_HOME_PASSPORT');
    const key=mtHomePassportKey(address);
    if(keys.has(key))throw Error('DUPLICATE_HOME_PASSPORT');
    keys.add(key);
    const clean={...address,updatedAt:row.updatedAt};
    if(row.geoLat!=null||row.geoLng!=null){
      if(typeof row.geoLat!=='number'||typeof row.geoLng!=='number'||!Number.isFinite(row.geoLat)||!Number.isFinite(row.geoLng)||Math.abs(row.geoLat)>90||Math.abs(row.geoLng)>180)throw Error('INVALID_HOME_GEO');
      clean.geoLat=row.geoLat;clean.geoLng=row.geoLng;
    }
    if(row.photoKeys!==undefined){
      if(!Array.isArray(row.photoKeys)||row.photoKeys.length>6||new Set(row.photoKeys).size!==row.photoKeys.length||row.photoKeys.some(key=>typeof key!=='string'||!/^idb:[a-zA-Z0-9_-]{1,120}$/.test(key)))throw Error('INVALID_HOME_PHOTOS');
      clean.photoKeys=row.photoKeys.slice();
    }
    for(const [id,,,max] of MT_HOME_PASSPORT_FIELDS){
      if(typeof row[id]!=='string'||row[id].length>max)throw Error('INVALID_HOME_PASSPORT_FIELD');
      clean[id]=row[id];
    }
    return clean;
  });
}
function mtStreetResolver(book){
  const api=globalThis.MTTicketAddressLink;
  return api?.forRender?.(book)||(a=>api?.linkResolution(book,a.city,a.street));
}
function mtPassportIndex(rows,book,resolve=mtStreetResolver(book)){
  const exact=new Map(),linked=new Map();
  const canonical=a=>{
    const r=resolve(a);
    return r?.cityId&&r.streetId?JSON.stringify([r.cityId,r.streetId,addrHistoryKey(a.house)]):null;
  };
  rows.forEach((row,index)=>{
    const key=mtHomePassportKey(row),id=canonical(row),entry={row,index};
    if(!exact.has(key))exact.set(key,entry);
    if(id)linked.set(id,linked.has(id)?{row:null,index:-1,ambiguous:true}:entry);
  });
  return address=>linked.get(canonical(address))||exact.get(mtHomePassportKey(address))||{row:null,index:-1};
}
function mtHomePassportLookup(address,rows,book){
  const valid=mtHomePassportAddress(address);
  if(!valid)return {row:null,index:-1};
  return mtPassportIndex(rows,book)(valid);
}
function mtHomeIdentity(address,book,resolveStreet){
  const valid=mtHomePassportAddress(address);
  if(!valid)return null;
  const link=resolveStreet?resolveStreet(valid):globalThis.MTTicketAddressLink?.linkResolution(book,valid.city,valid.street);
  return link?.cityId&&link?.streetId?JSON.stringify([link.cityId,link.streetId,addrHistoryKey(valid.house)]):mtHomePassportKey(valid);
}
function mtHomeDirectoryRows(source,passports,book,identity){
  if(!identity){const resolve=mtStreetResolver(book);identity=a=>mtHomeIdentity(a,book,resolve);}
  const grouped=new Map(),identities=new Map();
  const ensure=address=>{
    const valid=mtHomePassportAddress(address);
    if(!valid)return null;
    const folded=mtHomePassportKey(valid);
    if(!identities.has(folded))identities.set(folded,identity(valid));
    const key=identities.get(folded);
    if(!key)return null;
    if(!grouped.has(key))grouped.set(key,{address:valid,apartments:new Map(),saved:false});
    return grouped.get(key);
  };
  function add(address,ticket,ordinary){
    const apt=String(address.apartment||'').trim();
    if(!apt||apt==='(без кв.)'){
      if(ordinary){const g=ensure(address);if(g)g.unassigned=true;}
      return;
    }
    const group=ensure(address);if(!group)return;
    const key=addrHistoryKey(apt);
    if(!group.apartments.has(key))group.apartments.set(key,{address:{...mtHomePassportAddress(address),apartment:apt},name:'',connected:false,latest:null,ordinary:false});
    const value=group.apartments.get(key);
    if(ordinary&&(!value.ordinary||ticketSortKey(ticket)>ticketSortKey(value.latest))){
      value.address={...mtHomePassportAddress(address),apartment:apt};value.latest=ticket;value.name=ticket.clientName||'';value.ordinary=true;
    }
    if(ordinary&&ticket.type==='Підключення')value.connected=true;
  }
  for(const ticket of source||[]){
    if(ticket.nodeWorkPointId)continue;
    if(globalThis.MTTicketIncident?.is(ticket))addrIncidentRows(ticket).forEach(row=>add(row,ticket,false));
    else add(ticket,ticket,true);
  }
  for(const row of passports||[]){const group=ensure(row);if(group)group.saved=true;}
  return [...grouped.values()].filter(group=>group.saved||group.apartments.size>=1).map(group=>({...group,apartments:[...group.apartments.values(),...(group.unassigned?[{address:{...group.address,apartment:'(без кв.)'},unassigned:true}]:[])].sort((a,b)=>a.address.apartment.localeCompare(b.address.apartment,'uk',{numeric:true}))}));
}
// The map is a view of the directory: one building, independent of ticket count.
function mtCompassMapObjects(source,networkPoints,passports,book){
  const core=globalThis.MTToolsCore,raw=core.mapObjects(source,networkPoints);
  let saved=[];try{saved=mtHomePassportRows(passports);}catch(_error){}
  // Per render only. A second canonical match deliberately poisons that bucket.
  const streets=new Map(),index=new Map(),exact=new Map();
  const lookupStreet=mtStreetResolver(book);
  const resolveStreet=a=>{
    const key=JSON.stringify([a.city,a.street]);
    if(!streets.has(key))streets.set(key,lookupStreet(a));
    return streets.get(key);
  };
  const identity=a=>mtHomeIdentity(a,book,resolveStreet);
  for(const row of saved){
    const id=identity(row);
    exact.set(mtHomePassportKey(row),row);
    index.set(id,index.has(id)?{ambiguous:true}:{row});
  }
  const houses=mtHomeDirectoryRows(source,saved,book,identity),byId=new Map(houses.map(h=>[identity(h.address),h]));
  const positions=new Map(),identities=new Map();
  for(const ticket of source||[]){
    if(ticket.nodeWorkPointId||globalThis.MTTicketIncident?.is(ticket))continue;
    const valid=mtHomePassportAddress(ticket);if(!valid)continue;
    const folded=mtHomePassportKey(valid);
    if(!identities.has(folded))identities.set(folded,identity(valid));
    const id=identities.get(folded);if(!byId.has(id))continue;
    if(!positions.has(id))positions.set(id,[]);positions.get(id).push(ticket);
  }
  const result=raw.filter(item=>item.kind!=='home'||!byId.has(identity(item)));
  for(const [id,house] of byId){
    const match=index.get(id)||{row:exact.get(mtHomePassportKey(house.address))};
    const explicit=!match.ambiguous&&match.row?core.explicitCoordinates(match.row):null;
    const newest=core.latestPosition(positions.get(id)||[]);
    const point=explicit||(newest&&(core.explicitCoordinates(newest)||core.parseCoordinates(newest.geoLink)));
    if(!point)continue;
    result.push({kind:'home',id,category:'apartment',...house.address,...point,name:core.addressLabel(house.address),passport:true,profiles:house.apartments.map(a=>({id:core.profileId(a.address),address:core.addressLabel(a.address),apartment:a.address.apartment}))});
  }
  return result;
}
function mtHomePhotoOwnerRecords(value){
  try{return mtHomePassportRows(value).filter(row=>row.photoKeys?.length).map(row=>({photos:row.photoKeys}));}catch(_error){return [];}
}
// One bounded view. Check both the revision and relevant in-place changes.
let mtLastDirectory;
function mtDirectoryView(){
  const book=settings.addressBook,passports=settings.homePassports;
  const signature=JSON.stringify([typeof ticketsRevision==='undefined'?null:ticketsRevision,
    book,passports,tickets.map(t=>[t.id,t.city,t.street,t.house,t.apartment,t.type,
      t.clientName,t.date,t.time,t.nodeWorkPointId,t.massIncident])]);
  if(mtLastDirectory?.signature===signature&&mtLastDirectory.source.every((t,i)=>t===tickets[i]))return mtLastDirectory;
  const resolve=mtStreetResolver(book),identity=a=>mtHomeIdentity(a,book,resolve);
  let saved=[],invalid=false;
  try{saved=mtHomePassportRows(passports);}catch(_){invalid=true;}
  const rows=mtHomeDirectoryRows(tickets,saved,book,identity);
  const houses=new Map(rows.map(row=>[identity(row.address),row]));
  mtLastDirectory={signature,source:tickets.slice(),saved,invalid,rows,identity,houses,
    lookup:mtPassportIndex(saved,book,resolve),resolve};
  return mtLastDirectory;
}
function mtHomeDirectory(){return mtDirectoryView().rows;}
function mtDirectoryNavigation(){
  const view=mtDirectoryView();
  if(!view.nav)view.nav=mtHomeDirectoryNavRows(view.rows,settings.addressBook,view.resolve);
  return view.nav;
}
// Canonical labels only for uniquely resolved address-book entries. Never create or rewrite cities/streets.
function mtHomeDirectoryNavRows(rows,book,resolve=mtStreetResolver(book)){
  const cities=new Map((book?.cities||[]).map(c=>[c.id,c]));
  const streets=new Map((book?.streets||[]).map(st=>[st.id,st]));
  return rows.map(item=>{
    const {address}=item,link=resolve(address);
    const city=link?.cityId&&cities.get(link.cityId);
    const street=link?.streetId&&streets.get(link.streetId);
    return {...item,cityKey:city?'id:'+city.id:'text:'+addrHistoryKey(address.city),
      streetKey:street?'id:'+street.id:'text:'+addrHistoryKey(address.street),
      cityLabel:city?.name||address.city,streetLabel:street?.name||address.street};
  }).sort((a,b)=>[a.cityLabel,a.streetLabel,a.address.house].join(' ').localeCompare([b.cityLabel,b.streetLabel,b.address.house].join(' '),'uk',{numeric:true}));
}
function mtHomeDirectoryEntry(address){
  const valid=mtHomePassportAddress(address);
  if(!valid)return null;
  const view=mtDirectoryView();
  return view.houses.get(view.identity(valid))||null;
}
function mtHomePassportEligible(address){
  if(!mtHomePassportAddress(address))return false;
  try{return !!mtHomeDirectoryEntry(address);}catch(_e){return false;}
}
// Never guess between conflicting positions or copy coordinates across different houses.
function mtHomeGeoPrefill(address,source=tickets,passports=settings.homePassports,book=settings.addressBook){
  const apt=addrHistoryKey(address?.apartment);
  const resolve=mtStreetResolver(book),key=mtHomeIdentity(address,book,resolve);
  if(!key||!globalThis.MTToolsCore||/AMBIGUOUS/.test(resolve(address)?.status||''))return null;
  const core=globalThis.MTToolsCore,coords=t=>core.explicitCoordinates(t)||core.parseCoordinates(t?.geoLink);
  const related=(source||[]).filter(t=>!t.nodeWorkPointId&&!globalThis.MTTicketIncident?.is(t)&&mtHomeIdentity(t,book,resolve)===key);
  const own=core.latestPosition(related.filter(t=>addrHistoryKey(t.apartment)===apt&&t.geoSource!=='house'));
  const make=(point,origin)=>({geoLat:point.lat,geoLng:point.lng,geoLink:core.googleMapsUrl(point),geoSource:origin,geoRecordedAt:null,geoAccuracy:null});
  if(!apt||apt==='(без кв.)'){
    // A passport or even one apartment rules out a private-house inference.
    try{
      const passport=mtHomePassportLookup(address,mtHomePassportRows(passports),book);
      if(passport.row||passport.ambiguous)return null;
    }catch{return null;}
    const positions=new Map();
    for(const t of related){
      const apartment=addrHistoryKey(t.apartment);
      if(apartment&&apartment!=='(без кв.)')return null;
      const point=coords(t);
      if(point)positions.set(point.lat+','+point.lng,point);
    }
    return positions.size===1?make(positions.values().next().value,'house'):null;
  }
  if(own)return make(coords(own),'house');
  try{
    const row=mtHomePassportLookup(address,mtHomePassportRows(passports),book).row;
    if(row&&coords(row))return make(coords(row),'house');
  }catch(_e){return null;}
  const unique=new Map();
  for(const t of related){
    if(!addrHistoryKey(t.apartment)||t.geoSource==='house')continue;
    const point=coords(t);
    if(point)unique.set(point.lat.toFixed(5)+','+point.lng.toFixed(5),point);
  }
  return unique.size===1?make(unique.values().next().value,'house'):null;
}
function mtCompassHouseIcon(apartmentBuilding){return apartmentBuilding?'🏢':'🏠';}
function mtHomePassportButtonHtml(address,eligible=mtHomePassportEligible(address)){
  const valid=mtHomePassportAddress(address);
  if(!valid||!eligible)return '';
  let saved=false;
  try{saved=!!mtDirectoryView().lookup(valid).row;}catch(_e){}
  return `<button type="button" class="btn btn-block home-passport-btn" data-house-passport="${escapeHtml(JSON.stringify({...valid,apartment:address.apartment||''}))}"><span>🏢 Паспорт будинку</span><small>${saved?'Є дані':'Додати'}</small><span aria-hidden="true">›</span></button>`;
}
function addrIncidentRows(ticket){
  if(!globalThis.MTTicketIncident?.is(ticket))return [];
  const incident=MTTicketIncident.normalize(ticket.massIncident);
  if(!incident.city)return [];
  return incident.rows.map(row=>({city:incident.city,street:row.street,house:row.house,apartment:row.apartment}));
}
function buildAddressTree(order){
  const tree=new Map();
  function add(city,street,house,index){
    if(!city||!street)return;
    if(order){
      if(order.level==='city')order.latest.set(city,Math.max(order.latest.get(city)??-1,index));
      if(city===order.city){
        if(order.level==='street')order.latest.set(street,Math.max(order.latest.get(street)??-1,index));
        if(order.level==='house'&&street===order.street)order.latest.set(house,Math.max(order.latest.get(house)??-1,index));
      }
    }
    if(!tree.has(city))tree.set(city,new Map());
    const streets=tree.get(city);
    if(!streets.has(street))streets.set(street,new Set());
    streets.get(street).add(house);
  }
  // Keep existing ordinary address spelling and grouping. Add incident-only
  // addresses in a second pass, preferring unambiguous existing labels.
  tickets.forEach((t,i)=>{
    if(!t.nodeWorkPointId&&!globalThis.MTTicketIncident?.is(t))add((t.city||'').trim(),(t.street||'').trim(),(t.house||'').trim()||'(без номера)',i);
  });
  const existing=(values,label)=>{
    if(values.has(label))return label;
    const matches=[...values.keys()].filter(v=>addrHistoryKey(v)===addrHistoryKey(label));
    return matches.length===1?matches[0]:label;
  };
  tickets.forEach((t,i)=>addrIncidentRows(t).forEach(row=>{
    const city=existing(tree,row.city),streets=tree.get(city)||new Map(),street=existing(streets,row.street);
    const house=existing(streets.get(street)||new Set(),row.house);
    add(city,street,house,i);
  }));
  // Keep a saved house reachable even if its last historical ticket was deleted.
  try{
    for(const row of mtHomePassportRows(typeof settings==='undefined'?undefined:settings.homePassports)){
      const city=existing(tree,row.city),streets=tree.get(city)||new Map(),street=existing(streets,row.street);
      add(city,street,existing(streets.get(street)||new Set(),row.house),-1);
    }
  }catch(_e){} // Invalid imports must not block the ordinary address navigator.
  return tree;
}

function getApartmentGroupsForHouse(city, street, house){
  const groups=new Map();
  const seen=new Map();
  function add(key,t){
    if(!groups.has(key)){groups.set(key,[]);seen.set(key,new Set());}
    // Legacy records may have no ID: never collapse distinct records into "undefined".
    const id=t.id==null||t.id===''?t:String(t.id);
    if(!seen.get(key).has(id)){groups.get(key).push(t);seen.get(key).add(id);}
  }
  tickets.forEach(t=>{
    if(t.nodeWorkPointId||globalThis.MTTicketIncident?.is(t))return;
    if((t.city||'').trim()===city&&(t.street||'').trim()===street&&((t.house||'').trim()||'(без номера)')===house)
      add(ticketApartmentKey(t),t);
  });
  const matchAddress=row=>addrHistoryKey(row.city)===addrHistoryKey(city)&&addrHistoryKey(row.street)===addrHistoryKey(street)&&addrHistoryKey(row.house)===addrHistoryKey(house);
  tickets.forEach(t=>addrIncidentRows(t).filter(matchAddress).forEach(row=>{
    const key=ticketApartmentKey(row);
    const matching=[...groups.keys()].filter(k=>addrHistoryKey(k)===addrHistoryKey(key));
    add(groups.has(key)?key:matching.length===1?matching[0]:key,t);
  }));
  return groups;
}

function mtHomeApartmentTickets(address){
  const book=settings.addressBook,resolve=mtStreetResolver(book),id=mtHomeIdentity(address,book,resolve),apt=addrHistoryKey(address.apartment),seen=new Set();
  if(!id||!apt)return [];
  const same=a=>mtHomeIdentity(a,book,resolve)===id&&(addrHistoryKey(a.apartment)||'(без кв.)')===apt;
  return tickets.filter(t=>{
    if(t.nodeWorkPointId)return false;
    const match=globalThis.MTTicketIncident?.is(t)?addrIncidentRows(t).some(same):same(t);
    if(!match)return false;
    const key=t.id==null||t.id===''?t:String(t.id);
    if(seen.has(key))return false;seen.add(key);return true;
  });
}
function addrNavBreadcrumbHtml(){
  const crumbs = [`<span class="chip addr-nav-crumb" data-crumb="city" style="cursor:pointer;">🧭 Усі міста</span>`];
  if(addrNavState.city) crumbs.push(`<span class="chip addr-nav-crumb" data-crumb="street" style="cursor:pointer;">${escapeHtml(addrNavState.city)}</span>`);
  if(addrNavState.street) crumbs.push(`<span class="chip addr-nav-crumb" data-crumb="house" style="cursor:pointer;">${escapeHtml(addrNavState.street)}</span>`);
  if(addrNavState.house && (addrNavState.level==='profiles' || addrNavState.level==='tickets')) crumbs.push(`<span class="chip addr-nav-crumb" data-crumb="profiles" style="cursor:pointer;">буд. ${escapeHtml(addrNavState.house)}</span>`);
  return `<div class="row wrap addr-nav-breadcrumb">${crumbs.join('')}</div>`;
}

function addrNavTitle(){
  const tree = buildAddressTree();
  if(addrNavState.level==='city') return `Місто (${tree.size})`;
  if(addrNavState.level==='street') return addrNavState.city;
  if(addrNavState.level==='house') return `${addrNavState.city}, ${addrNavState.street}`;
  if(addrNavState.level==='profiles') return `буд. ${addrNavState.house} — профілі`;
  if(addrNavState.level==='tickets') return addrNavState.apartment && addrNavState.apartment!=='(без кв.)' ? `буд. ${addrNavState.house}, кв. ${addrNavState.apartment}` : `буд. ${addrNavState.house}`;
  return 'Навігатор адрес';
}

function addrProfileSummaryButtonHtml(list, addrLabel, dataAttrs){
  const named = list.filter(t=>!globalThis.MTTicketIncident?.is(t)&&(t.clientName || t.phone));
  const primary = named[0] || null;
  const name = primary && primary.clientName ? primary.clientName : 'Ім’я невідоме';
  const phone = primary && primary.phone ? primary.phone : '';
  return `
    <button type="button" class="btn btn-block addr-profile-btn" ${dataAttrs} style="text-align:left; justify-content:space-between; margin-bottom:8px; height:auto; padding:12px 14px;">
      <span>
        <div style="font-size:15px; font-weight:700; margin-bottom:2px;">📍 ${escapeHtml(addrLabel)}</div>
        <div style="font-size:12px; opacity:.7; margin-bottom:1px;">👤 ${escapeHtml(name)}</div>
        <div style="font-size:12px; opacity:.7;">${phone ? escapeHtml(phone)+' · ' : ''}${list.length} заявок</div>
      </span>
      <span style="opacity:.5;">›</span>
    </button>`;
}

function addrAbonentProfileHtml(history, keySuffix='', ticketCardsHtml='', address={}){
  const list=history.filter(t=>!globalThis.MTTicketIncident?.is(t));
  // NEW: шапка тепер завжди показується (адреса й кількість заявок відомі
  // завжди) — раніше вона повністю зникала, якщо жодна заявка ще не мала
  // заповненого ПІБ/телефону, що і виглядало як "профіль десь загубився".
  const named = list.filter(t=>!globalThis.MTTicketIncident?.is(t)&&(t.clientName || t.phone)); // list вже відсортовано від новіших до старіших
  const primary = named[0] || null;
  const seen = primary ? new Set([`${primary.clientName||''}|${primary.phone||''}`]) : new Set();
  const others = [];
  named.slice(primary?1:0).forEach(t=>{
    const key = `${t.clientName||''}|${t.phone||''}`;
    if(!seen.has(key)){ seen.add(key); others.push(t); }
  });
  // NEW: повна адреса — першим рядком у профілі, крупніше за ПІБ (адреса тут
  // головний орієнтир, ПІБ — другорядний підпис)
  const first = list[0] || address;
  const addrLine = [first.city, first.street, first.house ? `${first.house}` : '', first.apartment ? `кв. ${first.apartment}` : ''].filter(Boolean).join(', ');
  // NEW: фото абонента — не зберігаємо його додатково на телефоні "про
  // всяк випадок": кнопка підвантажує знімки лише за запитом (з локального
  // кешу IndexedDB, якщо вже завантажували, інакше — напряму з Telegram), і
  // тепер її можна натиснути повторно, щоб знову приховати фото.
  // keySuffix — коли на екрані одночасно кілька профілів (результати
  // пошуку по кількох адресах), id мають бути унікальними для кожного.
  // NEW: раніше показувалось лише ОДНЕ (найсвіжіше) фото з усіх заявок за
  // адресою — тепер збираємо фото з УСІХ заявок (кожен виклик міг мати своє
  // фото), щоб у профілі було видно всю ситуацію по адресі одразу.
  const photoEntries = [];
  list.forEach(t=>{
    const keys = (t.photos && t.photos.length) ? t.photos : (t.photo ? [t.photo] : []);
    const fileIds = (t.tgPhotoFileIds && t.tgPhotoFileIds.length)
      ? t.tgPhotoFileIds
      : (t.tgPhotoFileId ? [t.tgPhotoFileId] : []);
    keys.forEach((key, i)=>{ if(key) photoEntries.push({key, fileId: fileIds[i] || null}); });
  });
  const wrapId = `abonentProfilePhotoWrap${keySuffix}`;
  const photoBtnHtml = photoEntries.length ? `
    <button type="button" class="btn btn-sm abonent-photo-btn" data-wrap-id="${wrapId}" data-photo-keys='${escapeHtml(JSON.stringify(photoEntries.map(p=>p.key)))}' data-tg-file-ids='${escapeHtml(JSON.stringify(photoEntries.map(p=>p.fileId)))}' style="margin-top:8px;">📷 Показати фото (${photoEntries.length})</button>
    <div id="${wrapId}" class="hidden row wrap" style="gap:8px; margin-top:8px;"></div>`
    : `<div style="font-size:12px; color:var(--text-faint); margin-top:8px;">📷 Фото до жодної заявки тут не додано</div>`;
  // NEW: номер договору/логін/пароль — це дані абонента, а не конкретного
  // візиту: показуємо один раз у профілі (з найсвіжішої заявки, де вони є),
  // а не дублюємо в кожній картці нижче (там вони прибрані).
  const acctTicket = list.find(t=>t.contractNumber || t.login || t.password);
  const acctHtml = acctTicket ? `
    <div style="margin-top:8px; padding:8px 10px; border-radius:8px; background:var(--surface-2); border:1px solid var(--accent); font-size:13.5px; line-height:1.6;">
      ${acctTicket.contractNumber ? `📄 <strong>№ дог.:</strong> ${escapeHtml(acctTicket.contractNumber)}<br>` : ''}
      ${acctTicket.login ? `👤 <strong>Логін:</strong> <span style="font-family:var(--mono);">${escapeHtml(acctTicket.login)}</span><br>` : ''}
      ${acctTicket.password ? `🔑 <strong>Пароль:</strong> <button type="button" class="btn btn-sm mt-reveal" data-ticket-key="${escapeHtml(String(acctTicket.id))}" aria-label="Показати пароль на 10 секунд">Показати</button>` : ''}
    </div>` : '';
  // NEW: додаткові телефони абонента (окрім основного) — рівня профілю, як
  // і решта полів; беремо з найсвіжішої заявки, де вони вказані.
  const extraPhonesTicket = list.find(t=>t.extraPhones && t.extraPhones.length);
  const phones = [primary?.phone, ...(extraPhonesTicket?.extraPhones || [])].filter(Boolean);
  const phonesHtml = phones.length
    ? `<div class="abonent-phones">${phones.map(p=>`<a href="tel:${escapeHtml(p)}" class="abonent-phone">📞 ${escapeHtml(p)}</a>`).join('')}</div>`
    : '<div class="abonent-name">📞 телефон не вказано</div>';
  // NEW: примітка про абонента (не про конкретний візит — та примітка
  // (masterNote) лишається в кожній заявці окремо) — теж рівня профілю.
  // Тепер має власну кнопку редагування — не треба заходити в повне
  // "Редагувати абонента", щоб просто дописати чи виправити примітку.
  const noteTicket = list.find(t=>t.abonentNote);
  const noteIdsJson = escapeHtml(JSON.stringify(list.map(t=>t.id)));
  const noteVal = (noteTicket && noteTicket.abonentNote) || '';
  const noteHtml = noteVal
    ? `<div style="margin-top:8px; padding:8px 10px; border-radius:8px; background:var(--surface-2); border:1px dashed var(--text-dim); font-size:13px; color:var(--text-dim); display:flex; justify-content:space-between; align-items:flex-start; gap:8px;">
        <span style="white-space:pre-wrap;">📝 ${escapeHtml(noteVal)}</span>
        <button type="button" class="btn btn-sm abonent-note-edit-btn" data-ids="${noteIdsJson}" data-note="${escapeHtml(noteVal)}" title="Редагувати примітку" style="flex-shrink:0;">✏️</button>
      </div>`
    : `<button type="button" class="btn btn-sm abonent-note-edit-btn abonent-note-add" data-ids="${noteIdsJson}" data-note="">📝 Додати примітку</button>`;
  // NEW: кнопки "Договір" і "Перейти" (геолокація) тепер тут, на рівні
  // профілю — а не дублюються в кожній картці заявки нижче
  const mapPointTicket=globalThis.MTToolsCore?.latestPosition?.(list);
  const geoTicket=mapPointTicket||list.find(t=>globalThis.MTToolsCore?.googleMapsUrl?.(t));
  // NEW: геолокацію тепер можна не лише переглянути ("Перейти"), а й
  // додати/виправити прямо з профілю — застосовується одразу до ВСІХ
  // заявок за цією адресою, як і решта полів профілю.
  const geoIdsJson = escapeHtml(JSON.stringify(list.map(t=>t.id)));
  const geoEditBtnHtml = `<button type="button" class="btn btn-sm abonent-geo-edit-btn" data-ids="${geoIdsJson}" data-geo-link="${escapeHtml(geoTicket ? geoTicket.geoLink : '')}" title="${geoTicket ? 'Редагувати посилання Google Maps' : 'Додати геолокацію'}" >${geoTicket ? '✏️ Посилання' : '📍 Додати геолокацію'}</button>`;
  const mapPointBtnHtml = `<button type="button" class="btn btn-sm abonent-map-point-btn" data-ids="${geoIdsJson}" title="Вибрати або уточнити точку на карті">${mapPointTicket?'📍 На карті':'📍 Додати точку'}</button>`;
  const actionBtnsHtml = `
    <div class="abonent-action-grid">
      <!-- NEW: раніше кнопка "Договір" з'являлась лише за наявності номера
           договору — але showDogovor() і так коректно показує картку/QR і
           без нього (просто без рядка "№ ..."). Якщо номер невідомий (лише
           логін/пароль від диспетчера, без офіційного номера) — кнопка
           тепер теж доступна, щоб абонент міг відсканувати ті ж дані. -->
      ${acctTicket ? `<button type="button" class="btn btn-sm contract-ticket-btn" data-id="${escapeHtml(acctTicket.id)}">📜 Договір</button>` : ''}
      ${geoTicket ? `<a href="${escapeHtml(MTToolsCore.googleMapsUrl(geoTicket))}" target="_blank" rel="noopener" class="btn btn-sm">🗺️ Google Maps</a>` : ''}
      ${geoEditBtnHtml}
      ${mapPointBtnHtml}
    </div>`;
  const diagnosticsHtml = list.length&&typeof toolsProfileDiagnosticsHtml==='function' ? toolsProfileDiagnosticsHtml(list) : '';
  // NEW: редагування ПІБ/телефону/адреси/логіна/пароля/договору просто в
  // профілі — застосовується одразу до ВСІХ заявок за цією адресою (додає,
  // де не було, виправляє, де було). Дані пакуємо в один data-атрибут, щоб
  // не тягнути купу окремих data-*.
  const editData = {
    ids: list.map(t=>t.id),
    clientName: primary && primary.clientName || '', phone: primary && primary.phone || '',
    city: first.city||'', street: first.street||'', house: first.house||'', apartment: first.apartment||'',
    login: acctTicket && acctTicket.login || '', accountTicketKey: acctTicket ? String(acctTicket.id) : null,
    contractNumber: acctTicket && acctTicket.contractNumber || '',
    note: noteTicket && noteTicket.abonentNote || '',
    extraPhones: (extraPhonesTicket && extraPhonesTicket.extraPhones) || []
  };
  // NEW: "Створити заявку" з профілю — той самий тип-пікер, що й на "+
  // Заявка", але форма одразу відкривається з підставленими даними абонента
  // (адреса/ПІБ/телефон/логін/пароль/договір), як просив користувач.
  const newTicketPrefill = {
    city: editData.city, street: editData.street, house: editData.house, apartment: editData.apartment,
    clientName: editData.clientName, phone: editData.phone,
    login: editData.login, accountTicketKey: editData.accountTicketKey, contractNumber: editData.contractNumber
  };
  const tabId = name=>`abonentTab-${name}${keySuffix}`;
  const panelId = name=>`abonentPanel-${name}${keySuffix}`;
  const tabs = [['tickets',`Заявки ${history.length}`],['data','Дані'],['diagnostics','Діагностика'],['photos',`Фото${photoEntries.length?' '+photoEntries.length:''}`]];
  const tabHtml = tabs.map(([name,label])=>`<button type="button" class="btn abonent-tab${name==='tickets'?' active':''}" role="tab" id="${tabId(name)}" aria-selected="${name==='tickets'}" aria-controls="${panelId(name)}" data-abonent-tab="${name}">${escapeHtml(label)}</button>`).join('');
  const panel = (name,html)=>`<section role="tabpanel" id="${panelId(name)}" aria-labelledby="${tabId(name)}" data-abonent-panel="${name}"${name==='tickets'?'':' hidden'}>${html}</section>`;
  const eligibleHouse=mtHomePassportEligible(first);
  const extraWarning = others.length ? `<div class="abonent-warning">⚠️ Раніше тут також траплялось: ${others.map(o=>escapeHtml([o.clientName,o.phone].filter(Boolean).join(' · '))).join('; ')} — можливо, інший абонент</div>` : '';
  return `
    ${typeof toolsMapReturnButtonHtml==='function'?toolsMapReturnButtonHtml():''}
    <div class="abonent-profile">
      <div class="card abonent-profile-card">
        <div class="abonent-heading">
          <div class="abonent-address"><span aria-hidden="true">${mtCompassHouseIcon(eligibleHouse)}</span> ${escapeHtml(addrLine || 'Адреса не вказана')}</div>
          ${list.length?`<button type="button" class="btn btn-sm abonent-edit-btn" data-profile="${escapeHtml(JSON.stringify(editData))}" title="Редагувати дані абонента" aria-label="Редагувати дані абонента">✏️</button>`:''}
        </div>
        <div class="abonent-name">👤 ${escapeHtml(primary && primary.clientName ? primary.clientName : 'Ім’я невідоме')}</div>
        ${phonesHtml}
        ${extraWarning}
        ${mtHomePassportButtonHtml(first,eligibleHouse)}
      </div>
      <div class="abonent-tabs" role="tablist" aria-label="Кабінет абонента">${tabHtml}</div>
      <div class="abonent-panels">
        ${panel('tickets',`<div class="ticket-list">${ticketCardsHtml}</div>`)}
        ${panel('data',`<div class="card abonent-extra">${list.length?acctHtml+noteHtml+actionBtnsHtml+(typeof toolsAddressNodeHtml==='function'?toolsAddressNodeHtml(first):''):'Дані абонента ще не додані. Створіть звичайну заявку для цієї адреси.'}</div>`)}
        ${panel('diagnostics',`<div class="card abonent-extra">${diagnosticsHtml||'<div class="empty-state">Діагностика недоступна</div>'}</div>`)}
        ${panel('photos',`<div class="card abonent-extra">${photoBtnHtml}</div>`)}
      </div>
      <div class="abonent-footer"><button type="button" class="btn btn-accent btn-block abonent-new-ticket-btn" data-prefill="${escapeHtml(JSON.stringify(newTicketPrefill))}">＋ Нова заявка</button></div>
    </div>`;

}

function addrNavResultsAreaHtml(){
  const fold=value=>value.trim().toLocaleLowerCase('uk').replace(/[’‘ʼ]/g,"'").replace(/[–—‑]/g,'-').replace(/\s+/g,' ');
  const query=fold(addrNavSearchQuery);
  const matches=value=>!query||fold(value).includes(query);
  const latest=new Map();
  const tree=buildAddressTree({...addrNavState,latest});
  const byNewest=(a,b)=>latest.get(b)-latest.get(a);
  let bodyHtml = addrNavState.level==='tickets' ? '' : addrNavBreadcrumbHtml();

  if(addrNavState.level==='city'){
    const cities = [...tree.keys()].filter(matches).sort(byNewest);
    bodyHtml += cities.length ? cities.map(city=>`
      <button type="button" class="btn btn-block addr-nav-city-btn" data-city="${escapeHtml(city)}" style="justify-content:space-between; margin-bottom:6px;">
        <span>🏙️ ${escapeHtml(city)}</span><span style="opacity:.6; font-weight:400;">${tree.get(city).size} вул. ›</span>
      </button>`).join('') : `<div class="empty-state" style="padding:24px 10px;"><div class="es-icon">🗺️</div>${query?'Населених пунктів не знайдено':'Ще немає заявок зі структурованою адресою'}</div>`;
  } else if(addrNavState.level==='street'){
    const streetsMap = tree.get(addrNavState.city) || new Map();
    const streets = [...streetsMap.keys()].filter(matches).sort(byNewest);
    bodyHtml += streets.length ? streets.map(street=>`
      <button type="button" class="btn btn-block addr-nav-street-btn" data-street="${escapeHtml(street)}" style="justify-content:space-between; margin-bottom:6px;">
        <span>🛣️ ${escapeHtml(street)}</span><span style="opacity:.6; font-weight:400;">${streetsMap.get(street).size} буд. ›</span>
      </button>`).join('') : `<div class="empty-state" style="padding:24px 10px;">Вулиць не знайдено</div>`;
  } else if(addrNavState.level==='house'){
    const streetsMap = tree.get(addrNavState.city) || new Map();
    const houses = [...(streetsMap.get(addrNavState.street) || new Set())].filter(matches).sort(byNewest);
    const book=typeof settings==='undefined'?null:settings.addressBook;
    const resolve=mtStreetResolver(book);
    let buildings=new Set();try{buildings=new Set(mtHomeDirectoryRows(tickets,mtHomePassportRows(typeof settings==='undefined'?undefined:settings.homePassports),book).map(row=>mtHomeIdentity(row.address,book,resolve)));}catch(_error){}
    bodyHtml += houses.length ? houses.map(house=>`
      <button type="button" class="btn btn-block addr-nav-house-btn" data-house="${escapeHtml(house)}" style="justify-content:space-between; margin-bottom:6px;">
        <span><span aria-hidden="true">${mtCompassHouseIcon(buildings.has(mtHomeIdentity({...addrNavState,house},book,resolve)))}</span> буд. ${escapeHtml(house)}</span><span style="opacity:.6;">›</span>
      </button>`).join('') : `<div class="empty-state" style="padding:24px 10px;">Будинків не знайдено</div>`;
  } else if(addrNavState.level==='profiles'){
    // NEW: у будинку кілька квартир з різними абонентами — показуємо список
    // профілів (не одразу картки), тап на профіль веде всередину до нього.
    const groups = getApartmentGroupsForHouse(addrNavState.city, addrNavState.street, addrNavState.house);
    const position=new Map(tickets.map((t,i)=>[t,i]));
    const newest=list=>Math.max(-1,...list.map(t=>position.get(t)??-1));
    const entries = [...groups.entries()].filter(([apartment])=>matches(apartment)).sort((a,b)=>{
      return newest(b[1])-newest(a[1]);
    });
    bodyHtml += mtHomePassportButtonHtml(addrNavState);
    bodyHtml += entries.length ? entries.map(([aptKey, aptList])=>{
      const addrLabel = aptKey!=='(без кв.)' ? `кв. ${aptKey}` : `буд. ${addrNavState.house}`;
      return addrProfileSummaryButtonHtml(aptList, (aptKey==='(без кв.)'?'🏠 ':'🚪 ')+addrLabel, `data-apartment="${escapeHtml(aptKey)}"`);
    }).join('') : `<div class="empty-state" style="padding:24px 10px;">Профілів не знайдено</div>`;
  } else if(addrNavState.level==='tickets'){
    // NEW: "профіль абонента" (ім'я/телефон/скільки разів були) один раз
    // згори, а картки під ним — уже без дублювання цих даних, лише що робили.
    // Фільтруємо і за квартирою теж — інакше різні абоненти в одному будинку
    // змішувались би в один профіль.
    const list = (addrNavState.passportCanonical?mtHomeApartmentTickets(addrNavState):getApartmentGroupsForHouse(addrNavState.city,addrNavState.street,addrNavState.house).get(addrNavState.apartment)||[])
      .sort((a,b)=> ticketSortKey(b) - ticketSortKey(a) || String(b.id).localeCompare(String(a.id)));
    let hasPassport=false;
    try{hasPassport=!!mtHomePassportLookup(addrNavState,mtHomePassportRows(settings.homePassports),settings.addressBook).row;}catch(_e){}
    bodyHtml += list.length||hasPassport
      ? addrAbonentProfileHtml(list,'',list.map(t=>renderTicketCard(t,{workOnly:true})).join(''),{city:addrNavState.city,street:addrNavState.street,house:addrNavState.house==='(без номера)'?'':addrNavState.house,apartment:addrNavState.apartment==='(без кв.)'?'':addrNavState.apartment})
      : `<div class="empty-state" style="padding:24px 10px;">Заявок не знайдено</div>`;
  }

  if(addrNavState.level==='city'){
    bodyHtml += `<div style="margin-top:14px; padding-top:10px; border-top:1px dashed var(--border); font-size:11.5px; color:var(--text-faint); text-align:center;">
      Заявки з таблиць з'являться тут, тільки якщо вручну заповнити для них місто й вулицю — інакше шукайте їх через пошук вище
    </div>`;
  }
  return bodyHtml;
}
