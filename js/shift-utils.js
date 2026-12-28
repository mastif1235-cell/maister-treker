/*
 * Чисті розрахунки та агрегації змін.
 *
 * Це класичний script, а не ES-модуль: глобальні імена збережені для
 * зворотної сумісності з app.js. Тут немає DOM, storage, мережі або
 * змінюваного стану застосунку.
 */

function roundWorkedHours(hours){
  const value = Number(hours);
  if(!Number.isFinite(value) || value <= 0) return 0;
  const wholeHours = Math.floor(value);
  const minutes = Math.round((value - wholeHours) * 60);
  if(minutes <= 14) return wholeHours;
  if(minutes <= 45) return wholeHours + 0.5;
  return wholeHours + 1;
}

function calculateShiftEarnings(hours, hourlyRate){
  const h=Number(hours)||0, rate=Number(hourlyRate)||0;
  return Math.round(h*Math.round(rate*100))/100;
}

function getShiftsForMonth(shifts, refDate){
  return (shifts||[]).filter(s=>isSameMonth(s.date, refDate));
}

function calculateShiftMonthStats(shifts, refDate, hourlyRate){
  const monthShifts = getShiftsForMonth(shifts, refDate);
  const totalHours = monthShifts.reduce((s,x)=>s+(Number(x.hours)||0),0);
  const count = monthShifts.length;
  const averageHours = count ? (totalHours/count) : 0;
  // Keep the existing month-level rounding point. No estimated rate is persisted.
  const salary = Math.round(monthShifts.reduce((n,s)=>n+(Number(s.hours)||0)*Math.round((Number(s.hourlyRate??hourlyRate)||0)*100),0))/100;
  return {count, totalHours, averageHours, salary};
}

function calculateYearlyShiftHours(shifts, year){
  const hoursByMonth = Array(12).fill(0);
  (shifts||[]).forEach(s=>{
    const d = parseDateStrict(s.date);
    if(d.getFullYear()===year) hoursByMonth[d.getMonth()] += Number(s.hours)||0;
  });
  return hoursByMonth;
}

function sortShiftsByDateDesc(shifts){
  const key=s=>{const n=parseDateStrict(s.date).getTime();return Number.isFinite(n)?n:-9e15;};
  return (shifts||[]).slice().sort((a,b)=> key(b)-key(a) || String(b.id??'').localeCompare(String(a.id??''),'uk',{numeric:true,sensitivity:'base'}));
}
