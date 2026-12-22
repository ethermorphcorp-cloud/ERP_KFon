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
  var defaults = { CO_NAME: '', CO_ADDRESS: '', CO_TAXID: '', CO_PHONE: '', CO_LOGO: '', FON_NAME: '', FON_ADDRESS: '', FON_TAXID: '', FON_PHONE: '', FON_LOGO: '',
    ROOT_FOLDER_ID: CONFIG.DEFAULT_ROOT_FOLDER_ID, BACKUP_LAST_AT: '', BACKUP_LAST_STATUS: '' };
  CONFIG.DOC_TYPES.forEach(function (t) { defaults['PREFIX_' + t] = t; });
  appendRows_('Settings', Object.keys(defaults).filter(function (k) { return !have[k]; })
    .map(function (k) { return { Key: k, Value: defaults[k] }; }));

  bumpGen_(CONFIG.CACHE.MASTER); bumpGen_(CONFIG.CACHE.SETTINGS);
  bumpDataVer_();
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

/* ---------- 3-month demo data (Task 17) ---------- */
var DEMO_TX_TABLES_ = ['PO', 'POLines', 'Lots', 'StockMoves', 'Adjustments', 'Sales', 'SaleLines', 'Commissions', 'Payments', 'Expenses', 'ExpenseLines', 'Transfers'];
/* filled only when still empty: the app also starts them with the same defaults the first time it is opened, and they are settings the user edits */
var DEMO_FILL_TABLES_ = ['Warehouses', 'ShippingRates'];
var DEMO_MASTER_TABLES_ = ['Categories', 'Brands', 'ProductGroups', 'Products', 'Vendors', 'Customers', 'Clinics', 'SaleGroups', 'SaleAgents',
  'CoPrices', 'FonCosts', 'FonPrices', 'CommissionRates'];
var DEMO_USERNAMES_ = ['co_admin', 'staff1', 'staff2', 'staff3'];

/**
 * Run from the editor on a COPY of the spreadsheet (or before go-live), after setupProject.
 * Loads 3 months of demo data (2026-09-01 … 2026-11-28) so every report and the Dashboard have rows.
 * New users get temporary passwords (see the log).
 * Also fills sample letterheads (บริษัท / คุณฝน, only the fields still empty) and adds one bill dated today:
 * company stock + คุณฝน stock + an "other" line, with discount and shipping, so SO + CS and both sides' profit can be checked.
 * When the sheet already has data, the 3 months are not loaded again (they would duplicate): only the letterheads and
 * today's bill are added (the bill once per day). Sheet headers are left as they are; columns added later sit at the end.
 */
