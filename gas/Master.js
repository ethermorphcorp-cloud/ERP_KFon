// Master data: products, customers, vendors, clinics, sale groups/agents, reference lists, users, settings.

// who: 'super' = super only; 'all' = every role; 'product' = super + company (company: StockOwner CO only).
var MASTER_TABLES_ = {
  Categories:        { id: 'ID',         prefix: 'CAT-', pad: 2, who: 'super' },
  Brands:            { id: 'ID',         prefix: 'BR-',  pad: 2, who: 'super' },
  ProductGroups:     { id: 'ID',         prefix: 'PG-',  pad: 2, who: 'super' },
  ExpenseCategories: { id: 'ID',         prefix: 'EC-',  pad: 2, who: 'all' },
  Vendors:           { id: 'VendorID',   prefix: 'VEN-', pad: 3, who: 'super' },
  Clinics:           { id: 'ClinicID',   prefix: 'CL-',  pad: 3, who: 'super' },
  SaleGroups:        { id: 'GroupID',    prefix: 'SG-',  pad: 2, who: 'super' },
  SaleAgents:        { id: 'AgentID',    prefix: 'AG-',  pad: 3, who: 'super' },
  Customers:         { id: 'CustomerID', prefix: 'CUS-', pad: 4, who: 'all' },
  ShippingRates:     { id: 'ID',         prefix: 'SHP-', pad: 2, who: 'super' },
  Warehouses:        { id: 'ID',         prefix: 'WH-',  pad: 2, who: 'super' },
  Products:          { id: 'SKU',        prefix: null,           who: 'product' }
};

function clean_(o) { var r = {}; Object.keys(o).forEach(function (k) { if (k !== '_row') r[k] = o[k]; }); return r; }

function getMaster(token) {
  var s = requireAuth_(token);
  var cache = CacheService.getScriptCache(), key = cacheKey_(CONFIG.CACHE.MASTER);
  var hit = cache.get(key), m;
  if (hit) m = JSON.parse(hit);
  else {
    m = {
      products: getRows_('Products').map(clean_),
      categories: getRows_('Categories').map(clean_),
      brands: getRows_('Brands').map(clean_),
      groups: getRows_('ProductGroups').map(clean_),
      vendors: getRows_('Vendors').map(clean_),
      customers: getRows_('Customers').map(clean_),
      clinics: getRows_('Clinics').map(clean_),
      expenseCategories: getRows_('ExpenseCategories').map(clean_),
      saleGroups: getRows_('SaleGroups').map(clean_),
      saleAgents: getRows_('SaleAgents').map(clean_),
      shippingRates: shippingRates_(),
      warehouses: warehouses_(),
      customerTypes: customerTypes_(),
      tiers: loadTiers_()
    };
    var json = JSON.stringify(m);
    try { cache.put(key, json, CONFIG.CACHE.MASTER_TTL); console.log('[getMaster] master cache miss, re-cached ' + json.length + ' chars'); }
    catch (e) {   // most likely over CacheService's 100 KB per value (customers grow): every app open now reads 10 sheets
      console.warn('[getMaster] master NOT cached (' + json.length + ' chars, over the 100 KB limit?) — every app open reads the sheets until it is split');
    }
  }
  if (s.role === 'super') {
    m.users = getRows_('Users').map(function (u) {
      return { UserID: u.UserID, Name: u.Name, Username: u.Username, Role: u.Role, CompanyAccess: u.CompanyAccess,
        MustChangePwd: u.MustChangePwd, Active: u.Active, Commission: !u.NoCommission, LineID: u.LineID || '', LineNotify: u.LineNotify === true || String(u.LineNotify).toUpperCase() === 'TRUE', Locked: (u.LockedUntil || 0) > Date.now() };
    });
  }
  m.stockNames = stockNames_();
  m.logo = String(settingsMap_().CO_LOGO || '');
  return Perm.stripCost(m, s);
}

function invalidateMaster_() { bumpGen_(CONFIG.CACHE.MASTER); }

