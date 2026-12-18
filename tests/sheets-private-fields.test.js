'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {pathToFileURL} = require('node:url');
const repo = process.cwd();
const {createServer, createDevice, blankTicketObject} = require(path.join(repo, 'tests/helpers/sync-gas-harness.js'));
const restore = require(path.join(repo, 'js/restore-from-sheets.js'));
const core = require(path.join(repo, 'js/dispatcher-report-core.js'));

const ticket = {...blankTicketObject(), id:'privacy-synthetic-01', date:'17.12.2026', time:'11:20',
  type:'Ремонт', sum:200, payment:'Готівка', clientName:'Тестове ім’я', phone:'+380000000001',
  content:'Перевірено підключення', note:'Звичайна примітка', masterNote:'TEST-PRIVATE-NOTE',
  login:'TEST-SUBSCRIBER-LOGIN', password:'TEST-SUBSCRIBER-PASSWORD', photo:'idb:test-photo',
  photos:['idb:test-photo']};

(async()=>{
  const server=createServer();
  const device=await createDevice({server,online:true});
  const app=fs.readFileSync(path.join(repo,'app.js'),'utf8');
  vm.runInContext(app.slice(app.indexOf('function ticketToSyncPayload('),app.indexOf('function shiftToSyncPayload(')),device.ctx);
  vm.runInContext(fs.readFileSync(path.join(repo,'js/app-format-utils.js'),'utf8'),device.ctx);
  device.engine.payload=(_entity,item)=>device.ctx.ticketToSyncPayload(item);
  await device.addTicket(ticket);
  assert.equal(device.isSynced('ticket',ticket.id),true);
  const row=server.ticketRow(ticket.id);
  assert.ok(row);
  for(const value of [ticket.login,ticket.masterNote,ticket.password,ticket.photo]){
    assert.ok(!JSON.stringify(row).includes(value));
    assert.ok(!JSON.stringify(server.requests).includes(value));
  }
  assert.equal(JSON.parse(row.fullDataJson).note,ticket.note);
  assert.ok(row.backupNote.includes('@local-only'));
  const count=server.requests.length;
  await device.editTicket(ticket.id,{login:'local change',masterNote:'local only'});
  assert.equal(server.requests.length,count);
  console.log('PASS: private fields omitted, public note retained, local edits do not enqueue writes');

  const oldPayload={...device.ctx.ticketToSyncPayload(ticket),
    backupNote:'Приватна примітка майстра: '+ticket.masterNote+'\nsecond-private-line\nЛогін: '+ticket.login+'\nПароль: @local-only',
    fullDataJson:JSON.stringify({...JSON.parse(row.fullDataJson),masterNote:ticket.masterNote})};
  const queuedServer=createServer();
  const offline=await createDevice({server:queuedServer,online:false});
  offline.engine.payload=()=>oldPayload;
  await offline.addTicket(ticket);
  const original=offline.record('ticket',ticket.id).head;
  assert.ok(original.body.backupNote.includes(ticket.login));
  offline.setOnline(true);
  await offline.flush();
  assert.ok(offline.isSynced('ticket',ticket.id));
  assert.equal(queuedServer.ticketRow(ticket.id).content,ticket.content);
  for(const value of [ticket.login,ticket.masterNote,'second-private-line']) assert.ok(!JSON.stringify(queuedServer.requests).includes(value));
  assert.equal((await offline.transport.verifyStrict(original)).status,'applied');
  const previous=createServer();
  const previousDevice=await createDevice({server:previous,online:false});
  const signed=await previousDevice.ctx.MTSyncTransport.signedEnvelope(original,previous.secret,()=>require('node:crypto').randomUUID(),Date.now);
  assert.equal(JSON.parse(previous.call('POST','',JSON.stringify(signed))).status,'ok');
  assert.equal((await previousDevice.transport.verifyStrict(original)).status,'applied');
  assert.equal(previous.requests.filter(r=>r.method==='POST').length,1);
  console.log('PASS: pre-upgrade offline write filtered before signing and verified after retry');

  const {buildDTO}=await import(pathToFileURL(path.join(repo,'js/dispatcher-report-projection.mjs')));
  const report=await buildDTO(ticket,core);
  const reported=JSON.stringify(report);
  for(const value of [ticket.login,ticket.masterNote,ticket.password,ticket.photo]) assert.ok(!reported.includes(value));
  assert.equal(report.client_name,ticket.clientName);
  assert.equal(report.client_phone,ticket.phone);
  assert.equal(report.dispatcher_comment,ticket.note);
  console.log('PASS: dispatcher DTO excludes four private values and retains intended structured contacts and public note');

  const deps={blankTicketObject,parseBackupNote:device.ctx.parseBackupNote,ticketToSyncPayload:device.ctx.ticketToSyncPayload};
  const historical={...oldPayload,backupNote:oldPayload.backupNote.replace('second-private-line\n','')};
  const imported=restore.cloudTicketToLocal(historical,deps);
  assert.equal(imported.invalid,false);
  assert.equal(imported.ticket.login,ticket.login);
  assert.equal(imported.ticket.masterNote,ticket.masterNote);
  assert.equal(imported.ticket.password,'');
  const legacy=restore.cloudTicketToLocal({...historical,fullDataJson:''},deps);
  assert.equal(legacy.ticket.login,ticket.login);
  assert.equal(legacy.ticket.masterNote,ticket.masterNote);
  const prospectiveFields=JSON.parse(row.fullDataJson);
  assert.ok(!Object.hasOwn(prospectiveFields,'masterNote'));
  assert.ok(!Object.hasOwn(prospectiveFields,'login'));
  const redacted={...row,content:'Оновлений текст з таблиці',backupNote:'Пароль: @local-only',fullDataJson:JSON.stringify(prospectiveFields)};
  const selected=restore.applyTicketPlan([ticket],[redacted],{[ticket.id]:'cloud'},deps)[0];
  assert.equal(selected.content,redacted.content);
  assert.equal(selected.login,ticket.login);
  assert.equal(selected.masterNote,ticket.masterNote);
  assert.equal(selected.password,ticket.password);
  const cleanRow=restore.applyTicketPlan([], [redacted], {}, deps)[0];
  assert.equal(cleanRow.login,'');
  assert.equal(cleanRow.masterNote,'');
  const same={...redacted,content:ticket.content};
  assert.equal(restore.buildTicketPlan([ticket],[same],deps).stats.matchCount,1);
  assert.equal(restore.buildTicketPlan([ticket],[redacted],deps).stats.conflictCount,1);
  for(const field of ['login','masterNote']){
    const empty={...same,fullDataJson:JSON.stringify({...prospectiveFields,[field]:''})};
    assert.equal(restore.buildTicketPlan([ticket],[empty],deps).stats.conflictCount,1);
    const taken=restore.applyTicketPlan([ticket],[empty],{[ticket.id]:'cloud'},deps)[0];
    assert.equal(taken[field],'');
    const other=field==='login'?'masterNote':'login';
    assert.equal(taken[other],ticket[other]);
    assert.equal(restore.applyTicketPlan([ticket],[empty],{},deps)[0][field],ticket[field]);
  }
  const partial=restore.applyTicketPlan([ticket],[{...redacted,fullDataJson:'',backupNote:'Логін: old'}],{[ticket.id]:'cloud'},deps)[0];
  assert.equal(partial.login,'old');
  assert.equal(partial.masterNote,ticket.masterNote);
  const domain=fs.readFileSync(path.join(repo,'js/tickets-domain.js'),'utf8');
  vm.runInContext(domain.slice(domain.indexOf('function ticketFromConflictServer('),domain.indexOf('async function readCurrentTicketConflict(')),device.ctx);
  const conflict=device.ctx.ticketFromConflictServer(redacted,ticket);
  assert.equal(conflict.login,ticket.login);
  assert.equal(conflict.masterNote,ticket.masterNote);
  assert.equal(conflict.content,redacted.content);
  const cleared=device.ctx.ticketFromConflictServer({...redacted,backupNote:'Логін:',fullDataJson:'{"masterNote":""}'},ticket);
  assert.equal(cleared.login,'');
  assert.equal(cleared.masterNote,'');
  const kept=restore.applyTicketPlan([ticket],[redacted],{},deps)[0];
  assert.equal(kept.login,ticket.login);
  assert.equal(kept.masterNote,ticket.masterNote);
  console.log('PASS: current and old rows restore private fields; absent fields survive cloud selection and explicit empty values remain meaningful');

  const beforeBackupRequests=server.requests.length;
  const backup=await createDevice({server,online:false,modules:['backup'],tickets:[ticket]});
  backup.ctx.MTSafeError.reportError=error=>{throw error;};
  backup.ctx.collectLocalPhotoData=async()=>backup.intoRealm({photoData:{},missingPhotos:1});
  await backup.ctx.exportJsonBackup();
  assert.equal(backup.downloads.length,1);
  const downloaded=backup.downloads[0];
  for(const value of [ticket.login,ticket.masterNote,ticket.password]) assert.ok(!downloaded.includes(value));
  const envelope=backup.intoRealm(JSON.parse(downloaded));
  assert.equal(envelope.algorithm,'AES-GCM-256');
  const payload=await backup.ctx.MTBackupSystem.decrypt(envelope,'harness-backup-password');
  assert.equal(payload.tickets[0].login,ticket.login);
  assert.equal(payload.tickets[0].masterNote,ticket.masterNote);
  const clean=await createDevice({server,online:false,modules:['backup']});
  assert.equal(await clean.restoreFileBackup(payload),true);
  assert.equal(clean.ticket(ticket.id).login,ticket.login);
  assert.equal(clean.ticket(ticket.id).masterNote,ticket.masterNote);
  assert.equal(server.requests.length,beforeBackupRequests);
  console.log('PASS: normal encrypted file export and restore on a clean profile preserve login and note, without any Sheets requests during backup/restore');
})().catch(error=>{console.error(error);process.exitCode=1;});