function seedDemoData3m(seed) {
  assertOwner_();
  _rowsCache_ = {};
  var busy = DEMO_TX_TABLES_.concat(DEMO_MASTER_TABLES_).filter(function (n) { return getRows_(n).length; });
  var existing = getRows_('Users');
  if (!existing.some(function (u) { return u.Role === 'super'; })) throw new Error('รัน setupProject() ก่อน');
  if (busy.length) {
    var top = ['มีข้อมูลอยู่แล้ว (' + busy.length + ' ตาราง) · ไม่โหลดข้อมูล 3 เดือนซ้ำ · เพิ่มเฉพาะส่วนใหม่', seedLetterheads_(),
      seedTodayBill_(existing.filter(function (u) { return u.Role === 'super'; })[0])];
    bumpDataVer_();
    Logger.log(top.join('\n'));
    return top.join('\n');
  }

  var prefix = {};
  CONFIG.DOC_TYPES.forEach(function (t) { prefix[t] = prefix_(t); });
  var out = SeedGen.build({ seed: typeof seed === 'number' ? seed : 42, from: '2026-09-01', to: '2026-11-28', prefix: prefix });
  var errs = SeedGen.check(out.tables);
  if (errs.length) throw new Error('ข้อมูลตัวอย่างไม่ผ่านการตรวจ: ' + errs.slice(0, 5).join(' | '));
  var t = out.tables, log = [];

  // users: keep the existing ones (fon), add the rest with temporary passwords
  var userId = {}, byName = {}, byId = {};
  existing.forEach(function (u) { byName[u.Username.toLowerCase()] = u; byId[u.UserID] = u; });
  var newUsers = [];
  t.Users.forEach(function (u) {
    var have = byName[u.Username.toLowerCase()];
    if (have) { userId[u.UserID] = have.UserID; return; }
    if (byId[u.UserID]) throw new Error('UserID ' + u.UserID + ' ถูกใช้แล้วโดย ' + byId[u.UserID].Username);
    var pw = 'Demo-' + Utilities.getUuid().slice(0, 8), salt = Utilities.getUuid();
    u.PasswordHash = hashPassword_(pw, salt);
    u.PasswordSalt = salt;
    userId[u.UserID] = u.UserID;
    newUsers.push(u);
    log.push('ผู้ใช้ ' + u.Username + (u.Active ? '' : ' (ปิดใช้)') + ' รหัสผ่านชั่วคราว: ' + pw);
  });
  t.Commissions.forEach(function (c) { c.UserID = userId[c.UserID] || c.UserID; });

  // expense categories: match by name, add the missing ones
  var cats = getRows_('ExpenseCategories'), catByName = {}, catId = {}, maxCat = 0, newCats = [];
  cats.forEach(function (c) { catByName[c.Name] = c; maxCat = Math.max(maxCat, Number(String(c.ID).replace(/\D/g, '')) || 0); });
  t.ExpenseCategories.forEach(function (c) {
    if (catByName[c.Name]) { catId[c.ID] = catByName[c.Name].ID; return; }
    var id = 'EC-' + DocNo.pad(++maxCat, 2);
    catId[c.ID] = id;
    newCats.push({ ID: id, Name: c.Name, Active: true });
  });
  t.ExpenseLines.forEach(function (l) { l.CategoryID = catId[l.CategoryID] || l.CategoryID; });

  appendRows_('Users', newUsers);
  appendRows_('ExpenseCategories', newCats);
  DEMO_FILL_TABLES_.forEach(function (n) { if (getRows_(n).length) log.push(n + ': มีอยู่แล้ว ไม่เพิ่ม'); else { appendRows_(n, t[n]); log.push(n + ': +' + t[n].length); } });
  DEMO_MASTER_TABLES_.concat(DEMO_TX_TABLES_).forEach(function (n) { appendRows_(n, t[n]); log.push(n + ': +' + t[n].length); });

  // running numbers continue after the seeded documents
  var counters = getRows_('Counters'), have = {};
  counters.forEach(function (r) { have[r.Key] = r; });
  var changed = [], added = [];
  Object.keys(out.seq).forEach(function (k) {
    if (have[k]) { have[k].LastSeq = out.seq[k]; changed.push(have[k]); } else added.push({ Key: k, LastSeq: out.seq[k] });
  });
  writeRows_('Counters', changed);
  appendRows_('Counters', added);

  _rowsCache_ = {};
  bumpGen_(CONFIG.CACHE.MASTER); bumpGen_(CONFIG.CACHE.SETTINGS);
  log.push(seedLetterheads_());
  log.push(seedTodayBill_(existing.filter(function (u) { return u.Role === 'super'; })[0]));
  bumpDataVer_();
  Logger.log(log.join('\n'));
  return log.join('\n');
}

var DEMO_LETTERHEADS_ = {
  CO_NAME: 'บริษัท ตัวอย่าง เฮลท์แคร์ จำกัด', CO_ADDRESS: '88/8 อาคารตัวอย่าง ชั้น 5 ถ.รัชดาภิเษก แขวงดินแดง เขตดินแดง กรุงเทพฯ 10400', CO_TAXID: '0105569000123', CO_PHONE: '02-000-1234',
  FON_NAME: 'ร้านคุณฝน บิวตี้ช็อป', FON_ADDRESS: '99/1 ถ.นิมมานเหมินท์ ต.สุเทพ อ.เมือง จ.เชียงใหม่ 50200', FON_TAXID: '3500100000001', FON_PHONE: '089-000-5678'
};
/** Sample letterheads for both sides; a field that already has a value is left alone. */
function seedLetterheads_() {
  var cur = settingsMap_(), out = {};
  Object.keys(DEMO_LETTERHEADS_).forEach(function (k) { if (!String(cur[k] || '').trim()) out[k] = DEMO_LETTERHEADS_[k]; });
  if (!Object.keys(out).length) return 'หัวกระดาษ: มีข้อมูลอยู่แล้ว ไม่เปลี่ยน';
  setSettings_(out);
  bumpGen_(CONFIG.CACHE.SETTINGS);
  return 'หัวกระดาษตัวอย่าง: ' + Object.keys(out).join(', ');
}