function nextMasterId_(table) {
  var t = MASTER_TABLES_[table], max = 0;
  getRows_(table).forEach(function (r) {
    var v = String(r[t.id]);
    if (v.indexOf(t.prefix) === 0) max = Math.max(max, Number(v.slice(t.prefix.length)) || 0);
  });
  return t.prefix + DocNo.pad(max + 1, t.pad);
}

/** Clean text: trim both ends and squeeze inner runs of spaces to one. */
function tidy_(v) { return String(v === undefined || v === null ? '' : v).replace(/\s+/g, ' ').trim(); }

/** A Cate / Brand / Product group value from the product form: an ID as is, or { _new: name } for a typed-in one.
 * A typed name matching an existing entry (case and spaces ignored) reuses it, switched back on if it was off;
 * otherwise a new entry is added. Call inside the lock. */
function refOrNew_(table, v) {
  if (!v || typeof v !== 'object') return tidy_(v);
  var name = tidy_(v._new);
  if (!name) return '';
  var rows = getRows_(table), key = name.toLowerCase();
  var hit = rows.filter(function (r) { return tidy_(r.Name).toLowerCase() === key; })[0];
  if (hit) {
    if (hit.Active === false) { hit.Active = true; writeRows_(table, [hit]); }
    return hit.ID;
  }
  var rec = { ID: nextMasterId_(table), Name: name, Active: true };
  appendRows_(table, [rec]);
  return rec.ID;
}

/* Shipping choices start with the shop's usual list the first time the sheet is read empty. */
var SHIPPING_DEFAULTS_ = [['พัสดุแพคเย็น 150', 150], ['พัสดุแพคเย็น 100', 100], ['พัสดุธรรมดา 60', 60], ['INTER รถเย็น 300', 300], ['รถตู้/รถทัวร์ 350', 350],
  ['จัดส่งฟรี', 0], ['Messenger (ระบุยอดเอง)', null], ['ค่าส่ง (รวมส่งแยก) (ระบุยอดเอง)', null]];
function shippingRates_() {
  var rows = getRows_('ShippingRates');
  if (rows.length) return rows.map(clean_);
  return withLock_(function () {
    var again = getRows_('ShippingRates');
    if (again.length) return again.map(clean_);
    var add = SHIPPING_DEFAULTS_.map(function (d, i) { return { ID: 'SHP-' + DocNo.pad(i + 1, 2), Name: d[0], Price: d[1], Active: true }; });
    appendRows_('ShippingRates', add);
    return add;
  });
}

/* Sub-warehouses start with the main warehouse and the shop's usual places the first time the sheet is read empty. */
var WAREHOUSE_DEFAULTS_ = ['สต๊อกคลัง', 'สต๊อกคลินิกบางนา', 'สต๊อกคลินิกลาดพร้าว', 'สต๊อกคลินิกพญาไท', 'สต๊อกร้านแยก'];
function warehouses_() {
  var rows = getRows_('Warehouses');
  if (rows.length) return rows.map(clean_);
  return withLock_(function () {
    var again = getRows_('Warehouses');
    if (again.length) return again.map(clean_);
    var add = WAREHOUSE_DEFAULTS_.map(function (n, i) { return { ID: 'WH-' + DocNo.pad(i + 1, 2), Name: n, Active: true }; });
    appendRows_('Warehouses', add);
    return add;
  });
}
/** An active warehouse ID, or the main one when blank; throws for an unknown / closed one. */
function whCheck_(id) {
  id = String(id || '') || Warehouse.DEFAULT;
  var w = getRows_('Warehouses').filter(function (x) { return x.ID === id; })[0];
  if (id !== Warehouse.DEFAULT && (!w || w.Active === false)) throw new Error('ไม่พบคลัง ' + id + ' หรือคลังถูกปิด');
  return id;
}
function whName_(id) { var w = getRows_('Warehouses').filter(function (x) { return x.ID === id; })[0]; return w ? w.Name : id; }

