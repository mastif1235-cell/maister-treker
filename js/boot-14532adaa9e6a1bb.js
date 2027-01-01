// js/apps-script-reference.js
// Generated from Code.gs by scripts/generate-apps-script-reference.js.
const APPS_SCRIPT_CODE = "var TICKET_HEADERS = ['id','date','time','content','sum','tags','нотатки_майстра','повніДаніJSON'];\nvar SHIFT_HEADERS  = ['id','date','hours','coworker'];\nvar SHIFT_STORAGE_SHEET = '_ShiftsData';\nvar SHIFT_REPORT_SHEET = 'Зміни';\nvar SYNC_STATE_SHEET = '_SyncState';\nvar SYNC_STATE_HEADERS = ['entityType','entityId','revision','tombstone','fingerprint','requestId','updatedAt'];\n\nvar SYNC_PROTOCOL_VERSION = 3;\nvar SYNC_HMAC_PROPERTY = 'MT_SYNC_HMAC_SECRET';\nvar SYNC_SHIFTS_SPREADSHEET_PROPERTY = 'MT_SHIFTS_SPREADSHEET_ID';\nvar SYNC_MAX_CLOCK_SKEW_MS = 5 * 60 * 1000;\nvar SYNC_NONCE_TTL_SECONDS = 10 * 60;\nvar SYNC_MAX_REQUEST_BYTES = 2 * 1024 * 1024;\nvar SYNC_MAX_BODY_BYTES = 1536 * 1024;\nvar SYNC_MAX_BATCH_ITEMS = 5000;\nvar SYNC_IDEMPOTENCY_PREFIX = 'MT_SYNC_IDEM_';\nvar SYNC_IDEMPOTENCY_TTL_MS = 7 * 24 * 60 * 60 * 1000;\nvar SYNC_IDEMPOTENCY_MAX_ENTRIES = 256;\n\nvar SYNC_POST_ACTIONS = {\n  addTicket: 'ticket',\n  updateTicket: 'ticket',\n  deleteTicket: 'ticket',\n  addShift: 'shift',\n  updateShift: 'shift',\n  deleteShift: 'shift',\n  syncAll: 'system',\n  syncAllTickets: 'system',\n  syncAllShifts: 'system',\n  clearAll: 'system'\n};\n\nvar SYNC_GET_ACTIONS = {\n  list: true,\n  checkTicketExists: true,\n  getTicketById: true,\n  getEntityState: true\n};\n\n\n/* ---------- Входные точки ---------- */\n\nfunction doPost(e) {\n  try {\n    var raw = e && e.postData ? String(e.postData.contents || '') : '';\n    if (!raw || syncUtf8Length_(raw) > SYNC_MAX_REQUEST_BYTES) {\n      return syncErrorResponse_('REQUEST_TOO_LARGE');\n    }\n\n    var envelope;\n    try { envelope = JSON.parse(raw); } catch (parseError) { return syncErrorResponse_('BAD_REQUEST'); }\n    var verified = syncVerifyEnvelope_(envelope, 'POST');\n    if (!verified.ok) return syncErrorResponse_(verified.code);\n\n    var data;\n    try { data = JSON.parse(envelope.body); } catch (bodyError) { return syncErrorResponse_('INVALID_INPUT'); }\n    var validation = syncValidatePostData_(data, envelope);\n    if (!validation.ok) return syncErrorResponse_(validation.code);\n\n    var lock = LockService.getScriptLock();\n    try {\n      lock.waitLock(30000);\n    } catch (lockError) {\n      return syncErrorResponse_('BUSY');\n    }\n\n    try {\n      var fingerprint = syncIdempotencyFingerprint_(envelope);\n      var previous = syncFindIdempotentResult_(envelope.requestId, fingerprint);\n      if (previous.error) return syncErrorResponse_('SERVER_ERROR');\n      if (previous.conflict) return syncErrorResponse_('IDEMPOTENCY_CONFLICT');\n      if (previous.result) {\n        if(envelope.entity!=='system' && previous.result.state){\n          var current=syncReadEntityState_(syncSpreadsheetForEntity_(envelope.entity),envelope.entity,envelope.id);\n          var proof=previous.result.state;\n          if(current.revision!==proof.revision||current.fingerprint!==proof.fingerprint||current.tombstone!==proof.tombstone)\n            return jsonResponse({status:'error',code:'CONFLICT',state:syncPublicEntityState_(current)});\n        }\n        return jsonResponse(previous.result);\n      }\n      if (!syncConsumeNonce_(envelope.nonce)) return syncErrorResponse_('AUTH_FAILED');\n\n      var result = syncExecutePost_(data, envelope);\n      syncRememberIdempotentResult_(envelope.requestId, fingerprint, result);\n      return jsonResponse(result);\n    } finally {\n      lock.releaseLock();\n    }\n  } catch (err) {\n    if(err.message==='DUPLICATE_ID')return syncErrorResponse_('DUPLICATE_ID');\n    return syncErrorResponse_('SERVER_ERROR');\n  }\n}\n\nfunction doGet(e) {\n  try {\n    var p = e && e.parameter ? e.parameter : {};\n    var envelope = {\n      v: p.v,\n      method: 'GET',\n      action: p.action || 'list',\n      entity: p.entity || (p.action === 'list' || !p.action ? 'system' : 'ticket'),\n      id: p.id || '',\n      ts: p.ts,\n      nonce: p.nonce,\n      requestId: '',\n      body: '',\n      sig: p.sig\n    };\n    var verified = syncVerifyEnvelope_(envelope, 'GET');\n    if (!verified.ok) return syncErrorResponse_(verified.code);\n    if (!SYNC_GET_ACTIONS[envelope.action]) {\n      return syncErrorResponse_('INVALID_INPUT');\n    }\n    if (envelope.action === 'list' && envelope.entity !== 'system') return syncErrorResponse_('INVALID_INPUT');\n    if ((envelope.action === 'checkTicketExists' || envelope.action === 'getTicketById') && envelope.entity !== 'ticket') return syncErrorResponse_('INVALID_INPUT');\n    if (envelope.action === 'getEntityState' && envelope.entity !== 'ticket' && envelope.entity !== 'shift') return syncErrorResponse_('INVALID_INPUT');\n    if (envelope.action !== 'list' && !syncValidId_(envelope.id)) {\n      return syncErrorResponse_('INVALID_INPUT');\n    }\n\n    var authLock = LockService.getScriptLock();\n    try {\n      authLock.waitLock(5000);\n    } catch (lockError) {\n      return syncErrorResponse_('BUSY');\n    }\n    try {\n      if (!syncConsumeNonce_(envelope.nonce)) return syncErrorResponse_('AUTH_FAILED');\n    } finally {\n      authLock.releaseLock();\n    }\n\n    return syncExecuteGet_(envelope.action, envelope.entity, envelope.id);\n  } catch (err) {\n    if(err.message==='DUPLICATE_ID')return syncErrorResponse_('DUPLICATE_ID');\n    return syncErrorResponse_('SERVER_ERROR');\n  }\n}\n\n\n/* ---------- HMAC contract / validation / responses ---------- */\n\nfunction syncCanonicalRequest_(request) {\n  return [\n    'MT-SYNC-HMAC-V3',\n    syncCanonicalField_(String(Number(request.v))),\n    syncCanonicalField_(String(request.method || '').toUpperCase()),\n    syncCanonicalField_(String(request.action || '')),\n    syncCanonicalField_(String(request.entity || '')),\n    syncCanonicalField_(String(request.id || '')),\n    syncCanonicalField_(String(request.ts || '')),\n    syncCanonicalField_(String(request.nonce || '')),\n    syncCanonicalField_(String(request.requestId || '')),\n    syncCanonicalField_(String(request.body || ''))\n  ].join('\\n');\n}\n\nfunction syncCanonicalField_(value) {\n  value = String(value == null ? '' : value);\n  return syncUtf8Length_(value) + ':' + value;\n}\n\nfunction syncUtf8Length_(value) {\n  return Utilities.newBlob(String(value == null ? '' : value)).getBytes().length;\n}\n\nfunction syncBase64Url_(bytes) {\n  return Utilities.base64EncodeWebSafe(bytes).replace(/=+$/g, '');\n}\n\nfunction syncSha256Base64Url_(value) {\n  return syncBase64Url_(Utilities.computeDigest(\n    Utilities.DigestAlgorithm.SHA_256,\n    String(value),\n    Utilities.Charset.UTF_8\n  ));\n}\n\nfunction syncHmacSecret_() {\n  return String(PropertiesService.getScriptProperties().getProperty(SYNC_HMAC_PROPERTY) || '');\n}\n\nfunction syncExpectedSignature_(canonical) {\n  var secret = syncHmacSecret_();\n  if (syncUtf8Length_(secret) < 32) return '';\n  return syncBase64Url_(Utilities.computeHmacSha256Signature(\n    String(canonical),\n    secret,\n    Utilities.Charset.UTF_8\n  ));\n}\n\nfunction syncConstantTimeEqual_(a, b) {\n  a = String(a || '');\n  b = String(b || '');\n  var max = Math.max(a.length, b.length);\n  var diff = a.length ^ b.length;\n  for (var i = 0; i < max; i++) {\n    diff |= (i < a.length ? a.charCodeAt(i) : 0) ^ (i < b.length ? b.charCodeAt(i) : 0);\n  }\n  return diff === 0;\n}\n\nfunction syncVerifyEnvelope_(envelope, expectedMethod) {\n  if (!envelope || typeof envelope !== 'object' || Array.isArray(envelope)) return {ok:false, code:'BAD_REQUEST'};\n  if (Number(envelope.v) !== SYNC_PROTOCOL_VERSION) return {ok:false, code:'AUTH_FAILED'};\n  if (String(envelope.method || '').toUpperCase() !== expectedMethod) return {ok:false, code:'AUTH_FAILED'};\n  if (!/^[A-Za-z][A-Za-z0-9]{0,39}$/.test(String(envelope.action || ''))) return {ok:false, code:'AUTH_FAILED'};\n  if (!/^(ticket|shift|system)$/.test(String(envelope.entity || ''))) return {ok:false, code:'AUTH_FAILED'};\n  if (!/^\\d{13}$/.test(String(envelope.ts || ''))) return {ok:false, code:'AUTH_FAILED'};\n  if (Math.abs(Date.now() - Number(envelope.ts)) > SYNC_MAX_CLOCK_SKEW_MS) return {ok:false, code:'AUTH_FAILED'};\n  if (!/^[A-Za-z0-9_-]{16,128}$/.test(String(envelope.nonce || ''))) return {ok:false, code:'AUTH_FAILED'};\n  if (expectedMethod === 'POST' && !/^[A-Za-z0-9._:-]{16,128}$/.test(String(envelope.requestId || ''))) {\n    return {ok:false, code:'AUTH_FAILED'};\n  }\n  if (expectedMethod === 'GET' && String(envelope.requestId || '') !== '') return {ok:false, code:'AUTH_FAILED'};\n  if (syncUtf8Length_(String(envelope.body || '')) > SYNC_MAX_BODY_BYTES) return {ok:false, code:'REQUEST_TOO_LARGE'};\n  if (!/^[A-Za-z0-9_-]{43}$/.test(String(envelope.sig || ''))) return {ok:false, code:'AUTH_FAILED'};\n  var expected = syncExpectedSignature_(syncCanonicalRequest_(envelope));\n  if (!expected || !syncConstantTimeEqual_(expected, envelope.sig)) return {ok:false, code:'AUTH_FAILED'};\n  return {ok:true};\n}\n\nfunction syncConsumeNonce_(nonce) {\n  var cache = CacheService.getScriptCache();\n  var key = 'mt-sync-nonce-' + syncSha256Base64Url_(nonce);\n  if (cache.get(key)) return false;\n  cache.put(key, '1', SYNC_NONCE_TTL_SECONDS);\n  return true;\n}\n\nfunction syncValidatePostData_(data, envelope) {\n  if (!data || typeof data !== 'object' || Array.isArray(data)) return {ok:false, code:'INVALID_INPUT'};\n  if (syncHasUnsafeKeys_(data, 0)) return {ok:false, code:'INVALID_INPUT'};\n  if (!SYNC_POST_ACTIONS[envelope.action] || SYNC_POST_ACTIONS[envelope.action] !== envelope.entity) return {ok:false, code:'INVALID_INPUT'};\n  if (data.action !== envelope.action) return {ok:false, code:'INVALID_INPUT'};\n  if (envelope.entity !== 'system') {\n    if (!syncValidId_(envelope.id) || String(data.id || '') !== String(envelope.id)) return {ok:false, code:'INVALID_INPUT'};\n    if (!Number.isSafeInteger(Number(data.revision)) || Number(data.revision) < 1) return {ok:false, code:'INVALID_INPUT'};\n  } else if (String(envelope.id || '') !== '') {\n    return {ok:false, code:'INVALID_INPUT'};\n  }\n\n  if (/Ticket$/.test(envelope.action) && envelope.action !== 'deleteTicket' && !syncValidTicket_(data)) return {ok:false, code:'INVALID_INPUT'};\n  if ((envelope.action === 'addShift' || envelope.action === 'updateShift') && !syncValidShift_(data)) return {ok:false, code:'INVALID_INPUT'};\n  if (envelope.action === 'syncAll' || envelope.action === 'syncAllTickets') {\n    if (!syncValidTicketArray_(data.tickets || [])) return {ok:false, code:'INVALID_INPUT'};\n  }\n  if (envelope.action === 'syncAll' || envelope.action === 'syncAllShifts') {\n    if (!syncValidShiftArray_(data.shifts || [])) return {ok:false, code:'INVALID_INPUT'};\n  }\n  return {ok:true};\n}\n\nfunction syncValidId_(value) {\n  return /^[A-Za-z0-9._:-]{1,128}$/.test(String(value || ''));\n}\n\nfunction syncBoundedString_(value, max) {\n  return value === null || value === undefined || (typeof value === 'string' && syncUtf8Length_(value) <= max);\n}\n\nfunction syncValidTicket_(t) {\n  if (!syncValidId_(t.id)) return false;\n  if (!syncValidDate_(t.date) || !syncValidTime_(t.time)) return false;\n  if (!syncBoundedString_(t.content, 50000) || !syncBoundedString_(t.backupNote, 20000)) return false;\n  if (!syncBoundedString_(t.fullDataJson, 300000)) return false;\n  if (!Number.isFinite(Number(t.sum)) || Math.abs(Number(t.sum)) > 100000000) return false;\n  if (t.tags !== undefined && (!Array.isArray(t.tags) || t.tags.length > 50)) return false;\n  if (Array.isArray(t.tags) && t.tags.some(function(tag){ return typeof tag !== 'string' || syncUtf8Length_(tag) > 200; })) return false;\n  return true;\n}\n\nfunction syncValidShift_(s) {\n  return syncValidId_(s.id) && syncValidDate_(s.date) &&\n    Number.isFinite(Number(s.hours)) && Number(s.hours) >= 0 && Number(s.hours) <= 48 &&\n    syncBoundedString_(s.coworker, 500);\n}\n\nfunction syncValidDate_(value) {\n  var match = String(value || '').match(/^(\\d{2})\\.(\\d{2})\\.(\\d{4})$/);\n  if (!match) return false;\n  var parsed = new Date(Number(match[3]), Number(match[2]) - 1, Number(match[1]));\n  return parsed.getFullYear() === Number(match[3]) && parsed.getMonth() === Number(match[2]) - 1 && parsed.getDate() === Number(match[1]);\n}\n\nfunction syncValidTime_(value) {\n  var match = String(value || '').match(/^(\\d{2}):(\\d{2})$/);\n  return !!match && Number(match[1]) <= 23 && Number(match[2]) <= 59;\n}\n\nfunction syncHasUnsafeKeys_(value, depth) {\n  if (depth > 8) return true;\n  if (!value || typeof value !== 'object') return false;\n  var keys = Object.keys(value);\n  for (var i = 0; i < keys.length; i++) {\n    if (keys[i] === '__proto__' || keys[i] === 'prototype' || keys[i] === 'constructor') return true;\n    if (syncHasUnsafeKeys_(value[keys[i]], depth + 1)) return true;\n  }\n  return false;\n}\n\nfunction syncValidTicketArray_(items) {\n  return Array.isArray(items) && items.length <= SYNC_MAX_BATCH_ITEMS && items.every(syncValidTicket_);\n}\n\nfunction syncValidShiftArray_(items) {\n  return Array.isArray(items) && items.length <= SYNC_MAX_BATCH_ITEMS && items.every(syncValidShift_);\n}\n\nfunction syncExecutePost_(data, envelope) {\n  if (envelope.entity !== 'system') return syncExecuteEntityMutation_(syncSpreadsheetForEntity_(envelope.entity), data, envelope);\n  // Full replacement needs an explicit recovery protocol that preserves\n  // revisions and tombstones. Incremental sync must not wait for it.\n  return {status:'error', code:'ADMIN_RECOVERY_REQUIRED'};\n}\n\nfunction syncExecuteGet_(action, entity, id) {\n  if (action === 'getEntityState') return jsonResponse({status:'ok', state:syncReadEntityState_(syncSpreadsheetForEntity_(entity), entity, id)});\n  if (action === 'checkTicketExists') return jsonResponse({status:'ok', exists:syncTicketExists_(id)});\n  if (action === 'getTicketById') return jsonResponse({status:'ok', ticket:syncReadTicketById_(id)});\n  return jsonResponse(syncReadAll_());\n}\n\nfunction syncTicketSpreadsheet_() {\n  var ss = SpreadsheetApp.getActiveSpreadsheet();\n  if (!ss) throw new Error('Ticket workbook is unavailable');\n  return ss;\n}\n\nfunction syncShiftSpreadsheet_() {\n  var id = String(PropertiesService.getScriptProperties().getProperty(SYNC_SHIFTS_SPREADSHEET_PROPERTY) || '').trim();\n  if (!/^[A-Za-z0-9_-]{20,}$/.test(id)) throw new Error('Shift workbook is not configured');\n  var ticketSs = syncTicketSpreadsheet_();\n  if (typeof ticketSs.getId === 'function' && String(ticketSs.getId()) === id) throw new Error('Shift workbook must be separate');\n  var shiftSs = SpreadsheetApp.openById(id);\n  if (!shiftSs) throw new Error('Shift workbook is unavailable');\n  return shiftSs;\n}\n\nfunction syncSpreadsheetForEntity_(entity) {\n  if (entity === 'ticket') return syncTicketSpreadsheet_();\n  if (entity === 'shift') return syncShiftSpreadsheet_();\n  throw new Error('Unsupported entity workbook');\n}\n\nfunction syncExecuteEntityMutation_(ss, data, envelope) {\n  var revision = Number(data.revision);\n  var fingerprint = syncSemanticFingerprint_(envelope.entity, envelope.id, envelope.action, revision, envelope.body);\n  var current = syncReadEntityState_(ss, envelope.entity, envelope.id);\n\n  if (revision < current.revision) return syncMutationResult_(envelope, 'STALE', current);\n  if (revision === current.revision) {\n    if (current.fingerprint === fingerprint) return syncMutationResult_(envelope, 'IDEMPOTENT_SUCCESS', current);\n    return {status:'error', code:'CONFLICT', state:current};\n  }\n  if (revision !== current.revision + 1) return {status:'error', code:'REVISION_GAP', state:current};\n  if (current.tombstone && envelope.action !== 'deleteTicket' && envelope.action !== 'deleteShift') {\n    return {status:'error', code:'TOMBSTONED', state:current};\n  }\n\n  if (envelope.action === 'addTicket') addTicketRow(ss, data);\n  else if (envelope.action === 'updateTicket') updateTicketRow(ss, data);\n  else if (envelope.action === 'deleteTicket') deleteRowById(getOrCreateSheet(ss, 'Заявки', TICKET_HEADERS), data.id);\n  else if (envelope.action === 'addShift' || envelope.action === 'updateShift') {\n    addShiftRow(ss, data);\n    refreshShiftReport_(ss);\n  }\n  else if (envelope.action === 'deleteShift') {\n    deleteRowById(syncGetCanonicalShiftSheet_(ss), data.id);\n    refreshShiftReport_(ss);\n  }\n\n  var next = {\n    entityType:envelope.entity,\n    entityId:String(envelope.id),\n    revision:revision,\n    tombstone:envelope.action === 'deleteTicket' || envelope.action === 'deleteShift',\n    fingerprint:fingerprint,\n    requestId:String(envelope.requestId),\n    updatedAt:new Date().toISOString()\n  };\n  syncWriteEntityState_(ss, next, current.rowIndex);\n  return syncMutationResult_(envelope, 'APPLIED', next);\n}\n\nfunction syncSemanticFingerprint_(entity, id, action, revision, body) {\n  return syncSha256Base64Url_([entity, id, action, String(revision), body].map(syncCanonicalField_).join('\\n'));\n}\n\nfunction syncMutationResult_(envelope, outcome, state) {\n  return {status:'ok', outcome:outcome, action:envelope.action, id:String(envelope.id), requestId:envelope.requestId, state:syncPublicEntityState_(state)};\n}\n\nfunction syncPublicEntityState_(state) {\n  return {exists:state.revision > 0 && !state.tombstone, revision:Number(state.revision) || 0, tombstone:!!state.tombstone, fingerprint:String(state.fingerprint || '')};\n}\n\nfunction syncGetStateSheet_(ss, create) {\n  var sheet = ss.getSheetByName(SYNC_STATE_SHEET);\n  if (!sheet && create) {\n    sheet = ss.insertSheet(SYNC_STATE_SHEET);\n    sheet.appendRow(SYNC_STATE_HEADERS);\n    sheet.hideSheet();\n  }\n  return sheet;\n}\n\nfunction syncDuplicateId_(sheet,id){\n  if(!sheet||sheet.getLastRow()<=1)return false;\n  return sheet.getRange(2,1,sheet.getLastRow()-1,1).getValues().filter(function(row){return String(row[0])===String(id);}).length>1;\n}\nfunction syncReadEntityState_(ss, entityType, entityId) {\n  var dataSheet=entityType==='shift'?syncGetCanonicalShiftSheet_(ss):ss.getSheetByName('Заявки');\n  if(syncDuplicateId_(dataSheet,entityId))throw Error('DUPLICATE_ID');\n  var empty = {entityType:entityType, entityId:String(entityId), revision:0, tombstone:false, fingerprint:'', requestId:'', updatedAt:'', rowIndex:-1};\n  var sheet = syncGetStateSheet_(ss, false);\n  if (!sheet || sheet.getLastRow() <= 1) return empty;\n  var rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, SYNC_STATE_HEADERS.length).getValues();\n  if(rows.filter(function(row){return String(row[0])===entityType&&String(row[1])===String(entityId);}).length>1)throw Error('DUPLICATE_ID');\n  for (var i = 0; i < rows.length; i++) {\n    if (String(rows[i][0]) !== String(entityType) || String(rows[i][1]) !== String(entityId)) continue;\n    return {entityType:String(rows[i][0]), entityId:String(rows[i][1]), revision:Number(rows[i][2]) || 0, tombstone:rows[i][3] === true || String(rows[i][3]).toLowerCase() === 'true', fingerprint:String(rows[i][4] || ''), requestId:String(rows[i][5] || ''), updatedAt:String(rows[i][6] || ''), rowIndex:i + 2};\n  }\n  return empty;\n}\n\n// Bulk-читання ревізій для однієї книги: одне getValues на весь лист\n// _SyncState, без записів. Потрібне для `list`, щоб клієнт не робив\n// getEntityState на кожен запис. Перший рядок з id перемагає — так само, як\n// поводиться точковий syncReadEntityState_. Ревізії лишаються єдиним\n// джерелом істини: list їх лише повертає, мутації перевіряють як і раніше.\nfunction syncReadAllEntityStates_(ss, entityType) {\n  var states = [];\n  var sheet = syncGetStateSheet_(ss, false);\n  if (!sheet || sheet.getLastRow() <= 1) return states;\n  var rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, SYNC_STATE_HEADERS.length).getValues();\n  var seen = {};\n  for (var i = 0; i < rows.length; i++) {\n    if (String(rows[i][0]) !== String(entityType)) continue;\n    var id = safeString(rows[i][1]);\n    if (!id) continue;\n    var seenKey = '#' + id;\n    if (seen[seenKey]) throw Error('DUPLICATE_ID');\n    seen[seenKey] = true;\n    states.push({\n      id: id,\n      revision: Number(rows[i][2]) || 0,\n      tombstone: rows[i][3] === true || String(rows[i][3]).toLowerCase() === 'true'\n    });\n  }\n  return states;\n}\n\nfunction syncWriteEntityState_(ss, state, rowIndex) {\n  var sheet = syncGetStateSheet_(ss, true);\n  var row = [state.entityType, state.entityId, state.revision, state.tombstone, state.fingerprint, state.requestId, state.updatedAt];\n  if (rowIndex > 1) sheet.getRange(rowIndex, 1, 1, row.length).setValues([row]);\n  else sheet.appendRow(row);\n}\n\nfunction syncTicketExists_(id) {\n  var sheet = syncTicketSpreadsheet_().getSheetByName('Заявки');\n  if (!sheet || sheet.getLastRow() <= 1) return false;\n  var ids = sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getDisplayValues();\n  return ids.some(function(row){ return String(row[0]) === String(id); });\n}\n\nfunction syncReadTicketById_(id) {\n  var ss = syncTicketSpreadsheet_();\n  if(syncDuplicateId_(ss.getSheetByName('Заявки'),id))throw Error('DUPLICATE_ID');\n  var sheet = ss.getSheetByName('Заявки');\n  if (!sheet || sheet.getLastRow() <= 1) return null;\n  var ids = sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getDisplayValues();\n  var rowIndex = -1;\n  for (var i = 0; i < ids.length; i++) if (String(ids[i][0]) === String(id)) { rowIndex = i + 2; break; }\n  if (rowIndex < 0) return null;\n  var row = sheet.getRange(rowIndex, 1, 1, 8).getValues()[0];\n  return syncTicketFromRow_(row, ss.getSpreadsheetTimeZone());\n}\n\nfunction syncReadAll_() {\n  var ticketKeys=new Set(),shiftKeys=new Set();\n  var ticketSs = syncTicketSpreadsheet_();\n  var shiftSs = syncShiftSpreadsheet_();\n  var ticketTz = ticketSs.getSpreadsheetTimeZone();\n  var shiftTz = shiftSs.getSpreadsheetTimeZone();\n  var tSheet = ticketSs.getSheetByName('Заявки');\n  var sSheet = syncGetCanonicalShiftSheet_(shiftSs);\n  var tickets = [];\n  var shifts = [];\n  if (tSheet && tSheet.getLastRow() > 1) {\n    tSheet.getRange(2, 1, tSheet.getLastRow() - 1, 8).getValues().forEach(function(row){\n      if(row[0]&&ticketKeys.has(String(row[0])))throw Error('DUPLICATE_ID');\n      ticketKeys.add(String(row[0]));\n      if (row[0] || row[1]) tickets.push(syncTicketFromRow_(row, ticketTz));\n    });\n  }\n  if (sSheet && sSheet.getLastRow() > 1) {\n    sSheet.getRange(2, 1, sSheet.getLastRow() - 1, 4).getValues().forEach(function(row){\n      if(row[0]&&shiftKeys.has(String(row[0])))throw Error('DUPLICATE_ID');\n      shiftKeys.add(String(row[0]));\n      if (row[0] || row[1]) shifts.push({id:safeString(row[0]), date:cellToDateString(row[1], shiftTz), hours:syncImportNumber_(row[2]), coworker:safeString(row[3])});\n    });\n  }\n  return {\n    status:'ok',\n    tickets:tickets,\n    shifts:shifts,\n    states:{ticket:syncReadAllEntityStates_(ticketSs, 'ticket'), shift:syncReadAllEntityStates_(shiftSs, 'shift')}\n  };\n}\n\n// Preserve malformed text for the client's invalid-row report.\nfunction syncImportNumber_(value) {\n  if (typeof value !== 'string' || !value.trim()) return safeNumber(value);\n  var text = value.trim();\n  return /^\\d+(?:[.,]\\d+)?$/.test(text) ? Number(text.replace(',', '.')) : text;\n}\n\nfunction syncTicketFromRow_(row, tz) {\n  return {\n    id:safeString(row[0]), date:cellToDateString(row[1], tz), time:cellToTimeString(row[2], tz),\n    content:row[3] == null ? '' : String(row[3]), sum:syncImportNumber_(row[4]),\n    tags:row[5] ? String(row[5]).split(',').map(function(value){ return value.trim(); }).filter(Boolean) : [],\n    backupNote:safeString(row[6]), fullDataJson:safeString(row[7]), photo:null\n  };\n}\n\nfunction syncFindIdempotentResult_(requestId, fingerprint) {\n  var raw = PropertiesService.getScriptProperties().getProperty(syncIdempotencyKey_(requestId));\n  if (!raw) return {};\n  var entry;\n  try { entry = JSON.parse(raw); } catch (err) { return {error:true}; }\n  if (!entry || entry.id !== requestId || !entry.result || Number(entry.at) < Date.now() - SYNC_IDEMPOTENCY_TTL_MS) return {};\n  if (entry.fingerprint !== fingerprint) return {conflict:true};\n  return {result:entry.result};\n}\n\nfunction syncIdempotencyFingerprint_(envelope) {\n  return syncSha256Base64Url_([\n    String(envelope.v), String(envelope.method), String(envelope.action),\n    String(envelope.entity), String(envelope.id || ''), String(envelope.body || '')\n  ].map(syncCanonicalField_).join('\\n'));\n}\n\nfunction syncRememberIdempotentResult_(requestId, fingerprint, result) {\n  var props = PropertiesService.getScriptProperties();\n  props.setProperty(syncIdempotencyKey_(requestId), JSON.stringify({\n    id:requestId, fingerprint:fingerprint, at:Date.now(), result:result\n  }));\n  syncCleanupIdempotency_(props);\n}\n\nfunction syncIdempotencyKey_(requestId) {\n  return SYNC_IDEMPOTENCY_PREFIX + syncSha256Base64Url_(requestId);\n}\n\nfunction syncCleanupIdempotency_(props) {\n  var all = props.getProperties();\n  var entries = [];\n  var cutoff = Date.now() - SYNC_IDEMPOTENCY_TTL_MS;\n  Object.keys(all).forEach(function(key){\n    if (key.indexOf(SYNC_IDEMPOTENCY_PREFIX) !== 0) return;\n    var entry;\n    try { entry = JSON.parse(all[key]); } catch (err) { props.deleteProperty(key); return; }\n    if (!entry || Number(entry.at) < cutoff) { props.deleteProperty(key); return; }\n    entries.push({key:key, at:Number(entry.at)});\n  });\n  entries.sort(function(a, b){ return b.at - a.at; });\n  entries.slice(SYNC_IDEMPOTENCY_MAX_ENTRIES).forEach(function(entry){ props.deleteProperty(entry.key); });\n}\n\nfunction syncErrorResponse_(code) {\n  var publicCode = /^(AUTH_FAILED|BAD_REQUEST|REQUEST_TOO_LARGE|INVALID_INPUT|BUSY|IDEMPOTENCY_CONFLICT|CONFLICT|REVISION_GAP|TOMBSTONED|ADMIN_RECOVERY_REQUIRED|DUPLICATE_ID|SERVER_ERROR)$/.test(String(code)) ? String(code) : 'SERVER_ERROR';\n  return jsonResponse({status:'error', code:publicCode});\n}\n\nfunction jsonResponse(obj) {\n  return ContentService\n    .createTextOutput(JSON.stringify(obj))\n    .setMimeType(ContentService.MimeType.JSON);\n}\n\n\n/* ---------- Листы и заголовки ---------- */\n\nfunction getOrCreateSheet(ss, name, headers) {\n  var sheet = ss.getSheetByName(name);\n\n  if (!sheet) {\n    sheet = ss.insertSheet(name);\n    sheet.appendRow(headers);\n  }\n\n  sheet.getRange(1, 1, 1000, 3).setNumberFormat('@');\n\n  if (name === 'Заявки') {\n    sheet.getRange(1, 6, 1000, 3).setNumberFormat('@');\n    sheet\n      .getRange(1, 4, Math.max(sheet.getMaxRows(), 1000), 1)\n      .setWrap(true);\n  }\n\n  return sheet;\n}\n\n\n/* ---------- Заявки ---------- */\n\nfunction addTicketRow(ss, t) {\n  var sheet = getOrCreateSheet(ss, 'Заявки', TICKET_HEADERS);\n  var last = sheet.getLastRow();\n\n  if (last > 1) {\n    var ids = sheet\n      .getRange(2, 1, last - 1, 1)\n      .getValues()\n      .flat();\n\n    var existingIndex = ids.findIndex(function (v) { return String(v) === String(t.id); });\n    if (existingIndex !== -1) {\n      writeTicketRow(sheet, existingIndex + 2, t);\n      sortTicketsSheet(sheet);\n      return;\n    }\n  }\n\n  var newKey = ticketDateKey(t);\n  var insertRow = last + 1;\n\n  if (last > 1) {\n    var dateTimeCols = sheet.getRange(2, 2, last - 1, 2).getValues();\n\n    for (var i = 0; i < dateTimeCols.length; i++) {\n      var existingKey = rowDateKey([\n        null,\n        dateTimeCols[i][0],\n        dateTimeCols[i][1]\n      ]);\n\n      if (existingKey < newKey) {\n        insertRow = i + 2;\n        break;\n      }\n    }\n  }\n\n  if (insertRow <= last) sheet.insertRowBefore(insertRow);\n  writeTicketRow(sheet, insertRow, t);\n}\n\n/*\n  Безопасное обновление по стабильному ID.\n  Нет опасного промежутка delete → add.\n*/\nfunction updateTicketRow(ss, t) {\n  var sheet = getOrCreateSheet(ss, 'Заявки', TICKET_HEADERS);\n  var last = sheet.getLastRow();\n\n  if (last < 2) {\n    addTicketRow(ss, t);\n    return;\n  }\n\n  var ids = sheet\n    .getRange(2, 1, last - 1, 1)\n    .getValues()\n    .flat();\n\n  var idx = ids.findIndex(function (v) {\n    return String(v) === String(t.id);\n  });\n\n  /*\n    Если строки нет, например прошлое создание не дошло до сервера,\n    создаём её безопасно обычным путём.\n  */\n  if (idx === -1) {\n    addTicketRow(ss, t);\n    return;\n  }\n\n  writeTicketRow(sheet, idx + 2, t);\n  sortTicketsSheet(sheet);\n}\n\nfunction writeTicketRow(sheet, rowIndex, t) {\n  var row = [\n    t.id,\n    t.date,\n    t.time,\n    t.content,\n    t.sum,\n    (t.tags || []).join(', '),\n    t.backupNote || '',\n    t.fullDataJson || ''\n  ];\n\n  var range = sheet.getRange(rowIndex, 1, 1, row.length);\n\n  sheet.getRange(rowIndex, 1, 1, 1).setNumberFormat('@');\n  sheet.getRange(rowIndex, 2, 1, 1).setNumberFormat('@');\n  sheet.getRange(rowIndex, 3, 1, 1).setNumberFormat('@');\n  sheet.getRange(rowIndex, 5, 1, 1).setNumberFormat('0.##');\n  sheet.getRange(rowIndex, 6, 1, 1).setNumberFormat('@');\n  sheet.getRange(rowIndex, 7, 1, 1).setNumberFormat('@');\n  sheet.getRange(rowIndex, 8, 1, 1).setNumberFormat('@');\n\n  range.setValues([row]);\n  sheet.getRange(rowIndex, 4, 1, 1).setWrap(true);\n  sheet.autoResizeRows(rowIndex, 1);\n}\n\nfunction writeAllTickets(ss, tickets) {\n  var sorted = sortTicketsByDateDesc(tickets);\n  var tempSheet = ss.insertSheet('_Заявки_tmp_' + Date.now());\n\n  try {\n    tempSheet.appendRow(TICKET_HEADERS);\n\n    if (sorted.length) {\n      var rows = sorted.map(function (t) {\n        return [\n          t.id,\n          t.date,\n          t.time,\n          t.content,\n          t.sum,\n          (t.tags || []).join(', '),\n          t.backupNote || '',\n          t.fullDataJson || ''\n        ];\n      });\n\n      tempSheet.getRange(2, 1, rows.length, 1).setNumberFormat('@');\n      tempSheet.getRange(2, 2, rows.length, 1).setNumberFormat('@');\n      tempSheet.getRange(2, 3, rows.length, 1).setNumberFormat('@');\n      tempSheet.getRange(2, 5, rows.length, 1).setNumberFormat('0.##');\n      tempSheet.getRange(2, 6, rows.length, 3).setNumberFormat('@');\n      tempSheet.getRange(2, 1, rows.length, 8).setValues(rows);\n      tempSheet.getRange(2, 4, rows.length, 1).setWrap(true);\n    }\n\n    swapInPlace(ss, tempSheet, 'Заявки');\n    getOrCreateSheet(ss, 'Заявки', TICKET_HEADERS);\n  } catch (err) {\n    ss.deleteSheet(tempSheet);\n    throw err;\n  }\n}\n\nfunction swapInPlace(ss, newSheet, finalName) {\n  var oldSheet = ss.getSheetByName(finalName);\n\n  if (oldSheet) {\n    oldSheet.setName('_' + finalName + '_old_' + Date.now());\n  }\n\n  newSheet.setName(finalName);\n\n  if (oldSheet) {\n    ss.deleteSheet(oldSheet);\n  }\n}\n\nfunction sortTicketsSheet(sheet) {\n  var last = sheet.getLastRow();\n  if (last <= 2) return;\n\n  var range = sheet.getRange(\n    2,\n    1,\n    last - 1,\n    TICKET_HEADERS.length\n  );\n\n  var rows = range.getValues();\n\n  rows.sort(function (a, b) {\n    return rowDateKey(b) - rowDateKey(a);\n  });\n\n  range.setValues(rows);\n}\n\nfunction sortTicketsByDateDesc(list) {\n  return (list || []).slice().sort(function (a, b) {\n    return ticketDateKey(b) - ticketDateKey(a);\n  });\n}\n\nfunction rowDateKey(row) {\n  var d = parseDdMmYyyy(row[1]);\n  if (!d) return 0;\n  return d.getTime() + timeToMs(row[2]);\n}\n\nfunction ticketDateKey(t) {\n  var d = parseDdMmYyyy(t.date);\n  if (!d) return 0;\n  return d.getTime() + timeToMs(t.time);\n}\n\nfunction sortExistingTicketsNow() {\n  var ss = SpreadsheetApp.getActiveSpreadsheet();\n  var sheet = getOrCreateSheet(ss, 'Заявки', TICKET_HEADERS);\n  sortTicketsSheet(sheet);\n}\n\n\n/* ---------- Смены ---------- */\n\nfunction syncGetCanonicalShiftSheet_(ss) {\n  var sheet = ss.getSheetByName(SHIFT_STORAGE_SHEET);\n  if (!sheet) throw new Error('Canonical shift storage is missing');\n\n  var lastColumn = typeof sheet.getLastColumn === 'function' ? sheet.getLastColumn() : SHIFT_HEADERS.length;\n  var width = Math.max(SHIFT_HEADERS.length, lastColumn);\n  var header = sheet.getRange(1, 1, 1, width).getDisplayValues()[0];\n\n  for (var i = 0; i < SHIFT_HEADERS.length; i++) {\n    if (String(header[i] || '').trim() !== SHIFT_HEADERS[i]) throw new Error('Canonical shift storage schema mismatch');\n  }\n  for (var extra = SHIFT_HEADERS.length; extra < header.length; extra++) {\n    if (String(header[extra] || '').trim()) throw new Error('Canonical shift storage schema mismatch');\n  }\n\n  return sheet;\n}\n\nfunction addShiftRow(ss, s) {\n  var sheet = syncGetCanonicalShiftSheet_(ss);\n  var newDate = parseDdMmYyyy(s.date);\n  var last = sheet.getLastRow();\n  var insertRow = last + 1;\n\n  if (last > 1) {\n    var ids = sheet.getRange(2, 1, last - 1, 1).getDisplayValues();\n    for (var existingIndex = 0; existingIndex < ids.length; existingIndex++) {\n      if (String(ids[existingIndex][0]) === String(s.id)) {\n        writeShiftRow(sheet, existingIndex + 2, s);\n        return;\n      }\n    }\n  }\n\n  if (newDate && last > 1) {\n    var dates = sheet.getRange(2, 2, last - 1, 1).getValues();\n\n    for (var i = 0; i < dates.length; i++) {\n      var existing = parseDdMmYyyy(dates[i][0]);\n\n      if (existing && existing > newDate) {\n        insertRow = i + 2;\n        break;\n      }\n    }\n  }\n\n  if (insertRow <= last) sheet.insertRowBefore(insertRow);\n  writeShiftRow(sheet, insertRow, s);\n}\n\nfunction writeShiftRow(sheet, rowIndex, s) {\n  var row = [s.id, s.date, s.hours, s.coworker];\n  var range = sheet.getRange(rowIndex, 1, 1, row.length);\n\n  sheet.getRange(rowIndex, 1, 1, 1).setNumberFormat('@');\n  sheet.getRange(rowIndex, 2, 1, 1).setNumberFormat('@');\n  sheet.getRange(rowIndex, 3, 1, 1).setNumberFormat('0.##');\n  sheet.getRange(rowIndex, 4, 1, 1).setNumberFormat('@');\n\n  range.setValues([row]);\n}\n\nfunction writeAllShifts(ss, shifts) {\n  var list = shifts || [];\n  var tempSheet = ss.insertSheet(SHIFT_STORAGE_SHEET + '_tmp_' + Date.now());\n\n  try {\n    tempSheet.appendRow(SHIFT_HEADERS);\n\n    if (list.length) {\n      var rows = list.map(function (s) {\n        return [s.id, s.date, s.hours, s.coworker];\n      });\n\n      tempSheet.getRange(2, 1, rows.length, 1).setNumberFormat('@');\n      tempSheet.getRange(2, 2, rows.length, 1).setNumberFormat('@');\n      tempSheet.getRange(2, 3, rows.length, 1).setNumberFormat('0.##');\n      tempSheet.getRange(2, 4, rows.length, 1).setNumberFormat('@');\n      tempSheet.getRange(2, 1, rows.length, 4).setValues(rows);\n    }\n\n    swapInPlace(ss, tempSheet, SHIFT_STORAGE_SHEET);\n    syncGetCanonicalShiftSheet_(ss);\n    refreshShiftReport_(ss);\n  } catch (err) {\n    ss.deleteSheet(tempSheet);\n    throw err;\n  }\n}\n\nfunction refreshShiftReport_(ss) {\n  var storage = syncGetCanonicalShiftSheet_(ss);\n  var tz = ss.getSpreadsheetTimeZone();\n  var shifts = [];\n\n  if (storage.getLastRow() > 1) {\n    storage.getRange(2, 1, storage.getLastRow() - 1, SHIFT_HEADERS.length).getValues().forEach(function (row) {\n      if (!row[0] && !row[1]) return;\n      shifts.push({\n        id:safeString(row[0]),\n        date:cellToDateString(row[1], tz),\n        hours:syncImportNumber_(row[2]),\n        coworker:safeString(row[3])\n      });\n    });\n  }\n\n  var rows = buildShiftReportRows_(shifts);\n  var report = ss.getSheetByName(SHIFT_REPORT_SHEET) || ss.insertSheet(SHIFT_REPORT_SHEET);\n  var clearRows = Math.max(report.getLastRow(), rows.length, 1);\n  var reportRange = report.getRange(1, 1, clearRows, 6);\n  if (typeof reportRange.breakApart === 'function') reportRange.breakApart();\n  reportRange.clearContent();\n  reportRange.setBackground(null);\n  reportRange.setFontWeight('normal');\n  reportRange.setBorder(false, false, false, false, false, false);\n  report.showColumns(1);\n  report.showColumns(5);\n  report.setColumnWidth(1, 12);\n  report.hideColumns(6);\n\n  if (rows.length) {\n    report.getRange(1, 2, rows.length, 5).setValues(rows);\n    report.getRange(1, 2, rows.length, 2).setNumberFormat('@');\n    report.getRange(1, 4, rows.length, 1).setNumberFormat('0.##');\n    report.getRange(1, 5, rows.length, 2).setNumberFormat('@');\n    formatShiftReport_(report, rows);\n    formatShiftReportBorders_(report, rows);\n  }\n}\n\nfunction formatShiftReport_(report, rows) {\n  (rows || []).forEach(function (row, index) {\n    var first = String(row && row[0] || '');\n    var range = report.getRange(index + 1, 2, 1, 4);\n\n    if (first.indexOf('📅 МІСЯЦЬ: ') === 0) {\n      range.setBackground('#d9ead3').setFontWeight('bold');\n      return;\n    }\n    if (first === 'Дата') {\n      range.setBackground('#e2e3e5').setFontWeight('bold');\n      return;\n    }\n    if (first === '📊 РАЗОМ ЗА МІСЯЦЬ:') {\n      range.setBackground('#fff2cc').setFontWeight('bold');\n      return;\n    }\n\n    var weekColor = shiftReportWeekColor_(first);\n    if (weekColor) range.setBackground(weekColor).setFontWeight('normal');\n  });\n}\n\nfunction shiftReportWeekColor_(dateValue) {\n  var date = parseDdMmYyyy(dateValue);\n  if (!date) return '';\n\n  var dayUtc = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());\n  var weekdayFromMonday = (new Date(dayUtc).getUTCDay() + 6) % 7;\n  var mondayUtc = dayUtc - weekdayFromMonday * 24 * 60 * 60 * 1000;\n  var absoluteWeek = Math.floor(mondayUtc / (7 * 24 * 60 * 60 * 1000));\n  var colors = ['#f3f4f6', '#eaf3ff', '#edf7ed'];\n  var colorIndex = ((absoluteWeek % colors.length) + colors.length) % colors.length;\n  return colors[colorIndex];\n}\n\nfunction formatShiftReportBorders_(report, rows) {\n  var blockStart = 0;\n  var medium = SpreadsheetApp.BorderStyle.SOLID_MEDIUM;\n  var solid = SpreadsheetApp.BorderStyle.SOLID;\n\n  (rows || []).forEach(function (row, index) {\n    var first = String(row && row[0] || '');\n    if (first.indexOf('📅 МІСЯЦЬ: ') === 0) blockStart = index + 1;\n    if (first !== '📊 РАЗОМ ЗА МІСЯЦЬ:' || !blockStart) return;\n\n    var blockRows = index + 2 - blockStart;\n    var blockRange = report.getRange(blockStart, 2, blockRows, 4);\n    blockRange\n      .setBorder(false, false, false, false, false, false)\n      .setBorder(null, null, null, null, true, true, '#d9d9d9', solid)\n      .setBorder(true, true, true, true, null, null, '#000000', medium);\n    report.getRange(blockStart, 2, blockRows, 1)\n      .setBorder(null, true, null, null, null, null, '#000000', medium);\n    blockStart = 0;\n  });\n}\n\nfunction buildShiftReportRows_(shifts) {\n  var weekdays = ['нд','пн','вт','ср','чт','пт','сб'];\n  var groups = {};\n\n  (shifts || []).forEach(function (shift) {\n    var date = parseDdMmYyyy(shift.date);\n    if (!date) throw new Error('Canonical shift storage contains invalid date');\n    var key = date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0');\n    if (!groups[key]) groups[key] = [];\n    groups[key].push({shift:shift, date:date});\n  });\n\n  var rows = [];\n  Object.keys(groups).sort().reverse().forEach(function (key, groupIndex) {\n    if (groupIndex) rows.push(['','','','','']);\n    rows.push(['📅 МІСЯЦЬ: ' + key,'','','','']);\n    rows.push(['Дата','День','Години','Напарник','']);\n\n    var hours = 0;\n    groups[key].sort(function (a, b) {\n      return a.date.getTime() - b.date.getTime() || String(a.shift.id).localeCompare(String(b.shift.id));\n    }).forEach(function (entry) {\n      var shiftHours = safeNumber(entry.shift.hours);\n      hours += shiftHours;\n      rows.push([entry.shift.date, weekdays[entry.date.getDay()], shiftHours, safeString(entry.shift.coworker), safeString(entry.shift.id)]);\n    });\n\n    rows.push(['📊 РАЗОМ ЗА МІСЯЦЬ:','',hours,groups[key].length + ' упряжок','']);\n  });\n\n  return rows;\n}\n\n\n/* ---------- Общие функции ---------- */\n\nfunction deleteRowById(sheet, id) {\n  var last = sheet.getLastRow();\n  if (last < 2) return;\n\n  var ids = sheet\n    .getRange(2, 1, last - 1, 1)\n    .getValues()\n    .flat();\n\n  var idx = ids.findIndex(function (v) {\n    return String(v) === String(id);\n  });\n\n  if (idx > -1) {\n    sheet.deleteRow(idx + 2);\n  }\n}\n\nfunction syncAllData(ss, tickets, shifts) {\n  writeAllTickets(ss, tickets || []);\n  writeAllShifts(ss, shifts || []);\n}\n\n\n/* ---------- Форматирование ---------- */\n\nfunction parseDdMmYyyy(s) {\n  if (s instanceof Date) {\n    return isNaN(s.getTime()) ? null : s;\n  }\n\n  var parts = String(s || '').split('.');\n  if (parts.length !== 3) return null;\n\n  var d = new Date(\n    Number(parts[2]),\n    Number(parts[1]) - 1,\n    Number(parts[0])\n  );\n\n  return isNaN(d.getTime()) ? null : d;\n}\n\nfunction timeToMs(t) {\n  if (t instanceof Date) {\n    return (t.getHours() * 60 + t.getMinutes()) * 60000;\n  }\n\n  var m = String(t || '').match(/^(\\d{1,2}):(\\d{2})/);\n  if (!m) return 0;\n\n  return (Number(m[1]) * 60 + Number(m[2])) * 60000;\n}\n\nfunction cellToDateString(v, tz) {\n  if (v instanceof Date) {\n    return Utilities.formatDate(v, tz, 'dd.MM.yyyy');\n  }\n\n  return v === null || v === undefined ? '' : String(v).trim();\n}\n\nfunction cellToTimeString(v, tz) {\n  if (v instanceof Date) {\n    return Utilities.formatDate(v, tz, 'HH:mm');\n  }\n\n  return v === null || v === undefined ? '' : String(v).trim();\n}\n\nfunction safeString(v) {\n  return v === null || v === undefined ? '' : String(v).trim();\n}\n\nfunction safeNumber(v) {\n  if (v instanceof Date) return 0;\n\n  var n = Number(v);\n  return isNaN(n) ? 0 : n;\n}\n\n";

