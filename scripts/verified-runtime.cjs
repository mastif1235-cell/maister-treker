'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const read=name=>fs.readFileSync(path.resolve(__dirname,'..',name));
const {cacheName,assets}=require('../runtime-proof.json');
const {runtime,recorded}=require('./release-identity-core.cjs').verifyReleaseIdentity({cacheName,assets,identity:require('./release-identity.json')});
if(!recorded||!read('sw.js').toString().includes("const CACHE_NAME = '"+cacheName+"'")||
   !read('app.js').toString().includes("MTAppRuntimeRevision = '"+runtime+"'"))throw Error('Unverified release');
for(const [file,hash] of Object.entries(assets)){
 if(crypto.createHash('sha256').update(read(file)).digest('hex')!==hash)throw Error('Wrong digest '+file);
}
module.exports={cacheName,runtime};