function saveMaster(token, table, record) {
  var s = requireAuth_(token);
  var t = MASTER_TABLES_[table];
  Perm.assert(!!t, 'ตารางนี้แก้ไม่ได้');
  if (t.who === 'super') Perm.assert(s.role === 'super', 'เฉพาะ Super admin');
  if (t.who === 'product') Perm.assert(s.role === 'super' || s.role === 'company', 'ไม่มีสิทธิ์แก้สินค้า');
  record = record || {};
  if (!String(record.Name || '').trim()) throw new Error('กรุณากรอกชื่อ');

  return withLock_(function () {
    var rows = getRows_(table), rec = {};
    SCHEMA[table].forEach(function (h) { if (record[h] !== undefined) rec[h] = typeof record[h] === 'string' ? record[h].trim() : record[h]; });
    if (rec.Active === undefined) rec.Active = true;

    if (table === 'Products') {
      rec.SKU = String(rec.SKU || '').trim().toUpperCase();
      if (!rec.SKU && record._isNew) rec.SKU = DocNo.nextSku(rows.map(function (r) { return r.SKU; }));   // new product: the next running number
      if (!rec.SKU) throw new Error('กรุณากรอก SKU');
      ['BigUnit', 'SmallUnit'].forEach(function (k) { if (rec[k] !== undefined) { rec[k] = tidy_(rec[k]); if (rec[k].length > 20) throw new Error('ชื่อหน่วยยาวได้ไม่เกิน 20 ตัวอักษร'); } });
      if (Number(rec.BottlesPerBox) === 1 && rec.BigUnit !== undefined) rec.SmallUnit = rec.BigUnit;   // one unit only
      rec.BottlesPerBox = Number(rec.BottlesPerBox);
      if (!(rec.BottlesPerBox >= 1) || Math.floor(rec.BottlesPerBox) !== rec.BottlesPerBox) throw new Error('จำนวนหน่วยย่อยต่อ 1 หน่วยใหญ่ต้องเป็นจำนวนเต็มตั้งแต่ 1');
      if (CONFIG.ENTITIES.indexOf(rec.StockOwner) < 0) throw new Error('กรุณาเลือกเจ้าของสต๊อก');
      if (rec.MinStock === '' || rec.MinStock === null) rec.MinStock = '';
      else if (rec.MinStock !== undefined) { rec.MinStock = Number(rec.MinStock); if (!(rec.MinStock >= 0) || Math.floor(rec.MinStock) !== rec.MinStock) throw new Error('สต๊อกขั้นต่ำต้องเป็นจำนวนเต็มตั้งแต่ 0'); }
      var old = rows.filter(function (r) { return r.SKU === rec.SKU; })[0];
      if (s.role === 'company') Perm.assert(rec.StockOwner === 'CO' && (!old || old.StockOwner === 'CO'), 'Company admin แก้ได้เฉพาะสินค้าของบริษัท');
      if (old && old.StockOwner !== rec.StockOwner && getRows_('Lots').some(function (l) { return l.SKU === rec.SKU; })) {
        throw new Error('เปลี่ยนเจ้าของสต๊อกไม่ได้ เพราะสินค้านี้มีล็อตแล้ว');
      }
      if (record._isNew && old) throw new Error('SKU นี้มีอยู่แล้ว');
      // "อื่นๆ" in the product form sends { _new: 'name' }: reuse a same-named entry or add it to the Setting list (after every check above)
      ['CategoryID', 'Categories', 'BrandID', 'Brands', 'GroupID', 'ProductGroups'].forEach(function (k, i, a) { if (i % 2 === 0 && record[k] !== undefined) rec[k] = refOrNew_(a[i + 1], record[k]); });
      if (old) { Object.assign(old, rec); writeRows_(table, [old]); }
      else appendRows_(table, [rec]);
    } else {
      if (table === 'SaleAgents' && !rec.GroupID) throw new Error('กรุณาเลือก Sale group');
      if (table === 'Warehouses' && rec.ID === Warehouse.DEFAULT && rec.Active === false) throw new Error('ปิดคลังหลักไม่ได้ (เปลี่ยนชื่อได้)');
      if (table === 'Warehouses' && rec.ID && rec.Active === false && getRows_('Lots').some(function (l) { return Warehouse.of(l) === rec.ID && Number(l.BottlesLeft) > 0; }))
        throw new Error('ยังมีสต๊อกอยู่ในคลังนี้ · ย้ายออกให้หมดก่อนปิด');
      if (table === 'ShippingRates') {
        if (rec.Price === '' || rec.Price === undefined) rec.Price = null;
        if (rec.Price !== null) { rec.Price = Number(rec.Price); if (!(rec.Price >= 0)) throw new Error('ราคาค่าขนส่งต้องเป็นตัวเลขตั้งแต่ 0'); }
      }
      if (table === 'Customers' && rec.AgentID) {
        var ag = getRows_('SaleAgents').filter(function (a) { return a.AgentID === rec.AgentID; })[0];
        if (ag) rec.SaleGroupID = ag.GroupID; // picking a Sale sets the group
      }
      var id = rec[t.id];
      var existing = id ? rows.filter(function (r) { return String(r[t.id]) === String(id); })[0] : null;
      var movedGroup = table === 'SaleAgents' && existing && rec.GroupID && rec.GroupID !== existing.GroupID;
      if (existing) { Object.assign(existing, rec); writeRows_(table, [existing]); rec = existing; }
      if (movedGroup) { // customers of this Sale follow the Sale's group
        var cs = getRows_('Customers').filter(function (c) { return c.AgentID === rec.AgentID && c.SaleGroupID !== rec.GroupID; });
        cs.forEach(function (c) { c.SaleGroupID = rec.GroupID; });
        if (cs.length) writeRows_('Customers', cs);
      }
      if (!existing) { rec[t.id] = nextMasterId_(table); appendRows_(table, [rec]); }
    }
    invalidateMaster_();
    return clean_(rec);
  });
}