;
// js/offline-voice.js
/* Optional, locally downloaded Vosk packs. No audio leaves the device. */
(function(root){
'use strict';
const spaceHint='Бракує місця для голосового пакета. Звільніть місце на пристрої та повторіть завантаження.';
const ASSETS={"engine":[{"path":"voice-engine/v1/vosk.wasm","size":2992690,"sha256":"e2a33196eacd6cd7d863392f877b9360664d7614ce97cddf9de5b5e637e2ccf9"},{"path":"voice-engine/v1/vosk.wasm.js","size":10290,"sha256":"aed4ff5ffd57d5c8ecf46104abbaf878e17df015723b14bd5c75832ae0b64a19"},{"path":"voice-engine/v1/vosk.worker.js","size":197103,"sha256":"24c215a4e2ab2288541596f43c8fd789b4c23c9a1ebe8e09e16da871176a82eb"}],"models":{"ru-RU":[{"path":"voice-packs/v1/ru/part-00","size":8388608,"sha256":"2177f88d9d744485208b1b601ed02be73df105a816aee605d77d911ce581dae3"},{"path":"voice-packs/v1/ru/part-01","size":8388608,"sha256":"0e675609005c68967fb4c07213cdee5822d8668e0630a29d8baf0d0552e777ee"},{"path":"voice-packs/v1/ru/part-02","size":8388608,"sha256":"c181b456674b74bb52df3283d1c11e03052470f79a10a3a2a567b479578ee29b"},{"path":"voice-packs/v1/ru/part-03","size":8388608,"sha256":"7603194f64faea8b79033bdbb2d9cf9fccca9711ad3fdb753723881c66c6d641"},{"path":"voice-packs/v1/ru/part-04","size":8388608,"sha256":"ad216aa33252f73fd4bb641dc02b02163fa4e89aefc881ab04242e9988f0528d"},{"path":"voice-packs/v1/ru/part-05","size":4293538,"sha256":"9fa47b9df884f1a5a9cf60a799030d589bd7a84d3b955281789a814243b3eb0c"}],"uk-UA":[{"path":"voice-packs/v1/uk/part-00","size":8388608,"sha256":"de64e6e29ada5f3115fbddc1ebe1a3b48e5434c35da7a7f3f98adc3032e88818"},{"path":"voice-packs/v1/uk/part-01","size":8388608,"sha256":"c36b53d1f209d1c97b1a627013e0bc1958b717bc73b9f255b9dfbe5a877723d2"},{"path":"voice-packs/v1/uk/part-02","size":8388608,"sha256":"645ab6c8fee3f40bdd852913bd68c721d3aa2ec6c83c1e3ecabf26fb50a914d8"},{"path":"voice-packs/v1/uk/part-03","size":8388608,"sha256":"7db1baa9beec9a59d4b80197af80337cf3d04b7fb67f28d5737d7cbdbd9b35c2"},{"path":"voice-packs/v1/uk/part-04","size":8388608,"sha256":"6bf1ea73ecb6208ca70ba6d09020384644cc24bd1260354c76e1d5b8ee49bf36"},{"path":"voice-packs/v1/uk/part-05","size":8388608,"sha256":"601c283f7975bdbc1310842cae8e3de8e81f4a01a3434ec604f19e62722ecd1b"},{"path":"voice-packs/v1/uk/part-06","size":8388608,"sha256":"2b310bc098215e087efcc2a8c0fee2e187d84b250ace85166269d1de3e97a7a5"},{"path":"voice-packs/v1/uk/part-07","size":8388608,"sha256":"5ba9635bf701da8d31a3bad137691d111b3dd5abe98b4277b2187a16bc400474"},{"path":"voice-packs/v1/uk/part-08","size":8388608,"sha256":"301eb1208a6806cfa737e2d57f7a051a08d2c585380b2563ddbf3a657320f287"},{"path":"voice-packs/v1/uk/part-09","size":2128368,"sha256":"bfe09995e7ad1e56b8cf9281537fb7c56a0ee2be2a8f82de82051c65a89861b2"}]}};
const CACHE='mt-offline-voice-v1',BASE=new URL('./',location.href),engine=ASSETS.engine,models=ASSETS.models;
const absolute=path=>new URL(path,BASE).href;
const marker=lang=>absolute('voice-packs/v1/ready-'+lang);
const display=lang=>lang==='ru-RU'?'Російська':'Українська';
const bytes=lang=>models[lang]?.reduce((n,x)=>n+x.size,0)||0;
const supported=()=>!!(root.Worker&&root.WebAssembly&&root.caches&&root.crypto?.subtle&&navigator.mediaDevices?.getUserMedia&&(root.AudioContext||root.webkitAudioContext));
let operation=null,current=null,loaded=null,eviction=null,loadGeneration=0;
async function cachedAsset(cache,item,verify=false){
 const r=await cache.match(absolute(item.path));if(!r)return null;
 if(!verify)return r;
 const b=await r.arrayBuffer();if(b.byteLength!==item.size)return null;
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),n=>n.toString(16).padStart(2,'0')).join('');
 return hash===item.sha256?new Blob([b]):null;
}
async function available(lang){
 if(!supported()||!models[lang])return 'unavailable';
 if(operation?.lang===lang)return 'downloading';
 try{const c=await caches.open(CACHE);if(!await c.match(marker(lang)))return 'downloadable';
 for(const item of [...engine,...models[lang]])if(!await cachedAsset(c,item))return 'downloadable';
 return 'available';}catch{return 'unavailable';}
}
async function install(lang,progress=()=>{}){
 if(!supported()||!models[lang]||navigator.onLine===false||operation||current)return false;
 const controller=new AbortController();operation={lang,controller};
 try{
  const c=await caches.open(CACHE);
  const items=[...engine,...models[lang]],total=items.reduce((n,x)=>n+x.size,0);let done=0;
  const estimated=await navigator.storage?.estimate?.().catch(()=>null);
  let missing=0;for(const item of items)if(!await c.match(absolute(item.path)))missing+=item.size;
  const lowSpace=estimated?.quota!=null&&estimated.quota-(estimated.usage||0)<missing+4*1024*1024;
  let ready=!!await c.match(marker(lang));
  if(lowSpace&&!ready)throw Error(spaceHint);
  for(const item of items){
   if(controller.signal.aborted)throw Error('Скасовано');
   let verified=await cachedAsset(c,item,true);
   if(!verified){
    // Revoke stale readiness before any failure or interruption of repair.
    if(ready){await c.delete(marker(lang));ready=false;}
    // Both languages share the engine. Drop only the proven bad part so
    // neither language can use it and a successful retry restores both.
    if(engine.includes(item))await c.delete(absolute(item.path));
    if(lowSpace)throw Error(spaceHint);
    const r=await fetch(absolute(item.path)+'?mt-voice-download=1',{cache:'no-store',signal:controller.signal,redirect:'error'});
    if(!r.ok)throw Error('Не вдалося завантажити частину ('+r.status+')');
    const b=await r.arrayBuffer();
    if(b.byteLength!==item.size)throw Error('Невірний розмір пакета');
    const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),n=>n.toString(16).padStart(2,'0')).join('');
    if(hash!==item.sha256)throw Error('Перевірка цілісності не пройдена');
    const type=item.path.endsWith('.js')?'text/javascript':item.path.endsWith('.wasm')?'application/wasm':'application/octet-stream';
    const headers={'Content-Type':type};
    if(item.path.endsWith('vosk.worker.js'))headers['Content-Security-Policy']="default-src 'none'; script-src 'self' 'unsafe-eval' 'wasm-unsafe-eval'; connect-src 'self' blob:; object-src 'none'";
    await c.put(absolute(item.path),new Response(b,{headers}));
   }
   done+=item.size;progress(done,total);
  }
  if(!ready)await c.put(marker(lang),new Response('verified-v1'));
  try{await navigator.storage?.persist?.();}catch{}
  return true;
 }catch(e){progress(0,0,e?.name==='QuotaExceededError'?spaceHint:String(e?.message||'Не вдалося завантажити'));return false;}
 finally{operation=null;}
}
function unload(){
 clearTimeout(eviction);eviction=null;++loadGeneration;
 if(loaded){try{loaded.client?.terminate();loaded.client?.worker?.terminate();}catch{}if(loaded.url)URL.revokeObjectURL(loaded.url);loaded=null;}
}
function expire(){clearTimeout(eviction);eviction=setTimeout(()=>{if(!current)unload();},30000);}
async function remove(lang){
 if(operation||current||!models[lang])return false;
 if(loaded?.lang===lang)unload();
 const c=await caches.open(CACHE);await c.delete(marker(lang));for(const item of models[lang])await c.delete(absolute(item.path));
 if(!await c.match(marker('ru-RU'))&&!await c.match(marker('uk-UA')))for(const item of engine)await c.delete(absolute(item.path));
 return true;
}
async function load(lang){
 clearTimeout(eviction);
 if(loaded?.lang===lang&&loaded.client?.ready)return loaded.client;
 unload();const token=loadGeneration,record={lang,url:null,client:null};loaded=record;
 try{
  if(await available(lang)!=='available')throw Error('language-not-supported');
  const c=await caches.open(CACHE),parts=[];
  for(const item of engine)if(!await cachedAsset(c,item,true))throw Error('language-not-supported');
  for(const item of models[lang]){const b=await cachedAsset(c,item,true);if(!b)throw Error('language-not-supported');parts.push(b);}
  // The worker fetches a local Blob URL only; it never sees ticket fields.
  if(token!==loadGeneration)throw Error('aborted');record.url=URL.createObjectURL(new Blob(parts,{type:'application/gzip'}));
  const lib=await import(absolute('voice-engine/v1/vosk.wasm.js'));
  if(token!==loadGeneration)throw Error('aborted');
  const client=new lib.VoskClient({modelUrl:record.url,workerUrl:absolute('voice-engine/v1/vosk.worker.js'),wasmUrl:absolute('voice-engine/v1/vosk.wasm'),logLevel:-1});
  record.client=client;
  await new Promise((resolve,reject)=>{
   const t=setTimeout(()=>reject(Error('audio-capture')),30000);
   client.on('load',m=>{clearTimeout(t);m.result?resolve():reject(Error('language-not-supported'));});
   client.on('error',()=>{clearTimeout(t);reject(Error('audio-capture'));});
  });
  if(token!==loadGeneration)throw Error('aborted');
  return client;
 }catch(e){if(loaded===record)unload();throw e;}
}
class LocalRecognition{
 constructor(){this.processLocally=true;this.lang='ru-RU';this.interimResults=false;this.continuous=false;this.maxAlternatives=1;this.live=false;this.status='idle';this.parts=[];}
 static async available(opts){const states=await Promise.all((opts?.langs||[]).map(available));return states.length&&states.every(s=>s==='available')?'available':states.includes('unavailable')?'unavailable':states.includes('downloading')?'downloading':'downloadable';}
 static install(opts){return opts?.langs?.length===1?install(opts.langs[0]):Promise.resolve(false);}
 emit(name,arg={}){try{this['on'+name]?.(arg);}catch{}}
 results(partial=''){
  const entries=this.parts.map(text=>Object.assign([{transcript:text,confidence:1}],{isFinal:true}));
  if(partial)entries.push(Object.assign([{transcript:partial,confidence:0}],{isFinal:false}));
  this.emit('result',{results:entries,resultIndex:0});
 }
 async start(){
  if(this.live)return;
  if(current&&current!==this)current.abort();
  this.live=true;this.status='starting';current=this;this.parts=[];this.pendingChunks=0;this.finalRequested=false;this.awaitingFinal=false;this.finalTimer=null;
  try{
   const AC=root.AudioContext||root.webkitAudioContext;
   // Vosk mobile models use 16 kHz. Let Web Audio resample the microphone
   // before feeding the worker; fall back to the actual context sample rate.
   try{this.audio=new AC({sampleRate:16000});}catch{this.audio=new AC();}
   const resume=this.audio.resume();
   const stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:false});
   if(!this.live){stream.getTracks().forEach(t=>t.stop());return;}this.stream=stream;
   await resume;const client=await load(this.lang);if(!this.live)return;
   const rate=this.audio.sampleRate,rec=new client.KaldiRecognizer(rate);this.rec=rec;
   rec.on('error',()=>this.fail('audio-capture'));
   rec.on('partialresult',m=>{
    if(!this.live)return;this.pendingChunks=Math.max(0,this.pendingChunks-1);
    if(this.interimResults)this.results(String(m.result?.partial||''));
    this.flushFinal();
   });
   rec.on('result',m=>{
    if(!this.live)return;const text=String(m.result?.text||'').trim();if(text)this.parts.push(text);
    if(this.awaitingFinal){this.results();this.finish();return;}
    this.pendingChunks=Math.max(0,this.pendingChunks-1);
    if(text){this.results();if(this.live&&!this.finalRequested&&!this.interimResults&&!this.continuous){this.finish();return;}}
    this.flushFinal();
   });
   const source=this.audio.createMediaStreamSource(stream),processor=this.audio.createScriptProcessor(4096,1,1),gain=this.audio.createGain();gain.gain.value=0;
   this.source=source;this.processor=processor;this.gain=gain;this.status='listening';
   processor.onaudioprocess=e=>{if(this.live&&this.status==='listening')try{this.pendingChunks++;rec.acceptWaveform(e.inputBuffer);}catch{this.fail('audio-capture');}};
   source.connect(processor);processor.connect(gain);gain.connect(this.audio.destination);
   this.emit('audiostart');this.emit('speechstart');
  }catch(e){console.warn('MT local voice start failed',e?.name);if(this.live)this.fail(e?.name==='NotAllowedError'?'not-allowed':e?.message==='language-not-supported'?'service-not-allowed':'audio-capture');}
 }
 closeAudio(){
  try{if(this.processor){this.processor.onaudioprocess=null;this.processor.disconnect();}this.source?.disconnect();this.gain?.disconnect();}catch{}
  this.stream?.getTracks().forEach(t=>t.stop());try{this.audio?.close().catch(()=>{});}catch{}
  this.processor=this.source=this.gain=this.stream=this.audio=null;
 }
 stop(){
  if(!this.live||this.finalRequested)return;
  if(!this.rec){this.abort();return;}
  this.status='processing';this.closeAudio();this.emit('audioend');
  // A command's final result has already been emitted: do not duplicate it.
  if(!this.interimResults&&this.parts.length){this.finish();return;}
  this.finalRequested=true;this.finalTimer=setTimeout(()=>this.fail('recognition-timeout'),10000);
  this.flushFinal();
 }
 flushFinal(){
  // A segment returned by an already queued audio chunk is not the final
  // response. Wait for every chunk acknowledgement before requesting it.
  if(!this.live||!this.finalRequested||this.awaitingFinal||this.pendingChunks)return;
  this.awaitingFinal=true;
  try{this.rec.retrieveFinalResult();}catch{this.fail('audio-capture');}
 }
 fail(error){if(!this.live)return;this.emit('error',{error});this.finish();}
 abort(){this.finish();}
 finish(){
  if(!this.live)return;this.live=false;this.status='idle';clearTimeout(this.finalTimer);this.closeAudio();
  try{this.rec?.remove();}catch{}this.rec=null;
  if(current===this){current=null;if(loaded&&!loaded.client?.ready)unload();else expire();}
  this.emit('end');
 }
}
async function pickRecognition(lang,Native,quality='dictation'){
 const state=await available(lang);if(state==='available'||state==='downloading')return LocalRecognition;
 try{if(Native&&typeof Native.available==='function'&&'processLocally' in new Native()){const native=await Native.available({langs:[lang],processLocally:true,quality});if(native==='available'||native==='downloadable'||native==='downloading')return Native;}}catch{}
 return state==='downloadable'?LocalRecognition:Native;
}
function renderSettings(){
 const box=document.getElementById('mtVoicePackagesBody'),card=document.getElementById('mtVoicePackages'),status=document.getElementById('mtVoicePackageStatus');
 if(!box||!card||!status||box.dataset.bound||Object.keys(models).some(lang=>!['status','download','remove'].every(kind=>box.querySelector('[data-voice-'+kind+'="'+lang+'"]'))))return;
 box.dataset.bound='1';
 const refresh=async()=>{for(const lang of Object.keys(models)){const label=box.querySelector('[data-voice-status="'+lang+'"]'),download=box.querySelector('[data-voice-download="'+lang+'"]'),del=box.querySelector('[data-voice-remove="'+lang+'"]');const a=await available(lang);label.textContent=({available:'Встановлено',downloadable:'Не встановлено',downloading:'Завантажується',unavailable:'Пристрій не підтримує'})[a];download.disabled=!!operation||a==='available'||a==='unavailable';del.disabled=!!operation||a!=='available';}};
 card.addEventListener('toggle',()=>{if(card.open)refresh();});
 for(const lang of Object.keys(models)){
  box.querySelector('[data-voice-download="'+lang+'"]').onclick=async()=>{if(operation)return;status.textContent='Завантаження…';const p=install(lang,(done,total,error)=>{status.textContent=error||'Завантажено '+Math.round(done*100/total)+'%';});refresh();const ok=await p;if(ok)status.textContent='Пакет готовий. Можна користуватися голосом у лічильнику кабелю.';await refresh();};
  box.querySelector('[data-voice-remove="'+lang+'"]').onclick=async()=>{if(await remove(lang)){status.textContent='Пакет видалено з цього пристрою.';await refresh();}};
 }
 if(card.open)refresh();
}
root.addEventListener('pagehide',()=>{current?.abort();unload();});
document.addEventListener('visibilitychange',()=>{if(document.hidden){current?.abort();unload();}});
root.MTLocalSpeech=Object.freeze({available,install,remove,renderSettings,Recognition:LocalRecognition,pickRecognition,supported,bytes,display});
})(globalThis);