var SEED_TODAY_MARK_ = 'ตัวอย่างบิลผสม (บริษัท → คุณฝน → ลูกค้า)';
/** Today's sample bill (Sale ต้น → คุณมาลี): 2 company products, 2 คุณฝน products and one service line,
 *  discount 100, shipping 60 (collected from the Sale). Made with createSale, so it also creates the CS and the commission. */
function seedTodayBill_(superUser) {
  if (!superUser) return 'บิลวันนี้: ข้าม (ไม่พบ Super admin)';
  var day = todayBkk_();
  var had = getRows_('Sales').filter(function (h) { return h.Type === 'SO' && h.Date === day && h.Status !== 'CANCELLED' && String(h.Note).indexOf(SEED_TODAY_MARK_) > -1; })[0];
  if (had) return 'บิลวันนี้: มีแล้ว ' + had.DocNo + ' (ไม่สร้างซ้ำ)';
  var token = 'seed-' + Utilities.getUuid(), s = sessionUser_(superUser);
  s.exp = Date.now() + 10 * 60000;
  CacheService.getScriptCache().put(CONFIG.CACHE.SESSION_PREFIX + token, JSON.stringify(s), 600);
  var line = function (sku, unit, qty) { return { kind: 'product', SKU: sku, Unit: unit, Qty: qty, DeliveryDate: day, Note: '', ClinicBorrow: false, ClinicID: '' }; };
  try {
    var r = createSale(token, { Type: 'SO', Date: day, AgentID: 'AG-002', CustomerID: 'CUS-0001', Discount: 100, ShippingFee: '60', PayMethod: 'TRANSFER', PayNote: '', Paid: true,
      Note: 'ส่ง Kerry · ' + SEED_TODAY_MARK_,
      lines: [line('BX-001', 'box', 2), line('BY-002', 'bottle', 3), line('BZ-015', 'box', 1), line('BW-016', 'bottle', 2),
        { kind: 'other', Description: 'ค่าบริการแพ็กของขวัญ', Qty: 1, UnitPrice: 150, UnitCost: 50, DeliveryDate: day }] });
    return 'บิลวันนี้ (' + day + '): ' + r.DocNo + (r.LinkedDoc ? ' + ' + r.LinkedDoc : '');
  } catch (e) {
    return 'บิลวันนี้: สร้างไม่สำเร็จ · ' + e.message;
  } finally {
    CacheService.getScriptCache().remove(CONFIG.CACHE.SESSION_PREFIX + token);
  }
}

/**
 * Run from the editor before go-live. Takes a backup copy first (stops if the copy fails), then empties every
 * transaction sheet and the demo master data, removes the demo users and resets the running numbers.
 * Kept: Settings, expense categories and users other than the demo ones (fon).
 */
function clearDemoData() {
  assertOwner_();
  var backup = runBackup();
  _rowsCache_ = {};
  var log = ['สำรองก่อนล้าง: ' + backup.name];
  DEMO_TX_TABLES_.concat(DEMO_MASTER_TABLES_, ['Counters']).forEach(function (n) {
    var sh = getSheet_(n), last = sh.getLastRow();
    if (last >= 2) { sh.getRange(2, 1, last - 1, SCHEMA[n].length).clearContent(); log.push(n + ': −' + (last - 1)); }
  });
  _rowsCache_ = {};
  var gone = deleteWhere_('Users', function (u) { return DEMO_USERNAMES_.indexOf(String(u.Username).toLowerCase()) > -1; });
  if (gone) log.push('Users: −' + gone);
  _rowsCache_ = {};
  bumpGen_(CONFIG.CACHE.MASTER); bumpGen_(CONFIG.CACHE.SETTINGS);
  bumpDataVer_();
  Logger.log(log.join('\n'));
  return log.join('\n');
}
