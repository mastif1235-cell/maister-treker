'use strict';
module.exports=function mockResponse(url){
  const ext=String(url).split('.').pop();
  const type={js:'text/javascript',mjs:'text/javascript',css:'text/css',json:'application/json',png:'image/png',txt:'text/plain'}[ext]||'text/html';
  return {status:200,headers:new Headers({'Content-Type':type})};
};
