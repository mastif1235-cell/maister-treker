'use strict';
const assert=require('node:assert/strict');
const {runUnitTests}=require('../scripts/run-unit-tests.cjs');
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
