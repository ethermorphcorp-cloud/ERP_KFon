// Daily copy of the database spreadsheet into <ROOT_FOLDER_ID>/Backup, keeping the newest CONFIG.BACKUP_KEEP.

function backupRootId_() { return settingsMap_().ROOT_FOLDER_ID || CONFIG.DEFAULT_ROOT_FOLDER_ID; }

function backupSubfolder_(root) {
  var it = root.getFoldersByName('Backup');
  return it.hasNext() ? it.next() : root.createFolder('Backup');
}
function backupFolder_() { return backupSubfolder_(DriveApp.getFolderById(backupRootId_())); }

function backupFiles_(folder) {
  var out = [], it = folder.getFiles();
  while (it.hasNext()) {
    var f = it.next();
    if (f.getName().indexOf(BackupCalc.PREFIX) === 0 && !f.isTrashed()) out.push({ id: f.getId(), created: f.getDateCreated().getTime(), file: f });
  }
  return out;
}

/** Trigger / editor entry point (no token): owner only. */
function runBackup() {
  assertOwner_();
  return doBackup_();
}

function doBackup_() {
  try {
    var folder = backupFolder_(), copy;
    var lock = LockService.getScriptLock();
    if (!lock.tryLock(30000)) throw new Error('รอคิวบันทึกข้อมูลนานเกินไป');
    try {
      var id = PropertiesService.getScriptProperties().getProperty(CONFIG.PROPS.SPREADSHEET_ID) || CONFIG.SPREADSHEET_ID;
      copy = DriveApp.getFileById(id).makeCopy(BackupCalc.name(new Date()), folder);
    } finally {
      lock.releaseLock();
    }
    var files = backupFiles_(folder), byId = {};
    files.forEach(function (f) { byId[f.id] = f.file; });
    BackupCalc.toTrash(files, CONFIG.BACKUP_KEEP).forEach(function (fid) { byId[fid].setTrashed(true); });
    setBackupStatus_('OK');
    return { name: copy.getName(), url: copy.getUrl() };
  } catch (e) {
    setBackupStatus_(String(e && e.message || e));
    throw e;
  }
}

function setBackupStatus_(status) {
  withLock_(function () { setSettings_({ BACKUP_LAST_AT: nowBkk_(), BACKUP_LAST_STATUS: status }); });
  forgetBackupStatus_();
}

/* getBackupStatus reads Drive (folder, file list) and the trigger list, so it is cached for 10 minutes and dropped by
 * everything that changes it: a backup run, a new folder, auto-backup on/off. Failures (out.error) are never cached. */
function backupStatusKey_() { return 'BACKUP_STATUS_' + APP_VERSION; }
function forgetBackupStatus_() { try { CacheService.getScriptCache().remove(backupStatusKey_()); } catch (e) { /* cache down: next read goes to Drive */ } }

function assertSuper_(token) {
  var s = requireAuth_(token);
  Perm.assert(s.role === 'super', 'เฉพาะ Super admin');
  return s;
}

function backupNow(token) {
  assertSuper_(token);
  return doBackup_();
}

function backupTriggers_() { return ScriptApp.getProjectTriggers().filter(function (t) { return t.getHandlerFunction() === 'runBackup'; }); }

function getBackupStatus(token) {
  assertSuper_(token);
  var cache = CacheService.getScriptCache(), hit = cache.get(backupStatusKey_());
  if (hit) return JSON.parse(hit);
  var st = settingsMap_(), id = backupRootId_(), out = { rootFolderId: id, rootFolderName: '', rootFolderUrl: 'https://drive.google.com/drive/folders/' + id,
    enabled: backupTriggers_().length > 0, lastAt: st.BACKUP_LAST_AT || '', lastStatus: st.BACKUP_LAST_STATUS || '', copies: null, keep: CONFIG.BACKUP_KEEP };
  try {
    var root = DriveApp.getFolderById(id);
    out.rootFolderName = root.getName();
    var it = root.getFoldersByName('Backup');
    out.copies = it.hasNext() ? backupFiles_(it.next()).length : 0;
  } catch (e) { out.error = 'เปิดโฟลเดอร์นี้ไม่ได้ ตรวจสิทธิ์ของบัญชีที่รันสคริปต์'; }
  if (!out.error) { try { cache.put(backupStatusKey_(), JSON.stringify(out), 600); } catch (e) { /* not critical */ } }
  return out;
}

function saveBackupFolder(token, input) {
  assertSuper_(token);
  var id = BackupCalc.folderId(input);
  try { backupSubfolder_(DriveApp.getFolderById(id)); }
  catch (e) { throw new Error('เปิดโฟลเดอร์นี้ไม่ได้ ตรวจสิทธิ์ของบัญชีที่รันสคริปต์'); }
  withLock_(function () { setSettings_({ ROOT_FOLDER_ID: id }); });
  forgetBackupStatus_();
  return getBackupStatus(token);
}

function setBackupEnabled(token, on) {
  assertSuper_(token);
  backupTriggers_().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  if (on) ScriptApp.newTrigger('runBackup').timeBased().everyDays(1).atHour(2).inTimezone('Asia/Bangkok').create();
  forgetBackupStatus_();
  return { enabled: !!on };
}
