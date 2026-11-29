/**
 * Run once from the Apps Script editor.
 * Creates every sheet in SCHEMA inside the spreadsheet CONFIG.SPREADSHEET_ID, stores that ID in
 * Script Properties, creates the super user `fon` and seeds expense categories and settings.
 * The editor cannot pass arguments: with no password, a temporary one is generated and written
 * to the execution log, and `fon` must change it at first login.
 */
function setupProject(password) {
  var ss = SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID);
  PropertiesService.getScriptProperties().setProperty(CONFIG.PROPS.SPREADSHEET_ID, ss.getId());
  _ss_ = ss; _sheets_ = {}; _rowsCache_ = {};
  Object.keys(SCHEMA).forEach(function (name) { ensureSheet_(ss, name); });

  // Drop the spreadsheet's default empty sheet.
  ss.getSheets().forEach(function (sh) {
    if (!SCHEMA[sh.getName()] && sh.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(sh);
  });

  var log = ['ตั้งค่าเสร็จ: ' + ss.getName()];
  if (!getRows_('Users').some(function (u) { return u.Username === 'fon'; })) {
    var temp = !password;
    var pw = password || ('Fon-' + Utilities.getUuid().slice(0, 8));
    var salt = Utilities.getUuid();
    appendRows_('Users', [{ UserID: 'U-001', Name: 'คุณฝน', Username: 'fon', PasswordHash: hashPassword_(pw, salt),
      PasswordSalt: salt, Role: 'super', CompanyAccess: true, MustChangePwd: temp, FailCount: 0, LockedUntil: 0, Active: true }]);
    log.push('สร้างผู้ใช้ fon แล้ว' + (temp ? ' รหัสผ่านชั่วคราว: ' + pw + ' (ต้องเปลี่ยนเมื่อเข้าครั้งแรก)' : ''));
  }

  if (!getRows_('ExpenseCategories').length) {
    appendRows_('ExpenseCategories', ['โฆษณา', 'ค่าส่ง', 'ค่าคอม', 'บรรจุภัณฑ์', 'อื่นๆ'].map(function (n, i) {
      return { ID: 'EC-0' + (i + 1), Name: n, Active: true };
    }));
  }

  var have = {};
  getRows_('Settings').forEach(function (r) { have[r.Key] = true; });
  var defaults = { CO_NAME: '', CO_ADDRESS: '', CO_TAXID: '', CO_PHONE: '', CO_LOGO: '',
    ROOT_FOLDER_ID: CONFIG.DEFAULT_ROOT_FOLDER_ID, BACKUP_LAST_AT: '', BACKUP_LAST_STATUS: '' };
  CONFIG.DOC_TYPES.forEach(function (t) { defaults['PREFIX_' + t] = t; });
  appendRows_('Settings', Object.keys(defaults).filter(function (k) { return !have[k]; })
    .map(function (k) { return { Key: k, Value: defaults[k] }; }));

  CacheService.getScriptCache().removeAll([CONFIG.CACHE.MASTER, CONFIG.CACHE.SETTINGS]);
  Logger.log(log.join('\n'));
  return log.join('\n');
}
