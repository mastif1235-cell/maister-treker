/* Start the OS prompt during script loading. Only security-lock.js can unlock. */
const mtEarlyBiometric = (()=>{
  let pending=null;
  function cancel(){
    const old=pending;
    pending=null;
    if(old) old.controller.abort();
    document.removeEventListener('visibilitychange',visibility);
    window.removeEventListener('pagehide',cancel);
  }
  function visibility(){if(document.hidden)cancel();}
  function eligible(s){
    return s?.appLockEnabled===true && (s.appLockPasswordVerifier||s.appLockPasswordHash) &&
      s.appLockBiometricEnabled===true && typeof s.appLockCredentialId==='string' && s.appLockCredentialId;
  }
  function take(s){
    const item=pending;
    if(!item || item.taken)return null;
    if(document.hidden || eligible(s)!==item.id || performance.now()-item.start>=30000){
      cancel();
      return null;
    }
    item.taken=true;
    return item.result.then(cred=>{
      if(pending!==item)return null;
      const valid=!document.hidden && eligible(s)===item.id && performance.now()-item.start<30000;
      cancel();
      return valid ? cred : null;
    });
  }
  const api=Object.freeze({take,cancel});
  try{
    if(document.hidden || !window.PublicKeyCredential || !navigator.credentials?.get ||
       typeof AbortController!=='function')return api;
    const id=eligible(JSON.parse(localStorage.getItem('settings')));
    if(!id)return api;
    const raw=Uint8Array.from(atob(id),c=>c.charCodeAt(0));
    if(!raw.length)return api;
    const controller=new AbortController();
    const item={id,controller,start:performance.now(),taken:false};
    pending=item;
    document.addEventListener('visibilitychange',visibility);
    window.addEventListener('pagehide',cancel);
    performance.mark?.('mt-bio-request');
    item.result=navigator.credentials.get({signal:controller.signal,publicKey:{
      challenge:crypto.getRandomValues(new Uint8Array(32)),
      allowCredentials:[{id:raw,type:'public-key'}],
      userVerification:'required',timeout:30000
    }}).then(cred=>{
      if(pending===item)performance.mark?.('mt-bio-result');
      return cred;
    }).catch(()=>null);
  }catch(_unavailable){cancel();}
  return api;
})();
