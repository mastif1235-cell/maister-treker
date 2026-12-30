// Device-local protection of structured subscriber passwords only.
// The plaintext model is used for editing and portable password-encrypted exports.
(function(root){
  'use strict';
  const slot='__subscriberKeyV1', enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true});
  let db, cachedKey;
  const local=new Map();
  function writable(){
    if(root.MTSingleWriterLock?.canWrite?.()===false)throw Error('READER');
  }
  function access(database,store,write,run){
    return new Promise((resolve,reject)=>{
      if(write)writable();
      const tx=database.transaction(store,write?'readwrite':'readonly');
      tx.onabort=tx.onerror=()=>reject(Error('CREDENTIAL_STORAGE'));
      const request=run(tx.objectStore(store),tx);
      tx.oncomplete=()=>resolve(request?.result);
    });
  }
  function get(database,store,id){return access(database,store,false,s=>s.get(id));}
  async function key(create){
    if(!db||!root.crypto?.subtle)throw Error('CREDENTIAL_UNAVAILABLE');
    if(cachedKey)return cachedKey;
    let k=await get(db,'tickets',slot);
    if(k===undefined&&create){
      const fresh=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
      // add only: two tabs cannot overwrite each other's key.
      try{await access(db,'tickets',true,s=>s.add(fresh,slot));}catch{}
      k=await get(db,'tickets',slot);
    }
    if(k?.type!=='secret'||k.extractable!==false||k.algorithm?.name!=='AES-GCM'||k.algorithm.length!==256)
      throw Error('CREDENTIAL_KEY_UNAVAILABLE');
    return cachedKey=k;
  }
  function fields(value){
    const rows=[];
    function walk(obj,owner){
      if(!obj||typeof obj!=='object'||ArrayBuffer.isView(obj))return;
      if(Object.hasOwn(obj,'id'))owner=String(obj.id);
      for(const k of Object.keys(obj)){
        if(k==='password'){
          if(obj[k]!=null&&obj[k]!=='')rows.push([obj,owner]);
        }else walk(obj[k],owner);
      }
    }
    walk(value,'');
    return rows;
  }
  function params(iv,scope,owner){
    return {name:'AES-GCM',iv,additionalData:enc.encode(JSON.stringify(['mt-password',1,scope,owner]))};
  }
  async function reveal(value,scope){
    const p=structuredClone(value);
    const pairs=fields(p).filter(([o])=>typeof o.password!=='string');
    if(!pairs.length)return p;
    const k=await key(false);
    await Promise.all(pairs.map(async([o,id])=>{
      const b=o.password;
      if(b.v!==1||!Array.isArray(b.iv)||b.iv.length!==12||!Array.isArray(b.data))throw Error('CREDENTIAL_FORMAT');
      const raw=await crypto.subtle.decrypt(params(Uint8Array.from(b.iv),scope,id),k,Uint8Array.from(b.data));
      o.password=JSON.parse(dec.decode(raw));
      if(typeof o.password!=='string')throw Error('CREDENTIAL_TYPE');
    }));
    return p;
  }
  async function seal(value,scope){
    const p=structuredClone(value),pairs=fields(p);
    if(!pairs.length)return p;
    const k=await key(true);
    await Promise.all(pairs.map(async([o,id])=>{
      if(typeof o.password!=='string')throw Error('CREDENTIAL_TYPE');
      const iv=crypto.getRandomValues(new Uint8Array(12)),args=params(iv,scope,id);
      const data=await crypto.subtle.encrypt(args,k,enc.encode(JSON.stringify(o.password)));
      // Verify the exact serializable record before allowing replacement.
      const box={v:1,iv:Array.from(iv),data:Array.from(new Uint8Array(data))};
      const back=await crypto.subtle.decrypt(params(Uint8Array.from(box.iv),scope,id),k,Uint8Array.from(box.data));
      if(JSON.parse(dec.decode(back))!==o.password)throw Error('CREDENTIAL_VERIFY');
      o.password=box;
    }));
    return p;
  }
  async function migrate(database,store,id,scope){
    const before=await get(database,store,id);
    const pairs=fields(before);
    if(!pairs.length)return;
    const legacy=pairs.some(([o])=>typeof o.password==='string');
    // Already sealed daily images are authenticated on read, not on every launch.
    if(!legacy&&store==='daily'){await key(false);return;}
    const plain=await reveal(before,scope);
    if(!legacy||!root.MTSingleWriterLock.canWrite())return;
    const after=await seal(plain,scope);
    // Read-back inside the same transaction. Mismatch or interruption rolls back.
    const expected=JSON.stringify(after),original=JSON.stringify(before);
    await access(database,store,true,(s,tx)=>{
      const r=s.get(id);
      r.onsuccess=()=>{
        if(JSON.stringify(r.result)!==original){tx.abort();return;}
        s.put(after,id);
        const check=s.get(id);
        check.onsuccess=()=>{if(JSON.stringify(check.result)!==expected)tx.abort();};
      };
    });
  }
  function remember(id,raw,plain){
    if(id!=='ticketDraft')local.set(id,{raw,plain:structuredClone(plain)});
  }
  function localRead(id,raw){
    const item=local.get(id);
    if(item&&item.raw===raw)return structuredClone(item.plain);
    const value=JSON.parse(raw);
    if(fields(value).some(([o])=>typeof o.password!=='string'))throw Error('CREDENTIAL_RELOAD');
    return value;
  }
  const pending=new Map();
  function localWrite(id,value){
    const source=structuredClone(value);
    const work=(pending.get(id)||Promise.resolve()).then(()=>commitLocal(id,source));
    pending.set(id,work.catch(()=>{}));
    return work;
  }
  async function commitLocal(id,snapshot){
    const raw=JSON.stringify(await seal(snapshot,id));
    writable();
    localStorage.setItem(id,raw);
    remember(id,raw,snapshot);
  }
  async function drain(id){await pending.get(id);}
  async function prepareLocal(id){
    const raw=localStorage.getItem(id);
    if(!raw)return;
    let data;
    try{data=JSON.parse(raw);}catch{return;} // existing corruption/quarantine policy
    if(!fields(data).length)return;
    const scope=id==='ticketDraft'?'draft':id;
    const plain=await reveal(data,scope);
    if(fields(data).some(([o])=>typeof o.password==='string')&&root.MTSingleWriterLock.canWrite()){
      const packed=JSON.stringify(await seal(plain,scope));
      if(JSON.stringify(await reveal(JSON.parse(packed),scope))!==JSON.stringify(plain)||
        localStorage.getItem(id)!==raw)throw Error('CREDENTIAL_MIGRATION');
      writable();
      localStorage.setItem(id,packed); // atomic per key
      remember(id,packed,plain);
    }else remember(id,raw,plain);
  }
  async function init(ticketDb,backup){
    db=ticketDb;cachedKey=null;local.clear();
    if(db){
      await migrate(db,'tickets','all','tickets');
      await migrate(db,'tickets','ticketDraftRescueV1','draft');
    }
    for(const id of ['tickets','pendingTicketsFallback','deletedTickets','ticketDraft','autoBackupSlots'])await prepareLocal(id);
    if(backup){
      const ids=await access(backup,'daily',false,s=>s.getAllKeys());
      for(const id of ids)if(snapshot(id))await migrate(backup,'daily',id,'daily:'+id);
    }
  }
  function snapshot(id){return typeof id==='string'&&!id.startsWith('__');}
  root.MTSubscriberVault=Object.freeze({init,seal,reveal,localRead,localWrite,drain,snapshot,migrate,fields});
})(globalThis);
