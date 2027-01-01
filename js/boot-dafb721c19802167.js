// js/address-render.js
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

;
// js/calendar-stats-render.js
/* ---- Чистое построение календаря и текста отчёта по заявкам ---- */
function buildCalendarGridHtml({year, month, tickets, selectedDate, todayStr, formatDateValue}){
  const firstDow = (new Date(year, month, 1).getDay() + 6) % 7;
  const daysInMonth = new Date(year, month+1, 0).getDate();
  const counts = {};
  tickets.forEach(t=>{ counts[t.date] = (counts[t.date]||0)+1; });
  let html = DOW_NAMES.map(d=>`<div class="cal-dow">${d}</div>`).join('');
  for(let i=0;i<firstDow;i++) html += `<div class="cal-day empty"></div>`;
  for(let day=1; day<=daysInMonth; day++){
    const dateStr = formatDateValue(new Date(year, month, day));
    const isToday = dateStr===todayStr;
    const isSelected = dateStr===selectedDate;
    const hasTickets = counts[dateStr] > 0;
    html += `<button type="button" aria-pressed="${isSelected}" aria-label="${dateStr}" class="cal-day ${isToday?'today':''} ${isSelected?'selected':''}" data-date="${dateStr}">${day}${hasTickets?'<span class="dot"></span>':''}</button>`;
  }
  return html;
}

function buildMonthlyEquipmentLines(list,onuStats){
  const eqCounts = {}, cableMeters = {}, workCounts = {};
  let onuRepair=0,onuConnection=0;
  list.forEach(t=>{
    const selected=(t.equipment||[]).filter(e=>e.checked!==false);
    selected.forEach(e=>{ if(isTicketOnuEquipment(e)){const quantity=Number(e.consumption_qty??e.qty??1);if(t.type==='Підключення')onuConnection+=quantity;else if(t.type==='Ремонт')onuRepair+=quantity;}else eqCounts[e.label] = (eqCounts[e.label]||0) + safeNonNegativeNumber(e.consumption_qty??e.qty??1); });
    (t.cables||[]).forEach(c=>{ const m = Number(c.meters)||0; if(m>0) cableMeters[c.label] = (cableMeters[c.label]||0) + Math.round(m*1000); });
    (t.presetWorks||[]).forEach(w=>{ if(w.checked!==false) workCounts[w.label] = (workCounts[w.label]||0) + Math.round((Number(w.qty)||1)*1000); });
  });
  const lines = [];
  if(onuStats){onuConnection=onuStats.connection;onuRepair=onuStats.repair;}
  if(list.length)lines.push(`ONU на підключеннях — ${onuConnection} шт.`,`ONU на ремонтах — ${onuRepair} шт.`);
  Object.entries(eqCounts).sort((a,b)=>b[1]-a[1]).forEach(([label,c])=> lines.push(`${label} — ${Math.round(c*1000)/1000} шт.`));
  Object.entries(cableMeters).sort((a,b)=>b[1]-a[1]).forEach(([label,m])=> lines.push(`${label} — ${m/1000} м`));
  Object.entries(workCounts).sort((a,b)=>b[1]-a[1]).forEach(([label,q])=> lines.push(`${label} — ${q/1000} шт.`));
  return lines;
}

function buildTicketReportText({list, title, full, totals, formatMoney, onuStats, unknownLimit=Infinity}){
  const {count, total, cashTotal, cardTotal} = totals;
  let text = `ЗВІТ ${title.toUpperCase()}\nЗаявок: ${count}\n💵 Готівка: ${formatMoney(cashTotal)}\n💳 Безготівка: ${formatMoney(cardTotal)}\n💰 Загалом: ${formatMoney(total)}\n`;
  const missing=list.filter(t=>t.amountUnknown).length;
  if(missing)text+='Сума невідома для заявок: '+missing+' (не включено)\n';
  if(totals.unallocated){
    const amount=new Intl.NumberFormat('uk-UA',{maximumFractionDigits:2}).format(totals.unallocated);
    text += `↔ Різниця без рознесення за оплатою: ${amount} грн (не підтверджує надходження)\n`;
  }
  const materialLines = buildMonthlyEquipmentLines(list,onuStats);
  if(materialLines.length){
    text += `\n📦 Використано:\n`;
    materialLines.forEach(l=> text += `   • ${l}\n`);
  }
  if(onuStats?.unknown.length){
    text+=buildOnuReviewText(onuStats.unknown,unknownLimit);
  }
  text += `\n`;
  if(full){
    list.forEach((t,i)=> text += `━━━━━━━━━━━━━━━ ${i+1} ━━━━━━━━━━━━━━━\n${t.date} ${t.time}\n${t.content || (t.type+' — '+formatMoney(t.sum))}\n\n`);
  } else {
    list.forEach(t=> text += `${t.date} ${t.time} — ${t.type} — ${t.amountUnknown?'сума невідома':formatMoney(t.sum)}\n`);
  }
  return text;
}

function buildOnuReviewText(unknown,limit=Infinity){
  let text='\nПотребують перевірки ('+unknown.length+') — не включені в підтверджений облік:\n';
  for(const item of unknown.slice(0,limit)){
    const reason=item.reason==='UNKNOWN_TYPE'?'невизначений тип заявки':item.reason==='UNKNOWN_ONU_CONSUMPTION'?'непідтверджений фізичний розхід':'суперечливі дані обліку';
    text+='   • '+item.date+' '+item.time+' · ID '+item.ticket_id+' — '+reason+'\n';
  }
  if(unknown.length>limit)text+='   Показано '+limit+' із '+unknown.length+' позицій.\n';
  return text;
}

;
// js/shift-render.js
/* ---- Пасивний рендеринг екрана змін ---- */
function renderCoworkerGrid(){
  const wrap = document.getElementById('coworkerGrid');
  wrap.innerHTML = settings.coworkers.map(cw=>{
    const active = coworkerSelection.has(cw);
    return `<button type="button" class="chip ${active?'active':''}" data-cw="${escapeHtml(cw)}">${escapeHtml(cw)}</button>`;
  }).join('');
}
function renderStatsMonthLabel(){ document.getElementById('statsMonthLabel').textContent = `${MONTH_NAMES[statsViewDate.getMonth()]} ${statsViewDate.getFullYear()}`; }
function mtShiftHoursText(hours){return String(Number(hours)).replace('.',',');}
function renderYearChart(){
  const year = statsViewDate.getFullYear(); const hoursByMonth = calculateYearlyShiftHours(shifts, year); const max = Math.max(1, ...hoursByMonth);
  document.getElementById('yearChart').innerHTML = hoursByMonth.map((h,i)=>{ const pct=Math.max(2,Math.round((h/max)*100)), active=i===statsViewDate.getMonth(); return `<button type="button" class="ychart-bar-wrap" data-month="${i}" title="${MONTH_NAMES[i]}: ${mtShiftHoursText(h)} год"><span class="ychart-val${mtShiftHoursText(h).length>3?' ychart-wide':''}">${h>0?mtShiftHoursText(h):''}</span><span class="ychart-bar ${active?'active':''}" style="height:${pct}%"></span><span class="ychart-lbl">${MONTH_NAMES[i].slice(0,3)}</span></button>`; }).join('');
}
function renderShiftStats(){ const {count,totalHours,averageHours,salary}=calculateShiftMonthStats(shifts,statsViewDate,settings.hourlyRate); document.getElementById('shiftStatGrid').innerHTML=`<div class="stat-box"><div class="s-val tabular">${count}</div><div class="s-lbl">Змін</div></div><div class="stat-box"><div class="s-val tabular">${mtShiftHoursText(totalHours)}</div><div class="s-lbl">Годин</div></div><div class="stat-box"><div class="s-val tabular">${mtShiftHoursText(averageHours)}</div><div class="s-lbl">Середнє/зміну</div></div><div class="stat-box"><div class="s-val tabular">${fmtMoney(salary)}</div><div class="s-lbl">${getShiftsForMonth(shifts,statsViewDate).some(s=>s.hourlyRate==null)?'Оцінка оплати':'Зарплата'}</div></div>`; }
function renderShiftHistory(){
  const monthShifts=sortShiftsByDateDesc(getShiftsForMonth(shifts,statsViewDate)),card=document.getElementById('shiftHistoryCard');
  if(!monthShifts.length){card.innerHTML=`<div class="empty-state"><div class="es-icon">🕒</div>Змін у цьому місяці ще немає</div>`;return;}
  card.innerHTML=monthShifts.map(s=>{
    const earned=calculateShiftEarnings(s.hours,s.hourlyRate??settings.hourlyRate);
    // Конфлікт показуємо тим самим індикатором, що й у заявках, лише коли sync
    // справді зафіксував розбіжність із сервером для цієї зміни.
    const conflict=typeof getEntityConflict==='function'?getEntityConflict('shift',s.id):null;
    const conflictBtn=conflict?`<button type="button" class="shift-conflict-btn" data-id="${escapeHtml(String(s.id))}" title="Оберіть, яку версію зберегти">⚠️ Конфлікт</button>`:'';
    return `<div class="shift-row" data-id="${s.id}"><div><div class="sr-main">${escapeHtml(s.date)} · ${mtShiftHoursText(s.hours)} год</div><div class="sr-sub">${escapeHtml(s.coworker)}${earned>0?` · ${fmtMoney(earned)}`:''}</div></div><div class="shift-row-actions">${conflictBtn}<button type="button" class="delete-shift-btn" aria-label="Видалити зміну" data-id="${s.id}">✕</button></div></div>`;
  }).join('');
}

function formatShiftMonthText(monthShifts, refDate, monthNames, updatedText){
  const totalHours = monthShifts.reduce((s,x)=>s+(Number(x.hours)||0),0);
  const lines = [];
  lines.push(`🕒 ЗМІНИ — ${monthNames[refDate.getMonth()].toUpperCase()} ${refDate.getFullYear()}`);
  lines.push('------------------');
  if(monthShifts.length===0){
    lines.push('Змін немає');
  } else {
    monthShifts.forEach(s=> lines.push(`${s.date} — ${mtShiftHoursText(s.hours)} год — ${s.coworker}`));
  }
  lines.push('------------------');
  lines.push(`📅 Змін: ${monthShifts.length}`);
  lines.push(`⏱️ Годин: ${mtShiftHoursText(totalHours)}`);
  if(updatedText){
    lines.push('');
    lines.push(updatedText);
  }
  return lines.join('\n');
}

;
// js/naryad-render.js
/* ---- Пасивний рендеринг нарядів диспетчера ---- */
function naryadMatchesHtml(matches, escapeHtmlValue){
  if(!matches.length){
    return `<div class="empty-state" style="padding:20px 10px;">Збігів не знайдено — схоже, це нова заявка</div>`;
  }
  return matches.map(m=>{
    const o = m.ticket;
    const address = [o.city, o.address].filter(Boolean).join(', ') || '—';
    const badges = m.reasons.map(r=>`<span class="chip" style="pointer-events:none; ${r.strong ? 'background:rgba(63,191,111,0.18); color:#3fbf6f;' : ''}">${escapeHtmlValue(r.label)}</span>`).join(' ');
    return `
      <div class="card" style="margin-bottom:10px; padding:12px 14px;">
        <div class="row wrap" style="gap:4px; margin-bottom:6px;">${badges}</div>
        <div class="row between" style="margin-bottom:4px;">
          <strong>${escapeHtmlValue(o.date||'')} ${escapeHtmlValue(o.time||'')}</strong>
          <span style="font-size:12.5px; color:var(--text-dim);">${escapeHtmlValue(o.type||'')}</span>
        </div>
        <div style="font-size:13.5px; margin-bottom:2px;">📍 ${escapeHtmlValue(address)}</div>
        ${o.clientName ? `<div style="font-size:12.5px; color:var(--text-dim); margin-bottom:2px;">👤 ${escapeHtmlValue(o.clientName)}</div>` : ''}
        <button type="button" class="btn btn-sm btn-block open-address-btn" data-id="${o.id}">📍 Переглянути адресу</button>
      </div>`;
  }).join('');
}

function naryadScheduledDate(n){
  return n.date || String(n.createdAt||'').split(' ')[0];
}
function naryadSortDay(day){
  return String(day).split('.').reverse().join('-');
}
// A carried order is the original row. No midnight writes or copies.
function naryadItemDate(n, formatDateValue, today=formatDateValue(new Date())){
  const date=naryadScheduledDate(n)||today;
  if(n.done)return n.completedDay||date;
  return naryadSortDay(date)<naryadSortDay(today)?today:date;
}

function naryadQueueItemHtml(n, ticketList, escapeHtmlValue, label=''){
  const hasLinkedTicket = !!n.ticketId && ticketList.some(t=>String(t.id)===String(n.ticketId));
  return `
    <div class="card" style="margin-bottom:10px; padding:12px 14px;">
      ${label ? `<strong style="display:block;margin-bottom:6px;color:var(--accent)">${escapeHtmlValue(label)}</strong>` : ''}
      <div style="white-space:pre-wrap; font-size:13.5px; ${n.done ? 'text-decoration:line-through;color:var(--text-dim);' : ''}">${escapeHtmlValue(n.text)}</div>
      <div class="naryad-card-meta">додано ${escapeHtmlValue(n.createdAt||'')}</div>
      <div class="mt-action-grid naryad-action-grid ${n.done?(hasLinkedTicket?'naryad-actions-completed-linked':'naryad-actions-completed'):'naryad-actions-active'}">
        <button type="button" class="btn btn-sm naryad-queue-done-btn" data-id="${n.id}">${n.done ? '↩️ Повернути' : '✅ Виконано'}</button>
        ${n.done ? '' : `<button type="button" class="btn btn-sm naryad-queue-create-btn" data-id="${n.id}">➕ Заявка</button>`}
        ${n.done ? '' : `<button type="button" class="btn btn-sm naryad-queue-edit-btn" data-id="${n.id}">✏️ Редагувати</button>`}
        ${n.done&&hasLinkedTicket ? `<button type="button" class="btn btn-sm naryad-queue-edit-ticket-btn" data-ticket-id="${n.ticketId}">✏️ Редагувати заявку</button>` : ''}
        <button type="button" class="btn btn-sm naryad-queue-reschedule-btn" data-id="${n.id}">🔁 Перенести</button>
        <button type="button" class="btn btn-sm btn-danger naryad-queue-delete-btn" aria-label="Видалити наряд" data-id="${n.id}">🗑️</button>
        ${!n.done&&hasLinkedTicket ? `<button type="button" class="btn btn-sm naryad-queue-edit-ticket-btn naryad-action-wide" data-ticket-id="${n.ticketId}">✏️ Редагувати заявку</button>` : ''}
      </div>
    </div>`;
}

function naryadQueueListHtml(queue, date, ticketList, formatDateValue, escapeHtmlValue, all=false){
  const today=formatDateValue(new Date());
  const day=n=>naryadItemDate(n,formatDateValue,today);
  const rows=queue.filter(n=>all?!n.done:day(n)===date);
  if(!rows.length)return `<div class="empty-state">${all?'Активних нарядів немає':'На цю дату нарядів нема'}</div>`;
  rows.sort((a,b)=>Number(!!a.done)-Number(!!b.done) ||
    naryadSortDay(naryadScheduledDate(a)).localeCompare(naryadSortDay(naryadScheduledDate(b))) ||
    String(b.id).localeCompare(String(a.id),'en',{numeric:true}));
  return rows.map(n=>{
    const original=naryadScheduledDate(n);
    const label=!n.done && original && original!==day(n)
      ? `На сьогодні · перенесено з ${original}` : all ? `На ${day(n)}` : '';
    return naryadQueueItemHtml(n,ticketList,escapeHtmlValue,label);
  }).join('');
}

;
// js/settings-catalog-bindings.js
/* ---- Прив'язка локальних каталогів у Налаштуваннях ---- */
function bindSettingsCatalogControls(){
  // Матеріали: редагування назви/ціни та видалення
  document.getElementById('matMgmtList').addEventListener('change', e=>{
    const li = e.target.closest('.mat-label-inp');
    const pi = e.target.closest('.mat-price-inp');
    if(li){ settings.materials[Number(li.dataset.idx)].label = li.value; saveSettings(); }
    if(pi){const value=mtPriceInput(pi);if(!Number.isFinite(value))return;settings.materials[Number(pi.dataset.idx)].price=value;saveSettings();}
  });
  document.getElementById('matMgmtList').addEventListener('click', e=>{
    const rm = e.target.closest('.remove-mat-btn'); if(!rm) return;
    settings.materials.splice(Number(rm.dataset.idx), 1);
    saveSettings(); renderMatMgmtList();
    showToast('Матеріал видалено');
  });
  document.getElementById('addMatBtn').addEventListener('click', ()=>{
    const nameEl = document.getElementById('newMatName');
    const priceEl = document.getElementById('newMatPrice');
    const label = nameEl.value.trim();
    if(!label){ showToast('Введіть назву матеріалу'); return; }
    const price=mtPriceInput(priceEl);if(!Number.isFinite(price))return;
    const id = 'mat_'+Date.now();
    settings.materials.push({id, label, price});
    ensureCatalogTags(); // NEW: одразу створює тег з такою ж назвою
    saveSettings(); renderMatMgmtList();
    nameEl.value = ''; priceEl.value = '';
    showToast(`Матеріал «${label}» додано`);
  });
  document.getElementById('newMatName').addEventListener('keydown', e=>{
    if(e.key==='Enter'){ e.preventDefault(); document.getElementById('addMatBtn').click(); }
  });

  // Майстри: редагування імені/літери та видалення (літера йде в номер договору)
  document.getElementById('masterMgmtList').addEventListener('input', e=>{
    const ni = e.target.closest('.master-name-inp');
    const li = e.target.closest('.master-letter-inp');
    if(ni){ settings.masters[Number(ni.dataset.idx)].name = ni.value; saveSettings(); }
    if(li){ settings.masters[Number(li.dataset.idx)].letter = li.value.toUpperCase(); saveSettings(); }
  });
  document.getElementById('masterMgmtList').addEventListener('click', e=>{
    const rm = e.target.closest('.remove-master-btn'); if(!rm) return;
    settings.masters.splice(Number(rm.dataset.idx), 1);
    saveSettings(); renderMasterMgmtList();
    showToast('Майстра видалено');
  });
  document.getElementById('addMasterBtn').addEventListener('click', ()=>{
    const nameEl = document.getElementById('newMasterName');
    const letterEl = document.getElementById('newMasterLetter');
    const name = nameEl.value.trim();
    const letter = letterEl.value.trim().toUpperCase();
    if(!name){ showToast('Введіть ім\'я майстра'); return; }
    if(!letter){ showToast('Введіть літеру'); return; }
    settings.masters.push({name, letter});
    saveSettings(); renderMasterMgmtList();
    nameEl.value = ''; letterEl.value = '';
    showToast(`Майстра «${name}» додано`);
  });
  document.getElementById('newMasterName').addEventListener('keydown', e=>{
    if(e.key==='Enter'){ e.preventDefault(); document.getElementById('newMasterLetter').focus(); }
  });
  document.getElementById('newMasterLetter').addEventListener('keydown', e=>{
    if(e.key==='Enter'){ e.preventDefault(); document.getElementById('addMasterBtn').click(); }
  });

  // NEW: Типи кабелів — редагування назви/ціни, видалення, додавання
  document.getElementById('cableMgmtList').addEventListener('change', e=>{
    const li = e.target.closest('.cable-label-inp');
    const pi = e.target.closest('.cable-price-inp');
    if(li){ settings.cableTypes[Number(li.dataset.idx)].label = li.value; saveSettings(); }
    if(pi){const value=mtPriceInput(pi);if(!Number.isFinite(value))return;settings.cableTypes[Number(pi.dataset.idx)].pricePerMeter=value;saveSettings();}
  });
  document.getElementById('cableMgmtList').addEventListener('click', e=>{
    const rm = e.target.closest('.remove-cable-btn'); if(!rm) return;
    settings.cableTypes.splice(Number(rm.dataset.idx), 1);
    saveSettings(); renderCableMgmtList();
    showToast('Тип кабелю видалено');
  });
  document.getElementById('addCableBtn').addEventListener('click', ()=>{
    const nameEl = document.getElementById('newCableName');
    const priceEl = document.getElementById('newCablePrice');
    const label = nameEl.value.trim();
    if(!label){ showToast('Введіть назву кабелю'); return; }
    const pricePerMeter=mtPriceInput(priceEl);if(!Number.isFinite(pricePerMeter))return;
    const id = 'cable_'+Date.now();
    settings.cableTypes.push({id, label, pricePerMeter});
    saveSettings(); renderCableMgmtList();
    nameEl.value = ''; priceEl.value = '';
    showToast(`Кабель «${label}» додано`);
  });
  document.getElementById('newCableName').addEventListener('keydown', e=>{
    if(e.key==='Enter'){ e.preventDefault(); document.getElementById('addCableBtn').click(); }
  });

  // Роботи з переліку: редагування назви/ціни та видалення
  document.getElementById('workMgmtList').addEventListener('change', e=>{
    const li = e.target.closest('.work-label-inp');
    const pi = e.target.closest('.work-price-inp');
    if(li){ settings.workTypes[Number(li.dataset.idx)].label = li.value; saveSettings(); }
    if(pi){const value=mtPriceInput(pi);if(!Number.isFinite(value))return;settings.workTypes[Number(pi.dataset.idx)].price=value;saveSettings();}
  });
  document.getElementById('workMgmtList').addEventListener('click', e=>{
    const rm = e.target.closest('.remove-work-btn'); if(!rm) return;
    settings.workTypes.splice(Number(rm.dataset.idx), 1);
    saveSettings(); renderWorkMgmtList();
    showToast('Роботу видалено зі списку');
  });
  document.getElementById('addWorkTypeBtn').addEventListener('click', ()=>{
    const nameEl = document.getElementById('newWorkName');
    const priceEl = document.getElementById('newWorkPrice');
    const label = nameEl.value.trim();
    if(!label){ showToast('Введіть назву роботи'); return; }
    const price=mtPriceInput(priceEl);if(!Number.isFinite(price))return;
    const id = 'work_'+Date.now();
    settings.workTypes.push({id, label, price});
    ensureCatalogTags(); // NEW: одразу створює тег з такою ж назвою
    saveSettings(); renderWorkMgmtList();
    nameEl.value = ''; priceEl.value = '';
    showToast(`Робота «${label}» додана`);
  });
  document.getElementById('newWorkName').addEventListener('keydown', e=>{
    if(e.key==='Enter'){ e.preventDefault(); document.getElementById('addWorkTypeBtn').click(); }
  });
}

;
// js/settings-local-lists-bindings.js
/* ---- Прив'язка локальних списків у Налаштуваннях ---- */
function bindSettingsLocalListsControls(){
  document.getElementById('tagMgmtList').addEventListener('click', e=>{
    const btn = e.target.closest('.remove-tag-btn'); if(!btn) return;
    settings.tags = settings.tags.filter(t=>t!==btn.dataset.tag);
    saveSettings(); renderTagMgmtList();
  });
  document.getElementById('addTagBtn').addEventListener('click', ()=>{
    const input = document.getElementById('newTagInput');
    const val = input.value.trim();
    if(val && !settings.tags.includes(val)){ settings.tags.push(val); saveSettings(); renderTagMgmtList(); }
    input.value = '';
  });
  document.getElementById('newTagInput').addEventListener('keydown', e=>{
    if(e.key==='Enter'){ e.preventDefault(); document.getElementById('addTagBtn').click(); }
  });
  document.getElementById('resetTagsBtn').addEventListener('click', async ()=>{
    if(!await openConfirmModal({title:'Скинути список тегів?',message:'Власний список тегів буде замінено стандартним. Теги у вже створених заявках не зміняться.',confirmLabel:'Скинути',danger:true})) return;
    settings.tags = [...DEFAULT_TAGS]; saveSettings(); renderTagMgmtList();
  });

  // NEW: керування контактами швидкого набору
  document.getElementById('quickDialMgmtList').addEventListener('click', e=>{
    const btn = e.target.closest('.remove-quickdial-btn'); if(!btn) return;
    settings.quickDialContacts.splice(Number(btn.dataset.idx), 1);
    saveSettings(); renderQuickDialMgmtList();
  });
  document.getElementById('addQuickDialBtn').addEventListener('click', ()=>{
    const nameInput = document.getElementById('newQuickDialName');
    const phoneInput = document.getElementById('newQuickDialPhone');
    const name = nameInput.value.trim();
    const phone = phoneInput.value.trim();
    if(!name || !phone){ showToast('Вкажіть і ім\'я, і номер'); return; }
    if(!settings.quickDialContacts) settings.quickDialContacts = [];
    settings.quickDialContacts.push({name, phone});
    saveSettings(); renderQuickDialMgmtList();
    nameInput.value = ''; phoneInput.value = '';
  });
  document.getElementById('newQuickDialPhone').addEventListener('keydown', e=>{
    if(e.key==='Enter'){ e.preventDefault(); document.getElementById('addQuickDialBtn').click(); }
  });

  if(typeof MTAddressBook!=='undefined'){bindAddressBookControls();return;}
  document.getElementById('cityMgmtList').addEventListener('click', e=>{
    const btn = e.target.closest('.remove-city-btn'); if(!btn) return;
    settings.cities = (settings.cities||[]).filter(c=>c!==btn.dataset.city);
    if(settings.streets) delete settings.streets[btn.dataset.city]; // NEW: прибираємо й вулиці видаленого міста
    saveSettings(); renderCityMgmtList();
  });
  document.getElementById('addCityBtn').addEventListener('click', ()=>{
    const input = document.getElementById('newCityInput');
    const val = input.value.trim();
    if(!settings.cities) settings.cities = [];
    if(val && !settings.cities.includes(val)){ settings.cities.push(val); saveSettings(); renderCityMgmtList(); }
    input.value = '';
  });
  document.getElementById('newCityInput').addEventListener('keydown', e=>{
    if(e.key==='Enter'){ e.preventDefault(); document.getElementById('addCityBtn').click(); }
  });

  // NEW: керування вулицями по містах у Налаштуваннях
  document.getElementById('streetMgmtCitySelect').addEventListener('change', e=>{
    streetMgmtSelectedCity = e.target.value;
    renderStreetMgmtList();
  });
  document.getElementById('streetMgmtList').addEventListener('click', e=>{
    const btn = e.target.closest('.remove-street-btn'); if(!btn) return;
    const city = streetMgmtSelectedCity;
    if(!city || !settings.streets || !settings.streets[city]) return;
    settings.streets[city] = settings.streets[city].filter(s=>s!==btn.dataset.street);
    saveSettings(); renderStreetMgmtList();
  });
  document.getElementById('addStreetBtn').addEventListener('click', ()=>{
    const city = streetMgmtSelectedCity;
    const input = document.getElementById('newStreetInput');
    const val = input.value.trim();
    if(!city){ showToast('Спершу додайте місто'); return; }
    if(!settings.streets) settings.streets = {};
    if(!settings.streets[city]) settings.streets[city] = [];
    if(val && !settings.streets[city].includes(val)){ settings.streets[city].push(val); saveSettings(); renderStreetMgmtList(); }
    input.value = '';
  });
  document.getElementById('newStreetInput').addEventListener('keydown', e=>{
    if(e.key==='Enter'){ e.preventDefault(); document.getElementById('addStreetBtn').click(); }
  });
}

