'use strict';
const fs=require('node:fs'),crypto=require('node:crypto'),vm=require('node:vm'),assert=require('node:assert/strict');
const hash=(b,encoding='hex')=>crypto.createHash('sha256').update(b).digest(encoding);
function build(){
 const read=name=>fs.readFileSync(name,'utf8');
 const proof=JSON.parse(read('runtime-proof.json'));
 const html=read('index.html'),sw=read('sw.js'),files=new Map();
 const assets=[...sw.split('];')[0].matchAll(/'\.\/([^']+)'/g)].map(m=>m[1]);
 const names=require('./startup-order.json');
 const bundle=/^js\/boot-[0-9a-f]{16}\.js$/;
 for(const key of [...assets.filter(n=>!bundle.test(n)),...names,'sw.js','runtime-proof.json','_headers']){
  assert.ok(!key.includes('..')&&!key.startsWith('/'));
  files.set(key,fs.readFileSync(key));
 }
 assert.equal(new Set(names).size,names.length);
 const separate=new Set(['js/core-utils.js','js/early-biometric.js','app.js','js/runtime-guard.js','js/app-lock-core.js','js/backup-system.js','js/restore-from-sheets.js',...Object.keys(proof.assets).map(n=>n.slice(2))]);
 const groups=[];
 let current;
 for(const name of names){
  const source=files.get(name).toString();
  const strict=/^(['"])use strict\1/.test(source.replace(/^(?:\s|\/\*[\s\S]*?\*\/|\/\/[^\n]*\n)*/,''));
  if(separate.has(name)||name.startsWith('js/security-')||strict){
   groups.push([name]);current=null;
  }else{
   if(!current||current.length>=24){current=[];groups.push(current);}
   current.push(name);
  }
 }
 const output=[];
 for(const group of groups){
  if(group.length===1){output.push(group[0]);continue;}
  const text=group.map(name=>{
   return '// '+name+'\n'+files.get(name).toString()+'\n;';
  }).join('\n');
  const name='js/boot-'+hash(text).slice(0,16)+'.js';
  new vm.Script(text,{filename:name});
  files.set(name,Buffer.from(text));output.push(name);
 }
 assert.deepEqual(groups.flat(),names);
 const head=html.slice(0,html.indexOf('<script src=')),tail=html.slice(html.lastIndexOf('</script>')+9);
 const page=head+output.map(name=>'<script src="'+name+'" integrity="sha256-'+hash(files.get(name),'base64')+'"></script>').join('\n')+tail;
 files.set('index.html',Buffer.from(page));
 // Map workers/modules also import standalone files that may have a copy in a boot bundle.
 const mapRuntime=Array.from((sw.match(/const MAP_RUNTIME_ASSETS\s*=\s*(\[[\s\S]*?\]);/)?.[1]||'').matchAll(/'\.\/([^']+)'/g),m=>m[1]);
 const cache=[...new Set(['./',...assets.filter(n=>!bundle.test(n)&&!names.includes(n)).map(n=>'./'+n),...mapRuntime.map(n=>'./'+n),...output.map(n=>'./'+n)])];
 const worker=sw.replace(/const CORE_ASSETS = \[[\s\S]*?\];/,"const CORE_ASSETS = [\n  '"+cache.join("',\n  '")+"'\n];");
 const integrity=Object.fromEntries(['./','./index.html','./styles.css',...assets.filter(n=>n==='js/ticket-voice.js').map(n=>'./'+n),...output.map(n=>'./'+n)].map(asset=>
  [asset,'sha256-'+hash(files.get(asset.slice(2)||'index.html'),'base64')]));
 files.set('sw.js',Buffer.from(worker.replace(/const MT_INSTALL_INTEGRITY = [^;]*;/,
  'const MT_INSTALL_INTEGRITY = '+JSON.stringify(integrity,null,2)+';')));
 return {files,names,output,cache,groups};
}
module.exports=build;
if(require.main===module){
 const {files,names,output}=build();
 const check=process.argv.includes('--check');
 for(const name of ['index.html','sw.js',...output.filter(n=>n.startsWith('js/boot-'))]){
  if(check)assert.ok(fs.readFileSync(name).equals(files.get(name)),name+' is stale');
  else fs.writeFileSync(name,files.get(name));
 }
 require('node:child_process').execFileSync(process.execPath,['scripts/build-runtime-proof.cjs',...(check?['--check']:[])],{stdio:'inherit'});
 console.log(names.length,'->',output.length);
}
