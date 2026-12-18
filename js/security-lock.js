/* =====================================================================
   МАЙСТЕР-ТРЕКЕР — password hardening (v65 security.2)
   PBKDF2-SHA256 + salt, сумісна міграція зі старого SHA-256.
   ===================================================================== */

const SECURITY_PBKDF2_ITERATIONS = 210000;
const SECURITY_PBKDF2_MIN_LENGTH = 6;
const SECURITY_LOCK_THROTTLE_KEY = 'appLockThrottleV1';

function securityBytesToBase64(bytes){
  return MTAppLockCore.bytesToBase64(bytes);
}

function securityBase64ToBytes(value){
  return MTAppLockCore.base64ToBytes(value);
}

function securityConstantTimeEqual(a, b){
  return MTAppLockCore.constantTimeEqual(a,b);
}

async function securityPbkdf2Verifier(password, saltB64, iterations){
  return MTAppLockCore.verifier(password,saltB64,iterations);
}

function securityLoadThrottle(){try{return JSON.parse(localStorage.getItem(SECURITY_LOCK_THROTTLE_KEY))||{};}catch(_e){return{};}}
function securitySaveThrottle(state){localStorage.setItem(SECURITY_LOCK_THROTTLE_KEY,JSON.stringify(state));}
function securityResetThrottle(){localStorage.removeItem(SECURITY_LOCK_THROTTLE_KEY);}

async function securitySetPbkdf2Password(password){
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const saltB64 = securityBytesToBase64(salt);
  const verifier = await securityPbkdf2Verifier(password, saltB64, SECURITY_PBKDF2_ITERATIONS);
  settings.appLockPasswordKdf = 'pbkdf2-sha256';
  settings.appLockPasswordSalt = saltB64;
  settings.appLockPasswordIterations = SECURITY_PBKDF2_ITERATIONS;
  settings.appLockPasswordVerifier = verifier;
  settings.appLockPasswordHash = ''; // старий SHA-256 більше не потрібен
  settings.appLockEnabled = true;
  saveSettings();
}

async function securityVerifyPassword(password){
  if(settings.appLockPasswordKdf === 'pbkdf2-sha256' && settings.appLockPasswordSalt && settings.appLockPasswordVerifier){
    try{
      const candidate = await securityPbkdf2Verifier(password, settings.appLockPasswordSalt, settings.appLockPasswordIterations);
      return securityConstantTimeEqual(candidate, settings.appLockPasswordVerifier);
    }catch(err){
      console.error('PBKDF2 verification failed:', err);
      return false;
    }
  }

  // Сумісність зі старою v64: один успішний вхід старим паролем одразу
  // перезаписує його у PBKDF2+salt без участі користувача.
  if(settings.appLockPasswordHash){
    const legacy = await sha256Hex(password);
    if(securityConstantTimeEqual(legacy, settings.appLockPasswordHash)){
      await securitySetPbkdf2Password(password);
      showToast('🔐 Захист пароля автоматично посилено');
      return true;
    }
  }
  return false;
}

