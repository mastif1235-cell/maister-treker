/*
 * Низькоризикові чисті утиліти.
 *
 * ЗАПИС ПЕРШИМ БЛОКОМ ФАЙЛУ (v91.92): облік змін SW-контролера на ранньому
 * етапі завантаження. core-utils.js — перший скрипт застосунку, тож цей
 * лічильник працює ДО реєстрації/активації SW і ДО ініціалізації модулів.
 * Живий контроль належить app.js (serviceWorkerApplyUpdate); тут лише
 * консультаційні прапорці для змішаного runtime-гарда (js/runtime-guard.js).
 */
globalThis.performance?.mark?.('mt-first-script');
(function(){
  try{
    var had=!!(navigator.serviceWorker&&navigator.serviceWorker.controller);
    window.__mtSWControllerHadController=had;
    window.__mtSWControllerFlips=0;
    if(navigator.serviceWorker&&navigator.serviceWorker.addEventListener){
      navigator.serviceWorker.addEventListener('controllerchange',function(){
        window.__mtSWControllerFlips=(window.__mtSWControllerFlips||0)+1;
      });
    }
  }catch(_swWatchError){/* облік не має ламати застосунок */}
})();

/*
 * Це класичний script, а не ES-модуль: функції навмисно залишаються
 * доступними глобально, щоб app.js продовжував працювати без зміни його
 * існуючих викликів. Тут немає DOM, localStorage, IndexedDB або мережі.
 */

function pad2(n){ return String(n).padStart(2,'0'); }

// toISOString() завжди повертає UTC, а не локальний час. Ці ключі дати
// використовують локальний час пристрою.
function localDateKey(d){ return `${d.getFullYear()}-${pad2(d.getMonth()+1)}-${pad2(d.getDate())}`; }
function localMonthKey(d){ return `${d.getFullYear()}-${pad2(d.getMonth()+1)}`; }

function normalizeMac(raw){
  if(!raw) return '';
  const text=String(raw).trim().replace(/^MAC(?:\s+ONU)?\s*[:=\-]?\s*/i,'').toUpperCase();
  if(!/^[A-F0-9:.\s-]+$/.test(text))return '';
  return text.replace(/[:.\s-]/g,'');
}
function mtFullMac(value){
  const mac=normalizeMac(value);
  return mac.length===12?mac:'';
}
function mtTicketMac(ticket){
  return mtFullMac(ticket.macAddress)||mtFullMac(String(ticket.content||'').match(/^[ \t]*(?:🔧[ \t]*)?MAC(?:[ \t]+ONU)?[ \t]*[:=][ \t]*([^\r\n]+)/im)?.[1]);
}
function mtMacMatches(ticket,mac){
  return !!mac&&(mtTicketMac(ticket)===mac||(Array.isArray(ticket.macHistory)&&ticket.macHistory.some(x=>mtFullMac(x?.macAddress)===mac)));
}
function mtMacEntry(t){
  return {macAddress:mtTicketMac(t),date:t.date,time:t.time,type:t.type,city:t.city,address:t.address||[t.street,t.house,t.apartment].filter(Boolean).join(' ')};
}
function mtMacUses(list,mac,exceptId){
  if(!mac)return [];
  const rows=[];
  for(const ticket of list){
    if(exceptId!=null&&String(ticket.id)===String(exceptId))continue;
    if(mtTicketMac(ticket)===mac)rows.push(mtMacEntry(ticket));
    if(Array.isArray(ticket.macHistory))for(const h of ticket.macHistory){
      if(mtFullMac(h?.macAddress)===mac)rows.push(h);
    }
  }
  return rows.sort((a,b)=>ticketSortKey(b)-ticketSortKey(a) || String(b.id).localeCompare(String(a.id)));
}

function formatDate(d){ return `${pad2(d.getDate())}.${pad2(d.getMonth()+1)}.${d.getFullYear()}`; }
function formatTime(d){ return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`; }

function parseDate(str){
  if(!str) return new Date();
  const [dd,mm,yyyy] = str.split('.').map(Number);
  return new Date(yyyy, (mm||1)-1, dd||1);
}

function parseDateStrict(value){
  let text=String(value??'').trim();
  const iso=/^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if(iso)text=iso[3]+'.'+iso[2]+'.'+iso[1];
  const parts=/^(\d{2})\.(\d{2})\.(\d{4})$/.exec(text);
  if(!parts)return new Date(NaN);
  const [,day,month,year]=parts.map(Number);
  if(year<1000||month<1||month>12||day<1||day>31)return new Date(NaN);
  const d=new Date(year,month-1,day);
  return d.getFullYear()===year&&d.getMonth()===month-1&&d.getDate()===day?d:new Date(NaN);
}
function shiftDate(str, days){
  const d = parseDate(str);
  d.setDate(d.getDate()+days);
  return formatDate(d);
}

function ddmmyyyyToIso(s){
  const m = String(s||'').match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : '';
}

function isSameMonth(dateStr, refDate){
  const d = parseDateStrict(dateStr);
  return d.getMonth()===refDate.getMonth() && d.getFullYear()===refDate.getFullYear();
}

function escapeHtml(s){
  return String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

function fmtMoney(n){ return `${Number(Number(n||0).toFixed(2))} грн`; }