function saveUser(token, record, newPassword) {
  var s = requireAuth_(token);
  Perm.assert(s.role === 'super', 'เฉพาะ Super admin');
  record = record || {};
  var name = String(record.Name || '').trim(), username = String(record.Username || '').trim();
  if (!name || !username) throw new Error('กรุณากรอกชื่อและชื่อผู้ใช้');
  if (CONFIG.ROLES.indexOf(record.Role) < 0) throw new Error('สิทธิ์ไม่ถูกต้อง');
  if (newPassword && String(newPassword).length < 8) throw new Error('รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร');
  var lineId = record.LineID === undefined ? undefined : String(record.LineID || '').trim();
  if (lineId && !LINE_ID_RE_.test(lineId)) throw new Error('LINE ID ต้องขึ้นต้นด้วย U (หรือ C สำหรับกลุ่ม) ตามด้วย 32 ตัว — ไม่ใช่ชื่อหรือ @ไอดี LINE · ให้พนักงานพิมพ์ id ในแชทกับบัญชี LINE ของร้านเพื่อดู');

  return withLock_(function () {
    var users = getRows_('Users');
    if (users.some(function (u) { return u.Username.toLowerCase() === username.toLowerCase() && u.UserID !== record.UserID; })) throw new Error('ชื่อผู้ใช้นี้มีอยู่แล้ว');
    var u = record.UserID ? users.filter(function (x) { return x.UserID === record.UserID; })[0] : null;
    var endSessions = false;
    if (u) {
      if (u.UserID === s.userId && (record.Role !== 'super' || record.Active === false)) throw new Error('เปลี่ยนสิทธิ์หรือระงับบัญชีของตัวเองไม่ได้');
      if (u.Active && record.Active === false) endSessions = true;
      Object.assign(u, { Name: name, Username: username, Role: record.Role, CompanyAccess: !!record.CompanyAccess, Active: record.Active !== false,
        NoCommission: record.Commission === undefined ? !!u.NoCommission : record.Commission === false });   // older clients send no Commission: keep it
      if (lineId !== undefined) u.LineID = lineId;
      if (record.LineNotify !== undefined) u.LineNotify = !!record.LineNotify;
    } else {
      if (!newPassword) throw new Error('กรุณาตั้งรหัสผ่านเริ่มต้น');
      var max = 0;
      users.forEach(function (x) { max = Math.max(max, Number(String(x.UserID).replace(/\D/g, '')) || 0); });
      u = { UserID: 'U-' + DocNo.pad(max + 1, 3), Name: name, Username: username, Role: record.Role,
        CompanyAccess: !!record.CompanyAccess, Active: record.Active !== false, NoCommission: record.Commission === false, FailCount: 0, LockedUntil: 0,
        LineID: lineId || '', LineNotify: !!record.LineNotify };
    }
    if (newPassword) {
      u.PasswordSalt = Utilities.getUuid();
      u.PasswordHash = hashPassword_(newPassword, u.PasswordSalt);
      u.MustChangePwd = true;
      u.FailCount = 0; u.LockedUntil = 0;
      if (u._row) endSessions = true;
    }
    if (u._row) writeRows_('Users', [u]); else appendRows_('Users', [u]);
    if (endSessions || u._row) {
      // Role / access changes must reach open sessions: drop their cached copies; disabled or reset users lose them.
      if (endSessions) endUserSessions_(u.UserID); else dropUserSessionCache_(u.UserID);
    }
    return { UserID: u.UserID };
  });
}