;
// js/tiny-offline-voice.js
/* Optional, verified TinyASR pack. Only the cable meter opts in. No audio leaves the device. */
(function(root){
'use strict';
const spaceHint='Бракує місця для голосового пакета. Звільніть місце на пристрої та повторіть завантаження.';
const ASSETS=[{"path":"voice-engine/tiny-v1/worker.js","size":2193,"sha256":"ab87b509c3292065a5025cfafbd8a30565c3f4dcd753d3336db1909b9c3f1365"},{"path":"voice-packs/tiny-v1/tinyasr.wasm","size":885977,"sha256":"feaf674f85b66ff80243397f3c10f103d5eef92ffae277490601ea45af2eb0e7"},{"path":"voice-packs/tiny-v1/model-00.part","size":4194304,"sha256":"17868f3f68a3f1474ac953bebf8dce45a32bd10f70a44a21bc25d76f2baba2a7"},{"path":"voice-packs/tiny-v1/model-01.part","size":4194304,"sha256":"72ce595f40173d5de47acd371fb2124153b29588482b3b7837ab951c77138251"},{"path":"voice-packs/tiny-v1/model-02.part","size":4194304,"sha256":"c7eb804c884117ede5639603716f8fac44a6962a55c3823f0ea421c66464ea55"},{"path":"voice-packs/tiny-v1/model-03.part","size":4194304,"sha256":"63b655324ea6de811982ac449f67808182b95fe1d98ba56a4ed6a929e9293424"},{"path":"voice-packs/tiny-v1/model-04.part","size":4194304,"sha256":"03c83a963c6bf10c023b3282674fca3d610fbfc171c9fdb50bff6583b73b0a48"},{"path":"voice-packs/tiny-v1/model-05.part","size":4194304,"sha256":"2044f73ab7e6ec1011f742363d250f9e5b9e898aef086bfa090660766c525532"},{"path":"voice-packs/tiny-v1/model-06.part","size":4194304,"sha256":"0f5dafcb56eca015202b57030eb0b94934532856f1db4f1691260ec93a5f72c2"},{"path":"voice-packs/tiny-v1/model-07.part","size":4040807,"sha256":"8acd952ed2ef82b08c964436db6acd6e89d94735ac65baff645ad655735f595f"},{"path":"voice-packs/tiny-v1/silero-vad.gz","size":1936861,"sha256":"4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13"}];
const CACHE='mt-tiny-voice-v1',BASE=new URL('./',location.href);
const absolute=p=>new URL(p,BASE).href,marker=absolute('voice-packs/tiny-v1/ready');
const supported=()=>!!(root.Worker&&root.WebAssembly&&root.DecompressionStream&&root.caches&&root.crypto?.subtle&&navigator.mediaDevices?.getUserMedia&&(root.AudioContext||root.webkitAudioContext));
const bytes=()=>ASSETS.reduce((n,a)=>n+a.size,0);
let operation=null,active=null,loaded=null,serial=0,eviction=null;
async function verified(cache,item){
 const r=await cache.match(absolute(item.path));if(!r)return null;
 const b=await r.arrayBuffer();if(b.byteLength!==item.size)return null;
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),n=>n.toString(16).padStart(2,'0')).join('');
 return hash===item.sha256?b:null;
}
async function available(){
 if(!supported())return 'unavailable';if(operation)return 'downloading';
 try{const c=await caches.open(CACHE);if(!await c.match(marker))return 'downloadable';
 for(const a of ASSETS)if(!await c.match(absolute(a.path)))return 'downloadable';
 return 'available';}catch{return 'unavailable';}
}
async function install(progress=()=>{}){
 if(!supported()||operation||active||navigator.onLine===false)return false;
 const ctrl=new AbortController();operation=ctrl;unload();let c;
 try{
  c=await caches.open(CACHE);let done=0;
  const estimate=await navigator.storage?.estimate?.().catch(()=>null);let missing=0;
  for(const a of ASSETS)if(!await c.match(absolute(a.path)))missing+=a.size;
  const lowSpace=estimate?.quota!=null&&estimate.quota-(estimate.usage||0)<missing+4*1024*1024;
  let ready=!!await c.match(marker);
  if(lowSpace&&!ready)throw Error(spaceHint);
  for(const a of ASSETS){
   if(ctrl.signal.aborted)throw Error('Скасовано');
   if(!await verified(c,a)){
    // Revoke stale readiness before any failure or interruption of repair.
    if(ready){await c.delete(marker);ready=false;}
    if(lowSpace)throw Error(spaceHint);
    const r=await fetch(absolute(a.path)+'?mt-voice-download=1',{cache:'no-store',signal:ctrl.signal,redirect:'error'});
    if(!r.ok)throw Error('Не вдалося завантажити частину ('+r.status+')');
    const b=await r.arrayBuffer();if(b.byteLength!==a.size)throw Error('Невірний розмір пакета');
    const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),n=>n.toString(16).padStart(2,'0')).join('');
    if(hash!==a.sha256)throw Error('Перевірка цілісності не пройдена');
    const worker=a.path.endsWith('.js'),headers={'Content-Type':worker?'text/javascript':a.path.endsWith('.wasm')?'application/wasm':'application/octet-stream'};
    if(worker)headers['Content-Security-Policy']="default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'none'; object-src 'none'";
    await c.put(absolute(a.path),new Response(b,{headers}));
   }
   done+=a.size;progress(done,bytes());
  }
  if(ctrl.signal.aborted)throw Error('Скасовано');
  if(!ready)await c.put(marker,new Response('verified-tiny-v1'));
  try{await navigator.storage?.persist?.();}catch{}return true;
 }catch(e){progress(0,0,e?.name==='QuotaExceededError'?spaceHint:String(e?.message||'Не вдалося завантажити'));return false;}
 finally{if(operation===ctrl)operation=null;}
}
function unload(){
 clearTimeout(eviction);eviction=null;const record=loaded;loaded=null;
 if(!record)return;try{record.worker?.terminate();}catch{}
 if(record.pending){const p=record.pending;record.pending=null;clearTimeout(p.timer);p.reject(Error('aborted'));}
}
function request(record,msg,transfer=[]){
 if(loaded!==record||record.pending)return Promise.reject(Error('worker busy'));
 return new Promise((resolve,reject)=>{
  const id=++serial,timer=setTimeout(()=>{if(loaded===record)unload();},45000);
  record.pending={id,resolve,reject,timer};
  try{record.worker.postMessage({...msg,id},transfer);}catch(e){clearTimeout(timer);record.pending=null;reject(e);unload();}
 });
}
async function load(){
 clearTimeout(eviction);if(loaded?.ready)return loaded;
 unload();const record={worker:null,pending:null,ready:false};loaded=record;
 try{
  if(await available()!=='available')throw Error('language-not-supported');
  const c=await caches.open(CACHE),parts=[];
  for(const a of ASSETS){
   if(loaded!==record)throw Error('aborted');
   const b=await verified(c,a);
   if(!b){await c.delete(marker);throw Error('language-not-supported');}
   if(a.path!=='voice-engine/tiny-v1/worker.js')parts.push(b);
  }
  if(loaded!==record)throw Error('aborted');
  record.worker=new Worker(absolute('voice-engine/tiny-v1/worker.js'));
  record.worker.onmessage=({data})=>{const p=record.pending;if(loaded!==record||!p||data.id!==p.id)return;record.pending=null;clearTimeout(p.timer);data.error?p.reject(Error(data.error)):p.resolve(data);};
  record.worker.onerror=()=>{if(loaded===record)unload();};
  const wasm=parts[0],vad=parts.at(-1),model=parts.slice(1,-1);
  await request(record,{wasm,model,vad},parts);
  if(loaded!==record)throw Error('aborted');record.ready=true;return record;
 }catch(e){if(loaded===record)unload();throw e;}
}
async function remove(){
 if(operation||active)return false;unload();
 try{await caches.delete(CACHE);return true;}catch{return false;}
}
// Convert AudioContext samples to 16 kHz. The common Android path already
// provides 16 kHz; the fallback resamples actual context rate explicitly.
function resample(audio,rate){
 if(rate===16000)return audio;
 if(!Number.isFinite(rate)||rate<8000||rate>192000)throw Error('sample rate');
 const ratio=rate/16000,n=Math.floor(audio.length/ratio),out=new Float32Array(n);
 for(let i=0;i<n;i++){
  const x=i*ratio,j=Math.floor(x),f=x-j;out[i]=(audio[j]||0)*(1-f)+(audio[Math.min(j+1,audio.length-1)]||0)*f;
 }
 return out;
}
class Recognition{
 constructor(){this.processLocally=true;this.lang='ru-RU';this.interimResults=false;this.continuous=false;this.live=false;this.status='idle';this.chunks=[];}
 static available(){return available();}
 static install(){return install();}
 emit(name,arg={}){try{this['on'+name]?.(arg);}catch{}}
 async start(){
  if(this.live)return;if(active&&active!==this)active.abort();
  active=this;this.live=true;this.status='starting';this.chunks=[];this.samples=0;this.voiced=0;this.quiet=0;
  try{
   const AC=root.AudioContext||root.webkitAudioContext;
   try{this.audio=new AC({sampleRate:16000});}catch{this.audio=new AC();}
   const resumed=this.audio.resume();
   const stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:false});
   if(!this.live){stream.getTracks().forEach(t=>t.stop());return;}this.stream=stream;await resumed;
   const record=await load();if(!this.live)return;
   this.record=record;this.rate=this.audio.sampleRate;
   this.source=this.audio.createMediaStreamSource(stream);this.processor=this.audio.createScriptProcessor(2048,1,1);this.gain=this.audio.createGain();this.gain.gain.value=0;
   this.status='listening';
   this.processor.onaudioprocess=e=>{
    if(!this.live||this.status!=='listening')return;
    const a=e.inputBuffer.getChannelData(0).slice();this.chunks.push(a);this.samples+=a.length;
    let sum=0;for(const x of a)sum+=x*x;const rms=Math.sqrt(sum/a.length);
    if(rms>=0.012){this.voiced+=a.length;this.quiet=0;}else this.quiet+=a.length;
    if(this.samples>=this.rate*7||(this.voiced>=this.rate*0.15&&this.quiet>=this.rate*1.0))this.stop();
   };
   this.source.connect(this.processor);this.processor.connect(this.gain);this.gain.connect(this.audio.destination);
   this.timer=setTimeout(()=>this.stop(),7500);
   this.emit('audiostart');this.emit('speechstart');
  }catch(e){if(this.live)this.fail(e?.name==='NotAllowedError'?'not-allowed':e?.message==='language-not-supported'?'service-not-allowed':'audio-capture');}
 }
 closeAudio(){
  clearTimeout(this.timer);this.timer=null;
  try{if(this.processor){this.processor.onaudioprocess=null;this.processor.disconnect();}this.source?.disconnect();this.gain?.disconnect();}catch{}
  this.stream?.getTracks().forEach(t=>t.stop());try{this.audio?.close().catch(()=>{});}catch{}
  this.processor=this.source=this.gain=this.stream=this.audio=null;
 }
 async stop(){
  if(!this.live||this.status==='processing')return;
  if(this.status!=='listening'){this.abort();return;}
  this.status='processing';this.closeAudio();this.emit('audioend');
  const raw=new Float32Array(this.samples);let at=0;for(const a of this.chunks){raw.set(a,at);at+=a.length;}this.chunks=[];
  try{
   const audio=resample(raw,this.rate);if(audio.length<1600){this.fail('no-speech');return;}
   const r=await request(this.record,{lang:this.lang==='uk-UA'?'uk':'ru',audio},[audio.buffer]);
   if(!this.live)return;const text=String(r.text||'').trim();
   if(!text){this.fail('no-speech');return;}
   this.emit('result',{resultIndex:0,results:[Object.assign([{transcript:text,confidence:1}],{isFinal:true})]});
   this.finish();
  }catch{if(this.live){unload();this.fail('audio-capture');}}
 }
 fail(error){if(!this.live)return;this.emit('error',{error});this.finish();}
 abort(){if(this.live){if(this.status!=='listening')unload();this.finish();}}
 finish(){
  if(!this.live)return;this.live=false;this.status='idle';this.closeAudio();this.chunks=[];
  if(active===this){active=null;clearTimeout(eviction);eviction=setTimeout(()=>{if(!active)unload();},90000);}
  this.emit('end');
 }
}
function renderSettings(){
 const card=document.getElementById('mtTinyVoicePackage'),box=document.getElementById('mtVoicePackages');
 if(!card||!box||card.dataset.bound)return;card.dataset.bound='1';
 const status=card.querySelector('[data-tiny-status]'),download=card.querySelector('[data-tiny-download]'),del=card.querySelector('[data-tiny-remove]');
 const refresh=async()=>{const a=await available();status.textContent=({available:'Встановлено',downloadable:'Не встановлено',downloading:'Завантажується',unavailable:'Пристрій не підтримує'})[a];download.disabled=!!operation||a==='available'||a==='unavailable';del.disabled=!!operation||a!=='available';};
 const progress=card.querySelector('[data-tiny-progress]');
 download.onclick=async()=>{if(operation)return;if(navigator.onLine===false){progress.textContent='Для завантаження потрібен інтернет.';return;}progress.textContent='Завантаження…';const p=install((done,total,error)=>{progress.textContent=error||'Завантажено '+Math.round(done*100/total)+'%';});refresh();const ok=await p;if(ok)progress.textContent='TinyASR готовий. Можна користуватися голосом офлайн.';else if(progress.textContent==='Завантаження…')progress.textContent='Пакет не встановлено. Повторіть пізніше.';await refresh();};
 del.onclick=async()=>{if(await remove()){progress.textContent='Пакет видалено з цього пристрою.';await refresh();}};
 box.addEventListener('toggle',()=>{if(box.open)refresh();});if(box.open)refresh();
}
root.addEventListener('pagehide',()=>{operation?.abort();active?.abort();unload();});
document.addEventListener('visibilitychange',()=>{if(document.hidden){active?.abort();unload();}});
root.MTTinySpeech=Object.freeze({available,install,remove,renderSettings,Recognition,supported,bytes});
})(globalThis);

