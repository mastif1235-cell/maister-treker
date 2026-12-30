'use strict';
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const security=fs.readFileSync(path.join(__dirname,'../../js/security-telegram.js'),'utf8');
module.exports=context=>vm.runInContext(security,context,{filename:'js/security-telegram.js'});
