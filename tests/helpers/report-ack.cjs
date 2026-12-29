'use strict';
module.exports=function reportItems(request){
  return ['tickets','deletes'].flatMap(kind=>(request[kind]||[]).map(row=>({
    ticket_id:row.ticket_id,action:kind==='tickets'?'upsert':'delete',
    source_version:row.source_version,status:'synced',code:'OK'
  })));
};