/** Product form: saves the product, then each unit's cost and Standard prices when this user may set them.
 *  prices: {box: {cost, kfon, std: [cells]}, bottle: {...}} — a unit left out is not touched; null skips prices. */
function saveProduct(token, record, prices) {
  var s = requireAuth_(token);
  var p = saveMaster(token, 'Products', record);
  if (!prices) return p;
  var units = Number(p.BottlesPerBox) === 1 ? ['box'] : ['box', 'bottle'];
  units = units.filter(function (u) { return prices[u]; });
  if (!units.length || !Perm.canEditPrices(s, p.StockOwner)) return p;
  if (p.StockOwner === 'CO') {
    saveCoPrices(token, units.map(function (u) { return { SKU: p.SKU, Unit: u, StdCost: prices[u].cost, KFon: prices[u].kfon, retail: prices[u].std }; }));
  } else {
    units.forEach(function (u) { if (prices[u].std !== undefined) saveStdPrices(token, u, [{ SKU: p.SKU, cells: prices[u].std }]); });
    saveFonCosts(token, units.map(function (u) { return { SKU: p.SKU, Unit: u, OtherCost: prices[u].cost }; }));
  }
  return p;
}
/** The product form's prices: {box|bottle: {std: [cells], cost, kfon}}; cost and kfon only for those who see cost. */
function getProductPrices(token, sku) {
  var s = requireAuth_(token), p = prodOf_(sku);
  if (!p) throw new Error('ไม่พบสินค้า ' + sku);
  Perm.assert(Perm.canSee(s, p.StockOwner), 'ไม่มีสิทธิ์ดูสินค้านี้');
  var co = {}, fc = {}, num = function (v) { return v === '' || v === null || v === undefined ? null : Number(v); }, out = {};
  getRows_('CoPrices').forEach(function (r) { if (r.SKU === sku) co[r.Unit] = r; });
  getRows_('FonCosts').forEach(function (r) { if (r.SKU === sku) fc[r.Unit] = r; });
  ['box', 'bottle'].forEach(function (u) {
    var r = co[u] || {};
    out[u] = { std: cells_(co[u], R_COLS_) };
    if (Perm.seesCost(s, p.StockOwner)) { out[u].cost = p.StockOwner === 'CO' ? num(r.StdCost) : num((fc[u] || {}).OtherCost); out[u].kfon = num(r.KFon); }
  });
  return out;
}

function dropUserSessionCache_(userId) {
  var all = PropertiesService.getScriptProperties().getProperties(), cache = CacheService.getScriptCache();
  Object.keys(all).forEach(function (k) {
    if (k.indexOf(CONFIG.PROPS.SESSION_PREFIX) !== 0) return;
    try { if (JSON.parse(all[k]).userId === userId) cache.remove(CONFIG.CACHE.SESSION_PREFIX + k.slice(CONFIG.PROPS.SESSION_PREFIX.length)); } catch (e) { /* ignore */ }
  });
}

