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