;
// js/settings-render.js
/* ---- Візуальний рендеринг екрана налаштувань ----
   Оновлює DOM налаштувань. */
let syncLastConfirmationAt=0;
function renderSyncLastConfirmation(confirmedAt){
  try{
    if(confirmedAt){
      syncLastConfirmationAt=confirmedAt;
      localStorage.setItem('syncLastConfirmationAt',String(confirmedAt));
    }else if(!syncLastConfirmationAt){
      syncLastConfirmationAt=Number(localStorage.getItem('syncLastConfirmationAt'))||0;
    }
  }catch(_storageError){ /* The receipt was already committed in the sync journal. */ }
  const label=document.getElementById('syncLastConfirmation');
  if(!label) return;
  const time=new Date(syncLastConfirmationAt);
  label.textContent=syncLastConfirmationAt>0 && Number.isFinite(time.getTime())
    ? `Останнє підтвердження від Таблиці на цьому пристрої: ${time.toLocaleString('uk-UA')}`
    : 'На цьому пристрої ще немає підтвердження від Таблиці.';
}

// Only navigation-relative timings. No credential data or persistent telemetry.
function renderSettingsScreen(){
  if(typeof mtRenderBackupRecoveryState==='function')mtRenderBackupRecoveryState();
  renderSyncLastConfirmation();
  // NEW (💰 Ціни): розділ додається в DOM ДО побудови хаба, щоб потрапити
  // у групу «Калькулятор і ціни», а не в «Інше».
  if(typeof MTPricingUI !== 'undefined' && MTPricingUI){ MTPricingUI.build(); MTPricingUI.render(); }
  ensureSettingsHub();
  globalThis.MTLocalSpeech?.renderSettings();
  globalThis.MTTinySpeech?.renderSettings();
  const cableEngine=document.getElementById('mtCableVoiceEngineSetting');if(cableEngine)cableEngine.value=settings.cableMeterVoiceEngine==='vosk'?'vosk':'tiny';
  const cableLanguage=document.getElementById('mtCableVoiceLanguageSetting');if(cableLanguage)cableLanguage.value=settings.cableMeterVoiceLanguage==='uk-UA'?'uk-UA':'ru-RU';
  document.getElementById('appVersionLabel').textContent = `Версія застосунку: ${APP_VERSION}`;
  document.getElementById('hourlyRateInput').value = settings.hourlyRate;
  renderDeletedTicketsList();
  renderThemeSettings();
  // NEW: стан захисту входу
  document.getElementById('appLockToggle').checked = !!settings.appLockEnabled;
  document.getElementById('appLockStatusDesc').textContent = settings.appLockEnabled ? 'Увімкнено' : 'Вимкнено';
  document.getElementById('appLockChangePwBtn').classList.toggle('hidden', !settings.appLockEnabled);
  document.getElementById('appLockBiometricRow').classList.toggle('hidden', !settings.appLockEnabled);
  document.getElementById('appLockBiometricToggle').checked = !!settings.appLockBiometricEnabled;
  document.getElementById('scriptUrlInput').value = settings.scriptUrl || '';
  document.getElementById('tgBotTokenInput').value = settings.tgBotToken || '';
  document.getElementById('tgBackupChatIdInput').value = settings.tgBackupChatId || '';
  document.getElementById('tgDisp1NameInput').value = (settings.tgDispatchers && settings.tgDispatchers[0] && settings.tgDispatchers[0].name) || '';
  document.getElementById('tgDisp1ChatIdInput').value = (settings.tgDispatchers && settings.tgDispatchers[0] && settings.tgDispatchers[0].chatId) || '';
  document.getElementById('tgDisp2NameInput').value = (settings.tgDispatchers && settings.tgDispatchers[1] && settings.tgDispatchers[1].name) || '';
  document.getElementById('tgDisp2ChatIdInput').value = (settings.tgDispatchers && settings.tgDispatchers[1] && settings.tgDispatchers[1].chatId) || '';
  document.getElementById('tgMyChatIdInput').value = settings.tgMyChatId || '';
  document.getElementById('syncHmacSecretInput').value = settings.syncHmacSecret || '';
  document.getElementById('shiftsScriptUrlInput').value = settings.shiftsScriptUrl || '';
  document.getElementById('vizitkaUrlInput').value = settings.vizitkaUrl || '';
  renderTagMgmtList();
  renderQuickDialMgmtList();
  renderCityMgmtList();
  renderCwMgmtList();
  renderMatMgmtList();
  renderWorkMgmtList();
  renderCableMgmtList();
  renderMasterMgmtList();
  renderDailyBackupList();
  const offlineStatus=document.getElementById('offlineMapSettingsStatus'),offlineMeta=window.MTOfflineMap?.readMeta?.();
  if(offlineStatus)offlineStatus.textContent=offlineMeta?`✅ Офлайн-карта встановлена · ${MTOfflineMap.formatBytes(offlineMeta.size)}`:'Офлайн-карта не встановлена';
  const mapTilerStatus=document.getElementById('mapTilerKeyStatus'),mapTilerClear=document.getElementById('mapTilerKeyClearBtn');
  if(document.getElementById('mapMarkerPreferencesEditor')?.closest?.('details')?.open)renderMapMarkerPreferences();
  if(mapTilerStatus)mapTilerStatus.textContent=window.MTMapTilerLocal?.hasKey?.()?'✅ MapTiler API key збережено на цьому пристрої':'Ключ ще не збережено';
  if(mapTilerClear)mapTilerClear.disabled=!window.MTMapTilerLocal?.hasKey?.();
  void renderBackupPasswordStatus();
  globalThis.MTDispatcherReport?.renderSettings?.();
}

