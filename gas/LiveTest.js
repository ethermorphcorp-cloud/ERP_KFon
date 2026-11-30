/**
 * End-to-end test on the real server, run from the Apps Script editor: select runLiveTest → Run.
 *
 * It never touches the live data or live users:
 *   - copies the live spreadsheet to "ERP TEST <time>" in Drive and points this one execution at the copy;
 *   - swaps CacheService / PropertiesService for in-memory versions for this execution only, so live caches,
 *     live sessions and the SPREADSHEET_ID property stay as they are;
 *   - test users get random passwords that are never shown; their sessions exist only inside this run.
 * It then creates test users (every role), Sale groups / agents, products, tiers and prices, receives POs, and runs
 * SO / CO bills with many conditions per bill, payments, delivery, cancel, expenses, stock adjust, reports and
 * permission checks, calling the same server functions the screens call. Results go to the sheet "TestReport"
 * in the copy and to the execution log. The copy is kept for inspection; delete it from Drive when done.
 */
function runLiveTest() {
  assertOwner_();
  var liveId = PropertiesService.getScriptProperties().getProperty(CONFIG.PROPS.SPREADSHEET_ID) || CONFIG.SPREADSHEET_ID;
  var stamp = Utilities.formatDate(new Date(), CONFIG.TZ, 'yyyy-MM-dd HH:mm');
  var t0 = Date.now();
  var copy = DriveApp.getFileById(liveId).makeCopy('ERP TEST ' + stamp);
  ltIsolate_(copy.getId());
  _ss_ = SpreadsheetApp.openById(copy.getId()); _sheets_ = {}; _rowsCache_ = {};
  if (_ss_.getId() === liveId) throw new Error('หยุด: ไม่ได้ชี้ไปที่สำเนา');
  var R = ltRun_();
  ltWriteReport_(R, stamp);
  var pass = R.filter(function (r) { return r.ok; }).length;
  Logger.log('สำเนา: ' + _ss_.getUrl());
  Logger.log('ใช้เวลา ' + Math.round((Date.now() - t0) / 1000) + ' วินาที');
  Logger.log('ผล: ผ่าน ' + pass + ' / ' + R.length + ' · ไม่ผ่าน ' + (R.length - pass));
  R.filter(function (r) { return !r.ok; }).forEach(function (r) { Logger.log('✗ [' + r.area + '] ' + r.who + ' · ' + r.name + ' → ' + r.detail); });
}

/** In-memory CacheService / PropertiesService for this execution (global swap, verified). */
function ltIsolate_(copyId) {
  var mem = {}, props = {};
  props[CONFIG.PROPS.SPREADSHEET_ID] = copyId;
  var cache = {
    get: function (k) { return Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null; },
    getAll: function (ks) { var o = {}; ks.forEach(function (k) { if (k in mem) o[k] = mem[k]; }); return o; },
    put: function (k, v) { mem[k] = String(v); }, putAll: function (o) { Object.keys(o).forEach(function (k) { mem[k] = String(o[k]); }); },
    remove: function (k) { delete mem[k]; }, removeAll: function (ks) { ks.forEach(function (k) { delete mem[k]; }); }
  };
  var store = {
    getProperty: function (k) { return Object.prototype.hasOwnProperty.call(props, k) ? props[k] : null; },
    setProperty: function (k, v) { props[k] = String(v); return store; }, deleteProperty: function (k) { delete props[k]; return store; },
    getProperties: function () { var o = {}; Object.keys(props).forEach(function (k) { o[k] = props[k]; }); return o; },
    setProperties: function (o) { Object.keys(o).forEach(function (k) { props[k] = String(o[k]); }); return store; },
    getKeys: function () { return Object.keys(props); }
  };
  var g = (function () { return this; })() || globalThis;
  g.CacheService = { getScriptCache: function () { return cache; }, getUserCache: function () { return cache; } };
  g.PropertiesService = { getScriptProperties: function () { return store; } };
  if (CacheService.getScriptCache() !== cache || PropertiesService.getScriptProperties().getProperty(CONFIG.PROPS.SPREADSHEET_ID) !== copyId) {
    throw new Error('หยุด: แยก cache / properties ของการทดสอบไม่สำเร็จ (ไม่ได้แตะข้อมูลจริง)');
  }
}

function ltWriteReport_(R, stamp) {
  var sh = _ss_.getSheetByName('TestReport') || _ss_.insertSheet('TestReport', 0);
  sh.clear();
  var rows = [['#', 'ส่วน', 'ผู้ใช้', 'กรณีทดสอบ', 'ผล', 'รายละเอียด']].concat(R.map(function (r, i) { return [i + 1, r.area, r.who, r.name, r.ok ? 'ผ่าน' : 'ไม่ผ่าน', r.detail]; }));
  sh.getRange(1, 1, rows.length, 6).setValues(rows);
  sh.getRange(1, 1, 1, 6).setFontWeight('bold');
  sh.setFrozenRows(1);
  R.forEach(function (r, i) { if (!r.ok) sh.getRange(i + 2, 1, 1, 6).setBackground('#fde2e1'); });
  sh.getRange(rows.length + 2, 1).setValue('ทดสอบเมื่อ ' + stamp + ' · ผ่าน ' + R.filter(function (r) { return r.ok; }).length + ' / ' + R.length);
}