/* ---------- product units (each product names its หน่วยใหญ่ / หน่วยย่อย; blank = กล่อง / ขวด) ---------- */
var _prodMemo_ = { rows: null, map: {} };
function prodOf_(sku) { var rows = getRows_('Products'); if (rows !== _prodMemo_.rows) _prodMemo_ = { rows: rows, map: byKeyOf_(rows, 'SKU') }; return _prodMemo_.map[sku] || null; }
function unitTh_(sku, unit) { return Units.name(prodOf_(sku), unit); }
function unitFmt_(sku, bottles, per) { return Units.format(bottles, per, prodOf_(sku)); }
/** Unit name for a price/commission key: SKU:<sku> = that product, else the first product of the Product group. */
function groupUnitTh_(key, unit) {
  if (/^SKU:/.test(key)) return unitTh_(key.slice(4), unit);
  return Units.name(getRows_('Products').filter(function (p) { return p.GroupID === key; })[0], unit);
}

/* ---------- customer types (Settings CUSTOMER_TYPES) ---------- */
function customerTypes_() { return CustTypes.parse(settingsMap_().CUSTOMER_TYPES); }
/** Save the customer-type list in its new order. renames {old: new} carry customers and C:<type> prices over;
 *  a removed type must have no customers and no prices. Super admin and company admin. */
function saveCustomerTypes(token, o) {
  var s = requireAuth_(token);
  Perm.assert(s.role === 'super' || s.role === 'company', 'ไม่มีสิทธิ์แก้ประเภทลูกค้า');
  o = o || {};
  var list = CustTypes.clean(o.list);
  return withLock_(function () {
    var old = customerTypes_(), p = CustTypes.plan(old, list, o.renames);
    var custs = getRows_('Customers'), prices = getRows_('FonPrices');
    p.removed.forEach(function (t) {
      var nc = custs.filter(function (c) { return c.Type === t; }).length, np = prices.filter(function (r) { return r.Scope === 'C:' + t; }).length;
      if (nc || np) throw new Error('ลบ "' + t + '" ไม่ได้: ยังมี' + (nc ? 'ลูกค้า ' + nc + ' ราย' : '') + (nc && np ? ' และ' : '') + (np ? 'ราคา ' + np + ' รายการ' : '') + ' · เปลี่ยนชื่อแทน หรือย้ายลูกค้าออกก่อน');
    });
    var cUpd = [], pUpd = [];
    Object.keys(p.renames).forEach(function (from) {
      var to = p.renames[from];
      custs.forEach(function (c) { if (c.Type === from) { c.Type = to; cUpd.push(c); } });
      prices.forEach(function (r) { if (r.Scope === 'C:' + from) { r.Scope = 'C:' + to; pUpd.push(r); } });
    });
    writeRows_('Customers', cUpd);
    writeRows_('FonPrices', pUpd);
    setSettings_({ CUSTOMER_TYPES: JSON.stringify(list) });
    invalidateMaster_();
    return { list: list, renamed: Object.keys(p.renames).length, customers: cUpd.length, prices: pUpd.length };
  });
}

/* ---------- Settings ---------- */
function settingsMap_() {
  var cache = CacheService.getScriptCache(), key = cacheKey_(CONFIG.CACHE.SETTINGS), hit = cache.get(key);
  if (hit) return JSON.parse(hit);
  var m = {};
  getRows_('Settings').forEach(function (r) { m[r.Key] = r.Value; });
  var json = JSON.stringify(m);   // logos are data URLs: big ones can push this past 100 KB
  try { cache.put(key, json, CONFIG.CACHE.SETTINGS_TTL); } catch (e) { console.warn('[settingsMap_] settings NOT cached (' + json.length + ' chars, over the 100 KB limit? a large logo?)'); }
  return m;
}

function setSettings_(kv) {
  var rows = getRows_('Settings'), byKey = {};
  rows.forEach(function (r) { byKey[r.Key] = r; });
  var changed = [], added = [];
  Object.keys(kv).forEach(function (k) {
    var v = kv[k] === null || kv[k] === undefined ? '' : String(kv[k]);
    if (byKey[k]) { if (byKey[k].Value !== v) { byKey[k].Value = v; changed.push(byKey[k]); } }
    else added.push({ Key: k, Value: v });
  });
  writeRows_('Settings', changed);
  appendRows_('Settings', added);
  bumpGen_(CONFIG.CACHE.SETTINGS);
}