// Новий пароль: мінімум 6 символів. Не вимагаємо штучних правил типу
// "одна велика + один знак" — довжина важливіша, а PIN із 6+ цифр лишається зручним.
openSetPasswordModal = function(isFirstSetup){
  openModal(isFirstSetup ? '🔒 Встановити пароль' : 'Змінити пароль', `
    <div style="font-size:12px;color:var(--text-dim);margin-bottom:10px;">Мінімум ${SECURITY_PBKDF2_MIN_LENGTH} символів. Пароль зберігається через PBKDF2-SHA256 з випадковою сіллю.</div>
    <div class="field"><label>Новий пароль</label><input type="password" id="newAppLockPw" autocomplete="new-password"></div>
    <div class="field" style="margin-top:10px;"><label>Повторіть пароль</label><input type="password" id="newAppLockPwConfirm" autocomplete="new-password"></div>
    <button type="button" class="btn btn-block btn-accent" id="saveAppLockPwBtn" style="margin-top:14px;">Зберегти</button>
  `, {onOpen: ()=>{
    const pwEl = document.getElementById('newAppLockPw');
    const btn = document.getElementById('saveAppLockPwBtn');
    pwEl.focus();
    btn.addEventListener('click', async ()=>{
      const pw = pwEl.value;
      const pw2 = document.getElementById('newAppLockPwConfirm').value;
      if(!pw || pw.length < SECURITY_PBKDF2_MIN_LENGTH){ showToast(`Пароль має бути не коротшим за ${SECURITY_PBKDF2_MIN_LENGTH} символів`); return; }
      if(pw !== pw2){ showToast('Паролі не збігаються'); return; }
      btn.disabled = true;
      btn.textContent = '⏳ Захищаю пароль…';
      try{
        await securitySetPbkdf2Password(pw);
        closeModal();
        showToast('✅ Пароль захищено PBKDF2');
        renderSettingsScreen();
      }catch(err){
        console.error('PBKDF2 setup failed:', err);
        btn.disabled = false;
        btn.textContent = 'Зберегти';
        showToast('Не вдалося безпечно зберегти пароль');
      }
    });
  }});
};
ensureAppUnlocked = function(){
  return new Promise(resolve=>{
    const hasPassword = !!(settings.appLockPasswordVerifier || settings.appLockPasswordHash);
    if(!settings.appLockEnabled || !hasPassword){
      if(typeof mtEarlyBiometric!=='undefined') mtEarlyBiometric.cancel();
      resolve(); return;
    }
    showLockScreen(resolve);
  });
};

let mtLockGeneration=0;
showLockScreen = function(onUnlock){
  ++mtLockGeneration;
  const screen = document.getElementById('lockScreen');
  const bioBtn = document.getElementById('lockBiometricBtn');
  const pwInput = document.getElementById('lockPasswordInput');
  const errMsg = document.getElementById('lockErrorMsg');
  const unlockBtn = document.getElementById('lockUnlockBtn');
  screen.classList.remove('hidden');
  if(document.body)document.body.classList.add('mt-session-locked');
  screen.style.zIndex='2147483647';
  errMsg.textContent = '';
  pwInput.value = '';

  let finished = false;
  const finishUnlock = generation=>{
    if(finished||document.hidden||generation!==mtLockGeneration)return false;
    finished = true;
    if(typeof mtEarlyBiometric!=='undefined') mtEarlyBiometric.cancel();
    pwInput.value='';
    screen.classList.add('hidden');
    if(document.body)document.body.classList.remove('mt-session-locked');
    onUnlock();
    return true;
  };

  const tryPassword = async ()=>{
    if(finished||document.hidden||unlockBtn.disabled)return;
    const generation=mtLockGeneration;
    const val = pwInput.value;
    if(!val){ errMsg.textContent = 'Введіть пароль'; return; }
    const waitMs=MTAppLockCore.remainingMs(securityLoadThrottle());
    if(waitMs){errMsg.textContent=`Забагато спроб. Зачекайте ${Math.ceil(waitMs/1000)} с`;return;}
    unlockBtn.disabled = true;
    errMsg.textContent = 'Перевіряю…';
    const ok = await securityVerifyPassword(val);
    unlockBtn.disabled = false;
    if(finished)return;
    if(document.hidden||generation!==mtLockGeneration){pwInput.value='';errMsg.textContent='Повторіть вхід';return;}
    if(ok){ securityResetThrottle();finishUnlock(generation); }
    else{
      const state=MTAppLockCore.recordFailure(securityLoadThrottle());securitySaveThrottle(state);
      const delay=MTAppLockCore.remainingMs(state);errMsg.textContent=delay?`❌ Невірний пароль. Пауза ${Math.ceil(delay/1000)} с`:'❌ Невірний пароль';
      pwInput.value = '';
      pwInput.focus();
    }
  };
  unlockBtn.onclick = tryPassword;
  pwInput.onkeydown = e=>{ if(e.key==='Enter') tryPassword(); };

  let requesting=false;
  const tryBiometric = async ()=>{
    if(requesting)return false;
    if(finished||document.hidden)return false;
    const generation=mtLockGeneration;
    if(!settings.appLockBiometricEnabled || !settings.appLockCredentialId) return false;
    try{
      requesting=true;
      const early=typeof mtEarlyBiometric!=='undefined' ? mtEarlyBiometric.take(settings) : null;
      const credId = securityBase64ToBytes(settings.appLockCredentialId);
      const cred = early ? await early : await navigator.credentials.get({publicKey:{
        challenge:crypto.getRandomValues(new Uint8Array(32)),
        allowCredentials:[{id:credId,type:'public-key'}],
        userVerification:'required',
        timeout:30000
      }});
      if(cred&&cred.rawId&&settings.appLockBiometricEnabled&&
         securityBytesToBase64(new Uint8Array(cred.rawId))===settings.appLockCredentialId){
        return finishUnlock(generation);
      }
    }catch(err){ /* скасовано або не підтримується — лишається пароль */ }
    finally{requesting=false;}
    return false;
  };

  if(settings.appLockBiometricEnabled && settings.appLockCredentialId && window.PublicKeyCredential){
    bioBtn.classList.remove('hidden');
    bioBtn.onclick = tryBiometric;
    tryBiometric();
  } else {
    bioBtn.classList.add('hidden');
  }
};


