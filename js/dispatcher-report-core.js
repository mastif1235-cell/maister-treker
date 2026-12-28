/* Shared, pure dispatcher contract. Loaded by the PWA and bundled into the
   SEPARATE report GAS project. No storage, network, AI or legacy sync writes. */
(function(root){
  'use strict';
  const FIELDS=Object.freeze(('ticket_id work_date work_time work_type work_category city street house apartment address_display materials_display mac_onu partner_display payment_type amount total dispatcher_comment onu_used onu_replacement router_used payment_cash payment_cashless payment_free_amount payment_free_count updated_at source_version source_hash').split(' '));
  const NUMBERS=new Set('amount total onu_used onu_replacement router_used payment_cash payment_cashless payment_free_amount payment_free_count source_version'.split(' '));
  const COUNTS=new Set(['onu_used','onu_replacement','router_used','payment_free_count']);
  const PRIVATE=/(?:masterNote|privateNote|private\s+notes?|приватн[а-яіїєґ\s]*(?:заметка|примітка)|password|пароль|login|лог[іи]н|bearer|token|токен|secret|секрет|local[-_ ]only|private\s+(?:photo|url)|diagnostics?|діагностика\s+мережі|internal[-_ ]only|fullDataJson)/iu;
  const SENSITIVE=/(?:geo(?:lat|lng|link|location)?|latitude|longitude|(?<![\p{L}])(?:lat|lng|location)(?![\p{L}])|координат[ыи]|геолокац[іяи]|ONU\s*signal|onuSignal|signal(?:_before|_after|\s+before|\s+after)?|optical\s+(?:level|power)|сигнал\s*(?:onu|ону)|dBm|https?:\/\/|www\.)/iu;
  const MONEY_MAX=1e9;
  // User-held UNKNOWN physical decisions: exclude only from confirmed repair
  // statistics, preserving the historical row, card and hash byte-for-byte.
  const HISTORICAL_UNRESOLVED_ONU_IDS=Object.freeze(['cca10ba0-41a2-4571-ac3c-02b57e2a19bc','1774458317609']);
  const MATERIAL_FIELD='materials_json';
  const PRESENTATION_FIELDS=Object.freeze(['contract_number','service_fee','tariff_amount','client_name','client_phone','works_display']);
  function isOnuEquipment(item){return item.id==='onu'||(!item.id&&/^(?:ONU|ONT|ОНУ)$/iu.test(String(item.label||'').trim()));}
  const ALL_FIELDS=Object.freeze([...FIELDS,MATERIAL_FIELD,...PRESENTATION_FIELDS]);
  function fail(code){const e=new Error(code);e.code=code;throw e;}
  function lineAmount(q,p){
    const product=Math.round(Number(q)*1000)*Math.round(Number(p)*100);
    if(!Number.isSafeInteger(product)||product<0||product>1e13)fail('INVALID_NUMBER');
    return Math.floor((product+500)/1000)/100;
  }
  function materialJSON(entries,aggregate=false){
    const grouped=new Map();
    for(const e of entries){
      const label=String(e.label||'').normalize('NFKC').trim().replace(/\s+/gu,' '),quantity=Number(e.quantity),unit=e.unit;
      if(!label||label.length>160||sanitize(label)!==label||/[\r\n\u0000-\u001f]/u.test(label)||/^\s*[=+@-]/u.test(label)||PRIVATE.test(label)||SENSITIVE.test(label))fail('PRIVACY_REJECTED');
      if(!['шт.','м'].includes(unit)||!Number.isFinite(quantity)||quantity<=0||quantity>MONEY_MAX||(unit==='шт.'&&!Number.isSafeInteger(quantity)))fail('INVALID_MATERIAL');
      if(e.unit_price!==undefined&&(typeof e.unit_price!=='number'||!Number.isFinite(e.unit_price)||e.unit_price<0||e.unit_price>MONEY_MAX))fail('INVALID_MATERIAL');
      const price=Math.round((e.unit_price||0)*100)/100;
      const key=JSON.stringify([label,unit,price]),old=grouped.get(key);
      grouped.set(key,{label,quantity:Math.round(((old?.quantity||0)+quantity)*1e6)/1e6,unit,...(price?{unit_price:price}:{})});
    }
    if(!aggregate&&grouped.size>100)fail('INVALID_MATERIAL');
    const result=JSON.stringify([...grouped.values()].sort((a,b)=>a.label<b.label?-1:a.label>b.label?1:a.unit<b.unit?-1:a.unit>b.unit?1:(a.unit_price||0)-(b.unit_price||0)));
    if(!aggregate&&result.length>20000)fail('INVALID_MATERIAL');return result;
  }
  function readMaterials(value){
    if(typeof value!=='string'||value.length>20000)fail('INVALID_MATERIAL');
    let entries;try{entries=JSON.parse(value);}catch(_){fail('INVALID_MATERIAL');}
    if(!Array.isArray(entries)||entries.length>100||entries.some(e=>!e||typeof e!=='object'||Array.isArray(e)||!['label,quantity,unit','label,quantity,unit,unit_price'].includes(Object.keys(e).sort().join(','))||typeof e.label!=='string'||typeof e.quantity!=='number'))fail('INVALID_MATERIAL');
    // Producers omit zero prices. Also accept an explicit stored zero without
    // rewriting its bytes/hash; grouping still treats it as the no-price group.
    const stored=entries.map(e=>({label:e.label,quantity:e.quantity,unit:e.unit,...(e.unit_price!==undefined?{unit_price:e.unit_price}:{})}));
    const normalized=stored.map(({unit_price,...e})=>({...e,...(unit_price?{unit_price}:{})}));
    if(JSON.stringify(stored)!==value||materialJSON(entries)!==JSON.stringify(normalized))fail('INVALID_MATERIAL');return entries;
  }
  function dateKey(value){
    const s=String(value||'');
    // Explicit parsing, never browser-locale dependent.
    let y,mo,d;if(/^\d{4}-/.test(s)){[y,mo,d]=s.split('-').map(Number);}else if(/^\d{2}\.\d{2}\.\d{4}$/.test(s)){[d,mo,y]=s.split('.').map(Number);}else fail('INVALID_DATE');
    const dt=new Date(Date.UTC(y,mo-1,d));if(y<2000||y>2100||dt.getUTCFullYear()!==y||dt.getUTCMonth()!==mo-1||dt.getUTCDate()!==d)fail('INVALID_DATE');
    return dt.toISOString().slice(0,10);
  }
  function timeKey(value){const s=String(value||'');if(!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(s))fail('INVALID_TIME');return s;}
  function sanitize(value){
    let privateBlock=false;
    return String(value||'').replace(/\r\n?/g,'\n').split('\n').map(line=>{
      if(/(?:masterNote|privateNote|приватн[а-яіїєґ\s]*(?:заметка|примітка))/iu.test(line)){privateBlock=true;return '';}
      if(privateBlock)return '';
      // Remove credential-labelled remainder conservatively. Never forward
      // an unknown private value just because its key was omitted.
      let s=line.replace(/(?:password|пароль|login|лог[іи]н|bearer|token|токен|secret|секрет|local[-_ ]only|private\s+(?:photo|url)|diagnostics?|internal[-_ ]only|fullDataJson)\s*[:=]?[^\n]*/iu,'');
      s=s.replace(/https?:\/\/[^\s<>]+|www\.[^\s<>]+/giu,'');
      const number='[-+]?\\d+(?:[.,]\\d+)?';
      s=s.replace(new RegExp('(?:geo(?:lat|lng|accuracy|timestamp)|latitude|longitude|\\blat|\\blng|\\blon)\\s*[:=]?\\s*'+number,'giu'),'');
      s=s.replace(new RegExp('(?:geo(?:location)?|location|GPS|геолокац[іяи]|координат[ыи]|lat\\s*/\\s*lng)\\s*[:=]?\\s*'+number+'\\s*[,;/]\\s*'+number,'giu'),'');
      s=s.replace(new RegExp('(?:ONU\\s*signal|onuSignal(?:Before|After)?|signal(?:_before|_after|\\s+before|\\s+after)?|optical\\s+(?:level|power)|(?:сигнал|рівень|уровень)\\s*(?:ONU|ОНУ)?)(?:\\s*(?:before|after|до|после|після))?\\s*[:=]?\\s*'+number+'(?:\\s*dBm)?(?:\\s*[,;→]\\s*(?:before|after|до|после|після)\\s*[:=]?\\s*'+number+'(?:\\s*dBm)?)*','giu'),'');
      s=s.replace(new RegExp(number+'\\s*dBm','giu'),'');
      s=s.replace(/(?:phone|телефон|тел)\s*[:=]\s*[+\d ()-]+/giu,'');
      s=s.replace(/(?:\s*[,;—–]\s*){2,}/g,', ').replace(/^[\s,;—–]+|[\s,;—–]+$/g,'').replace(/:\s*[,;]/g,':').replace(/[ \t]{2,}/g,' ').trim();
      // Fail closed on a sensitive fragment not covered by the normalizer.
      return PRIVATE.test(s)||SENSITIVE.test(s)?'':s;
    }).filter(Boolean).join('\n');
  }
  function sanitizeComment(value){
    // Only public notes: keep material labels/counters and their sanitizer
    // unchanged. Unlabelled phones cannot bypass the contact allowlist.
    return sanitize(value).replace(/(?<![\p{L}\d])\+?\d(?:[ ()-]*\d){6,14}(?![\p{L}\d])/gu,'').replace(/[ \t]{2,}/g,' ').trim();
  }
  function validate(dto){
    if(!dto||typeof dto!=='object'||Array.isArray(dto))fail('INVALID_DTO');
    if(Object.keys(dto).some(k=>!ALL_FIELDS.includes(k))||FIELDS.some(k=>!Object.prototype.hasOwnProperty.call(dto,k)))fail('UNKNOWN_OR_MISSING_FIELD');
    const out={};
    for(const k of FIELDS){
      const v=dto[k];
      if(NUMBERS.has(k)){
        if(typeof v!=='number'||!Number.isFinite(v)||v<0||v>(k==='source_version'?Number.MAX_SAFE_INTEGER:MONEY_MAX)||COUNTS.has(k)&&!Number.isSafeInteger(v))fail('INVALID_NUMBER');out[k]=v;
      }else{
        if(typeof v!=='string'||v.length>(k==='dispatcher_comment'||k==='materials_display'?4000:500)||/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(v))fail('INVALID_TEXT');
        if(PRIVATE.test(v)||SENSITIVE.test(v))fail('PRIVACY_REJECTED');out[k]=v;
      }
    }
    if(Object.prototype.hasOwnProperty.call(dto,MATERIAL_FIELD)){readMaterials(dto.materials_json);out.materials_json=dto.materials_json;}
    for(const k of PRESENTATION_FIELDS){
      if(!Object.prototype.hasOwnProperty.call(dto,k))continue;
      const v=dto[k];
      if(k==='works_display'){
        if(typeof v!=='string'||!v||v.length>4000||sanitizeComment(v)!==v||/^\s*[=+@-]/u.test(v)||/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/u.test(v))fail('PRIVACY_REJECTED');
      }else if(k==='contract_number'){
        if(typeof v!=='string'||!/^[\p{L}\p{N}][\p{L}\p{N} ./_-]{0,79}$/u.test(v))fail('INVALID_CONTRACT');
        if(PRIVATE.test(v)||SENSITIVE.test(v))fail('PRIVACY_REJECTED');
      }else if(k==='client_name'){
        if(typeof v!=='string'||v!==v.trim()||!/^[\p{L}][\p{L}\p{M} .'’ʼ-]{0,159}$/u.test(v))fail('INVALID_CLIENT_NAME');
        if(PRIVATE.test(v)||SENSITIVE.test(v))fail('PRIVACY_REJECTED');
      }else if(k==='client_phone'){
        // A leading + is allowed ONLY in this typed phone field, never in
        // arbitrary spreadsheet text. Preserve the saved readable spelling.
        if(typeof v!=='string'||v!==v.trim()||v.length>40||!/^\+?[\d(][\d ()-]*$/.test(v)||!/^(?:\D*\d){7,15}\D*$/.test(v))fail('INVALID_CLIENT_PHONE');
      }else if(typeof v!=='number'||!Number.isFinite(v)||v<=0||v>MONEY_MAX)fail('INVALID_NUMBER');
      out[k]=v;
    }
    if(!/^[\p{L}\p{N}_:.@-]{1,128}$/u.test(out.ticket_id))fail('INVALID_ID');
    if(dateKey(out.work_date)!==out.work_date)fail('INVALID_DATE');timeKey(out.work_time);
    if(!['connection','repair','other'].includes(out.work_category))fail('INVALID_CATEGORY');
    if(out.mac_onu&&!/^(?:[\da-f]{12}|(?:[\da-f]{2}[:-]){5}[\da-f]{2}|(?:[\da-f]{4}\.){2}[\da-f]{4})$/iu.test(out.mac_onu))fail('INVALID_MAC');
    if(!/^[a-f\d]{64}$/.test(out.source_hash)||!Number.isSafeInteger(out.source_version)||out.source_version<1)fail('INVALID_VERSION');
    if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(out.updated_at)||!Number.isFinite(Date.parse(out.updated_at))||new Date(out.updated_at).toISOString()!==out.updated_at)fail('INVALID_UPDATED_AT');
    if(out.onu_replacement>out.onu_used)fail('INVALID_COUNTERS');
    const cents=x=>Math.round(x*100);
    if([out.payment_cash,out.payment_cashless,out.total,out.amount,out.payment_free_amount].some(x=>cents(x)/100!==x)||
       cents(out.payment_cash)+cents(out.payment_cashless)!==cents(out.total)||out.amount!==out.total)fail('PAYMENT_MISMATCH');
    if(out.payment_free_count>1)fail('INVALID_COUNTERS');
    return out;
  }
  function content(dto){const out={};for(const k of ALL_FIELDS)if(!['source_version','source_hash','updated_at'].includes(k)&&dto[k]!==undefined)out[k]=dto[k];return JSON.stringify(out);}
  function weekKey(day){const dt=new Date(day+'T00:00:00Z');dt.setUTCDate(dt.getUTCDate()-(dt.getUTCDay()+6)%7);return dt.toISOString().slice(0,10);}
  function sorted(rows){return rows.filter(r=>!r.deleted_at).slice().sort((a,b)=>b.work_date.localeCompare(a.work_date)||b.work_time.localeCompare(a.work_time)||(a.ticket_id<b.ticket_id?-1:a.ticket_id>b.ticket_id?1:0));}
  function stats(rows){
    const s={ticket_count:rows.length,connections:0,repairs:0,other:0,onu_used:0,onu_replacement:0,router_used:0,total:0,payment_cash:0,payment_cashless:0,payment_free_amount:0,payment_free_count:0,working_days:new Set(rows.map(r=>r.work_date)).size};
    const moneyFields=['total','payment_cash','payment_cashless','payment_free_amount'];
    for(const r of rows){s[r.work_category==='connection'?'connections':r.work_category==='repair'?'repairs':'other']++;for(const k of ['onu_used','onu_replacement','router_used','total','payment_cash','payment_cashless','payment_free_amount','payment_free_count'])s[k]+=moneyFields.includes(k)?Math.round(r[k]*100):r[k];}
    for(const k of moneyFields)s[k]/=100;
    // Structured usage is canonical. Only rows predating this optional field
    // fall back to their physical counters; never parse display text or notes.
    const materials=[];
    for(const r of rows){
      if(r.materials_json!==undefined)materials.push(...readMaterials(r.materials_json));
      else for(const [key,label] of [['onu_used','ONU'],['router_used','Роутер']])if(r[key]>0)materials.push({label,quantity:r[key],unit:'шт.'});
    }
    s.onu_connection=rows.filter(r=>r.work_category==='connection').reduce((n,r)=>n+r.onu_used,0);
    s.onu_repair=rows.filter(r=>r.work_category==='repair').reduce((n,r)=>n+(HISTORICAL_UNRESOLVED_ONU_IDS.includes(String(r.ticket_id))?0:r.onu_used),0);
    // Keep legacy aggregate properties for read compatibility, but render only
    // the two work-type-specific physical consumption counts.
    s.onu_regular=s.onu_repair;s.onu_total=s.onu_connection+s.onu_repair;
    s.materials=JSON.parse(materialJSON(materials,true));return s;
  }
  function group(rows,key){const m=new Map();for(const r of rows){const k=key(r);if(!m.has(k))m.set(k,[]);m.get(k).push(r);}return m;}
  function money(n){return Number(n).toLocaleString('uk-UA',{maximumFractionDigits:2})+' грн';}
  function displayDate(day){return day.split('-').reverse().join('.');}
  function dayNumbers(list){
    // Deterministic daily наряд numbering (v91.95): chronological order inside
    // the day (work_time ASC, then ticket_id ASC), independent of display
    // order, batch composition, retries, rebuilds and sync history.
    const m=new Map();
    list.slice().sort((a,b)=>a.work_time.localeCompare(b.work_time)||(a.ticket_id<b.ticket_id?-1:a.ticket_id>b.ticket_id?1:0)).forEach((r,i)=>m.set(r.ticket_id,i+1));
    return m;
  }
  function materialLines(s){const materials=s.materials.filter(m=>!isOnuEquipment(m));return materials.length?['📦 Матеріали:',...materials.map(m=>m.label+' — '+m.quantity+' '+m.unit+(m.unit_price?' — '+money(m.unit_price)+(m.unit==='м'?'/м':''):''))]:[];}
  function statsText(title,s){return title+'\n'+statsBody(s);}
  function statsBody(s){return ['📋 Всього нарядів: '+s.ticket_count,'✅ Підключень: '+s.connections,'🛠 Ремонтів: '+s.repairs,'⚙ Інших робіт: '+s.other,
    '📦 ONU на підключеннях — '+s.onu_connection+' шт.','📦 ONU на ремонтах — '+s.onu_repair+' шт.',
    ...materialLines(s),
    '💰 Загальна сума: '+money(s.total),'💵 Готівка: '+money(s.payment_cash),'💳 Безготівка: '+money(s.payment_cashless),'🆓 Безкоштовно: '+s.payment_free_count+' · '+money(s.payment_free_amount),'📅 Робочих днів: '+s.working_days].join('\n');}
  function card(r,n){
    // Display the validated numeric DTO counters; never infer usage from notes.
    const paymentIcon=r.payment_free_count?'🆓':r.payment_cashless?'💳':'💵';
    if(r.work_type==='Інше')return ['📋 Наряд №'+n+' · 🕒 '+r.work_time+' · Інше',r.dispatcher_comment].filter(Boolean).join('\n');
    const structured=r.work_category==='connection'||r.work_category==='repair';
    return ['📋 Наряд №'+n+' · 🕒 '+r.work_time+' · 🛠 '+r.work_type,structured&&r.contract_number&&'📄 Договір №'+r.contract_number,r.address_display?'📍 '+r.address_display:r.city&&'🏙 '+r.city,
      structured&&r.client_name&&'👤 ПІБ: '+r.client_name,structured&&r.client_phone&&'📞 Телефон: '+r.client_phone,r.mac_onu&&'🔢 MAC: '+r.mac_onu,r.partner_display&&'👷 Напарник: '+r.partner_display,
      r.materials_display&&'📦 Матеріали:\n'+r.materials_display,
      r.works_display&&'🛠 Роботи:\n'+r.works_display,
      structured&&r.payment_type!=='Безкоштовно'&&!r.payment_free_count&&r.service_fee>0&&'🛠 '+(r.work_category==='connection'?'Підключення':'Виклик')+' — '+money(r.service_fee),
      structured&&r.tariff_amount>0&&'💎 Тариф — '+money(r.tariff_amount),
      r.payment_type&&paymentIcon+' Оплата: '+r.payment_type,(r.work_category!=='connection'||r.total>0)&&'💰 Разом: '+money(r.total),r.dispatcher_comment&&'📝 Диспетчеру:\n'+r.dispatcher_comment].filter(Boolean).join('\n');
  }
  function render(rows){
    const data=sorted(rows),days=group(data,r=>r.work_date),weeks=group(data,r=>weekKey(r.work_date)),months=group(data,r=>r.work_date.slice(0,7)),blocks=[];
    const weekdays=['Неділя','Понеділок','Вівторок','Середа','Четвер','П’ятниця','Субота'];
    const lastWeek=new Map([...weeks].map(([k,v])=>[k,v[v.length-1].work_date])),lastMonth=new Map([...months].map(([k,v])=>[k,v[v.length-1].work_date]));
    for(const [day,list] of days){
      const summary=stats(list),nums=dayNumbers(list);blocks.push({kind:'day',key:day,text:displayDate(day)+' · '+weekdays[new Date(day+'T00:00:00Z').getUTCDay()]+'\n'+list.length+' нарядів · '+money(summary.total)});
      list.forEach(r=>blocks.push({kind:'ticket',key:r.ticket_id,text:card(r,nums.get(r.ticket_id))}));
      blocks.push({kind:'daily',key:day,text:statsText('СТАТИСТИКА ЗА '+displayDate(day),summary)});
      const week=weekKey(day),month=day.slice(0,7);
      if(lastWeek.get(week)===day){const end=new Date(week+'T00:00:00Z');end.setUTCDate(end.getUTCDate()+6);blocks.push({kind:'weekly',key:week,text:statsText('ТИЖДЕНЬ '+displayDate(week)+'–'+displayDate(end.toISOString().slice(0,10)),stats(weeks.get(week)))});}
      if(lastMonth.get(month)===day)blocks.push({kind:'monthly',key:month,text:statsText('МІСЯЦЬ '+month,stats(months.get(month)))});
      blocks.push({kind:'spacer',key:day,text:''});
    }
    // Presentation-only coordinates (one-based, B:E). The statistics and
    // whitelist are shared with the existing vertical formatter above.
    const layout={rows:[],spans:[],dayFrames:[],statFrames:[],monthSeparators:[]},weekSpans=new Map(),monthSpans=new Map();
    const monthNames=['СІЧЕНЬ','ЛЮТИЙ','БЕРЕЗЕНЬ','КВІТЕНЬ','ТРАВЕНЬ','ЧЕРВЕНЬ','ЛИПЕНЬ','СЕРПЕНЬ','ВЕРЕСЕНЬ','ЖОВТЕНЬ','ЛИСТОПАД','ГРУДЕНЬ'];
    function panel(kind,key,row,end,column,title,body){
      layout.spans.push({kind:kind+'Header',key,row,column,height:1,width:1,text:title});
      if(end>row)layout.spans.push({kind,key,row:row+1,column,height:end-row,width:1,text:body});
      layout.statFrames.push({kind,key,row,column,height:end-row+1});
    }
    if(data.length)layout.rows.push({kind:'topSpacer',key:'',text:''});
    let previousMonth='';
    for(const [day,list] of days){
      const month=day.slice(0,7),week=weekKey(day);
      if(month!==previousMonth){
        const row=layout.rows.length+1;
        layout.rows.push({kind:'monthHeader',key:month,text:monthNames[Number(month.slice(5))-1]+' '+month.slice(0,4)});
        // Do not merge across a month separator, including a cross-month week.
        // Such a week has one summary and a styled continuation, not two totals.
        layout.spans.push({kind:'monthHeader',key:month,row,column:2,height:1,width:4,text:layout.rows[row-1].text});
        layout.monthSeparators.push(row);
        monthSpans.set(month,{row:row+1,end:row,title:'МІСЯЦЬ\n'+layout.rows[row-1].text});
        previousMonth=month;
      }
      const start=layout.rows.length+1,summary=stats(list),nums=dayNumbers(list);
      layout.rows.push({kind:'day',key:day,text:displayDate(day)+' · '+weekdays[new Date(day+'T00:00:00Z').getUTCDay()]+'\n'+list.length+' нарядів · '+money(summary.total)});
      list.forEach(r=>layout.rows.push({kind:'ticket',key:r.ticket_id,text:card(r,nums.get(r.ticket_id))}));
      // Reserve only the space that side statistics actually need. A short
      // ticket retains its own content height; any deficit is a separate
      // presentation-only padding row, never added to the last ticket.
      const textHeight=(text,width)=>String(text).split('\n').reduce((n,line)=>n+Math.max(1,Math.ceil(line.length/width)),0)*18+16;
      const ticketHeight=list.reduce((n,r)=>n+Math.max(58,textHeight(card(r,nums.get(r.ticket_id)),48)),0);
      const panelHeight=Math.max(...[summary,stats(weeks.get(week)),stats(months.get(month))].map(s=>textHeight(statsBody(s),29)));
      if(ticketHeight<panelHeight)layout.rows.push({kind:'statsSpacer',key:day,text:'',height:panelHeight-ticketHeight});
      const end=layout.rows.length;
      layout.dayFrames.push({key:day,row:start,height:end-start+1});
      panel('daily',day,start,end,3,'СТАТИСТИКА ЗА\n'+displayDate(day),statsBody(summary));
      if(!weekSpans.has(week)){
        const last=new Date(week+'T00:00:00Z');last.setUTCDate(last.getUTCDate()+6);
        weekSpans.set(week,{title:'ТИЖДЕНЬ\n'+displayDate(week)+'–'+displayDate(last.toISOString().slice(0,10)),segments:[]});
      }
      const segments=weekSpans.get(week).segments,last=segments[segments.length-1];
      if(!last||last.month!==month)segments.push({month,row:start,end});else last.end=end;
      monthSpans.get(month).end=end;
    }
    for(const [week,span] of weekSpans)span.segments.forEach((s,i)=>panel(i?'weeklyContinuation':'weekly',week,s.row,s.end,4,i?'ПРОДОВЖЕННЯ ТИЖНЯ\n'+span.title.split('\n')[1]:span.title,i?'Підсумок тижня — у першому блоці вище.':statsBody(stats(weeks.get(week)))));
    for(const [month,s] of monthSpans)panel('monthly',month,s.row,s.end,5,s.title,statsBody(stats(months.get(month))));
    return {blocks,layout,daily:Object.fromEntries([...days].map(([k,v])=>[k,stats(v)])),weekly:Object.fromEntries([...weeks].map(([k,v])=>[k,stats(v)])),monthly:Object.fromEntries([...months].map(([k,v])=>[k,stats(v)]))};
  }
  function upsert(rows,dto){
    const value=validate(dto),i=rows.findIndex(r=>r.ticket_id===value.ticket_id),old=rows[i];
    if(old&&old.source_version>value.source_version)fail('STALE_VERSION');
    if(old&&old.source_hash===value.source_hash&&!old.deleted_at){old.source_version=value.source_version;old.updated_at=value.updated_at;return 'unchanged';}
    if(old&&old.source_version>=value.source_version)fail('STALE_VERSION');
    const next={...value,deleted_at:'',sync_status:'SYNCED'};if(i<0)rows.push(next);else rows[i]=next;return old?'updated':'inserted';
  }
  function remove(rows,id,version,now){
    if(typeof id!=='string'||!id||!Number.isSafeInteger(version)||version<1)fail('INVALID_DELETE');
    if(!/^[\p{L}\p{N}_:.@-]{1,128}$/u.test(id))fail('INVALID_DELETE');
    const row=rows.find(r=>r.ticket_id===id);
    if(!row){rows.push({ticket_id:id,source_version:version,deleted_at:now,sync_status:'DELETED'});return 'deleted';}
    if(row.deleted_at){row.source_version=Math.max(row.source_version,version);return 'unchanged';}if(row.source_version>=version)fail('STALE_VERSION');
    row.deleted_at=now;row.sync_status='DELETED';row.source_version=version;return 'deleted';
  }
  const api=Object.freeze({lineAmount,FIELDS,ALL_FIELDS,HISTORICAL_UNRESOLVED_ONU_IDS,isOnuEquipment,materialJSON,readMaterials,sanitize,sanitizeComment,validate,dateKey,timeKey,content,weekKey,sorted,stats,render,upsert,remove});
  if(typeof module==='object'&&module.exports)module.exports=api;else root.MTDispatcherReportCore=api;
})(typeof globalThis==='object'?globalThis:this);
