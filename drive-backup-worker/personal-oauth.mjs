const scope = 'https://www.googleapis.com/auth/drive.file';
const googleToken = 'https://oauth2.googleapis.com/token';
const authorize = 'https://accounts.google.com/o/oauth2/v2/auth';
const endpoint = 'https://www.googleapis.com/drive/v3/files';
const enc = new TextEncoder();
const dec = new TextDecoder();
const encode = bytes => btoa(String.fromCharCode(...bytes)).replace(/=+$/, '').replace(/\+/g,'-').replace(/\//g,'_');
const decode = raw => Uint8Array.from(atob(raw.replace(/-/g,'+').replace(/_/g,'/')), c=>c.charCodeAt(0));
const random = size => encode(crypto.getRandomValues(new Uint8Array(size)));
const sessionCookie = '__Host-mt-drive-flow';
const ttl = 8 * 60;
const headers = {'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'};
const json = (status, value, extra={})=>new Response(JSON.stringify(value),{status,headers:{...headers,'Content-Type':'application/json',...extra}});
const requestOpts = {redirect:'manual'};
const parts = (request, name) => request.headers.get('cookie')?.split(';').map(s=>s.trim()).filter(s=>s.startsWith(name+'=')).map(s=>s.slice(name.length+1)) || [];
const cookie = (value, age) => sessionCookie+'='+value+'; Path=/; Max-Age='+age+'; Secure; HttpOnly; SameSite=Lax';
const unix = ()=>Math.floor(Date.now()/1000);

export const marker='mt-private-backups-v1';
async function key(env) {
  if(!env.DRIVE_CLIENT_SECRET||!env.OAUTH_CALLBACK)throw Error('Config');
  const material=await crypto.subtle.importKey('raw',enc.encode(env.DRIVE_CLIENT_SECRET),'HKDF',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:enc.encode(env.OAUTH_CALLBACK),
    info:enc.encode('mt-private-drive-v1')},material,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
async function seal(env, purpose, value) {
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const buf=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(purpose)},await key(env),enc.encode(JSON.stringify(value)));
  return encode(iv)+'.'+encode(new Uint8Array(buf));
}
async function open(env,purpose,box) {
  const match=/^([A-Za-z0-9_-]{16})\.([A-Za-z0-9_-]{20,3500})$/.exec(box||'');
  if(!match)throw Error('Token');
  const data=await crypto.subtle.decrypt({name:'AES-GCM',iv:decode(match[1]),additionalData:enc.encode(purpose)},await key(env),decode(match[2]));
  return JSON.parse(dec.decode(data));
}
function within(s) {return Number.isInteger(s?.exp)&&s.exp>=unix()&&s.exp<=unix()+ttl;}
function cfg(env) {
  const callback=new URL(env.OAUTH_CALLBACK);
  const home=new URL(env.OAUTH_RETURN);
  if(callback.protocol!=='https:'||callback.pathname!=='/oauth/callback'||callback.search||callback.hash||
      home.origin!==env.APP_ORIGIN||home.search||home.hash||
      home.protocol!=='https:'||
      !env.DRIVE_CLIENT_ID||!env.DRIVE_CLIENT_SECRET)throw Error('Config');
  return {callback,home};
}
const clientMatches=(env,flow)=>flow.client===env.DRIVE_CLIENT_ID;
const authHeaders = access=>({Authorization:'Bearer '+access});
const clear = {'Set-Cookie':cookie('',0)};

