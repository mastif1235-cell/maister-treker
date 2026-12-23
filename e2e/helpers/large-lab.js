'use strict';
// This panel exists only in the isolated, static phone test package.
window.addEventListener('DOMContentLoaded',()=>{
  const by=id=>document.getElementById(id),out=text=>by('labNote').textContent=text;
  const busy=async job=>{
    const buttons=[by('labSeed'),by('labDrive'),by('largeSave'),by('largeRestore'),by('largeVerify')];
    buttons.forEach(b=>b.disabled=true);
    try{await job();}catch(e){out('Перевірку зупинено. '+e.message);}
    finally{buttons.forEach(b=>b.disabled=false);}
  };
  by('labSeed').onclick=()=>busy(async()=>{
    if(!window.__mtAppInitDone||!MTSingleWriterLock.canWrite()||tickets.length||shifts.length||toolsNetworkPoints.length)
      throw Error('Потрібен порожній тестовий профіль.');
    const size=Number(by('labSize').value),space=await navigator.storage.estimate();
    if(space.quota-space.usage<size*4*1048576)throw Error('Недостатня квота для копіювання.');
    const keys=[],rows=[],date=formatDate(new Date());
    const canvas=document.createElement('canvas');canvas.width=canvas.height=256;
    const c=canvas.getContext('2d');
    for(let i=0;i<size;i++){
      c.fillStyle='#104453';c.fillRect(0,0,256,256);
      c.fillStyle='#fff';c.font='24px sans-serif';c.fillText('TEST '+(i+1),24,128);
      const img=atob(canvas.toDataURL('image/png').split(',')[1]);
      // Deterministic padding following IEND stresses storage, not image decoding.
      const url='data:image/png;base64,'+btoa(img.padEnd(1048576,'\0'));
      const key='idb:lab-'+i;
      if(!await photoDbPut(key,url))throw Error('Бракує місця для фото');
      keys.push(key);
      if(i)rows.push({...blankTicketObject(),id:'fixture-'+i,date,clientName:'Демо '+i,photos:[key],photo:key});
      out('Демо-фото: '+(i+1)+' / '+size);
    }
    if(tickets.length||!MTSingleWriterLock.canWrite())throw Error('Дані змінилися.');
    tickets=rows;syncTicketsSnapshot=structuredClone(rows);
    shifts=[{id:'lab-shift',date,hours:7,coworker:'Сам'}];syncShiftsSnapshot=structuredClone(shifts);
    if(!await saveTicketsLocalOnly()||!await saveShiftsLocalOnly())throw Error('Помилка бази');
    toolsRestoreData({networkPoints:[{id:'lab-point',name:'Демо',type:'Інше',lat:1,lng:2,photoKeys:[keys[0]]}]});
    renderTicketsScreen();out('Готово. Фото '+size+' МіБ. Натисніть «Створити повну копію».');
  });
  by('labDrive').onclick=()=>busy(async()=>{
    const dir=await (await navigator.storage.getDirectory()).getDirectoryHandle('mt-backup-v2');
    const file=await (await dir.getFileHandle('local.mtbackup')).getFile();
    if(by('largeDownload').hidden)throw Error('Спочатку підготуйте архів.');
    let state={key:'local',grant:'simulation'},next=0,done=false,allocated=0,interrupt=true,digest;
    const hash=new MTOfflineSHA256(),id='local_only_id';
    const request=async(path,body,k,method,headers)=>{
      if(path==='/allocate'){allocated++;return {id};}
      if(path==='/month')return {saved:false};
      if(path==='/begin')return {upload:'local_session_01'};
      if(path==='/check')return {saved:done,id,size:file.size,digest};
      if(path==='/position')return {next};
      if(path!=='/chunk'||!headers['X-Upload-Range'].startsWith('bytes '+next+'-'))throw Error('Невірна позиція');
      hash.update(new Uint8Array(await body.arrayBuffer()));next+=body.size;
      out('Імітація без мережі: '+Math.floor(100*next/file.size)+'%');
      if(next===file.size){digest=hash.digest();done=true;}
      if(interrupt){interrupt=false;throw Error('Simulated disconnect');}
      return {id,next};
    };
    const run=()=>MTMonthlyDriveBackup.create({binary:true,read:async()=>state,write:async s=>{state=s;return true;},
      ready:()=>true,online:()=>true,clock:()=>new Date(),request,archive:async()=>file,resume:async()=>file}).run();
    await run();await run();await run();
    if(!state.last||allocated!==1||!done)throw Error('Немає підтвердження');
    out('Імітація пройшла. Обрив, повтор, один файл. Дані з телефону не надсилалися.');
  });
});
