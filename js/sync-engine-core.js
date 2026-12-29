(function(root, factory){
  const api = factory();
  if(typeof module === 'object' && module.exports) module.exports = api;
  else root.MTSyncEngineCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function(){
  'use strict';

  function copy(value){ return value == null ? value : JSON.parse(JSON.stringify(value)); }
  function key(entity, id){ return entity + ':' + String(id); }
  function isDelete(action){ return action === 'deleteTicket' || action === 'deleteShift'; }
  function requestId(random){ return 'mt.' + random().replace(/[^A-Za-z0-9_-]/g, '').slice(0, 80); }
  function nextAction(entity, hasCommittedCreate, deleting){
    if(deleting) return entity === 'ticket' ? 'deleteTicket' : 'deleteShift';
    if(!hasCommittedCreate) return entity === 'ticket' ? 'addTicket' : 'addShift';
    return entity === 'ticket' ? 'updateTicket' : 'updateShift';
  }
  function mutation(entity, id, action, revision, payload, random){
    const body = Object.assign({}, copy(payload || {}), {action, id:String(id), revision});
    return {entity, id:String(id), action, revision, requestId:requestId(random), body, attempted:false};
  }

  function enqueue(state, input, random){
    return enqueueBatch(state, [input], random);
  }
  // One isolated draft per transaction. If a job fails, the caller retains
  // the original state and no partial batch is persisted.
  function enqueueBatch(state, inputs, random){
    const draft = copy(state || {records:{}});
    draft.records = draft.records || {};
    for(const input of inputs) enqueueInto(draft, input, random);
    return draft;
  }
  function enqueueInto(state, input, random){
    const recordKey = key(input.entity, input.id);
    const current = state.records[recordKey] || {entity:input.entity, id:String(input.id), committedRevision:0, tombstone:false, head:null, tail:null};
    if(current.tombstone) throw new Error('TOMBSTONED');
    const deleting = !!input.delete;
    // An edit can replace an input rejection at the same revision.
    // The server still checks that revision if an earlier send was ambiguous.
    if(['INVALID_INPUT','TICKET_DETAILS_TOO_LONG'].includes(current.conflict?.code) && current.head){
      current.head.attempted=false;current.tail=null;current.conflict=null;
    }
    const pending = current.tail || current.head;
    if(pending && isDelete(pending.action)) return state;
    const revision = pending ? pending.revision + (current.head && current.tail ? 0 : 1) : current.committedRevision + 1;
    const hasCommittedCreate = current.committedRevision > 0 || !!(current.head && (current.head.action==='addTicket'||current.head.action==='addShift'));
    let next = mutation(input.entity, input.id, nextAction(input.entity, hasCommittedCreate, deleting), revision, input.payload, random);

    if(!current.head) current.head = next;
    else if(!current.head.attempted){
      next.revision = current.head.revision;
      if(isDelete(next.action) && current.committedRevision===0 && (current.head.action==='addTicket'||current.head.action==='addShift')){
        current.head = null; current.tail = null; current.tombstone = true;
      } else {
        if(current.head.action==='addTicket'||current.head.action==='addShift'){
          next.action=current.head.action; next.body.action=current.head.action;
        }
        current.head = next;
      }
    } else {
      next.revision = current.head.revision + 1;
      if(current.tail && isDelete(current.tail.action)) return state;
      current.tail = next;
    }
    state.records[recordKey] = current;
    return state;
  }

  // Journal states are immutable. Only the selected record may be edited;
  // payloads returned to transport are still independent deep copies.
  function editRecord(state,entity,id){
    const k=key(entity,id),records={...state.records};
    if(records[k])records[k]=copy(records[k]);
    return {...state,records};
  }
  function markAttempted(state, entity, id){
    state = editRecord(state,entity,id); const record = state.records[key(entity,id)];
    if(record && record.head) record.head.attempted = true;
    return state;
  }
  function acknowledge(state, entity, id, revision){
    state = editRecord(state,entity,id); const record = state.records[key(entity,id)];
    if(!record || !record.head || record.head.revision !== revision) return state;
    record.committedRevision = revision;
    record.conflict = null;
    if(isDelete(record.head.action)) record.tombstone = true;
    record.head = record.tail; record.tail = null;
    return state;
  }
  function reconcile(state, entity, id, server){
    state = copy(state); const record = state.records[key(entity,id)];
    if(!record) return state;
    if(server.tombstone){ record.tombstone = true; record.committedRevision = server.revision; record.head = null; record.tail = null; record.conflict = null; return state; }
    while(state.records[key(entity,id)] && state.records[key(entity,id)].head && state.records[key(entity,id)].head.revision <= server.revision) {
      state = acknowledge(state, entity, id, state.records[key(entity,id)].head.revision);
    }
    return state;
  }
  function markConflict(state, entity, id, server, code){
    state = copy(state); const record = state.records[key(entity,id)];
    if(!record || !record.head) return state;
    const reason=['INVALID_INPUT','TICKET_DETAILS_TOO_LONG'].includes(code)?code:'CONFLICT';
    record.conflict = {code:reason, requestId:record.head.requestId, server:copy(server||{})};
    return state;
  }
  function conflictFor(state, entity, id){
    const record = state && state.records && state.records[key(entity,id)];
    return record && record.conflict ? copy(record.conflict) : null;
  }
  function acceptServerConflict(state, entity, id, server){
    state = copy(state); const record = state.records[key(entity,id)];
    if(!record || !record.conflict) throw new Error('NO_CONFLICT');
    record.committedRevision = Number(server && server.revision) || 0;
    record.tombstone = !!(server && server.tombstone);
    record.head = null; record.tail = null; record.conflict = null;
    return state;
  }
  function keepLocalConflict(state, entity, id, server, payload, random){
    state = copy(state); const record = state.records[key(entity,id)];
    if(!record || !record.conflict) throw new Error('NO_CONFLICT');
    if(server && server.tombstone) throw new Error('TOMBSTONED');
    const serverRevision = Number(server && server.revision) || 0;
    const deleting = isDelete((record.tail || record.head).action);
    const action = nextAction(entity, serverRevision > 0, deleting);
    record.committedRevision = serverRevision;
    record.tombstone = false;
    record.head = mutation(entity, id, action, serverRevision + 1, payload, random);
    record.tail = null; record.conflict = null;
    return state;
  }
  function recoverUncommittedAddTicketGap(state, item, server, random){
    state = copy(state);
    if(!item || item.entity !== 'ticket' || item.action !== 'addTicket') return {recovered:false,state};
    if(!server || Number(server.revision) !== 0 || Number(server.rowIndex) !== -1 || server.tombstone !== false) return {recovered:false,state};
    const record = state.records && state.records[key('ticket', item.id)];
    if(!record || record.tombstone || record.tail || !record.head || record.head.requestId !== item.requestId) return {recovered:false,state};
    const originalGap = item.revision === 2 && record.committedRevision === 1 && record.head.action === 'addTicket' && record.head.revision === 2;
    const malformedRebase = item.revision === 1 && record.committedRevision === 0 && record.head.action === 'addTicket' && record.head.revision === 1 &&
      record.head.body && record.head.body.action === 'addTicket' && String(record.head.body.id) === String(item.id) && Number(record.head.body.revision) === 2;
    if(!originalGap && !malformedRebase) return {recovered:false,state};
    record.committedRevision = 0;
    record.head = mutation('ticket', item.id, 'addTicket', 1, item.body, random);
    return {recovered:true,state};
  }
  // Seeding the committed revision after a read-only restore. This writes only
  // the durable baseline (no pending head), so a later real edit continues at
  // committedRevision + 1 and the server accepts it without STALE. It never
  // clobbers an existing pending mutation or an unresolved conflict, and it
  // never regresses an already higher committed revision.
  // Baseline для одного або багатьох id за одну трансакцію: стан копіюється
  // один раз, тому масова вирівнювальна розмітка після restore не коштує O(N²).
  function seedBaselines(state, items){
    state = copy(state);
    (Array.isArray(items) ? items : []).forEach(item=>{
      if(!item || !item.entity || item.id === undefined || item.id === null) throw new Error('BAD_BASELINE_ITEM');
      const recordKey = key(item.entity, item.id);
      const current = state.records[recordKey];
      if(current && (current.head || current.tail)) throw new Error('PENDING_MUTATION');
      if(current && current.conflict) throw new Error('PENDING_CONFLICT');
      const revision = Number(item.revision) || 0;
      const existingRevision = current ? (Number(current.committedRevision) || 0) : 0;
      state.records[recordKey] = {
        entity:item.entity, id:String(item.id),
        committedRevision:Math.max(existingRevision, revision),
        tombstone:!!item.tombstone, head:null, tail:null, conflict:null
      };
    });
    return state;
  }
  function seedBaseline(state, entity, id, server){
    return seedBaselines(state, [{entity, id, revision:Number(server && server.revision) || 0, tombstone:!!(server && server.tombstone)}]);
  }
  function pending(state){
    return Object.keys((state && state.records) || {}).sort().map(k=>state.records[k]).filter(r=>r.head).map(r=>{
      const item=copy(r.head); if(r.conflict) item.conflict=copy(r.conflict); return item;
    });
  }
  function assertInvariants(state){
    Object.values((state && state.records) || {}).forEach(r=>{
      if(r.tail && !r.head) throw new Error('TAIL_WITHOUT_HEAD');
      if(r.tail && !r.head.attempted) throw new Error('TAIL_BEHIND_UNATTEMPTED_HEAD');
      if(r.tail && r.tail.revision !== r.head.revision + 1) throw new Error('REVISION_GAP');
      if(r.tombstone && (r.head || r.tail)) throw new Error('TOMBSTONE_HAS_PENDING');
      if(r.head && r.head.revision !== r.committedRevision + 1) throw new Error('HEAD_REVISION_GAP');
      if(r.conflict && (!r.head || r.conflict.requestId !== r.head.requestId)) throw new Error('INVALID_CONFLICT');
    });
    return true;
  }
  return {key, enqueue, enqueueBatch, markAttempted, acknowledge, reconcile, markConflict, conflictFor, acceptServerConflict, keepLocalConflict, recoverUncommittedAddTicketGap, seedBaseline, seedBaselines, pending, assertInvariants};
});