function bindSettingsCoworkerControls(){
  document.getElementById('cwMgmtList').addEventListener('click', e=>{
    const btn = e.target.closest('.remove-cw-btn'); if(!btn) return;
    settings.coworkers = settings.coworkers.filter(c=>c!==btn.dataset.cw);
    saveSettings(); renderCwMgmtList();
  });
  document.getElementById('addCwBtn').addEventListener('click', ()=>{
    const input = document.getElementById('newCwInput');
    const val = input.value.trim();
    if(val && !settings.coworkers.includes(val)){ settings.coworkers.push(val); saveSettings(); renderCwMgmtList(); }
    input.value = '';
  });
  document.getElementById('newCwInput').addEventListener('keydown', e=>{
    if(e.key==='Enter'){ e.preventDefault(); document.getElementById('addCwBtn').click(); }
  });
}

;
// js/ticket-form-domain.js
/* ---- Чиста domain-логіка форми заявки ---- */
function blankTicketObject(){
  return {
    id:null, date:'', time:'', content:'', sum:0, tags:[], photo:null,
    photos:[], // NEW: до 3 фото на заявку; photo (одне) лишається як дублікат першого фото — для сумісності зі старим кодом, який ще читає лише photo
    type:'Підключення', city:'', address:'', clientName:'', phone:'', signal:'',
    baseCallFee:0, callFee:0, tariff:0,
    equipment: [],
    cables: [], // NEW: динамічний список кабелів замість фіксованих UTP/Оптика
    presetWorks: [],
    additionalWork: [{desc:'', sum:0}], // поле для вводу видно одразу, без кліку на "+"
    payment:'', cashAmount:0, cardAmount:0, itemPayments:{}, note:'', geoLink:'', geoLat:null, geoLng:null, masterNote:'', otherNote:'', macAddress:'', street:'', house:'', apartment:'', login:'', password:'', connectMasters:[], contractNumber:'', contractNumberDate:'', contractNumberMastersKey:'',
    abonentNote:'', extraPhones:[], // NEW: примітка про абонента й додаткові телефони — рівня профілю, як login/password
    tgBackedUp:false, tgBackupPending:false, tgPhotoFileId:null, tgSepMsgId:null, tgTextMsgId:null, tgPhotoMsgId:null, tgJsonMsgId:null, // NEW: чи відправлено та які message_id в Telegram-групі (для видалення/пересилання при редагуванні)
    tgPhotoFileIds:[], tgPhotoMsgIds:[], // NEW: file_id/message_id ВСІХ фото заявки (до 3) — tgPhotoFileId/tgPhotoMsgId лишаються як дублікат першого, для сумісності зі старим кодом
    tgPhotoKeys:[], tgBackupCleanupMsgIds:[], tgBackupCleanupAttempts:{}, tgBackupStaleMsgIds:[], tgBackupAmbiguous:false,
    networkPointIds:[], // stable many-to-many links; old tickets without this field remain valid
    diagnosticHistory:[], // append-only browser diagnostics attached to this ticket
    cloudImported:false // NEW: позначка «завантажено з хмари» — вмикає режим сирого редагування тексту
  };
}

const ONU_SIGNAL_PRESETS = Array.from({length:16},(_,index)=>String(-15-index));
function normalizeEditableMasters(value, roster){
  const out=[];
  for(const item of Array.isArray(value)?value:[]){
    const name=String(typeof item==='string'?item:item?.name||'').trim();
    if(!name || out.some(master=>master.name===name)) continue;
    const known=(roster||[]).find(master=>master.name===name);
    out.push({name,letter:String((typeof item==='object'&&item?.letter)||known?.letter||'')});
  }
  return out;
}
function normalizeOnuSignal(value){
  const text=String(value ?? '').trim().replace(',','.');
  if(!text) return '';
  const number=Number(text);
  if(!Number.isFinite(number)) return '';
  return String(number);
}
function onuSignalInputState(value){
  const signal=normalizeOnuSignal(value);
  if(!signal) return {preset:'',custom:''};
  return ONU_SIGNAL_PRESETS.includes(signal)
    ? {preset:signal,custom:''}
    : {preset:'other',custom:signal};
}
function resolveOnuSignalInput(preset,custom){
  return normalizeOnuSignal(preset==='other' ? custom : preset);
}
function formatOnuSignal(value){
  const signal=normalizeOnuSignal(value);
  return signal ? `📶 ${signal} dBm` : '';
}
function ticketSignalMatchesQuery(ticket,query){
  const signal=normalizeOnuSignal(ticket && ticket.signal);
  return !!signal && signal.toLowerCase().includes(String(query||'').trim().toLowerCase());
}

// A saved row belongs to its original transaction. Consume catalog matches
// once and keep retired rows and repeated IDs (including price variants).
function mergeTicketRows(saved,catalog,project){
  const remaining=(saved||[]).slice();
  const rows=catalog.map(item=>{
    const index=remaining.findIndex(old=>old.id!=null && old.id===item.id);
    const old=index<0?null:remaining.splice(index,1)[0];
    return project(item,old);
  });
  return rows.concat(remaining.map(old=>project(old,old)));
}

function mergeEquipmentWithCatalog(saved, catalog){
  return mergeTicketRows(saved,catalog,(item,old)=>({
    id:item.id,label:old?.label??item.label,
    price:old&&old.price==null?null:safeNonNegativeNumber(old?.price??item.price),
    checked:!!old && old.checked!==false,
    ...(old?.priceBasis?{priceBasis:old.priceBasis}:{}),
    ...(old?.qty!=null?{qty:old.qty}:{}),
    ...(old?.consumption_qty!=null?{consumption_qty:old.consumption_qty}:{})
  }));
}

function mergeCablesWithCatalog(saved, catalog){
  return mergeTicketRows(saved,catalog,(item,old)=>({
    id:item.id,label:old?.label??item.label,meters:safeNonNegativeNumber(old?.meters??0),
    pricePerMeter:old&&old.pricePerMeter==null?null:safeNonNegativeNumber(old?.pricePerMeter??item.pricePerMeter)
  }));
}

function mergePresetWorksWithCatalog(saved, catalog){
  return mergeTicketRows(saved,catalog,(item,old)=>({
    id:item.id,label:old?.label??item.label,price:old&&old.price==null?null:safeNonNegativeNumber(old?.price??item.price),
    qty:safeWorkQuantity(old?.qty??1),checked:!!old && old.checked!==false
  }));
}

/* Mass incident: one ordinary compatibility record, no changes to other tickets. */
(function(root){
  const MAX_ROWS=40, MAX_NOTE=3500;
  const clean=(v,max)=>String(v??'').replace(/[\r\n\u0000-\u001f]/g,' ').trim().replace(/\s+/g,' ').slice(0,max);
  const norm=v=>String(v??'').toLocaleLowerCase('uk').replace(/[’‘ʼ]/g,"'").replace(/[\s,]+/g,' ').trim();
  const label=r=>[r.street,r.house,r.apartment?'кв. '+r.apartment:''].filter(Boolean).join(' ');
  const key=r=>[r.street,r.house,r.apartment].map(norm).join('|');
  const is=t=>t?.type==='Інше'&&t.massIncident?.version===1&&Array.isArray(t.massIncident.rows);
  const empty=()=>({version:1,city:'',cause:'',work:'',rows:[]});
  function normalize(v){
    const src=v?.version===1?v:empty(),rows=[];
    for(const raw of Array.isArray(src.rows)?src.rows:[]){
      if(!raw||typeof raw!=='object')continue;
      const row={street:clean(raw.street,100),house:clean(raw.house,25),apartment:clean(raw.apartment,25),done:raw.done===true,ticketIds:[...new Set(([...(Array.isArray(raw.ticketIds)?raw.ticketIds:[]),raw.ticketId]).filter(x=>typeof x==='string'||typeof x==='number').map(String).filter(x=>x.length>0&&x.length<=128))]};
      if(!row.street||!row.house)continue;
      const existing=rows.find(r=>key(r)===key(row));
      if(existing){existing.ticketIds=[...new Set(existing.ticketIds.concat(row.ticketIds))];existing.done=existing.done&&row.done;}
      else rows.push(row);
    }
    return {version:1,city:clean(src.city,100),cause:clean(src.cause,250),work:String(src.work??'').trim().slice(0,1200),rows};
  }
  function add(v,raw,ticketId){
    const next=normalize(v),row={street:clean(raw.street,100),house:clean(raw.house,25),apartment:clean(raw.apartment,25),done:false,ticketIds:[]};
    if(!row.street||!row.house)return {ok:false,reason:'address',value:next};
    const id=ticketId==null?'':String(ticketId);
    if(id&&next.rows.some(r=>r.ticketIds.includes(id)))return{ok:false,reason:'linked',value:next};
    const match=next.rows.find(r=>key(r)===key(row));
    if(match){if(!id)return {ok:false,reason:'duplicate',value:next};match.ticketIds.push(id);return {ok:true,value:next};}
    if(next.rows.length>=MAX_ROWS)return {ok:false,reason:'limit',value:next};
    if(id)row.ticketIds.push(id);
    next.rows.push(row);return {ok:true,value:next};
  }
  function counts(v){return rowCounts(normalize(v).rows);}
  function rowCounts(rows){const done=rows.filter(r=>r.done).length;return {total:rows.length,done,left:rows.length-done};}
  function note(v){
    const a=normalize(v),c=rowCounts(a.rows);
    return ['🚨 Масова аварія — '+(c.total>0&&!c.left?'відновлено':'у роботі'),a.city?'Населений пункт: '+a.city:'','Адреси ('+c.done+'/'+c.total+' відновлено):',...a.rows.map(r=>(r.done?'✅ ':'⏳ ')+label(r)),a.cause?'Причина: '+a.cause:'',a.work?'Виконані роботи: '+a.work:''].filter(Boolean).join('\n');
  }
  function search(t,q){
    if(!is(t))return false;
    const a=normalize(t.massIncident),terms=norm(q).split(' ').filter(Boolean);
    return terms.length>0&&a.rows.some(r=>{const hay=norm(a.city+' '+label(r));return terms.every(term=>hay.includes(term));});
  }
  const directoryKey=v=>String(v??'').normalize('NFC').trim().toLocaleLowerCase('uk').replace(/[’‘ʼ]/g,"'").replace(/[–—‑]/g,'-').replace(/\s+/g,' ');
  const names=item=>[item.name,...(Array.isArray(item.aliases)?item.aliases:[])].map(directoryKey);
  function addressDirectory(settings,kind,city=''){
    const book=settings?.addressBook;
    const cities=Array.isArray(book?.cities)?book.cities.filter(c=>c?.active===true):[...new Set(settings?.cities||[])].map(name=>({name,aliases:[]}));
    if(kind==='city')return cities;
    const found=cities.filter(c=>names(c).includes(directoryKey(city)));
    if(found.length!==1)return [];
    if(Array.isArray(book?.streets))return book.streets.filter(s=>s?.active===true&&s.cityId===found[0].id);
    return [...new Set(settings?.streets?.[found[0].name]||[])].map(name=>({name,aliases:[]}));
  }
  function addressChoices(settings,kind,city,query){
    const q=directoryKey(query),items=addressDirectory(settings,kind,city);
    const prefix=items.filter(i=>names(i).some(n=>n.startsWith(q)));
    const rest=items.filter(i=>!prefix.includes(i)&&names(i).some(n=>n.includes(q)));
    return [...new Set(prefix.concat(rest).map(i=>i.name))].slice(0,40);
  }
  function canonicalAddress(settings,kind,city,value){
    const q=directoryKey(value);if(!q)return '';
    const found=addressDirectory(settings,kind,city).filter(i=>names(i).includes(q));
    return found.length===1?found[0].name:'';
  }
  const api={is,empty,normalize,add,counts,note,search,key,label,addressChoices,canonicalAddress,MAX_ROWS,MAX_NOTE};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  root.MTTicketIncident=Object.freeze(api);
})(typeof window!=='undefined'?window:globalThis);

