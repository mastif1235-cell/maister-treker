const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm');
const source=fs.readFileSync('js/backup-blocks.js','utf8');
const ctx={btoa};vm.runInNewContext(source.slice(source.indexOf('  function image('),source.indexOf('  async function* encode(')),ctx);
for(const size of [0,1,2,3,255,256,12287,12288,12289,16384,16385,4194303,4194304,4194305,12*1024**2]){
 const bytes=Uint8Array.from({length:size},(_,i)=>(i*73+(i>>8))&255);
 const reference=Buffer.from(bytes).toString('base64');
 assert.ok(ctx.image(bytes)===reference,String(size));
 bytes.toBase64=()=>reference;assert.ok(ctx.image(bytes)===reference);
}
