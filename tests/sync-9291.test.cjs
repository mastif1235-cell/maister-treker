'use strict';
const assert=require('node:assert/strict'),path=require('node:path'),{execFileSync}=require('node:child_process');
for(const [suite,count] of Object.entries({probes:25,edges:12,channels:19,more:18,worker:15,fields:9,strict:16})){
  const result=execFileSync(process.execPath,[path.join(__dirname,'sync-9291',suite+'.cjs')],{
    encoding:'utf8',env:{...process.env,TZ:'Europe/Kyiv'},timeout:180000
  });
  process.stdout.write(result);
  assert.doesNotMatch(result,/^FAIL /m);
  assert.equal(result.match(/^PASS /gm)?.length,count,suite+' did not run to completion');
}
