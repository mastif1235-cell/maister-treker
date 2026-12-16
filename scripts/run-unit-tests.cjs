'use strict';
const fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process');
function runUnitTests(files,run=spawnSync){
 const failed=[];
 for(const file of files){
  try{
   const result=run(process.execPath,[file],{stdio:'inherit'});
   if(result.error||result.status!==0)failed.push(file);
  }catch(_error){failed.push(file);}
 }
 return {total:files.length,failed};
}
if(require.main===module){
 const root=path.join(__dirname,'..'),dir=path.join(root,'tests');
 const files=fs.readdirSync(dir).filter(n=>n.endsWith('.test.js')).sort().map(n=>path.join(dir,n));
 const result=runUnitTests(files);
 console.log('Unit tests: '+(result.total-result.failed.length)+'/'+result.total+' passed');
 if(result.failed.length){console.error('Failed files:',result.failed);process.exitCode=1;}
}
module.exports={runUnitTests};
