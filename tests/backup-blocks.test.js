'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),B=require('../js/backup-blocks');
const password='local synthetic password',id='idb:p',url='data:image/png;base64,YQ==';
const data={tickets:[{id:'a',photos:[id]}],trash:[{photo:id}],networkPoints:[{photoKeys:[id]}]};
async function make(src){
  const parts=[];await B.pack(src,password,b=>parts.push(b));return new Blob(parts);
}
test('v2: references are shared and all blocks authenticate',async()=>{
  const f=await make(B.encode(data,async()=>url)),photos=[];
  assert.deepEqual(await B.read(f,password,()=>true,(k,v)=>photos.push([k,v])),data);
  assert.deepEqual(photos,[[id,url]]);
  await assert.rejects(B.read(f,'incorrect',()=>true),/PASSWORD/);
  await assert.rejects(make(B.encode(data,async()=>null)),/MISSING/);
  for(const p of [0,12,24,37,f.size-1]){
    const b=new Uint8Array(await f.arrayBuffer());b[p]^=1;
    await assert.rejects(B.read(new Blob([b]),password,()=>true));
  }
  await assert.rejects(B.read(f.slice(0,-1),password,()=>true));
  await assert.rejects(B.read(new Blob([f,'!']),password,()=>true));
});
test('reject swapped blocks and splice from another file',async()=>{
  const chunks=[new Uint8Array(B.BLOCK),new Uint8Array(B.BLOCK)];
  const a=await make(chunks),b=await make(chunks),n=B.BLOCK+20;
  for(const file of [new Blob([a.slice(0,24),a.slice(24+n,24+2*n),a.slice(24,24+n),a.slice(-28)]),
    new Blob([a.slice(0,24+n),b.slice(24+n)])]){
    await assert.rejects(async()=>{for await(const _ of B.unpack(file,password)){}},/PASSWORD|DAMAGED/);
  }
});
if(process.env.MT_BIG==='1')test('1 GiB authenticated file on disk with limited heap',async()=>{
  const fs=require('fs'),os=require('os'),path=require('path');
  const f=path.join(os.tmpdir(),crypto.randomUUID()+'.mtbackup');
  const chunk=new Uint8Array(B.BLOCK),fd=fs.openSync(f,'wx');
  try{
    try{await B.pack(Array(256).fill(chunk),password,b=>assert.equal(fs.writeSync(fd,b),b.length));}
    finally{fs.closeSync(fd);}
    let total=0;
    for await(const part of B.unpack(await fs.openAsBlob(f),password))total+=part.length;
    assert.equal(total,B.LIMIT);
    console.log('bytes',total,'peak RSS KiB',process.resourceUsage().maxRSS);
    await assert.rejects(B.pack([new Uint8Array(1),...Array(256).fill(chunk)],password,()=>{}),/TOO_LARGE/);
  }finally{fs.unlinkSync(f);}
});

if(process.env.MT_BIG==='1')test('500 MiB image payload through file codec and restore iterator',async()=>{
  const fs=require('fs'),os=require('os'),path=require('path');
  const f=path.join(os.tmpdir(),crypto.randomUUID()+'.mtbackup');
  const records={tickets:Array.from({length:250},(_,i)=>({id:String(i),photos:['idb:'+i]}))};
  const bytes=Buffer.alloc(2*1024**2,13);
  const picture='data:image/jpeg;base64,'+bytes.toString('base64');
  const fd=fs.openSync(f,'wx');
  try{
    try{await B.pack(B.encode(records,()=>picture),password,b=>assert.equal(fs.writeSync(fd,b),b.length));}
    finally{fs.closeSync(fd);}
    const names=new Set();
    const out=await B.read(await fs.openAsBlob(f),password,()=>true,(key,src)=>{
      assert.equal(src,picture);names.add(key);
    });
    assert.equal(names.size,250);assert.deepEqual(out,records);
    console.log('500 MiB photos peak RSS KiB',process.resourceUsage().maxRSS);
  }finally{fs.unlinkSync(f);}
});