export function createPersonalOauth(fetcher=fetch) {
  return {
    // Bind this consent flow to the device that initiated it.
    async prepare(env) {
      const {callback}=cfg(env);
      if(!/^[A-Za-z0-9_-]{43}$/.test(env.deviceHash||''))throw Error('Device');
      const nonce=random(32);
      const launch=new URL('/oauth/start',callback);
      launch.searchParams.set('ticket',await seal(env,'mt-drive-launch-v1',{device:env.deviceHash,nonce,exp:unix()+ttl, client:env.DRIVE_CLIENT_ID}));
      return {url:launch.href,nonce};
    },
    // The OAuth grant never leaves the Worker in plaintext. Pair it with the device key before use.
    async credentials(env, box) {
      const grant=await open(env,'mt-drive-grant-v1',box);
      if(grant.device!==env.deviceHash||!clientMatches(env,grant)||typeof grant.refresh!=='string'||!grant.refresh||
        !/^[A-Za-z0-9_-]{10,150}$/.test(grant.folder||''))throw Error('Grant');
      return {refresh:grant.refresh,folder:grant.folder};
    },
    async uploadSession(env,location,archive=null) {
      return seal(env,'mt-upload-v1',{location,archive,device:env.deviceHash,folder:env.DRIVE_FOLDER_ID,exp:unix()+(archive?6*86400:3600)});
    },
    async uploadUrl(env,session,details=false) {
      const saved=await open(env,'mt-upload-v1',session);
      if(saved.device!==env.deviceHash||saved.folder!==env.DRIVE_FOLDER_ID||saved.exp<unix())throw Error('Session');
      return details?saved:saved.location;
    },
    async handle(request,env) {
      const url=new URL(request.url);
      if(!['/oauth/start','/oauth/callback'].includes(url.pathname))return null;
      let step='CONFIG';
      try {
        const {callback,home}=cfg(env);
        if(request.method!=='GET'||url.origin!==callback.origin) return json(400,{code:'AUTH'});
        if(url.pathname==='/oauth/start'){
          const tickets=url.searchParams.getAll('ticket');
          if(tickets.length!==1) return json(400,{code:'AUTH'});
          const ticket=await open(env,'mt-drive-launch-v1',tickets[0]);
          if(!within(ticket)||!clientMatches(env,ticket))return json(400,{code:'AUTH'});
          const flow={device:ticket.device,nonce:ticket.nonce,state:random(32),verifier:random(48),exp:unix()+ttl,client:env.DRIVE_CLIENT_ID};
          const next=new URL(authorize);
          next.search=new URLSearchParams({
            client_id:env.DRIVE_CLIENT_ID,redirect_uri:callback.href,response_type:'code',scope,
            state:flow.state,code_challenge:encode(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(flow.verifier)))),
            code_challenge_method:'S256',access_type:'offline',prompt:'consent'
          });
          return new Response(null,{status:302,headers:{...headers,Location:next.href,
            'Set-Cookie':cookie(await seal(env,'mt-drive-session-v1',flow),ttl)}});
        }
        step='SESSION';
        const matches=parts(request,sessionCookie);
        if(matches.length!==1)return json(400,{code:'COOKIE'},clear);
        const flow=await open(env,'mt-drive-session-v1',matches[0]);
        step='STATE';
        const states=url.searchParams.getAll('state'), codes=url.searchParams.getAll('code');
        if(!within(flow))return json(400,{code:'EXPIRED'},clear);
        if(!clientMatches(env,flow)||states.length!==1||states[0]!==flow.state)return json(400,{code:'STATE'},clear);
        if(codes.length!==1||
            !codes[0]||codes[0].length>2048||url.searchParams.has('error'))return json(400,{code:'CONSENT'},clear);
        step='EXCHANGE';
        const t=await fetcher(googleToken,{
          ...requestOpts,method:'POST',body:new URLSearchParams({client_id:env.DRIVE_CLIENT_ID,
            client_secret:env.DRIVE_CLIENT_SECRET,redirect_uri:callback.href,grant_type:'authorization_code',
            code:codes[0],code_verifier:flow.verifier})
        });
        if(!t.ok){
          const error=(await t.json().catch(()=>({}))).error;
          return json(401,{code:error==='invalid_grant'?'GRANT':error==='invalid_client'?'CLIENT':'EXCHANGE'},clear);
        }
        const data=await t.json();
        if(data.scope!==scope)return json(401,{code:'SCOPE'},clear);
        if(data.token_type?.toLowerCase()!=='bearer'||!data.access_token||
          typeof data.refresh_token!=='string'||!data.refresh_token||data.refresh_token.length>1500)return json(401,{code:'REFRESH'},clear);
        step='FOLDER';
        const mimeType='application/vnd.google-apps.folder';
        const fields='id,mimeType,shared,ownedByMe,trashed,appProperties,capabilities(canAddChildren)';
        const search=new URLSearchParams({spaces:'drive',pageSize:'2',
          q:"trashed = false and mimeType = '"+mimeType+"' and appProperties has { key='purpose' and value='"+marker+"' }",
          fields:'nextPageToken,incompleteSearch,files('+fields+')'});
        const list=await fetcher(endpoint+'?'+search,{...requestOpts,headers:authHeaders(data.access_token)});
        if(!list.ok)throw Error('Search');
        const found=await list.json();
        if(found.nextPageToken||found.incompleteSearch||!Array.isArray(found.files)||found.files.length>1)throw Error('Ambiguous');
        let folder=found.files[0];
        if(!found.files.length){
          const f=await fetcher(endpoint+'?fields='+encodeURIComponent(fields),{
            ...requestOpts,method:'POST',headers:{...authHeaders(data.access_token),'Content-Type':'application/json'},
            body:JSON.stringify({name:'Майстер-Трекер · Резервні копії',mimeType,appProperties:{purpose:marker}})
          });
          if(!f.ok)throw Error('Create');
          folder=await f.json();
        }
        if(!/^[A-Za-z0-9_-]{10,150}$/.test(folder.id||'')||folder.mimeType!==mimeType||
           folder.appProperties?.purpose!==marker||folder.capabilities?.canAddChildren!==true||
           folder.shared!==false||folder.ownedByMe!==true||folder.trashed!==false)return json(502,{code:'FOLDER'},clear);
        step='SEAL';
        home.hash=new URLSearchParams({nonce:flow.nonce,mtDriveGrant:await seal(env,'mt-drive-grant-v1',{
          device:flow.device,refresh:data.refresh_token,folder:folder.id,client:env.DRIVE_CLIENT_ID
        })});
        return new Response(null,{status:303,headers:{...headers,...clear,Location:home.href}});
      }catch(_){return json(step==='FOLDER'?502:400,{code:step},clear);}
    }
  };
}
