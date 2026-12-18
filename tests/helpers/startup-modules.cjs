'use strict';
// Inspect the committed shell and verify the exact bytes of each loaded group.
const fs=require('node:fs'),assert=require('node:assert/strict');
const {files,groups,output}=require('../../scripts/build-startup.cjs')();
for(const name of ['index.html','sw.js',...output]){
  assert.ok(fs.readFileSync(name).equals(files.get(name)),name+' requires a rebuild');
}
const expand=name=>groups[output.indexOf(name)]||[name];
const loaded=Array.from(fs.readFileSync('index.html','utf8').matchAll(/<script src="([^"]+)"/g),m=>m[1]).flatMap(expand);
const cached=Array.from(fs.readFileSync('sw.js','utf8').split('];')[0].matchAll(/'\.\/([^']+)'/g),m=>m[1]).flatMap(expand);
module.exports={loaded,cached};
