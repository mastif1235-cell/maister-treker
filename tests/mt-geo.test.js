'use strict';
const assert=require('node:assert/strict'),m=require('../js/tools-core'),a=require('../js/address-suggestions');
const t={city:'А',street:'Б',house:'1',apartment:'7',geoLat:10,geoLng:20,date:'31.12.2026'},u={...t,date:'01.01.2027',geoLat:11};
for(const rows of [[t,u],[u,t]]){
 const home=m.mapObjects(rows)[0];
 assert.equal(home.lat,11);assert.equal(home.category,'apartment');
}
assert.equal(m.mapObjects([t,{...t,apartment:'8',geoLat:null,geoLng:null}])[0].profiles.length,2);
assert.equal(m.mapObjects([t,{...t,city:'В'}]).length,2);
assert.equal(m.explicitCoordinates({geoLat:'',geoLng:''}),null);
assert.deepEqual(m.parseCoordinates(m.googleMapsUrl(t)),{lat:10,lng:20});
assert.equal(m.parseCoordinates('91,25'),null);
const conf={streets:{A:Array.from({length:41},(_,i)=>'S'+i)}};
assert.equal(a.streetAfterCitySelection(conf,[],'A','S40'),'S40');
assert.equal(a.matches(["Кам'яна"],'Кам’яна').length,1);
console.log('PASS MT map and streets');
assert.equal(m.parseCoordinates('https://example.invalid/?q=48,1209'),null);
assert.equal(m.parseCoordinates('https://example.invalid/@48,1209,17z'),null);
const point={lat:10,lng:20},gps={...point,accuracy:125};
const pinned={...t,...m.geoStamp(point,null,'manual',2000)};
const coarse={...u,...m.geoStamp(point,gps,'manual',3000)};
assert.equal(m.latestPosition([coarse,pinned]),pinned);
assert.equal(m.latestPosition([u,pinned]),pinned);
assert.equal(m.geoStamp({lat:12,lng:20},gps).geoSource,'manual');
assert.equal(m.geoStamp(null).geoRecordedAt,null);
assert.equal(m.geoStamp(point,gps).geoAccuracy,125);
const precise={...u,...m.geoStamp(point,{...gps,accuracy:4},'manual',4000)};
assert.equal(m.latestPosition([precise,pinned]),precise);
assert.equal(t.geoRecordedAt,undefined);
