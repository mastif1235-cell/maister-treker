'use strict';
(function(root){
  const ORIGIN='https://maister-tracker-backup.mastif1235.workers.dev';
  const CHUNK=4*1024*1024;
  const TOKEN=/^[A-Za-z0-9_-]{43}$/;
  const FILE=/^[A-Za-z0-9_-]{10,150}$/;
  const SESSION=/^[A-Za-z0-9_.-]{10,3600}$/;
  const DIGEST=/^[a-f0-9]{64}$/;
  const MONTH=/^20[0-9]{2}-(0[1-9]|1[0-2])$/;
  const monthKey=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0');
  const fault=code=>Object.assign(new Error(code),{code});
  async function fileHash(file){
    const Hash=typeof module==='object'?require('./offline-map-sha256.js'):root.MTOfflineSHA256;
    const hash=new Hash();
    for(let i=0;i<file.size;i+=CHUNK)hash.update(new Uint8Array(await file.slice(i,i+CHUNK).arrayBuffer()));
    return hash.digest();
  }
  function validProof(r,binary){
    return r?.saved===true&&typeof r.id==='string'&&FILE.test(r.id)&&Number.isSafeInteger(r.size)&&r.size>0&&r.size<=1024**3+65536&&
      (r.automatic===undefined||typeof r.automatic==='boolean')&&
      (r.when===undefined||typeof r.when==='string'&&Number.isFinite(Date.parse(r.when)))&&
      (binary?r.format==='MTB2'&&typeof r.digest==='string'&&DIGEST.test(r.digest):
        r.format==='JSON'&&r.digest===undefined&&!r.automatic);
  }
  function create(options){
    const {read,write,archive,ready,online,clock,request}=options;
    let busy=false,nextAttempt=0,notice='';
    const status=()=>({busy,notice});
    const run=async ({manual=false}={})=>{
      if(busy||!ready()||!online()||(!manual&&clock().getTime()<nextAttempt))return;
      busy=true;
      try{
        let state=await read();
        if(!state?.key||!state?.grant||state.retryAt>clock().getTime())return;
        const month=monthKey(clock());

        const call=(path,body,method='POST',headers={})=>{
          if(!ready()||!online())throw fault('WAIT');
          return request(path,body,state.key,method,{...headers,...(state.grant?{'X-Drive-Grant':state.grant}:{})});
        };
        // Cleanup is independent from the already confirmed backup. A failure here
        // never demotes or re-uploads the confirmed copy, nor blocks a future month.
        async function cleanup(){
          const a=state.retentionPending;
          if(!a||a.month!==month)return;
          try{
            if(!FILE.test(a.id||'')||!MONTH.test(a.month||'')||!DIGEST.test(a.digest||'')||
                !Number.isSafeInteger(a.size)||a.size<1||a.size>1024**3+65536)throw fault('LOCAL_STATE');
            const r=await call('/retention',a);
            if(typeof r.complete!=='boolean'||![0,1].includes(r.trashed))throw fault('UNCONFIRMED');
            if(!r.complete){notice='Копію підтверджено. Решту старих автоматичних копій перевірю пізніше.';nextAttempt=clock().getTime()+10*60*1000;return;}
            if(!await write({...state,retentionPending:null}))throw fault('LOCAL_STATE');
            state={...state,retentionPending:null};notice='';
          }catch{
            notice='Копію підтверджено. Очищення старих копій не завершено; повторю пізніше.';
            nextAttempt=clock().getTime()+10*60*1000;
          }
        }
        async function confirm(last,proof,mode){
          last={...last,when:proof.when||last.when,verifiedAt:clock().toISOString()};
          const retentionPending=mode==='auto'&&proof.automatic===true&&DIGEST.test(proof.digest||'')&&Number.isSafeInteger(proof.size)
            ?{id:last.id,month:last.month,digest:proof.digest,size:proof.size}:state.retentionPending;
          state={...state,pending:null,last,...(retentionPending?{retentionPending}:{})};
          if(!await write(state))throw fault('LOCAL_STATE');
          notice='';
          if(retentionPending?.month===month&&mode==='auto')await cleanup();
          return last;
        }
        if(!manual&&state.last?.month===month&&!state.pending){
          if(state.retentionPending?.month===month)await cleanup();
          return;
        }
        notice='Створюю та зберігаю зашифровану копію…';options.render?.();
        let p=state.pending;
        if(p){
          if(!FILE.test(p.id))throw fault('LOCAL_STATE');
          const previous=await call('/check',{id:p.id,month:p.month});
          if(previous?.saved!==false){
            if(!validProof(previous,p.format==='MTB2'))throw fault('UNCONFIRMED');
            if(previous.id!==p.id||previous.size!==p.size||(p.digest&&previous.digest!==p.digest))throw fault('UNCONFIRMED');
            await confirm({month:p.month,when:p.createdAt,id:p.id},previous,p.mode);
            p=null;
            if(!manual&&state.last.month===month)return state.last;
          } else if(p.month!==month){
            // Nothing was committed for the old month. Do not overwrite or delete any remote file.
            p=null;
          }
        }
        if(!manual&&!p&&state.grant){
          const remote=await call('/month',{month});
          if(remote.saved===true){
            if(!validProof(remote,!!options.binary)||!Number.isFinite(Date.parse(remote.when)))throw fault('UNCONFIRMED');
            const last={month,id:remote.id,when:remote.when};
            return await confirm(last,remote,remote.automatic===true?'auto':undefined);
          }
          if(remote.saved!==false)throw fault('UNCONFIRMED');
        }
        if(options.binary){
          // Persist only an encrypted local reference, digest, id and sealed session.
          // Re-probe Drive on every retry, even if a response was lost.
          async function finishBinary(intent){
            let p=intent;
            let file,upload,offset=0;
            if(p?.format==='MTB2'){
              file=await options.resume();
              if(!file||file.size!==p.size||await fileHash(file)!==p.digest)file=null;
            }
            if(manual&&p&&!file)p=null;
            if(!file){
              file=await archive();
              if(!(file instanceof Blob)||!file.size||file.size>1024**3+65536)throw fault('ARCHIVE_INVALID');
              const digest=await fileHash(file);
              const id=p?.id||(await call('/allocate',{})).id;
              if(!FILE.test(id))throw fault('UNCONFIRMED');
              const mode=p?p.mode:(manual?'manual':'auto');
              p={id,month,createdAt:clock().toISOString(),size:file.size,digest,format:'MTB2',...(mode?{mode}:{})};
              if(!await write({...state,pending:p}))throw fault('LOCAL_STATE');
            }
            if(p.upload){
              if(!SESSION.test(p.upload))throw fault('LOCAL_STATE');
              const pos=await call('/position',{},'POST',{'X-Upload-Id':p.upload});
              if(!pos.expired){
                if(!Number.isSafeInteger(pos.next)||pos.next<0||pos.next>file.size)throw fault('UNCONFIRMED');
                offset=pos.next;upload=p.upload;
              }
            }
            if(!upload){
              const {id,size,digest,format,mode}=p;
              upload=(await call('/begin',{id,size,digest,format,month,...(mode?{mode}:{})})).upload;
              if(!SESSION.test(upload))throw fault('UNCONFIRMED');
              if(!await write({...state,pending:{...p,upload}}))throw fault('LOCAL_STATE');
            }
            while(offset<file.size){
              const next=Math.min(offset+CHUNK,file.size);
              const ack=await call('/chunk',file.slice(offset,next),'PUT',{
                'X-Upload-Id':upload,'X-Upload-Range':'bytes '+offset+'-'+(next-1)+'/'+file.size});
              if(next<file.size?ack.next!==next:ack.id!==p.id)throw fault('UNCONFIRMED');
              offset=next;
              notice='Передано '+Math.floor(offset*100/file.size)+' %. Очікую підтвердження…';options.render?.();
            }
            const result=await call('/check',{id:p.id,month});
            if(!validProof(result,true)||result.id!==p.id||result.size!==file.size||result.digest!==p.digest)throw fault('UNCONFIRMED');
            const last={month,id:p.id,when:p.createdAt};
            return await confirm(last,result,p.mode);
          }
          const first=await finishBinary(p);
          if(!manual||!p||first.id!==p.id)return first;
          return await finishBinary(null);
        }
        const file=await archive();
        if(!(file instanceof Blob)||!file.size||file.size>220*1024*1024)throw fault('ARCHIVE_INVALID');
        const id=p?.id||(await call('/allocate',{})).id;
        if(!FILE.test(id))throw fault('UNCONFIRMED');
        p={id,month,size:file.size};
        state={...state,pending:p};
        if(!await write(state))throw fault('LOCAL_STATE');
        const {upload}=await call('/begin',p);
        if(!SESSION.test(upload))throw fault('UNCONFIRMED');
        for(let offset=0;offset<file.size;offset+=CHUNK){
          const next=Math.min(offset+CHUNK,file.size);
          const ack=await call('/chunk',file.slice(offset,next),'PUT',{
            'X-Upload-Id':upload,'X-Upload-Range':'bytes '+offset+'-'+(next-1)+'/'+file.size
          });
          if(next<file.size?ack.next!==next:ack.id!==id)throw fault('UNCONFIRMED');
        }
        const result=await call('/check',{id,month});
        if(!validProof(result,false)||result.id!==id||result.size!==file.size)throw fault('UNCONFIRMED');
        const last={month,when:clock().toISOString(),id};
        if(!await write({...state,pending:null,last}))throw fault('LOCAL_STATE');
        notice='';return last;
      }catch(e){
        nextAttempt=e?.code==='WAIT'||!online()?0:clock().getTime()+10*60*1000;
        if(e?.retryMs>0&&state){
          nextAttempt=Math.max(nextAttempt,clock().getTime()+e.retryMs);
          const latest=await read();
          if(latest?.grant===state.grant)await write({...latest,retryAt:nextAttempt});
        }
        notice=({
          RATE_LIMIT:'Сервіс обмежив запити. Повторю пізніше.',
          OAUTH_UNAVAILABLE:'Сервіс входу тимчасово недоступний. Повторю пізніше.',
          WAIT:'Чекаю на розблокування та інтернет.',
          PASSWORD_REQUIRED:'Спочатку збережіть пароль резервних копій на пристрої.',
          MISSING_PHOTOS:'Знайдено не всі фото. Неповну копію не надсилаю.',
          RECOVERY_PENDING:'Спочатку завершіть відновлення локальних даних.',
          AUTH:'Перевірте ключ підключення або дозвіл Google Диска.',
          FOLDER:'Папка Google Диска недоступна або має спільний доступ.',
          BACKUP_TOO_LARGE:'Повна копія перевищує 120 МіБ до шифрування. Нову копію не створено. Попередню не змінено.',
          NO_SPACE:'Недостатньо місця для зашифрованої копії.',
          TOO_LARGE:'Дані перевищують 1 ГіБ. Попередню копію збережено.',
          CHANGED:'Дані змінилися. Повторю пізніше.',
          NO_WRITER:'Браузер не підтримує потоковий запис.',
          ARCHIVE_INVALID:'Дані перевищують розмір повної копії.',
          LOCAL_STATE:'Не вдалося зберегти стан на пристрої.'
        })[e?.code||e?.message]||'Копію на Google Диску не підтверджено. Повторю пізніше.';
      }finally{busy=false;options.render?.();}
    };
    return{run,status,clearNotice:()=>{notice='';nextAttempt=0;}};
  }
  async function network(path,body,key,method='POST',headers={}){
    const upload=method==='PUT';
    const res=await fetch(ORIGIN+path,{
      method,credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',
      signal:AbortSignal.timeout(90000),
      headers:{Authorization:'Bearer '+key,'Content-Type':upload?'application/octet-stream':'application/json',...headers},
      body:upload?body:JSON.stringify(body)
    });
    const result=await res.json();
    if(!res.ok)throw Object.assign(fault(result?.code||'NETWORK'),{retryMs:Number.isSafeInteger(result?.retryMs)?result.retryMs:0});
    return result;
  }
  const flowKey='mt-private-drive-connecting';
  function takeCallback(){
    if(typeof window==='undefined'||!location.hash.includes('mtDriveGrant='))return null;
    const fragment=new URLSearchParams(location.hash.slice(1));
    history.replaceState(null,'',location.pathname+location.search);
    try{
      const flow=JSON.parse(sessionStorage.getItem(flowKey));
      sessionStorage.removeItem(flowKey);
      const grant=fragment.get('mtDriveGrant');
      if(!TOKEN.test(flow?.key)||!TOKEN.test(flow.nonce)||fragment.get('nonce')!==flow.nonce||
         !SESSION.test(grant)||Date.now()>flow.expires)return {};
      return {key:flow.key,grant};
    }catch{return {};}
  }
  let callback=takeCallback();
  function start(options){
    const by=id=>document.getElementById('monthlyDriveBackup'+id);
    const status=by('Status'),enable=by('Enable'),now=by('Now'),disable=by('Disable');
    if(!status||!enable||!now||!disable)return;
    let configuring=false,setupNotice='';
    const unlocked=()=>!document.body.classList.contains('mt-session-locked')&&
      !document.body.classList.contains('mt-background')&&!document.hidden;
    const controller=create({...options,ready:()=>unlocked()&&options.ready(),
      online:()=>navigator.onLine,clock:()=>new Date(),request:network,render:()=>void render()});
    async function render(){
      const state=await options.read(),job=controller.status();
      enable.hidden=!!state?.grant;now.hidden=disable.hidden=!state?.grant;
      enable.disabled=now.disabled=disable.disabled=configuring||job.busy;
      const link=by('Link');
      if(link){
        link.hidden=!FILE.test(state?.last?.id||'');
        if(link.hidden)link.removeAttribute('href');
        else link.href='https://drive.google.com/open?id='+state.last.id;
      }
      const last=state?.last?.when?new Date(state.last.when).toLocaleString('uk-UA'):'ще немає';
      if(status.dataset){status.dataset.mtConnected=state?.grant?'1':'0';status.dataset.mtConfirmedAt=state?.last?.when?String(new Date(state.last.when).getTime()):'';}
      status.textContent=state?.grant?('Остання підтверджена копія: '+last+'. '+
        (job.notice||setupNotice||(!navigator.onLine?'Чекаю на інтернет.':!options.ready()?'Чекаю на повні дані.':''))):
        (setupNotice||'Автоматичні копії вимкнено.');
    }
    const attempt=()=>{if(!configuring&&unlocked())void controller.run();};
    async function connect(result){
      configuring=true;setupNotice='Перевіряю підключення…';await render();
      try{
        if(!await options.hasPassword())throw fault('PASSWORD_REQUIRED');
        if(!result){
          const key=btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
            .replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
          const {url,nonce}=await network('/oauth/prepare',{},key);
          const launch=new URL(url);
          if(launch.origin!==ORIGIN||launch.pathname!=='/oauth/start'||!TOKEN.test(nonce))throw fault('AUTH');
          sessionStorage.setItem(flowKey,JSON.stringify({key,nonce,expires:Date.now()+480000}));
          location.assign(url);return;
        }
        const {key,grant}=result;
        if(!grant||!key||await options.read())throw fault('AUTH');
        const verified=await network('/verify',{},key,'POST',{'X-Drive-Grant':grant});
        if(!verified.ready||!await options.write({key,grant,last:null,pending:null}))throw fault('LOCAL_STATE');
        setupNotice='';controller.clearNotice();
      }catch(e){setupNotice=e?.code==='PASSWORD_REQUIRED'?'Спочатку збережіть пароль резервних копій у налаштуваннях.':'Не вдалося підключити Google Диск. Нічого не надіслано.';}
      finally{configuring=false;await render();}
      if(!setupNotice)attempt();
    }
    enable.onclick=()=>void connect(null);
    now.onclick=()=>{if(!configuring)void controller.run({manual:true});};
    disable.onclick=async()=>{
      configuring=true;await render();
      setupNotice=await options.remove()?'':'Не вдалося вимкнути копії. Спробуйте знову.';
      controller.clearNotice();configuring=false;await render();
    };
    window.addEventListener('online',()=>{controller.clearNotice();void render();attempt();});
    window.addEventListener('offline',()=>void render());
    document.addEventListener('visibilitychange',attempt);
    new MutationObserver(changes=>{
      if(changes.some(c=>c.oldValue?.includes('mt-session-locked'))&&unlocked())attempt();
    }).observe(document.body,{attributes:true,attributeFilter:['class'],attributeOldValue:true});
    setTimeout(attempt,2500);
    setInterval(attempt,10*60*1000);
    if(callback){const result=callback;callback=null;void connect(result);}
    else void render();
  }
  const api={create,start,monthKey};
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.MTMonthlyDriveBackup=api;
})(globalThis);
