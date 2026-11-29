/**
 * Run once from the Apps Script editor.
 * Creates every sheet in SCHEMA inside the spreadsheet CONFIG.SPREADSHEET_ID, stores that ID in
 * Script Properties, creates the super user `fon` and seeds expense categories and settings.
 * The editor cannot pass arguments: with no password, a temporary one is generated and written
 * to the execution log, and `fon` must change it at first login.
 */
function setupProject(password) {
  assertOwner_();
  var ss = SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID);
  PropertiesService.getScriptProperties().setProperty(CONFIG.PROPS.SPREADSHEET_ID, ss.getId());
  _ss_ = ss; _sheets_ = {}; _rowsCache_ = {};
  Object.keys(SCHEMA).forEach(function (name) { ensureSheet_(ss, name); });

  // Drop the spreadsheet's default empty sheet.
  ss.getSheets().forEach(function (sh) {
    if (!SCHEMA[sh.getName()] && sh.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(sh);
  });

  var log = ['ตั้งค่าเสร็จ: ' + ss.getName()];
  if (!getRows_('Users').length) {   // first run only: never adds a second super user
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

/**
 * Run once from the editor, after setupProject, to load a small demo data set for the acceptance walkthrough.
 * Skips any table that already has rows. Remove from use after acceptance.
 */
function seedDemoData() {
  assertOwner_();
  _rowsCache_ = {};
  var log = [];
  var seed = function (table, rows) {
    if (getRows_(table).length) { log.push(table + ': มีข้อมูลแล้ว ข้าม'); return; }
    appendRows_(table, rows);
    log.push(table + ': +' + rows.length);
  };
  var t = function (a) { return { T1: a[0], T3: a[1], T5: a[2], T10: a[3], T15: a[4], T20: a[5] }; };
  var assign = function (o, p) { Object.keys(p).forEach(function (k) { o[k] = p[k]; }); return o; };
  seed('Categories', [{ ID: 'CAT-01', Name: 'เวชสำอาง', Active: true }, { ID: 'CAT-02', Name: 'สกินแคร์', Active: true }]);
  seed('Brands', [{ ID: 'BR-01', Name: 'Brand X', Active: true }, { ID: 'BR-02', Name: 'Brand Y', Active: true }, { ID: 'BR-03', Name: 'Brand Z', Active: true }]);
  seed('ProductGroups', [{ ID: 'PG-01', Name: 'Product group A', Active: true }, { ID: 'PG-02', Name: 'Product group C', Active: true }]);
  seed('Products', [
    { SKU: 'BX-001', Name: 'Brand X รุ่น 1', CategoryID: 'CAT-01', BrandID: 'BR-01', GroupID: 'PG-01', BottlesPerBox: 8, StockOwner: 'CO', Active: true },
    { SKU: 'BZ-014', Name: 'Brand Z รุ่น Lite', CategoryID: 'CAT-01', BrandID: 'BR-03', GroupID: 'PG-01', BottlesPerBox: 8, StockOwner: 'CO', Active: true },
    { SKU: 'BY-203', Name: 'Brand Y เซรั่ม S', CategoryID: 'CAT-02', BrandID: 'BR-02', GroupID: 'PG-02', BottlesPerBox: 10, StockOwner: 'FON', Active: true }]);
  seed('Vendors', [{ VendorID: 'VEN-001', Name: 'ผู้ขายตัวอย่าง', Phone: '02-000-0000', Active: true }]);
  seed('Clinics', [{ ClinicID: 'CL-001', Name: 'คลินิกสวยใส', Active: true }]);
  seed('SaleGroups', [{ GroupID: 'SG-01', Name: 'Sale group 1' }]);
  seed('SaleAgents', [{ AgentID: 'AG-001', Name: 'Sale 2', GroupID: 'SG-01', Active: true }]);
  seed('Customers', [{ CustomerID: 'CUS-0001', Type: 'ปลีก', Name: 'คุณมาลี', DocName: 'คุณมาลี ใจดี', Address: '', TaxID: '', Phone: '081-000-0000', SaleGroupID: 'SG-01', AgentID: 'AG-001', Active: true }]);
  seed('CoPrices', [
    assign({ SKU: 'BX-001', Unit: 'box', StdCost: 1100, KFon: 1400 }, { R1: 2000, R3: 1950, R5: 1900, R10: null, R15: null, R20: null }),
    assign({ SKU: 'BZ-014', Unit: 'box', StdCost: 1050, KFon: 1350 }, { R1: 1950, R3: 1900, R5: 1850, R10: null, R15: null, R20: null })]);
  seed('FonPrices', [
    assign({ Scope: 'G:SG-01', SKU: 'BX-001', Unit: 'box' }, t([1800, 1700, 1650, null, null, null])),
    assign({ Scope: 'G:SG-01', SKU: 'BZ-014', Unit: 'box' }, t([1750, 1650, 1590, null, null, null])),
    assign({ Scope: 'G:SG-01', SKU: 'BY-203', Unit: 'bottle' }, t([450, 420, null, null, null, null]))]);
  seed('CommissionRates', [assign({ GroupID: 'PG-01', Unit: 'box' }, t([20, 22, 24, null, null, null])), assign({ GroupID: 'PG-02', Unit: 'bottle' }, t([2, 2.5, null, null, null, null]))]);
  invalidateMaster_();
  Logger.log(log.join('\n'));
  return log.join('\n');
}