// Keep the draft mounted while the foreground session is locked.
if(typeof document!=='undefined'&&document.addEventListener){
  (()=>{
    let idle,hiddenAt=null,locking=false,visibleSecret=null,maskTimer;
    function mask(){
      clearTimeout(maskTimer);
      if(visibleSecret)visibleSecret.textContent='Показати';
      visibleSecret=null;
      document.getElementById('f_credRaw')?.classList.remove('mt-show-credentials');
    }
    function enabled(){return settings.appLockEnabled&&!!(settings.appLockPasswordVerifier||settings.appLockPasswordHash);}
    function arm(){
      clearTimeout(idle);
      if(!document.hidden&&enabled())idle=setTimeout(lock,5*60*1000);
    }
    function lock(){
      mask();
      const screen=document.getElementById('lockScreen');
      if(locking||!enabled()||!screen?.classList.contains('hidden'))return;
      locking=true;
      showLockScreen(()=>{locking=false;arm();});
    }
    function hide(){
      mask();clearTimeout(idle);
      const input=document.getElementById('lockPasswordInput');
      if(input)input.value='';
      if(hiddenAt===null)hiddenAt=Date.now();
      if(enabled())document.body.classList.add('mt-background');
    }
    function resume(){
      if(document.hidden)return;
      const expired=hiddenAt!==null&&Date.now()-hiddenAt>=30000;
      hiddenAt=null;
      if(expired){++mtLockGeneration;lock();}
      document.body.classList.remove('mt-background');
      arm();
    }
    document.addEventListener('visibilitychange',()=>document.hidden?hide():resume());
    globalThis.addEventListener?.('pagehide',hide);
    globalThis.addEventListener?.('pageshow',resume);
    for(const event of ['pointerdown','keydown','input'])document.addEventListener(event,arm,{passive:true,capture:true});
    document.addEventListener('click',event=>{
      const button=event.target.closest?.('.mt-reveal');
      if(!button||document.hidden||document.body.classList.contains('mt-session-locked'))return;
      const close=visibleSecret===button;
      mask();if(close)return;
      if(button.id==='mtRevealCredentials'){
        document.getElementById('f_credRaw')?.classList.add('mt-show-credentials');
        button.textContent='Сховати';
      }else{
        const t=tickets.find(row=>String(row.id)===button.dataset.ticketKey);
        if(!t?.password)return;
        button.textContent=t.password;
      }
      visibleSecret=button;maskTimer=setTimeout(mask,10000);
    });
  })();
}
