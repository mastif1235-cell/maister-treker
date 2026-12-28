(function(root){
  'use strict';
  const entries=Object.freeze({
    settings:{key:'settings',owner:'settings-core',persistence:'persistent',secret:true},
    ticketViewMode:{key:'mtTicketViewModeV1',owner:'tickets-compact-view',persistence:'device-local-ui',secret:false},
    dispatcherOutbox:{key:'mtDispatcherReportOutboxV1',owner:'dispatcher-report-client',persistence:'device-local-report-metadata',secret:false},
    shifts:{key:'shifts',owner:'storage-orchestration',persistence:'persistent',secret:false},
    deletedTickets:{key:'deletedTickets',owner:'tickets-domain',persistence:'persistent',secret:false},
    naryadQueue:{key:'naryadQueue',owner:'storage-orchestration',persistence:'persistent',secret:false},
    ticketDraft:{key:'ticketDraft',owner:'ticket-editor-domain',persistence:'temporary',secret:true},
    dailyMasters:{key:'dailyMastersDefault',owner:'ticket-editor-domain',persistence:'daily',secret:false},
    pendingTickets:{key:'pendingTicketsFallback',owner:'ticket-state-storage',persistence:'emergency',secret:true},
    shiftIntent:{key:'mtPendingShiftDiffV1',owner:'storage-orchestration',persistence:'emergency',secret:false},
    pendingShifts:{key:'pendingShiftsFallback',owner:'storage-orchestration',persistence:'emergency',secret:false},
    diagnostics:{key:'mtSavedDiagnosticsV1',owner:'tools-domain',persistence:'persistent',secret:true},
    networkPoints:{key:'mtNetworkPointsV1',owner:'tools-domain',persistence:'persistent',secret:true},
    toolsDraft:{key:'mtToolsCalculatorDraftV1',owner:'tools-domain',persistence:'temporary',secret:true},
    offlineAreas:{key:'mtOfflineAreasV1',owner:'tools-domain',persistence:'persistent',secret:false},
    offlineLegacyBounds:{key:'mtOfflineAreaBoundsV1',owner:'tools-domain',persistence:'legacy-read',secret:false},
    offlineMeta:{key:'mtOfflineMapMetaV1',owner:'offline-map-storage',persistence:'persistent',secret:false},
    offlineDownload:{key:'mtOfflineMapDownloadV1',owner:'offline-map-storage',persistence:'persistent',secret:false},
    offlineMode:{key:'mtOfflineMapModeV1',owner:'offline-map-storage',persistence:'persistent',secret:false},
    mapTilerKey:{key:'mt-maptiler-key-v1',owner:'maptiler-local-config',persistence:'device-secret',secret:true},
    mapLayer:{key:'mt-map-layer-v1',owner:'maptiler-local-config',persistence:'persistent',secret:false},
    writerLease:{key:'mt-single-writer-lease-v1',owner:'single-writer-lock',persistence:'lease',secret:false},
    lockThrottle:{key:'appLockThrottleV1',owner:'security-lock',persistence:'security-state',secret:false},
    dailyBackupIndex:{key:'dailyBackupIndex',owner:'local-state-storage',persistence:'persistent',secret:false},
    externalBackupDate:{key:'externalDailyBackupDate',owner:'backup-system',persistence:'daily',secret:false},
    cleanupReminder:{key:'cleanupReminderMonth',owner:'storage-orchestration',persistence:'monthly',secret:false},
    telegramMonthly:{key:'tgMonthlyReportMonth',owner:'photo-telegram-domain',persistence:'monthly',secret:false},
    syncMigration:{key:'mtSyncV3ShiftsMigrated',owner:'app',persistence:'migration-marker',secret:false}
  });
  function safeJsonGet(storage,key,fallback,validate){
    try{const raw=storage?.getItem?.(key);if(raw===null||raw===undefined)return fallback;const value=JSON.parse(raw);return(!validate||validate(value))?value:fallback;}catch(_error){return fallback;}
  }
  // Blocked open requests cannot be cancelled. Close any late connection
  // and abort a delayed upgrade rather than reviving an abandoned init.
  root.mtOpenDatabase=function(name,version,upgrade,invalidate){
    return new Promise((resolve,reject)=>{
      const req=indexedDB.open(name,version);
      let settled=false;
      const timer=setTimeout(()=>fail(new Error('IDB_TIMEOUT')),8000);
      function fail(error){
        if(settled)return;
        settled=true;clearTimeout(timer);reject(error);
      }
      req.onblocked=()=>fail(new Error('IDB_BLOCKED'));
      req.onerror=()=>fail(req.error);
      req.onupgradeneeded=()=>{
        if(settled){req.transaction.abort();return;}
        upgrade(req.result);
      };
      req.onsuccess=()=>{
        const db=req.result;
        if(settled){db.close();return;}
        settled=true;clearTimeout(timer);
        db.onversionchange=()=>{db.close();invalidate?.(db);};
        db.onclose=()=>invalidate?.(db);
        resolve(db);
      };
    });
  };
  root.MTStorageRegistry=Object.freeze({entries,key:name=>entries[name]?.key||'',safeJsonGet});
})(typeof window!=='undefined'?window:globalThis);