/** Prefix of a document type: Settings PREFIX_<type>, defaulting to the type code. */
function prefix_(type) {
  var v = settingsMap_()['PREFIX_' + type];
  return v ? String(v) : type;
}

var SETTING_KEYS_ = ['CO_NAME', 'CO_ADDRESS', 'CO_TAXID', 'CO_PHONE', 'CO_LOGO', 'FON_NAME', 'FON_ADDRESS', 'FON_TAXID', 'FON_PHONE', 'FON_LOGO', 'STOCK_NAME_CO', 'STOCK_NAME_FON'];

var LOGO_MAX_CHARS_ = 45000; // one Sheets cell holds 50,000 characters
var STOCK_NAME_DEFAULT_ = { CO: 'บริษัท', FON: 'คุณฝน' };
/** Display name of a stock owner (Settings STOCK_NAME_<entity>), e.g. บริษัท / คุณฝน. */
function stockName_(e) { return String(settingsMap_()['STOCK_NAME_' + e] || '').trim() || STOCK_NAME_DEFAULT_[e] || e; }
function stockNames_() { return { CO: stockName_('CO'), FON: stockName_('FON') }; }

function getSettings(token) {
  var s = requireAuth_(token);
  Perm.assert(s.role === 'super', 'เฉพาะ Super admin');
  var m = settingsMap_(), out = {};
  SETTING_KEYS_.forEach(function (k) { out[k] = m[k] || ''; });
  out.STOCK_NAME_CO = stockName_('CO'); out.STOCK_NAME_FON = stockName_('FON');
  CONFIG.DOC_TYPES.forEach(function (t) { out['PREFIX_' + t] = m['PREFIX_' + t] || t; });
  return out;
}

function saveSettings(token, kv) {
  var s = requireAuth_(token);
  Perm.assert(s.role === 'super', 'เฉพาะ Super admin');
  kv = kv || {};
  var out = {}, current = settingsMap_();
  SETTING_KEYS_.forEach(function (k) { if (kv[k] !== undefined) out[k] = String(kv[k]).trim(); });
  ['CO', 'FON'].forEach(function (e) {
    var k = 'STOCK_NAME_' + e;
    if (out[k] === undefined) return;
    if (!out[k]) throw new Error('กรุณาตั้งชื่อสต๊อก ' + e);
    if (out[k].length > 30) throw new Error('ชื่อสต๊อกยาวได้ไม่เกิน 30 ตัวอักษร');
  });
  ['CO_LOGO', 'FON_LOGO'].forEach(function (k) {
    if (!out[k]) return;
    if (!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+\/=]+$/.test(out[k]) && !/^https:\/\/\S+$/.test(out[k])) throw new Error('รูปโลโก้ไม่ถูกต้อง');
    if (out[k].length > LOGO_MAX_CHARS_) throw new Error('รูปโลโก้ใหญ่เกินไป');
  });
  var nCo = out.STOCK_NAME_CO !== undefined ? out.STOCK_NAME_CO : stockName_('CO'), nFon = out.STOCK_NAME_FON !== undefined ? out.STOCK_NAME_FON : stockName_('FON');
  if (nCo === nFon) throw new Error('ชื่อสต๊อกทั้ง 2 ต้องไม่ซ้ำกัน');
  var prefixes = {};
  CONFIG.DOC_TYPES.forEach(function (t) {
    var k = 'PREFIX_' + t;
    var v = kv[k] !== undefined ? String(kv[k]).trim().toUpperCase() : (current[k] || t);
    if (!/^[A-Z]{1,5}$/.test(v)) throw new Error('ตัวนำหน้าเลขเอกสาร ' + t + ' ต้องเป็น A–Z 1–5 ตัว');
    if (prefixes[v]) throw new Error('ตัวนำหน้า ' + v + ' ซ้ำกับ ' + prefixes[v]);
    prefixes[v] = t;
    out[k] = v;
  });
  withLock_(function () { setSettings_(out); });
  return getSettings(token);
}

