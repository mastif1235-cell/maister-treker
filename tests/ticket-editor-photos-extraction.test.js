'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const crypto=require('node:crypto');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8').replace(/\r\n/g,'\n');
const source=read('js/ticket-editor-photos.js');
assert.equal(crypto.createHash('sha256').update(source.slice(source.indexOf('function renderPhotoPreview(){')).trim()).digest('hex'),
  'c70e6dc09dcf39081a1b1f7b8230553fbd30f7846a30cad70219693790e27b23');
for(const name of ['renderPhotoPreview','handlePhotoFile']) {
  assert.doesNotMatch(read('js/ticket-editor-domain.js'),new RegExp('function '+name+'\\('));
  assert.match(source,new RegExp('function '+name+'\\('));
}
assert.doesNotMatch(source,/addEventListener|setInterval|setTimeout/);
const {loaded:bootModules,cached:cachedModules}=require('./helpers/startup-modules.cjs');
const editorIndex=bootModules.indexOf('js/ticket-editor-domain.js');
const photosIndex=bootModules.indexOf('js/ticket-editor-photos.js');
assert.ok(editorIndex>=0 && editorIndex<photosIndex && photosIndex<bootModules.indexOf('js/tickets-bindings.js'));
assert.equal(cachedModules.filter(file=>file==='js/ticket-editor-photos.js').length,1);
const elements={};
const callbacks=[];const deleted=[];const cache=[];
(async()=>{
const context={URL:{createObjectURL:()=> 'fixture',revokeObjectURL(){}},formTouchedByUser:false,saveDraftToLocalStorage:async()=>true,calcState:{photos:['original'],tgPhotoFileIds:['tg-original']},formSessionId:1,
  document:{getElementById:id=>elements[id]||(elements[id]={}),createElement:()=>({getContext:()=>({drawImage(){}}),toDataURL:()=> 'data:image/jpeg;base64,test'})},
  getPhotoCached:(key,cb,fallback)=>{assert.equal(key,'original');assert.equal(fallback,'tg-original');return 'cached-original';},
  FileReader:class {readAsDataURL(){this.onload({target:{result:'input'}});}},
  Image:class {constructor(){this.width=1600;this.height=800;}async decode(){}},
  storePhoto:()=>({then:cb=>callbacks.push(cb)}),deletePhotoKey:key=>deleted.push(key),photoCacheSet:(...args)=>cache.push(args),showToast(){}
};
vm.createContext(context);vm.runInContext(source,context);
assert.deepEqual(elements,{},'script load has no DOM/storage effects');
context.renderPhotoPreview();
assert.equal(elements.photoPreview0.src,'cached-original');
context.handlePhotoFile({});await new Promise(setImmediate);
assert.deepEqual(context.calcState.photos,['original'],'existing photo retained while storage is pending');
context.getPhotoCached=key=>'cached-'+key;
callbacks.shift()('new-photo');await new Promise(setImmediate);
assert.deepEqual(context.calcState.photos,['original','new-photo']);
assert.equal(context.calcState.photo,'original');
assert.equal(cache.length,1);
context.handlePhotoFile({});await new Promise(setImmediate);
context.formSessionId++;
callbacks.shift()('stale-photo');await new Promise(setImmediate);
assert.deepEqual(deleted,['stale-photo'],'only newly created photo from obsolete session cleaned up');
assert.deepEqual(context.calcState.photos,['original','new-photo']);
context.calcState.photos.push('third');
context.renderPhotoPreview();context.handlePhotoFile({});await new Promise(setImmediate);
assert.equal(elements.photoCameraBtn.disabled,true);
assert.equal(elements.photoGalleryBtn.disabled,true);
assert.equal(elements.ticketPhotoCount.textContent,'3/3');
assert.equal(callbacks.length,0,'three-photo limit preserved');
console.log('PASS photo extraction: exact body, load order, preview, existing/new photos, obsolete session, limit');

})().catch(e=>{console.error(e);process.exitCode=1;});