function renderMapMarkerPreferences(){
  const root=document.getElementById('mapMarkerPreferencesEditor');if(!root)return;
  const renderer=globalThis.MTMapMarkerRenderer,labels=renderer?.CATEGORIES||{private:{icon:'🏠',label:'Приватний будинок'},apartment:{icon:'🏢',label:'Багатоквартирний будинок'},FOB:{icon:'📦',label:'FOB'},'Муфта':{icon:'🔗',label:'Муфта'},'Вузол':{icon:'📡',label:'Вузол'},'Інше':{icon:'📍',label:'Інше'}};
  const shapes=[['drop','Крапля'],['pin','Класичний pin'],['badge','Круглий'],['contrast','Контрастний']];
  const sizes=[['small','Малий'],['medium','Середній'],['large','Великий']],prefs=normalizeMapMarkerPreferences(settings.mapMarkerPreferences,settings.mapMarkerPreset);
  root.innerHTML=MAP_MARKER_CATEGORIES.map(category=>{const current=prefs[category],meta=labels[category];return `<section class="map-marker-category"><strong>${meta.icon} ${escapeHtml(meta.label)}</strong><div class="map-marker-shapes" aria-label="Вигляд мітки ${escapeHtml(meta.label)}">${shapes.map(([shape,label])=>{const choice={shape,size:current.size},src=renderer?.dataUrl?.(category,choice,settings.mapMarkerPreset)||'',descriptor=renderer?.descriptor?.(category,choice,settings.mapMarkerPreset);return `<button type="button" class="map-marker-shape ${current.shape===shape?'active':''}" data-marker-category="${escapeHtml(category)}" data-marker-shape="${shape}" aria-pressed="${current.shape===shape}" title="${label}"><img class="map-marker-preview" style="height:${Math.round((descriptor?.height||48)*.72)}px" src="${src}" alt=""><small>${label}</small></button>`;}).join('')}</div><div class="map-marker-sizes" aria-label="Розмір мітки ${escapeHtml(meta.label)}">${sizes.map(([size,label])=>`<button type="button" class="btn btn-sm ${current.size===size?'btn-accent':''}" data-marker-category="${escapeHtml(category)}" data-marker-size="${size}" aria-pressed="${current.size===size}">${label}</button>`).join('')}</div></section>`;}).join('');
}

