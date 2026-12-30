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