/* Cable sheath marks: exact arithmetic; no automatic billing adjustments. */
(function(root){
  const MAX=50;
  const mark=value=>{
    const v=String(value??'').trim().replace(',','.');
    if(v==='')return null;
    if(!/^\d{1,8}(?:\.\d{1,3})?$/.test(v))return NaN;
    return Math.round(Number(v)*1000);
  };
  function calculate({start,end,direction='auto',plan}={}){
    const s=mark(start),e=mark(end),p=mark(plan);
    if([s,e,p].some(Number.isNaN)||!['auto','up','down'].includes(direction)||p===0)return {ok:false,error:'invalid'};
    if(s===null)return {ok:false,error:'start'};
    const actual=e===null?null:Math.abs(e-s);
    const inferred=e===null||e===s?'auto':e>s?'up':'down';
    if(direction!=='auto'&&inferred!=='auto'&&direction!==inferred)return {ok:false,error:'direction'};
    const dir=direction==='auto'?inferred:direction;
    const target=p===null||dir==='auto'?null:dir==='up'?s+p:s-p;
    if(target!==null&&target<0)return {ok:false,error:'negative'};
    return {ok:true,start:s/1000,end:e===null?null:e/1000,direction:dir,actual:actual===null?null:actual/1000,plan:p===null?null:p/1000,target:target===null?null:target/1000,
      remaining:p===null||actual===null?null:Math.max(0,p-actual)/1000,over:p===null||actual===null?null:Math.max(0,actual-p)/1000};
  }
  function billing(actual,mode='none',amount=''){
    const a=mark(actual),v=mark(amount);
    if(a===null||Number.isNaN(a)||a<=0)return {ok:false};
    if(mode==='none')return {ok:true,paid:0,free:a/1000};
    if(mode==='all')return {ok:true,paid:a/1000,free:0};
    if(v===null||Number.isNaN(v))return {ok:false};
    if(mode==='freeLimit'){const paid=Math.max(0,a-v);return {ok:true,paid:paid/1000,free:(a-paid)/1000};}
    if(mode==='manual'&&v<=a)return {ok:true,paid:v/1000,free:(a-v)/1000};
    return {ok:false};
  }
  function fiberCount(value){
    const text=String(value??'').trim();
    if(!text)return null;
    return /^\d{1,4}$/.test(text)&&Number(text)>0?Number(text):NaN;
  }
  function records(ticket){
    if(!Array.isArray(ticket?.cableMeasurements))return [];
    return ticket.cableMeasurements.flatMap(row=>{
      if(!row||typeof row!=='object'||typeof row.id!=='string'||!row.id||row.id.length>128||!['up','down'].includes(row.direction))return [];
      const r=calculate({start:row.start,end:row.end,direction:row.direction});
      if(!r.ok||!(r.actual>0))return [];
      const b=billing(r.actual,'manual',row.billableMeters??0);
      const fibers=fiberCount(row.fiberCount);
      return [{id:row.id,start:r.start,end:r.end,direction:r.direction,meters:r.actual,billableMeters:b.ok?b.paid:0,kind:String(row.kind??'').trim().slice(0,100),...(Number.isInteger(fibers)?{fiberCount:fibers}:{}),recordedAt:typeof row.recordedAt==='string'?row.recordedAt.slice(0,40):''}];
    });
  }
  // Incomplete measurements are separate: no metres, billing or history until completed.
  function pendingRecords(ticket){
    if(!Array.isArray(ticket?.cablePendingMeasurements))return [];
    const seen=new Set(records(ticket).map(row=>row.id)),rows=[];
    for(const row of ticket.cablePendingMeasurements){
      if(!row||typeof row!=='object'||typeof row.id!=='string'||!row.id||row.id.length>128||seen.has(row.id))continue;
      const r=calculate({start:row.start}),fibers=fiberCount(row.fiberCount);
      if(!r.ok||Number.isNaN(fibers))continue;
      seen.add(row.id);rows.push({id:row.id,start:r.start,kind:String(row.kind??'').trim().slice(0,100),...(Number.isInteger(fibers)?{fiberCount:fibers}:{}),recordedAt:typeof row.recordedAt==='string'?row.recordedAt.slice(0,40):''});
      if(rows.length>=MAX)break;
    }
    return rows;
  }
  function savePending(ticket,row){
    if(!row?.id||records(ticket).some(r=>r.id===row.id))return false;
    const list=pendingRecords(ticket),next=pendingRecords({cablePendingMeasurements:[row]});
    if(next.length!==1)return false;
    const previous=list.findIndex(r=>r.id===row.id);
    if(previous<0&&list.length+records(ticket).length>=MAX)return false;
    if(previous<0)list.push(next[0]);else list[previous]=next[0];
    ticket.cablePendingMeasurements=list;return true;
  }
  function completePending(ticket,row,strategy){
    if(!pendingRecords(ticket).some(r=>r.id===row.id))return {ok:false,reason:'missing'};
    const result=addWithBilling(ticket,row,strategy);
    if(result.ok)ticket.cablePendingMeasurements=pendingRecords(ticket).filter(r=>r.id!==row.id);
    return result;
  }
  function add(ticket,row){
    const list=records(ticket);
    if(!row?.id||list.length+pendingRecords(ticket).filter(r=>r.id!==row.id).length>=MAX||list.some(r=>r.id===row.id))return false;
    const next=records({cableMeasurements:[row]});if(next.length!==1)return false;
    ticket.cableMeasurements=list.concat(next);return true;
  }
  // Validate the entire selection before exposing any change to the editor.
  // Saved standalone measurements are physical accounting only.
  function prepareFreeBatch(ticket,freeRows,ids){
    if(!Array.isArray(ids)||!ids.length||new Set(ids).size!==ids.length)return null;
    const rows=new Map((freeRows||[]).map(row=>[row.id,row]));
    const draft={cableMeasurements:records(ticket),cablePendingMeasurements:pendingRecords(ticket)};
    if(draft.cableMeasurements.length+draft.cablePendingMeasurements.length+ids.length>MAX)return null;
    for(const id of ids){
      const row=rows.get(id);
      if(!row||draft.cablePendingMeasurements.some(r=>r.id===id)||!addWithBilling(draft,{...row,billableMeters:0},'record').ok)return null;
    }
    return draft.cableMeasurements;
  }
  function paidTotal(ticket,kind){return Math.round(records(ticket).filter(r=>r.kind===kind).reduce((n,r)=>n+r.billableMeters,0)*1000)/1000;}
  function billingTarget(ticket,kind,paid,strategy='measured'){
    const matches=(Array.isArray(ticket.cables)?ticket.cables:[]).filter(c=>c.label===kind);
    if(matches.length!==1)return {ok:false,reason:'kind'};
    const before=Number(matches[0].meters||0);
    const after=Math.round(((strategy==='append'?before:paidTotal(ticket,kind))+paid)*1000)/1000;
    if(!Number.isFinite(before)||before<0||!Number.isFinite(after)||after<0||after>1e8)return {ok:false,reason:'invalid'};
    return {ok:true,before,after,cable:matches[0]};
  }
  function addWithBilling(ticket,row,strategy=row.billableMeters>0?'measured':'record'){
    const r=calculate({start:row.start,end:row.end,direction:row.direction}),b=r.ok?billing(r.actual,'manual',row.billableMeters??0):{ok:false};
    if(!b.ok||!['measured','append','record'].includes(strategy)||strategy==='record'&&b.paid>0)return {ok:false,reason:'invalid'};
    const target=strategy==='record'?null:billingTarget(ticket,row.kind,b.paid,strategy);
    if(target&&!target.ok)return target;
    if(records(ticket).some(r=>r.id===row.id))return {ok:false,reason:'duplicate'};
    if(!add(ticket,{...row,billableMeters:b.paid}))return {ok:false,reason:'limit'};
    if(target)target.cable.meters=target.after;
    return {ok:true,paid:b.paid,changed:!!target};
  }
  const format=v=>String(v).replace('.',',');
  const description=r=>[r.kind,Number.isInteger(r.fiberCount)?r.fiberCount+' волокон':'',format(r.start)+' → '+format(r.end)+' ('+(r.direction==='up'?'↑':'↓')+')',format(r.meters)+' м фактично','до оплати '+format(r.billableMeters??0)+' м'].filter(Boolean).join(' · ');
  // Standalone measurements stay separate from tickets and billing.
  const HISTORY_MAX=5000;
  function historyRows(standalone,tickets,addressOf){
    const rows=[],linkedIds=new Set();
    for(const ticket of tickets||[]){
      for(const record of records(ticket)){
        linkedIds.add(record.id);
        rows.push({...record,key:JSON.stringify(['ticket',String(ticket.id),record.id]),address:addressOf(ticket)||'Адреса не вказана',date:ticket.date||'',linked:true});
      }
    }
    const seen=new Set();
    for(const record of records({cableMeasurements:standalone})){
      if(linkedIds.has(record.id)||seen.has(record.id))continue;
      seen.add(record.id);
      rows.push({...record,key:JSON.stringify(['standalone',record.id]),address:'Без прив’язки до заявки',date:'',linked:false});
    }
    return rows.sort((a,b)=>(Date.parse(b.recordedAt)||0)-(Date.parse(a.recordedAt)||0));
  }
  let historyFormatter;
  const historyDate=row=>{
    const date=new Date(row.recordedAt);
    return row.recordedAt&&Number.isFinite(date.getTime())?(historyFormatter??=new Intl.DateTimeFormat('uk-UA',{dateStyle:'short',timeStyle:'short'})).format(date):row.date||'Без дати';
  };
  function historyText(rows){
    const total=rows.reduce((sum,row)=>sum+Math.round(row.meters*1000),0)/1000;
    return ['📏 Заміри кабелю ('+rows.length+')',...rows.map(row=>historyDate(row)+' · '+row.address+'\n'+description(row)),'Разом фактично: '+format(total)+' м'].join('\n\n');
  }
  // Strict, single-command grammar. Never interpret a conversation as a mark.
  const voiceWords=Object.create(null);
  for(const [n,words] of [
    [0,'ноль нуль'],[1,'один одна одне одно'],[2,'два две дві'],[3,'три'],[4,'чотири четыре'],[5,"п'ять пять"],[6,'шість шесть'],[7,'сім семь'],[8,'вісім восемь'],[9,"дев'ять девять"],
    [10,'десять'],[11,'одинадцять одиннадцать'],[12,'дванадцять двенадцать'],[13,'тринадцять тринадцать'],[14,'чотирнадцять четырнадцать'],[15,"п'ятнадцять пятнадцать"],[16,'шістнадцять шестнадцать'],[17,'сімнадцять семнадцать'],[18,'вісімнадцять восемнадцать'],[19,"дев'ятнадцять девятнадцать"],
    [20,'двадцять двадцать'],[30,'тридцять тридцать'],[40,'сорок'],[50,"п'ятдесят пятьдесят"],[60,'шістдесят шестьдесят'],[70,'сімдесят семьдесят'],[80,'вісімдесят восемьдесят'],[90,"дев'яносто девяносто"],
    [100,'сто'],[200,'двісті двести'],[300,'триста'],[400,'чотириста четыреста'],[500,"п'ятсот пятьсот"],[600,'шістсот шестьсот'],[700,'сімсот семьсот'],[800,'вісімсот восемьсот'],[900,"дев'ятсот девятьсот"],[1000,'тисяча тисячі тисяч тысяча тысячи тысяч']
  ])for(const word of words.split(' '))voiceWords[word]=n;
  function voiceCommand(raw){
    let s=String(raw??'').normalize('NFC').toLowerCase().replace(/[’ʼ`]/g,"'").replace(/\s+/g,' ').trim().replace(/[.!?]+$/,'').trim();
    if(/^(?:(?:яка|какая|скажи|назви|назови)\s+)?(?:кінцева мітка|последняя метка|конечная метка|до якої мітки|до какой метки)$/.test(s))return {type:'target'};
    if(/^(?:скільки залишилось|скільки залишилося|сколько осталось|залишок|остаток)$/.test(s))return {type:'remaining'};
    if(/^(?:стоп|зупинись|остановись)$/.test(s))return {type:'stop'};
    s=s.replace(/^(?:(?:поточна|кінцева|текущая|последняя)\s+)?(?:мітка|метка)\s*[:=]?\s*/,'').replace(/^(?:зараз|сейчас)\s+/,'').replace(/\s+(?:м|метр|метра|метров|метри|метрів)$/,'');
    if(/^\d{1,8}(?:[.,]\d{1,3})?$/.test(s))return {type:'mark',mark:Number(s.replace(',','.'))};
    const words=s.split(' ');if(!s||words.length>8)return null;
    // Keep ordinary number words authoritative; only then try shorthand groups.
    const nums=words.map(w=>voiceWords[w]);
    const cardinal=arr=>{if(!arr.length)return 0;if(arr.includes(0))return arr.length===1?0:null;let total=0,last=Infinity;for(const n of arr){if(!Number.isInteger(n)||n>=1000||n>=last||last!==Infinity&&n>=100||last<20||last<100&&n>=10)return null;total+=n;last=n;}return total;};
    const i=nums.indexOf(1000);let value=null;
    if(i>=0){
      if(nums.some(n=>!Number.isInteger(n))||nums.lastIndexOf(1000)!==i)return null;
      const lead=i===0?1:cardinal(nums.slice(0,i)),tail=cardinal(nums.slice(i+1));if(lead===null||lead===0||tail===null)return null;
      return {type:'mark',mark:lead*1000+tail};
    }
    if(nums.every(Number.isInteger)){value=cardinal(nums);if(value!==null)return {type:'mark',mark:value};}
    const digit=w=>/^\d$/.test(w)?w:Number.isInteger(voiceWords[w])&&voiceWords[w]<10?String(voiceWords[w]):null;
    const digits=words.map(digit);
    if(digits.every(x=>x!==null))return {type:'mark',mark:Number(digits.join(''))};
    // A chunk can be a printed number, a normal cardinal, or explicitly spoken digits.
    const group=part=>{
      if(!part.length)return null;
      if(part.length===1&&/^\d{1,3}$/.test(part[0]))return part[0];
      const d=part.map(digit);if(d.every(x=>x!==null)&&d.length<=3)return d.join('');
      const n=cardinal(part.map(w=>voiceWords[w]));return n===null?null:String(n);
    };
    const candidates=new Set();
    for(let split=1;split<words.length;split++){
      const head=group(words.slice(0,split)),tail=group(words.slice(split));
      if(head&&tail&&/^[1-9]\d{0,2}$/.test(head)&&/^\d{2,3}$/.test(tail)&&head.length+tail.length>=3&&head.length+tail.length<=5)candidates.add(head+tail);
    }
    // "тринадцать пять пятнадцать": a middle single digit between two pairs.
    // Only use this pattern if a two-group reading was not possible.
    if(!candidates.size)for(let a=1;a<words.length-1;a++)for(let b=a+1;b<words.length;b++){
      const first=group(words.slice(0,a)),middle=group(words.slice(a,b)),last=group(words.slice(b));
      if(first&&/^[1-9]\d$/.test(first)&&middle&&/^\d$/.test(middle)&&last&&/^\d{2}$/.test(last))candidates.add(first+middle+last);
    }
    if(candidates.size!==1)return null;
    return {type:'mark',mark:Number([...candidates][0])};
  }
  function voiceReply(result,lang,type='mark'){
    const ru=lang==='ru-RU',n=v=>String(v).replace('.',',');
    if(!result?.ok||result.target===null)return ru?'Проверь начальную метку, длину и направление.':'Перевір початкову мітку, довжину та напрямок.';
    if(type==='target')return (ru?'Конечная метка: ':'Кінцева мітка: ')+n(result.target)+'.';
    if(result.actual===null)return ru?'Назови текущую метку.':'Назви поточну мітку.';
    const prefix=(ru?'Метка ':'Мітка ')+n(result.end)+'. ';
    if(result.over>0)return prefix+(ru?'Превышение: ':'Перевищення: ')+n(result.over)+(ru?' метров.':' метрів.');
    if(result.remaining===0)return prefix+(ru?'Готово. Нужная длина достигнута.':'Готово. Потрібну довжину досягнуто.');
    return prefix+(ru?'Осталось ':'Залишилось ')+n(result.remaining)+(ru?' метров.':' метрів.');
  }
  // TinyASR sometimes transcribes a complete spoken integer as
  // «тринадцять, 515». Permit only a word prefix + three-digit group.
  // Never join time, decimals, two short numeric groups or arbitrary text.
  function tinyVoiceCommand(raw){
    const t=String(raw??'').normalize('NFC').toLowerCase().trim().replace(/[.!?…]+$/,'').trim();
    const m=/^([а-яіїєґё'’ʼ\s]+),\s*(\d{3})$/u.exec(t);
    if(m){
      const head=voiceCommand(m[1]);
      if(head?.type==='mark'&&Number.isInteger(head.mark)&&head.mark>=1&&head.mark<=999)return {type:'mark',mark:head.mark*1000+Number(m[2])};
      return null;
    }
    if(/[,.:]/.test(t))return null;
    const r=voiceCommand(t);
    if(!r)return null;
    if(r.type!=='mark')return r;
    return Number.isInteger(r.mark)&&r.mark>=0&&r.mark<=999999?r:null;
  }
  root.MTCableMeter=Object.freeze({calculate,billing,records,pendingRecords,savePending,completePending,add,addWithBilling,prepareFreeBatch,paidTotal,billingTarget,format,description,voiceCommand,tinyVoiceCommand,voiceReply,historyRows,historyDate,historyText,fiberCount,HISTORY_MAX,MAX});
})(typeof window!=='undefined'?window:globalThis);

;
// js/ticket-editor-core.js
/* Pre-app ticket editor state factory. */

function blankCalcState(){
  const t = blankTicketObject();
  // Only a NEW editor session creates this contract. blankTicketObject is also
  // used by legacy imports/reads and must never upgrade historical tickets.
  t.onuAccountingVersion = 1;
  const now = new Date();
  t.date = formatDate(now);
  t.time = formatTime(now);
  // NEW: підставляємо ціну виклику за замовчуванням залежно від типу заявки
  // (тип за замовчуванням — "Підключення"); змінюється в Налаштуваннях.
  t.callFee = Number(settings.defaultConnectFee) || 0;
  t.tariff = (t.type === 'Підключення') ? (Number(settings.defaultTariff) || 0) : 0; // тариф лише для підключення
  // NEW: на відміну від blankTicketObject() (порожні масиви — так зберігається
  // у самій заявці), тут, у стані ЖИВОЇ форми, одразу розгортаємо повний
  // каталог обладнання/кабелів/робіт — щоб було з чого вибирати чекбоксами.
  t.equipment = mergeEquipmentWithCatalog([], getEquipmentConfig());
  if(t.type==='Підключення'){
    const onu=t.equipment.find(isTicketOnuEquipment);if(onu)onu.checked=true;
  }
  t.cables = mergeCablesWithCatalog([], getCableTypesConfig());
  t.presetWorks = mergePresetWorksWithCatalog([], getWorkTypesConfig());
  return t;
}

;
// js/tools-core.js
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.MTToolsCore=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';

  const DIAGNOSTIC_VERSION='browser-v2';
  const NETWORK_POINT_TYPES=['FOB','Муфта','Вузол','Інше'];
  const MAP_CATEGORIES=['private','apartment','FOB','Муфта','Вузол','Інше'];

  function text(value){return String(value??'').trim();}
  function profileParts(source={}){
    return {
      city:text(source.city),street:text(source.street),house:text(source.house),
      apartment:text(source.apartment)
    };
  }
  function profileId(source){
    const p=profileParts(source);
    return JSON.stringify([p.city,p.street,p.house,p.apartment]);
  }
  // Separate address links do not alter ticket history. No proximity or alias inference.
  function nodeAddress(source={}){
    const p=profileParts(source);
    if(!p.city||!p.street||!p.house||p.house==='(без номера)')return null;
    if(p.apartment==='(без кв.)')p.apartment='';
    return Object.values(p).every(v=>v.length<=240)?p:null;
  }
  function nodeLinks(value){
    if(value===undefined)return [];
    if(!Array.isArray(value)||value.length>5000)throw Error('INVALID_ADDRESS_NODE_LINKS');
    const result=[],seen=new Set();
    value.forEach(row=>{
      if(!row||typeof row!=='object'||Array.isArray(row)||!['city','street','house','apartment','pointId'].every(k=>typeof row[k]==='string'))throw Error('INVALID_NODE_LINK');
      const address=nodeAddress(row),pointId=text(row.pointId);
      if(!address||!pointId||pointId.length>240)throw Error('INVALID_NODE_LINK');
      const key=profileId(address);
      if(seen.has(key))throw Error('DUPLICATE_NODE_LINK');
      seen.add(key);result.push({...address,pointId});
    });return result;
  }
  function nodeLinkFor(value,address){
    const p=nodeAddress(address);
    return p?nodeLinks(value).find(row=>profileId(row)===profileId(p))||null:null;
  }
  function setNodeLink(value,address,pointId=''){
    const p=nodeAddress(address);if(!p)throw Error('INVALID_NODE_ADDRESS');
    const rows=nodeLinks(value).filter(row=>profileId(row)!==profileId(p));if(pointId)rows.push({...p,pointId:String(pointId)});
    return nodeLinks(rows);
  }
  function houseId(source){
    const p=profileParts(source);
    return JSON.stringify([p.city,p.street,p.house]);
  }
  function addressLabel(source={}){
    const p=profileParts(source);
    return [p.city,p.street,p.house,p.apartment?`кв. ${p.apartment}`:''].filter(Boolean).join(', ');
  }
  function parseCoordinates(value){
    let raw=text(value);
    if(!raw)return null;
    try{raw=decodeURIComponent(raw);}catch(_){return null;}
    const patterns=[/[?&](?:query|q|ll)=(-?\d{1,2}(?:\.\d+)?),\s*(-?\d{1,3}(?:\.\d+)?)(?=$|[&,#\s/])/i,/@(-?\d{1,2}(?:\.\d+)?),\s*(-?\d{1,3}(?:\.\d+)?)(?=$|[&,#\s/])/, /^\s*(-?\d{1,2}(?:\.\d+)?)\s*[,;]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/];
    for(const pattern of patterns){
      const match=raw.match(pattern);
      if(!match)continue;
      const lat=Number(match[1]),lng=Number(match[2]);
      if(Number.isFinite(lat)&&Number.isFinite(lng)&&Math.abs(lat)<=90&&Math.abs(lng)<=180)return{lat,lng};
    }
    return null;
  }
  function explicitCoordinates(source={}){
    const a=source?.geoLat??source?.lat,b=source?.geoLng??source?.lng;
    if(![a,b].every(n=>typeof n==='number'||(typeof n==='string'&&n.trim())))return null;
    const lat=Number(a),lng=Number(b);
    return Number.isFinite(lat)&&Number.isFinite(lng)&&Math.abs(lat)<=90&&Math.abs(lng)<=180?{lat,lng}:null;
  }
  function googleMapsUrl(source={}){
    const coords=explicitCoordinates(source)||parseCoordinates(source?.geoLink);
    if(coords)return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${coords.lat},${coords.lng}`)}`;
    const link=text(source?.geoLink);
    return /^https:\/\//i.test(link)?link:'';
  }
  function requestCurrentPosition(geolocation,options={}){
    return new Promise((resolve,reject)=>{
      if(!geolocation||typeof geolocation.getCurrentPosition!=='function'){reject(Object.assign(new Error('UNSUPPORTED'),{code:'UNSUPPORTED'}));return;}
      geolocation.getCurrentPosition(position=>{
        const point=explicitCoordinates({lat:position?.coords?.latitude,lng:position?.coords?.longitude});
        if(!point){reject(Object.assign(new Error('UNAVAILABLE'),{code:'UNAVAILABLE'}));return;}
        resolve({...point,accuracy:Number(position.coords.accuracy)||0});
      },error=>reject(error||Object.assign(new Error('UNAVAILABLE'),{code:'UNAVAILABLE'})),{
        enableHighAccuracy:true,timeout:15000,maximumAge:30000,...options
      });
    });
  }
  function createGeoDraft(source={}){
    const original={geoLat:source.geoLat,geoLng:source.geoLng,geoLink:source.geoLink};
    let point=explicitCoordinates(source)||parseCoordinates(source.geoLink);
    return {
      get:()=>point?{...point}:null,
      set(value){const next=explicitCoordinates(value);if(next)point=next;return this.get();},
      commit(){return point?{geoLat:Number(point.lat.toFixed(6)),geoLng:Number(point.lng.toFixed(6)),geoLink:original.geoLink}:original;},
      cancel:()=>({...original})
    };
  }
  function listProfiles(tickets=[]){
    const groups=new Map();
    tickets.forEach((ticket,index)=>{
      if(!ticket||ticket.nodeWorkPointId||!text(ticket.city)||!text(ticket.street))return;
      const id=profileId(ticket);
      if(!groups.has(id))groups.set(id,{id,...profileParts(ticket),address:addressLabel(ticket),tickets:[],newestIndex:index});
      const group=groups.get(id);group.tickets.push(ticket);group.newestIndex=Math.max(group.newestIndex,index);
    });
    return [...groups.values()].sort((a,b)=>b.newestIndex-a.newestIndex||a.address.localeCompare(b.address,'uk'));
  }
  function profileFromTickets(items=[]){
    const first=items[0]||{};
    return {id:profileId(first),...profileParts(first),address:addressLabel(first)};
  }
  function sanitizeDiagnosticResult(result={}){
    const metric=(value,round=false)=>value===null||value===undefined||value===''?null:Number.isFinite(Number(value))?(round?Math.round(Number(value)):Number(value)):null;
    const resources=Array.isArray(result.resources)?result.resources.slice(0,10).map(item=>({
      label:text(item?.label).slice(0,80),ok:!!item?.ok,
      httpMs:Number.isFinite(Number(item?.httpMs))?Math.round(Number(item.httpMs)):null,
      status:Number.isFinite(Number(item?.status))?Number(item.status):null,
      state:['ok','http','timeout','blocked','offline','unavailable'].includes(item?.state)?item.state:(item?.ok?'ok':'unavailable'),
      detail:text(item?.detail).slice(0,160)
    })):[];
    return {
      online:!!result.online,publicIp:text(result.publicIp).slice(0,80),
      ipFamily:['IPv4','IPv6','IPv4/IPv6'].includes(result.ipFamily)?result.ipFamily:'',
      ipv4:result.ipv4===true,ipv6:result.ipv6===true,
      summaryStatus:['ok','warning','offline'].includes(result.summaryStatus)?result.summaryStatus:(result.online?'warning':'offline'),
      internetStatus:['ok','offline','limited'].includes(result.internetStatus)?result.internetStatus:(result.online?'ok':'offline'),
      dnsStatus:['indirect','limited','unavailable'].includes(result.dnsStatus)?result.dnsStatus:'unavailable',
      latencyMs:metric(result.latencyMs,true),
      jitterMs:metric(result.jitterMs,true),
      downloadMbps:metric(result.downloadMbps),
      uploadMbps:metric(result.uploadMbps),
      speedProvider:text(result.speedProvider).slice(0,80),
      speedMethod:text(result.speedMethod).slice(0,120),
      speedStatus:['success','partial','error','cancelled'].includes(result.speedStatus)?result.speedStatus:'',
      resources
    };
  }
  function mergeDiagnosticResults(networkResult={},speedResult={}){
    const network=sanitizeDiagnosticResult(networkResult),speed=sanitizeDiagnosticResult(speedResult),speedAvailable=speed.downloadMbps!==null||speed.uploadMbps!==null||!!speed.speedStatus;
    return sanitizeDiagnosticResult({...network,
      downloadMbps:speed.downloadMbps,uploadMbps:speed.uploadMbps,
      speedProvider:speed.speedProvider,speedMethod:speed.speedMethod,
      speedStatus:speed.speedStatus||'error',
      summaryStatus:network.summaryStatus==='offline'?'offline':speed.speedStatus==='success'&&network.summaryStatus==='ok'?'ok':'warning',
      resources:[...network.resources,...(speedAvailable?speed.resources:[])]
    });
  }
  async function runBrowserDiagnostics(options={}){
    const fetchFn=options.fetch||globalThis.fetch,timeoutMs=Math.max(100,Number(options.timeoutMs)||5000),clock=options.now||(()=>Date.now());
    const endpoints=options.endpoints||[
      {label:'Public IP HTTPS',url:'https://api.ipify.org?format=json',ip:true},
      {label:'Internet HTTPS',url:'https://tile.openstreetmap.org/0/0/0.png'}
    ];
    async function check(endpoint){
      const controller=typeof AbortController==='function'?new AbortController():null,started=clock();let timer;
      const timeout=new Promise(resolve=>{timer=setTimeout(()=>{controller?.abort();resolve({timeout:true});},timeoutMs);});
      try{
        const request=Promise.resolve().then(async()=>{
          const response=await fetchFn(endpoint.url,{cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',signal:controller?.signal});
          let ip='';if(endpoint.ip&&response?.ok){const body=await response.json();ip=text(body?.ip).slice(0,80);}
          return{response,ip};
        }).catch(error=>({error}));
        const outcome=await Promise.race([request,timeout]);
        const httpMs=Math.max(0,Math.round(clock()-started));
        if(outcome.timeout)return{label:endpoint.label,ok:false,state:'timeout',status:null,httpMs:null,detail:'Час очікування вичерпано'};
        if(outcome.error)return{label:endpoint.label,ok:false,state:'blocked',status:null,httpMs:null,detail:'Мережа або браузер не дозволили HTTPS-перевірку'};
        const response=outcome.response,status=Number(response?.status)||0;
        if(!response?.ok)return{label:endpoint.label,ok:false,state:'http',status,httpMs,detail:`HTTP ${status||'помилка'}`};
        return{label:endpoint.label,ok:true,state:'ok',status,httpMs,detail:'',ip:outcome.ip||''};
      }finally{clearTimeout(timer);}
    }
    const checked=await Promise.all(endpoints.map(check)),successes=checked.filter(item=>item.ok),ips=checked.map(item=>item.ip).filter(Boolean),publicIp=[...new Set(ips)].join(' / ');
    const ipv4=ips.some(ip=>/^\d{1,3}(?:\.\d{1,3}){3}$/.test(ip)),ipv6=ips.some(ip=>ip.includes(':'));
    const online=successes.length>0,browserOffline=options.navigatorOnline===false,internetStatus=online?'ok':browserOffline?'offline':'limited',dnsStatus=online?'indirect':browserOffline?'unavailable':'limited',samples=successes.map(item=>item.httpMs).filter(Number.isFinite);
    const latencyMs=samples.length?Math.round(samples.reduce((sum,value)=>sum+value,0)/samples.length):null;
    const jitterMs=samples.length>1?Math.round(samples.slice(1).reduce((sum,value,index)=>sum+Math.abs(value-samples[index]),0)/(samples.length-1)):null;
    const resources=checked.map(({ip,...item})=>item),summaryStatus=!online?(browserOffline?'offline':'warning'):resources.some(item=>!item.ok)||!publicIp?'warning':'ok';
    return sanitizeDiagnosticResult({online,internetStatus,dnsStatus,summaryStatus,publicIp,ipv4,ipv6,ipFamily:ipv4&&ipv6?'IPv4/IPv6':ipv6?'IPv6':ipv4?'IPv4':'',latencyMs,jitterMs,resources});
  }
  async function runBrowserSpeedTest(options={}){
    const fetchFn=options.fetch||globalThis.fetch,clock=options.now||(()=>performance.now()),signal=options.signal,requestTimeoutMs=Math.max(1000,Number(options.requestTimeoutMs||options.timeoutMs)||7000),startedAll=clock(),totalLimitMs=Math.max(5000,Number(options.totalTimeoutMs)||20000);
    const percentile=(values,p=.75)=>{if(!values.length)return null;const sorted=[...values].sort((a,b)=>a-b),at=Math.min(sorted.length-1,Math.max(0,Math.ceil(sorted.length*p)-1));return Number(sorted[at].toFixed(1));};
    const request=async(url,init={})=>{const controller=typeof AbortController==='function'?new AbortController():null,timer=setTimeout(()=>controller?.abort(),requestTimeoutMs),abort=()=>controller?.abort();signal?.addEventListener?.('abort',abort,{once:true});const started=clock();try{const response=await fetchFn(url,{cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',...init,signal:controller?.signal});if(!response?.ok)throw new Error(`HTTP_${response?.status||0}`);const body=await response.arrayBuffer(),elapsed=Math.max(1,clock()-started),bytes=init.method==='POST'?Number(init.body?.byteLength)||0:Number(body?.byteLength)||0;return{ok:true,elapsed,bytes,mbps:bytes*8/elapsed/1000};}catch(error){return{ok:false,cancelled:signal?.aborted===true,error:String(error?.name||error?.message||'ERROR')};}finally{clearTimeout(timer);signal?.removeEventListener?.('abort',abort);}};
    const download=bytes=>request(`https://speed.cloudflare.com/__down?bytes=${bytes}&_=${Date.now()}-${Math.random().toString(36).slice(2)}`);
    const upload=bytes=>request(`https://speed.cloudflare.com/__up?bytes=${bytes}&_=${Date.now()}-${Math.random().toString(36).slice(2)}`,{method:'POST',headers:{'content-type':'application/octet-stream'},body:new Uint8Array(bytes)});
    const parallelRound=async(direction,bytes,streams)=>{const started=clock(),samples=await Promise.all(Array.from({length:streams},()=>direction==='download'?download(bytes):upload(bytes))),successful=samples.filter(sample=>sample.ok),elapsed=Math.max(1,clock()-started),transferred=successful.reduce((sum,sample)=>sum+sample.bytes,0);return{ok:successful.length>0,elapsed,bytes:transferred,mbps:transferred*8/elapsed/1000,samples};};
    const canContinue=()=>!signal?.aborted&&clock()-startedAll<totalLimitMs;
    options.onProgress?.('prepare');if(canContinue())await download(250000); // connection warm-up is deliberately excluded
    options.onProgress?.('latency');const latency=[];for(let index=0;index<7&&canContinue();index++){const sample=await download(0);if(sample.ok)latency.push(sample.elapsed);}
    options.onProgress?.('download');const downSamples=[];let downBytes=0,downElapsed=0,probe=canContinue()?await download(Math.max(250000,Number(options.downloadBytes)||1000000)):{ok:false,cancelled:true};if(probe.ok)downBytes+=probe.bytes;const downStreams=probe.mbps>=250?4:probe.mbps>=80?3:probe.mbps>=20?2:1,downChunk=probe.mbps>=250?15000000:probe.mbps>=80?8000000:probe.mbps>=20?4000000:1500000,downBudget=Math.max(downChunk*downStreams,Number(options.maxDownloadBytes)||160000000);for(let index=0;index<4&&canContinue()&&downBytes+downChunk*downStreams<=downBudget&&(downElapsed<3000||downSamples.length<3);index++){const sample=await parallelRound('download',downChunk,downStreams);if(!sample.ok)break;downSamples.push(sample.mbps);downBytes+=sample.bytes;downElapsed+=sample.elapsed;options.onSample?.('download',sample);}
    options.onProgress?.('upload');const upSamples=[];let upBytes=0,upElapsed=0,upProbe=canContinue()?await upload(Math.max(100000,Number(options.uploadBytes)||500000)):{ok:false,cancelled:true};if(upProbe.ok)upBytes+=upProbe.bytes;const upStreams=upProbe.mbps>=150?3:upProbe.mbps>=40?2:1,upChunk=upProbe.mbps>=150?10000000:upProbe.mbps>=40?6000000:upProbe.mbps>=10?2500000:750000,upBudget=Math.max(upChunk*upStreams,Number(options.maxUploadBytes)||75000000);for(let index=0;index<4&&canContinue()&&upBytes+upChunk*upStreams<=upBudget&&(upElapsed<3000||upSamples.length<3);index++){const sample=await parallelRound('upload',upChunk,upStreams);if(!sample.ok)break;upSamples.push(sample.mbps);upBytes+=sample.bytes;upElapsed+=sample.elapsed;options.onSample?.('upload',sample);}
    options.onProgress?.('processing');const latencyMs=percentile(latency,.5),jitterMs=latency.length>1?Math.round(latency.slice(1).reduce((sum,value,index)=>sum+Math.abs(value-latency[index]),0)/(latency.length-1)):null,downloadMbps=percentile(downSamples),uploadMbps=percentile(upSamples),available=[downloadMbps!==null,uploadMbps!==null,latency.length>0].filter(Boolean).length,cancelled=signal?.aborted===true;
    return sanitizeDiagnosticResult({online:available>0,internetStatus:available>0?'ok':'limited',dnsStatus:available>0?'indirect':'limited',summaryStatus:downloadMbps!==null&&uploadMbps!==null?'ok':available?'warning':'offline',downloadMbps,uploadMbps,latencyMs,jitterMs,speedProvider:'Cloudflare',speedMethod:'Cloudflare parallel browser estimate v3',speedStatus:cancelled?'cancelled':downloadMbps!==null&&uploadMbps!==null?'success':available?'partial':'error',resources:[{label:'Cloudflare Speed',ok:downloadMbps!==null||uploadMbps!==null,state:cancelled?'unavailable':downloadMbps!==null||uploadMbps!==null?'ok':'blocked',detail:cancelled?'Скасовано користувачем':downloadMbps!==null&&uploadMbps!==null?`Паралельна HTTPS-оцінка: отримано ${downBytes} B, відправлено ${upBytes} B`:'Частина вимірювань недоступна'}]});
  }
  function makeDiagnosticRecord(result,profile=null,now=new Date()){
    const sanitized=sanitizeDiagnosticResult(result);
    return {
      id:`diag-${now.getTime()}-${Math.random().toString(36).slice(2,8)}`,
      timestamp:now.toISOString(),version:DIAGNOSTIC_VERSION,
      profileId:profile?.id||'',address:profile?.address||'',
      summaryStatus:sanitized.summaryStatus,result:sanitized
    };
  }
  function appendDiagnosticHistory(history=[],record){return sanitizeDiagnostics([...(Array.isArray(history)?history:[]),record]).slice(-200);}
  function previousDiagnostic(history=[],profileIdValue,beforeTimestamp){
    return history.filter(item=>item?.profileId===profileIdValue&&item?.timestamp!==beforeTimestamp)
      .sort((a,b)=>String(b.timestamp).localeCompare(String(a.timestamp)))[0]||null;
  }
  function diagnosticComparison(current,previous){
    if(!current||!previous)return[];
    const fields=[['downloadMbps','Download','Mbps'],['uploadMbps','Upload','Mbps'],['latencyMs','Відгук інтернету','мс'],['jitterMs','Стабільність відгуку','мс']];
    return fields.flatMap(([key,label,unit])=>{
      const from=Number(previous.result?.[key]),to=Number(current.result?.[key]);
      return Number.isFinite(from)&&Number.isFinite(to)?[{key,label,unit,from,to}]:[];
    });
  }
  function diagnosticStatus(history=[]){
    const items=sanitizeDiagnostics(history).sort((a,b)=>String(b.timestamp).localeCompare(String(a.timestamp))),latest=items[0]||null;
    return{latest,count:items.length,status:latest?(latest.summaryStatus||latest.result?.summaryStatus||'warning'):'none'};
  }
  function diagnosticReport(result,context=null,at=new Date()){
    const r=sanitizeDiagnosticResult(result),lines=['Діагностика',at.toLocaleString('uk-UA')];
    if(context?.address)lines.push(`Адреса: ${context.address}`);
    lines.push(`Інтернет: ${r.online?'доступний':r.internetStatus==='offline'?'немає з’єднання':'не підтверджено через обмеження браузера/мережі'}`);
    if(r.publicIp)lines.push(`External IP: ${r.publicIp}${r.ipFamily?` (${r.ipFamily})`:''}`);
    lines.push(`DNS: ${r.dnsStatus==='indirect'?'працює для HTTPS (непряма перевірка)':r.dnsStatus==='limited'?'не підтверджено через обмеження браузера':'недоступно'}`);
    if(r.ipv4||r.ipv6)lines.push(`IP: ${r.ipv4?'IPv4 ':''}${r.ipv6?'IPv6':''}`.trim());
    r.resources.forEach(item=>lines.push(`${item.label}: ${item.ok?'доступний':item.state==='timeout'?'таймаут':item.state==='http'?`HTTP ${item.status||'помилка'}`:'обмеження мережі/браузера'}${item.ok&&item.httpMs!==null?`, HTTP ${item.httpMs} мс`:''}`));
    if(r.downloadMbps!==null)lines.push(`Download: ${r.downloadMbps} Mbps`);
    if(r.uploadMbps!==null)lines.push(`Upload: ${r.uploadMbps} Mbps`);
    if(r.latencyMs!==null)lines.push(`Відгук інтернету: ${r.latencyMs} мс`);
    if(r.jitterMs!==null)lines.push(`Стабільність відгуку: ${r.jitterMs} мс`);
    return lines.join('\n');
  }
  function positionOf(t){return explicitCoordinates(t)||parseCoordinates(t?.geoLink);}
  function geoStamp(point,gps=null,source='manual',now=Date.now()){
    if(!point)return {geoRecordedAt:null,geoSource:null,geoAccuracy:null};
    const same=gps&&Math.abs(gps.lat-point.lat)<1e-6&&Math.abs(gps.lng-point.lng)<1e-6;
    return {geoRecordedAt:now,geoSource:same?'gps':source,
      geoAccuracy:same&&Number.isFinite(gps.accuracy)&&gps.accuracy>0?gps.accuracy:null};
  }
  function pointRank(t){
    // The ticket date is a fallback only. Prefer a confirmed pin over a coarse GPS reading.
    const stamp=Number.isSafeInteger(t.geoRecordedAt)&&t.geoRecordedAt>0&&t.geoRecordedAt<=8640000000000000?t.geoRecordedAt:0;
    const coarse=t.geoSource==='gps'&&(!(t.geoAccuracy>0)||t.geoAccuracy>50);
    const priority=stamp?(coarse?'1':'2'):'0';
    const day=text(t.date).split('.').reverse().join('-');
    return [priority,String(stamp).padStart(16,'0'),day,text(t.time),text(t.id),text(t.geoLink),text(t.geoLat),text(t.geoLng)].join('|');
  }
  function latestPosition(items){
    let best=null;
    for(const t of items)if(positionOf(t)&&(!best||pointRank(t)>pointRank(best)))best=t;
    return best;
  }
  function mapObjects(tickets=[],networkPoints=[]){
    const homes=new Map();
    for(const profile of listProfiles(tickets)){
      const id=houseId(profile);
      const home=homes.get(id)||{kind:'home',id,city:profile.city,street:profile.street,house:profile.house,profiles:[],category:'private'};
      const ticket=latestPosition(profile.tickets);
      if(ticket&&(!home.rank||pointRank(ticket)>home.rank)){
        Object.assign(home,positionOf(ticket));home.rank=pointRank(ticket);
      }
      if(profile.apartment)home.category='apartment';
      home.profiles.push({id:profile.id,address:profile.address,apartment:profile.apartment});
      homes.set(id,home);
    }
    for(const [id,home] of homes){if(!home.rank)homes.delete(id);else delete home.rank;}
    const points=networkPoints.flatMap(point=>{
      const coords=parseCoordinates(`${point?.lat??''},${point?.lng??''}`);
      const type=NETWORK_POINT_TYPES.includes(point?.type)?point.type:'Інше';
      return coords?[{kind:'network',id:String(point.id),...coords,name:text(point.name)||'Точка мережі',type,category:type}]:[];
    });
    return [...homes.values(),...points];
  }
  function filterMapObjects(objects=[],categories=MAP_CATEGORIES){
    const allowed=new Set(Array.isArray(categories)?categories:[]);
    return objects.filter(item=>allowed.has(item?.category));
  }
  function normalizeNetworkPoint(value={},now=new Date()){
    const coords=parseCoordinates(`${value.lat??''},${value.lng??''}`);
    if(!coords)return null;
    const safeNow=now instanceof Date&&!Number.isNaN(now.getTime())?now:new Date();
    const createdAt=text(value.createdAt)||safeNow.toISOString();
    return {
      id:text(value.id)||`point-${now.getTime()}-${Math.random().toString(36).slice(2,8)}`,
      name:text(value.name).slice(0,120),type:NETWORK_POINT_TYPES.includes(value.type)?value.type:'Інше',
      city:text(value.city).slice(0,120),street:text(value.street).slice(0,160),house:text(value.house).slice(0,120),
      label:text(value.label).slice(0,120),profileId:text(value.profileId).slice(0,500),
      lat:coords.lat,lng:coords.lng,note:text(value.note).slice(0,4000),
      photoKey:text(value.photoKey),photoKeys:[...new Set((Array.isArray(value.photoKeys)?value.photoKeys:[value.photoKey]).map(text).filter(Boolean))].slice(0,3),
      telegramChatId:text(value.telegramChatId).slice(0,80),telegramMessageId:Number.isSafeInteger(Number(value.telegramMessageId))&&Number(value.telegramMessageId)>0?Number(value.telegramMessageId):0,
      telegramSendPending:value.telegramSendPending===true,
      telegramMediaUpdatePending:value.telegramMediaUpdatePending===true,
      telegramPhotoSignature:text(value.telegramPhotoSignature).slice(0,500),
      telegramMediaRefs:(Array.isArray(value.telegramMediaRefs)?value.telegramMediaRefs:[]).map(ref=>({photoKey:text(ref?.photoKey).slice(0,500),messageId:Number(ref?.messageId)||0})).filter(ref=>ref.photoKey&&Number.isSafeInteger(ref.messageId)&&ref.messageId>0).slice(0,3),
      createdAt,updatedAt:safeNow.toISOString()
    };
  }
  function networkPointAddress(value={}){return [text(value.city),text(value.street),text(value.house)].filter(Boolean).join(', ');}
  function networkPointPickerMeta(value={}){
    const note=text(value.note).slice(0,60),identity=text(value.name)||text(value.label)||text(value.id);
    return [note?`«${note}»`:'',identity].filter(Boolean).join(' · ');
  }
  function networkPointPreviewData(value={}){
    const lat=Number(value.lat),lng=Number(value.lng),hasCoords=Number.isFinite(lat)&&Number.isFinite(lng);
    return {
      id:text(value.id),type:text(value.type),name:text(value.name),label:text(value.label),address:networkPointAddress(value),
      city:text(value.city),street:text(value.street),house:text(value.house),note:text(value.note),
      coordinates:hasCoords?`${lat.toFixed(6)}, ${lng.toFixed(6)}`:'',
      photoKeys:[...new Set((Array.isArray(value.photoKeys)?value.photoKeys:[value.photoKey]).map(text).filter(Boolean))].slice(0,3)
    };
  }
  function pointSearchKeys(point){
    return [point.id,point.type,point.name,point.label,point.city,point.street,point.house,point.note].map(value=>text(value).toLocaleLowerCase('uk'));
  }
  function searchNetworkPoints(points=[],query='',keys){
    const needle=text(query).toLocaleLowerCase('uk');
    if(!needle)return points.slice();
    return points.filter(point=>(keys?.get(point)||pointSearchKeys(point)).some(value=>value.includes(needle)));
  }
  function nodeSearch(points){
    const sorted=sortNewestFirst(points.filter(point=>point.type==='Вузол'));
    const keys=new Map(sorted.map(point=>[point,pointSearchKeys(point)]));
    return query=>searchNetworkPoints(sorted,query,keys);
  }
  function sortNewestFirst(items=[]){
    return items.map((item,index)=>({item,index,time:Date.parse(text(item?.createdAt))})).sort((a,b)=>{
      const aTimed=Number.isFinite(a.time),bTimed=Number.isFinite(b.time);
      if(aTimed!==bTimed)return bTimed-aTimed;
      if(aTimed&&a.time!==b.time)return b.time-a.time;
      return b.index-a.index||text(a.item?.id).localeCompare(text(b.item?.id),'uk',{numeric:true,sensitivity:'base'});
    }).map(entry=>entry.item);
  }
  function groupNetworkPoints(points=[],query=''){
    const source=sortNewestFirst(searchNetworkPoints(points,query)),cities=new Map();
    source.forEach(point=>{
      const city=text(point.city)||'Без адреси / Не визначено',street=text(point.street)||'Без адреси / Не визначено';
      if(!cities.has(city))cities.set(city,new Map());
      const streets=cities.get(city);if(!streets.has(street))streets.set(street,[]);streets.get(street).push(point);
    });
    return [...cities.entries()].map(([city,streets])=>({city,count:[...streets.values()].reduce((sum,list)=>sum+list.length,0),streets:[...streets.entries()].map(([street,list])=>({street,count:list.length,points:list}))}));
  }
  function removeNetworkPoint(points=[],id=''){
    const targetId=text(id),removed=points.find(point=>text(point?.id)===targetId)||null;
    return {removed,points:removed?points.filter(point=>text(point?.id)!==targetId):points.slice()};
  }
  function networkPointIds(value=[]){return [...new Set((Array.isArray(value)?value:[]).map(text).filter(Boolean))];}
  function linkNetworkPoint(ids=[],id=''){const target=text(id);return networkPointIds(target?[...ids,target]:ids);}
  function unlinkNetworkPoint(ids=[],id=''){const target=text(id);return networkPointIds(ids).filter(value=>value!==target);}
  function ticketsForNetworkPoint(tickets=[],id=''){const target=text(id);return tickets.filter(ticket=>networkPointIds(ticket?.networkPointIds).includes(target));}
  function removeNetworkPointLinks(tickets=[],id=''){const target=text(id),changed=[];tickets.forEach(ticket=>{const before=networkPointIds(ticket?.networkPointIds),after=before.filter(value=>value!==target);if(after.length!==before.length){ticket.networkPointIds=after;changed.push(ticket);}});return changed;}
  function tileRange(lon,lat,zoom){
    const n=2**zoom,x=Math.floor((lon+180)/360*n),rad=lat*Math.PI/180,y=Math.floor((1-Math.asinh(Math.tan(rad))/Math.PI)/2*n);
    return{x:Math.max(0,Math.min(n-1,x)),y:Math.max(0,Math.min(n-1,y))};
  }
  function estimateOfflineArea(bounds={},minZoom=10,maxZoom=16,averageTileBytes=25000){
    const minLat=Number(bounds.minLat),maxLat=Number(bounds.maxLat),minLng=Number(bounds.minLng),maxLng=Number(bounds.maxLng);
    if(![minLat,maxLat,minLng,maxLng].every(Number.isFinite)||minLat>=maxLat||minLng>=maxLng)return null;
    let tiles=0;for(let z=Math.max(0,Number(minZoom)||0);z<=Math.min(22,Number(maxZoom)||0);z++){const nw=tileRange(minLng,maxLat,z),se=tileRange(maxLng,minLat,z);tiles+=(se.x-nw.x+1)*(se.y-nw.y+1);}
    return{tiles,bytes:Math.round(tiles*Math.max(1,Number(averageTileBytes)||25000))};
  }
  function normalizeOfflineArea(value={},now=new Date()){
    const estimate=estimateOfflineArea(value,value.minZoom,value.maxZoom);if(!estimate)return null;const safeNow=now instanceof Date&&!Number.isNaN(now.getTime())?now:new Date();
    return{id:text(value.id)||`area-${safeNow.getTime()}-${Math.random().toString(36).slice(2,8)}`,name:text(value.name).slice(0,120)||'Робоча область',minLat:Number(value.minLat),minLng:Number(value.minLng),maxLat:Number(value.maxLat),maxLng:Number(value.maxLng),minZoom:Math.max(0,Math.min(22,Number(value.minZoom)||0)),maxZoom:Math.max(0,Math.min(22,Number(value.maxZoom)||0)),estimatedBytes:estimate.bytes,createdAt:text(value.createdAt)||safeNow.toISOString(),updatedAt:safeNow.toISOString()};
  }
  function sanitizeOfflineAreas(value){if(!Array.isArray(value))return[];return value.slice(0,50).flatMap(item=>{const area=normalizeOfflineArea(item,new Date(item?.updatedAt||Date.now()));return area?[area]:[];});}
  function offlineBoundsOverlap(area={},header={}){
    const a={w:Number(area.minLng),s:Number(area.minLat),e:Number(area.maxLng),n:Number(area.maxLat)},b={w:Number(header.minLon??header.minLng),s:Number(header.minLat),e:Number(header.maxLon??header.maxLng),n:Number(header.maxLat)};
    if(![a.w,a.s,a.e,a.n,b.w,b.s,b.e,b.n].every(Number.isFinite))return 0;const intersection=Math.max(0,Math.min(a.e,b.e)-Math.max(a.w,b.w))*Math.max(0,Math.min(a.n,b.n)-Math.max(a.s,b.s)),areaSize=Math.max(0,(a.e-a.w)*(a.n-a.s));return areaSize?Math.min(1,intersection/areaSize):0;
  }
  function offlineAreaDuplicate(first={},second={}){
    const name=value=>text(value).toLocaleLowerCase('uk').replace(/\s+/g,' '),sameName=!!name(first.name)&&name(first.name)===name(second.name);
    return sameName||(offlineBoundsOverlap(first,second)>=.95&&offlineBoundsOverlap(second,first)>=.95);
  }
  function sanitizeDiagnostics(value){
    if(!Array.isArray(value))return[];
    return value.slice(0,5000).flatMap(item=>{
      if(!item||typeof item!=='object'||!text(item.id)||!text(item.timestamp))return[];
      const result=sanitizeDiagnosticResult(item.result);return [{id:text(item.id),timestamp:text(item.timestamp),version:text(item.version)||DIAGNOSTIC_VERSION,profileId:text(item.profileId),address:text(item.address),summaryStatus:['ok','warning','offline'].includes(item.summaryStatus)?item.summaryStatus:result.summaryStatus,result}];
    });
  }
  function sanitizeNetworkPoints(value){
    if(!Array.isArray(value))return[];
    return value.flatMap((item,index)=>{const known=Date.parse(text(item?.createdAt)||text(item?.updatedAt)),fallback=new Date(Number.isFinite(known)?known:index);const point=normalizeNetworkPoint(item,fallback);return point?[point]:[];});
  }

  return {DIAGNOSTIC_VERSION,NETWORK_POINT_TYPES,MAP_CATEGORIES,profileParts,profileId,nodeAddress,nodeLinks,nodeLinkFor,setNodeLink,houseId,addressLabel,geoStamp,latestPosition,parseCoordinates,explicitCoordinates,googleMapsUrl,requestCurrentPosition,createGeoDraft,listProfiles,profileFromTickets,sanitizeDiagnosticResult,mergeDiagnosticResults,runBrowserDiagnostics,runBrowserSpeedTest,makeDiagnosticRecord,appendDiagnosticHistory,previousDiagnostic,diagnosticComparison,diagnosticStatus,diagnosticReport,mapObjects,filterMapObjects,normalizeNetworkPoint,networkPointAddress,networkPointPickerMeta,networkPointPreviewData,nodeSearch,searchNetworkPoints,sortNewestFirst,groupNetworkPoints,removeNetworkPoint,networkPointIds,linkNetworkPoint,unlinkNetworkPoint,ticketsForNetworkPoint,removeNetworkPointLinks,estimateOfflineArea,normalizeOfflineArea,sanitizeOfflineAreas,offlineBoundsOverlap,offlineAreaDuplicate,sanitizeDiagnostics,sanitizeNetworkPoints};
});