function renderTagMgmtList(){
  document.getElementById('tagMgmtList').innerHTML = settings.tags.map(tag=>
    `<span class="chip">${escapeHtml(tag)} <span class="chip-x remove-tag-btn" data-tag="${escapeHtml(tag)}">✕</span></span>`
  ).join('') || '<span style="color:var(--text-faint); font-size:13px;">Тегів немає</span>';
}
/* NEW: "Швидкий набір" — номери, які часто треба набрати (диспетчери тощо),
   керуються в Налаштуваннях, а самі кнопки показуються внизу вкладки
   «Заявки», під візиткою — тап одразу відкриває номеронабирач. */
function renderQuickDialMgmtList(){
  const wrap = document.getElementById('quickDialMgmtList');
  if(!wrap) return;
  const list = settings.quickDialContacts||[];
  wrap.innerHTML = list.length ? list.map((c,i)=>`
    <div class="settings-row" style="align-items:center;">
      <div><div class="sr-title">${escapeHtml(c.name)}</div><div style="font-size:12px; color:var(--text-dim);">${escapeHtml(c.phone)}</div></div>
      <button type="button" class="btn btn-sm btn-danger remove-quickdial-btn" data-idx="${i}">✕</button>
    </div>`).join('') : '<span style="color:var(--text-faint); font-size:13px;">Контактів ще немає</span>';
  renderQuickDialButtons();
}
function renderQuickDialButtons(){
  const card = document.getElementById('quickDialCard');
  const wrap = document.getElementById('quickDialButtons');
  if(!card || !wrap) return;
  const list = settings.quickDialContacts||[];
  card.classList.toggle('hidden', !list.length);
  wrap.innerHTML = list.map(c=>
    `<a href="tel:${escapeHtml(c.phone.replace(/[^\d+]/g,''))}" class="btn" style="flex:1 1 45%; text-decoration:none; text-align:center;">📞 ${escapeHtml(c.name)}</a>`
  ).join('');
}
function renderCityMgmtList(){
  if(typeof MTAddressBook!=='undefined'){
    mtAddressBookRenderCities();renderCityDatalist();renderStreetMgmtCitySelect();renderStreetMgmtList();return;
  }
  document.getElementById('cityMgmtList').innerHTML = (settings.cities||[]).map(city=>
    `<span class="chip">${escapeHtml(city)} <span class="chip-x remove-city-btn" data-city="${escapeHtml(city)}">✕</span></span>`
  ).join('') || '<span style="color:var(--text-faint); font-size:13px;">Міст ще немає</span>';
  renderCityDatalist();
  renderStreetMgmtCitySelect(); // NEW: список міст для керування вулицями завжди в курсі актуальних міст
  renderStreetMgmtList();
}
/* Підказки міст у полі "Місто" калькулятора (через <datalist> — рідна підтримка
   браузера: і підказки за першими буквами, і вільний ввід одночасно) */
function renderCityDatalist(){
  const dl = document.getElementById('cityDatalist');
  if(!dl) return;
  dl.innerHTML = (settings.cities||[]).map(c=>`<option value="${escapeHtml(c)}"></option>`).join('');
}
// NEW: підказки вулиць у полі "Вулиця" — окремий список для кожного міста
// (щоб «Шевченка» в Дніпрі не підмішувалась до «Шевченка» в Кам'янському),
// оновлюється щоразу при зміні поля "Місто"
function renderStreetDatalist(city){
  const dl = document.getElementById('streetDatalist');
  if(!dl) return;
  const list = (settings.streets && settings.streets[city]) || [];
  dl.innerHTML = list.map(s=>`<option value="${escapeHtml(s)}"></option>`).join('');
}
/* NEW: керування вулицями в Налаштуваннях — окремий список для кожного міста,
   можна дописати вручну або видалити помилково внесене */
let streetMgmtSelectedCity = '';
function renderStreetMgmtCitySelect(){
  if(typeof MTAddressBook!=='undefined'){mtAddressBookRenderSelect();return;}
  const sel = document.getElementById('streetMgmtCitySelect');
  if(!sel) return;
  const cities = (settings.cities||[]).slice().sort((a,b)=>a.localeCompare(b,'uk'));
  if(!cities.includes(streetMgmtSelectedCity)) streetMgmtSelectedCity = cities[0] || '';
  sel.innerHTML = cities.length
    ? cities.map(c=>`<option value="${escapeHtml(c)}" ${c===streetMgmtSelectedCity?'selected':''}>${escapeHtml(c)}</option>`).join('')
    : `<option value="">— спершу додайте місто —</option>`;
}
function renderStreetMgmtList(){
  if(typeof MTAddressBook!=='undefined'){mtAddressBookRenderStreets();return;}
  const wrap = document.getElementById('streetMgmtList');
  if(!wrap) return;
  const city = streetMgmtSelectedCity;
  const streets = (city && settings.streets && settings.streets[city]) || [];
  wrap.innerHTML = streets.length
    ? streets.map(s=>`<span class="chip">${escapeHtml(s)} <span class="chip-x remove-street-btn" data-street="${escapeHtml(s)}">✕</span></span>`).join('')
    : `<span style="color:var(--text-faint); font-size:13px;">${city ? 'Вулиць ще немає' : 'Спершу додайте місто вище'}</span>`;
}
// NEW: одноразово підтягує місто/вулицю з уже наявних заявок (з будь-яких, де ці поля
// фактично заповнені — включно з заявками з таблиць, якщо для них дозаповнили адресу вручну)

function renderCwMgmtList(){
  document.getElementById('cwMgmtList').innerHTML = settings.coworkers.map(cw=>
    `<span class="chip">${escapeHtml(cw)} <span class="chip-x remove-cw-btn" data-cw="${escapeHtml(cw)}">✕</span></span>`
  ).join('') || '<span style="color:var(--text-faint); font-size:13px;">Список порожній</span>';
}
function renderMasterMgmtList(){
  const wrap = document.getElementById('masterMgmtList');
  if(!settings.masters || settings.masters.length===0){
    wrap.innerHTML = '<span style="color:var(--text-faint); font-size:13px;">Майстрів немає</span>'; return;
  }
  wrap.innerHTML = settings.masters.map((m,i)=>`
    <div class="row" style="gap:8px; align-items:center;">
      <input type="text" class="master-name-inp" data-idx="${i}" value="${escapeHtml(m.name)}" placeholder="Ім'я" style="flex:2;">
      <input type="text" class="master-letter-inp" data-idx="${i}" value="${escapeHtml(m.letter)}" placeholder="Літера" maxlength="3" style="flex:1; text-transform:uppercase;">
      <button type="button" class="btn btn-icon btn-sm remove-master-btn" data-idx="${i}">✕</button>
    </div>`).join('');
}
function renderMatMgmtList(){
  const wrap = document.getElementById('matMgmtList');
  if(!settings.materials || settings.materials.length===0){
    wrap.innerHTML = '<span style="color:var(--text-faint); font-size:13px;">Матеріалів немає</span>'; return;
  }
  wrap.innerHTML = settings.materials.map((m,i)=>`
    <div class="row" style="gap:8px; align-items:center;">
      <input type="text" class="mat-label-inp" data-idx="${i}" value="${escapeHtml(m.label)}" style="flex:2;">
      <input type="text" inputmode="decimal" class="mat-price-inp" data-idx="${i}" value="${m.price}" min="0" style="flex:1;">
      <button type="button" class="btn btn-icon btn-sm remove-mat-btn" data-idx="${i}">✕</button>
    </div>`).join('');
}
function renderWorkMgmtList(){
  const wrap = document.getElementById('workMgmtList');
  if(!settings.workTypes || settings.workTypes.length===0){
    wrap.innerHTML = '<span style="color:var(--text-faint); font-size:13px;">Робіт немає</span>'; return;
  }
  wrap.innerHTML = settings.workTypes.map((w,i)=>`
    <div class="row" style="gap:8px; align-items:center;">
      <input type="text" class="work-label-inp" data-idx="${i}" value="${escapeHtml(w.label)}" style="flex:2;">
      <input type="text" inputmode="decimal" class="work-price-inp" data-idx="${i}" value="${w.price}" min="0" style="flex:1;">
      <button type="button" class="btn btn-icon btn-sm remove-work-btn" data-idx="${i}">✕</button>
    </div>`).join('');
}
// NEW: керування списком типів кабелів (аналогічно матеріалам/роботам)
function renderCableMgmtList(){
  const wrap = document.getElementById('cableMgmtList');
  if(!settings.cableTypes || settings.cableTypes.length===0){
    wrap.innerHTML = '<span style="color:var(--text-faint); font-size:13px;">Типів кабелю немає</span>'; return;
  }
  wrap.innerHTML = settings.cableTypes.map((c,i)=>`
    <div class="row" style="gap:8px; align-items:center;">
      <input type="text" class="cable-label-inp" data-idx="${i}" value="${escapeHtml(c.label)}" style="flex:2;">
      <input type="text" inputmode="decimal" class="cable-price-inp" data-idx="${i}" value="${c.pricePerMeter}" min="0" style="flex:1;">
      <button type="button" class="btn btn-icon btn-sm remove-cable-btn" data-idx="${i}">✕</button>
    </div>`).join('');
}

function renderThemeSettings(){
  const normal=document.getElementById('themeSwitch');
  const winter=document.getElementById('winterThemeSwitch');
  if(normal){normal.checked=settings.theme==='dark';normal.disabled=settings.winterThemeEnabled===true;}
  if(winter)winter.checked=settings.winterThemeEnabled===true;
  const choice=settings.winterThemeEnabled?'winter':settings.theme==='dark'?'dark':'light';
  document.querySelectorAll?.('[data-settings-theme]').forEach(btn=>{
    const on=btn.dataset.settingsTheme===choice;btn.classList.toggle('btn-accent',on);btn.setAttribute('aria-pressed',String(on));
  });
}

function applyTheme(){
  const winter=settings.winterThemeEnabled===true;
  const root=document.documentElement;
  root.setAttribute('data-theme', winter?'dark':settings.theme);
  if(winter)root.setAttribute('data-holiday','winter');
  else root.removeAttribute('data-holiday');
  const meta = document.querySelector('meta[name="theme-color"]');
  if(meta) meta.setAttribute('content', winter?'#102A41':settings.theme==='dark'?'#14181C':'#EEF1F3');
  renderThemeSettings();
}

/* ---- Навігаційний центр налаштувань ----
   Перегруповує наявні <details> у тематичні блоки, не змінюючи їхні id,
   обробники чи логіку збереження. Усі реальні поля лишаються тими самими. */
