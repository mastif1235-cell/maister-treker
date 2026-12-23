'use strict';
// OPFS sync access is available only in a dedicated worker. Writes are
// acknowledged one at a time, so no queue of plaintext or ciphertext builds up.
let output,at=0;
self.onmessage=async({data})=>{
  try{
    if(data.handle){
      output=await data.handle.createSyncAccessHandle();
      output.truncate(0);
    }else if(data.close){
      output.flush();output.close();
    }else{
      if(output.write(data.bytes,{at})!==data.bytes.length)throw Error('SHORT_WRITE');
      at+=data.bytes.length;
    }
    self.postMessage(true);
  }catch(e){try{output?.close();}catch{}self.postMessage(e.name==='QuotaExceededError'?'NO_SPACE':'NO_WRITER');}
};
