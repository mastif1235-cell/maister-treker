'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const calculator=fs.readFileSync('js/calculator-render.js','utf8'),hardening=fs.readFileSync('js/security-dom-final-v65-18.js','utf8');
const renderer=calculator.slice(calculator.indexOf('function renderGeoBadge(){'),calculator.indexOf('function renderCalcDiagnosticsStatus'));
const element=()=>({classList:{hidden:true,add(){this.hidden=true;},remove(){this.hidden=false;}},style:{},textContent:'',removeAttribute(name){delete this[name];}});
const elements=Object.fromEntries(['geoBadge','geoLink','geoCoordinates','geoBtn'].map(id=>[id,element()]));
const c=vm.createContext({URL,location:{href:'https://mastif1235-cell.github.io/maister-treker/index.html'},MTToolsCore:require('../js/tools-core'),calcState:{geoLink:'',geoLat:null,geoLng:null},document:{getElementById:id=>elements[id]}});
vm.runInContext(renderer,c);vm.runInContext(hardening,c);
c.renderGeoBadge();
assert.equal(elements.geoBadge.classList.hidden,true,'an empty link on the actual HTTPS origin is NOT an added location');
assert.equal(elements.geoLink.href,undefined,'an empty location never navigates to the app itself');
assert.match(elements.geoBtn.textContent,/Додати геолокацію/);
for(const invalid of ['  ','javascript:alert(1)','/relative','https://']){
 c.calcState.geoLink=invalid;c.renderGeoBadge();assert.equal(elements.geoBadge.classList.hidden,true,invalid);assert.equal(elements.geoLink.href,undefined);
}
c.calcState.geoLink='https://maps.app.goo.gl/example';c.renderGeoBadge();
assert.equal(elements.geoBadge.classList.hidden,false);assert.equal(elements.geoLink.href,'https://maps.app.goo.gl/example');
c.calcState={geoLink:'',geoLat:12.25,geoLng:20.5,geoSource:'house'};c.renderGeoBadge();
assert.equal(elements.geoBadge.classList.hidden,false);assert.match(elements.geoCoordinates.textContent,/12\.250000, 20\.500000/);
assert.match(elements.geoLink.href,/https:\/\/www\.google\.com\/maps/);
c.calcState={geoLink:'',geoLat:null,geoLng:null};c.renderGeoBadge();
assert.equal(elements.geoBadge.classList.hidden,true);assert.equal(elements.geoLink.href,undefined);assert.equal(elements.geoBtn.style.background,'');
console.log('PASS HTTPS empty, invalid, saved legacy link, real coordinates and removal badge states');
