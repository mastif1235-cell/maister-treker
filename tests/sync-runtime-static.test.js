'use strict';
const assert=require('node:assert/strict');const fs=require('node:fs');
const app=fs.readFileSync('app.js','utf8');const storage=fs.readFileSync('js/storage-orchestration.js','utf8');const index=fs.readFileSync('index.html','utf8');const sw=fs.readFileSync('sw.js','utf8');
const {loaded,cached}=require('./helpers/startup-modules.cjs');
const transport=fs.readFileSync('js/sync-transport.js','utf8');
for(const owner of ['function postToUrl','basePostToUrl','function syncShiftPostGet','function syncShiftPost','function syncPendingCloudDelete','function verifyTicketSyncedOnServer','security-sync-hmac','security-sync-race','security-sync-delete-repair','security-sync-latency','security-sync-locksplit','security-sync-fastverify']){
  assert.equal((app+index+sw).includes(owner),false,`legacy runtime owner removed: ${owner}`);
}
assert.equal(/(?:\?|&)secret=/.test(app),false,'no URL query secrets in app sync paths');
assert.equal(transport.includes('no-cors'),false,'opaque mutation transport is retired after isolated GAS proof');
assert.equal(app.includes('responseMode:'),false,'runtime transport mode switch is retired');
assert.match(app,/postTimeoutMs:8000[\s\S]*verifyTimeoutMs:4000[\s\S]*verifyDelays:\[300,900\]/,'real-GAS latency budget is wired');
assert.match(app,/shiftsMigrationKey='mtSyncV3ShiftsMigrated'[\s\S]*syncEngine\.recordDiff\('shift',\[\],shifts\)[\s\S]*localStorage\.setItem\(shiftsMigrationKey,'1'\)/,'legacy shifts are journaled once before their migration marker');
const ticketStorage=fs.readFileSync('js/ticket-state-storage.js','utf8');
assert.match(ticketStorage,/syncEngine\.recordDiff\('ticket'/);assert.match(storage,/syncEngine\.recordDiff\('shift'/);
const saveTicketsSource=ticketStorage.slice(ticketStorage.indexOf('function saveTickets(reportId,delivery)'));
const saveShiftsSource=storage.slice(storage.indexOf('async function saveShiftList(rows)'));
const ticketSave=saveTicketsSource.split('function saveTicketsLocalOnly')[0];
assert.match(ticketSave,/const journalPersist=syncEngine \? syncEngine\.recordDiff\('ticket'[\s\S]*?return journalPersist\.then\(\(\)=>\{[\s\S]*?return ticketsStorePersistSafely\(\{revision,raw,after,reports,intentId:intent\?\.id\}\);/,'persist only after the journal promise settles');
assert.doesNotMatch(ticketSave.split('return journalPersist.then')[0],/ticketsDbPut\(|ticketPersistSnapshot\(|ticketsStorePersistSafely\(/,'no early ticket write');
assert.match(ticketStorage,/function ticketsStorePersistSafely\(candidate\)\{[\s\S]*?return ticketPersistSnapshot\(candidate\);/);
assert.match(ticketStorage,/function ticketPersistSnapshot\(candidate\)\{[\s\S]*?candidate.revision===ticketsRevision&&candidate.raw===raw\s*\? candidate.after.slice\(\) : JSON.parse\(raw\);\s*return ticketsDbPut\(snapshot,candidate\?\.reports,candidate\?\.intentId\)/);
assert.match(saveShiftsSource,/const local=persistShiftList\(rows\);[\s\S]*if\(!local\)return[\s\S]*await syncEngine.recordDiff\('shift',before,after\)/,'failed local shift writes must never be queued');
const journalStorage=fs.readFileSync('js/sync-journal-storage.js','utf8');
assert.match(journalStorage,/DB_NAME='maisterTrackerSync'/);assert.match(journalStorage,/STORE='journal'/);assert.match(journalStorage,/KEY='state-v1'/);
for(const file of ['sync-contract.js','sync-engine-core.js','sync-journal-storage.js','sync-transport.js','sync-engine-runtime.js']){
  assert.ok(loaded.includes('js/'+file),file+' is loaded');assert.ok(cached.includes('js/'+file),file+' is available offline');
}
assert.match(app,/await new MTSyncEngineRuntime\.Engine/);assert.match(app,/window\.addEventListener\('online',[\s\S]*syncEngine\.flush\(\)/);
console.log('PASS single sync owner/runtime wiring/no URL query secrets');
