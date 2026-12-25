/* Voice-to-draft only: no audio or transcript persistence, no auto-save or network parser. */
(function(root){
  'use strict';
  const labels={
    type:'Тип роботи',city:'Місто',street:'Вулиця',house:'Будинок',apartment:'Квартира',clientName:'Клієнт',phone:'Телефон',
    date:'Дата',time:'Час',signal:'Сигнал',macAddress:'MAC ONU',contractNumber:'Договір',payment:'Оплата',
    callFee:'Виїзд',tariff:'Тариф',note:'Примітка',masterNote:'Примітка майстра'
  };
  const aliases={
    type:['тип роботи','тип заявки','тип'],city:['населений пункт','місто','город','селище','посёлок'],
    street:['вулиця','улица','провулок','переулок','проспект'],house:['номер будинку','номер дома','будинок','дом','буд\\.'],
    apartment:['номер квартири','номер квартиры','квартира','квартиры','кв\\.'],clientName:['прізвище клієнта','фамилия клиента','це абонент','это клиент','ім[’\x27]я клієнта','ім[’\x27]я','имя','клієнт','клиент','абонент','прізвище ім[’\x27]я по батькові','фамилия имя отчество','піб','п\\.і\\.б\\.','фио'],
    phone:['номер телефону','номер телефона','мобільний телефон','мобильный телефон','телефон','тел\\.'],date:['дата'],time:['час','время'],
    signal:['рівень сигналу','уровень сигнала','сигнал'],macAddress:['мак ону','mac onu','мак адреса','мак адрес','mac адреса','mac адрес','мак','mac'],
    contractNumber:['номер договору','номер договора','договір','договор'],payment:['спосіб оплати','оплата'],
    callFee:['вартість виїзду','стоимость вызова','виїзд','выезд','виклик','вызов'],tariff:['тариф'],
    note:['коментар','комментарий','примітка','заметка'],masterNote:['примітка майстра','заметка мастера'],
    other:['сума','сумма','ітого','итого','обладнання','оборудование','матеріали','материалы','кабель'],
    private:['пароль','логін','логин','password','login']
  };
  const labelPattern=new RegExp('(^|[^\\p{L}\\p{N}])('+Object.values(aliases).flat().sort((a,b)=>b.length-a.length).join('|')+')(?![\\p{L}\\p{N}])','giu');
  const kindFor=label=>Object.keys(aliases).find(k=>aliases[k].some(a=>new RegExp('^(?:'+a+')$','iu').test(label)));
  const trim=v=>v.replace(/^[\s,:;]+|[\s,.;!?]+$/g,'').trim();
  const typeOf=v=>/^(?:підключення|подключение|підключив|подключил)(?:$|[\s,.;])/iu.test(v)?'Підключення':
    /^(?:ремонт|відремонтував|отремонтировал)(?:$|[\s,.;])/iu.test(v)?'Ремонт':
    /^(?:інше|другое)(?:$|[\s,.;])/iu.test(v)?'Інше':null;
  const money=v=>{const n=v.replace(/(?:\s*(?:грн|гривні|гривен|гривень|гривня|₴))$/iu,'').replace(/\s+/g,'').replace(',','.');return /^\d{1,7}(?:\.\d{1,2})?$/.test(n)?Number(n):null;};
  const digits={'нуль':'0','ноль':'0','один':'1','одна':'1','два':'2','дві':'2','две':'2','три':'3','чотири':'4','четыре':'4','п’ять':'5',"п'ять":'5','пять':'5','шість':'6','шесть':'6','сім':'7','семь':'7','вісім':'8','восемь':'8','дев’ять':'9',"дев'ять":'9','девять':'9'};
  function valueFor(k,v){
    if(k==='type')return typeOf(v);
    if(k==='phone'){
      const tokens=dirKey(v).replace(/[()+‐‑–—-]/g,' ').split(/\s+/).filter(Boolean);
      if(tokens[0]==='плюс')tokens.shift();
      const groups=[];
      for(let i=0;i<tokens.length;){
        if(/^\d+$/.test(tokens[i])){groups.push(tokens[i++]);continue;}
        const group=readSpokenCardinal(tokens,i);
        if(!group)return null;
        groups.push(String(group.value));i+=group.used;
      }
      const n=groups.join('');
      const local=/^(?:38)?(0\d{9})$/.exec(n)?.[1];
      return local?'('+local.slice(0,3)+')'+local.slice(3,6)+'-'+local.slice(6,8)+'-'+local.slice(8):null;
    }
    if(k==='macAddress'){
      const map={а:'A',в:'B',с:'C',е:'E',б:'B',ц:'C',д:'D',ф:'F',ей:'A',эй:'A',бі:'B',би:'B',сі:'C',си:'C',ді:'D',ди:'D',і:'E',и:'E',еф:'F',эф:'F'};
      const hex=v.toLowerCase().trim().split(/[\s:\-]+/).map(t=>map[t]??digits[t]??t.toUpperCase()).join('');
      const s=hex.replace(/[АВСЕ]/g,c=>({А:'A',В:'B',С:'C',Е:'E'})[c]);
      return /^[0-9A-F]{12}$/.test(s)?s:null;
    }
    if(k==='signal'){const s=v.replace(/^(?:мінус|минус)\s+/iu,'-').replace(/\s*(?:dbm|дбм|дб)$/iu,'').replace(',','.');return /^-\d{1,2}(?:\.\d{1,2})?$/.test(s)&&Number(s)>=-60?String(Number(s)):null;}
    if(k==='time'){const m=/^(\d{1,2})[:.\s](\d{2})$/.exec(v);return m&&+m[1]<24&&+m[2]<60?m[1].padStart(2,'0')+':'+m[2]:null;}
    if(k==='date'){
      const m=/^(\d{1,2})[./ -](\d{1,2})[./ -](20\d{2})$/.exec(v);
      if(!m)return null;
      const d=new Date(+m[3],+m[2]-1,+m[1]);
      return d.getMonth()===+m[2]-1&&d.getDate()===+m[1]?m[1].padStart(2,'0')+'.'+m[2].padStart(2,'0')+'.'+m[3]:null;
    }
    if(k==='payment'){
      const s=dirKey(v);
      if(/^(?:безкоштовно|бесплатно)$/.test(s))return 'Безкоштовно';
      if(/^(?:безготівка|безготівкою|безготівково|безнал|безналом|без нал|по безналу|безналичный расч[её]т|карта|карту|картку|картой|карткою|картою|на карту|на картку|переказ|перевод)$/u.test(s))return 'Безготівка';
      if(/^(?:готівка|готівкою|наличные|наличными|наличка|наличкой)$/u.test(s))return 'Готівка';
      if(/^(?:змішана|смешанная)$/u.test(s))return 'Змішана';
      return null;
    }
    if(k==='callFee'||k==='tariff')return money(v);
    if(k==='house'||k==='apartment')return /^[0-9]{1,6}(?:[\p{L}]|(?:[/\-]\d{1,5})[\p{L}]?)?$/iu.test(v)?v:null;
    if(k==='contractNumber')return /^[\p{L}\d-]{1,30}$/u.test(v)?v:null;
    return v.length<=(k.endsWith('Note')||k==='note'?600:110)?v:null;
  }
  function parse(text){
    const input=String(text??'').slice(0,2500).normalize('NFC').trim();
    const found=[];
    let inNote=false;
    for(const match of input.matchAll(labelPattern)){
      const key=kindFor(match[2]);
      const left=input.slice(0,match.index+match[1].length);
      const right=input.slice(match.index+match[0].length);
      if(inNote&&key!=='private'&&!/[,;.!?\n]\s*$/.test(left)&&!/^\s*:/.test(right))continue;
      found.push(match);inNote=key==='note'||key==='masterNote';
    }
    const fields={}, unresolved=new Set(), conflicted=new Set();
    const prefix=trim(input.slice(0,found[0]?.index??input.length));
    const leadingType=typeOf(prefix);
    if(leadingType){
      fields.type=leadingType;
      if(!/^(?:підключення|подключение|підключив|подключил|ремонт|відремонтував|отремонтировал|інше|другое)$/iu.test(prefix))unresolved.add('частина тексту');
    }else if(prefix)unresolved.add('частина тексту');
    for(const [i,match] of found.entries()){
      const k=kindFor(match[2]);
      if(k==='private')return {fields:{},unresolved:[],privateBlocked:true};
      if(k==='other'){unresolved.add(match[2]);continue;}
      const raw=trim(input.slice(match.index+match[0].length,found[i+1]?.index??input.length));
      const value=raw?valueFor(k,raw):null;
      if(value===null||(Object.hasOwn(fields,k)&&fields[k]!==value)){
        unresolved.add(labels[k]);conflicted.add(k);delete fields[k];
      }else if(!conflicted.has(k)){
        if(k==='street' && /^(?:провулок|переулок|проспект)$/iu.test(match[2]))fields[k]=match[2]+' '+value;
        else fields[k]=value;
      }
    }
    if(fields.street&&!fields.house&&!conflicted.has('house')){
      const parts=/^(.+?)\s+(\d+[\p{L}]?(?:[/\-]\d+[\p{L}]?)?)$/iu.exec(fields.street);
      if(parts&&valueFor('house',parts[2])){fields.street=parts[1];fields.house=parts[2];}
    }
    if(fields.contractNumber&&fields.type&&fields.type!=='Ремонт'){delete fields.contractNumber;unresolved.add(labels.contractNumber);}
    return {fields,unresolved:[...unresolved],privateBlocked:false};
  }


  const dirKey=value=>String(value??'').normalize('NFC').toLowerCase().replace(/[’ʼ`]/g,"'").replace(/\s+/g,' ').trim();
  const cityKey=value=>dirKey(value).replace(/^днепр$/u,'дніпро');
  const streetKey=value=>dirKey(value).replace(/^(?:вулиця|улица|вул\.?)\s+/u,'').replace(/\s+(?:вулиця|улица|вул\.?)$/u,'');
  function distance(a,b,limit=2){
    if(!a||!b||Math.abs(a.length-b.length)>limit)return limit+1;
    let row=Array.from({length:b.length+1},(_,i)=>i);
    for(let i=1;i<=a.length;i++){
      const next=[i];let min=i;
      for(let j=1;j<=b.length;j++){
        next[j]=Math.min(row[j]+1,next[j-1]+1,row[j-1]+(a[i-1]!==b[j-1]?1:0));
        min=Math.min(min,next[j]);
      }
      if(min>limit)return limit+1;
      row=next;
    }
    return row[b.length];
  }
  // Natural dictation is handled before the strict field reader. Address names
  // come from the local directory; catalog work never supplies a spoken price.
  const wordKey=value=>dirKey(value).replace(/[.,:;!?]+$/u,'');
  const typeWords='підключення|подключение|ремонт|інше|другое';
  const splicePhrase=String.raw`(?:пайк[аоуи]|пропая[лв]|запая[лв]|спая[лв]|сварк[ау]|зварювання|зварив)\s+(?:оптик[аиу]|оптичного\s+(?:кабелю|волокна)|оптического\s+(?:кабеля|волокна)|волокно)`;
  const connectorNoun=String.raw`кон+ектор(?:а|у)?`;
  const connectorAction=String.raw`(?:переобжа(?:ть|л|в|ти)|обжа(?:ть|л|в|ти)|переобжим|переобтис(?:нути|нув)|обтис(?:нути|нув)|замен[аи]|заміна|поменя[лв]|замінив|заменил)`;
  const rjSuffix=String.raw`(?:\s+(?:rj|рджей|эрджей|ерджей)\s*[-–]?\s*45)?`;
  const connectorPhrase=String.raw`(?:${connectorAction}\s+)?${connectorNoun}${rjSuffix}`;
  const cashPhrase=String.raw`(?:по\s+безналу|без\s+нал|безнал(?:ом)?|безготівка|безготівкою|безготівково|безналичный\s+расч[её]т|(?:на\s+)?карт(?:а|у|ку|ой|кою|ою)|переказ|перевод|готівка|готівкою|наличными|наличные|наличка|наличкой|безкоштовно|бесплатно|змішана|смешанная)`;
  const speechJoin=String.raw`(?:\s+(?:і|й|и|та|потім|потом|затем|далі|дальше))*`;
  const nextSpeech=String.raw`(?:${splicePhrase}|${connectorPhrase}|${typeWords}|${cashPhrase}|(?:спосіб\s+оплати|оплата|оплат[аи]л|оплатив|заплат[иі]л|заплатив|розрахувався|рассчитался|мак|mac|піб|фио|телефон|робота|работа)(?=$|[^\p{L}\p{N}]))`;
  const protectedTail=/^(?:\s+(?:і|й|и|та)\s+)?\s*(?:не(?![\p{L}])|або(?![\p{L}])|или(?![\p{L}])|чи(?![\p{L}]))/iu;
  const blockedSpeech=/(?:^|[^\p{L}])(?:не|без|можливо|может|якщо|если|возможно|замість|вместо)(?:\s+[\p{L}]+){0,5}\s*$/iu;
  const onuWords=/^(?:заміна|замена)\s+(?:ону|onu|анушки|онушки)(?:\s+(?:на місці|на месте))?$/iu;
  // Each mention has its own boundaries. Extract labelled house and apartment
  // independently of what comes before or after them in the utterance.
  const spokenAddressNumbers=Object.freeze({
    десять:10,одинадцять:11,одиннадцать:11,дванадцять:12,двенадцать:12,
    тринадцять:13,тринадцать:13,чотирнадцять:14,четырнадцать:14,
    "п'ятнадцять":15,пятнадцать:15,шістнадцять:16,шестнадцать:16,
    сімнадцять:17,семнадцать:17,вісімнадцять:18,восемнадцать:18,
    "дев'ятнадцять":19,девятнадцать:19,двадцять:20,двадцать:20,
    тридцять:30,тридцать:30,сорок:40,"п'ятдесят":50,пятьдесят:50,
    шістдесят:60,шестьдесят:60,сімдесят:70,семьдесят:70,
    вісімдесят:80,восемьдесят:80,"дев'яносто":90,девяносто:90,
    сто:100,двісті:200,двести:200,триста:300,чотириста:400,четыреста:400,
    "п'ятсот":500,пятьсот:500,шістсот:600,шестьсот:600,сімсот:700,семьсот:700,
    вісімсот:800,восемьсот:800,"дев'ятсот":900,девятьсот:900
  });
  // A spoken cardinal is one strict hundreds/tens/units group. In a phone,
  // another group follows rather than being added ("ноль девяносто семь сто
  // двадцать три" -> 097123). Reject unknown words instead of guessing digits.
  function readSpokenCardinal(words,start=0){
    const get=i=>{const w=words[i];return w===undefined?undefined:Object.hasOwn(digits,w)?Number(digits[w]):spokenAddressNumbers[w];};
    const a=get(start);if(!Number.isInteger(a))return null;
    let value=a,used=1,last=a;
    if(a>=100){const b=get(start+used);if(Number.isInteger(b)&&b>0&&b<100){value+=b;last=b;used++;}}
    if(last>=20&&last<100){const b=get(start+used);if(Number.isInteger(b)&&b>0&&b<10){value+=b;used++;}}
    return {value,used};
  }
  const addressNumberWord=Object.keys({...digits,...spokenAddressNumbers})
    .map(w=>w.replace(/[’']/gu,"[’'ʼ]")).sort((a,b)=>b.length-a.length).join('|');
  const addressNumberPattern=new RegExp(String.raw`(?:\d{1,6}(?:[\p{L}]|[/–-]\d{1,5}[\p{L}]?)?|(?:${addressNumberWord})(?:\s+(?:${addressNumberWord})){0,2})(?![\p{L}\p{N}/–-])`,'iyu');
  function addressNumberAt(text,offset){
    addressNumberPattern.lastIndex=offset;
    const m=addressNumberPattern.exec(text);
    if(!m)return null;
    const raw=m[0];
    const pieces=dirKey(raw).split(' '),spoken=readSpokenCardinal(pieces);
    if(spoken&&spoken.used!==pieces.length)return null;
    let value=spoken?String(spoken.value):raw.replace('–','-'),end=addressNumberPattern.lastIndex;
    // Accept a clearly spoken division: "сто сорок три дробь два".
    const slash=/^\s+(?:дробь|дріб)\s+/iu.exec(text.slice(end));
    if(slash&&/^\d+$/.test(value)){
      addressNumberPattern.lastIndex=end+slash[0].length;
      const second=addressNumberPattern.exec(text);
      if(!second)return null;
      const p=dirKey(second[0]).split(' '),n=readSpokenCardinal(p);
      if(n&&n.used!==p.length)return null;
      const v=n?String(n.value):second[0];
      if(!/^\d{1,5}[\p{L}]?$/u.test(v))return null;
      value+='/'+v;end=addressNumberPattern.lastIndex;
    }
    if(spoken&&new RegExp(String.raw`^\s+(?:${addressNumberWord}|тисяч\p{L}*|тысяч\p{L}*)(?![\p{L}\p{N}])`,'iu').test(text.slice(end)))return null;
    return valueFor('house',value)?{value,end}:null;
  }
  const addressCue=/(^|[^\p{L}\p{N}])(?:(?:номер\s+)?(будин(?:ок|ку|ка)|дом(?:а)?|дім|буд\.?|квартир[ауыи]|кв\.?))(?=$|[^\p{L}\p{N}])/giu;
  const toolMention=String.raw`(?:ону(?:шк[ауие]|шку)?|onu|[аоэе]н+ушк[ауие]|янушк[ауие]|о\s+(?:н|эн|ен)\s+у|оптич(?:ний\s+термінал|еский\s+терминал))`;
  const equipmentVerb=String.raw`(?:поставил(?:а|и)?|поставив|поставили|установил(?:а|и)?|встановив|встановили|заменил(?:а|и)?|замінив|поменял(?:а|и)?|поміняв|взял(?:а|и)?|взяв|добавил(?:а|и)?|додав|добавляю|додаю|продал(?:а|и)?|продав|продаю|продаж(?:а|у)?|заміна|замена)`;
  const quotedPrice=String.raw`(\d{1,3}(?:[ \u00a0]\d{3})+|\d{1,7})([.,]\d{1,2})?(?:\s*(?:грн|гривень|гривен|гривні|гривны|₴))?`;
  function draftFromText(text,book,catalog=[],equipment=[]){
    const input=String(text??'').slice(0,2500).normalize('NFC').trim();
    if([...input.matchAll(labelPattern)].some(m=>kindFor(m[2])==='private')){
      return {...parse(input),workIds:[],items:[],hints:[]};
    }
    const cities=(book?.cities||[]).filter(c=>c.active);
    const typeSignals=new Set(),workIds=new Set(),equipmentMatches=new Map(),equipmentConflicts=new Set(),hints=[],notes=[];
    // Split at the first explicit note; never mine it for billable work.
    const noteMatch=[...input.matchAll(labelPattern)].find(m=>['note','masterNote'].includes(kindFor(m[2])));
    const front=noteMatch?input.slice(0,noteMatch.index+noteMatch[1].length):input;
    const tail=noteMatch?input.slice(noteMatch.index+noteMatch[1].length):'';
    const clean=front.replace(/[.,:;!?\s]+$/u,'');
    const hasExplicitType=[...front.matchAll(labelPattern)].some(m=>kindFor(m[2])==='type');
    // Support a type as its own phrase or at the end ("заміна онушки ремонт").
    // In an explicit field, leave the value to the strict reader.
    let source=clean;
    const trailing=new RegExp('(?:^|[\\s,;])(?:(?:робота|работа)\\s*:?\\s*)?('+typeWords+')$','iu').exec(source);
    if(trailing&&!hasExplicitType){
      typeSignals.add(typeOf(trailing[1]));
      source=source.slice(0,trailing.index).trim();
    }
    const leading=new RegExp('^('+typeWords+')(?=$|[\\s,;:.])','iu').exec(source);
    if(leading){typeSignals.add(typeOf(leading[1]));source=source.slice(leading[0].length);}
    // A self-correction with no spoken apartment number is not an apartment.
    source=source.replace(/(?:номер\s+квартир[иы]|квартир[аиы])\s*[,;]?\s+(?:точніше|вернее|точнее)\s+(?=(?:номер\s+)?(?:дома?|будинку|будинок)\s)/giu,'');
    // Known city + an explicit type can run together without punctuation.
    // Only split at the boundary of an actual city alias and complete type.
    const cityAlternatives=[...new Set(cities.flatMap(names).flatMap(n=>
      dirKey(n)==='дніпро'?['дніпро','днепр']:dirKey(n)==='днепр'?['днепр','дніпро']:[dirKey(n)]
    ))].filter(Boolean).sort((a,b)=>b.length-a.length);
    for(const name of cityAlternatives){
      const escaped=name.replace(/[.*+?^\${}()|[\]\\]/g,'\\$&');
      source=source.replace(new RegExp('(^|[^\\p{L}\\p{N}])('+escaped+')\\s*(?:(?:робота|работа)\\s*:?\\s*)?('+typeWords+')(?=$|[^\\p{L}\\p{N}])','giu'),
        (_m,b,city,type)=>{typeSignals.add(typeOf(type));return b+city+',';});
    }
    for(const item of equipment){
      const equipmentKey=wordKey(item.label);
      if(!equipmentKey||equipment.filter(w=>wordKey(w.label)===equipmentKey||w.id===item.id).length!==1)continue;
      const name=equipmentKey.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
      const spokenName=item.id==='onu'?`(?:${toolMention}|${name})`:
        item.id==='router'?String.raw`(?:роутер(?:а)?|маршрутизатор(?:а)?|${name})`:name;
      const pricePattern=new RegExp(String.raw`(^|[^\p{L}\p{N}])(?:(?:${equipmentVerb})\s+)?${spokenName}\s+(?:(?:ставлю|додаю|добавляю)\s+)?(?:за|по|ціна|цена)\s+${quotedPrice}(?=$|[^\p{L}\p{N}])`,'giu');
      const defaultPattern=new RegExp(String.raw`(^|[^\p{L}\p{N}])${equipmentVerb}\s+${spokenName}(?=$|[^\p{L}\p{N}])`,'giu');
      const failedPrices=new Set();
      function handle(match,b,price,offset,all,priced){
        const left=all.slice(0,offset+b.length).split(/[,;.!?\n]/u).at(-1);
        const right=all.slice(offset+match.length);
        const at=offset+b.length;
        if(blockedSpeech.test(left)||protectedTail.test(right)||
           /(?:^|[^\p{L}])(?:приблизно|примерно|около|десь|спросил|уточнил)\s*$/iu.test(left)||
           /^(?:[.,]\d|\s*(?:[-–]\s*\d|\$|€|usd|eur|доларов|долларов|євро|евро|рубл|(?:то\s+ли|не\s+(?:треба|надо|ставлю|потрібно))\s|с\s+собой|з\s+собою|для\s+проверки|для\s+перевірки|клиента|клієнта|абонента|стояла?|была?|була?))/iu.test(right)){
          if(priced)failedPrices.add(at);
          return match;
        }
        if(!priced){
          // Never fall back to a catalog price when the speaker attempted a price.
          if(/^(?:\s*[,;:]?\s*(?:за|по|стоимость|ціна|цена)(?![\p{L}])|\s+\d)/iu.test(right)||failedPrices.has(at)){
            hints.push('ціна обладнання');return match;
          }
          if(equipmentMatches.has(item.id))return b+', ';
        }
        if(price===null){hints.push('ціна обладнання');return match;}
        if(equipmentMatches.has(item.id)&&equipmentMatches.get(item.id)!==price){
          equipmentMatches.delete(item.id);equipmentConflicts.add(item.id);
        }
        if(!equipmentConflicts.has(item.id))equipmentMatches.set(item.id,price);
        return b+', ';
      }
      source=source.replace(pricePattern,(match,b,amount,decimal,offset,all)=>handle(match,b,money(amount+(decimal||'')),offset,all,true));
      if(item.id==='onu'||item.id==='router'){
        source=source.replace(defaultPattern,(match,b,offset,all)=>handle(match,b,typeof item.price==='number'&&Number.isFinite(item.price)&&item.price>=0?item.price:null,offset,all,false));
      }
    }
    // The recognizer omits punctuation. Separate complete catalog phrases,
    // not mentions inside a note, alternatives or phrases the speaker negated.
    const speechEnd=String.raw`(?=${speechJoin}(?:\s*[,;.!?\n]|\s*$|\s+${nextSpeech}(?=$|[^\p{L}\p{N}])))`;
    const workSpeech=new RegExp(String.raw`(^|[^\p{L}\p{N}])(?:(?:робот[аи]|работ[аы])\s*:?\s+)?(${splicePhrase}|${connectorPhrase})${speechEnd}`,'giu');
    let repairFromConnector=false;
    source=source.replace(workSpeech,(match,b,phrase,offset,all)=>{
      const left=all.slice(0,offset+b.length).split(/[,;.!?\n]/u).at(-1);
      const right=all.slice(offset+match.length);
      if(blockedSpeech.test(left)||protectedTail.test(right))return match;
      const id=new RegExp('^'+splicePhrase+'$','iu').test(phrase)?'optic_splice':'rj45_redo';
      if(catalog.filter(w=>w.id===id).length!==1)return match;
      workIds.add(id);
      if(id==='rj45_redo'&&new RegExp('^'+connectorAction+'\\s+','iu').test(phrase))repairFromConnector=true;
      return b+', ';
    });
    const paymentSignals=new Set();
    const paymentSpeech=new RegExp(String.raw`(^|[^\p{L}\p{N}])(?:(спосіб\s+оплати|оплата|оплатил|оплатив|заплатил|заплатив|платил|платив|оплатили|заплатили|розрахувався|рассчитался)\s*:?\s+)?(${cashPhrase})${speechEnd}`,'giu');
    source=source.replace(paymentSpeech,(match,b,label,phrase,offset,all)=>{
      const left=all.slice(0,offset+b.length).split(/[,;.!?\n]/u).at(-1);
      const right=all.slice(offset+match.length);
      const value=valueFor('payment',phrase);
      // Do not interpret e.g. "номер карты", a negation or a choice as paid.
      if(!value||blockedSpeech.test(left)||protectedTail.test(right)||
         (!label&&/(?:потрібна|нужна|уточнити|уточнить|номер|чи|или|або|реквізити|реквизиты)\s*$/iu.test(left)))return match;
      paymentSignals.add(value);
      return b+', ';
    });
    // Drop empty conversational connectors left between two extracted fields.
    source=source.replace(/(^|[,;.!?\n])(?:\s*(?:і|й|и|та|потім|потом|затем|далі|дальше))+(?=\s*(?:[,;.!?\n]|$))/giu,'$1');
    if(!hasExplicitType){
      // Also after a labelled address ("вулиця Тестова 7 ремонт ...").
      const afterNumber=new RegExp(String.raw`(\d{1,6}(?:[\p{L}]|[/\-]\d{1,5}[\p{L}]?)?)\s+(?:(?:робота|работа)\s*:?\s+)?(${typeWords})(?=\s*(?:[,;.!?\n]|$))`,'giu');
      source=source.replace(afterNumber,(_match,number,spoken)=>{
        typeSignals.add(typeOf(spoken));return number+', ';
      });
    }
    const spokenAddress={house:new Set(),apartment:new Set()};
    const addressRanges=[];
    for(const m of source.matchAll(addressCue)){
      const key=/^кв/iu.test(m[2])?'apartment':'house';
      const left=source.slice(0,m.index+m[1].length);
      if(/(?:^|[^\p{L}])(?:не|або|или|чи)\s*$/iu.test(left))continue;
      const restAt=m.index+m[0].length;
      const separator=/^[\s:,-]*(?:(?:номер|№)\s*)?/iu.exec(source.slice(restAt))[0];
      const hit=addressNumberAt(source,restAt+separator.length);
      if(!hit)continue;
      if(/^(?:\s*[,;]?\s*(?:чи|або|или)\s+)(?:\d|(?:один|два|три|семь|сім)(?![\p{L}]))/iu.test(source.slice(hit.end))){
        spokenAddress[key].add(null);
      }
      spokenAddress[key].add(hit.value);
      // Keep a delimiter here so a neighbouring street/price isn't joined.
      addressRanges.push([m.index+m[1].length,hit.end]);
    }
    for(const [start,end] of addressRanges.reverse())source=source.slice(0,start)+', '+source.slice(end);
    // A bare address only becomes structured if the street can be identified
    // in this exact city. Don't treat arbitrary words before a number as a street.
    let implicitStreet='';
    const bare=/^([\p{L}ʼ'’ .-]{3,100}?)\s+(\d{1,6}(?:[\p{L}]|[/\-]\d{1,5}[\p{L}]?)?)(?=$|[\s,;.])([\s\S]*)$/u.exec(trim(source));
    if(bare){
      const phrase=dirKey(bare[1]);
      const cityName=cityAlternatives.find(name=>phrase.startsWith(name+' '));
      const city=cityName?locate(cities,cityName,cityKey).item:null;
      const rest=cityName?phrase.slice(cityName.length+1):'';
      const unclear=/^(?:вулиця|улица|вул|місто|город)\s|(?:^|\s)(?:ремонт|пайка|квартира|будинок|дом|ціна|цена)(?:$|\s)/iu.test(rest);
      const local=city&&!unclear?locate((book?.streets||[]).filter(st=>st.active&&st.cityId===city.id),rest,streetKey,null,true):null;
      if(local?.item){
        const tail=trim(bare[3]);
        const typeCue=new RegExp('^(?:(?:робота|работа)\\s*:?\\s+)?('+typeWords+')(?=$|[\\s,;:.])','iu').exec(tail);
        if(typeCue)typeSignals.add(typeOf(typeCue[1]));
        const remainder=typeCue?trim(tail.slice(typeCue[0].length)):tail;
        implicitStreet=local.item.name;
        source=['місто '+city.name,'будинок '+bare[2],remainder].filter(Boolean).join(', ');
        if(local.corrected)hints.push('вулиця звірена з довідником');
      }
    }
    if(equipmentConflicts.size)hints.push('ціна обладнання');
    const segments=[];
    for(const piece of source.split(/[;\n]+|,(?!\d)|(?<!\b(?:вул|буд|кв|тел))\.(?=\s|$)/iu)){
      let segment=trim(piece);
      if(!segment)continue;
      const declared=new RegExp('^(?:робот[аи]|работ[аы])\\s*[: ]\\s*(.+)$','iu').exec(segment);
      if(declared&&typeOf(declared[1])){typeSignals.add(typeOf(declared[1]));continue;}
      const internal=new RegExp('^(?:'+typeWords+')$','iu').exec(segment);
      if(internal){typeSignals.add(typeOf(internal[0]));continue;}
      let work=declared?trim(declared[1]):segment;
      // Handle an unpunctuated work phrase immediately after a street/house.
      const addressWork=/^(.+\s\d{1,6}[\p{L}]?)\s+((?:пайк[аоу]|сварка|зварювання|заміна|замена)\s+.+)$/iu.exec(segment);
      if(addressWork){segment=addressWork[1];work=addressWork[2];}
      const matching=catalog.filter(w=>wordKey(w.label)===wordKey(work)||
        (new RegExp('^'+splicePhrase+'$','iu').test(work)&&w.id==='optic_splice'));
      const relatedWork=/^(?:пайк[аоу]|сварка|зварювання|заміна|замена)\s+/iu.test(work);
      if(matching.length===1||relatedWork||declared){
        if(matching.length===1)workIds.add(matching[0].id);
        else {notes.push(work);if(!onuWords.test(work))hints.push('робота з каталогу');}
        if(!addressWork)continue;
      }
      // Match a spoken city before a street label or as a whole phrase only.
      const normalized=dirKey(segment);
      const spokenCity=cityAlternatives.find(name=>normalized===name||
        normalized.startsWith(name+' ')&&/^(?:вулиця|улица|вул\.?|провулок|переулок|проспект)\s/u.test(normalized.slice(name.length+1)));
      if(spokenCity)segment='місто '+segment;
      segment=segment.replace(/(^|\s)вул\.\s*/giu,'$1вулиця ');
      segments.push(segment);
    }
    const result=parse([...segments,tail].filter(Boolean).join(', '));
    if(implicitStreet&&!result.fields.street&&!result.unresolved.includes(labels.street))result.fields.street=implicitStreet;
    for(const [key,values] of Object.entries(spokenAddress)){
      if(!values.size)continue;
      if(result.fields[key])values.add(result.fields[key]);
      if(values.size===1&&!values.has(null)&&!result.unresolved.includes(labels[key]))result.fields[key]=[...values][0];
      else {delete result.fields[key];result.unresolved.push(labels[key]);}
    }
    // A known city may be followed by speech debris ("Днепр, и янушка").
    // Use the directory name only when there is one unambiguous prefix and
    // no competing place; don't turn an unknown compound city into a match.
    if(result.fields.city&&!locate(cities,result.fields.city,cityKey).item){
      const raw=dirKey(result.fields.city);
      const prefix=cityAlternatives.find(n=>raw.startsWith(n+',')||raw.startsWith(n+' '));
      if(prefix){
        const rest=trim(raw.slice(prefix.length));
        if(new RegExp(String.raw`^(?:(?:і|и|й|потім|потом)\s+)?${toolMention}$`,'iu').test(rest)){
          const city=locate(cities,prefix,cityKey).item;
          if(city)result.fields.city=city.name;
        }
      }
    }
    if(result.fields.payment)paymentSignals.add(result.fields.payment);
    if(paymentSignals.size===1&&!result.unresolved.includes(labels.payment))result.fields.payment=[...paymentSignals][0];
    if(paymentSignals.size>1){delete result.fields.payment;result.unresolved.push(labels.payment);}
    if(!hasExplicitType&&!result.fields.type&&result.fields.street&&result.fields.city){
      const suffix=new RegExp(String.raw`^(.+?)\s+(?:робота\s+|работа\s+)?(${typeWords})$`,'iu').exec(result.fields.street);
      if(suffix){
        const city=locate(cities,result.fields.city,cityKey).item;
        const local=(book?.streets||[]).filter(st=>st.active&&st.cityId===city?.id);
        if(!locate(local,result.fields.street,streetKey).item&&locate(local,suffix[1],streetKey,null,true).item){
          result.fields.street=suffix[1];typeSignals.add(typeOf(suffix[2]));
        }
      }
    }
    if(result.fields.type)typeSignals.add(result.fields.type);
    if(!hasExplicitType&&!typeSignals.size&&repairFromConnector&&
       !new RegExp('(?:^|[^\\p{L}])(?:'+typeWords+')(?=$|[^\\p{L}])','iu').test(front))typeSignals.add('Ремонт');
    if(typeSignals.size===1&&!result.unresolved.includes(labels.type))result.fields.type=[...typeSignals][0];
    if(typeSignals.size>1){delete result.fields.type;result.unresolved.push(labels.type);}
    if(result.fields.contractNumber&&result.fields.type&&result.fields.type!=='Ремонт'){
      delete result.fields.contractNumber;result.unresolved.push(labels.contractNumber);
    }
    if(notes.length){
      result.fields.note=[result.fields.note,...notes].filter(Boolean).join('; ').slice(0,600);
    }
    return {...result,workIds:[...workIds],items:[...equipmentMatches].map(([id,price])=>({id,price})),hints};
  }

  function names(item){return [item.name,...(Array.isArray(item.aliases)?item.aliases:[])];}
  function locate(items,text,key,selected,allowOneEdit=false){
    const picked=selected&&items.find(item=>item.id===selected);
    if(picked)return {item:picked,options:[]};
    const target=key(text);
    if(!target)return {item:null,options:items.slice(0,40)};
    const matches=items.filter(item=>names(item).some(n=>key(n)===target));
    if(matches.length)return {item:matches.length===1?matches[0]:null,options:matches.length>1?matches.slice(0,40):[]};
    if(allowOneEdit&&target.length>=5){
      const close=items.filter(item=>names(item).some(n=>distance(key(n),target,1)===1));
      if(close.length===1)return {item:close[0],options:[],corrected:true};
    }
    const suggestions=items.map(item=>{
      const rank=Math.min(...names(item).map(n=>{
        const normal=key(n);
        if(target.length>=3 && normal.startsWith(target))return 0;
        return target.length>=4?distance(target,normal,2)+1:9;
      }));
      return {item,rank};
    }).filter(entry=>entry.rank<=3).sort((a,b)=>a.rank-b.rank).slice(0,30);
    return {item:null,options:suggestions.length?suggestions.map(entry=>entry.item):items.slice(0,40)};
  }
  function resolveAddress(fields,book,selection={},forDraft=false){
    const cities=Array.isArray(book?.cities)?book.cities.filter(c=>c.active):[];
    const city=locate(cities,fields.city,cityKey,selection.city);
    const streets=city.item&&Array.isArray(book?.streets)?book.streets.filter(s=>s.active&&s.cityId===city.item.id):[];
    const street=locate(streets,fields.street,streetKey,selection.street,forDraft);
    return {city,street,hasAddress:!!(fields.city||fields.street||fields.house||fields.apartment||selection.city)};
  }
  // Find bounded mentions independently in one transcript. The catalogs and
  // address directory are authoritative; unknown text is never a new entity.
  const escapePattern=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const boundary=body=>new RegExp('(?<![\\p{L}\\p{N}\x27])(?:'+body+')(?![\\p{L}\\p{N}\x27])','giu');
  const joins=/^(?:(?:і|й|и|та|плюс|потім|потом|ще|еще|далі|дальше)(?![\p{L}])|\s|[,;:.])+$/iu;
  const amountWords={...digits,...spokenAddressNumbers,сто:100,двісті:200,двести:200,триста:300,
    чотириста:400,четыреста:400,"п'ятсот":500,пятьсот:500,шістсот:600,шестьсот:600,
    сімсот:700,семьсот:700,вісімсот:800,восемьсот:800,"дев'ятсот":900,девятьсот:900,
    тисяча:1000,тисячі:1000,тисяч:1000,тысяча:1000,тысячи:1000,тысяч:1000};
  const simpleAmount=String.raw`(?:\d{1,3}(?:[ \u00a0]\d{3})+|\d{1,7})(?:[.,]\d{1,2})?`;
  const languageAmount=Object.keys(amountWords).map(escapePattern).sort((a,b)=>b.length-a.length).join('|');
  const amountPattern=String.raw`(?:${simpleAmount}|(?:${languageAmount})(?:\s+(?:${languageAmount})){0,4})`;
  function readAmount(raw){
    const str=dirKey(raw);
    if(/^\d/u.test(str))return money(str);
    let total=0,part=0,last=Infinity,seenThousand=false;
    for(const key of str.split(' ')){
      const n=Number(amountWords[key]);
      if(!Number.isFinite(n))return null;
      if(n===1000){
        if(seenThousand||part>99)return null;
        seenThousand=true;total=(part||1)*1000;part=0;last=Infinity;
      }else{
        if(n>=last||last<20||n===0&&last!==Infinity)return null;
        part+=n;last=n;
      }
    }
    return total+part;
  }
  const altPrice=String.raw`(?:(?:по\s+ціні|по\s+цене|вартістю|стоимостью|за|по|ціна|цена)\s*[:=]?\s*)`;
  const priceTail=new RegExp(String.raw`^\s*(,?\s*${altPrice})(${amountPattern})(?![\p{L}\p{N}])(?:\s*(?:грн|гривень|гривен|гривні|гривны|₴))?`,'iu');
  const altTail=/^\s*[,;]?\s*(?:(?:чи|або|или|либо|не|нет|ні|десь|примерно|приблизно|usd|eur)(?![\p{L}])|\$|€|долар\p{L}*|доллар\p{L}*|євро|евро|рубл\p{L}*|[-–]\s*\d|[.,]\d)/iu;
  const mentionNegative=/(?:^|[^\p{L}])(?:не|без|ні(?:би)?|або|или|либо|чи|если|якщо|можливо|возможно|может|замість|вместо|около|приблизно|примерно|уточнить|уточнити|нужен|нужна|потрібно|потрібен|потрібна)(?:\s+[\p{L}\p{N}'-]+){0,3}\s*$/iu;
  // Only interjections are removed here, never names, note text or numbers.
  // Keep the original transcript in the editor for review.
  const filler=boundary('ну|короче|коротше|значит|в общем|загалом|получается|виходить|типу|типа|як його|как его|дивись|смотри|смотреть|скажем так|так вот');
  const nameWord=String.raw`[\p{L}][\p{L}'-]{1,31}`;
  const patronymic=/(?:ович|евич|євич|ійович|йович|овна|евна|івна|ївна|ична|ічна)$/iu;
  // A two-word contact without a label requires a recognisable given name and
  // an independently plausible surname. Unknown/ambiguous pairs remain reviewable.
  const givenNames=new Set(('іван иван іванна иванна петро петр пётр павло павел юрій юрий артем артём артемій андрій андрей '+
    'олександр александр олексій алексей сергій сергей микола николай михайло михаил віктор виктор вікторія виктория '+
    'володимир владимир віталій виталий владислав дмитро дмитрий костянтин константин максим роман олег ігор игорь '+
    'борис богдан данило даниил денис євген евгений євгенія евгения василь василий григорій григорий '+
    'марко марк антон анатолій анатолий валентин валентина станіслав станислав ярослав ярослава '+
    'марія мария анна ганна олена елена ольга наталія наталья наташа оксана ірина ирина світлана светлана '+
    'катерина екатерина тетяна татьяна людмила люба любов любовь лариса юлія юлия аліна алина '+
    'настя анастасія анастасия софія софия дарина дарья надія надежда інна инна віра вера галина').split(/\s+/u));
  const shortSurnames=new Set('коваль бондар мельник швець ткач гончар кузьма мороз білик белик білоус белоус шевчук лис лисенко'.split(' '));
  const surnameShape=w=>shortSurnames.has(dirKey(w))||/(?:енко|єнко|ов[а]?|ев[а]?|єв[а]?|ин[а]?|ін[а]?|ын[а]?|ськ(?:ий|а)|ск(?:ий|ая)|чук|щук|юк|ук|як|ич|ко|ський|ская|ова|єва|ева|ова|ченко)$/iu.test(w);
  function looksLikeShortName(raw){
    const words=trim(raw).split(/\s+/u);
    if(words.length!==2||!looksLikeName(raw))return false;
    const known=words.map(w=>givenNames.has(dirKey(w)));
    return known[0]!==known[1]&&surnameShape(words[known[0]?1:0]);
  }
  const notName=boundary('ремонт|адрес|адреса|місто|город|улица|вулиця|будинок|дом|квартира|підключення|подключение|кабель|оптика|пайка|роутер|ону|onu|наличка|готівка|безнал|напарник|мастер|майстер|сусід|сосед|телефон|сигнал|вместо|замість|це|это|клієнт|клиент|абонент|піб|фио|не|ні|или|або|чи|возможно|может');
  function looksLikeName(raw){
    const words=trim(raw).split(/\s+/u);
    notName.lastIndex=0;
    return words.length>=2&&words.length<=4&&words.every(w=>new RegExp('^(?:'+nameWord+')$','u').test(w))&&!notName.test(raw);
  }
  function formatName(raw){
    return trim(raw).split(/\s+/u).map(word=>word[0].toLocaleUpperCase('uk')+word.slice(1)).join(' ');
  }
  function draftFromLocalText(text,book,catalog=[],equipment=[],cableCatalog=[],options={}){
    const input=String(text??'').slice(0,2500).normalize('NFC').replace(/[’ʼ`]/g,"'").trim();
    const fields={}, addressQueries={}, addressSelection={}, warnings=new Set(), occupied=[], conflict=new Set(), work=[], items=[], cables=[];
    const empty=()=>({fields,unresolved:[],hints:[...warnings],addressQueries,addressSelection,workIds:work.map(x=>x.id),work,items,cables,privateBlocked:false});
    const markers=[...input.matchAll(labelPattern)];
    if(markers.some(m=>kindFor(m[2])==='private'))return {...empty(),privateBlocked:true};
    const note=markers.find(m=>['note','masterNote'].includes(kindFor(m[2])));
    if(note){
      const t=trim(input.slice(note.index+note[0].length));
      if(t)fields[kindFor(note[2])]=t.slice(0,600);
    }
    const beforeNote=note?input.slice(0,note.index+note[1].length):input;
    const s=beforeNote.replace(filler,' ').replace(/[^\S\n]+/gu,' ').trim();
    const hits=re=>[...s.matchAll(re)];
    const taken=(a,b)=>occupied.some(([x,y])=>x<b&&a<y);
    const mark=(a,b)=>occupied.push([a,b]);
    const unique=rows=>rows.length&&new Set(rows.map(x=>x.value)).size===1?rows[0].value:null;
    const put=(key,value)=>{
      if(value==null||Object.hasOwn(fields,key)&&fields[key]!==value){
        delete fields[key];conflict.add(key);warnings.add(labels[key]);return;
      }
      if(!conflict.has(key))fields[key]=value;
    };
    const looksUnsafe=(start,end)=>{
      const left=s.slice(0,start).split(/[,;.!?\n]|\s+(?:плюс|потім|потом|далі|дальше)\s+/iu).at(-1);
      const right=s.slice(end);
      return mentionNegative.test(left)||altTail.test(right)||/^\s+(?:для\s+(?:проверки|перевірки)|с\s+собой|з\s+собою|була?|была?|стояла?|абонента|клієнта|клиента|бы(?![\p{L}])|би(?![\p{L}])|пізніше|позже|позднее|на\s+майбутнє)/iu.test(right);
    };
    const cityRows=(book?.cities||[]).filter(x=>x.active);
    const streetRows=(book?.streets||[]).filter(x=>x.active);
    function matching(entries,k){
      const byAlias=new Map();
      for(const row of entries)for(const n of [row.name,...names(row)]){
        const variants=[k(n)];
        if(k===cityKey&&k(n)==='дніпро')variants.push('днепр');
        if(k===cityKey&&k(n)==='таромське')variants.push('таромское');
        for(const alias of variants.filter(Boolean)){
          const ids=byAlias.get(alias)||new Map();
          ids.set(row.id,row);byAlias.set(alias,ids);
        }
      }
      if(!byAlias.size)return [];
      return hits(boundary([...byAlias.keys()].sort((a,b)=>b.length-a.length).map(n=>escapePattern(n).replace(/ /g,'\\s+')).join('|')))
        .map(m=>({start:m.index,end:m.index+m[0].length,rows:[...(byAlias.get(k(m[0]))||new Map()).values()]}));
    }
    // First identify the city without using the street's ownership as evidence.
    const explicitCity=hits(boundary('місто|город|населений пункт|селище|пос[её]лок'));
    const explicitStreet=hits(boundary(String.raw`вулиця|улица|вул\.?`));
    const gap=(a,b)=>a<=b&&/^\s*[:,-]?\s*$/u.test(s.slice(a,b));
    const adjacent=(h,m)=>gap(m.index+m[0].length,h.start)||gap(h.end,m.index);
    const cityHits=matching(cityRows,cityKey);
    const addressCues=hits(boundary('адреса|адрес|за адресою|по адресу'));
    const labelledCity=cityHits.filter(h=>explicitCity.some(m=>gap(m.index+m[0].length,h.start)));
    // Street aliases establish that a city mention is in address context,
    // not which city it is. Contradictory exact city names stay contradictory.
    const streetNames=new Set(streetRows.flatMap(row=>names(row).map(streetKey)));
    const wordParts=[...s.matchAll(/[\p{L}\p{N}'-]+/gu)];
    const streetContexts=[];
    for(let i=0;i<wordParts.length;i++){
      const start=wordParts[i].index;
      for(let j=i;j<wordParts.length&&j<i+9;j++){
        const end=wordParts[j].index+wordParts[j][0].length;
        if(explicitStreet.some(m=>m.index>=start&&m.index<end))break;
        if(streetNames.has(streetKey(s.slice(start,end))))streetContexts.push({start,end});
      }
    }
    const nearStreet=h=>streetContexts.some(st=>(h.end<=st.start||st.end<=h.start)&&(
      gap(h.end,st.start)||gap(st.end,h.start)||
      explicitStreet.some(m=>adjacent(st,m)&&(gap(m.index+m[0].length,h.start)||gap(h.end,m.index)))));
    const plausibleCities=explicitCity.length?labelledCity:cityHits.filter(h=>
      !explicitStreet.some(m=>gap(m.index+m[0].length,h.start)&&!streetContexts.some(st=>gap(st.end,m.index)))&&(
      h.start===0||gap(0,h.start)||/^\s*[,;:.]?\s*$/u.test(s.slice(0,h.start).replace(boundary(typeWords),'').trim())||
      /[,;:.]\s*$/u.test(s.slice(0,h.start))||
      explicitStreet.some(m=>gap(h.end,m.index))||addressCues.some(m=>gap(m.index+m[0].length,h.start))||nearStreet(h)));
    let city=unique(plausibleCities.flatMap(h=>h.rows.map(x=>({value:x.id}))));
    const cityAllLabelsKnown=explicitCity.every(m=>labelledCity.some(h=>gap(m.index+m[0].length,h.start)));
    const knownCitySpans=plausibleCities.map(h=>[h.start,h.end]);
    const candidateEnds=[
      ...hits(boundary(String.raw`будин(?:ок|ку|ка)|дом(?:а)?|дім|квартир[ауыи]|кв\.?|${typeWords}|пайка|оплата|роутер|кабель|мак|піб|фио`)).map(m=>m.index),
      ...explicitCity.map(m=>m.index),...explicitStreet.map(m=>m.index),...knownCitySpans.map(h=>h[0])
    ];
    function queryAfter(m){
      const start=m.index+m[0].length;
      const end=Math.min(s.length,...candidateEnds.filter(n=>n>=start));
      return trim(s.slice(start,end).split(/[,;.!?\n]|\s+\d+(?:[\p{L}])?(?:\s|$)/u,1)[0]).slice(0,110);
    }
    function queryBefore(m){
      const start=Math.max(0,...knownCitySpans.filter(h=>h[1]<=m.index).map(h=>h[1]),...candidateEnds.filter(n=>n<m.index));
      return trim(s.slice(start,m.index).split(/[,;.!?\n]|\d+\s+/u).at(-1)).slice(0,110);
    }
    let cityCorrected=false;
    // Opt-in for the actual voice draft: a single explicit misspelled label
    // may be corrected only by one unique active local directory entry.
    // Never change the city because a street happens to belong to it.
    function correctedLabel(m,entries,key,query){
      const q=query||queryAfter(m);if(!q||q.length<5)return null;
      const start=s.indexOf(q,m.index+m[0].length),end=start+q.length;
      if(start<0||!gap(m.index+m[0].length,start)||looksUnsafe(start,end))return null;
      const r=locate(entries,q,key,null,true);
      return r.corrected&&r.item?{item:r.item,start,end}:null;
    }
    if(options.safeCorrections&&!city&&!cityHits.length&&(explicitCity.length===1||!explicitCity.length&&addressCues.length===1)){
      const cue=explicitCity[0]||addressCues[0];
      const streetStart=streetContexts.filter(st=>st.start>=cue.index+cue[0].length).map(st=>st.start).sort((a,b)=>a-b)[0];
      const q=!explicitCity.length&&!explicitStreet.length&&streetStart!==undefined?trim(s.slice(cue.index+cue[0].length,streetStart)):undefined;
      const c=correctedLabel(cue,cityRows,cityKey,q);
      if(c){
        city=c.item.id;cityCorrected=true;
        plausibleCities.push({start:c.start,end:c.end,rows:[c.item]});
        knownCitySpans.push([c.start,c.end]);candidateEnds.push(c.start);
        warnings.add('місто знайдено за схожим написанням — звірте');
      }
    }
    if(city&&(cityAllLabelsKnown||cityCorrected)&&plausibleCities.every(h=>!looksUnsafe(h.start,h.end))){
      fields.city=cityRows.find(x=>x.id===city).name;addressSelection.city=city;
      for(const h of plausibleCities)mark(h.start,h.end);
      for(const m of explicitCity)mark(m.index,m.index+m[0].length);
    }else if(explicitCity.length||plausibleCities.length){
      warnings.add(labels.city);
      addressQueries.city=explicitCity.map(queryAfter).find(Boolean)||plausibleCities.map(h=>s.slice(h.start,h.end))[0]||'';
    }

    const localStreets=fields.city?matching(streetRows.filter(x=>x.cityId===city),streetKey):[];
    const streetHits=localStreets.filter(h=>!taken(h.start,h.end)).filter(h=>
      explicitStreet.length?explicitStreet.some(m=>adjacent(h,m)):
      plausibleCities.some(c=>gap(c.end,h.start)||gap(h.end,c.start))||
      /^(?:\s+)(?:\d|будинок|дом|квартира|кв\.)/iu.test(s.slice(h.end)));
    let street=unique(streetHits.flatMap(h=>h.rows.map(x=>({value:x.id}))));
    let streetAllLabelsKnown=explicitStreet.every(m=>streetHits.some(h=>adjacent(h,m)));
    if(options.safeCorrections&&fields.city&&!cityCorrected&&!street&&explicitStreet.length===1&&!streetHits.length){
      const q=queryAfter(explicitStreet[0]);
      const knownElsewhere=streetRows.some(x=>x.cityId!==city&&names(x).some(n=>streetKey(n)===streetKey(q)));
      const c=knownElsewhere?null:correctedLabel(explicitStreet[0],streetRows.filter(x=>x.cityId===city),streetKey);
      if(c&&!taken(c.start,c.end)){
        // Exactly one correction per address. A second typo remains a choice.
        street=c.item.id;streetAllLabelsKnown=true;
        streetHits.push({start:c.start,end:c.end,rows:[c.item]});
        warnings.add('вулицю знайдено за схожим написанням — звірте');
      }
    }
    if(street&&streetAllLabelsKnown&&streetHits.every(h=>!looksUnsafe(h.start,h.end))){
      fields.street=streetRows.find(x=>x.id===street).name;addressSelection.street=street;
      for(const h of streetHits){
        const suffix=explicitStreet.find(m=>gap(h.end,m.index)&&m.index>=h.end);
        if(suffix)h.end=suffix.index+suffix[0].length;
        mark(h.start,h.end);
      }
      for(const m of explicitStreet)mark(m.index,m.index+m[0].length);
    }else if(explicitStreet.length||streetHits.length){
      warnings.add(labels.street);
      for(const m of explicitStreet){
        const exactContext=streetContexts.find(st=>adjacent(st,m));
        addressQueries.street=(exactContext?s.slice(exactContext.start,exactContext.end):queryAfter(m)||queryBefore(m))||'';
        if(addressQueries.street)break;
      }
    }

    // After an explicit 'address' + exact city, retain the house number
    // independently if the utterance has clear street words and apartment cue.
    // The unknown name is only a query for the current city's directory.
    if(fields.city&&!fields.street&&!explicitStreet.length){
      for(const h of plausibleCities){
        if(!addressCues.some(m=>gap(m.index+m[0].length,h.start)))continue;
        const m=/^[\s,:-]+([\p{L}][\p{L}' -]{1,89}?)\s+(\d{1,5}[\p{L}]?)(?=\s*[,;]?\s*(?:квартир[ауыи]|кв\.?)(?![\p{L}]))/iu.exec(s.slice(h.end));
        if(!m||!/^[\p{L}'-]+(?:\s+[\p{L}'-]+){0,5}$/u.test(m[1]))continue;
        if(/(?:^|\s)(?:роутер|кабель|пайка|ремонт|оптика|оплата|цена|ціна|дом|будинок|ану)(?:$|\s)/iu.test(m[1]))continue;
        addressQueries.street=trim(m[1]);
        warnings.add(labels.street);
        if(options.safeCorrections&&!cityCorrected){
          const query=addressQueries.street;
          const knownElsewhere=streetRows.some(x=>x.cityId!==city&&names(x).some(n=>streetKey(n)===streetKey(query)));
          const r=knownElsewhere?null:locate(streetRows.filter(x=>x.cityId===city),query,streetKey,null,true);
          if(r?.corrected&&r.item){
            fields.street=r.item.name;addressSelection.street=r.item.id;
            delete addressQueries.street;warnings.delete(labels.street);
            warnings.add('вулицю знайдено за схожим написанням — звірте');
          }
        }
        put('house',m[2]);
        mark(h.end,h.end+m[0].length);
      }
    }

    // Number labels are independent of order. A correction changes only the
    // preceding labelled mention, never a nearby price or apartment.
    const labelledAddress=[];
    for(const m of hits(new RegExp(addressCue.source,addressCue.flags))){
      const start=m.index+m[1].length;
      const key=/^кв/iu.test(m[2])?'apartment':'house';
      const base=m.index+m[0].length;
      const separator=/^[\s:,-]*(?:(?:номер|№)\s*)?/iu.exec(s.slice(base))[0];
      const hit=addressNumberAt(s,base+separator.length);
      if(!hit||taken(start,hit.end)){
        // "номер квартиры, вернее номер дома 7" isn't a missing spoken apartment.
        if(!/^\s*[,;]?\s*(?:вернее|точнее|точніше)\s+(?:номер\s+)?(?:дом|буд)/iu.test(s.slice(base)))warnings.add(labels[key]);
        continue;
      }
      labelledAddress.push({key,start,hit});
    }
    function numberMention(key,start,hit){
      const tail=s.slice(hit.end);
      const correction=/^[\s,;]+(?:нет|ні|вернее|точнее|точніше|а\s+не)\s*,?\s*/iu.exec(tail);
      if(correction&&!/^а\s+не/iu.test(correction[0].trim())){
        const fixed=addressNumberAt(s,hit.end+correction[0].length);
        if(fixed&&!altTail.test(s.slice(fixed.end))&&!looksUnsafe(start,fixed.end)){
          put(key,fixed.value);mark(start,fixed.end);return;
        }
        put(key,null);return;
      }
      if(!looksUnsafe(start,hit.end)){put(key,hit.value);mark(start,hit.end);}
      else put(key,null);
    }
    for(const {key,start,hit} of labelledAddress)numberMention(key,start,hit);
    if(fields.street)for(const st of streetHits){
      const space=/^\s+/.exec(s.slice(st.end));
      const hit=space&&addressNumberAt(s,st.end+space[0].length);
      if(hit&&!taken(st.end,hit.end)&&!/^(?:\s*)(?:м\b|метр|шт\b|грн|оптик|utp|кабел|коннектор|конектор|ONU|роутер)/iu.test(s.slice(hit.end))){
        numberMention('house',st.end,hit);
      }
    }

    // "Тестова улица Таромское 7" still has an address-bound number.
    // Never use a number after a city that isn't attached to an exact street.
    if(fields.street&&!fields.house&&!conflict.has('house')){
      for(const h of plausibleCities){
        if(!streetHits.some(st=>gap(st.end,h.start)))continue;
        const space=/^\s+/.exec(s.slice(h.end));
        const hit=space&&addressNumberAt(s,h.end+space[0].length);
        if(!hit||taken(h.end,hit.end)||
           /^\s*(?:м(?![\p{L}])|метр|шт(?![\p{L}])|грн|оптик|utp|кабел|конн?ектор|onu|роутер)/iu.test(s.slice(hit.end)))continue;
        numberMention('house',h.end,hit);
      }
    }

    // Bounded labels for name/phone/MAC and similar fields. The next structured
    // mention terminates the value, not the position of the label in the sentence.
    const defs=[];
    function defsFor(rows,target,known){
      for(const row of rows){
        const key=wordKey(row.label);
        if(!key)continue;
        const pattern=[known[row.id],escapePattern(key).replace(/ /g,'\\s+')].filter(Boolean).join('|');
        defs.push({row,target,pattern});
      }
    }
    const router=String.raw`(?:роутер|маршрутизатор|рутер|роутэр)(?:а|у|ом|ы|ів|ов)?`;
    const genericConnector=String.raw`(?:кон+ектор(?:а|у|и|ів|ов)?)(?:\s+(?:rj|рджей|эрджей|ерджей)\s*[-–]?\s*45)?`;
    defsFor(catalog,'work',{optic_splice:splicePhrase,rj45_redo:String.raw`(?:${connectorAction}\s+)?${genericConnector}`});
    defsFor(equipment,'items',{onu:toolMention,router});
    defsFor(cableCatalog,'cables',{optic:String.raw`оптик[аиуе]|оптичн(?:ий|ого)\s+кабел[ьяю]`,utp:'утп|ю т п|utp|вита пара|витая пара'});
    const byPosition=defs.flatMap(d=>hits(boundary(d.pattern)).map(m=>({d,start:m.index,end:m.index+m[0].length,name:m[0]})))
      .sort((a,b)=>a.start-b.start||b.end-a.end);
    function prefixQuantity(start,meters){
      const unit=meters?String.raw`(?:\s*(?:м\.?|метр(?:а|ів|ов|и|у)?))`:String.raw`(?:\s*(?:шт\.?|штук(?:а|и)?))?`;
      const prior=s.slice(Math.max(0,start-65),start);
      const m=new RegExp(String.raw`(?<![\p{L}\p{N}.,])(${amountPattern})${unit}\s*$`,'iu').exec(prior);
      return m?{value:readAmount(m[1]),start:start-prior.length+m.index}:null;
    }
    function suffixQuantity(end,meters){
      const unit=meters?String.raw`\s*(?:м\.?|метр(?:а|ів|ов|и|у)?)(?![\p{L}])`:String.raw`\s*(?:шт\.?|штук(?:а|и)?)(?![\p{L}])`;
      const m=new RegExp(String.raw`^\s+(${amountPattern})${unit}`,'iu').exec(s.slice(end));
      return m?{value:readAmount(m[1]),end:end+m[0].length}:null;
    }
    const entries=new Map(), invalid=new Set();
    for(const span of byPosition){
      const {d,start,end}=span,{row,target}=d;
      if(taken(start,end))continue;
      // Same names at the same offset are never disambiguated by order.
      if(byPosition.some(x=>x!==span&&x.start===start&&x.end===end&&x.d!==d)){
        warnings.add(row.label);mark(start,end);continue;
      }
      const meter=target==='cables';
      const before=prefixQuantity(start,meter),after=suffixQuantity(end,meter);
      const prefix=before&&!taken(before.start,start)?before:null;
      const begin=prefix?.start??start,finish=after?.end??end;
      const qty=prefix?.value??after?.value??1;
      const suffixVerb=target==='items'?new RegExp(String.raw`^\s+${equipmentVerb}(?![\p{L}])`,'iu').exec(s.slice(finish)):null;
      const priceStart=finish+(suffixVerb?.[0].length||0);
      const tail=s.slice(priceStart);
      const left=s.slice(0,begin);
      const right=s.slice(end);
      const intent=new RegExp(String.raw`(?:^|[^\p{L}])${equipmentVerb}\s*(?:(?:ще|ещё|еще|новий|новый|один|одну|додатково)\s+){0,3}$`,'iu').test(left);
      const coordinated=entries.size&&/(?:плюс|(?:\s|^)(?:і|и|й|та|іще|ещё|еще|ще))(?:\s+(?:ще|ещё|еще|новий|новый))*\s*$/iu.test(left)&&
        [...entries.values()].some(x=>x.end<begin&&joins.test(s.slice(x.end,begin).replace(/\s+/gu,' ')));


      // A naked number is not a catalog-price request. Explicit hryvnias
      // attached to a clear sale/install can be accepted without "за".
      const directPrice=priceTail.exec(tail);
      const currencyPrice=!directPrice&&target==='items'&&(intent||suffixVerb)&&new RegExp(
        String.raw`^\s+(${amountPattern})\s*(?:грн|гривень|гривен|гривні|гривны|₴)(?![\p{L}])`,'iu'
      ).exec(tail);
      const priceMatch=directPrice||currencyPrice;
      const rawPrice=directPrice?.[2]||currencyPrice?.[1];
      const pricedEnd=priceStart+(priceMatch?.[0]?.length||0);
      const plural=/^(?:кон+ектор(?:и|ів|ов)|роутеры)$/iu.test(span.name);
      const looksLikeConnector=d.row.id==='rj45_redo';
      const connectorKnown=/45\s*$/u.test(span.name)||new RegExp('^'+connectorAction+'\\s','iu').test(span.name);
      const potentiallyPriced=/^\s*[,;:]?\s*(?:за|по|стоимость|ціна|цена|вартість)(?![\p{L}])/iu.test(tail);
      const numericTail=new RegExp(String.raw`^\s*(?:[,;:]\s*)?(?:${amountPattern})(?![\p{L}\p{N}])`,'iu').test(tail);
      const potentialPrice=potentiallyPriced||target==='items'&&numericTail;
      const alt=altTail.test(s.slice(pricedEnd))||/^\s+(?:чи|або|или)\s+/iu.test(right);
      const diagnosticOnly=target==='items'&&/(?:^|[^\p{L}])(?:проверил(?:а|и)?|перевірив|перевірила|посмотрел(?:а)?|подивився|тестував|тестировал(?:а)?|діагностував)(?:\s+[\p{L}'-]+){0,3}\s*$/iu.test(s.slice(0,begin).split(/[,;.!?\n]/u).at(-1));
      const refusal=target==='items'&&/^\s*[,;:.]?\s*(?:(?:но|але|а|клієнт|клиент|абонент|он|він|замовник|заказчик)\s+){0,4}(?:отказал(?:ся|ась|ись)|відмовився|відмовилась|відмовилися|(?:не\s+)(?:купил|купив|взял|взяв|нужно|треба|ставил|ставив))(?![\p{L}])/iu.test(s.slice(pricedEnd));
      const unknownSuffix=looksLikeConnector&&/^\s+(?:sc|apc|upc|lc|rj\s*[-–]?\s*(?!45)\d)/iu.test(right);
      if(looksUnsafe(begin,pricedEnd)||unknownSuffix||diagnosticOnly||refusal){
        if(alt||unknownSuffix||potentialPrice||diagnosticOnly||refusal)warnings.add(row.label);
        // Keep the full fragment visible. Occupy overlapping shorter aliases.
        mark(start,Math.max(end,pricedEnd));continue;
      }
      if((target==='items'&&!intent&&!suffixVerb&&!priceMatch&&!coordinated&&!prefix&&!after)||
          (looksLikeConnector&&!connectorKnown)||plural&&!prefix&&!after||
          (target==='items'&&qty!==1)||(meter&&!prefix&&!after)||
          (prefix&&after&&prefix.value!==after.value)||!(qty>0)||qty>(meter?10000:1000)||
          (potentialPrice&&!priceMatch)){
        warnings.add(row.label);mark(start,Math.max(end,pricedEnd));continue;
      }
      const price=priceMatch?readAmount(rawPrice):Number(row[meter?'pricePerMeter':'price']);
      if(!Number.isFinite(price)||price<0){warnings.add(row.label);mark(start,pricedEnd);continue;}
      const value=meter?{id:row.id,meters:qty,pricePerMeter:price}:
        target==='items'?{id:row.id,price}:{id:row.id,qty,price};
      const id=target+':'+row.id;
      if(entries.has(id)){
        warnings.add(row.label);invalid.add(id);
      }else entries.set(id,{value,target,end:pricedEnd});
      mark(begin,pricedEnd);
    }
    for(const [id,e] of entries)if(!invalid.has(id))({items,work,cables})[e.target].push(e.value);

    for(const m of hits(boundary(typeWords))){
      const start=m.index,end=start+m[0].length;
      if(!taken(start,end)&&!mentionNegative.test(s.slice(0,start).split(/[,;.!?\n]/u).at(-1))&&
          !/^\s+(?:чи|або|или|либо)\s+/iu.test(s.slice(end))){
        put('type',typeOf(m[0]));mark(start,end);
      }
    }
    for(const m of hits(boundary(cashPhrase))){
      const start=m.index,end=start+m[0].length;
      if(taken(start,end))continue;
      const lead=/(?:^|[^\p{L}])(?:оплата|оплатив|оплатил|заплатив|заплатил|буде|будет)\s*[:,-]?\s*$/iu.exec(s.slice(0,start));
      if(!looksUnsafe(start,end)&&!/(?:номер|реквізити|реквизиты)\s*$/iu.test(s.slice(0,start))){
        put('payment',valueFor('payment',m[0]));mark(lead?.index??start,end);
      }else if(/^\s+(?:чи|або|или|либо)\s+/iu.test(s.slice(end)))put('payment',null);
    }
    const valueCues=[...s.matchAll(labelPattern)];
    for(const [i,m] of valueCues.entries()){
      const k=kindFor(m[2]);
      if(!['clientName','phone','signal','macAddress','contractNumber','date','time','callFee','tariff'].includes(k))continue;
      const start=m.index+m[0].length;
      let end=Math.min(valueCues[i+1]?.index??s.length,...occupied.map(x=>x[0]).filter(a=>a>=start));
      let raw=trim(s.slice(start,end));
      if(k==='phone'){
        const line=s.slice(start,end).split(/\n/u,1)[0];end=start+line.length;raw=trim(line);
        // A phone followed by a clearly bounded contact name is still a phone.
        // Never drop an alternative number or arbitrary unknown words.
        const separated=/^([^,;]+)[,;]\s*(.+)$/u.exec(line);
        if(separated&&valueFor('phone',trim(separated[1]))&&
            (looksLikeShortName(separated[2])||looksLikeName(separated[2])&&trim(separated[2]).split(/\s+/u).some(w=>patronymic.test(w)))){
          raw=trim(separated[1]);end=start+separated[1].length;
        }
      }
      if(k==='clientName'){
        raw=trim(raw.split(/[,;.!?\n]/u,1)[0]);
        raw=trim(raw.split(boundary(String.raw`адреса|адрес|за адресою|по адресу|${equipmentVerb}|буде|будет`),1)[0]);
      }
      const val=k==='clientName'?(looksLikeName(raw)?formatName(raw):null):valueFor(k,raw);
      if(raw)put(k,val);
      if(val!=null)mark(m.index+m[1].length,end);
      if(val!=null&&k==='macAddress')warnings.add('звірте MAC ONU');
      if(val!=null&&k==='phone')warnings.add('звірте телефон');
    }
    // A digits-only line can be a contact even if speech-to-text omitted
    // the label. Keep it scoped to a complete line, outside notes and IDs.
    for(const m of hits(/^[^\S\r\n]*(\+?\(?\d[\d()+‐‑–—\-\t ]*)[^\S\r\n]*$/gmu)){
      const start=m.index,end=start+m[1].length,raw=m[1].trim();
      if(taken(start,end))continue;
      const cue=valueCues.filter(c=>c.index+c[0].length<=start).at(-1);
      if(cue&&/^[\s:;,-]*$/u.test(s.slice(cue.index+cue[0].length,start)))continue;
      const phone=valueFor('phone',raw);
      if(phone!=null){put('phone',phone);warnings.add('звірте телефон');}
    }
    // A label is optional when a three-word name includes a patronymic and
    // sits between recognised fields or sentence boundaries. A two-word name
    // needs independent evidence (one given name and a plausible surname).
    if(!fields.clientName&&!conflict.has('clientName')){
      const tokens=[...s.matchAll(new RegExp(nameWord,'giu'))];
      const candidates=[];
      for(let i=0;i+2<tokens.length;i++){
        const part=tokens.slice(i,i+3);
        const start=part[0].index,end=part[2].index+part[2][0].length;
        if(taken(start,end)||!part.some(w=>w[0].length>=6&&patronymic.test(w[0])))continue;
        const raw=s.slice(start,end);
        const left=s.slice(0,start),right=s.slice(end);
        const before=occupied.some(([,b])=>b<=start&&/^[\s,;:.]+$/u.test(s.slice(b,start)))||/(?:^|[,;:.\n])\s*$/u.test(left);
        const after=occupied.some(([a])=>a>=end&&/^[\s,;:.]+$/u.test(s.slice(end,a)))||
          /^\s*(?:[,;:.\n]|$)/u.test(right)||
          new RegExp(String.raw`^\s+(?:адрес|адреса|по адресу|за адресою|${equipmentVerb}|буде|будет)(?![\p{L}])`,'iu').test(right);
        const sidePerson=/(?:напарник|майстер|мастер|сусід|сосед|замість|вместо|не)\s*$/iu.test(left);
        if(before&&after&&!sidePerson&&looksLikeName(raw))candidates.push(formatName(raw));
      }
      const settled=[...new Set(candidates)];
      if(settled.length===1)fields.clientName=settled[0];
      if(settled.length>1)warnings.add(labels.clientName);
      if(!settled.length&&options.safeCorrections&&(fields.city||fields.house||fields.phone)){
        const pairs=[];
        for(let i=0;i+1<tokens.length;i++){
          const start=tokens[i].index,end=tokens[i+1].index+tokens[i+1][0].length;
          if(taken(start,end)||looksUnsafe(start,end))continue;
          const raw=s.slice(start,end),left=s.slice(0,start),right=s.slice(end);
          const before=occupied.some(([,b])=>b<=start&&/^[\s,;:.]+$/u.test(s.slice(b,start)))||/(?:^|[,;:.\n])\s*$/u.test(left);
          const after=occupied.some(([a])=>a>=end&&/^[\s,;:.]+$/u.test(s.slice(end,a)))||/^\s*(?:[,;:.\n]|$)/u.test(right);
          if(before&&after&&!/(?:напарник|майстер|мастер|сусід|сосед|замість|вместо|не)\s*$/iu.test(left)&&looksLikeShortName(raw))pairs.push(formatName(raw));
        }
        const uniquePairs=[...new Set(pairs)];
        if(uniquePairs.length===1){fields.clientName=uniquePairs[0];warnings.add('звірте ПІБ без по батькові');}
        if(uniquePairs.length>1)warnings.add(labels.clientName);
      }
    }
    if(fields.contractNumber&&fields.type!=='Ремонт'){delete fields.contractNumber;warnings.add(labels.contractNumber);}
    if(!fields.city&&(fields.house||fields.apartment||explicitStreet.length))warnings.add(labels.city);
    if(!fields.street&&(fields.house||fields.apartment))warnings.add(labels.street);
    return empty();
  }

  function readBook(){
    try{return MTAddressBook.validate(settings.addressBook);}catch{return null;}
  }
  function draftOptions(kind,{city,street,query,selectedCity}={}){
    const book=readBook();
    const towns=(book?.cities||[]).filter(x=>x.active);
    const town=locate(towns,city,cityKey,selectedCity).item;
    const entries=kind==='city'?towns:(book?.streets||[]).filter(x=>x.active&&x.cityId===town?.id);
    const match=locate(entries,query||(kind==='city'?city:street),kind==='city'?cityKey:streetKey);
    return (match.item?[match.item]:match.options).slice(0,5);
  }
  function draftAddressIssue(state){
    const q=state._voiceAddressQueries||{};
    if(!state.city&&!state.street&&!state.house&&!state.apartment&&!q.city&&!q.street)return '';
    const selection=state._voiceAddressSelection||{};
    const {city,street}=resolveAddress(state,readBook(),selection);
    if(!city.item)return 'city';
    if(state._voiceStreetNeedsPick&&state.street||!street.item&&(state.street||state.house||state.apartment||q.street))return 'street';
    return '';
  }
  function validateDraftAddress(state){
    if(!state.city&&!state.street){
      if(state.house||state.apartment)return false;
      delete state.cityId;delete state.streetId;return true;
    }
    if(!state.city || (!state.street&&(state.house||state.apartment))||state._voiceStreetNeedsPick&&state.street)return false;
    const book=readBook();
    const previous=state._voiceAddressSelection||{};
    // Honor a selection made from the list, not an ID from a stale or edited label.
    const city=book?.cities?.find(i=>i.id===previous.city&&dirKey(i.name)===dirKey(state.city));
    const street=book?.streets?.find(i=>i.id===previous.street&&dirKey(i.name)===dirKey(state.street));
    const resolved=resolveAddress(state,book,{city:city?.id,street:street?.id});
    if(!resolved.city.item||(state.street&&!resolved.street.item))return false;
    state.city=resolved.city.item.name;
    if(state.street){
      state.street=resolved.street.item.name;
      state.cityId=resolved.city.item.id;state.streetId=resolved.street.item.id;
    }else{delete state.cityId;delete state.streetId;}
    state.address=[[state.street,state.house].filter(Boolean).join(' '),state.apartment?'кв. '+state.apartment:''].filter(Boolean).join(', ');
    return true;
  }

  function open(){
    // Kept for isolated tests and legacy draft validation, not a production entry point.
    if(typeof mtTicketVoiceEntryEnabled!=='function'||!mtTicketVoiceEntryEnabled())return;
    if(formTouchedByUser){
      syncFormToState();
      if(hasUnsavedChanges()){showToast('Спочатку збережіть або закрийте попередню чернетку');return;}
    }
    const voiceFormSession=formSessionId;
    let dispose=()=>{},testMode=false;
    try{testMode=sessionStorage.getItem('mtVoiceTest')==='1';}catch{/* no test entry */}
    openModal('Голосова заявка', `
      <div class="ticket-voice-fields">
        <div class="ticket-voice-fields" id="ticketVoiceMain">
          <label for="ticketVoiceText">Текст заявки</label>
          <textarea id="ticketVoiceText" rows="4" maxlength="2500" autocomplete="off" placeholder="Натисніть мікрофон на клавіатурі або введіть текст."></textarea>
          <p class="ticket-voice-hint">Текст розбирається на пристрої. Без інтернету також можна набрати або вставити текст.</p>
          <button type="button" class="btn btn-accent btn-block" id="ticketVoiceApply">Відкрити чернетку</button>
          <div class="ticket-voice-controls">
            <button type="button" class="btn ticket-voice-mic" id="ticketVoiceRecord" aria-pressed="false">
              <span id="ticketVoiceRecordIcon" aria-hidden="true">🎙</span><span id="ticketVoiceRecordLabel">Почати диктування</span>
            </button>
            <button type="button" class="btn btn-icon ticket-voice-gear" id="ticketVoiceGear" aria-label="Налаштування диктування" title="Налаштування диктування">⚙</button>
          </div>
          <div role="status" id="ticketVoiceStatus" class="ticket-voice-status">Або скористайтеся мікрофоном застосунку. Дочекайтеся «Говоріть».</div>
          <details class="hidden" id="ticketVoiceDetails">
            <summary>Розпізнані поля: <span id="ticketVoiceCount"></span></summary>
            <ul id="ticketVoicePreview" class="ticket-voice-preview"></ul>
          </details>
          <div id="ticketVoiceReview" class="ticket-voice-hint" aria-live="polite"></div>

        </div>
        <div class="ticket-voice-fields hidden" id="ticketVoiceSettings">
          <h4>Налаштування диктування</h4>
          <label for="ticketVoiceLang">Мова</label>
          <select id="ticketVoiceLang"><option value="uk-UA">Українська</option><option value="ru-RU">Російська</option></select>
          <label for="ticketVoiceMode">Розпізнавання</label>
          <select id="ticketVoiceMode"><option value="local">На телефоні</option><option value="online">Онлайн через браузер</option></select>
          <p class="ticket-voice-hint" id="ticketVoiceModeHelp"></p>
          <button type="button" class="btn hidden" id="ticketVoicePack">Завантажити мовний пакет</button>
          <div role="status" class="ticket-voice-hint" id="ticketVoiceSettingsStatus"></div>
          ${testMode?'<button type="button" class="btn btn-sm btn-ghost" id="ticketVoiceExample">Вставити тестовий приклад</button>':''}
          <div class="ticket-voice-controls">
            <button type="button" class="btn btn-accent" id="ticketVoiceSaveSettings">Зберегти</button>
            <button type="button" class="btn btn-ghost" id="ticketVoiceBackSettings">Назад</button>
          </div>
        </div>
      </div>`,{
      onClose:()=>{dispose();closeModal();},
      onOpen:body=>{
        const el=id=>body.querySelector('#ticketVoice'+id);
        const host=body.firstElementChild,lang=el('Lang'),mode=el('Mode'),input=el('Text'),record=el('Record'),pack=el('Pack'),status=el('Status'),apply=el('Apply'),gear=el('Gear');
        const preferenceKey='mtTicketVoicePrefsV2';
        let prefs={lang:'uk-UA',mode:'local'};
        try{
          const saved=JSON.parse(localStorage.getItem(preferenceKey)||'null');
          if(saved)prefs={lang:saved.lang==='ru-RU'?'ru-RU':'uk-UA',mode:saved.mode==='online'?'online':'local'};
        }catch{/* local mode remains default */}
        const NativeRec=[root.SpeechRecognition,root.webkitSpeechRecognition].find(x=>typeof x?.available==='function')||root.SpeechRecognition||root.webkitSpeechRecognition;let Rec=NativeRec;
        const chooseRec=(language,local)=>local&&root.MTLocalSpeech?root.MTLocalSpeech.pickRecognition(language,NativeRec):Promise.resolve(NativeRec);
        let disposed=false,session=null,timer,limit, generation=0, packageBusy=false, last=parse(''), resolved={}, canApply=false;
        const languageOptions=lang=>({langs:[lang],processLocally:true,quality:'dictation'});
        function preview(){
          const book=readBook(),catalog=getWorkTypesConfig();
          last=draftFromLocalText(input.value,book,catalog,getEquipmentConfig(),getCableTypesConfig(),{safeCorrections:true});
          const fields={...last.fields},list=el('Preview');
          const warnings=[...last.unresolved,...last.hints];
          list.replaceChildren();
          resolved=resolveAddress(fields,book,last.addressSelection);
          if(resolved.hasAddress){
            if(resolved.city.item)fields.city=resolved.city.item.name;
            else warnings.push(labels.city);
            if(resolved.street.item){
              fields.street=resolved.street.item.name;
              if(resolved.street.corrected)warnings.push('вулиця звірена з довідником');
            }
            else if(fields.street||fields.house||fields.apartment)warnings.push(labels.street);
          }
          last.fields=fields;
          last.hints=[...new Set(warnings)];
          for(const [key,value] of Object.entries(fields)){
            const li=document.createElement('li');li.textContent=labels[key]+': '+value;list.appendChild(li);
          }
          for(const id of last.workIds){
            const work=catalog.find(w=>w.id===id);
            if(work){const li=document.createElement('li');li.textContent='Робота: '+work.label;list.appendChild(li);}
          }
          for(const c of last.cables){
            const li=document.createElement('li');li.textContent='Кабель: '+c.meters+' м';list.appendChild(li);
          }
          for(const item of last.items){
            const equipment=getEquipmentConfig().find(w=>w.id===item.id);
            if(equipment){const li=document.createElement('li');li.textContent='Обладнання: '+equipment.label+' · '+item.price+' грн';list.appendChild(li);}
          }
          el('Details').classList.toggle('hidden',!list.children.length);
          el('Count').textContent=String(list.children.length);
          el('Review').textContent=last.privateBlocked?'Приберіть логін або пароль із тексту перед заповненням.':'';
          canApply=!session&&!last.privateBlocked&&!!list.children.length;
          apply.disabled=!!session;
          return canApply;
        }
        let phase='ready';
        function showPhase(next,message){
          phase=next;record.dataset.phase=next;status.dataset.phase=next;
          el('RecordIcon').textContent=next==='listening'?'●':next==='starting'||next==='processing'?'…':'🎙';
          el('RecordLabel').textContent=next==='listening'?'Зупинити запис':next==='starting'?'Запускаю мікрофон…':next==='processing'?'Розпізнаю…':'Почати диктування';
          record.setAttribute('aria-pressed',String(next==='listening'));
          record.disabled=next==='processing';gear.disabled=!!session;
          status.textContent=message;
        }
        function idle(message, fallback=false){
          clearTimeout(timer);clearTimeout(limit);session=null;
          showPhase(fallback?'error':'ready',message);preview();
        }
        function abort(message, fallback=false){
          generation++;const rec=session?.rec;idle(message,fallback);
          if(rec){try{rec.abort();}catch{/* already ended */}}
        }
        function alive(number){return !disposed&&host.isConnected&&number===generation;}
        function processing(number){
          if(!alive(number))return;
          clearTimeout(timer);clearTimeout(limit);showPhase('processing','Запис завершено. Розпізнаю текст…');
          timer=setTimeout(()=>{if(alive(number))abort('Не вдалося завершити запис. Спробуйте ще раз.',true);},12000);
        }
        async function begin(){
          if(disposed||packageBusy||phase==='processing')return;
          if(session){
            const rec=session.rec,number=generation;
            if(rec){processing(number);try{rec.stop();}catch{abort('Запис зупинено.');}}
            else abort('Запис скасовано.');
            return;
          }
          const allowRemote=prefs.mode==='online';
          if(allowRemote&&navigator.onLine===false){idle('Немає інтернету. Можна вставити текст або скористатися мікрофоном клавіатури, якщо він працює офлайн.',true);return;}
          const number=++generation;session={rec:null,base:input.value.trim(),parts:new Map(),lastApplied:input.value,hasFinal:false};
          showPhase('starting','Зачекайте: мікрофон ще не слухає.');preview();
          timer=setTimeout(()=>{if(alive(number))abort('Мікрофон не відповів. Перевірте дозволи або введіть текст.',true);},allowRemote?8500:45000);
          try{
            Rec=await chooseRec(prefs.lang,!allowRemote);if(!alive(number))return;
            if(!Rec){abort('Браузер не має вбудованого диктування.',true);return;}
            const rec=new Rec();
            if(!allowRemote){
              if(!('processLocally' in rec)||typeof Rec.available!=='function'){abort('Локальне диктування недоступне. Режим можна змінити в ⚙.',true);return;}
              const availability=await Rec.available(languageOptions(prefs.lang));
              if(!alive(number))return;
              if(availability!=='available'){
                abort(availability==='downloadable'?'Завантажте мовний пакет у Налаштування → Голос офлайн.':availability==='downloading'?'Мовний пакет ще завантажується.':'Локального пакета немає. Введіть або вставте текст — поля заповняться без інтернету.',true);return;
              }
              rec.processLocally=true;
            }
            if(!alive(number))return;
            rec.lang=prefs.lang;rec.continuous=false;rec.interimResults=true;rec.maxAlternatives=1;session.rec=rec;
            const audioReady=()=>{
              if(!alive(number)||phase!=='starting')return;
              clearTimeout(timer);showPhase('listening','Говоріть, мікрофон слухає.');
              limit=setTimeout(()=>{if(alive(number))begin();},45000);
            };
            rec.onaudiostart=audioReady;rec.onspeechstart=audioReady;
            rec.onaudioend=()=>{if(alive(number)&&phase==='listening')processing(number);};
            rec.onresult=event=>{
              if(!alive(number)||!session)return;
              audioReady();
              const results=Array.from(event.results||[]);
              for(const key of session.parts.keys())if(key>=results.length)session.parts.delete(key);
              for(let i=0;i<results.length;i++){
                const t=String(results[i]?.[0]?.transcript||'').trim();
                if(t)session.parts.set(i,{text:t,final:results[i]?.isFinal===true});
              }
              const parts=[...session.parts].sort((a,b)=>a[0]-b[0]).map(pair=>pair[1]);
              const dictated=parts.map(part=>part.text).join(' ');
              session.hasFinal=parts.length>0&&parts.every(part=>part.final);
              if(input.value===session.lastApplied){
                input.value=[session.base,dictated].filter(Boolean).join('\n').slice(0,2500);
                session.lastApplied=input.value;
              }
            };
            rec.onerror=event=>{if(alive(number))abort(event.error==='not-allowed'?'Дозвольте мікрофон у браузері або скористайтеся клавіатурою.':'Не вдалося розпізнати мовлення. Спробуйте ще раз або введіть текст.',true);};
            rec.onend=()=>{
              if(!alive(number))return;
              const hadText=!!input.value.trim();generation++;
              idle(hadText?'Перевірте розпізнаний текст.':'Мікрофон не повернув текст. Спробуйте ще раз або вставте текст.',!hadText);
              // Keep the text editable even after browser recognition finishes.
              if(hadText&&!canApply&&!last.privateBlocked)status.textContent='Не вдалося визначити поля. Можна відкрити чернетку й доповнити її вручну.';
            };
            rec.start();
          }catch{if(alive(number))abort('Мікрофон не запустився. Спробуйте клавіатуру.',true);}
        }
        record.onclick=()=>begin();
        let packCheck=0;
        async function refreshSettings(){
          const check=++packCheck,chosen=lang.value;
          el('ModeHelp').textContent=mode.value==='online'?'Аудіо може передаватися сервісу браузера. Не диктуйте паролі.':'Аудіо обробляється на телефоні за наявності мовного пакета.';
          pack.classList.add('hidden');el('SettingsStatus').textContent='';
          if(mode.value!=='local')return;
          Rec=await chooseRec(chosen,true);if(disposed||check!==packCheck)return;
          if(typeof Rec?.available!=='function'){
            el('SettingsStatus').textContent='Цей браузер не підтримує локальне диктування. Поле тексту працює без мережі.';
            return;
          }
          try{
            const state=await Rec.available(languageOptions(chosen));
            if(disposed||check!==packCheck)return;
            if(state==='downloadable'&&typeof Rec.install==='function'&&Rec!==root.MTLocalSpeech?.Recognition)pack.classList.remove('hidden');
            el('SettingsStatus').textContent=({
              available:'Мовний пакет готовий. Перевірте диктування в режимі польоту.',
              downloadable:'Завантажте пакет один раз з інтернетом: Налаштування → Голос офлайн.',
              downloading:'Мовний пакет завантажується.',
              unavailable:'Для цієї мови браузер не пропонує пакет. Можна ввести або вставити текст.'
            })[state]||'Стан мовного пакета невідомий.';
          }catch{
            if(!disposed&&check===packCheck)el('SettingsStatus').textContent='Браузер не дозволив перевірити пакет. Спробуйте відкрити застосунок у звичайній вкладці Chrome.';
          }
        }
        function closeSettings(focus=true){
          packCheck++;el('Settings').classList.add('hidden');el('Main').classList.remove('hidden');
          if(focus)record.focus();
        }
        gear.onclick=()=>{
          if(session)return;
          lang.value=prefs.lang;mode.value=prefs.mode;
          el('Main').classList.add('hidden');el('Settings').classList.remove('hidden');
          refreshSettings();lang.focus();
        };
        lang.onchange=refreshSettings;mode.onchange=refreshSettings;
        el('BackSettings').onclick=()=>closeSettings();
        el('SaveSettings').onclick=()=>{
          const next={lang:lang.value==='ru-RU'?'ru-RU':'uk-UA',mode:mode.value==='online'?'online':'local'};
          try{localStorage.setItem(preferenceKey,JSON.stringify(next));}catch{el('SettingsStatus').textContent='Не вдалося зберегти налаштування.';return;}
          prefs=next;closeSettings();
          showPhase('ready',prefs.mode==='online'?'Онлайн-диктування збережено. Натисніть мікрофон.':'Налаштування збережено. Натисніть мікрофон.');
        };
        pack.onclick=async ()=>{
          if(session||packageBusy)return;
          const chosen=lang.value;packageBusy=true;lang.disabled=true;mode.disabled=true;pack.disabled=true;
          el('SettingsStatus').textContent='Завантажую мовний пакет…';
          try{const ok=await Rec.install(languageOptions(chosen));if(!disposed){if(ok)await refreshSettings();else el('SettingsStatus').textContent='Не вдалося завантажити пакет.';}}
          catch{if(!disposed)el('SettingsStatus').textContent='Не вдалося завантажити пакет.';}
          finally{packageBusy=false;if(!disposed){lang.disabled=false;mode.disabled=false;pack.disabled=false;}}
        };
        input.oninput=()=>{if(session)abort('Текст відредаговано вручну.');el('Details').classList.add('hidden');el('Review').textContent='';};
        const example=el('Example');
        if(example)example.onclick=()=>{
          if(session)abort('Запис зупинено.');
          input.value='Дніпро, вулиця Тестова 7, заміна анушки, пайка оптики, ремонт, ПІБ Іван Тестовий, MAC AA1234567890, оплата готівкою';
          closeSettings(false);
          showPhase('ready','Вставлено тестовий приклад. Це не запис.');
          preview();
        };
        const visibility=()=>{if(document.hidden&&session)abort('Запис зупинено.');};
        document.addEventListener('visibilitychange',visibility);
        const observer=new MutationObserver(()=>{if(!host.isConnected)dispose();});
        observer.observe(document.getElementById('modalRoot'),{childList:true});
        dispose=()=>{if(disposed)return;disposed=true;abort('');observer.disconnect();document.removeEventListener('visibilitychange',visibility);};
        function openDraft(){
          if(disposed)return;
          if(formSessionId!==voiceFormSession||formTouchedByUser&&hasUnsavedChanges()){
            status.textContent='Інша чернетка вже відкрита. Текст залишено тут.';
            return;
          }
          const matched=preview();
          if(session||!input.value.trim()||last.privateBlocked){
            status.textContent=!input.value.trim()?'Немає тексту. Натисніть «Диктувати» або введіть текст.':
              last.privateBlocked?'Перед заповненням приберіть логін або пароль.':'Зачекайте завершення запису.';
            if(!session)input.focus();
            return;
          }
          const transcript=input.value.trim();
          const prefill={...last.fields};
          const type=prefill.type||'';delete prefill.type;
          const fees={};
          for(const k of ['callFee','tariff'])if(Object.hasOwn(prefill,k)){fees[k]=prefill[k];delete prefill[k];}
          if(type==='Інше'&&prefill.note){prefill.otherNote=prefill.note;delete prefill.note;}
          prefill._voiceDirectoryOnly=true;
          prefill.callFee=0;prefill.baseCallFee=0;prefill.tariff=0;
          if(last.cables.length&&type!=='Інше'){
            const picked=new Map(last.cables.map(c=>[c.id,c]));
            prefill.cables=getCableTypesConfig().map(c=>({...c,meters:0,...picked.get(c.id)}));
          }
          prefill._voiceAddressSelection={city:resolved.city.item?.id,street:resolved.street.item?.id};
          prefill._voiceReview=[...last.hints.filter(x=>x!==labels.city&&x!==labels.street),...(!type?[labels.type]:[]),...(!prefill.payment?[labels.payment]:[]),...(!Object.hasOwn(fees,'callFee')&&!Object.hasOwn(fees,'tariff')?['виїзд і тариф не додані']:[])];
          if(type==='Інше'&&(last.items.length||last.workIds.length||last.cables.length)){
            prefill._voiceReview.push('роботи й матеріали не застосовано до типу «Інше»');
          }
          if(type==='Підключення'&&last.items.some(x=>x.id==='onu'&&x.price>0)){
            prefill._voiceReview.push('ONU при підключенні рахується за звичайними правилами форми');
          }
          if(type==='Інше'&&last.workIds.length){
            const names=getWorkTypesConfig().filter(w=>last.workIds.includes(w.id)).map(w=>w.label);
            prefill.otherNote=[prefill.otherNote,...names].filter(Boolean).join('; ');
          }
          if(type!=='Інше'&&last.workIds.length){
            const pickedWork=new Map(last.work.map(w=>[w.id,w]));
            prefill.presetWorks=getWorkTypesConfig().map(w=>({...w,qty:1,...pickedWork.get(w.id),checked:pickedWork.has(w.id)}));
            prefill.tags=prefill.presetWorks.filter(w=>w.checked).map(w=>catalogTagFor(w.label)).filter(Boolean);
          }
          if(type!=='Інше'&&last.items.length){
            const picked=new Map(last.items.map(({id,price})=>[id,price]));
            prefill.equipment=getEquipmentConfig().map(w=>({...w,checked:picked.has(w.id),price:picked.get(w.id)??w.price}));
            prefill.tags=[...new Set([...(prefill.tags||[]),...prefill.equipment.filter(w=>w.checked).map(w=>catalogTagFor(w.label)).filter(Boolean)])];
          }
          dispose();startNewTicketFlow(type,prefill,null);
          Object.defineProperty(calcState,'_voiceAddressQueries',{value:{...last.addressQueries},configurable:true});
          mtRefreshVoiceAddressReview();
          const voiceText=document.getElementById('voiceDraftTranscript');
          if(voiceText){
            voiceText.querySelector('textarea').value=transcript;
            voiceText.classList.remove('hidden');
            voiceText.open=!matched;
          }
          for(const [k,value] of Object.entries(fees)){
            const field=document.getElementById('f_'+k);
            field.value=String(value);
            field.dispatchEvent(new Event('input',{bubbles:true}));
          }
          formTouchedByUser=true;
          syncFormToState();
        }
        apply.onclick=openDraft;
        preview();
      }
    });
  }
  root.MTTicketVoice=Object.freeze({parse,draftFromText,draftFromLocalText,resolveAddress,validateDraftAddress,draftOptions,draftAddressIssue,open});
})(globalThis);