let settingsHubInitialized = false;
let settingsHubCurrentKey = '';

const SETTINGS_HUB_SECTIONS = [
  {key:'data', icon:'💾', title:'Копії та відновлення', sub:'Файли, Google Диск, знімки'},
  {key:'sync', icon:'🔄', title:'Підключення', sub:'Google, Таблиця Д, Telegram, AI'},
  {key:'calculator', icon:'💰', title:'Тарифи й калькулятор', sub:'Ціни, ставка, роботи, матеріали'},
  {key:'address', icon:'📍', title:'Адреси та контакти', sub:'Міста, вулиці, майстри, напарники'},
  {key:'maps', icon:'🗺️', title:'Карта й офлайн', sub:'Карта, мітки, голос лічильника'},
  {key:'app', icon:'⚙️', title:'Вигляд застосунку', sub:'Світла, темна, зимова тема'},
  {key:'security', icon:'🔐', title:'Безпека', sub:'Захист входу, відбиток'},
  {key:'maintenance', icon:'🛠️', title:'Обслуговування', sub:'Кошик, експорт, діагностика'},
];
let settingsHubHomeScroll=0;
function settingsHubStableKey(card){
  return card.dataset.settingsSection || (card.id==='pricingCard'?'calculator':card.id==='aiSettingsCard'?'sync':'');
}
function settingsHubCardOrder(card){
  if(card.id==='pricingCard')return 0;
  if(card.id==='aiSettingsCard')return 3;
  return Number(card.dataset.settingsOrder)||0;
}
function renderSettingsBackupStatus(){
  const root=document.getElementById('settingsHubBackupStatus');if(!root)return;
  let receipt=null,daily='';
  try{receipt=JSON.parse(localStorage.getItem('mtSettingsBackupReceiptV1')||'null');daily=localStorage.getItem('externalDailyBackupDate')||'';}catch(_){}
  const kinds={daily:'Без фото · JSON',json:'З фото · JSON',large:'З фото · MTB2',verified:'З фото · MTB2 (перевірено)'};
  const checked=receipt?.checked,prepared=receipt?.prepared;
  const matched=receipt?.kind==='large'&&prepared&&checked&&prepared.sha256===checked.sha256&&
    prepared.size===checked.size&&prepared.exportedAt===checked.exportedAt&&/^[a-f0-9]{64}$/.test(checked.sha256);
  const at=Number(receipt?.at),kind=kinds[matched?'verified':receipt?.kind==='verified'?'large':receipt?.kind];
  const when=date=>new Date(date).toLocaleString('uk-UA',{dateStyle:'short',timeStyle:'short'});
  root.querySelector('[data-copy-local]').textContent=kind&&Number.isFinite(at)&&at>0?((matched?'Перевірено: ':'Файл підготовлено: ')+when(matched?checked.at:at)+' · '+kind):daily?'Без фото: '+daily+' · файл створено':'Файл ще не створено на цьому пристрої';
  if(checked&&!kind)root.querySelector('[data-copy-local]').textContent='Перевірено файл '+when(checked.exportedAt)+' ('+String(checked.sha256).slice(0,8)+')';
  else if(checked&&!matched)root.querySelector('[data-copy-local]').textContent+=' · Попередня перевірка іншого файла '+when(checked.exportedAt)+' ('+String(checked.sha256).slice(0,8)+')';
  const drive=document.getElementById('monthlyDriveBackupStatus'),driveAt=Number(drive?.dataset?.mtConfirmedAt);
  const driveLabel=drive?.dataset?.mtConnected==='1'?(Number.isFinite(driveAt)&&driveAt>0?when(driveAt):'ще немає підтвердження'):'не підключено';
  root.querySelector('[data-copy-drive]').textContent='Диск: '+driveLabel;
  const saved=document.getElementById('backupPasswordChangeBtn');
  root.querySelector('[data-copy-password]').textContent=saved&&!saved.classList.contains('hidden')?'🔐 Пароль є':'🔐 Пароль не задано';
}
function mtRecordSettingsBackupReceipt(kind,file){
  if(!['daily','json','large','verified'].includes(kind))return;
  const key='mtSettingsBackupReceiptV1';
  let prev={};
  try{prev=JSON.parse(localStorage.getItem(key))||{};}catch{}
  const record=kind==='verified'?{...prev,checked:{...file,at:Date.now()}}:
    {kind,at:Date.now(),prepared:kind==='large'?file:undefined,checked:prev.checked};
  try{localStorage.setItem(key,JSON.stringify(record));}catch(_){try{localStorage.removeItem(key);}catch{}}

  renderSettingsBackupStatus();
}
function mtRevealSettingsControl(id,key='data',invoke=false){
  const node=document.getElementById(id);if(!node)return false;
  if(!document.getElementById('screen-settings')?.classList.contains('active'))switchTab('settings');
  if(settingsHubCurrentKey!==key)openSettingsHubSection(key);
  let part=node.parentElement;
  while(part){if(part.tagName==='DETAILS')part.open=true;part=part.parentElement;}
  node.scrollIntoView?.({block:'center',behavior:'smooth'});
  if(invoke)node.click();
  return true;
}
function mtSettingsRestoreFileChooser(){
  openModal('Відновити з файла','<p>Оберіть формат вашої копії.</p><div class="mt-action-grid"><button type="button" class="btn" data-restore-mode="json">📄 .json</button><button type="button" class="btn" data-restore-mode="mtbackup">📦 .mtbackup</button></div><p class="muted">Відновлення потребує пароля. Перед заміною даних застосунок запитає підтвердження.</p>',{onOpen:body=>body.querySelectorAll('[data-restore-mode]').forEach(btn=>btn.onclick=()=>{const id=btn.dataset.restoreMode==='json'?'importJsonBtn':'largeRestore';closeModal();mtRevealSettingsControl(id,'data',true);})});
}
function mtSettingsFullCopyChooser(){
  openModal('Повна копія з фото','<div class="mt-action-grid"><button type="button" class="btn btn-accent" data-copy-mode="large">📦 MTB2 до 1 ГіБ</button><button type="button" class="btn" data-copy-mode="drive">☁️ Google Диск</button><button type="button" class="btn" data-copy-mode="json">📄 JSON до 120 МіБ</button></div><p class="muted">Зберігайте пароль окремо. Для великих копій рекомендовано MTB2.</p>',{onOpen:body=>body.querySelectorAll('[data-copy-mode]').forEach(btn=>btn.onclick=()=>{const mode=btn.dataset.copyMode;closeModal();if(mode==='large')mtRevealSettingsControl('largeSave','data',true);else if(mode==='json')mtRevealSettingsControl('exportJsonBtn','data',true);else{const now=document.getElementById('monthlyDriveBackupNow');mtRevealSettingsControl(now&&!now.hidden?'monthlyDriveBackupNow':'monthlyDriveBackupEnable','data',false);}})});
}

const SETTINGS_HUB_ITEM_ICONS = [
  ['Теги','🏷️'],
  ['Міста','🏙️'],
  ['Вулиці','🛣️'],
  ['Напарники','🤝'],
  ['Майстри','👷'],
  ['Матеріали','📦'],
  ['Роботи з переліку','🛠️'],
  ['Типи кабелів','🔌'],
  ['Ціни за замовчуванням','💰'],
  ['Параметри','⚙️'],
  ['Захист входу','🔐'],
  ['Візитка та договір','📇'],
  ['Синхронізація — Заявки','☁️'],
  ['Синхронізація — Зміни','🔄'],
  ['Кошик','🗑️'],
  ['Дані','💾'],
  ['Щоденні бекапи','🗄️'],
  ['Офлайн-карта','🗺️'],
  ['Вигляд міток карти','📍'],
  ['Супутникова карта','🛰️'],
];

function settingsHubSummaryText(detailsEl){
  const summary=detailsEl.querySelector(':scope > summary');
  return summary?summary.textContent.replace('▾','').trim():'';
}
function settingsHubSectionFor(detailsEl){
  return SETTINGS_HUB_SECTIONS.find(section=>section.key===settingsHubStableKey(detailsEl))||null;
}
function decorateSettingsHubSummaries(detailsList){
  detailsList.forEach(details=>{
    const summary=details.querySelector(':scope > summary');
    if(!summary||summary.dataset.hubIconized==='1')return;
    const text=settingsHubSummaryText(details);
    const match=SETTINGS_HUB_ITEM_ICONS.find(([part])=>text.includes(part));
    // Text already prefixed by an icon must never receive a second one.
    if(match&&/^[\p{L}\p{N}]/u.test(text))summary.insertAdjacentText('afterbegin',match[1]+' ');
    summary.dataset.hubIconized='1';
  });
}
function ensureSettingsHub(){
  if(settingsHubInitialized) return;
  const screen = document.getElementById('screen-settings');
  const version = document.getElementById('appVersionLabel');
  if(!screen || !version) return;

  const allDetails = Array.from(screen.querySelectorAll(':scope > details.card.acc-card'));
  if(!allDetails.length) return;
  decorateSettingsHubSummaries(allDetails);

  const style = document.createElement('style');
  style.id = 'settingsHubStyles';
  style.textContent = `
    .settings-hub-intro{font-size:12.5px;color:var(--text-dim);margin:2px 2px 12px;}
    .settings-hub-grid{display:grid;grid-template-columns:1fr;gap:6px;}
    .settings-hub-card{width:100%;text-align:left;cursor:pointer;display:flex;align-items:center;gap:10px;padding:9px 11px;margin:0;min-height:54px;background:var(--surface);color:var(--text);}
    .settings-hub-card:active{transform:scale(.985);}
    .settings-hub-icon{font-size:23px;line-height:1;width:32px;text-align:center;flex:0 0 32px;}
    .settings-hub-copy{min-width:0;flex:1;}
    .settings-hub-title{display:block;font-size:15px;font-weight:700;line-height:1.25;}
    .settings-hub-sub{display:block;font-size:12px;color:var(--text-dim);margin-top:3px;line-height:1.35;}
    .settings-hub-arrow{font-size:20px;color:var(--text-faint);}
    .settings-hub-head{display:flex;align-items:center;gap:10px;margin-bottom:12px;}
    .settings-hub-head-copy{min-width:0;flex:1;}
    .settings-hub-head-title{font-size:17px;font-weight:800;line-height:1.2;}
    .settings-hub-head-sub{font-size:12px;color:var(--text-dim);margin-top:2px;}
    .settings-hub-content > .acc-card{margin-bottom:10px;}
    #settingsHubPage{padding-bottom:24px;}
    #settingsHubHome #appVersionLabel{font-size:12px;text-align:center;margin:10px 0 0;}
    .settings-backup-summary{margin-bottom:10px;padding:12px;}
    .settings-hub-backup-title{font-size:16px;font-weight:750;}
    .settings-hub-backup-local{font-size:13px;margin:7px 0;overflow-wrap:anywhere;}
    .settings-hub-backup-meta{display:flex;justify-content:space-between;gap:6px;margin-top:8px;font-size:12px;color:var(--text-dim);flex-wrap:wrap;}
    .settings-hub-backup-meta span{min-width:0;overflow-wrap:anywhere;}
    #screen-settings .mt-settings-sub{margin:10px 0;padding:8px;border:1px solid var(--border);border-radius:10px;}
    #screen-settings .mt-settings-sub>summary{font-weight:700;}
    #screen-settings .mt-settings-danger{border-top:1px solid var(--border);margin-top:10px;padding-top:8px;}
    #screen-settings .settings-hub-content{overflow-wrap:anywhere;}
    .settings-hub-content{padding-bottom:24px;}
    .settings-hub-parking{display:none!important;}
  `;
  document.head.appendChild(style);

  const home = document.createElement('div');
  home.id = 'settingsHubHome';
  home.innerHTML = `
    <div class="card settings-backup-summary" id="settingsHubBackupStatus">
      <div class="settings-hub-backup-title">💾 Стан копій</div>
      <div class="settings-hub-backup-local" data-copy-local aria-live="polite"></div>
      <div class="mt-action-grid"><button type="button" class="btn btn-accent" id="settingsQuickDaily">📄 Без фото</button><button type="button" class="btn" id="settingsQuickFull">📦 З фото</button></div>
      <div class="settings-hub-backup-meta"><span data-copy-drive></span><span data-copy-password></span></div>
    </div>
    <div class="settings-hub-grid"></div>
  `;

  const page = document.createElement('div');
  page.id = 'settingsHubPage';
  page.className = 'hidden';
  page.innerHTML = `
    <div class="card settings-hub-head">
      <button type="button" class="btn btn-icon btn-sm" id="settingsHubBackBtn" aria-label="Назад до налаштувань">‹</button>
      <div class="settings-hub-head-copy">
        <div class="settings-hub-head-title" id="settingsHubPageTitle"></div>
        <div class="settings-hub-head-sub" id="settingsHubPageSub"></div>
      </div>
    </div>
    <div class="settings-hub-content" id="settingsHubContent"></div>
  `;

  const parking = document.createElement('div');
  parking.id = 'settingsHubParking';
  parking.className = 'settings-hub-parking';

  screen.insertBefore(home, version.nextSibling);
  screen.insertBefore(page, home.nextSibling);
  home.appendChild(version);
  screen.appendChild(parking);
  allDetails.forEach(details => parking.appendChild(details));

  const unmatched = allDetails.filter(details => !settingsHubSectionFor(details));
  const sections = SETTINGS_HUB_SECTIONS.slice();
  if(unmatched.length){
    sections.push({key:'other', icon:'🧩', title:'Інше', sub:'Інші параметри застосунку', match:[]});
  }

  const grid = home.querySelector('.settings-hub-grid');
  grid.innerHTML = sections.map(section => `
    <button type="button" class="card settings-hub-card" data-settings-hub="${section.key}">
      <span class="settings-hub-icon">${section.icon}</span>
      <span class="settings-hub-copy">
        <span class="settings-hub-title">${section.title}</span>
        <span class="settings-hub-sub">${section.sub}</span>
      </span>
      <span class="settings-hub-arrow">›</span>
    </button>
  `).join('');

  grid.addEventListener('click', e=>{
    const btn = e.target.closest('[data-settings-hub]');
    if(btn) openSettingsHubSection(btn.dataset.settingsHub);
  });
  page.querySelector('#settingsHubBackBtn').addEventListener('click', ()=>closeSettingsHubSection());
  home.querySelector('#settingsQuickDaily').addEventListener('click',async e=>{
    const btn=e.currentTarget;btn.disabled=true;
    try{await downloadExternalDailyBackup();}finally{btn.disabled=false;renderSettingsBackupStatus();}
  });
  home.querySelector('#settingsQuickFull').addEventListener('click',mtSettingsFullCopyChooser);
  if(typeof MutationObserver!=='undefined'){
    const observer=new MutationObserver(renderSettingsBackupStatus);
    ['monthlyDriveBackupStatus','backupPasswordChangeBtn'].forEach(id=>{
      const el=document.getElementById(id);if(el)observer.observe(el,{attributes:true,childList:true,characterData:true,subtree:true});
    });
  }
  window.addEventListener('popstate',event=>{
    if(settingsHubCurrentKey&&!event.state?.mtSettingsHub)closeSettingsHubSection(false);
    else if(event.state?.mtSettingsHub&&document.getElementById('screen-settings')?.classList.contains('active'))openSettingsHubSection(event.state.mtSettingsHub,false);
  });

  settingsHubInitialized = true;
  renderSettingsBackupStatus();
}

function openSettingsHubSection(key,recordHistory=true){
  key=({people:'address',telegram:'sync',ai:'sync',voice:'maps'})[key]||key;
  ensureSettingsHub();
  const home = document.getElementById('settingsHubHome');
  const page = document.getElementById('settingsHubPage');
  const content = document.getElementById('settingsHubContent');
  const parking = document.getElementById('settingsHubParking');
  if(!home || !page || !content || !parking) return;

  const screens=document.querySelector('main.screens');
  if(!settingsHubCurrentKey){settingsHubHomeScroll=screens?.scrollTop||0;}
  if(recordHistory&&document.getElementById('screen-settings')?.classList.contains('active')){
    if(history.state?.mtSettingsHub)history.replaceState({...history.state,mtSettingsHub:key},'');
    else history.pushState({...history.state,mtSettingsHub:key},'');
  }
  while(content.firstChild) parking.appendChild(content.firstChild);

  const section = SETTINGS_HUB_SECTIONS.find(item=>item.key===key);
  const candidates = Array.from(parking.querySelectorAll(':scope > details.card.acc-card'));
  const selected = key==='other'
    ? candidates.filter(details=>!settingsHubSectionFor(details))
    : candidates.filter(details=>settingsHubSectionFor(details)?.key===key);

  selected.sort((a,b)=>settingsHubCardOrder(a)-settingsHubCardOrder(b));
  selected.forEach(details=>{
    details.open = selected.length===1;
    content.appendChild(details);
  });

  document.getElementById('settingsHubPageTitle').textContent = section ? `${section.icon} ${section.title}` : '🧩 Інше';
  document.getElementById('settingsHubPageSub').textContent = section ? section.sub : 'Інші параметри застосунку';
  // NEW (💰 Ціни): список населених пунктів будується з довідника міст і заявок,
  // а вони змінюються протягом сесії (місто щойно додали в «Адреси», з'явилась
  // нова заявка). Тому розділ перемальовується щоразу при відкритті, інакше
  // показувався б застарілий знімок з моменту старту застосунку.
  if(typeof MTPricingUI !== 'undefined' && MTPricingUI) MTPricingUI.render();
  home.classList.add('hidden');
  document.getElementById('appVersionLabel').classList.add('hidden');
  page.classList.remove('hidden');
  settingsHubCurrentKey = key;

  if(screens) screens.scrollTop = 0;
}

