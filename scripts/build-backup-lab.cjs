'use strict';
// Local static artifact only. No server, publishing credentials or deployment.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const target=path.resolve(process.argv[2]||'../MT-Ulefone-9245');
if(fs.existsSync(target))throw Error('Choose a new empty output path');
const read=f=>fs.readFileSync(f,'utf8'),hash=(s,fmt='base64')=>crypto.createHash('sha256').update(s).digest(fmt);
function put(name,text){
  if(name.includes('..')||path.isAbsolute(name))throw Error('Invalid asset');
  const file=path.join(target,name);
  fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,text);
}
let sw=read('sw.js');
for(const [,f] of sw.split('];')[0].matchAll(/'\.\/([^']+)'/g))put(f,fs.readFileSync(f));
const guard=String.raw`'use strict';
(()=>{
  const local=value=>{try{const u=new URL(value,location.href);return u.origin===location.origin;}catch{return false;}};
  const original=window.open.bind(window);
  window.open=(url,...rest)=>local(url)?original(url,...rest):null;
  for(const type of ['click','auxclick'])window.addEventListener(type,e=>{
    const a=e.target.closest?.('a[href]');
    if(a&&!local(a.href)){e.preventDefault();e.stopImmediatePropagation();}
  },true);
  window.navigation?.addEventListener('navigate',e=>{if(e.cancelable&&!local(e.destination.url))e.preventDefault();});
})();`;
const lab=guard+'\n'+read('e2e/helpers/large-lab.js');
put('lab.js',lab);
const csp="default-src 'self';script-src 'self';style-src 'self' 'unsafe-inline';img-src 'self' blob: data:;connect-src 'self';worker-src 'self';object-src 'none';frame-src 'none';base-uri 'self';form-action 'none'";
const panel=`<section class="card">
  <strong>Локальний тест · без інтернету</strong>
  <p>Лише вигадані дані. Один запуск у порожньому профілі. Для великих тестів залиште декілька ГБ вільними.</p>
  <select id="labSize" aria-label="Демо-фото"><option value="8">8 МіБ</option><option value="64">64 МіБ</option><option value="500">500 МіБ</option><option value="1000">1000 МіБ</option></select>
  <button type="button" id="labSeed" class="btn">Створити демо-дані</button>
  <button type="button" id="labDrive" class="btn">Імітувати обрив завантаження</button>
  <p id="labNote" role="status"></p>
</section>`;
const html=read('index.html').replace(/(http-equiv="Content-Security-Policy" content=")[^"]+/, '$1'+csp)
 .replace('</head>','<script src="lab.js" integrity="sha256-'+hash(lab)+'"></script></head>')
 .replace('<body>','<body><div style="position:fixed;top:0;right:0;z-index:999999;background:#ffe361;color:#111;padding:3px;pointer-events:none;font-size:11px">ТЕСТ 92.46 · OFFLINE</div>')
 .replace('<title>','<title>ТЕСТ 92.46 · ').replace('<button type="button" class="btn btn-block" id="largeSave"',panel+'<button type="button" class="btn btn-block" id="largeSave"')
 .replace('<details id="monthlyDriveBackupSettings">','<details id="monthlyDriveBackupSettings" hidden inert>');
put('index.html',html);
const manifest=JSON.stringify({...JSON.parse(read('manifest.json')),name:'Майстер-Трекер · ТЕСТ 92.46',short_name:'ТЕСТ 92.46'});
put('manifest.json',manifest);
const proof=JSON.parse(read('runtime-proof.json'));proof.assets['./index.html']=hash(html,'hex');
put('runtime-proof.json',JSON.stringify(proof,null,2));
sw=sw.replaceAll(hash(read('index.html')),hash(html)).replaceAll(hash(read('manifest.json')),hash(manifest))
 .replace('const CORE_ASSETS = [',"const CORE_ASSETS = [\n  './lab.js',")
 .replace('const MT_INSTALL_INTEGRITY = {','const MT_INSTALL_INTEGRITY = {\n  "./lab.js": "sha256-'+hash(lab)+'",')
 .replace('if (url.origin !== self.location.origin) return;', 'if (url.origin !== self.location.origin) {e.respondWith(Response.error());return;}');
put('sw.js',sw);
put('_headers','/*\n  Content-Security-Policy: '+csp+";frame-ancestors 'none'\n  X-DNS-Prefetch-Control: off\n  Referrer-Policy: no-referrer\n  X-Robots-Tag: noindex, nofollow\n  Cache-Control: no-store\n");
console.log(target);
