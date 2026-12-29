'use strict';
// MTB2: magic + fresh 16-byte salt, followed by authenticated length-prefixed
// records. Each nonce is the record index under a per-file key. Never append
// new plaintext to an existing file. Only identical ciphertext may be retried.
(function(root){
  const BLOCK=4194304,LIMIT=1024**3,META=32*1024**2,MAX_FILE=LIMIT+65536;
  const utf=new TextEncoder(),decode=b=>new TextDecoder('utf-8',{fatal:true}).decode(b);
  const magic=utf.encode('MTBACK02');
  const check=(ok,reason='INVALID_ARCHIVE')=>{if(!ok)throw Error(reason);};
  const word=n=>{const b=new Uint8Array(4);new DataView(b.buffer).setUint32(0,n);return b;};
  const number=b=>new DataView(b.buffer,b.byteOffset,4).getUint32(0);
  function parameters(header,index,size){
    const iv=new Uint8Array(12);iv.set(word(index),8);
    return {name:'AES-GCM',iv,additionalData:Uint8Array.of(...header,...word(index),...word(size))};
  }
  async function derive(header,password){
    check(typeof password==='string'&&password.length>=8,'PASSWORD_REQUIRED');
    const seed=await crypto.subtle.importKey('raw',utf.encode(password),'PBKDF2',false,['deriveKey']);
    return crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt:header.slice(8),iterations:600000},
      seed,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  }
  async function pack(parts,password,write){
    const header=Uint8Array.of(...magic,...crypto.getRandomValues(new Uint8Array(16)));
    const key=await derive(header,password);
    let index=0,total=0,used=0;
    const block=new Uint8Array(BLOCK);
    await write(header);
    async function record(bytes,size){
      const cipher=await crypto.subtle.encrypt(parameters(header,index++,size),key,bytes);
      await write(word(size));await write(new Uint8Array(cipher));
    }
    for await(const chunk of parts){
      check(chunk instanceof Uint8Array);
      total+=chunk.length;check(total<=LIMIT,'TOO_LARGE');
      for(let i=0;i<chunk.length;){
        const n=Math.min(BLOCK-used,chunk.length-i);
        block.set(chunk.subarray(i,i+n),used);used+=n;i+=n;
        if(used===BLOCK){await record(block,BLOCK);used=0;}
      }
    }
    if(used)await record(block.subarray(0,used),used);
    check(total>0);
    // Authenticated end marker commits to the exact length and number of blocks.
    await record(Uint8Array.of(...word(total),...word(index)),0);
    return total;
  }
  async function* unpack(file,password){
    check(file.size<=MAX_FILE,'TOO_LARGE');
    let pos=0,index=0,total=0,short=false;
    async function take(n){
      check(pos+n<=file.size);
      const bytes=new Uint8Array(await file.slice(pos,pos+n).arrayBuffer());
      check(bytes.length===n);pos+=n;return bytes;
    }
    const header=await take(24);
    check(magic.every((b,i)=>b===header[i]),'UNKNOWN_FORMAT');
    const key=await derive(header,password);
    for(;;){
      const n=number(await take(4));
      check(n<=BLOCK&&total+n<=LIMIT&&(!short||!n));
      const data=await take((n||8)+16);
      let plain;
      try{plain=new Uint8Array(await crypto.subtle.decrypt(parameters(header,index,n),key,data));}
      catch{throw Error(index?'DAMAGED_BLOCK':'PASSWORD_OR_DAMAGE');}
      if(!n){
        check(pos===file.size&&total>0&&number(plain)===total&&number(plain.subarray(4))===index);
        return;
      }
      short=n<BLOCK;total+=n;index++;
      yield plain;
    }
  }
  // Metadata gives a deterministic, unique list of photo references. Each
  // following image consists of MIME type + original bytes, in that order.
  function refs(data){
    const names=new Set();
    function visit(v,key){
      if(typeof v==='string'&&/^(photos?|photoKeys?|originalPhotoKeys)$/.test(key)){
        if(v.startsWith('idb:'))names.add(v);
        else check(!/^data:/i.test(v),'INLINE_PHOTO');
      }else if(Array.isArray(v))v.forEach(x=>visit(x,key));
      else if(v&&typeof v==='object')for(const [k,x] of Object.entries(v))visit(x,k);
    }
    visit(data,'');check(names.size<=10000,'TOO_MANY_PHOTOS');
    return [...names].sort();
  }
  const mime=/^image\/(?:jpeg|jpg|png|webp|gif|avif|heic|heif)$/i;
  function image(bytes){
    if(typeof bytes.toBase64==='function')return bytes.toBase64();
    // A multiple of three prevents internal padding. Keep the temporary
    // binary string bounded on engines without Uint8Array#toBase64.
    const parts=[],chunk=12288;
    for(let p=0;p<bytes.length;p+=chunk){
      parts.push(btoa(String.fromCharCode.apply(null,bytes.subarray(p,p+chunk))));
    }
    return parts.join('');
  }
  async function* encode(data,get){
    const meta=utf.encode(JSON.stringify(data));check(meta.length<=META,'META_LIMIT');
    yield word(meta.length);yield meta;
    for(const id of refs(data)){
      const url=await get(id);check(typeof url==='string'&&url.length,'MISSING_PHOTOS');
      const match=/^data:([^;,]{1,32});base64,/i.exec(url);
      check(match&&mime.test(match[1])&&url.length<=16*1024**2,'BAD_PHOTO');
      const raw=atob(url.slice(match[0].length));
      check(raw.length>0,'BAD_PHOTO');
      const type=utf.encode(match[1]);
      yield word(type.length);yield type;yield word(raw.length);
      for(let p=0;p<raw.length;p+=BLOCK){
        const b=new Uint8Array(Math.min(BLOCK,raw.length-p));
        for(let j=0;j<b.length;j++)b[j]=raw.charCodeAt(p+j);
        yield b;
      }
    }
  }
  async function read(file,password,validate,put){
    const source=unpack(file,password);let bytes=new Uint8Array(),at=0;
    async function take(n){
      const out=new Uint8Array(n);
      for(let i=0;i<n;){
        if(at===bytes.length){
          const next=await source.next();check(!next.done);bytes=next.value;at=0;
        }
        const len=Math.min(n-i,bytes.length-at);
        out.set(bytes.subarray(at,at+len),i);i+=len;at+=len;
      }
      return out;
    }
    async function length(max){const n=number(await take(4));check(n>0&&n<=max);return n;}
    const data=JSON.parse(decode(await take(await length(META))));
    check(validate(data));
    for(const id of refs(data)){
      const type=decode(await take(await length(32)));check(mime.test(type));
      const photo=await take(await length(12*1024**2));
      if(put)await put(id,'data:'+type+';base64,'+image(photo));
    }
    check(at===bytes.length&&(await source.next()).done);
    return data;
  }
  const api={pack,unpack,encode,read,refs,BLOCK,LIMIT,MAX_FILE};
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.MTBackupBlocks=api;
})(globalThis);