;
// js/maptiler-local-config.js
/* Device-local MapTiler configuration. Never merged into application settings. */
(function(root,factory){
  const api=factory(root);
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.MTMapTilerLocal=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(root){
  'use strict';
  const KEY_STORAGE='mt-maptiler-key-v1';
  const LAYER_STORAGE='mt-map-layer-v1';
  function storage(){try{return root.localStorage||null;}catch(_e){return null;}}
  function read(name){try{return String(storage()?.getItem(name)||'').trim();}catch(_e){return '';}}
  function write(name,value){try{storage()?.setItem(name,value);return true;}catch(_e){return false;}}
  function remove(name){try{storage()?.removeItem(name);return true;}catch(_e){return false;}}
  function getKey(){return read(KEY_STORAGE);}
  function saveKey(value){const key=String(value??'').trim();return key?write(KEY_STORAGE,key):false;}
  function clearKey(){return remove(KEY_STORAGE);}
  function getLayer(){return read(LAYER_STORAGE)==='satellite'?'satellite':'map';}
  function saveLayer(value){return write(LAYER_STORAGE,value==='satellite'?'satellite':'map');}
  return {KEY_STORAGE,LAYER_STORAGE,getKey,hasKey:()=>!!getKey(),saveKey,clearKey,getLayer,saveLayer};
});

;
// js/offline-map-storage.js
/* Persistent regional PMTiles storage. The archive lives in OPFS, not in SW cache or backups. */
(function(root,factory){
  const api=factory(root);
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.MTOfflineMap=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(root){
  'use strict';

  const DIRECTORY='master-tracker-offline-maps';
  const SLOTS=['map-a.pmtiles','map-b.pmtiles'];
  const META_KEY='mtOfflineMapMetaV1';
  const MODE_KEY='mtOfflineMapModeV1';
  const JOURNAL_KEY='mtOfflineMapDownloadV1';
  const LOCK_NAME='mt-offline-map-write-v1';
  let viewMode='';
  const VECTOR_TILE_TYPE=1;
  const RASTER_TILE_TYPES=new Set([2,3,4,5]);

  function storage(){return root.navigator&&root.navigator.storage;}
  function local(){return root.localStorage;}
  function library(){return root.pmtiles;}
  function supported(){return !!(storage()?.getDirectory&&library()?.PMTiles&&library()?.FileSource);}
  function formatBytes(value){
    const bytes=Math.max(0,Number(value)||0);
    if(bytes<1024)return `${Math.round(bytes)} Б`;
    const units=['КБ','МБ','ГБ','ТБ'];let current=bytes/1024,index=0;
    while(current>=1024&&index<units.length-1){current/=1024;index++;}
    return `${current>=100?current.toFixed(0):current>=10?current.toFixed(1):current.toFixed(2)} ${units[index]}`;
  }
  function validBounds(header={}){
    return [header.minLon,header.minLat,header.maxLon,header.maxLat].every(Number.isFinite)
      && header.minLon<header.maxLon&&header.minLat<header.maxLat
      && header.minLon>=-180&&header.maxLon<=180&&header.minLat>=-90&&header.maxLat<=90;
  }
  function cleanHeader(header={}){
    return {
      specVersion:Number(header.specVersion)||0,tileType:Number(header.tileType)||0,
      minZoom:Number(header.minZoom)||0,maxZoom:Number(header.maxZoom)||0,
      minLon:Number(header.minLon),minLat:Number(header.minLat),maxLon:Number(header.maxLon),maxLat:Number(header.maxLat),
      centerZoom:Number(header.centerZoom)||0,centerLon:Number(header.centerLon),centerLat:Number(header.centerLat)
    };
  }
  function readMeta(){
    try{const value=JSON.parse(local()?.getItem(META_KEY)||'null');return value&&SLOTS.includes(value.activeSlot)&&value.header&&validBounds(value.header)?value:null;}catch(_e){return null;}
  }
  function writeMeta(value){local()?.setItem(META_KEY,JSON.stringify(value));}
  function clearMeta(){local()?.removeItem(META_KEY);}
  function journalFields(value){
    const fields=['mapId','version','downloadId','totalSize','sha256','downloadedBytes','etag','lastModified','targetSlot','startedAt','updatedAt','completed','broken'];
    const safe={};for(const key of fields)if(Object.prototype.hasOwnProperty.call(value,key))safe[key]=value[key];return safe;
  }
  function readJournal(){
    try{
      const j=JSON.parse(local()?.getItem(JOURNAL_KEY)||'null');
      if(!j||j.completed!==false||!SLOTS.includes(j.targetSlot)||j.targetSlot===readMeta()?.activeSlot||typeof j.mapId!=='string'||!(typeof j.downloadId==='string'||typeof j.url==='string')||!Number.isSafeInteger(j.totalSize)||j.totalSize<127||!Number.isSafeInteger(j.downloadedBytes)||j.downloadedBytes<0||j.downloadedBytes>j.totalSize)return null;
      const safe=journalFields(j);if(!j.downloadId&&typeof j.url==='string')safe.legacyIdentity=true;return safe;
    }catch(_e){return null;}
  }
  function writeJournal(value){local().setItem(JOURNAL_KEY,JSON.stringify(journalFields(value)));}
  function clearJournal(){local()?.removeItem(JOURNAL_KEY);}
  function withWriteLock(task){
    const locks=root.navigator?.locks;
    return locks?.request?locks.request(LOCK_NAME,{ifAvailable:true},lock=>{if(!lock)throw new Error('OFFLINE_MAP_BUSY');return task();}):task();
  }
  function storedMode(){const value=local()?.getItem(MODE_KEY);return ['auto','online','offline'].includes(value)?value:'auto';}
  function getMode(){return viewMode||storedMode();}
  function setMode(value){const next=['auto','online','offline'].includes(value)?value:'auto';viewMode='';local()?.setItem(MODE_KEY,next);return next;}
  function setViewMode(value){viewMode=value==='offline'?'offline':'';return getMode();}
  function resetViewMode(){viewMode='';if(storedMode()==='offline')setMode('auto');return getMode();}
  async function getDirectory(create=true){
    if(!storage()?.getDirectory)throw new Error('OPFS_UNAVAILABLE');
    const rootDirectory=await storage().getDirectory();
    return rootDirectory.getDirectoryHandle(DIRECTORY,{create});
  }
  async function inspectFile(file,pm=library()){
    if(!file||typeof file.slice!=='function'||Number(file.size)<127)throw new Error('INVALID_PMTILES_FILE');
    if(file.name&&!/\.pmtiles$/i.test(file.name))throw new Error('INVALID_PMTILES_EXTENSION');
    if(!pm?.PMTiles||!pm?.FileSource)throw new Error('PMTILES_LIBRARY_UNAVAILABLE');
    const archive=new pm.PMTiles(new pm.FileSource(file));
    const header=cleanHeader(await archive.getHeader());
    if(header.specVersion<3||!validBounds(header))throw new Error('INVALID_PMTILES_HEADER');
    if(header.tileType!==VECTOR_TILE_TYPE&&!RASTER_TILE_TYPES.has(header.tileType))throw new Error('PMTILES_TILE_TYPE_UNSUPPORTED');
    let metadata={};try{metadata=await archive.getMetadata()||{};}catch(_e){}
    return {
      fileName:String(file.name||'region.pmtiles').slice(0,240),size:Number(file.size)||0,header,
      name:String(metadata.name||metadata.description||'').slice(0,240),
      attribution:String(metadata.attribution||'© OpenStreetMap contributors').slice(0,1000)
    };
  }
  async function quotaFor(size){
    try{
      const estimate=await storage()?.estimate?.();
      const quota=Number(estimate?.quota),usage=Number(estimate?.usage);
      const available=Number.isFinite(quota)&&Number.isFinite(usage)?Math.max(0,quota-usage):null;
      return{quota:Number.isFinite(quota)?quota:null,usage:Number.isFinite(usage)?usage:null,available,enough:available===null?null:available>=Number(size)*1.08};
    }catch(_e){return{quota:null,usage:null,available:null,enough:null};}
  }
  async function writeFile(handle,file){
    const writable=await handle.createWritable({keepExistingData:false});
    try{
      if(file.stream&&typeof file.stream==='function'&&typeof file.stream().pipeTo==='function')await file.stream().pipeTo(writable);
      else{await writable.write(file);await writable.close();}
    }catch(error){try{await writable.abort?.();}catch(_e){}throw error;}
  }
  async function removeSlot(directory,slot){try{await directory.removeEntry(slot);}catch(_e){}}
  async function installUnlocked(file,prepared=null,options={}){
    if(readJournal())throw new Error('OFFLINE_MAP_PARTIAL_EXISTS');
    const inspected=prepared||await inspectFile(file),previous=readMeta();
    const active=previous?.activeSlot,theSlot=active===SLOTS[0]?SLOTS[1]:SLOTS[0];
    const directory=await getDirectory(true),handle=await directory.getFileHandle(theSlot,{create:true});
    try{
      try{await storage()?.persist?.();}catch(_e){}
      await writeFile(handle,file);
      const savedFile=await handle.getFile(),verified=await inspectFile(savedFile);
      if(savedFile.size!==file.size)throw new Error('PMTILES_COPY_INCOMPLETE');
      const meta={...verified,activeSlot:theSlot,sourceName:inspected.fileName,areaId:String(options.areaId||''),importedAt:new Date().toISOString()};
      writeMeta(meta);
      if(active&&active!==theSlot)await removeSlot(directory,active);
      return meta;
    }catch(error){await removeSlot(directory,theSlot);throw error;}
  }
  function install(file,prepared=null,options={}){return withWriteLock(()=>installUnlocked(file,prepared,options));}
  async function activateDownload(manifest,journal,verified){
    const previous=readMeta();
    if(journal.targetSlot===previous?.activeSlot||!SLOTS.includes(journal.targetSlot))throw new Error('OFFLINE_MAP_SLOT');
    const directory=await getDirectory(false),file=await (await directory.getFileHandle(journal.targetSlot)).getFile();
    if(file.size!==manifest.size||verified.sha256!==manifest.sha256)throw new Error('INTEGRITY_SIZE');
    const meta={...verified,activeSlot:journal.targetSlot,completed:true,mapId:manifest.id,version:manifest.version,source:manifest.source,license:manifest.license,sourceBuild:manifest.sourceBuild,sha256:manifest.sha256,displayMaxZoom:manifest.displayMaxZoom,attribution:manifest.attribution,name:manifest.title,sourceName:manifest.file,updatedAt:manifest.updatedAt,importedAt:new Date().toISOString()};
    // This single synchronous localStorage write is the publication point.
    // Failures before it leave the old slot active. Cleanup is best effort:
    // never roll back/delete the newly published slot if cleanup fails.
    writeMeta(meta);
    try{clearJournal();}catch(_e){}
    if(previous?.activeSlot)await removeSlot(directory,previous.activeSlot);
    return meta;
  }
  async function discardPartial(){
    return withWriteLock(async()=>{
      const j=readJournal();if(j){const directory=await getDirectory(true);await removeEntryStrict(directory,j.targetSlot);}
      clearJournal();return true;
    });
  }
  async function removeEntryStrict(directory,name){try{await directory.removeEntry(name);}catch(error){if(error?.name!=='NotFoundError')throw error;}}
  async function installed(){
    const meta=readMeta();if(!meta)return null;
    try{
      const directory=await getDirectory(false),handle=await directory.getFileHandle(meta.activeSlot),file=await handle.getFile();
      if(!file.size)throw new Error('EMPTY_OFFLINE_MAP');
      return{info:{...meta,size:file.size},file};
    }catch(_e){return null;} // OPFS may be temporarily unavailable. Only explicit removal clears metadata.
  }
  async function archive(){
    const current=await installed();if(!current)return null;
    const pm=library();return{...current,archive:new pm.PMTiles(new pm.FileSource(current.file))};
  }
  async function remove(){
    try{return await withWriteLock(async()=>{
      const directory=await getDirectory(true);
      for(const slot of SLOTS)await removeEntryStrict(directory,slot);
      clearJournal();clearMeta();return true;
    });}catch(_e){return false;}
  }

  return{DIRECTORY,META_KEY,MODE_KEY,JOURNAL_KEY,SLOTS,LOCK_NAME,VECTOR_TILE_TYPE,RASTER_TILE_TYPES,supported,formatBytes,validBounds,cleanHeader,inspectFile,quotaFor,install,installed,archive,remove,getMode,setMode,setViewMode,resetViewMode,readMeta,readJournal,writeJournal,clearJournal,withWriteLock,activateDownload,discardPartial};
});

;
// js/offline-map-catalog.js
/* Public secret-free GitHub Pages manifest; PMTiles stays in PRIVATE R2.
   root.getOfflineMapDownloadUrl(mapId, version, {downloadId, sha256, size, signal})
   uses the separately configured per-phone token and authenticated signer,
   returning matching identity plus
   {url, expiresAt, etag?}. URLs are ephemeral; no R2/admin credentials here.
   Allow only the exact manifest/signer/S3 HTTPS origins in index.html + _headers. */
(function(root){
  'use strict';
  root.MTOfflineMapCatalog=Object.freeze([
    Object.freeze({id:'dnipro-oblast',title:'Дніпропетровська область',size:114207260,manifestUrl:'https://mastif1235-cell.github.io/maister-treker/docs/offline-maps/dnipro-oblast/manifest.json'})
  ]);
})(typeof globalThis!=='undefined'?globalThis:this);

;
// js/offline-map-download-provider.js
/* Authenticated map-only grant. No R2 credentials, URLs in storage or logging. */
(function(root,factory){
  const create=factory();
  if(typeof module==='object'&&module.exports)module.exports=create;
  else if(typeof root.getOfflineMapDownloadUrl!=='function')root.getOfflineMapDownloadUrl=create(root);
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  return function create(root,{timeoutMs=15000}={}){
    return async function getOfflineMapDownloadUrl(mapId,version,options={}){
      const token=root.mtOfflineMapTokenGet?.();if(!token)throw new Error('DOWNLOAD_AUTH');
      const abort=new AbortController();let timedOut=false;
      const cancel=()=>abort.abort();
      if(options.signal?.aborted)throw new Error('STOPPED');
      options.signal?.addEventListener('abort',cancel,{once:true});
      const timer=setTimeout(()=>{timedOut=true;abort.abort();},timeoutMs);
      try{
        const response=await root.fetch('https://maister-tracker-mcp.mastif1235.workers.dev/offline-map/grant',{
          method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
          body:JSON.stringify({mapId,version,downloadId:options.downloadId,sha256:options.sha256,size:options.size}),
          credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:abort.signal});
        if(response.status===401||response.status===403)throw new Error('DOWNLOAD_AUTH');
        if(response.status===429)throw new Error('DOWNLOAD_RATE_LIMIT');
        if(response.status!==200||!response.body)throw new Error('DOWNLOAD_GRANT');
        const reader=response.body.getReader(),decoder=new TextDecoder();let text='',size=0;
        try{for(;;){const part=await reader.read();if(part.done)break;size+=part.value.byteLength;
          if(size>8192)throw new Error('DOWNLOAD_GRANT');text+=decoder.decode(part.value,{stream:true});}
          return JSON.parse(text+decoder.decode());
        }finally{await reader.cancel().catch(()=>{});}
      }catch(error){
        if(options.signal?.aborted)throw new Error('STOPPED');
        if(timedOut)throw new Error('DOWNLOAD_TIMEOUT');
        if(['DOWNLOAD_AUTH','DOWNLOAD_RATE_LIMIT','DOWNLOAD_GRANT'].includes(error.message))throw error;
        throw new Error('DOWNLOAD_NETWORK');
      }finally{clearTimeout(timer);options.signal?.removeEventListener('abort',cancel);}
    };
  };
});

;
// js/offline-map-download-core.js
/* Pure validation shared by the page, dedicated browser worker and tests. */
(function(root,factory){
  const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.MTOfflineDownloadCore=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const MAX_SIZE=2*1024**3; // Bounded single-region archive, not a planet download.
  function fail(code){throw new Error(code);}
  function publicUrl(value,base){
    let url;try{url=new URL(value,base);}catch(_e){fail('MANIFEST_URL');}
    const loopback=['localhost','127.0.0.1','[::1]'].includes(url.hostname);
    if((url.protocol!=='https:'&&!(loopback&&url.protocol==='http:'))||url.username||url.password||url.hash||url.search||url.hostname.endsWith('.r2.dev'))fail('MANIFEST_URL');
    return url;
  }
  function downloadUrl(value){
    let url;try{url=new URL(value);}catch(_e){fail('DOWNLOAD_URL');}
    const loopback=['localhost','127.0.0.1','[::1]'].includes(url.hostname);
    if((url.protocol!=='https:'&&!(loopback&&url.protocol==='http:'))||url.username||url.password||url.hash||url.hostname.endsWith('.r2.dev'))fail('DOWNLOAD_URL');
    return url;
  }
  function text(value,max=240){return typeof value==='string'&&value.trim()&&value.length<=max&&!/[<>\u0000-\u001f]/.test(value);}
  function manifest(value,url,expectedId){
    if(!value||typeof value!=='object'||Array.isArray(value))fail('MANIFEST_INVALID');
    for(const key of ['id','title','version','source','license','attribution','updatedAt'])if(!text(value[key],key==='attribution'?1000:240))fail('MANIFEST_INVALID');
    if(value.id!==expectedId||!Number.isSafeInteger(value.size)||value.size<127||value.size>MAX_SIZE||!/^\d{4}-\d{2}-\d{2}(?:[.\-][a-zA-Z0-9]+)*$/.test(value.version)||!Number.isFinite(Date.parse(value.updatedAt)))fail('MANIFEST_INVALID');
    if(!/^[a-fA-F0-9]{64}$/.test(value.sha256||'')||!value.attribution.includes('© OpenStreetMap contributors'))fail('MANIFEST_INVALID');
    if(![value.minZoom,value.maxZoom,value.displayMaxZoom].every(Number.isInteger)||value.minZoom<0||value.maxZoom<value.minZoom||value.maxZoom>15||value.displayMaxZoom<value.maxZoom||value.displayMaxZoom>18)fail('MANIFEST_INVALID');
    publicUrl(url);
    // Opaque allowlisted object identity, never a permanent or signed URL.
    if(typeof value.downloadId!=='string'||!/^[a-zA-Z0-9_-]{1,120}$/.test(value.downloadId)||['file','url','downloadUrl'].some(key=>Object.prototype.hasOwnProperty.call(value,key)))fail('MANIFEST_INVALID');
    const etag=value.etag||'';if(etag&&(!/^"[^"\r\n]+"$/.test(etag)||etag.length>240))fail('MANIFEST_INVALID');
    return {id:value.id,title:value.title,version:value.version,source:value.source,license:value.license,attribution:value.attribution,downloadId:value.downloadId,file:value.downloadId+'.pmtiles',size:value.size,minZoom:value.minZoom,maxZoom:value.maxZoom,displayMaxZoom:value.displayMaxZoom,sha256:value.sha256.toLowerCase(),etag,updatedAt:value.updatedAt,sourceBuild:String(value.sourceBuild||value.version).slice(0,240)};
  }
  function requiredFree(size){
    // Reserve for browser housekeeping and existing application data, not a
    // staging copy: 1.25x archive + 250 decimal MB, at least 300 MB.
    return Math.ceil(Math.max(Number(size)*1.25+250000000,300000000));
  }
  function quota(estimate,size){
    const available=Number.isFinite(estimate?.quota)&&Number.isFinite(estimate?.usage)?Math.max(0,estimate.quota-estimate.usage):null;
    const required=requiredFree(size);return {available,required,enough:available===null?null:available>=required};
  }
  function sameDownload(j,m){return !!j&&j.mapId===m.id&&j.version===m.version&&j.sha256===m.sha256&&(j.downloadId===m.downloadId||j.legacyIdentity===true&&!j.downloadId)&&j.totalSize===m.size;}
  function grant(value,m,j,now=Date.now()){
    if(!value||!sameDownload({mapId:value.mapId,version:value.version,downloadId:value.downloadId,sha256:value.sha256,totalSize:value.size},m))fail('RESUME_MANIFEST_CHANGED');
    const url=downloadUrl(value.url).href,expiresAt=Date.parse(value.expiresAt);
    if(!Number.isFinite(expiresAt)||expiresAt>now+30*60*1000)fail('DOWNLOAD_URL');
    if(expiresAt<=now+5000)fail('DOWNLOAD_URL_EXPIRED');
    const etag=value.etag||'';
    if(etag&&(!/^"[^"\r\n]+"$/.test(etag)||etag.length>240))fail('RESUME_CHANGED');
    if((m.etag&&etag!==m.etag)||(j?.etag&&etag&&etag!==j.etag))fail('RESUME_CHANGED');
    return {url,expiresAt,etag};
  }
  function response(headers,status,start,m,j){
    if(status!==(start?206:200))fail(start?'RESUME_STATUS':'DOWNLOAD_STATUS');
    const etag=headers.get('ETag')||'',lastModified=headers.get('Last-Modified')||'';
    if((m.etag&&etag!==m.etag)||(j?.etag&&etag!==j.etag)||(!j?.etag&&j?.lastModified&&lastModified!==j.lastModified))fail('RESUME_CHANGED');
    const encoding=headers.get('Content-Encoding');if(encoding&&encoding!=='identity')fail('DOWNLOAD_ENCODING');
    if(start){
      const match=/^bytes (\d+)-(\d+)\/(\d+)$/.exec(headers.get('Content-Range')||'');
      if(!match||Number(match[1])!==start||Number(match[2])!==m.size-1||Number(match[3])!==m.size)fail('RESUME_RANGE');
    }
    const length=headers.get('Content-Length');if(length!==null&&Number(length)!==m.size-start)fail('DOWNLOAD_LENGTH');
    if(etag&&(!/^"[^"\r\n]+"$/.test(etag)||etag.length>240))fail('RESUME_CHANGED');
    return {etag,lastModified};
  }
  function sections(h,size){
    if(h.specVersion!==3||h.tileType!==1||!Number.isInteger(h.minZoom)||!Number.isInteger(h.maxZoom)||h.minZoom<0||h.maxZoom>15||h.minZoom>h.maxZoom||![h.minLon,h.minLat,h.maxLon,h.maxLat].every(Number.isFinite)||h.minLon>=h.maxLon||h.minLat>=h.maxLat||h.minLon< -180||h.maxLon>180||h.minLat< -90||h.maxLat>90)fail('INTEGRITY_HEADER');
    let end=127;
    for(const [offset,length] of [['rootDirectoryOffset','rootDirectoryLength'],['jsonMetadataOffset','jsonMetadataLength'],['leafDirectoryOffset','leafDirectoryLength'],['tileDataOffset','tileDataLength']]){
      const at=h[offset],count=h[length];
      if(!Number.isSafeInteger(at)||!Number.isSafeInteger(count)||at<end||count<0||at+count>size)fail('INTEGRITY_SECTIONS');
      if(offset!=='leafDirectoryOffset'&&!count)fail('INTEGRITY_SECTIONS');end=at+count;
    }
  }
  return {manifest,publicUrl,downloadUrl,grant,requiredFree,quota,sameDownload,response,sections};
});

;
// js/offline-map-downloader.js
/* Page controller: metadata publication and cross-tab writer lock. File bytes
   stay in the dedicated browser worker/OPFS, never in page state. */
(function(root,factory){
  const create=factory();if(typeof module==='object'&&module.exports)module.exports=create;else root.MTOfflineDownloader=create(root);
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  return function create(root){
    const storage=root.MTOfflineMap,core=root.MTOfflineDownloadCore;
    const entry=()=>root.MTOfflineMapCatalog?.[0];
    let state={phase:storage.readJournal()?.broken?'broken':storage.readJournal()?'paused':'idle',manifest:null,message:'',quota:null};
    let worker=null,operation=null,manifestAbort=null,stopRequested=false,stopReason='STOPPED';
    const listeners=new Set();
    const snapshot=()=>({...state,active:storage.readMeta(),journal:storage.readJournal(),configured:!!entry()?.manifestUrl&&typeof root.getOfflineMapDownloadUrl==='function',busy:!!operation});
    const emit=patch=>{state={...state,...patch};for(const listener of listeners)listener(snapshot());};
    const supported=()=>!!(root.Worker&&root.navigator?.storage?.getDirectory&&root.navigator?.locks?.request);
    async function loadManifest(signal){
      const item=entry();if(!item?.manifestUrl)throw new Error('HOSTING_UNCONFIGURED');
      const url=core.publicUrl(item.manifestUrl).href;
      let response;
      try{response=await root.fetch(url,{cache:'no-store',credentials:'omit',redirect:'error',signal});}
      catch(error){if(error?.name==='AbortError')throw error;throw new Error('MANIFEST_UNAVAILABLE');}
      if(response.status!==200||!response.body)throw new Error('MANIFEST_UNAVAILABLE');
      const reader=response.body.getReader(),decoder=new TextDecoder();let text='',size=0;
      try{for(;;){const part=await reader.read();if(part.done)break;size+=part.value.byteLength;if(size>32768)throw new Error('MANIFEST_INVALID');text+=decoder.decode(part.value,{stream:true});}text+=decoder.decode();}finally{await reader.cancel().catch(()=>{});}
      let value;try{value=JSON.parse(text);}catch(_e){throw new Error('MANIFEST_INVALID');}
      return core.manifest(value,url,item.id);
    }
    async function refresh(){
      if(operation||!entry()?.manifestUrl)return snapshot();
      try{const manifest=await loadManifest();if(!operation)emit({manifest,message:''});}catch(error){if(!operation)emit({message:String(error.message)});}return snapshot();
    }
    async function getGrant(manifest,journal){
      if(typeof root.getOfflineMapDownloadUrl!=='function')throw new Error('HOSTING_UNCONFIGURED');
      let value;
      try{value=await root.getOfflineMapDownloadUrl(manifest.id,manifest.version,{downloadId:manifest.downloadId,sha256:manifest.sha256,size:manifest.size,signal:manifestAbort.signal});}
      catch(error){throw new Error(stopRequested?'STOPPED':['DOWNLOAD_AUTH','DOWNLOAD_RATE_LIMIT','DOWNLOAD_TIMEOUT','DOWNLOAD_NETWORK','DOWNLOAD_GRANT'].includes(error?.message)?error.message:'DOWNLOAD_AUTH');} // Never expose provider errors/URLs.
      if(stopRequested)throw new Error('STOPPED');
      return core.grant(value,manifest,journal);
    }
    function transfer(manifest,journal,grant){
      return new Promise((resolve,reject)=>{
        worker=new root.Worker(new URL('js/offline-map-download-worker.js',root.document.baseURI));
        let settled=false;
        const finish=(error,verified)=>{if(settled)return;settled=true;worker?.terminate();worker=null;error?reject(error):resolve(verified);};
        worker.onerror=()=>finish(new Error('DOWNLOAD_WORKER'));
        worker.onmessage=event=>{
          const data=event.data;
          try{
            if(data.type==='checkpoint'){
              if(!Number.isSafeInteger(data.downloadedBytes)||data.downloadedBytes<journal.downloadedBytes||data.downloadedBytes>manifest.size)throw new Error('DOWNLOAD_CHECKPOINT');
              journal={...journal,downloadedBytes:data.downloadedBytes,etag:data.etag,lastModified:data.lastModified,updatedAt:new Date().toISOString()};
              storage.writeJournal(journal);emit({phase:stopRequested?'stopping':'downloading'});
            }else if(data.type==='verifying')emit({phase:'verifying'});
            else if(data.type==='complete')finish(null,{verified:data.verified,journal});
            else if(data.type==='paused'){
              journal={...journal,broken:!!data.broken};storage.writeJournal(journal);
              emit({phase:data.broken?'broken':'paused',message:stopRequested?stopReason:data.code});finish(null,{paused:true,code:data.code,journal});
            }
          }catch(error){finish(error);}
        };
        worker.postMessage({type:'start',manifest,journal,directory:storage.DIRECTORY,downloadUrl:grant?.url});
        if(stopRequested)worker.postMessage({type:'stop'});
      });
    }
    async function perform(){
      if(!supported())throw new Error('DOWNLOAD_UNSUPPORTED');
      manifestAbort=new AbortController();emit({phase:'checking',message:'',quota:null});
      const manifest=await loadManifest(manifestAbort.signal);emit({manifest});
      if(stopRequested)throw new Error('STOPPED');
      let journal=storage.readJournal();
      if(journal?.broken)throw new Error('INTEGRITY_BROKEN');
      if(journal&&!core.sameDownload(journal,manifest))throw new Error('RESUME_MANIFEST_CHANGED');
      if(journal){
        // Upgrade pre-private PR journals only after exact version/hash/size
        // match. Never copy the old URL into the new persistent journal.
        const {url,legacyIdentity,...safe}=journal;journal={...safe,downloadId:manifest.downloadId};storage.writeJournal(journal);
      }
      const active=storage.readMeta();
      if(!journal&&active?.mapId===manifest.id&&active.version===manifest.version&&active.sha256===manifest.sha256){emit({phase:'ready',message:'ALREADY_CURRENT'});return;}
      let estimate=null;try{estimate=await root.navigator.storage.estimate?.();}catch(_e){}
      const quota=core.quota(estimate,manifest.size);emit({quota});
      if(quota.enough===false)throw new Error('DOWNLOAD_QUOTA');
      try{await root.navigator.storage.persist?.();}catch(_e){} // best effort, not a gate
      if(stopRequested)throw new Error('STOPPED');
      // Renew once on expiry/403. A persistent access denial pauses safely,
      // rather than looping or misclassifying the archive as broken.
      for(let attempt=0;attempt<2;attempt++){
        let grant=null;
        if(!journal||journal.downloadedBytes<manifest.size){
          try{grant=await getGrant(manifest,journal);}catch(error){if(error.message==='DOWNLOAD_URL_EXPIRED'&&attempt===0)continue;throw error;}
        }
        if(!journal){
          const now=new Date().toISOString();journal={mapId:manifest.id,version:manifest.version,downloadId:manifest.downloadId,totalSize:manifest.size,sha256:manifest.sha256,downloadedBytes:0,etag:manifest.etag||grant?.etag||'',lastModified:'',targetSlot:active?.activeSlot===storage.SLOTS[0]?storage.SLOTS[1]:storage.SLOTS[0],startedAt:now,updatedAt:now,completed:false};
          storage.writeJournal(journal);
        }
        if(grant?.etag&&!journal.etag){journal={...journal,etag:grant.etag};storage.writeJournal(journal);}
        emit({phase:'downloading'});
        const result=await transfer(manifest,journal,grant);journal=result.journal;
        if(result.paused){
          const maskedExpiry=result.code==='DOWNLOAD_NETWORK'&&root.navigator.onLine!==false&&journal.downloadedBytes>0&&grant&&Date.now()>=grant.expiresAt-30000;
          if(!stopRequested&&!journal.broken&&attempt===0&&(result.code==='DOWNLOAD_URL_EXPIRED'||maskedExpiry))continue;
          return;
        }
        if(!stopRequested){await storage.activateDownload(manifest,journal,result.verified);emit({phase:'ready',message:''});}
        else emit({phase:'paused',message:stopReason});
        return;
      }
    }
    function start(){
      if(operation)return operation;
      stopRequested=false;stopReason='STOPPED';
      operation=Promise.resolve().then(()=>storage.withWriteLock(perform)).catch(error=>{
        const journal=storage.readJournal();emit({phase:journal?.broken?'broken':journal?'paused':'idle',message:stopRequested?stopReason:String(error.message)});
      }).finally(()=>{worker?.terminate();worker=null;manifestAbort=null;operation=null;emit({});});
      return operation;
    }
    async function stop(reason='STOPPED'){
      stopReason=reason;stopRequested=true;if(operation)emit({phase:'stopping'});
      manifestAbort?.abort();worker?.postMessage({type:'stop'});
      if(operation)await operation;
    }
    async function discard(){await stop();await storage.discardPartial();emit({phase:'idle',message:''});}
    async function remove(){await stop();const ok=await storage.remove();emit({phase:'idle',message:ok?'':'DELETE_FAILED'});return ok;}
    // Chromium can keep an already-open HTTP connection streaming after an
    // offline event. Explicitly abort it and flush, not just future requests.
    root.addEventListener?.('offline',()=>{if(operation)void stop('DOWNLOAD_NETWORK');});
    return {snapshot,supported,refresh,start,stop,discard,remove,subscribe(listener){listeners.add(listener);return()=>listeners.delete(listener);}};
  };
});

;
// js/map-ruler.js
/* Temporary distance measurement, shared by Leaflet and MapLibre. No storage. */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.MTMapRuler=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const point=value=>{const lat=value?.lat,lng=value?.lng;if(typeof lat!=='number'||typeof lng!=='number'||![lat,lng].every(Number.isFinite)||Math.abs(lat)>90||Math.abs(lng)>180)return null;return{lat,lng};};
  function distance(a,b){
    const p=point(a),q=point(b);if(!p||!q)return 0;
    const radians=value=>value*Math.PI/180,dlat=radians(q.lat-p.lat),dlng=radians(q.lng-p.lng);
    const h=Math.sin(dlat/2)**2+Math.cos(radians(p.lat))*Math.cos(radians(q.lat))*Math.sin(dlng/2)**2;
    return 6371008.8*2*Math.atan2(Math.sqrt(Math.min(1,h)),Math.sqrt(Math.max(0,1-h)));
  }
  const total=points=>points.slice(1).reduce((sum,p,i)=>sum+distance(points[i],p),0);
  const format=value=>value>=1000?`${(value/1000).toFixed(2)} км`:`${Math.round(value)} м`;
  function createState(onChange=()=>{},canActivate=()=>true){
    let active=false,points=[];
    const snapshot=()=>({active,points:points.map(p=>({...p})),distance:total(points)});
    const notify=()=>{onChange(snapshot());return snapshot();};
    return{snapshot,isActive:()=>active,
      activate(){if(!canActivate())return false;active=true;notify();return true;},
      add(value){const p=point(value);if(!active||!p)return false;points.push(p);notify();return true;},
      undo(){points.pop();return notify();},clear(){points=[];return notify();},
      exit(){active=false;points=[];return notify();}
    };
  }
  function attach(map,engine,root,options={}){
    const L=root.L,doc=root.document;let control,leafletLayer=null,dirty=false,destroyed=false;
    const wrap=doc.createElement('div');wrap.className='tools-map-ruler-control'+(engine==='maplibre'?' maplibregl-ctrl':'');
    wrap.innerHTML='<button type="button" data-ruler="toggle" aria-pressed="false" title="Виміряти відстань">📏 Лінійка</button><div data-ruler="panel" hidden><output data-ruler="distance" aria-live="polite">0 м</output><button type="button" data-ruler="undo" title="Скасувати останню точку" aria-label="Скасувати останню точку">↶</button><button type="button" data-ruler="clear">Очистити</button><button type="button" data-ruler="exit" aria-label="Вийти з лінійки">✕</button></div>';
    const node=key=>wrap.querySelector(`[data-ruler="${key}"]`);
    const removeGl=()=>{for(const id of ['mt-ruler-points','mt-ruler-line'])if(map.getLayer?.(id))map.removeLayer(id);if(map.getSource?.('mt-ruler'))map.removeSource('mt-ruler');};
    const redraw=()=>{
      if(destroyed||!dirty)return;
      const s=state.snapshot();
      if(engine==='leaflet'){
        if(leafletLayer){leafletLayer.remove();leafletLayer=null;}
        if(s.active&&s.points.length){leafletLayer=L.layerGroup().addTo(map);if(s.points.length>1)L.polyline(s.points.map(p=>[p.lat,p.lng]),{color:'#e66c16',weight:3,interactive:false}).addTo(leafletLayer);s.points.forEach(p=>L.circleMarker([p.lat,p.lng],{radius:5,color:'#fff',weight:2,fillColor:'#e66c16',fillOpacity:1,interactive:false}).addTo(leafletLayer));}
      }else{
        if(!s.active){removeGl();dirty=false;return;}
        if(map.isStyleLoaded?.()===false)return;
        const features=s.points.map(p=>({type:'Feature',properties:{},geometry:{type:'Point',coordinates:[p.lng,p.lat]}}));
        if(s.points.length>1)features.unshift({type:'Feature',properties:{},geometry:{type:'LineString',coordinates:s.points.map(p=>[p.lng,p.lat])}});
        const data={type:'FeatureCollection',features},source=map.getSource?.('mt-ruler');
        if(source)source.setData(data);else map.addSource('mt-ruler',{type:'geojson',data});
        if(!map.getLayer?.('mt-ruler-line'))map.addLayer({id:'mt-ruler-line',source:'mt-ruler',type:'line',filter:['==',['geometry-type'],'LineString'],paint:{'line-color':'#e66c16','line-width':3}});
        if(!map.getLayer?.('mt-ruler-points'))map.addLayer({id:'mt-ruler-points',source:'mt-ruler',type:'circle',filter:['==',['geometry-type'],'Point'],paint:{'circle-radius':5,'circle-color':'#e66c16','circle-stroke-color':'#fff','circle-stroke-width':2}});
      }
      dirty=false;
    };
    const state=createState(s=>{node('toggle').setAttribute('aria-pressed',String(s.active));node('panel').hidden=!s.active;node('distance').textContent=format(s.distance);node('undo').disabled=node('clear').disabled=!s.points.length;dirty=true;redraw();},()=>options.canActivate?.()!==false);
    const click=event=>{if(state.isActive())state.add(engine==='leaflet'?event.latlng:event.lngLat);};
    const style=()=>{if(state.isActive()){dirty=true;redraw();}};
    const escape=event=>{if(event.key==='Escape'&&state.isActive())state.exit();};
    wrap.addEventListener('click',event=>{const action=event.target.closest('[data-ruler]')?.dataset.ruler;if(action==='toggle'){if(state.isActive())state.exit();else state.activate();}else if(['undo','clear','exit'].includes(action))state[action]();});
    for(const name of ['click','dblclick','pointerdown','pointerup','contextmenu','wheel'])wrap.addEventListener(name,event=>event.stopPropagation());
    if(engine==='leaflet'){control=L.control({position:'bottomleft'});control.onAdd=()=>{L.DomEvent.disableClickPropagation(wrap);L.DomEvent.disableScrollPropagation(wrap);return wrap;};control.addTo(map);}
    else{control={onAdd:()=>wrap,onRemove:()=>wrap.remove()};map.addControl(control,'bottom-left');map.on('style.load',style);map.on('idle',redraw);}
    map.on('click',click);map.getContainer?.().addEventListener('keydown',escape);
    return{...state,destroy(){state.exit();destroyed=true;map.off('click',click);map.getContainer?.().removeEventListener('keydown',escape);if(engine==='leaflet')control.remove();else{map.off('style.load',style);map.off('idle',redraw);map.removeControl(control);}}};
  }
  return{distance,total,format,createState,attach};
});

;
// js/tools-map.js
/* Interactive OpenStreetMap layer for local-only field tools. */
(function(root){
  'use strict';

  const TILE_URL='https://tile.openstreetmap.org/{z}/{x}/{y}.png';
  const MAPTILER_TILE_URL='https://api.maptiler.com/maps/hybrid-v4/{z}/{x}/{y}.jpg';
  const MAPTILER_LOGO_URL='https://api.maptiler.com/resources/logo.svg';
  const DEFAULT_CENTER=[48.45,31.2];
  const CATEGORY_META={
    private:{label:'Без квартири',icon:'🏠',className:'private'},
    apartment:{label:'Багатоквартирні',icon:'🏢',className:'apartment'},
    FOB:{label:'FOB',icon:'📦',className:'fob'},
    'Муфта':{label:'Муфти',icon:'🔗',className:'splice'},
    'Вузол':{label:'Вузли',icon:'📡',className:'node'},
    'Інше':{label:'Інші',icon:'📍',className:'other'}
  };
  const categories=Object.keys(CATEGORY_META);
  const selected=new Set(categories);
  let map=null;
  let tileLayer=null;
  let savedView=null;
  let groups=new Map();
  let picker=null;
  let userLayer=null;
  let selectionLayer=null;
  let placement=null;
  let unbindLongPress=null;
  let ruler=null;
  let boundsSelecting=false;
  const baseStates=new WeakMap();
  const mapRuntimeLoads=new Map();

  // MapLibre is the primary engine; Leaflet remains a real WebGL fallback.
  // Runtime nodes have stable ids, so repeated opening of Tools cannot append
  // duplicate scripts or styles.
  function mapAssetUrl(path){return new URL(path,root.document?.baseURI||root.location?.href||'/').href;}
  function loadMapRuntimeAsset(kind,path,type){
    const id=`mt-runtime-${kind}`;
    if(mapRuntimeLoads.has(id))return mapRuntimeLoads.get(id);
    const doc=root.document||document;
    const existing=doc.getElementById?.(id);
    if(existing){const ready=Promise.resolve(existing);mapRuntimeLoads.set(id,ready);return ready;}
    const loaded=new Promise((resolve,reject)=>{
      const node=doc.createElement(type==='style'?'link':'script');
      node.id=id;
      if(type==='style'){node.rel='stylesheet';node.href=mapAssetUrl(path);}
      else{node.src=mapAssetUrl(path);node.async=true;}
      node.onload=()=>resolve(node);node.onerror=()=>{node.remove();reject(new Error(`MAP_RUNTIME_LOAD_FAILED:${path}`));};
      (doc.head||doc.documentElement).appendChild(node);
    }).catch(error=>{mapRuntimeLoads.delete(id);throw error;});
    mapRuntimeLoads.set(id,loaded);return loaded;
  }
  function loadMapLibreAdapter(){
    if(root.MTToolsMapLibreAdapter?.mount)return Promise.resolve(root.MTToolsMapLibreAdapter);
    const key='mt-runtime-maplibre-adapter';
    if(mapRuntimeLoads.has(key))return mapRuntimeLoads.get(key);
    const loaded=loadMapRuntimeAsset('maplibre-css','vendor/maplibre/maplibre-gl.css','style')
      .then(()=>import(mapAssetUrl('js/tools-map-maplibre.js')))
      .then(()=>{if(!root.MTToolsMapLibreAdapter?.mount)throw new Error('MAPLIBRE_ADAPTER_UNAVAILABLE');return root.MTToolsMapLibreAdapter;})
      .catch(error=>{mapRuntimeLoads.delete(key);throw error;});
    mapRuntimeLoads.set(key,loaded);return loaded;
  }
  function loadLeaflet(){
    if(root.L&&typeof root.L.map==='function')return Promise.resolve(root.L);
    return Promise.all([
      loadMapRuntimeAsset('leaflet-css','vendor/leaflet/leaflet.css','style'),
      loadMapRuntimeAsset('leaflet-js','vendor/leaflet/leaflet.js','script')
    ]).then(()=>{if(!root.L||typeof root.L.map!=='function')throw new Error('LEAFLET_UNAVAILABLE');return root.L;});
  }
  function loadPmtiles(){
    if(root.pmtiles)return Promise.resolve(root.pmtiles);
    return loadMapRuntimeAsset('pmtiles','vendor/pmtiles/pmtiles.js','script').then(()=>root.pmtiles||null);
  }
  root.MTMapAssets={loadMapLibreAdapter,loadLeaflet,loadPmtiles};

  function hasLeaflet(){return !!(root.L&&typeof root.L.map==='function');}
  /* Long-press по карті = «додати обʼєкт тут». Один спільний обробник для обох
     рушіїв: він лише визначає жест і віддає координати екрана, а сценарій
     додавання лишається той самий, який уже приходить у onAddHere. */
  function bindMapLongPress(container,handler,options={}){
    if(!container||typeof handler!=='function')return null;
    const holdMs=Number(options.holdMs)>0?Number(options.holdMs):600;
    const tolerance=Number(options.tolerance)>0?Number(options.tolerance):12;
    let timer=null,start=null,pointerId=null,firedAt=0;
    const clearTimer=()=>{if(timer!==null){clearTimeout(timer);timer=null;}};
    const cancel=()=>{clearTimer();start=null;pointerId=null;};
    const recent=()=>firedAt>0&&Date.now()-firedAt<900;
    const onPointerDown=event=>{
      if(options.ignore?.())return;
      if(event.pointerType==='mouse'&&event.button!==0)return;
      if(pointerId!==null){cancel();return;} // друга точка дотику — це вже жест масштабування
      pointerId=event.pointerId??'pointer';start={x:Number(event.clientX)||0,y:Number(event.clientY)||0};
      clearTimer();
      timer=setTimeout(()=>{
        timer=null;
        if(!start||options.ignore?.()){cancel();return;}
        firedAt=Date.now();
        const point={x:start.x,y:start.y};
        cancel();
        handler(point.x,point.y);
      },holdMs);
    };
    const onPointerMove=event=>{
      if(!start)return;
      if(pointerId!==null&&event.pointerId!==undefined&&event.pointerId!==pointerId)return;
      const dx=(Number(event.clientX)||0)-start.x,dy=(Number(event.clientY)||0)-start.y;
      if(Math.hypot(dx,dy)>tolerance)cancel(); // користувач веде карту — жест скасовується
    };
    const onPointerEnd=()=>cancel();
    const onClick=event=>{
      if(!recent())return;
      firedAt=0;
      event.preventDefault?.();
      event.stopImmediatePropagation?.();
      event.stopPropagation?.();
    };
    const onContextMenu=event=>{
      // Поки палець утримують (або одразу після) браузерне меню не потрібне.
      if(!recent()&&!start)return;
      firedAt=0;
      event.preventDefault?.();
      event.stopPropagation?.();
    };
    container.addEventListener('pointerdown',onPointerDown);
    container.addEventListener('pointermove',onPointerMove);
    container.addEventListener('pointerup',onPointerEnd);
    container.addEventListener('pointercancel',onPointerEnd);
    container.addEventListener('pointerleave',onPointerEnd);
    container.addEventListener('click',onClick,true);
    container.addEventListener('contextmenu',onContextMenu,true);
    return ()=>{
      cancel();
      container.removeEventListener('pointerdown',onPointerDown);
      container.removeEventListener('pointermove',onPointerMove);
      container.removeEventListener('pointerup',onPointerEnd);
      container.removeEventListener('pointercancel',onPointerEnd);
      container.removeEventListener('pointerleave',onPointerEnd);
      container.removeEventListener('click',onClick,true);
      container.removeEventListener('contextmenu',onContextMenu,true);
    };
  }
  function requestedEngine(options={}){
    if(options.engine)return options.engine;
    try{return root.URLSearchParams&&new root.URLSearchParams(root.location?.search||'').get('mapEngine')==='leaflet'?'leaflet':'maplibre';}catch(_error){return'maplibre';}
  }
  function validPoint(value){
    const lat=Number(value?.lat),lng=Number(value?.lng);
    return Number.isFinite(lat)&&Number.isFinite(lng)&&Math.abs(lat)<=90&&Math.abs(lng)<=180?{lat,lng}:null;
  }
  function categoryFor(item){return CATEGORY_META[item?.category]?item.category:'Інше';}
  function markerLabel(item){
    if(item?.kind==='network')return item.name||item.type||'Точка мережі';
    if(item?.passport)return item.name||'Будинок';
    const profile=item?.profiles?.[0];
    return profile?.address||[item?.city,item?.street,item?.house].filter(Boolean).join(', ')||'Будинок';
  }
  const MARKER_PRESETS={classic:{size:36,border:3},large:{size:40,border:3},compact:{size:30,border:2},contrast:{size:36,border:4}};
  const MARKER_SIZES={small:30,medium:36,large:40},MARKER_SHAPES=['drop','pin','badge','contrast'];
  function iconFor(category,pickerMode=false,presetKey='classic',preferences=null){
    const meta=pickerMode?{icon:'◎',className:'picker'}:CATEGORY_META[category]||CATEGORY_META['Інше'];
    if(!pickerMode&&root.MTMapMarkerRenderer){const preference=root.MTMapMarkerRenderer.preference(preferences?.[category],presetKey),descriptor=root.MTMapMarkerRenderer.descriptor(category,preference,presetKey),src=root.MTMapMarkerRenderer.dataUrl(category,preference,presetKey,root.document),size=descriptor.width+4;return root.L.divIcon({className:'tools-leaflet-icon-shell',html:`<img class="tools-canonical-map-marker" src="${src}" alt="${meta.icon}">`,iconSize:[size,descriptor.height+4],iconAnchor:[Math.round(size/2),descriptor.height+2],tooltipAnchor:[0,-descriptor.height+8]});}
    const preference=preferences?.[category]||{},shape=MARKER_SHAPES.includes(preference.shape)?preference.shape:(presetKey==='contrast'?'contrast':'drop');
    const markerSize=MARKER_SIZES[preference.size]||null,preset=pickerMode?{size:40,border:3}:markerSize?{size:markerSize,border:shape==='contrast'?4:3}:MARKER_PRESETS[presetKey]||MARKER_PRESETS.classic,size=preset.size+4,anchor=Math.round(size/2);
    return root.L.divIcon({
      className:'tools-leaflet-icon-shell',
      html:`<span class="tools-leaflet-pin ${meta.className} marker-${presetKey} shape-${shape}" style="--mt-pin-size:${preset.size}px;--mt-pin-border:${preset.border}px"><span>${meta.icon}</span></span>`,
      iconSize:[size,size],iconAnchor:[anchor,size-2],tooltipAnchor:[0,-size+8]
    });
  }
  function setStatus(statusNode,message=''){
    if(!statusNode)return;
    statusNode.textContent=message;
    statusNode.classList.toggle('hidden',!message);
  }
  function addOnlineBaseLayer(targetMap,statusNode){
    let failed=false;
    const layer=root.L.tileLayer(TILE_URL,{
      maxZoom:19,
      attribution:'&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors',
      crossOrigin:true,
      referrerPolicy:'strict-origin-when-cross-origin'
    });
    layer.on('tileerror',()=>{
      if(failed)return;
      failed=true;
      setStatus(statusNode,'Онлайн-підкладка недоступна. Збережені точки залишаються на місці.');
    });
    layer.on('tileload',()=>{
      failed=false;
      setStatus(statusNode,'');
    });
    layer.addTo(targetMap);
    layer._mtKind='online';
    return layer;
  }
  function setLayerButtons(state,kind){
    state?.controlNode?.querySelectorAll('[data-mt-base-layer]').forEach(button=>{
      const active=button.dataset.mtBaseLayer===kind;
      button.classList.toggle('active',active);button.setAttribute('aria-pressed',String(active));
    });
  }
  function removeMapTilerLogo(state){if(state?.logoControl){state.logoControl.remove();state.logoControl=null;}}
  function addMapTilerLogo(targetMap,state){
    removeMapTilerLogo(state);
    const control=root.L.control({position:'bottomleft'});
    control.onAdd=()=>{const wrap=root.L.DomUtil.create('div','maptiler-logo-control');wrap.innerHTML=`<a href="https://www.maptiler.com" target="_blank" rel="noopener"><img src="${MAPTILER_LOGO_URL}" alt="MapTiler"></a>`;root.L.DomEvent.disableClickPropagation(wrap);return wrap;};
    control.addTo(targetMap);state.logoControl=control;
  }
  function removeCurrentBase(targetMap,state){
    if(state?.layer&&targetMap.hasLayer(state.layer))targetMap.removeLayer(state.layer);
    state?.coverageCleanup?.();state.coverageCleanup=null;removeMapTilerLogo(state);
  }
  function addSatelliteBaseLayer(targetMap,statusNode,state){
    const key=root.MTMapTilerLocal?.getKey?.();
    if(!key||root.navigator?.onLine===false)return null;
    let failed=false;
    const layer=root.L.tileLayer(`${MAPTILER_TILE_URL}?key=${encodeURIComponent(key)}`,{
      tileSize:512,zoomOffset:-1,minZoom:1,maxZoom:22,crossOrigin:true,referrerPolicy:'strict-origin-when-cross-origin',
      attribution:'&copy; <a href="https://www.maptiler.com/copyright/" target="_blank" rel="noopener">MapTiler</a> &copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>'
    });
    layer.on('tileerror',()=>{
      if(failed||baseStates.get(targetMap)?.layer!==layer)return;failed=true;
      root.MTMapTilerLocal?.saveLayer?.('map');
      switchBaseLayer(targetMap,'map',statusNode,{remember:false,message:'Супутниковий шар недоступний: перевірте ключ або квоту. Відкрито звичайну карту.'});
    });
    layer.on('tileload',()=>{if(!failed)setStatus(statusNode,'');});
    layer.addTo(targetMap);state.kind='satellite';state.layer=layer;addMapTilerLogo(targetMap,state);return layer;
  }
  function setOfflineEmptyState(node,visible){
    if(node)node.classList.toggle('hidden',!visible);
  }
  async function addOfflineBaseLayer(targetMap,statusNode,emptyStateNode){
    const pm=await loadPmtiles();
    if(!pm?.PMTiles||!pm?.FileSource)throw new Error('PMTILES_LIBRARY_UNAVAILABLE');
    const stored=await root.MTOfflineMap?.archive?.();
    if(!stored){setStatus(statusNode,'Для цієї області офлайн-карта ще не завантажена. Маркери доступні без підкладки.');setOfflineEmptyState(emptyStateNode,true);return null;}
    const header=stored.info.header||{};
    if(Number(header.tileType)===1){
      setStatus(statusNode,'Векторна офлайн-карта потребує MapLibre/WebGL2. Резервний Leaflet показує лише маркери.');
      setOfflineEmptyState(emptyStateNode,false);
      return null;
    }
    if(![2,3,4,5].includes(Number(header.tileType))||typeof pm.leafletRasterLayer!=='function')throw new Error('UNSUPPORTED_OFFLINE_RASTER');
    const bounds=root.L.latLngBounds([[header.minLat,header.minLon],[header.maxLat,header.maxLon]]);
    const layer=pm.leafletRasterLayer(stored.archive,{
      minZoom:header.minZoom,maxNativeZoom:header.maxZoom,maxZoom:19,bounds,
      attribution:'&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors'
    });
    const updateCoverage=()=>{const covered=bounds.contains(targetMap.getCenter());setStatus(statusNode,covered?'':'Для цієї області офлайн-карта ще не завантажена. Маркери не видалено.');setOfflineEmptyState(emptyStateNode,!covered);};
    targetMap.on('moveend',updateCoverage);
    layer.on('tileerror',()=>setStatus(statusNode,'Не вдалося прочитати плитку офлайн-карти. Маркери не змінено.'));
    layer.addTo(targetMap);layer._mtKind='offline';layer._mtCoverageUpdate=updateCoverage;
    updateCoverage();
    return layer;
  }
  async function addBaseLayer(targetMap,statusNode,requestedMode,emptyStateNode){
    const mode=requestedMode||root.MTOfflineMap?.getMode?.()||'auto';
    const state=baseStates.get(targetMap)||{layer:null,kind:'map',statusNode,emptyStateNode,mode};baseStates.set(targetMap,state);
    if(mode==='online'||(mode==='auto'&&root.navigator?.onLine!==false)){
      setOfflineEmptyState(emptyStateNode,false);
      const preferred=root.MTMapTilerLocal?.getLayer?.()||'map';
      if(preferred==='satellite'&&root.MTMapTilerLocal?.hasKey?.())return addSatelliteBaseLayer(targetMap,statusNode,state);
      state.kind='map';state.layer=addOnlineBaseLayer(targetMap,statusNode);return state.layer;
    }
    state.kind='offline';state.layer=await addOfflineBaseLayer(targetMap,statusNode,emptyStateNode);return state.layer;
  }
  function switchBaseLayer(targetMap,kind,statusNode,options={}){
    if(root.MTToolsMapLibreAdapter?.isMounted?.()&&targetMap===root.MTToolsMapLibreAdapter.getMap())return root.MTToolsMapLibreAdapter.switchBaseLayer(kind,statusNode,options);
    const state=baseStates.get(targetMap)||{layer:null,kind:'map',statusNode,emptyStateNode:null,mode:'auto'};baseStates.set(targetMap,state);
    if(kind==='satellite'){
      if(root.navigator?.onLine===false){setStatus(statusNode,'Супутникова карта доступна лише онлайн. Поточна підкладка не змінена.');return false;}
      if(!root.MTMapTilerLocal?.hasKey?.()){setStatus(statusNode,'Для супутникової карти додайте власний MapTiler API key у Налаштуваннях.');return false;}
    }
    removeCurrentBase(targetMap,state);
    if(kind==='satellite')addSatelliteBaseLayer(targetMap,statusNode,state);
    else{state.kind='map';state.layer=addOnlineBaseLayer(targetMap,statusNode);}
    if(targetMap===map)tileLayer=state.layer;
    if(picker?.map===targetMap)picker.tileLayer=state.layer;
    if(options.remember!==false)root.MTMapTilerLocal?.saveLayer?.(kind);
    setLayerButtons(state,state.kind);setOfflineEmptyState(state.emptyStateNode,false);
    if(options.message)setStatus(statusNode,options.message);
    return true;
  }
  function addLayerSwitcher(targetMap,statusNode){
    const state=baseStates.get(targetMap);if(!state)return null;
    const control=root.L.control({position:'topright'});
    control.onAdd=()=>{
      const wrap=root.L.DomUtil.create('div','tools-map-layer-switcher');
      wrap.innerHTML='<button type="button" data-mt-base-layer="map" aria-pressed="false">🗺️ Карта</button><button type="button" data-mt-base-layer="satellite" aria-pressed="false">🛰️ Супутник</button>';
      root.L.DomEvent.disableClickPropagation(wrap);root.L.DomEvent.disableScrollPropagation(wrap);
      wrap.addEventListener('click',event=>{const button=event.target.closest('[data-mt-base-layer]');if(button)switchBaseLayer(targetMap,button.dataset.mtBaseLayer,statusNode);});
      state.controlNode=wrap;setLayerButtons(state,state.kind);return wrap;
    };
    control.addTo(targetMap);state.control=control;return control;
  }
  function captureView(){
    if(root.MTToolsMapLibreAdapter?.isMounted?.())return root.MTToolsMapLibreAdapter.captureView();
    if(!map)return savedView;
    const center=map.getCenter();
    savedView={lat:center.lat,lng:center.lng,zoom:map.getZoom()};
    return savedView;
  }
  function destroyMap(){
    ruler?.destroy();ruler=null;boundsSelecting=false;
    if(root.MTToolsMapLibreAdapter?.isMounted?.()){
      const view=root.MTToolsMapLibreAdapter.captureView();
      if(view)savedView={lat:view.lat,lng:view.lng,zoom:view.zoom};
      root.MTToolsMapLibreAdapter.destroy();
    }
    if(!map)return;
    captureView();
    cancelPointPlacement();
    unbindLongPress?.();unbindLongPress=null;
    baseStates.delete(map);map.remove();map=null;tileLayer=null;groups=new Map();userLayer=null;selectionLayer=null;
  }
  function currentCenter(){if(root.MTToolsMapLibreAdapter?.isMounted?.())return root.MTToolsMapLibreAdapter.currentCenter();if(!map)return null;const point=map.getCenter();return{lat:point.lat,lng:point.lng};}
  function showUserLocation(point,accuracy){
    const valid=validPoint(point);if(!valid)return false;
    if(root.MTToolsMapLibreAdapter?.isMounted?.())return root.MTToolsMapLibreAdapter.showUserLocation(valid,accuracy);
    if(!map)return false;
    if(userLayer)userLayer.remove();
    userLayer=root.L.layerGroup().addTo(map);
    root.L.circle([valid.lat,valid.lng],{radius:Math.max(1,Number(accuracy)||1),color:'#2a8cff',fillColor:'#2a8cff',fillOpacity:.12,weight:2}).addTo(userLayer);
    root.L.marker([valid.lat,valid.lng],{icon:iconFor('gps',false,'classic',settings?.mapMarkerPreferences),title:'Моє місце'}).bindTooltip(`Моє місце${accuracy?` · точність ≈ ${Math.round(accuracy)} м`:''}`).addTo(userLayer);
    map.setView([valid.lat,valid.lng],Math.max(map.getZoom(),16));return true;
  }
  function cancelPointPlacement(){
    if(root.MTToolsMapLibreAdapter?.isMounted?.())root.MTToolsMapLibreAdapter.cancelPointPlacement();
    if(!placement)return;
    if(map&&placement.clickHandler)map.off('click',placement.clickHandler);
    placement.layer?.remove();
    placement=null;
  }
  function startPointPlacement(options={}){
    if(root.MTToolsMapLibreAdapter?.isMounted?.())return root.MTToolsMapLibreAdapter.startPointPlacement(options);
    if(!map)return null;
    ruler?.exit();
    cancelPointPlacement();
    const layer=root.L.layerGroup().addTo(map);
    let marker=null,onChange=null,opened=false;
    const controller={
      getPoint(){if(!marker)return null;const value=marker.getLatLng();return{lat:value.lat,lng:value.lng};},
      onChange(callback){onChange=typeof callback==='function'?callback:null;},
      cancel:cancelPointPlacement
    };
    const setPoint=value=>{
      const point=validPoint(value);if(!point)return null;
      if(!marker){
        marker=root.L.marker([point.lat,point.lng],{icon:iconFor(null,true),draggable:true,title:'Новий об’єкт'}).addTo(layer);
        marker.on('dragend',()=>onChange?.(controller.getPoint()));
      }else marker.setLatLng([point.lat,point.lng]);
      if(!opened){
        opened=true;map.off('click',clickHandler);map.panTo([point.lat,point.lng],{animate:false});
        map.getContainer()?.scrollIntoView({block:'start'});
        options.onPlace?.(controller.getPoint(),controller);
      }
      return controller.getPoint();
    };
    const clickHandler=event=>setPoint(event.latlng);
    placement={layer,clickHandler,controller};
    if(options.initial)setPoint(options.initial);else map.on('click',clickHandler);
    return controller;
  }
  function focusPoint(point,zoom=17){
    const valid=validPoint(point);if(!valid)return false;
    if(root.MTToolsMapLibreAdapter?.isMounted?.())return root.MTToolsMapLibreAdapter.focusPoint(valid,zoom);
    savedView={lat:valid.lat,lng:valid.lng,zoom};
    if(map)map.setView([valid.lat,valid.lng],zoom);
    return true;
  }
  function selectBounds(onDone){
    if(root.MTToolsMapLibreAdapter?.isMounted?.())return root.MTToolsMapLibreAdapter.selectBounds(onDone);
    if(!map)return false;
    ruler?.exit();boundsSelecting=true;
    if(selectionLayer){selectionLayer.remove();selectionLayer=null;}
    let first=null;
    const click=event=>{
      if(!first){first=event.latlng;selectionLayer=root.L.circleMarker(first,{radius:6,color:'#ff9f1a'}).addTo(map);return;}
      selectionLayer.remove();const bounds=root.L.latLngBounds(first,event.latlng);selectionLayer=root.L.rectangle(bounds,{color:'#ff9f1a',weight:2,fillOpacity:.12}).addTo(map);map.off('click',click);
      boundsSelecting=false;onDone?.({minLat:bounds.getSouth(),minLng:bounds.getWest(),maxLat:bounds.getNorth(),maxLng:bounds.getEast()});
    };
    map.on('click',click);return true;
  }
  function drawBounds(value){
    if(root.MTToolsMapLibreAdapter?.isMounted?.())return root.MTToolsMapLibreAdapter.drawBounds(value);
    if(!map||!value)return false;const south=Number(value.minLat),west=Number(value.minLng),north=Number(value.maxLat),east=Number(value.maxLng);if(![south,west,north,east].every(Number.isFinite))return false;
    if(selectionLayer)selectionLayer.remove();const bounds=root.L.latLngBounds([[south,west],[north,east]]);selectionLayer=root.L.rectangle(bounds,{color:'#ff9f1a',weight:2,fillOpacity:.12}).addTo(map);map.fitBounds(bounds,{padding:[18,18],maxZoom:15});return true;
  }
  function setFilterButtons(filterRoot){
    if(!filterRoot)return;
    const allSelected=selected.size===categories.length;
    filterRoot.querySelectorAll('[data-map-filter]').forEach(button=>{
      const key=button.dataset.mapFilter;
      const active=key==='all'?allSelected:key==='none'?selected.size===0:selected.has(key);
      button.classList.toggle('active',active);
      button.setAttribute('aria-pressed',String(active));
    });
  }
  function applyFilters(filterRoot){
    if(!map)return;
    groups.forEach((group,key)=>{
      if(selected.has(key)){if(!map.hasLayer(group))group.addTo(map);}
      else if(map.hasLayer(group))map.removeLayer(group);
    });
    setFilterButtons(filterRoot);
  }
  function bindFilters(filterRoot){
    if(!filterRoot)return;
    filterRoot.onclick=event=>{
      const button=event.target.closest('[data-map-filter]');
      if(!button)return;
      const key=button.dataset.mapFilter;
      if(key==='all'){
        selected.clear();categories.forEach(category=>selected.add(category));
      }else if(key==='none'){
        selected.clear();
      }else if(selected.has(key))selected.delete(key);
      else selected.add(key);
      applyFilters(filterRoot);
    };
    setFilterButtons(filterRoot);
  }
  function mount(container,objects=[],options={}){
    if(!container)return null;
    destroyMap();
    const statusNode=options.statusNode||null;
    if(categories.includes(options.initialView?.focusCategory))selected.add(options.initialView.focusCategory);
    if(requestedEngine(options)==='maplibre'){
      if(root.MTToolsMapLibreAdapter?.mount){
        const mounted=root.MTToolsMapLibreAdapter.mount(container,objects,{...options,selectedCategories:selected});
        if(mounted)return mounted;
      }else{
        if(statusNode){statusNode.textContent='Завантаження карти…';statusNode.classList.remove('hidden');}
        loadMapLibreAdapter().then(()=>{if(container.isConnected)mount(container,objects,options);}).catch(()=>{
          // A failed/unavailable WebGL path is exactly when Leaflet is needed.
          loadLeaflet().then(()=>{if(container.isConnected)mount(container,objects,{...options,engine:'leaflet'});}).catch(()=>{if(statusNode){statusNode.textContent='Модуль карти не завантажився. Дані об’єктів не змінено.';statusNode.classList.remove('hidden');}});
        });
        return null;
      }
    }
    if(!hasLeaflet()){
      if(statusNode){statusNode.textContent='Завантаження резервної карти…';statusNode.classList.remove('hidden');}
      loadLeaflet().then(()=>{if(container.isConnected)mount(container,objects,{...options,engine:'leaflet'});}).catch(()=>{if(statusNode){statusNode.textContent='Модуль карти не завантажився. Дані об’єктів не змінено.';statusNode.classList.remove('hidden');}});
      return null;
    }
    map=root.L.map(container,{zoomControl:true,tap:true,worldCopyJump:true});
    ruler=root.MTMapRuler?.attach(map,'leaflet',root,{canActivate:()=>!placement&&!boundsSelecting});
    const mountedMap=map;
    addBaseLayer(mountedMap,statusNode,options.baseMode,options.emptyStateNode||null).then(layer=>{
      if(map===mountedMap){tileLayer=layer;addLayerSwitcher(mountedMap,statusNode);}
      else if(layer){layer.remove();}
    }).catch(error=>{if(map===mountedMap){root.MTSafeError?.reportError?.(error,{scope:'leaflet-offline-base'});setStatus(statusNode,'Офлайн-підкладку не вдалося відкрити. Маркери не змінено.');}});
    categories.forEach(category=>groups.set(category,root.L.layerGroup()));
    const bounds=[];
    objects.forEach(item=>{
      const point=validPoint(item);if(!point)return;
      const category=categoryFor(item),marker=root.L.marker([point.lat,point.lng],{icon:iconFor(category,false,options.markerPreset,options.markerPreferences),keyboard:true,title:markerLabel(item)});
      marker.bindTooltip(markerLabel(item),{direction:'top',offset:[0,-25]});
      marker.on('click',()=>{if(ruler?.isActive())ruler.add(point);else options.onSelect?.(item);});
      marker.addTo(groups.get(category));
      bounds.push([point.lat,point.lng]);
    });
    bindFilters(options.filterRoot);
    applyFilters(options.filterRoot);
    if(options.initialView)map.setView([options.initialView.lat,options.initialView.lng],options.initialView.zoom||17);
    else if(savedView)map.setView([savedView.lat,savedView.lng],savedView.zoom);
    else if(bounds.length===1)map.setView(bounds[0],16);
    else if(bounds.length>1)map.fitBounds(bounds,{padding:[24,24],maxZoom:17});
    else map.setView(DEFAULT_CENTER,6);
    map.on('moveend zoomend',captureView);
    map.on('contextmenu',event=>{if(!ruler?.isActive())options.onAddHere?.({lat:event.latlng.lat,lng:event.latlng.lng});});
    // Довге натискання = той самий сценарій, що й «＋» → клік по карті.
    if(typeof options.onAddHere==='function'){
      unbindLongPress?.();
      const container=map.getContainer();
      unbindLongPress=bindMapLongPress(container,(clientX,clientY)=>{
        if(placement||ruler?.isActive())return; // measurement must not create a real object
        const rect=container.getBoundingClientRect();
        const point=map.containerPointToLatLng([clientX-rect.left,clientY-rect.top]);
        options.onAddHere({lat:point.lat,lng:point.lng});
      },{ignore:()=>!!placement||ruler?.isActive()});
    }
    setTimeout(()=>map?.invalidateSize(),0);
    return map;
  }
  // Чи активне зараз розміщення точки — потрібно, щоб оновлення PWA не
  // перезавантажило застосунок посеред роботи з картою.
  function isPointPlacementActive(){
    if(root.MTToolsMapLibreAdapter?.isMounted?.())return root.MTToolsMapLibreAdapter.isPointPlacementActive?.()===true;
    return !!placement;
  }
  function invalidateSize(){
    if(root.MTToolsMapLibreAdapter?.isMounted?.())return root.MTToolsMapLibreAdapter.resize();
    if(!map)return false;
    requestAnimationFrame(()=>map?.invalidateSize());
    return true;
  }
  function destroyPicker(){
    if(root.MTToolsMapLibreAdapter?.isPickerMounted?.())root.MTToolsMapLibreAdapter.destroyPicker();
    if(!picker)return;
    picker.observer?.disconnect();
    baseStates.delete(picker.map);picker.map.remove();
    picker=null;
  }
  function mountPicker(container,options={}){
    destroyPicker();
    if(!container)return null;
    const deferredPicker=()=>{
      let active=null,cancelled=false;
      const pending={
        getPoint:()=>active?.getPoint?.()||null,
        setPoint:value=>active?.setPoint?.(value)||null,
        hasChanged:()=>active?.hasChanged?.()===true,
        invalidateSize:()=>active?.invalidateSize?.()||false,
        destroy:()=>{cancelled=true;active?.destroy?.();}
      };
      const retry=()=>{if(!cancelled&&container.isConnected)active=mountPicker(container,options);};
      const statusNode=options.statusNode||null;
      if(statusNode){statusNode.textContent='Завантаження карти…';statusNode.classList.remove('hidden');}
      (requestedEngine(options)==='maplibre'?loadMapLibreAdapter():loadLeaflet())
        .then(retry)
        .catch(()=>loadLeaflet().then(()=>{if(!cancelled&&container.isConnected)active=mountPicker(container,{...options,engine:'leaflet'});}).catch(()=>{if(statusNode){statusNode.textContent='Модуль карти не завантажився. Координати можна вказати вручну.';statusNode.classList.remove('hidden');}}));
      return pending;
    };
    if(requestedEngine(options)==='maplibre'){
      if(root.MTToolsMapLibreAdapter?.mountPicker){const mounted=root.MTToolsMapLibreAdapter.mountPicker(container,options);if(mounted)return mounted;}
      else return deferredPicker();
    }
    if(!hasLeaflet())return deferredPicker();
    const initial=validPoint(options.initial);
    const pickerMap=root.L.map(container,{zoomControl:true,tap:true}).setView(initial?[initial.lat,initial.lng]:DEFAULT_CENTER,initial?17:6);
    let pickerTile=null;
    let marker=null;
    let changed=false;
    function setPoint(value,center=true,notify=true){
      const point=validPoint(value);if(!point)return null;
      if(!marker){
        marker=root.L.marker([point.lat,point.lng],{icon:iconFor(null,true),draggable:true,title:'Обрана точка'}).addTo(pickerMap);
        marker.on('dragend',()=>{changed=true;options.onChange?.(getPoint());});
      }else marker.setLatLng([point.lat,point.lng]);
      if(center)pickerMap.setView([point.lat,point.lng],Math.max(pickerMap.getZoom(),17));
      if(notify){changed=true;options.onChange?.(point);}
      return point;
    }
    function getPoint(){if(!marker)return null;const point=marker.getLatLng();return{lat:point.lat,lng:point.lng};}
    pickerMap.on('click',event=>setPoint(event.latlng,false));
    if(initial)setPoint(initial,false,false);
    const observer=new MutationObserver(()=>{if(!container.isConnected)destroyPicker();});
    observer.observe(document.body,{childList:true,subtree:true});
    picker={map:pickerMap,tileLayer:pickerTile,observer,getPoint,setPoint,hasChanged:()=>changed,invalidateSize:()=>pickerMap.invalidateSize(),destroy:destroyPicker};
    const mountedPicker=picker;
    addBaseLayer(pickerMap,options.statusNode||null,options.baseMode,null).then(layer=>{
      if(picker===mountedPicker){picker.tileLayer=layer;addLayerSwitcher(pickerMap,options.statusNode||null);}
      else if(layer){layer.remove();}
    }).catch(()=>setStatus(options.statusNode||null,'Підкладку не вдалося відкрити. Точку можна вказати за координатами.'));
    requestAnimationFrame(()=>requestAnimationFrame(()=>pickerMap.invalidateSize()));
    return picker;
  }
  function handleConnectivityChange(){return root.MTToolsMapLibreAdapter?.isMounted?.()?root.MTToolsMapLibreAdapter.handleConnectivityChange?.()||false:false;}
  root.MTToolsMapRulerController=()=>root.MTToolsMapLibreAdapter?.isMounted?.()?root.MTToolsMapLibreAdapter.getRuler?.():ruler;
  root.addEventListener?.('online',()=>{tileLayer?.redraw();picker?.tileLayer?.redraw();});
  root.MTToolsMap={TILE_URL,MAPTILER_TILE_URL,CATEGORY_META,mount,invalidateSize,captureView,currentCenter,showUserLocation,startPointPlacement,cancelPointPlacement,isPointPlacementActive,focusPoint,selectBounds,drawBounds,destroyMap,mountPicker,destroyPicker,addBaseLayer,switchBaseLayer,handleConnectivityChange,bindMapLongPress};
})(typeof window!=='undefined'?window:globalThis);

;
// js/sync-contract.js
/* Canonical HMAC contract shared by the ticket/shift sync transport.
   This module IS wired into the production client: index.html loads it before
   js/sync-transport.js, which signs every mutation envelope with it. It must stay
   byte-compatible with the server copy in Code.gs (prefix MT-SYNC-HMAC-V3);
   parity is checked by tests/gas-contract.test.js and tests/secrets-static.test.js. */
(function(root, factory){
  var api = factory();
  if(typeof module === 'object' && module.exports) module.exports = api;
  else root.MasterTrackerSyncContract = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function(){
  'use strict';

  var VERSION = 3;
  var PREFIX = 'MT-SYNC-HMAC-V3';

  function utf8Bytes(value){
    return new TextEncoder().encode(String(value == null ? '' : value));
  }

  function field(value){
    value = String(value == null ? '' : value);
    return utf8Bytes(value).length + ':' + value;
  }

  function canonical(request){
    return [
      PREFIX,
      field(String(Number(request.v))),
      field(String(request.method || '').toUpperCase()),
      field(String(request.action || '')),
      field(String(request.entity || '')),
      field(String(request.id || '')),
      field(String(request.ts || '')),
      field(String(request.nonce || '')),
      field(String(request.requestId || '')),
      field(String(request.body || ''))
    ].join('\n');
  }

  function base64Url(bytes){
    var binary = '';
    new Uint8Array(bytes).forEach(function(byte){ binary += String.fromCharCode(byte); });
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  }

  async function sign(request, secret){
    if(utf8Bytes(secret).length < 32) throw new Error('HMAC_SECRET_TOO_SHORT');
    var key = await crypto.subtle.importKey('raw', utf8Bytes(secret), {name:'HMAC', hash:'SHA-256'}, false, ['sign']);
    return base64Url(await crypto.subtle.sign('HMAC', key, utf8Bytes(canonical(request))));
  }

  return {VERSION:VERSION, PREFIX:PREFIX, utf8Bytes:utf8Bytes, field:field, canonical:canonical, sign:sign};
});

;
// js/sync-engine-core.js
(function(root, factory){
  const api = factory();
  if(typeof module === 'object' && module.exports) module.exports = api;
  else root.MTSyncEngineCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function(){
  'use strict';

  function copy(value){ return value == null ? value : JSON.parse(JSON.stringify(value)); }
  function key(entity, id){ return entity + ':' + String(id); }
  function isDelete(action){ return action === 'deleteTicket' || action === 'deleteShift'; }
  function requestId(random){ return 'mt.' + random().replace(/[^A-Za-z0-9_-]/g, '').slice(0, 80); }
  function nextAction(entity, hasCommittedCreate, deleting){
    if(deleting) return entity === 'ticket' ? 'deleteTicket' : 'deleteShift';
    if(!hasCommittedCreate) return entity === 'ticket' ? 'addTicket' : 'addShift';
    return entity === 'ticket' ? 'updateTicket' : 'updateShift';
  }
  function mutation(entity, id, action, revision, payload, random){
    const body = Object.assign({}, copy(payload || {}), {action, id:String(id), revision});
    return {entity, id:String(id), action, revision, requestId:requestId(random), body, attempted:false};
  }

  function enqueue(state, input, random){
    return enqueueBatch(state, [input], random);
  }
  // One isolated draft per transaction. If a job fails, the caller retains
  // the original state and no partial batch is persisted.
  function enqueueBatch(state, inputs, random){
    const draft = copy(state || {records:{}});
    draft.records = draft.records || {};
    for(const input of inputs) enqueueInto(draft, input, random);
    return draft;
  }
  function enqueueInto(state, input, random){
    const recordKey = key(input.entity, input.id);
    const current = state.records[recordKey] || {entity:input.entity, id:String(input.id), committedRevision:0, tombstone:false, head:null, tail:null};
    if(current.tombstone) throw new Error('TOMBSTONED');
    const deleting = !!input.delete;
    // An edit can replace an input rejection at the same revision.
    // The server still checks that revision if an earlier send was ambiguous.
    if(['INVALID_INPUT','TICKET_DETAILS_TOO_LONG'].includes(current.conflict?.code) && current.head){
      current.head.attempted=false;current.tail=null;current.conflict=null;
    }
    const pending = current.tail || current.head;
    if(pending && isDelete(pending.action)) return state;
    const revision = pending ? pending.revision + (current.head && current.tail ? 0 : 1) : current.committedRevision + 1;
    const hasCommittedCreate = current.committedRevision > 0 || !!(current.head && (current.head.action==='addTicket'||current.head.action==='addShift'));
    let next = mutation(input.entity, input.id, nextAction(input.entity, hasCommittedCreate, deleting), revision, input.payload, random);

    if(!current.head) current.head = next;
    else if(!current.head.attempted){
      next.revision = current.head.revision;
      if(isDelete(next.action) && current.committedRevision===0 && (current.head.action==='addTicket'||current.head.action==='addShift')){
        current.head = null; current.tail = null; current.tombstone = true;
      } else {
        if(current.head.action==='addTicket'||current.head.action==='addShift'){
          next.action=current.head.action; next.body.action=current.head.action;
        }
        current.head = next;
      }
    } else {
      next.revision = current.head.revision + 1;
      if(current.tail && isDelete(current.tail.action)) return state;
      current.tail = next;
    }
    state.records[recordKey] = current;
    return state;
  }

  // Journal states are immutable. Only the selected record may be edited;
  // payloads returned to transport are still independent deep copies.
  function editRecord(state,entity,id){
    const k=key(entity,id),records={...state.records};
    if(records[k])records[k]=copy(records[k]);
    return {...state,records};
  }
  function markAttempted(state, entity, id){
    state = editRecord(state,entity,id); const record = state.records[key(entity,id)];
    if(record && record.head) record.head.attempted = true;
    return state;
  }
  function acknowledge(state, entity, id, revision){
    state = editRecord(state,entity,id); const record = state.records[key(entity,id)];
    if(!record || !record.head || record.head.revision !== revision) return state;
    record.committedRevision = revision;
    record.conflict = null;
    if(isDelete(record.head.action)) record.tombstone = true;
    record.head = record.tail; record.tail = null;
    return state;
  }
  function reconcile(state, entity, id, server){
    state = copy(state); const record = state.records[key(entity,id)];
    if(!record) return state;
    if(server.tombstone){ record.tombstone = true; record.committedRevision = server.revision; record.head = null; record.tail = null; record.conflict = null; return state; }
    while(state.records[key(entity,id)] && state.records[key(entity,id)].head && state.records[key(entity,id)].head.revision <= server.revision) {
      state = acknowledge(state, entity, id, state.records[key(entity,id)].head.revision);
    }
    return state;
  }
  function markConflict(state, entity, id, server, code){
    state = copy(state); const record = state.records[key(entity,id)];
    if(!record || !record.head) return state;
    const reason=['INVALID_INPUT','TICKET_DETAILS_TOO_LONG'].includes(code)?code:'CONFLICT';
    record.conflict = {code:reason, requestId:record.head.requestId, server:copy(server||{})};
    return state;
  }
  function conflictFor(state, entity, id){
    const record = state && state.records && state.records[key(entity,id)];
    return record && record.conflict ? copy(record.conflict) : null;
  }
  function acceptServerConflict(state, entity, id, server){
    state = copy(state); const record = state.records[key(entity,id)];
    if(!record || !record.conflict) throw new Error('NO_CONFLICT');
    record.committedRevision = Number(server && server.revision) || 0;
    record.tombstone = !!(server && server.tombstone);
    record.head = null; record.tail = null; record.conflict = null;
    return state;
  }
  function keepLocalConflict(state, entity, id, server, payload, random){
    state = copy(state); const record = state.records[key(entity,id)];
    if(!record || !record.conflict) throw new Error('NO_CONFLICT');
    if(server && server.tombstone) throw new Error('TOMBSTONED');
    const serverRevision = Number(server && server.revision) || 0;
    const deleting = isDelete((record.tail || record.head).action);
    const action = nextAction(entity, serverRevision > 0, deleting);
    record.committedRevision = serverRevision;
    record.tombstone = false;
    record.head = mutation(entity, id, action, serverRevision + 1, payload, random);
    record.tail = null; record.conflict = null;
    return state;
  }
  function recoverUncommittedAddTicketGap(state, item, server, random){
    state = copy(state);
    if(!item || item.entity !== 'ticket' || item.action !== 'addTicket') return {recovered:false,state};
    if(!server || Number(server.revision) !== 0 || Number(server.rowIndex) !== -1 || server.tombstone !== false) return {recovered:false,state};
    const record = state.records && state.records[key('ticket', item.id)];
    if(!record || record.tombstone || record.tail || !record.head || record.head.requestId !== item.requestId) return {recovered:false,state};
    const originalGap = item.revision === 2 && record.committedRevision === 1 && record.head.action === 'addTicket' && record.head.revision === 2;
    const malformedRebase = item.revision === 1 && record.committedRevision === 0 && record.head.action === 'addTicket' && record.head.revision === 1 &&
      record.head.body && record.head.body.action === 'addTicket' && String(record.head.body.id) === String(item.id) && Number(record.head.body.revision) === 2;
    if(!originalGap && !malformedRebase) return {recovered:false,state};
    record.committedRevision = 0;
    record.head = mutation('ticket', item.id, 'addTicket', 1, item.body, random);
    return {recovered:true,state};
  }
  // Seeding the committed revision after a read-only restore. This writes only
  // the durable baseline (no pending head), so a later real edit continues at
  // committedRevision + 1 and the server accepts it without STALE. It never
  // clobbers an existing pending mutation or an unresolved conflict, and it
  // never regresses an already higher committed revision.
  // Baseline для одного або багатьох id за одну трансакцію: стан копіюється
  // один раз, тому масова вирівнювальна розмітка після restore не коштує O(N²).
  function seedBaselines(state, items){
    state = copy(state);
    (Array.isArray(items) ? items : []).forEach(item=>{
      if(!item || !item.entity || item.id === undefined || item.id === null) throw new Error('BAD_BASELINE_ITEM');
      const recordKey = key(item.entity, item.id);
      const current = state.records[recordKey];
      if(current && (current.head || current.tail)) throw new Error('PENDING_MUTATION');
      if(current && current.conflict) throw new Error('PENDING_CONFLICT');
      const revision = Number(item.revision) || 0;
      const existingRevision = current ? (Number(current.committedRevision) || 0) : 0;
      state.records[recordKey] = {
        entity:item.entity, id:String(item.id),
        committedRevision:Math.max(existingRevision, revision),
        tombstone:!!item.tombstone, head:null, tail:null, conflict:null
      };
    });
    return state;
  }
  function seedBaseline(state, entity, id, server){
    return seedBaselines(state, [{entity, id, revision:Number(server && server.revision) || 0, tombstone:!!(server && server.tombstone)}]);
  }
  function pending(state){
    return Object.keys((state && state.records) || {}).sort().map(k=>state.records[k]).filter(r=>r.head).map(r=>{
      const item=copy(r.head); if(r.conflict) item.conflict=copy(r.conflict); return item;
    });
  }
  function assertInvariants(state){
    Object.values((state && state.records) || {}).forEach(r=>{
      if(r.tail && !r.head) throw new Error('TAIL_WITHOUT_HEAD');
      if(r.tail && !r.head.attempted) throw new Error('TAIL_BEHIND_UNATTEMPTED_HEAD');
      if(r.tail && r.tail.revision !== r.head.revision + 1) throw new Error('REVISION_GAP');
      if(r.tombstone && (r.head || r.tail)) throw new Error('TOMBSTONE_HAS_PENDING');
      if(r.head && r.head.revision !== r.committedRevision + 1) throw new Error('HEAD_REVISION_GAP');
      if(r.conflict && (!r.head || r.conflict.requestId !== r.head.requestId)) throw new Error('INVALID_CONFLICT');
    });
    return true;
  }
  return {key, enqueue, enqueueBatch, markAttempted, acknowledge, reconcile, markConflict, conflictFor, acceptServerConflict, keepLocalConflict, recoverUncommittedAddTicketGap, seedBaseline, seedBaselines, pending, assertInvariants};
});

;
// js/sync-journal-storage.js
(function(root){
  'use strict';
  const DB_NAME='maisterTrackerSync'; const DB_VERSION=1; const STORE='journal'; const KEY='state-v1';
  function open(){
    return root.mtOpenDatabase(DB_NAME,DB_VERSION,db=>{
      if(!db.objectStoreNames.contains(STORE))db.createObjectStore(STORE);
    });
  }
  async function transaction(mode, operation){ const db=await open(); return new Promise((resolve,reject)=>{
    if(mode==='readwrite'&&root.MTSingleWriterLock?.warn?.()===false){db.close();reject(Error('READER'));return;}
    const tx=db.transaction(STORE,mode); const store=tx.objectStore(STORE); let result;
    try{ result=operation(store); }catch(error){tx.abort();db.close();reject(error);return;}
    tx.oncomplete=()=>{db.close();resolve(result);}; tx.onerror=()=>{db.close();reject(tx.error);}; tx.onabort=()=>{db.close();reject(tx.error||new Error('SYNC_JOURNAL_ABORTED'));};
  });}
  async function load(){ let request; await transaction('readonly',store=>{request=store.get(KEY);}); return request.result || {records:{}}; }
  // Private crash recovery data never enters the exported journal or transport.
  const RECOVERY='local-recovery-v1';
  async function migrateRecovery(){
    const db=await open();
    try{await root.MTSubscriberVault.migrate(db,STORE,RECOVERY,'recovery');}
    finally{db.close();}
  }
  async function recovery(){
    let request;
    await transaction('readonly',store=>{request=store.get(RECOVERY);});
    return root.MTSubscriberVault?root.MTSubscriberVault.reveal(request.result,'recovery'):request.result;
  }
  async function beginRestore(previous){
    const record={kind:'restore',previous};
    const saved=root.MTSubscriberVault?await root.MTSubscriberVault.seal(record,'recovery'):record;
    await transaction('readwrite',store=>store.add(saved,RECOVERY));
  }
  async function finishRecovery(id){
    await transaction('readwrite',store=>{
      const req=store.get(RECOVERY);
      req.onsuccess=()=>{if(req.result && req.result.id===id)store.delete(RECOVERY);};
    });
  }
  async function save(state,options){
    const intent=options?.intent&&root.MTSubscriberVault?await root.MTSubscriberVault.seal(options.intent,'recovery'):options?.intent;
    await transaction('readwrite',store=>{
      store.put(state,KEY);
      if(options?.commitRestore)store.delete(RECOVERY);
      else if(options?.intent)store.put(intent,RECOVERY);
    });
    return state;
  }
  // Separate from the backup journal. Store only dispatcher operation metadata.
  const REPORT_INTENTS='dispatcher-intents-v1';
  async function loadReportIntents(){
    const request=await transaction('readonly',store=>store.get(REPORT_INTENTS));
    return request.result||[];
  }
  async function changeReportIntent(intent,remove){
    let accepted=false;
    await transaction('readwrite',store=>{
      const request=store.get(REPORT_INTENTS);
      request.onsuccess=()=>{
        const rows=request.result||[];
        const current=rows.find(row=>row.id===intent.id);
        if(current && current.version>intent.version)return;
        if(!remove && !current && rows.length>=10000)return;
        if(remove && !current){accepted=true;return;}
        const next=rows.filter(row=>row.id!==intent.id);
        if(!remove)next.push(intent);
        store.put(next,REPORT_INTENTS);
        accepted=true;
      };
    });
    return accepted;
  }
  root.MTSyncJournalStorage={DB_NAME,DB_VERSION,STORE,KEY,load,save,recovery,migrateRecovery,beginRestore,finishRecovery,loadReportIntents,changeReportIntent};
})(typeof globalThis!=='undefined'?globalThis:this);

;
// js/sync-transport.js
(function(root, factory){
  const api = factory(root.MasterTrackerSyncContract || (typeof require === 'function' ? require('./sync-contract.js') : null));
  if(typeof module === 'object' && module.exports) module.exports = api;
  else root.MTSyncTransport = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function(contract){
  'use strict';
  function token(random){ return random().replace(/[^A-Za-z0-9_-]/g,'').slice(0,80); }
  async function signedEnvelope(mutation, secret, random, now){
    const envelope = {v:contract.VERSION, method:'POST', action:mutation.action, entity:mutation.entity,
      id:String(mutation.id), ts:String(now()), nonce:token(random), requestId:mutation.requestId,
      body:JSON.stringify(mutation.body)};
    envelope.sig = await contract.sign(envelope, secret); return envelope;
  }
  async function signedGetUrl(url, action, entity, id, secret, random, now){
    const envelope = {v:contract.VERSION, method:'GET', action, entity,
      id:String(id), ts:String(now()), nonce:token(random), requestId:'', body:''};
    envelope.sig = await contract.sign(envelope, secret);
    return url + (url.includes('?')?'&':'?') + new URLSearchParams(envelope).toString();
  }
  async function signedStateUrl(url, mutation, secret, random, now){
    return signedGetUrl(url,'getEntityState',mutation.entity,mutation.id,secret,random,now);
  }
  async function fetchTimed(fetchImpl, url, options, timeoutMs){
    const controller=new AbortController();
    let timer;
    const deadline=new Promise((_,reject)=>{
      timer=setTimeout(()=>{controller.abort();reject(new Error('SYNC_TIMEOUT'));},timeoutMs);
    });
    try{
      const response=await Promise.race([fetchImpl(url,{...options,signal:controller.signal}),deadline]);
      const retry=response.headers?.get?.('Retry-After');
      const until=retry?(/^\d+$/.test(retry)?Date.now()+Number(retry)*1000:Date.parse(retry)):0;
      if(!response.ok)return {ok:false,body:{code:[401,403].includes(response.status)?'AUTH_FAILED':'HTTP_'+response.status,retryAt:Number.isFinite(until)?until:0}};
      const body=await Promise.race([response.json(),deadline]);
      return {ok:response.ok,body};
    }finally{clearTimeout(timer);}
  }
  async function semanticFingerprint(mutation){
    const value=[mutation.entity,String(mutation.id),mutation.action,String(mutation.revision),JSON.stringify(mutation.body)].map(contract.field).join('\n');
    const digest=await crypto.subtle.digest('SHA-256',contract.utf8Bytes(value));
    return (function(bytes){let binary='';new Uint8Array(bytes).forEach(b=>binary+=String.fromCharCode(b));return btoa(binary).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/g,'');})(digest);
  }
  // Old offline journals contain serialized tickets. Never modify the journal
  // in place: a previous attempt may have reached Sheets before the upgrade.
  function outgoingMutation(mutation){
    if(mutation.entity!=='ticket') return mutation;
    const body={...mutation.body};
    delete body.login;
    delete body.masterNote;
    if(typeof body.backupNote==='string' && /^(?:Приватна примітка майстра|Логін|ПовніДаніJSON):/m.test(body.backupNote)){
      // A multiline private note may itself contain service-looking lines.
      const lines=body.backupNote.split(/\r\n?|\n/);
      body.backupNote=[lines[0].startsWith('Геолокація:') ? lines[0] : '',
        lines.at(-1)==='Пароль: @local-only' ? lines.at(-1) : ''].filter(Boolean).join('\n');
    }
    if(typeof body.fullDataJson==='string' && body.fullDataJson){
      const data=JSON.parse(body.fullDataJson);
      if(data && (Object.hasOwn(data,'masterNote') || Object.hasOwn(data,'login'))){
        delete data.masterNote;
        delete data.login;
        body.fullDataJson=JSON.stringify(data);
      }
    }
    return {...mutation,body};
  }
  function matchesState(m,s){
    return s?.revision===m.revision && s.tombstone===m.action.startsWith('delete') &&
      (s.entityType===undefined||s.entityType===m.entity) &&
      (s.entityId===undefined||String(s.entityId)===String(m.id)) &&
      (s.exists===undefined||s.exists===!s.tombstone);
  }
  function pause(body){return body?.code==='AUTH_FAILED'||body?.retryAt>Date.now()||body?.code==='HTTP_429';}
  function create(options){
    const fetchImpl=options.fetch, random=options.random, now=options.now || Date.now;
    async function verify(mutation){
      const delays=options.verifyDelays || [250,500,1000];
      const expectedFingerprint=await semanticFingerprint(mutation);
      for(const delay of delays){
        if(delay) await new Promise(resolve=>setTimeout(resolve,delay));
        try{
          const url=await signedStateUrl(options.url(mutation),mutation,options.secret(),random,now);
          const response=await fetchTimed(fetchImpl,url,{method:'GET',mode:'cors'},options.verifyTimeoutMs||1000);
          if(pause(response.body))return {ok:false,result:response.body};
          if(!response.ok||response.body?.status!=='ok')continue;
          const data=response.body; const state=data && data.state;
          const revision=Number(state?.revision);
          if(revision>=mutation.revision){
            if(matchesState(mutation,state) && state.fingerprint===expectedFingerprint)return {ok:true,state,confirmed:true};
            return {ok:false,result:{status:'error',code:'CONFLICT',state}};
          }
        }catch(_err){}
      }
      return {ok:false,result:{status:'error',code:'UNCONFIRMED'}};
    }
    // Сувора читана перевірка між спробами (втрачена відповідь): підтверджує
    // лише ТОЧНО цю мутацію — той самий revision І той самий семантичний
    // fingerprint. На відміну від verify() тут немає правила «revision >
    // очікуваного → ok»: чужа правка з іншим revision не підтверджується і
    // не відхиляється, рішення лишається звичайному POST-шляху
    // (STALE/CONFLICT/REVISION_GAP). Один GET без ретраїв — дешево для рушія,
    // який і так повторює flush.
    async function verifyStrict(mutation){
      try{
        const url=await signedStateUrl(options.url(mutation),mutation,options.secret(),random,now);
        const response=await fetchTimed(fetchImpl,url,{method:'GET',mode:'cors'},options.verifyTimeoutMs||1000);
        if(pause(response.body))return {status:'paused',error:response.body};
        if(!response.ok||response.body?.status!=='ok')return {status:'unknown'};
        const data=response.body; const state=data&&data.state;
        if(mutation.restoreCheck&&state&&Number.isSafeInteger(state.revision)&&state.revision===mutation.revision-1)return {status:'previous',state};
        if(!matchesState(mutation,state)) return {status:'unknown'};
        const expectedFingerprint=await semanticFingerprint(mutation);
        if(state.fingerprint===expectedFingerprint || state.fingerprint===await semanticFingerprint(outgoingMutation(mutation))) return {status:'applied',state};
        return {status:'conflict',state};
      }catch(_err){ return {status:'unknown'}; }
    }
    async function send(mutation){
      try{ mutation=outgoingMutation(mutation); }
      catch(_error){ return {ok:false,result:{status:'error',code:'INVALID_INPUT'}}; }
      // Code.gs stores the complete details JSON in a single Sheets cell.
      if(mutation.entity==='ticket' && typeof mutation.body.fullDataJson==='string' &&
        mutation.body.fullDataJson.length>50000){
        return {ok:false,result:{status:'error',code:'TICKET_DETAILS_TOO_LONG'}};
      }
      const envelope=await signedEnvelope(mutation,options.secret(),random,now);
      try{
        const response=await fetchTimed(fetchImpl,options.url(mutation),{method:'POST',mode:'cors',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify(envelope)},options.postTimeoutMs||5000);
        const result=response.body;
        if(response.ok && result.status==='ok'){
          const {state}=result;
          const confirmed=['APPLIED','IDEMPOTENT_SUCCESS'].includes(result.outcome) &&
            result.requestId===mutation.requestId && result.id===String(mutation.id) &&
            result.action===mutation.action && matchesState(mutation,state) &&
            state.fingerprint===await semanticFingerprint(mutation);
          if(!confirmed&&result.outcome!=='STALE')return {ok:false,confirmed:false,result:{code:'UNCONFIRMED'}};
          return {ok:true,state,result,confirmed};
        }
        return {ok:false,result};
      }catch(err){ return verify(mutation); }
    }
    async function get(action,entity,id,timeoutMs){
      try{
        const url=await signedGetUrl(options.url({entity,id}),action,entity,id,options.secret(),random,now);
        const response=await fetchTimed(fetchImpl,url,{method:'GET',mode:'cors'},timeoutMs||options.verifyTimeoutMs||4000);
        const result=response.body;
        return response.ok && result.status==='ok' ? {ok:true,result} : {ok:false,result};
      }catch(_err){return {ok:false,result:{status:'error',code:'NETWORK'}};}
    }
    // Повне читання таблиці (list) важче за точковий getEntityState: на базі
    // 1000+ записів Apps Script довше читає два аркуші й серіалізує JSON, тому
    // для нього окремий, довший таймаут. Решта GET-ів лишаються на 4 с.
    return {send,verify,verifyStrict,getEntityState:(entity,id)=>get('getEntityState',entity,id),getTicket:id=>get('getTicketById','ticket',id),listAll:()=>get('list','system','',options.listTimeoutMs||20000)};
  }
  return {create,signedEnvelope,signedGetUrl,signedStateUrl,semanticFingerprint};
});

;
// js/sync-engine-runtime.js
(function(root,factory){
  const api=factory(root);
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.MTSyncEngineRuntime=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(root){
  'use strict';
  function clone(v){return JSON.parse(JSON.stringify(v||[]));}
  function mapById(items){return new Map((items||[]).map(x=>[String(x.id),x]));}
  function uuid(){return crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;}
  function entityPayload(entity,item){return entity==='ticket' ? root.ticketToSyncPayload(item) : root.shiftToSyncPayload(item);}
  class Engine{
    constructor(options){this.core=options.core||root.MTSyncEngineCore;this.storage=options.storage||root.MTSyncJournalStorage;this.transport=options.transport;this.payload=options.payload||entityPayload;this.state={records:{}};this.write=Promise.resolve();this.loop=null;this.online=options.online;this.onChange=options.onChange||function(){};this.retryDelays=options.retryDelays||[2000,5000,15000,30000];this.retryStep=0;this.retryTimer=null;this.retryPolicy=typeof options.retryPolicy==='function'?options.retryPolicy:null;this.concurrency=Math.max(1,Math.min(6,Number(options.concurrency)||1));this.setTimer=options.setTimeout||((fn,delay)=>root.setTimeout(fn,delay));this.clearTimer=options.clearTimeout||(id=>root.clearTimeout(id));}
    async init(){this.recordOrder=null;this.state=await this.storage.load();this.core.assertInvariants(this.state);if(this.online())this.flush();return this;}
    persistTransition(change,options,preservesKeys=false){
      this.write=this.write.catch(()=>{}).then(async()=>{if(this.restoreBlocked&&!options?.commitRestore)throw Error('RESTORE_IN_PROGRESS');
        const next=change(this.state);this.core.assertInvariants(next);await this.storage.save(next,options);
        if(!preservesKeys)this.recordOrder=null;
        this.state=next;
        // A UI notification cannot roll back an already committed journal.
        try{this.onChange(this.pendingCount(),options?.confirmed ? Date.now() : undefined);}catch(error){root.MTSafeError?.reportError?.(error,{scope:'sync-notification'});}
        return this.state;});
      return this.write;
    }
    recordDiff(entity,before,after,intent,changedIds){const old=mapById(before),next=mapById(after),jobs=[];
      for(const [id,item] of next){
        const prior=old.get(id);
        // saveTickets already compared the complete JSON snapshots.
        if(prior && changedIds && !changedIds.has(id)) continue;
        const payload=this.payload(entity,item);
        if(!prior || JSON.stringify(this.payload(entity,prior))!==JSON.stringify(payload)) jobs.push({entity,id,payload});
      }
      for(const id of old.keys()) if(!next.has(id)) jobs.push({entity,id,payload:{},delete:true});
      if(!jobs.length)return this.write;
      return this.persistTransition(state=>this.core.enqueueBatch ? this.core.enqueueBatch(state,jobs,uuid) : jobs.reduce((s,job)=>this.core.enqueue(s,job,uuid),state),{intent}).then(()=>{if(this.online())this.flush();});
    }
    commitReceipt(item, state, confirmed){
      return this.persistTransition(s=>{
        const head=s.records[this.core.key(item.entity,item.id)]?.head;
        if(!confirmed||head?.requestId!==item.requestId||head.revision!==item.revision||
           state?.revision!==item.revision)throw Error('ACK_MISMATCH');
        return this.core.acknowledge(s,item.entity,item.id,item.revision);
      },{confirmed},true);
    }
    pendingCount(){
      let count=0;
      for(const record of Object.values(this.state.records)) if(record.head) count++;
      return count;
    }
    blockedCount(){
      let blocked=0;
      for(const record of Object.values(this.state.records)){
        if(record.head && record.conflict) blocked++;
      }
      return blocked;
    }
    conflictFor(entity,id){return this.core.conflictFor(this.state,entity,id);}
    acceptServerConflict(entity,id,server){return this.persistTransition(s=>this.core.acceptServerConflict(s,entity,id,server));}
    keepLocalConflict(entity,id,server,payload){return this.persistTransition(s=>this.core.keepLocalConflict(s,entity,id,server,payload,uuid)).then(()=>this.flush());}
    seedBaseline(entity,id,server){return this.persistTransition(s=>this.core.seedBaseline(s,entity,id,server));}
    seedBaselines(items){
      const list=Array.isArray(items)?items:[];
      if(!list.length)return Promise.resolve(this.state);
      if(typeof this.core.seedBaselines==='function')return this.persistTransition(s=>this.core.seedBaselines(s,list));
      return this.persistTransition(s=>list.reduce((next,item)=>this.core.seedBaseline(next,item.entity,item.id,{revision:Number(item&&item.revision)||0,tombstone:!!(item&&item.tombstone)}),s));
    }
    replaceState(state,expected,options){
      const snapshot=JSON.parse(JSON.stringify(state && typeof state==='object' ? state : {records:{}}));
      return this.persistTransition(current=>{
        // Compare inside the serialized write, after any already queued edits.
        if(expected && (current!==expected || this.loop)) throw new Error('SYNC_CHANGED');
        return snapshot;
      },options);
    }
    async resumeRestoredQueue(){
      if(this.state.restorePaused!==true)return false;
      await this.persistTransition(state=>{const next=clone(state);delete next.restorePaused;return next;});
      return true;
    }
    cancelRetryTimer(){if(this.retryTimer!==null){this.clearTimer(this.retryTimer);this.retryTimer=null;}}
    resetBackoff(){this.cancelRetryTimer();this.retryStep=0;this.unconfirmedRuns=0;}
    resetAuthorization(){return this.persistTransition(s=>({...s,authPaused:false}));}
    async pauseFor(error){
      const auth=error?.code==='AUTH_FAILED';
      const until=Number(error?.retryAt)||(error?.code==='HTTP_429'?Date.now()+60000:0);
      if(!auth&&!(until>Date.now()))return;
      await this.persistTransition(s=>({...s,authPaused:!!s.authPaused||auth,retryAt:Math.max(s.retryAt||0,until)}));
    }
    scheduleRetry(){
      if(this.state.authPaused||this.retryTimer!==null||!this.online()||!this.pendingCount())return;
      if(this.lastFailureCode==='UNCONFIRMED'){
        this.unconfirmedRuns=(this.unconfirmedRuns||0)+1;
        if(this.unconfirmedRuns>3)return;
      }
      const pending=this.core.pending(this.state);
      if(this.retryPolicy&&!this.retryPolicy(pending)){this.onChange(this.pendingCount());return;}
      const delay=Math.min(2147483647,Math.max((this.state.retryAt||0)-Date.now()+250,
        this.retryDelays[Math.min(this.retryStep,this.retryDelays.length-1)]));
      this.retryStep=Math.min(this.retryStep+1,this.retryDelays.length-1);
      this.retryTimer=this.setTimer(()=>{this.retryTimer=null;this.flush();},delay);
    }
    flush(){if(this.restoreBlocked||this.state.restorePaused===true)return Promise.resolve(false);if(this.loop)return this.loop;this.cancelRetryTimer();if(!this.online())return Promise.resolve(false);this.lastFailureCode=null;let failed=false;
      const maxParallel=this.concurrency;const failedEntities=new Set();const inFlight=new Map();
      const keyOf=item=>`${item.entity}:${item.id}`;
      const settleOne=async item=>{
        const key=keyOf(item);
        if(inFlight.has(key))return;
        await this.persistTransition(s=>this.core.markAttempted(s,item.entity,item.id),undefined,true);
        if(inFlight.has(key))return;
        // Втрачена відповідь: head уже attempted — минула спроба могла дійти
        // до сервера, але її відповідь не дійшла до клієнта (таймаут/обрив
        // після commit, затор LockService на GAS). Перед повторним POST —
        // дешева читана проба: GET не бере script lock на запис і пробиває
        // раніше, а сервер на повтор тієї самої мутації відповідає
        // ідемпотентно. Ack лише за точного збігу revision+fingerprint (це
        // саме наша мутація, не чужа правка); розбіжність за однакової
        // ревізії — конфлікт; «невідомо» — звичайний POST-шлях нижче.
        let verifiedPrevious=false;
        if((item.attempted||item.restoreCheck)&&typeof this.transport.verifyStrict==='function'){
          let probe=null;
          try{probe=await this.transport.verifyStrict(item);}catch(_probeError){probe=null;}
          if(probe?.status==='paused'){failed=true;failedEntities.add(key);await this.pauseFor(probe.error);return;}
          verifiedPrevious=probe?.status==='previous'&&probe.state?.revision===item.revision-1;
          if(probe&&probe.state&&probe.status==='applied'){
            await this.commitReceipt(item,probe.state,true);
            this.resetBackoff();
            return;
          }
          if(probe&&probe.state&&probe.status==='conflict'){
            await this.persistTransition(s=>this.core.markConflict(s,item.entity,item.id,probe.state));
            failedEntities.add(key);
            return;
          }
        }
        // Never replay restored work when a receipt could have been lost.
        if(item.restoreCheck&&!verifiedPrevious){
          this.lastFailureCode='RESTORE_REVIEW';failedEntities.add(key);return;
        }
        const request=this.transport.send(item);
        const tracked=(async()=>{
          let result;try{result=await request;}catch(sendError){result={ok:false,result:sendError&&sendError.code?sendError:{code:'NETWORK',message:String(sendError)}};}
          try{
            if(!result?.ok){
              const error=result?.result;
              if(error?.code==='DUPLICATE_ID'){
                await this.persistTransition(s=>this.core.markConflict(s,item.entity,item.id,null,error.code));
                failedEntities.add(key);return;
              }
              if(item.entity==='ticket' && ['INVALID_INPUT','TICKET_DETAILS_TOO_LONG'].includes(error?.code)){
                await this.persistTransition(s=>this.core.markConflict(s,item.entity,item.id,null,error.code));
                failedEntities.add(key);
                return;
              }
              if(error&&error.code==='CONFLICT'){await this.persistTransition(s=>this.core.markConflict(s,item.entity,item.id,error.state));failedEntities.add(key);return;}
              if(error&&error.code==='TOMBSTONED'){await this.persistTransition(s=>this.core.markConflict(s,item.entity,item.id,error.state));failedEntities.add(key);return;}
              if(error&&error.code==='REVISION_GAP'&&this.core.recoverUncommittedAddTicketGap){
                let recovered=false;
                await this.persistTransition(s=>{const repair=this.core.recoverUncommittedAddTicketGap(s,item,error.state,uuid);recovered=repair.recovered;return repair.state;});
                if(recovered)return;
              }
              if(error&&error.code==='REVISION_GAP'){await this.persistTransition(s=>this.core.markConflict(s,item.entity,item.id,error.state));failedEntities.add(key);return;}
              this.lastFailureCode=error?.code||'UNCONFIRMED';
              if(error?.retryAt||['AUTH_FAILED','HTTP_429'].includes(error?.code))await this.pauseFor(error);
              failed=true;failedEntities.add(key);return;
            }
            // Читабельний STALE: сервер уже тримає новішу ревізію, ніж baseline цієї
            // мутації (відновлення з бекапу без журналу, довго офлайн другий пристрій).
            // Сервер НІЧОГО не записав, тож підтвердити (ack) означало б мовчки
            // викинути локальну правку. Паркуємо як конфлікт із серверним станом —
            // той самий шлях, що й CONFLICT: без автоповтору, рішення за користувачем.
            const outcome=(result.result&&result.result.outcome)||result.outcome||'';
            if(outcome==='STALE'){
              const serverState=result.state||(result.result&&result.result.state)||{};
              await this.persistTransition(s=>this.core.markConflict(s,item.entity,item.id,serverState));failedEntities.add(key);return;
            }
            if(result.confirmed!==true||result.state?.revision!==item.revision){
              this.lastFailureCode='UNCONFIRMED';failed=true;failedEntities.add(key);return;
            }
            await this.commitReceipt(item,result.state,true);
            this.resetBackoff();
          }finally{inFlight.delete(key);}
        })();
        inFlight.set(key,tracked);
      };
      this.loop=(async()=>{await this.write;
        for(;;){
          if(this.state.authPaused||this.state.retryAt>Date.now()){failed=true;break;}
          if(inFlight.size<maxParallel&&this.online()){
            // Preserve pending() order but clone only the selected request.
            let head;
            // Attempts and receipts keep keys but can promote a tail.
            // Re-read every head in the current state, including earlier IDs.
            if(!this.recordOrder)this.recordOrder=Object.keys(this.state.records).sort();
            for(const id of this.recordOrder){
              const record=this.state.records[id];
              if(!record.head || record.conflict) continue;
              const key=keyOf(record.head);
              if(failedEntities.has(key) || inFlight.has(key)) continue;
              head=clone(record.head);
              break;
            }
            if(head){await settleOne(head);continue;}
          }
          if(!inFlight.size)break;
          await Promise.race(inFlight.values());
        }
        if(inFlight.size)await Promise.allSettled([...inFlight.values()]); // offline mid-flight: відповіді, вже відправлені, застосовуються
        return this.pendingCount()===0;})().finally(()=>{
          this.loop=null;
          if(failed){
            try{this.onChange(this.pendingCount());}catch(error){root.MTSafeError?.reportError?.(error,{scope:'sync-notification'});}
            this.scheduleRetry();
          }
        });return this.loop;
    }
  }
  return {Engine,clone,uuid};
});

;