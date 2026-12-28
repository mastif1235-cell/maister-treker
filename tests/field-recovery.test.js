const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const src=n=>fs.readFileSync('js/'+n+'.js','utf8');
const test=require('node:test');
test('queue writer and crash before completion',()=>{
 let disk,fail=false,writer=false;
 const c=vm.createContext({naryadQueue:[{id:'N'}],tickets:[],MTSingleWriterLock:{warn:()=>writer},localStorage:{setItem(k,v){if(fail)throw Error();disk=v}},naryadItemDate:()=>1,formatDate(){},showToast(){}});
 vm.runInContext(src('storage-orchestration').split('/* Keep the main array')[0],c);
 assert.equal(c.saveNaryadQueue(),false);writer=true;
 assert(c.mtReserveOrder('N','T'));fail=true;c.tickets.push({id:'T'});
 assert.equal(c.mtFinishOrder('N','T'),false);assert(!c.naryadQueue[0].done);
 c.naryadQueue=JSON.parse(disk);assert(!c.mtReserveOrder('N','T2'));
 fail=false;c.mtRecoverOrders();c.mtRecoverOrders();
 assert.equal(JSON.parse(disk)[0].ticketId,'T');assert.equal(c.tickets.length,1);
});
test('order survives draft load and discard releases diagnostics before photo deletion',()=>{
 const s=src('ticket-editor-domain');
 assert.match(s,/orderId:.*naryadPendingCompletionId/);assert.match(s,/draft\.orderId/);
 const removed=[],c=vm.createContext({calcState:{photos:['idb:a','idb:b']},calcOriginalPhotoKeys:[],toolsPhotoKeyStillUsed:k=>k==='idb:b',toolsClearCalculatorDraft:()=>removed.push('draft'),deletePhotoKey:k=>removed.push(k)});
 vm.runInContext(s.slice(s.indexOf('function cleanupUnsavedNewPhotos'),s.indexOf('function mtHasEditingId')),c);
 c.cleanupUnsavedNewPhotos();assert.deepEqual(removed,['draft','idb:a']);
});