function closeSettingsHubSection(recordHistory=true){
  const home = document.getElementById('settingsHubHome');
  const page = document.getElementById('settingsHubPage');
  const content = document.getElementById('settingsHubContent');
  const parking = document.getElementById('settingsHubParking');
  if(!home || !page || !content || !parking) return;

  while(content.firstChild) parking.appendChild(content.firstChild);
  page.classList.add('hidden');
  home.classList.remove('hidden');
  document.getElementById('appVersionLabel').classList.remove('hidden');
  settingsHubCurrentKey = '';
  renderSettingsBackupStatus();
  const screens = document.querySelector('main.screens');
  if(screens&&document.getElementById('screen-settings')?.classList.contains('active'))screens.scrollTop=settingsHubHomeScroll;
  if(recordHistory&&history.state?.mtSettingsHub)history.back();
}
function renderAddressSuggestionMenu(kind){
  const target=document.getElementById('f_'+kind);
  if(calcState?._voiceDirectoryOnly&&!globalThis.MTTicketVoice){
    const state=calcState;
    mtLoadTicketVoice().then(()=>{
      if(calcState===state&&document.activeElement===target)renderAddressSuggestionMenu(kind);
    }).catch(()=>{});
    return;
  }
  const cityInput=document.getElementById('f_city'),input=document.getElementById(kind==='city'?'f_city':'f_street'),menu=document.getElementById(kind==='city'?'citySuggestions':'streetSuggestions');
  if(!input||!menu||!globalThis.MTAddressSuggestions)return;
  if(calcState?._voiceDirectoryOnly){
    const chosen=calcState._voiceAddressSelection?.city;
    const query=(input.value.trim()||calcState._voiceAddressQueries?.[kind]||'').slice(0,110);
    const values=MTTicketVoice.draftOptions(kind,{city:cityInput.value,street:input.value,query,selectedCity:chosen});
    menu.replaceChildren(...values.map((item,i)=>{
      const button=document.createElement('button');
      button.type='button';button.setAttribute('role','option');
      button.dataset.addressSuggestion=kind;button.dataset.value=item.name;button.dataset.addressId=item.id;
      const aliases=(item.aliases||[]).slice(0,2).join(', ');
      const duplicate=values.some(o=>o.id!==item.id&&o.name===item.name);
      button.textContent=item.name+(aliases?' · '+aliases:'')+(duplicate?' (#'+(i+1)+')':'');
      return button;
    }));
  }else{
    const values=kind==='city'?MTAddressSuggestions.cities(settings,tickets,input.value):MTAddressSuggestions.streets(settings,tickets,cityInput?.value,input.value);
    menu.innerHTML=values.map(value=>`<button type="button" role="option" data-address-suggestion="${kind}" data-value="${escapeHtml(value)}">${escapeHtml(value)}</button>`).join('');
  }
  const values=menu.children;
  menu.classList.toggle('hidden',!values.length);input.setAttribute('aria-expanded',String(values.length>0));
  if(values.length)positionAddressSuggestionMenu(menu);
}
function positionAddressSuggestionMenu(menu){
  if(!menu||menu.classList.contains('hidden'))return;
  const input=document.querySelector(`[aria-controls="${menu.id}"]`),viewport=window.visualViewport;
  if(!input)return;
  const height=viewport?.height||window.innerHeight,visibleTop=viewport?.offsetTop||0;
  const tabbarTop=document.querySelector('nav.tabbar')?.getBoundingClientRect().top??window.innerHeight;
  const visibleBottom=Math.min(visibleTop+height,tabbarTop);
  const bottomInset=Math.max(0,window.innerHeight-visibleBottom);
  const maxHeight=Math.min(320,Math.max(0,visibleBottom-visibleTop-16)*.34);
  menu.style.setProperty('--address-suggestions-bottom',`${Math.ceil(bottomInset+8)}px`);
  menu.style.setProperty('--address-suggestions-max-height',`${Math.floor(maxHeight)}px`);
  const inputRect=input.getBoundingClientRect(),trayTop=visibleBottom-maxHeight-8;
  if(inputRect.top<visibleTop+8||inputRect.bottom>trayTop-8)input.scrollIntoView({block:'center',inline:'nearest'});
}
function repositionAddressSuggestionMenus(){document.querySelectorAll('.address-suggestions:not(.hidden)').forEach(positionAddressSuggestionMenu);}
function closeAddressSuggestionMenus(){['city','street'].forEach(kind=>{const input=document.getElementById(`f_${kind}`),menu=document.getElementById(`${kind}Suggestions`);menu?.classList.add('hidden');input?.setAttribute('aria-expanded','false');});}

;
// js/calculator-render.js
/* ---- Пасивний візуальний рендеринг калькулятора ----
   Читає calcState/settings і оновлює лише DOM. */
function renderEquipmentList(){
  const wrap = document.getElementById('equipmentList');
  wrap.innerHTML = calcState.equipment.map((eq,i)=>`
    <div class="eq-row">
      <label><input type="checkbox" data-eqidx="${i}" class="eq-check" ${eq.checked?'checked':''}> ${escapeHtml(eq.label)}</label>
      <input type="text" inputmode="decimal" data-ticket-number="money" min="0" data-eqidx="${i}" class="eq-price" aria-label="Ціна обладнання: ${escapeHtml(eq.label)}" value="${eq.price==null?'':ticketEquipmentPrice(calcState,eq)}" ${calcState.type==='Підключення'&&isTicketOnuEquipment(eq)?'disabled title="Включено у вартість підключення"':''}>
    </div>`).join('');
  updateEquipmentSummary();
  if(typeof mtRestoreNumberText==='function')mtRestoreNumberText();
}

// NEW: оновлює лише текст підсумку обладнання, не перебудовуючи інпути —
// щоб не збивати фокус/курсор під час введення ціни
function updateEquipmentSummary(){
  const checkedCount = calcState.equipment.filter(e=>e.checked).length;
  const sum = mtSumLines(calcState.equipment,e=>e.checked?mtEquipmentAmount(calcState,e):0);
  document.getElementById('equipmentSummary').textContent = checkedCount ? `— обрано: ${checkedCount}, ${fmtMoney(sum)}` : '';
}

// NEW: динамічний список кабелів (типи редагуються в Налаштуваннях) —
// замінює колишні жорстко закодовані поля UTP/Оптика
function renderCablesList(){
  const wrap = document.getElementById('cablesList');
  if(!calcState.cables || calcState.cables.length===0){
    wrap.innerHTML = `<div style="color:var(--text-faint); font-size:13px;">Типи кабелів не налаштовані — додайте у Налаштуваннях</div>`;
  } else {
    wrap.innerHTML = calcState.cables.map((c,i)=>`
      <div class="cab-row" data-cabidx="${i}">
        <span class="cab-label">${escapeHtml(c.label)}</span>
        <input type="text" inputmode="decimal" data-ticket-number="meters" data-cabidx="${i}" class="cab-meters" aria-label="Довжина кабелю, м: ${escapeHtml(c.label)}" placeholder="метри" min="0" value="${c.meters||0}">
        <span class="cab-x">м ×</span>
        <input type="text" inputmode="decimal" data-ticket-number="money" data-cabidx="${i}" class="cab-price" aria-label="Ціна кабелю, грн за метр: ${escapeHtml(c.label)}" placeholder="грн/м" min="0" value="${c.pricePerMeter??''}">
      </div>`).join('');
  }
  updateCablesSummary();
  if(typeof mtRestoreNumberText==='function')mtRestoreNumberText();
}

// NEW: оновлює лише текст підсумку кабелів, не перебудовуючи інпути —
// щоб не збивати фокус/курсор під час введення метрів чи ціни
function updateCablesSummary(){
  const sum = mtSumLines(calcState.cables,c=>mtLine(c.meters,c.pricePerMeter));
  document.getElementById('cablesSummary').textContent = sum ? `— ${fmtMoney(sum)}` : '';
}

function renderPresetWorksList(){
  const wrap = document.getElementById('presetWorksList');
  if(!calcState.presetWorks || calcState.presetWorks.length===0){
    wrap.innerHTML = `<div style="color:var(--text-faint); font-size:13px;">Список робіт порожній — додайте у Налаштуваннях</div>`;
  } else {
    wrap.innerHTML = calcState.presetWorks.map((w,i)=>`
      <div class="eq-row" data-pwidx="${i}" style="align-items:center; gap:8px;">
        <label style="flex:1;"><input type="checkbox" data-pwidx="${i}" class="pw-check" ${w.checked?'checked':''}> ${escapeHtml(w.label)}</label>
        <input type="text" inputmode="decimal" data-ticket-number="quantity" data-pwidx="${i}" class="pw-qty" aria-label="Кількість: ${escapeHtml(w.label)}" value="${w.qty||1}" style="width:52px;" title="Кількість">
        <span style="color:var(--text-dim); font-size:12px;">×</span>
        <input type="text" inputmode="decimal" data-ticket-number="money" min="0" data-pwidx="${i}" class="pw-price" aria-label="Ціна роботи: ${escapeHtml(w.label)}" value="${w.price??''}" style="width:70px;" title="Ціна">
      </div>`).join('');
  }
  const checkedCount = (calcState.presetWorks||[]).filter(w=>w.checked).length;
  const sum = mtSumLines(calcState.presetWorks,w=>w.checked?mtLine(safeWorkQuantity(w.qty),w.price):0);
  document.getElementById('presetWorksSummary').textContent = checkedCount ? `— обрано: ${checkedCount}, разом: ${fmtMoney(sum)}` : '';
  if(typeof mtRestoreNumberText==='function')mtRestoreNumberText();
}

function renderAdditionalWorkList(){
  const wrap = document.getElementById('additionalWorkList');
  if(calcState.additionalWork.length===0){
    wrap.innerHTML = `<div style="color:var(--text-faint); font-size:13px; margin-bottom:8px;">Додаткових робіт немає</div>`;
    document.getElementById('additionalWorkSummary').textContent = '';
    return;
  }
  wrap.innerHTML = calcState.additionalWork.map((w,i)=>`
    <div class="aw-row" data-awidx="${i}">
      <input type="text" class="aw-desc" aria-label="Опис додаткової роботи ${i+1}" placeholder="Опис роботи" value="${escapeHtml(w.desc)}">
      <input type="text" inputmode="decimal" data-ticket-number="money" class="aw-sum" aria-label="Сума додаткової роботи ${i+1}, грн" placeholder="Сума" min="0" value="${w.sum}">
      <button type="button" class="btn btn-icon btn-sm aw-remove">✕</button>
    </div>`).join('');
  const sum = calcState.additionalWork.reduce((s,w)=>s+safeNonNegativeNumber(w.sum),0);
  document.getElementById('additionalWorkSummary').textContent = `— ${calcState.additionalWork.length}, ${fmtMoney(sum)}`;
  if(typeof mtRestoreNumberText==='function')mtRestoreNumberText();
}

function renderMasterChips(){
  const wrap = document.getElementById('calcMasterChips');
  if(!settings.masters || settings.masters.length===0){
    wrap.innerHTML = `<span style="color:var(--text-faint); font-size:13px;">Додайте майстрів у Налаштуваннях</span>`;
    return;
  }
  // Кілька майстрів можуть робити одне підключення разом — вибір
  // множинний. Звіряємо по імені, а не по літері: у різних майстрів
  // літера може збігатися (наприклад, двоє з однаковою першою літерою
  // прізвища), і звірка по літері підсвічувала б їх обох одразу.
  wrap.innerHTML = settings.masters.map(m=>{
    const active = (calcState.connectMasters||[]).some(x=>x.name===m.name);
    return `<button type="button" class="chip ${active?'active':''}" data-master-letter="${escapeHtml(m.letter)}" data-master-name="${escapeHtml(m.name)}">${escapeHtml(m.name)}</button>`;
  }).join('');
}

function renderCalcTagChips(){
  const wrap = document.getElementById('calcTagChips');
  if(settings.tags.length===0){
    wrap.innerHTML = `<span style="color:var(--text-faint); font-size:13px;">Додайте теги в Налаштуваннях</span>`;
  } else {
    wrap.innerHTML = settings.tags.map(tag=>{
      const active = calcState.tags.includes(tag);
      return `<button type="button" class="chip ${active?'active':''}" data-calctag="${escapeHtml(tag)}">${escapeHtml(tag)}</button>`;
    }).join('');
  }
  document.getElementById('tagsSummary').textContent = calcState.tags.length ? `— обрано: ${calcState.tags.length}` : '';
}

function updateCallFeeLabel(){
  document.getElementById('callFeeLabel').textContent = callFeeLabelFor(getEffectiveType()) + ', грн';
}

/* Показує/ховає зелений бейдж з координатами під полем адреси */
function renderGeoBadge(){
  const badge = document.getElementById('geoBadge');
  const linkEl = document.getElementById('geoLink');
  const coordsEl = document.getElementById('geoCoordinates');
  const btn = document.getElementById('geoBtn');
  if(!badge||!linkEl||!coordsEl||!btn)return;
  const coords=typeof MTToolsCore!=='undefined'&&(MTToolsCore.explicitCoordinates(calcState)||MTToolsCore.parseCoordinates(calcState.geoLink));
  const candidate=String((typeof MTToolsCore!=='undefined'?MTToolsCore.googleMapsUrl(calcState):calcState.geoLink)||'').trim();
  // A blank/relative URL must never resolve against location.href: on HTTPS
  // that would turn the application itself into an apparently saved location.
  let mapsUrl='';
  try{
    if(/^https:\/\//i.test(candidate)){
      const url=new URL(candidate);
      if(url.protocol==='https:'&&url.hostname)mapsUrl=url.href;
    }
  }catch(_e){}
  if(mapsUrl){
    coordsEl.textContent=coords?`${coords.lat.toFixed(6)}, ${coords.lng.toFixed(6)}`:'Збережене посилання Google Maps';
    if(coords&&calcState.geoSource==='house')coordsEl.textContent+=' · З адреси';
    if(coords&&calcState.geoSource!=='house'&&Number.isSafeInteger(calcState.geoRecordedAt)&&calcState.geoRecordedAt>0&&calcState.geoRecordedAt<=8640000000000000){
      const gps=calcState.geoSource==='gps',accuracy=Number(calcState.geoAccuracy);
      const origin=gps?(Number.isFinite(accuracy)&&accuracy>0?'GPS ±'+Math.ceil(accuracy)+' м':'GPS без точності'):calcState.geoSource==='manual'?'Мапа':calcState.geoSource==='house'?'З адреси':'Вставлено';
      coordsEl.textContent+=' · '+origin+' · '+new Date(calcState.geoRecordedAt).toLocaleString('uk-UA',{dateStyle:'short',timeStyle:'short'});
    }
    linkEl.href=mapsUrl;
    badge.classList.remove('hidden');
    btn.textContent='☑ Уточнити';
    btn.title='Уточнити збережену геолокацію';
    btn.style.background = 'var(--success)';
    btn.style.color = '#fff';
  } else {
    badge.classList.add('hidden');
    linkEl.removeAttribute('href');
    coordsEl.textContent='';
    btn.textContent='☐ Додати геолокацію';
    btn.title='Додати геолокацію';
    btn.style.background = '';
    btn.style.color = '';
  }
}

function renderCalcDiagnosticsStatus(){
  const root=document.getElementById('calcDiagnosticsStatus');if(!root)return;
  const summary=typeof MTToolsCore!=='undefined'?MTToolsCore.diagnosticStatus(calcState.diagnosticHistory||[]):{latest:null,count:0,status:'none'};
  if(!summary.latest){root.textContent='Діагностика ще не виконувалась';return;}
  const label=summary.status==='ok'?'✅ Діагностику виконано':summary.status==='offline'?'❌ Діагностика: немає інтернету':'⚠ Діагностика: є зауваження',when=new Date(summary.latest.timestamp);
  root.innerHTML=`<strong>${label}</strong>${escapeHtml(Number.isNaN(when.getTime())?'':when.toLocaleString('uk-UA',{dateStyle:'short',timeStyle:'short'}))}${summary.count>1?` · Історія: ${summary.count} перевірки`:''}`;
}

;