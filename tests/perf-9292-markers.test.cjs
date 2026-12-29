const assert=require('node:assert/strict'),r=require('../js/map-marker-renderer'),crypto=require('node:crypto');
let count=0;
const doc={documentElement:{dataset:{}},defaultView:{devicePixelRatio:1},createElement(){
 let data;count++;return {getContext:()=>({createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),putImageData:p=>data=p.data}),
 toDataURL:()=>crypto.createHash('sha256').update(data).digest('hex')};
}};
for(const theme of ['light','dark','winter']){
 doc.documentElement.dataset.theme=theme==='light'?'light':'dark';doc.documentElement.dataset.holiday=theme==='winter'?'winter':'';
 const before=count;
 for(let i=0;i<210;i++){
  const category=i%3?'apartment':'Вузол',url=r.dataUrl(category,{},'classic',doc);
  if(i<2)assert.equal(url,crypto.createHash('sha256').update(r.imageData(category).data).digest('hex'));
 }
 assert.equal(count-before,2);
 for(const c in r.CATEGORIES)for(const shape of r.SHAPES)r.dataUrl(c,{shape},'classic',doc);
 assert.equal(count-before,28);
}
const b=count;
r.dataUrl('gps',{size:'large'},'classic',doc);
doc.defaultView.devicePixelRatio=2;r.dataUrl('gps',{size:'large'},'classic',doc);
assert.equal(count-b,2);
