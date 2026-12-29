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