/* ---------- Customer summary ---------- */
/** Cached front door (see cachedRead_ in Db.js). */
function getCustomerSummary(token, customerId, year) {
  var s = requireAuth_(token);
  return cachedRead_(s, 'getCustomerSummary', [customerId, year], function () { return getCustomerSummaryRaw_(token, customerId, year); });
}
function getCustomerSummaryRaw_(token, customerId, year) {
  var s = requireAuth_(token);
  var customer = getRows_('Customers').filter(function (c) { return c.CustomerID === customerId; })[0];
  if (!customer) throw new Error('ไม่พบลูกค้า');
  year = String(year || todayBkk_().slice(0, 4));
  var paid = paidByDoc_();
  var pending = {};
  getRows_('SaleLines').forEach(function (l) { if (!l.DeliveredAt) pending[l.DocNo] = (pending[l.DocNo] || 0) + 1; });
  var docs = getRows_('Sales').filter(function (d) {
    return d.CustomerID === customerId && (d.Type === 'SO' || d.Type === 'CO') && Perm.canSee(s, d.Entity);
  });
  var active = docs.filter(function (d) { return d.Status !== 'CANCELLED'; });
  var inYear = active.filter(function (d) { return String(d.Date).slice(0, 4) === year; });
  var totalYear = inYear.reduce(function (a, d) { return a + (d.Total || 0); }, 0);
  var outstanding = active.reduce(function (a, d) { return a + Math.max(0, (d.Total || 0) - (paid[d.DocNo] || 0)); }, 0);
  var history = docs.sort(function (a, b) { return a.Date < b.Date ? 1 : a.Date > b.Date ? -1 : (a.DocNo < b.DocNo ? 1 : -1); })
    .map(function (d) {
      return { DocNo: d.DocNo, Type: d.Type, Entity: d.Entity, Date: d.Date, Total: d.Total, Status: d.Status,
        Paid: paid[d.DocNo] || 0, PayStatus: Order.payStatus(d.Total, paid[d.DocNo] || 0), Pending: pending[d.DocNo] || 0 };
    });
  return Perm.stripCost({ customer: clean_(customer), totalYear: round2_(totalYear), orders: inYear.length,
    avg: inYear.length ? round2_(totalYear / inYear.length) : 0, outstanding: round2_(outstanding),
    lastDate: active.length ? history.filter(function (h) { return h.Status !== 'CANCELLED'; })[0].Date : '', history: history }, s);
}

/** {CustomerID: {totalYear, outstanding}} over the SO/CO documents the user can see. */
/** Cached front door (see cachedRead_ in Db.js). */
function listCustomerTotals(token, year) {
  var s = requireAuth_(token);
  return cachedRead_(s, 'listCustomerTotals', [year], function () { return listCustomerTotalsRaw_(token, year); });
}
function listCustomerTotalsRaw_(token, year) {
  var s = requireAuth_(token);
  year = String(year || todayBkk_().slice(0, 4));
  var paid = paidByDoc_(), out = {};
  getRows_('Sales').forEach(function (d) {
    if (d.Status === 'CANCELLED' || (d.Type !== 'SO' && d.Type !== 'CO') || !Perm.canSee(s, d.Entity) || !d.CustomerID) return;
    var o = out[d.CustomerID] || (out[d.CustomerID] = { totalYear: 0, outstanding: 0 });
    if (String(d.Date).slice(0, 4) === year) o.totalYear = round2_(o.totalYear + (d.Total || 0));
    o.outstanding = round2_(o.outstanding + Math.max(0, (d.Total || 0) - (paid[d.DocNo] || 0)));
  });
  return out;
}

/** {DocNo: Σ payment amount} */
function paidByDoc_() {
  var m = {};
  getRows_('Payments').forEach(function (p) { m[p.DocNo] = round2_((m[p.DocNo] || 0) + (p.Amount || 0)); });
  return m;
}
