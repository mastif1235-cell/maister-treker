'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {findUnitTests,runUnitTests}=require('../scripts/run-unit-tests.cjs');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'mt-unit-discovery-'));
try{
 for(const name of ['b.test.js','a.test.mjs','c.test.cjs','helper.mjs','readme.md'])fs.writeFileSync(path.join(temp,name),'');
 fs.mkdirSync(path.join(temp,'directory.test.mjs'));
 assert.deepEqual(findUnitTests(temp).map(file=>path.basename(file)),['a.test.mjs','b.test.js','c.test.cjs']);
}finally{fs.rmSync(temp,{recursive:true,force:true});}
assert.ok(findUnitTests(__dirname).some(file=>path.basename(file)==='drive-personal-oauth.test.mjs'),'Drive OAuth test is included in the normal unit run');
const seen=[],files=['a','b','c','d'];
const result=runUnitTests(files,(_node,args)=>{
 const name=args[0];seen.push(name);
 if(name==='b')return {status:2};
 if(name==='c')throw Error('synthetic spawn failure');
 return {status:0};
});
assert.deepEqual(seen,files);
assert.deepEqual(result,{total:4,failed:['b','c']});
assert.deepEqual(runUnitTests(['x'],()=>({status:null,error:Error('synthetic')})),{total:1,failed:['x']});
console.log('PASS unit runner collects failures and continues');