/** All scenarios. Returns [{area, who, name, ok, detail}]. Works on whatever getRows_ points at (the copy, or a local mock). */
function ltRun_() {
  var R = [], t0 = Date.now(), today = todayBkk_(), tag = 'lt' + String(Date.now()).slice(-5);
  var tomorrow = Utilities.formatDate(new Date(Date.now() + 86400000), CONFIG.TZ, 'yyyy-MM-dd');
  var r2 = function (n) { return Math.round(n * 100) / 100; };
  var fail = function (m) { throw new Error(m); };
  var eq = function (got, want, what) { if (JSON.stringify(got) !== JSON.stringify(want)) fail(what + ': ได้ ' + JSON.stringify(got) + ' ควรเป็น ' + JSON.stringify(want)); };
  var late = function (area, who, name) { if (Date.now() - t0 < 300000) return false; R.push({ area: area, who: who, name: name, ok: false, detail: 'ข้าม: ใกล้ครบ 6 นาทีที่ Apps Script ให้รันต่อครั้ง' }); return true; };
  var ok = function (area, who, name, fn) {
    if (late(area, who, name)) return false;
    try { var d = fn(); R.push({ area: area, who: who, name: name, ok: true, detail: d === undefined ? '' : String(d) }); return true; }
    catch (e) { R.push({ area: area, who: who, name: name, ok: false, detail: String(e && e.message || e) }); return false; }
  };
  var no = function (area, who, name, fn, re) {   // must be refused
    if (late(area, who, name)) return;
    try { fn(); R.push({ area: area, who: who, name: name, ok: false, detail: 'ระบบยอมให้ทำ (ควรถูกปฏิเสธ)' }); }
    catch (e) { var m = String(e && e.message || e); R.push({ area: area, who: who, name: name, ok: !re || re.test(m), detail: 'ปฏิเสธ: ' + m }); }
  };
  var noCost = function (o) { var hit = []; (function walk(v, p) { if (Array.isArray(v)) v.forEach(function (x, i) { walk(x, p + '[' + i + ']'); }); else if (v && typeof v === 'object') Object.keys(v).forEach(function (k) { if (Perm.COST_KEYS.indexOf(k) > -1) hit.push(p + '.' + k); walk(v[k], p + '.' + k); }); })(o, ''); if (hit.length) fail('เห็นข้อมูลต้นทุน: ' + hit.slice(0, 3).join(', ')); };
  var pw = function () { return Utilities.getUuid().replace(/-/g, '').slice(0, 16) + 'aA1'; };
  var session = function (u) { var t = 'lt-' + Utilities.getUuid(), s = sessionUser_(u); s.exp = Date.now() + 3600000; CacheService.getScriptCache().put(CONFIG.CACHE.SESSION_PREFIX + t, JSON.stringify(s)); return t; };
  var userRow = function (username) { return getRows_('Users').filter(function (u) { return u.Username === username; })[0]; };
  var bottlesOf = function (ent, sku) { return getRows_('Lots').filter(function (l) { return l.Entity === ent && l.SKU === sku; }).reduce(function (a, l) { return a + (Number(l.BottlesLeft) || 0); }, 0); };
  var salesCount = function () { return getRows_('Sales').length; };
  var lineP = function (sku, unit, qty, x) { var l = { kind: 'product', SKU: sku, Unit: unit, Qty: qty, DeliveryDate: today, Note: '', ClinicBorrow: false, ClinicID: '' }; Object.keys(x || {}).forEach(function (k) { l[k] = x[k]; }); return l; };
  var bill = function (x) { var o = { Type: 'SO', Date: today, Discount: 0, ShippingFee: '', PayMethod: 'TRANSFER', PayNote: '', Paid: false, Note: '', AgentID: '', lines: [] }; Object.keys(x).forEach(function (k) { o[k] = x[k]; }); return o; };
  var sale = function (tok, no_) { return getSale(tok, no_); };
  var T = {};   // tokens
  var W = 'ทั้งหมด';

  /* ---------- 0. bootstrap: a test super admin inside the copy ---------- */
  var rootPw = pw(), salt = Utilities.getUuid(), maxId = 0;
  getRows_('Users').forEach(function (x) { maxId = Math.max(maxId, Number(String(x.UserID).replace(/\D/g, '')) || 0); });
  withLock_(function () { appendRows_('Users', [{ UserID: 'U-' + ('00' + (maxId + 1)).slice(-3), Name: 'TEST Root', Username: tag + '.root', PasswordHash: hashPassword_(rootPw, salt), PasswordSalt: salt, Role: 'super', CompanyAccess: true, MustChangePwd: false, FailCount: 0, LockedUntil: 0, Active: true }]); });
  T.root = session(userRow(tag + '.root'));

  /* ---------- 1. users (every role) ---------- */
  var U = { company: [tag + '.company', 'company', false, true], staffCo: [tag + '.staff.co', 'staff', true, true], staff: [tag + '.staff', 'staff', false, true], super2: [tag + '.super2', 'super', true, true], off: [tag + '.off', 'staff', true, false] };
  var pws = {};
  Object.keys(U).forEach(function (k) {
    var u = U[k]; pws[k] = pw();
    ok('ตั้งค่า', 'Super', 'สร้างผู้ใช้ ' + u[1] + (u[1] === 'staff' ? (u[2] ? ' (เปิดบริษัท)' : ' (ปิดบริษัท)') : '') + (u[3] ? '' : ' · ระงับ'), function () {
      saveUser(T.root, { Name: 'TEST ' + k, Username: u[0], Role: u[1], CompanyAccess: u[2], Active: u[3] }, pws[k]);
      var row = userRow(u[0]); if (!row) fail('ไม่พบผู้ใช้ในชีต'); eq([row.Role, !!row.CompanyAccess, !!row.Active], [u[1], u[2], u[3]], 'สิทธิ์ที่บันทึก');
      return row.UserID;
    });
  });
  T.company = session(userRow(U.company[0])); T.staffCo = session(userRow(U.staffCo[0])); T.staff = session(userRow(U.staff[0])); T.super2 = session(userRow(U.super2[0]));
  no('ตั้งค่า', 'Super', 'ชื่อผู้ใช้ซ้ำ', function () { saveUser(T.root, { Name: 'x', Username: U.staff[0], Role: 'staff' }, pw()); }, /มีอยู่แล้ว/);
  no('ตั้งค่า', 'Super', 'รหัสผ่านสั้นกว่า 8 ตัว', function () { saveUser(T.root, { Name: 'x', Username: tag + '.short', Role: 'staff' }, '1234'); }, /8/);
  no('ตั้งค่า', 'Super', 'ลดสิทธิ์ตัวเอง', function () { var me = userRow(tag + '.root'); saveUser(T.root, { UserID: me.UserID, Name: me.Name, Username: me.Username, Role: 'staff', Active: true }); }, /ตัวเอง/);
  no('ตั้งค่า', 'Company admin', 'สร้างผู้ใช้', function () { saveUser(T.company, { Name: 'x', Username: tag + '.x', Role: 'staff' }, pw()); }, /PERM/);
  ok('ตั้งค่า', 'Staff (ปิดบริษัท)', 'เข้าสู่ระบบด้วยรหัสผ่านที่ตั้ง', function () { var r = login(U.staff[0], pws.staff, false); if (!r.ok) fail(r.message); logout(r.token); });
  ok('ตั้งค่า', 'Staff (ระงับ)', 'บัญชีที่ระงับเข้าระบบไม่ได้', function () { var r = login(U.off[0], pws.off, false); if (r.ok) fail('เข้าระบบได้'); return r.message; });
  ok('ตั้งค่า', 'Staff (ปิดบริษัท)', 'รหัสผ่านผิดถูกปฏิเสธ', function () { var r = login(U.staff[0], 'wrong-password', false); if (r.ok) fail('เข้าระบบได้'); return r.message; });

  /* ---------- 2. master data ---------- */
  var M = {};
  var mk = function (who, tok, table, rec, key) { var out = null; ok('ตั้งค่า', who, 'เพิ่ม ' + table + ' · ' + (rec.Name || rec.SKU), function () { out = saveMaster(tok, table, rec); return out[key] || out.SKU; }); return out || {}; };
  M.ga = mk('Super', T.root, 'ProductGroups', { Name: 'TEST Group A (ขั้นเอง)' }, 'ID').ID;
  M.gb = mk('Super', T.root, 'ProductGroups', { Name: 'TEST Group B (ขั้นปกติ)' }, 'ID').ID;
  M.ven = mk('Super', T.root, 'Vendors', { Name: 'TEST Vendor', Phone: '020000000' }, 'VendorID').VendorID;
  M.clinic = mk('Super', T.root, 'Clinics', { Name: 'TEST Clinic' }, 'ClinicID').ClinicID;
  M.sg1 = mk('Super', T.root, 'SaleGroups', { Name: 'TEST Sale group 1' }, 'GroupID').GroupID;
  M.sg2 = mk('Super', T.root, 'SaleGroups', { Name: 'TEST Sale group 2' }, 'GroupID').GroupID;
  M.a1 = mk('Super', T.root, 'SaleAgents', { Name: 'TEST Sale A1', GroupID: M.sg1 }, 'AgentID').AgentID;
  M.a2 = mk('Super', T.root, 'SaleAgents', { Name: 'TEST Sale A2 (ราคาเฉพาะ)', GroupID: M.sg1 }, 'AgentID').AgentID;
  M.a3 = mk('Super', T.root, 'SaleAgents', { Name: 'TEST Sale A3 (กลุ่ม 2)', GroupID: M.sg2 }, 'AgentID').AgentID;
  M.ec1 = mk('Super', T.root, 'ExpenseCategories', { Name: 'TEST ค่าขนส่ง' }, 'ID').ID;
  M.ec2 = mk('Staff (ปิดบริษัท)', T.staff, 'ExpenseCategories', { Name: 'TEST ค่าโฆษณา' }, 'ID').ID;
  M.c1 = mk('Staff (ปิดบริษัท)', T.staff, 'Customers', { Name: 'TEST ลูกค้า Sale', Type: 'Sale', Phone: '0811111111', AgentID: M.a1 }, 'CustomerID').CustomerID;
  M.c2 = mk('Super', T.root, 'Customers', { Name: 'TEST ลูกค้า ตัวแทน', Type: 'ตัวแทน', Phone: '0822222222', AgentID: M.a2 }, 'CustomerID').CustomerID;
  M.c3 = mk('Company admin', T.company, 'Customers', { Name: 'TEST ลูกค้า บริษัท', Type: 'ปลีก', Phone: '0833333333', DocName: 'บริษัท ทดสอบ จำกัด', TaxID: '0105500000000', Address: 'กรุงเทพฯ' }, 'CustomerID').CustomerID;
  ok('ตั้งค่า', 'Super', 'ลูกค้าที่เลือก Sale ได้ Sale group ตาม Sale', function () { var c = getRows_('Customers').filter(function (x) { return x.CustomerID === M.c1; })[0]; eq(c.SaleGroupID, M.sg1, 'SaleGroupID'); });
  no('ตั้งค่า', 'Staff (เปิดบริษัท)', 'เพิ่ม Product group', function () { saveMaster(T.staffCo, 'ProductGroups', { Name: 'x' }); }, /PERM/);
  no('ตั้งค่า', 'Company admin', 'เพิ่ม Sale agent', function () { saveMaster(T.company, 'SaleAgents', { Name: 'x', GroupID: M.sg1 }); }, /PERM/);
  var P = { c1: tag.toUpperCase() + '-C1', c2: tag.toUpperCase() + '-C2', f1: tag.toUpperCase() + '-F1', f2: tag.toUpperCase() + '-F2', c3: tag.toUpperCase() + '-C3' };
  var prod = function (who, tok, sku, name, g, owner, per) { ok('ตั้งค่า', who, 'เพิ่มสินค้า ' + sku + ' (สต๊อก' + owner + ', ' + per + ' ขวด/กล่อง)', function () { saveMaster(tok, 'Products', { _isNew: true, SKU: sku, Name: name, GroupID: g, StockOwner: owner, BottlesPerBox: per, Active: true }); }); };
  prod('Super', T.root, P.c1, 'TEST สินค้าบริษัท 1', M.ga, 'CO', 10);
  prod('Super', T.root, P.c2, 'TEST สินค้าบริษัท 2', M.gb, 'CO', 12);
  prod('Super', T.root, P.f1, 'TEST สินค้าคุณฝน 1', M.ga, 'FON', 6);
  prod('Super', T.root, P.f2, 'TEST สินค้าคุณฝน 2', M.gb, 'FON', 4);
  prod('Company admin', T.company, P.c3, 'TEST สินค้าบริษัท 3 (ไม่มีราคา)', M.gb, 'CO', 10);
  no('ตั้งค่า', 'Company admin', 'เพิ่มสินค้าสต๊อกคุณฝน', function () { saveMaster(T.company, 'Products', { _isNew: true, SKU: tag.toUpperCase() + '-X', Name: 'x', GroupID: M.gb, StockOwner: 'FON', BottlesPerBox: 1 }); }, /PERM/);
  no('ตั้งค่า', 'Super', 'SKU ซ้ำ', function () { saveMaster(T.root, 'Products', { _isNew: true, SKU: P.c1, Name: 'x', GroupID: M.ga, StockOwner: 'CO', BottlesPerBox: 10 }); }, /มีอยู่แล้ว/);

  /* ---------- 3. tiers and prices ---------- */
  ok('ราคา', 'Super', 'ตั้งขั้นบันได Group A = 1, 2, 6, 11', function () { savePriceTiers(T.root, [{ GroupID: M.ga, mins: [1, 2, 6, 11] }]); eq(loadTiers_()[M.ga], [1, 2, 6, 11], 'ขั้นที่บันทึก'); });
  no('ราคา', 'Super', 'ขั้นบันไดไม่เรียง (1, 5, 3)', function () { savePriceTiers(T.root, [{ GroupID: M.gb, mins: [1, 5, 3] }]); }, /มากกว่าขั้นก่อนหน้า/);
  no('ราคา', 'Company admin', 'ตั้งขั้นบันได', function () { savePriceTiers(T.company, [{ GroupID: M.gb, mins: [1, 2] }]); }, /PERM/);
  ok('ราคา', 'Company admin', 'ตั้งราคาทุน / ขายคุณฝน / ขายปลีกบริษัท', function () {
    saveCoPrices(T.company, [
      { SKU: P.c1, Unit: 'box', StdCost: 800, KFon: 1000, retail: [1500, 1450, 1400, 1350] }, { SKU: P.c1, Unit: 'bottle', StdCost: 80, KFon: 100, retail: [160, 155, 150, 145] },
      { SKU: P.c2, Unit: 'box', StdCost: 900, KFon: 1100, retail: [1800, 1750, 1700, 1650, 1600, 1550] }, { SKU: P.c2, Unit: 'bottle', StdCost: 75, KFon: 95, retail: [170, 165, 160, 155, 150, 145] }]);
  });
  no('ราคา', 'Staff (เปิดบริษัท)', 'ตั้งราคาบริษัท', function () { saveCoPrices(T.staffCo, [{ SKU: P.c1, Unit: 'box', StdCost: 1 }]); }, /PERM/);
  var G1 = [[P.c1, 'box', [1300, 1250, 1200, 1150]], [P.c1, 'bottle', [140, 135, 130, 125]], [P.f1, 'box', [900, 880, 860, 840]], [P.f1, 'bottle', [160, 155, 150, 145]],
    [P.c2, 'box', [1500, 1480, 1460, 1440, 1420, 1400]], [P.c2, 'bottle', [150, 148, 146, 144, 142, 140]], [P.f2, 'box', [600, 590, 580, 570, 560, 550]], [P.f2, 'bottle', [160, 158, 156, 154, 152, 150]]];
  ok('ราคา', 'Super', 'ตั้งราคาคุณฝน Sale group 1 (กล่อง + ขวด)', function () {
    ['box', 'bottle'].forEach(function (u) { saveFonPrices(T.root, { scope: 'G:' + M.sg1, unit: u, rows: G1.filter(function (x) { return x[1] === u; }).map(function (x) { return { SKU: x[0], cells: x[2] }; }) }); });
  });
  ok('ราคา', 'Super', 'ราคาเฉพาะ Sale A2: สินค้าบริษัท 1 กล่อง ขั้น 1 = 1,280', function () { saveFonPrices(T.root, { scope: 'A:' + M.a2, unit: 'box', rows: [{ SKU: P.c1, cells: [1280] }] }); });
  ok('ราคา', 'Super', 'ราคา Sale group 2: มีแค่สินค้าคุณฝน 1 กล่อง', function () { saveFonPrices(T.root, { scope: 'G:' + M.sg2, unit: 'box', rows: [{ SKU: P.f1, cells: [950] }] }); });
  no('ราคา', 'Company admin', 'ตั้งราคาคุณฝน', function () { saveFonPrices(T.company, { scope: 'G:' + M.sg1, unit: 'box', rows: [] }); }, /PERM/);
  no('ราคา', 'Super', 'ราคาติดลบ', function () { saveFonPrices(T.root, { scope: 'G:' + M.sg1, unit: 'box', rows: [{ SKU: P.c1, cells: [-1] }] }); }, /ไม่ติดลบ/);
  ok('ราคา', 'Super', 'ตั้งค่าคอมแอดมิน', function () {
    saveCommissionRates(T.root, 'box', [{ GroupID: M.ga, cells: [20, 22, 24, 26] }]);
    saveCommissionRates(T.root, 'bottle', [{ GroupID: M.ga, cells: [2, 2, 2, 2] }, { GroupID: M.gb, cells: [1, 1.5, 2, 2.5, 3, 3.5] }]);
  });
  no('ราคา', 'Company admin', 'ตั้งค่าคอม', function () { saveCommissionRates(T.company, 'box', []); }, /PERM/);

  /* ---------- 4. purchase orders → stock ---------- */
  var PO = {};
  ok('PO', 'Company admin', 'สร้าง PO บริษัท 3 รายการ (กล่อง + ขวด)', function () {
    PO.co = savePO(T.company, { Entity: 'CO', VendorID: M.ven, Date: today, VendorBillNo: 'TEST-INV-1', VatIncluded: true, lines: [
      { SKU: P.c1, Unit: 'box', Qty: 100, UnitCost: 800, Expiry: '2028-12-31' }, { SKU: P.c1, Unit: 'bottle', Qty: 50, UnitCost: 80 }, { SKU: P.c2, Unit: 'box', Qty: 30, UnitCost: 900 }] }).DocNo;
    return PO.co;
  });
  ok('PO', 'Company admin', 'รับเข้าจริงไม่ครบ (สั่ง 100 กล่อง รับ 90)', function () {
    receivePO(T.company, PO.co, today, [{ LineNo: 1, Qty: 90 }]);
    eq(bottlesOf('CO', P.c1), 90 * 10 + 50, 'สต๊อกสินค้าบริษัท 1 (ขวด)'); eq(bottlesOf('CO', P.c2), 360, 'สต๊อกสินค้าบริษัท 2 (ขวด)');
    var h = getPO(T.company, PO.co).header; eq(h.Total, r2(90 * 800 + 50 * 80 + 30 * 900), 'ยอด PO ตามที่รับจริง');
  });
  ok('PO', 'Super', 'สร้างและรับ PO คุณฝน', function () {
    PO.fon = savePO(T.root, { Entity: 'FON', VendorID: M.ven, Date: today, lines: [{ SKU: P.f1, Unit: 'box', Qty: 40, UnitCost: 700 }, { SKU: P.f2, Unit: 'box', Qty: 25, UnitCost: 400 }] }).DocNo;
    receivePO(T.root, PO.fon, today);
    eq([bottlesOf('FON', P.f1), bottlesOf('FON', P.f2)], [240, 100], 'สต๊อกคุณฝน (ขวด)');
    return PO.fon;
  });
  no('PO', 'Staff (เปิดบริษัท)', 'สร้าง PO', function () { savePO(T.staffCo, { Entity: 'FON', VendorID: M.ven, Date: today, lines: [{ SKU: P.f1, Unit: 'box', Qty: 1, UnitCost: 1 }] }); }, /PERM/);
  no('PO', 'Company admin', 'สร้าง PO ฝั่งคุณฝน', function () { savePO(T.company, { Entity: 'FON', VendorID: M.ven, Date: today, lines: [{ SKU: P.f1, Unit: 'box', Qty: 1, UnitCost: 1 }] }); }, /PERM/);
  no('PO', 'Super', 'PO คุณฝนใส่สินค้าบริษัท', function () { savePO(T.root, { Entity: 'FON', VendorID: M.ven, Date: today, lines: [{ SKU: P.c1, Unit: 'box', Qty: 1, UnitCost: 1 }] }); }, /ซื้อเข้าฝั่งนี้ไม่ได้/);
  no('PO', 'Super', 'จำนวนทศนิยม', function () { savePO(T.root, { Entity: 'CO', VendorID: M.ven, Date: today, lines: [{ SKU: P.c1, Unit: 'box', Qty: 1.5, UnitCost: 1 }] }); }, /จำนวนเต็ม/);
  ok('PO', 'Super', 'ยกเลิก PO ที่ยังไม่รับ แล้วรับเข้าไม่ได้', function () {
    var d = savePO(T.root, { Entity: 'CO', VendorID: M.ven, Date: today, lines: [{ SKU: P.c2, Unit: 'box', Qty: 5, UnitCost: 900 }] }).DocNo;
    cancelPO(T.root, d, 'TEST ยกเลิก');
    try { receivePO(T.root, d, today); } catch (e) { if (!/ยกเลิก/.test(e.message)) fail('ข้อความไม่บอกว่ายกเลิก: ' + e.message); return d + ' · ' + e.message; }
    fail('รับเข้าได้หลังยกเลิก');
  });
  no('PO', 'Super', 'รับเข้า PO ซ้ำ', function () { receivePO(T.root, PO.fon, today); }, /รับเข้าแล้ว/);

  /* ---------- 5. SO: many conditions in one bill ---------- */
  var S = {}, stock0 = {};
  [['CO', P.c1], ['CO', P.c2], ['FON', P.f1], ['FON', P.f2]].forEach(function (x) { stock0[x[1]] = bottlesOf(x[0], x[1]); });
  ok('SO', 'Staff (ปิดบริษัท)', 'SO หลายเงื่อนไขในบิลเดียว: สต๊อกบริษัท+คุณฝน · กล่อง+ขวด · 2 Product group (ขั้นเอง/ขั้นปกติ) · ส่งทีหลัง · ยืมคลินิก · รายการอื่นๆ · ส่วนลด · ค่าส่ง · โอนชำระแล้ว', function () {
    var r = createSale(T.staff, bill({ AgentID: M.a1, CustomerID: M.c1, Discount: 165, ShippingFee: '80', Paid: true, Note: 'TEST ส่ง Kerry', lines: [
      lineP(P.c1, 'box', 3), lineP(P.f1, 'box', 2), lineP(P.c1, 'bottle', 4), lineP(P.f2, 'bottle', 7), lineP(P.c2, 'bottle', 3, { DeliveryDate: tomorrow }),
      lineP(P.f1, 'bottle', 1, { ClinicBorrow: true, ClinicID: M.clinic }),
      { kind: 'other', Description: 'TEST ค่าบริการ', Qty: 1, UnitPrice: 250, UnitCost: 100, DeliveryDate: today }] }));
    S.so1 = r.DocNo; S.cs1 = r.LinkedDoc;
    var d = sale(T.root, S.so1), price = d.lines.map(function (l) { return l.UnitPrice; });
    // Group A box = 3 + 2 = 5 → tier 2 (2–5); Group A bottle = 4 + 1 = 5 → tier 2; Group B bottle = 7 + 3 = 10 → tier 4 (10–14)
    eq(price, [1250, 880, 135, 154, 144, 155, 250], 'ราคาต่อหน่วย');
    eq([d.header.Subtotal, d.header.Discount, d.header.Total, d.header.ShippingFee], [7965, 165, 7800, 80], 'รวม / ส่วนลด / สุทธิ / ค่าส่ง');
    eq(d.header.PayStatus, 'PAID', 'สถานะชำระ'); eq(d.header.Commission, 145, 'ค่าคอม (110 + 10 + 25)');
    if (!S.cs1) fail('ไม่สร้างเอกสาร CS สำหรับสต๊อกบริษัท');
    var cs = sale(T.root, S.cs1); eq(cs.header.Total, 3685, 'ยอด CS (ขายคุณฝนจากบริษัท 3×1000 + 4×100 + 3×95)');
    return S.so1 + ' + ' + S.cs1 + ' · สุทธิ 7,800 · ค่าส่ง 80 ไม่รวมในยอด';
  });
  ok('SO', 'Staff (ปิดบริษัท)', 'ตัดสต๊อกถูกต้องทั้ง 2 ฝั่ง', function () {
    eq([stock0[P.c1] - bottlesOf('CO', P.c1), stock0[P.c2] - bottlesOf('CO', P.c2), stock0[P.f1] - bottlesOf('FON', P.f1), stock0[P.f2] - bottlesOf('FON', P.f2)], [34, 3, 13, 7], 'ขวดที่ตัด (C1, C2, F1, F2)');
  });
  ok('SO', 'Staff (ปิดบริษัท)', 'Staff ไม่เห็นต้นทุนในบิล', function () { noCost(sale(T.staff, S.so1)); });
  no('SO', 'Staff (ปิดบริษัท)', 'เปิดเอกสาร CS (ฝั่งบริษัท)', function () { sale(T.staff, S.cs1); }, /PERM/);
  ok('SO', 'Super', 'ราคาเฉพาะ Sale ใช้ก่อน ช่องที่ไม่ได้ตั้งใช้ราคากลุ่ม · เครดิตยังไม่ชำระ', function () {
    S.so2 = createSale(T.root, bill({ AgentID: M.a2, CustomerID: M.c2, PayMethod: 'CREDIT', lines: [lineP(P.c1, 'box', 1), lineP(P.c1, 'bottle', 6)] })).DocNo;
    var d = sale(T.root, S.so2); eq(d.lines.map(function (l) { return l.UnitPrice; }), [1280, 130], 'ราคา (A2 กล่องขั้น 1 / ขวด 6 = ขั้น 3 ของกลุ่ม)');
    eq([d.header.Total, d.header.PayStatus], [2060, 'UNPAID'], 'ยอด / สถานะ'); return S.so2;
  });
  ok('SO', 'Super', 'รับชำระบางส่วน แล้วครบ', function () {
    addPayment(T.root, { DocNo: S.so2, Date: today, Amount: 500, Method: 'TRANSFER' }); eq(sale(T.root, S.so2).header.PayStatus, 'PARTIAL', 'หลังจ่าย 500');
    addPayment(T.root, { DocNo: S.so2, Date: today, Amount: 1560, Method: 'CASH' }); eq(sale(T.root, S.so2).header.PayStatus, 'PAID', 'หลังจ่ายครบ');
  });
  no('SO', 'Super', 'รับชำระเกินยอดค้าง', function () { addPayment(T.root, { DocNo: S.so2, Date: today, Amount: 1, Method: 'CASH' }); }, /เกินยอดค้าง/);
  ok('SO', 'Staff (เปิดบริษัท)', 'ขั้นสุดท้าย (11 กล่องขึ้นไป) ของขั้นที่ตั้งเอง', function () {
    S.so3 = createSale(T.staffCo, bill({ AgentID: M.a1, CustomerID: M.c1, PayMethod: 'CASH', Paid: true, lines: [lineP(P.f1, 'box', 11)] })).DocNo;
    eq(sale(T.root, S.so3).lines[0].UnitPrice, 840, 'ราคาขั้น 11+'); return S.so3;
  });
  ok('SO', 'Staff (ปิดบริษัท)', 'ลูกค้าใหม่ในบิล + จ่ายอื่นๆ พร้อมหมายเหตุ', function () {
    var r = createSale(T.staff, bill({ AgentID: M.a1, NewCustomer: { Name: 'TEST ลูกค้าใหม่ ' + tag, Phone: '0800000000', Type: 'ปลีก' }, PayMethod: 'OTHER', PayNote: 'TEST บัตรของขวัญ', Paid: true, lines: [lineP(P.f2, 'box', 1)] }));
    S.so4 = r.DocNo;
    if (!getRows_('Customers').some(function (c) { return c.CustomerID === r.CustomerID && c.Name === 'TEST ลูกค้าใหม่ ' + tag; })) fail('ไม่สร้างลูกค้าใหม่');
    eq(sale(T.root, S.so4).header.Total, 600, 'ยอด'); return S.so4 + ' · ' + r.CustomerID;
  });
  var before = salesCount(), lotsBefore = JSON.stringify(getRows_('Lots').map(function (l) { return l.BottlesLeft; }));
  no('SO', 'Staff (ปิดบริษัท)', 'จ่าย "อื่นๆ" ไม่ระบุหมายเหตุ', function () { createSale(T.staff, bill({ AgentID: M.a1, CustomerID: M.c1, PayMethod: 'OTHER', lines: [lineP(P.f1, 'box', 1)] })); }, /ระบุวิธีชำระ/);
  no('SO', 'Staff (ปิดบริษัท)', 'เครดิต + ชำระแล้ว', function () { createSale(T.staff, bill({ AgentID: M.a1, CustomerID: M.c1, PayMethod: 'CREDIT', Paid: true, lines: [lineP(P.f1, 'box', 1)] })); }, /เครดิต/);
  no('SO', 'Staff (ปิดบริษัท)', 'ส่วนลดมากกว่ายอดรวม', function () { createSale(T.staff, bill({ AgentID: M.a1, CustomerID: M.c1, Discount: 99999, lines: [lineP(P.f1, 'box', 1)] })); }, /ส่วนลด/);
  no('SO', 'Staff (ปิดบริษัท)', 'จำนวน 0', function () { createSale(T.staff, bill({ AgentID: M.a1, CustomerID: M.c1, lines: [lineP(P.f1, 'box', 0)] })); });
  no('SO', 'Staff (ปิดบริษัท)', 'ค่าส่งติดลบ', function () { createSale(T.staff, bill({ AgentID: M.a1, CustomerID: M.c1, ShippingFee: '-5', lines: [lineP(P.f1, 'box', 1)] })); }, /ค่าจัดส่ง/);
  no('SO', 'Staff (ปิดบริษัท)', 'ไม่เลือก Sale', function () { createSale(T.staff, bill({ CustomerID: M.c1, lines: [lineP(P.f1, 'box', 1)] })); }, /Sale/);
  no('SO', 'Staff (ปิดบริษัท)', 'Sale group 2 ยังไม่ได้ตั้งราคาสินค้านี้', function () { createSale(T.staff, bill({ AgentID: M.a3, CustomerID: M.c1, lines: [lineP(P.c2, 'box', 1)] })); }, /ยังไม่ได้ตั้งราคา/);
  no('SO', 'Staff (ปิดบริษัท)', 'สต๊อกไม่พอ (รายการเดียวในบิลหลายรายการ)', function () { createSale(T.staff, bill({ AgentID: M.a1, CustomerID: M.c1, lines: [lineP(P.f1, 'box', 1), lineP(P.f2, 'box', 1000)] })); }, /สต๊อกไม่พอ/);
  ok('SO', W, 'บิลที่ถูกปฏิเสธไม่ทิ้งข้อมูลหรือตัดสต๊อกค้างไว้', function () { eq(salesCount(), before, 'จำนวนบิล'); if (JSON.stringify(getRows_('Lots').map(function (l) { return l.BottlesLeft; })) !== lotsBefore) fail('สต๊อกเปลี่ยน'); });
  no('SO', 'Company admin', 'สร้าง SO', function () { createSale(T.company, bill({ AgentID: M.a1, CustomerID: M.c1, lines: [lineP(P.f1, 'box', 1)] })); }, /PERM/);
  ok('SO', 'Staff (ปิดบริษัท)', 'ส่งรายการที่ค้าง แล้วคืนยาคลินิก', function () {
    var d = sale(T.root, S.so1), pend = d.lines.filter(function (l) { return !l.DeliveredAt && !l.ClinicBorrow; }).map(function (l) { return l.LineNo; });
    var r = deliverLines(T.staff, S.so1, pend), clinic = d.lines.filter(function (l) { return l.ClinicBorrow; })[0];
    markClinicReturned(T.staff, S.so1, clinic.LineNo, today);
    var st = sale(T.root, S.so1).header.Status;
    return 'ส่ง ' + pend.length + ' รายการ · สถานะหลังส่ง ' + r.Status + ' · หลังคืนยาคลินิก ' + st + (st !== 'DELIVERED' ? ' (บรรทัดยืมคลินิกยังไม่นับว่าส่ง)' : '');
  });
  no('SO', 'Staff (ปิดบริษัท)', 'กด "ส่งแล้ว" ที่บรรทัดยืมคลินิก', function () { var d = sale(T.root, S.so1); deliverLines(T.staff, S.so1, [d.lines.filter(function (l) { return l.ClinicBorrow; })[0].LineNo]); });
  ok('SO', 'Staff (ปิดบริษัท)', 'แก้ข้อมูลบิล: ค่าส่ง 120 + หมายเหตุ (ยอดสุทธิไม่เปลี่ยน)', function () {
    var h = sale(T.root, S.so1).header;
    updateSaleInfo(T.staff, S.so1, { Date: h.Date, CustomerID: h.CustomerID, PayMethod: h.PayMethod, PayNote: h.PayNote, Note: 'TEST แก้ไข', ShippingFee: '120' });
    var n = sale(T.root, S.so1).header; eq([n.ShippingFee, n.Total, n.Note], [120, 7800, 'TEST แก้ไข'], 'ค่าส่ง / สุทธิ / หมายเหตุ');
  });
  ok('SO', 'Super', 'ยกเลิก SO: คืนสต๊อกทั้ง 2 ฝั่ง · CS ถูกยกเลิก · ค่าคอมหักกลับ', function () {
    var b1 = bottlesOf('CO', P.c1), b2 = bottlesOf('FON', P.f2);
    cancelSale(T.root, S.so1, 'TEST ยกเลิก');
    eq([bottlesOf('CO', P.c1) - b1, bottlesOf('FON', P.f2) - b2], [34, 7], 'ขวดที่คืน (C1, F2)');
    eq(sale(T.root, S.cs1).header.Status, 'CANCELLED', 'สถานะ CS');
    eq(r2(getRows_('Commissions').filter(function (c) { return c.DocNo === S.so1; }).reduce(function (a, c) { return a + c.Amount; }, 0)), 0, 'ค่าคอมสุทธิของบิล');
  });
  no('SO', 'Super', 'รับชำระบิลที่ยกเลิก', function () { addPayment(T.root, { DocNo: S.so1, Date: today, Amount: 1, Method: 'CASH' }); }, /ยกเลิก/);

  /* ---------- 6. CO bills ---------- */
  ok('CO', 'Company admin', 'CO หลายเงื่อนไข: กล่อง+ขวด · 2 Product group (ขั้นเอง/ปกติ) · รายการอื่นๆ · ส่วนลด · เงินสด', function () {
    S.co1 = createSale(T.company, bill({ Type: 'CO', CustomerID: M.c3, Discount: 90, PayMethod: 'CASH', Paid: true, lines: [lineP(P.c1, 'box', 2), lineP(P.c1, 'bottle', 15), lineP(P.c2, 'bottle', 13),
      { kind: 'other', Description: 'TEST ติดตั้ง', Qty: 1, UnitPrice: 500, UnitCost: 200, DeliveryDate: today }] })).DocNo;
    var d = sale(T.company, S.co1);
    // A box 2 → tier 2 (2–5) 1450; A bottle 15 → tier 4 (11+) 145; B bottle 13 → tier 4 (10–14) 155
    eq(d.lines.map(function (l) { return l.UnitPrice; }), [1450, 145, 155, 500], 'ราคาขายปลีก');
    eq([d.header.Subtotal, d.header.Total, d.header.LinkedDoc || ''], [7590, 7500, ''], 'รวม / สุทธิ / ไม่มี CS');
    return S.co1;
  });
  no('CO', 'Company admin', 'CO ใส่สินค้าสต๊อกคุณฝน', function () { createSale(T.company, bill({ Type: 'CO', CustomerID: M.c3, lines: [lineP(P.f1, 'box', 1)] })); }, /ขายในบิล/);
  no('CO', 'Company admin', 'CO สินค้าที่ยังไม่ตั้งราคา', function () { createSale(T.company, bill({ Type: 'CO', CustomerID: M.c3, lines: [lineP(P.c3, 'box', 1)] })); }, /ยังไม่ได้ตั้งราคา/);
  no('CO', 'Staff (ปิดบริษัท)', 'สร้าง CO', function () { createSale(T.staff, bill({ Type: 'CO', CustomerID: M.c3, lines: [lineP(P.c2, 'box', 1)] })); }, /PERM/);
  ok('CO', 'Staff (เปิดบริษัท)', 'สร้าง CO เครดิต แล้วยกเลิก', function () {
    S.co2 = createSale(T.staffCo, bill({ Type: 'CO', CustomerID: M.c3, PayMethod: 'CREDIT', lines: [lineP(P.c2, 'box', 1)] })).DocNo;
    eq(sale(T.staffCo, S.co2).lines[0].UnitPrice, 1800, 'ราคา'); noCost(sale(T.staffCo, S.co2));
    var b = bottlesOf('CO', P.c2); cancelSale(T.staffCo, S.co2, 'TEST'); eq(bottlesOf('CO', P.c2) - b, 12, 'คืนสต๊อก (ขวด)'); return S.co2;
  });
  no('CO', 'Staff (ปิดบริษัท)', 'เปิดบิล CO', function () { sale(T.staff, S.co1); }, /PERM/);

  /* ---------- 7. expenses ---------- */
  var E = {};
  ok('EX', 'Super', 'ค่าใช้จ่ายคุณฝน 2 หมวดในเอกสารเดียว อ้างอิงบิลขาย', function () {
    E.f = addExpense(T.root, { Entity: 'FON', Date: today, PayMethod: 'TRANSFER', RefDoc: S.so3, lines: [{ CategoryID: M.ec1, Description: 'TEST ส่งของ', Amount: 120 }, { CategoryID: M.ec2, Description: 'TEST ยิงแอด', Amount: 300.5 }] }).DocNo;
    eq(getRows_('Expenses').filter(function (x) { return x.DocNo === E.f; })[0].Total, 420.5, 'ยอดรวม'); return E.f;
  });
  ok('EX', 'Company admin', 'ค่าใช้จ่ายบริษัท แล้วลบ', function () { var d = addExpense(T.company, { Entity: 'CO', Date: today, PayMethod: 'CASH', lines: [{ CategoryID: M.ec1, Description: 'TEST', Amount: 50 }] }).DocNo; deleteExpense(T.company, d); if (getRows_('Expenses').some(function (x) { return x.DocNo === d; })) fail('ยังไม่ถูกลบ'); return d; });
  no('EX', 'Company admin', 'ค่าใช้จ่ายฝั่งคุณฝน', function () { addExpense(T.company, { Entity: 'FON', Date: today, PayMethod: 'CASH', lines: [{ CategoryID: M.ec1, Description: 'x', Amount: 1 }] }); }, /PERM/);
  ok('EX', 'Staff (ปิดบริษัท)', 'ค่าใช้จ่ายคุณฝน', function () { return addExpense(T.staff, { Entity: 'FON', Date: today, PayMethod: 'CASH', lines: [{ CategoryID: M.ec2, Description: 'TEST', Amount: 10 }] }).DocNo; });
  no('EX', 'Staff (ปิดบริษัท)', 'ค่าใช้จ่ายบริษัท', function () { addExpense(T.staff, { Entity: 'CO', Date: today, PayMethod: 'CASH', lines: [{ CategoryID: M.ec1, Description: 'x', Amount: 1 }] }); }, /PERM/);
  ok('EX', 'Super', 'แก้ไขค่าใช้จ่าย (ยอดรวมคำนวณใหม่)', function () { updateExpense(T.root, E.f, { Entity: 'FON', Date: today, PayMethod: 'TRANSFER', lines: [{ CategoryID: M.ec1, Description: 'TEST ส่งของ', Amount: 200 }] }); eq(getRows_('Expenses').filter(function (x) { return x.DocNo === E.f; })[0].Total, 200, 'ยอดใหม่'); });
  no('EX', 'Super', 'อ้างอิงบิลที่ไม่มีอยู่', function () { addExpense(T.root, { Entity: 'FON', Date: today, PayMethod: 'CASH', RefDoc: 'SO-000000-9999', lines: [{ CategoryID: M.ec1, Description: 'x', Amount: 1 }] }); }, /ไม่พบบิล/);
  no('EX', 'Super', 'จำนวนเงิน 0', function () { addExpense(T.root, { Entity: 'FON', Date: today, PayMethod: 'CASH', lines: [{ CategoryID: M.ec1, Description: 'x', Amount: 0 }] }); }, /มากกว่า 0/);

  /* ---------- 8. stock adjust ---------- */
  ok('Stock', 'Super', 'ปรับสต๊อกของเสีย 2 ขวด', function () { var b = bottlesOf('FON', P.f2); adjustStock(T.root, { Entity: 'FON', SKU: P.f2, ReasonType: 'DAMAGE', Bottles: 2, Note: 'TEST', Date: today }); eq(b - bottlesOf('FON', P.f2), 2, 'ขวดที่ลด'); });
  no('Stock', 'Staff (เปิดบริษัท)', 'ปรับสต๊อก', function () { adjustStock(T.staffCo, { Entity: 'FON', SKU: P.f2, ReasonType: 'DAMAGE', Bottles: 1, Note: 'x', Date: today }); }, /PERM/);

  /* ---------- 9. reports and consistency ---------- */
  ['CO', 'FON'].forEach(function (ent) {
    ok('รายงาน', 'Super', 'สต๊อกคงเหลือ = ยอดปิดรายงานการเคลื่อนไหว (' + ent + ')', function () {
      var st = byKeyOf_(getStockRaw_(T.root, ent), 'SKU'), mv = getStockMovementRaw_(T.root, { Entity: ent, from: today, to: today }), bad = [];
      mv.items.forEach(function (it) { if (it.SKU.indexOf(tag.toUpperCase()) === 0 && st[it.SKU] && st[it.SKU].Available !== it.close) bad.push(it.SKU + ' ' + st[it.SKU].Available + '≠' + it.close); });
      if (bad.length) fail(bad.join(', '));
    });
  });
  ok('รายงาน', 'Super', 'ยอดขายรายเซลล์ = ผลรวมบิลที่ไม่ยกเลิก', function () {
    var rep = getReportRaw_(T.root, 'sales_by_agent', { Entity: 'FON', from: today, to: today }), mine = rep.rows.filter(function (r) { return [M.a1, M.a2, M.a3].indexOf(r.AgentID) > -1; });
    eq(r2(mine.reduce(function (a, r) { return a + r.Total; }, 0)), r2(sale(T.root, S.so2).header.Total + sale(T.root, S.so3).header.Total + sale(T.root, S.so4).header.Total), 'ยอดของ Sale ทดสอบ');
  });
  ok('รายงาน', 'Super', 'ใบสรุปยอดตัวแทน (Sale A1) แสดงบิลที่ไม่ยกเลิก', function () { var h = getAgentSummaryHtml(T.root, { AgentID: M.a1, from: today, to: today }); if (h.indexOf(S.so3) < 0 || h.indexOf(S.so4) < 0) fail('ไม่มีบิล'); if (h.indexOf(S.so1) > -1) fail('มีบิลที่ยกเลิก'); });
  ok('รายงาน', 'Super', 'เอกสารพิมพ์ได้ทุกแบบ (SO / CS / CO / PO)', function () { [S.so2, S.cs1, S.co1, PO.co].forEach(function (d) { if (getDocHtml(T.root, d).indexOf(d) < 0) fail(d); }); });
  ok('รายงาน', 'Staff (ปิดบริษัท)', 'รายงานยอดขายฝั่งคุณฝน ไม่มีต้นทุน', function () { noCost(getReportRaw_(T.staff, 'sales_by_product', { Entity: 'FON', from: today, to: today })); });
  no('รายงาน', 'Staff (ปิดบริษัท)', 'รายงานกำไรขาดทุน', function () { getReportRaw_(T.staff, 'profit', { Entity: 'FON', from: today, to: today }); }, /PERM/);
  no('รายงาน', 'Staff (เปิดบริษัท)', 'Dashboard', function () { getDashboardRaw_(T.staffCo, { view: 'CO' }); }, /PERM/);
  ok('รายงาน', 'Company admin', 'Dashboard ฝั่งบริษัท', function () { var d = getDashboardRaw_(T.company, { view: 'CO' }); return 'รายได้เดือนนี้ ' + d.cards.revenue; });
  no('รายงาน', 'Company admin', 'Dashboard รวม 2 ฝั่ง', function () { getDashboardRaw_(T.company, { view: 'ALL' }); }, /PERM/);
  no('รายงาน', 'Company admin', 'รายงานยอดขายรายเซลล์ (ฝั่งคุณฝน)', function () { getReportRaw_(T.company, 'sales_by_agent', { Entity: 'FON', from: today, to: today }); }, /PERM/);
  ok('รายงาน', 'Super', 'กำไรขาดทุนบริษัทรวมบิล CO ทดสอบ', function () { var rep = getReportRaw_(T.root, 'profit', { Entity: 'CO', from: today, to: today }); return 'ยอดขาย ' + rep.totals.Sales + ' · กำไร ' + rep.totals.Profit; });
  return R;
}
