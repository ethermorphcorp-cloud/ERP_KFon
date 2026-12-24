// Price storage: CO cost / retail tiers / ขาย K.Fon, FON other-vendor cost, FON tiered sale prices, admin commission.
// Tier slots 1..10, positional (the column names are historical: slot 4 is T10 whatever tier 4 is).
var T_COLS_ = ['T1', 'T3', 'T5', 'T10', 'T15', 'T20', 'T_7', 'T_8', 'T_9', 'T_10'];
var R_COLS_ = ['R1', 'R3', 'R5', 'R10', 'R15', 'R20', 'R_7', 'R_8', 'R_9', 'R_10'];

function cells_(row, cols) { return cols.map(function (c) { return row && row[c] !== null && row[c] !== undefined && row[c] !== '' ? Number(row[c]) : null; }); }
function setCells_(row, cols, cells) { cols.forEach(function (c, i) { var v = cells ? cells[i] : null; row[c] = v === null || v === undefined || v === '' || isNaN(Number(v)) ? '' : Number(v); }); }
function allEmpty_(cells) { return !cells || cells.every(function (v) { return v === null || v === undefined || v === '' || isNaN(Number(v)); }); }
function checkUnit_(u) { if (u !== 'box' && u !== 'bottle') throw new Error('หน่วยไม่ถูกต้อง'); }
function checkCells_(cells) {
  (cells || []).forEach(function (v) { if (v !== null && v !== undefined && v !== '' && !(Number(v) >= 0)) throw new Error('ราคาต้องเป็นตัวเลขไม่ติดลบ'); });
}
/** Search text matches SKU, product name, Brand name or Product group name. */
function matchQ_(p, q) {
  q = String(q || '').trim().toLowerCase();
  if (!q) return true;
  var b = byKeyOf_(getRows_('Brands'), 'ID')[p.BrandID], g = byKeyOf_(getRows_('ProductGroups'), 'ID')[p.GroupID];
  return [p.SKU, p.Name, b ? b.Name : '', g ? g.Name : ''].join(' ').toLowerCase().indexOf(q) > -1;
}
function activeProducts_(owner) {
  return getRows_('Products').filter(function (p) { return p.Active !== false && (!owner || p.StockOwner === owner); })
    .sort(function (a, b) { return String(a.GroupID).localeCompare(String(b.GroupID)) || a.SKU.localeCompare(b.SKU); });
}

/* ---------- CO ---------- */
function getCoPrices(token, q, unit) {
  var s = requireAuth_(token);
  Perm.assert(Perm.seesCost(s, 'CO'), 'ไม่มีสิทธิ์ดูราคาทุนบริษัท');
  var byKey = {};
  getRows_('CoPrices').forEach(function (r) { byKey[r.SKU + '|' + r.Unit] = r; });
  var out = [];
  activeProducts_('CO').filter(function (p) { return matchQ_(p, q); }).forEach(function (p) {
    (unit ? [unit] : ['box', 'bottle']).forEach(function (u) {
      var r = byKey[p.SKU + '|' + u] || {};
      out.push({ SKU: p.SKU, Name: p.Name, GroupID: p.GroupID, Unit: u, StdCost: r.StdCost === undefined ? null : r.StdCost,
        KFon: r.KFon === undefined ? null : r.KFon, retail: cells_(r, R_COLS_) });
    });
  });
  return out;
}

function getRetailPrices(token, unit) {
  var s = requireAuth_(token);
  Perm.assert(Perm.canSee(s, 'CO'), 'ไม่มีสิทธิ์ดูราคาบริษัท');
  var byKey = {};
  getRows_('CoPrices').forEach(function (r) { byKey[r.SKU + '|' + r.Unit] = r; });
  var out = [];
  activeProducts_('CO').forEach(function (p) {
    (unit ? [unit] : ['box', 'bottle']).forEach(function (u) {
      out.push({ SKU: p.SKU, Name: p.Name, GroupID: p.GroupID, BrandID: p.BrandID, Unit: u, retail: cells_(byKey[p.SKU + '|' + u], R_COLS_) });
    });
  });
  return out;
}

function saveCoPrices(token, rows) {
  var s = requireAuth_(token);
  Perm.assert(Perm.canEditPrices(s, 'CO'), 'ไม่มีสิทธิ์ตั้งราคาบริษัท');
  var owner = byKeyOf_(getRows_('Products'), 'SKU');
  (rows || []).forEach(function (r) {
    checkUnit_(r.Unit);
    if (!owner[r.SKU] || owner[r.SKU].StockOwner !== 'CO') throw new Error('สินค้า ' + r.SKU + ' ไม่ใช่สินค้าบริษัท');
    checkCells_([r.StdCost, r.KFon].concat(r.retail || []));
  });
  return withLock_(function () {
    var existing = {}, upd = [], add = [];
    getRows_('CoPrices').forEach(function (r) { existing[r.SKU + '|' + r.Unit] = r; });
    (rows || []).forEach(function (r) {
      var row = existing[r.SKU + '|' + r.Unit] || { SKU: r.SKU, Unit: r.Unit };
      if (r.StdCost !== undefined) row.StdCost = r.StdCost === null || r.StdCost === '' ? '' : Number(r.StdCost);
      if (r.KFon !== undefined) row.KFon = r.KFon === null || r.KFon === '' ? '' : Number(r.KFon);
      if (r.retail !== undefined) setCells_(row, R_COLS_, r.retail);
      (row._row ? upd : add).push(row);
    });
    writeRows_('CoPrices', upd);
    appendRows_('CoPrices', add);
    return { saved: upd.length + add.length };
  });
}

/* ---------- FON sale prices ---------- */
function getFonPriceMatrix(token, o) {
  requireAuth_(token);
  o = o || {};
  checkUnit_(o.unit);
  if (!o.groupId) throw new Error('กรุณาเลือก Sale group');
  var mine = {}, grp = {};
  var own = o.agentId ? 'A:' + o.agentId : 'G:' + o.groupId;
  getRows_('FonPrices').forEach(function (r) {
    if (r.Unit !== o.unit) return;
    if (r.Scope === own) mine[r.SKU] = r;
    if (o.agentId && r.Scope === 'G:' + o.groupId) grp[r.SKU] = r;
  });
  return activeProducts_(null).filter(function (p) { return matchQ_(p, o.q); }).map(function (p) {
    return { SKU: p.SKU, Name: p.Name, GroupID: p.GroupID, StockOwner: p.StockOwner,
      own: cells_(mine[p.SKU], T_COLS_), inherited: o.agentId ? cells_(grp[p.SKU], T_COLS_) : cells_(null, T_COLS_) };
  });
}

/** Price list for a warehouse (W:, คุณฝน's products) or customer-type (C:, company products) scope: own cells, and the Standard
 *  price (CoPrices R*) as what a blank cell falls back to. */
function getScopePrices(token, o) {
  var s = requireAuth_(token);
  o = o || {};
  checkUnit_(o.unit);
  if (o.scope === 'S:FON') return getFonStdPrices_(s, o);
  checkScope_(o.scope);
  var w = /^W:/.test(o.scope);
  Perm.assert(Perm.canSee(s, w ? 'FON' : 'CO'), 'ไม่มีสิทธิ์ดูราคานี้');
  var mine = {}, std = {};
  getRows_('FonPrices').forEach(function (r) { if (r.Scope === o.scope && r.Unit === o.unit) mine[r.SKU] = r; });
  getRows_('CoPrices').forEach(function (r) { if (r.Unit === o.unit) std[r.SKU] = r; });
  return activeProducts_(w ? 'FON' : 'CO').filter(function (p) { return matchQ_(p, o.q); }).map(function (p) {
    return { SKU: p.SKU, Name: p.Name, GroupID: p.GroupID, StockOwner: p.StockOwner, own: cells_(mine[p.SKU], T_COLS_), inherited: cells_(std[p.SKU], R_COLS_) };
  });
}

/* Standard price of คุณฝน's own products: the same CoPrices R* cells as the company's Standard (one Standard step for every
 * product), edited from ราคา › คุณฝน › ราคา Standard. Scope 'S:FON' in getScopePrices; saved with saveStdPrices. */
function getFonStdPrices_(s, o) {
  Perm.assert(Perm.canSee(s, 'FON'), 'ไม่มีสิทธิ์ดูราคานี้');
  var std = {};
  getRows_('CoPrices').forEach(function (r) { if (r.Unit === o.unit) std[r.SKU] = r; });
  return activeProducts_('FON').filter(function (p) { return matchQ_(p, o.q); }).map(function (p) {
    return { SKU: p.SKU, Name: p.Name, GroupID: p.GroupID, StockOwner: p.StockOwner, own: cells_(std[p.SKU], R_COLS_), inherited: cells_(null, R_COLS_) };
  });
}
function saveStdPrices(token, unit, rows) {
  var s = requireAuth_(token);
  Perm.assert(Perm.canEditPrices(s, 'FON'), 'เฉพาะ Super admin ตั้งราคาคุณฝนได้');
  checkUnit_(unit);
  var owner = byKeyOf_(getRows_('Products'), 'SKU');
  (rows || []).forEach(function (r) {
    if (!owner[r.SKU] || owner[r.SKU].StockOwner !== 'FON') throw new Error('สินค้า ' + r.SKU + ' ไม่ใช่สินค้าสต๊อก' + stockName_('FON'));
    checkCells_(r.cells);
  });
  return withLock_(function () {
    var existing = {}, upd = [], add = [];
    getRows_('CoPrices').forEach(function (r) { if (r.Unit === unit) existing[r.SKU] = r; });
    (rows || []).forEach(function (r) {
      var row = existing[r.SKU];
      if (!row && allEmpty_(r.cells)) return;
      row = row || { SKU: r.SKU, Unit: unit };
      setCells_(row, R_COLS_, r.cells);
      (row._row ? upd : add).push(row);
    });
    writeRows_('CoPrices', upd);
    appendRows_('CoPrices', add);
    return { saved: upd.length + add.length };
  });
}

/** Layers a bill's product line is priced from, in order: [warehouse, Sale (A over G) or customer type, Standard].
 *  The warehouse layer only applies to คุณฝน's own stock taken from a warehouse (not clinic-borrowed lines). */
function loadPriceLayers_(type, groupId, agentId, custType) {
  var wh = {}, mid = {}, std = loadRetailRows_(), ag = {}, gr = {};
  getRows_('FonPrices').forEach(function (r) {
    var k = r.SKU + '|' + r.Unit, sc = String(r.Scope || '');
    if (sc.indexOf('W:') === 0) { (wh[sc.slice(2)] = wh[sc.slice(2)] || {})[k] = cells_(r, T_COLS_); return; }
    if (type === 'SO' && agentId && sc === 'A:' + agentId) ag[k] = cells_(r, T_COLS_);
    if (type === 'SO' && groupId && sc === 'G:' + groupId) gr[k] = cells_(r, T_COLS_);
    if (type === 'CO' && custType && sc === 'C:' + custType) mid[k] = cells_(r, T_COLS_);
  });
  if (type === 'SO') Object.keys(ag).concat(Object.keys(gr)).forEach(function (k) { mid[k] = Pricing.mergeRow(ag[k] || null, gr[k] || null); });
  return { wh: wh, mid: mid, std: std };
}
function whOfLine_(l, p) { return p && p.StockOwner === 'FON' && !l.ClinicBorrow ? (l.WhID || Warehouse.DEFAULT) : ''; }

/** For the new-bill price preview: {box: {sku: {wh: {whId: cells}, mid: cells, std: cells}}, bottle: …}. */
function getSalePriceLayers(token, o) {
  var s = requireAuth_(token);
  o = o || {};
  var type = o.type === 'CO' ? 'CO' : 'SO';
  Perm.assert(Perm.canSee(s, type === 'SO' ? 'FON' : 'CO'), 'ไม่มีสิทธิ์ดูราคานี้');
  var L = loadPriceLayers_(type, o.groupId, o.agentId, o.custType), out = { box: {}, bottle: {} }, kfon = type === 'SO' ? loadKFon_() : {};
  activeProducts_(null).forEach(function (p) {
    ['box', 'bottle'].forEach(function (u) {
      var k = p.SKU + '|' + u, w = {};
      Object.keys(L.wh).forEach(function (id) { if (L.wh[id][k]) w[id] = L.wh[id][k]; });
      out[u][p.SKU] = { wh: w, mid: L.mid[k] || null, std: L.std[k] || null, kf: kfon[k] !== undefined };   // kf: has a ราคาขาย K.Fon (company stock on a คุณฝน bill)
    });
  });
  return out;
}

/** Counts of products with their own prices per scope, for the Sale lists. */
function getFonPriceCounts(token) {
  requireAuth_(token);
  var out = {}, seen = {};
  getRows_('FonPrices').forEach(function (r) {
    var k = r.Scope + '|' + r.SKU;
    if (seen[k]) return;
    seen[k] = 1;
    out[r.Scope] = (out[r.Scope] || 0) + 1;
  });
  return out;
}

/* Price scopes in FonPrices: G:<Sale group> / A:<Sale> (คุณฝน's bills), W:<warehouse> (one sub-warehouse's own price),
 * C:<customer type> (company bills by customer type). Bills look a price up step by step: W → (A/G or C) → Standard (CoPrices R*). */
function checkScope_(scope) {
  var m = String(scope || '').match(/^([GAWC]):(.+)$/);
  if (!m) throw new Error('scope ไม่ถูกต้อง');
  if (m[1] === 'W') { if (!getRows_('Warehouses').some(function (w) { return w.ID === m[2]; })) throw new Error('ไม่พบคลัง ' + m[2]); return; }
  if (m[1] === 'C') { if (customerTypes_().indexOf(m[2]) < 0) throw new Error('ไม่พบประเภทลูกค้า ' + m[2]); return; }
  var ok = m[1] === 'G' ? getRows_('SaleGroups').some(function (g) { return g.GroupID === m[2]; })
    : getRows_('SaleAgents').some(function (a) { return a.AgentID === m[2]; });
  if (!ok) throw new Error('ไม่พบ ' + (m[1] === 'G' ? 'Sale group' : 'Sale') + ' ' + m[2]);
}

function saveFonPrices(token, o) {
  var s = requireAuth_(token);
  o = o || {};
  var coScope = /^C:/.test(String(o.scope || ''));
  Perm.assert(Perm.canEditPrices(s, coScope ? 'CO' : 'FON'), coScope ? 'ไม่มีสิทธิ์ตั้งราคาบริษัท' : 'เฉพาะ Super admin ตั้งราคาคุณฝนได้');
  checkUnit_(o.unit);
  checkScope_(o.scope);
  (o.rows || []).forEach(function (r) { checkCells_(r.cells); });
  return withLock_(function () {
    var existing = {};
    getRows_('FonPrices').forEach(function (r) { if (r.Scope === o.scope && r.Unit === o.unit) existing[r.SKU] = r; });
    var upd = [], add = [], del = {};
    (o.rows || []).forEach(function (r) {
      var row = existing[r.SKU];
      if (allEmpty_(r.cells)) { if (row) del[r.SKU] = 1; return; }
      row = row || { Scope: o.scope, SKU: r.SKU, Unit: o.unit };
      setCells_(row, T_COLS_, r.cells);
      (row._row ? upd : add).push(row);
    });
    writeRows_('FonPrices', upd);
    appendRows_('FonPrices', add);
    var removed = Object.keys(del).length ? deleteWhere_('FonPrices', function (r) { return r.Scope === o.scope && r.Unit === o.unit && del[r.SKU]; }) : 0;
    return { saved: upd.length + add.length, removed: removed };
  });
}

/** Replaces toScope's rows for this unit with a copy of fromScope's. */
function copyFonPrices(token, fromScope, toScope, unit) {
  var s = requireAuth_(token);
  Perm.assert(Perm.canEditPrices(s, 'FON'), 'เฉพาะ Super admin ตั้งราคาคุณฝนได้');
  checkUnit_(unit); checkScope_(fromScope); checkScope_(toScope);
  if (fromScope === toScope) throw new Error('เลือกแหล่งที่ต่างจากปลายทาง');
  return withLock_(function () {
    var src = getRows_('FonPrices').filter(function (r) { return r.Scope === fromScope && r.Unit === unit; });
    deleteWhere_('FonPrices', function (r) { return r.Scope === toScope && r.Unit === unit; });
    appendRows_('FonPrices', src.map(function (r) { var c = clean_(r); c.Scope = toScope; return c; }));
    return { copied: src.length };
  });
}

/* ---------- FON costs ---------- */
function getFonCosts(token, q) {
  var s = requireAuth_(token);
  Perm.assert(Perm.seesCost(s, 'FON'), 'ไม่มีสิทธิ์ดูต้นทุนคุณฝน');
  var kfon = {}, other = {};
  getRows_('CoPrices').forEach(function (r) { kfon[r.SKU + '|' + r.Unit] = r.KFon; });
  getRows_('FonCosts').forEach(function (r) { other[r.SKU + '|' + r.Unit] = r.OtherCost; });
  var out = [];
  activeProducts_(null).filter(function (p) { return matchQ_(p, q); }).forEach(function (p) {
    ['box', 'bottle'].forEach(function (u) {
      var k = p.SKU + '|' + u;
      out.push({ SKU: p.SKU, Name: p.Name, GroupID: p.GroupID, StockOwner: p.StockOwner, Unit: u,
        KFon: kfon[k] === undefined ? null : kfon[k], OtherCost: other[k] === undefined ? null : other[k] });
    });
  });
  return out;
}

function saveFonCosts(token, rows) {
  var s = requireAuth_(token);
  Perm.assert(Perm.canEditPrices(s, 'FON'), 'เฉพาะ Super admin');
  (rows || []).forEach(function (r) { checkUnit_(r.Unit); checkCells_([r.OtherCost]); });
  return withLock_(function () {
    var existing = {}, upd = [], add = [];
    getRows_('FonCosts').forEach(function (r) { existing[r.SKU + '|' + r.Unit] = r; });
    (rows || []).forEach(function (r) {
      var row = existing[r.SKU + '|' + r.Unit] || { SKU: r.SKU, Unit: r.Unit };
      row.OtherCost = r.OtherCost === null || r.OtherCost === '' ? '' : Number(r.OtherCost);
      (row._row ? upd : add).push(row);
    });
    writeRows_('FonCosts', upd);
    appendRows_('FonCosts', add);
    return { saved: upd.length + add.length };
  });
}

/* ---------- Commission rates ---------- */
function getCommissionRates(token, unit) {
  var s = requireAuth_(token);
  Perm.assert(s.role === 'super', 'เฉพาะ Super admin');
  checkUnit_(unit);
  var by = {};
  getRows_('CommissionRates').forEach(function (r) { if (r.Unit === unit) by[r.GroupID] = r; });
  var rows = getRows_('ProductGroups').filter(function (g) { return g.Active !== false; })
    .map(function (g) { return { GroupID: g.ID, Name: g.Name, cells: cells_(by[g.ID], T_COLS_) }; });
  // products without a Product group have their own rate row, keyed SKU:<sku> (Pricing.groupKey)
  getRows_('Products').filter(function (p) { return p.Active !== false && !p.GroupID; }).forEach(function (p) {
    var k = Pricing.groupKey(p);
    rows.push({ GroupID: k, Name: p.Name + ' (ไม่มี Product group)', SKU: p.SKU, cells: cells_(by[k], T_COLS_) });
  });
  return rows;
}

function saveCommissionRates(token, unit, rows) {
  var s = requireAuth_(token);
  Perm.assert(s.role === 'super', 'เฉพาะ Super admin');
  checkUnit_(unit);
  (rows || []).forEach(function (r) { checkCells_(r.cells); });
  return withLock_(function () {
    var existing = {}, upd = [], add = [], del = {};
    getRows_('CommissionRates').forEach(function (r) { if (r.Unit === unit) existing[r.GroupID] = r; });
    (rows || []).forEach(function (r) {
      var row = existing[r.GroupID];
      if (allEmpty_(r.cells)) { if (row) del[r.GroupID] = 1; return; }
      row = row || { GroupID: r.GroupID, Unit: unit };
      setCells_(row, T_COLS_, r.cells);
      (row._row ? upd : add).push(row);
    });
    writeRows_('CommissionRates', upd);
    appendRows_('CommissionRates', add);
    if (Object.keys(del).length) deleteWhere_('CommissionRates', function (r) { return r.Unit === unit && del[r.GroupID]; });
    return { saved: upd.length + add.length };
  });
}

/* ---------- tier lists per Product group ---------- */
/** {groupId: [mins], 'groupId|unit': [mins]} for the groups that have their own list (others use Pricing.DEFAULT_TIERS).
 *  A unit's own list wins over the group's shared one (Pricing.tiersFor). */
function loadTiers_() {
  var out = {};
  getRows_('PriceTiers').forEach(function (r) { try { out[r.Unit ? r.GroupID + '|' + r.Unit : r.GroupID] = Pricing.normTiers(r.Mins); } catch (e) { /* a broken row falls back to the default */ } });
  return out;
}
/** Every active Product group with its tiers for one unit (none = the shared list); custom = its own list, shared = still one list for both units. */
function getPriceTiers(token, unit) {
  requireAuth_(token);
  if (unit) checkUnit_(unit);
  var t = loadTiers_();
  return getRows_('ProductGroups').filter(function (g) { return g.Active !== false; })
    .map(function (g) { var own = !!(unit && t[g.ID + '|' + unit]); return { GroupID: g.ID, Name: g.Name, mins: Pricing.tiersFor(t, g.ID, unit), custom: own || !!t[g.ID], shared: !own && !!t[g.ID] }; });
}
/** rows: [{GroupID, mins}] (mins null / empty = back to the default). unit box / bottle saves that unit's own list: a group's
 *  shared list is first split into one per unit so the other unit keeps its tiers. No unit = one list for both units.
 *  Super admin only: tiers drive every price and commission. */
function savePriceTiers(token, rows, unit) {
  var s = requireAuth_(token);
  Perm.assert(s.role === 'super', 'เฉพาะ Super admin ตั้งขั้นบันไดได้');
  if (unit) { checkUnit_(unit); return saveUnitTiers_(rows, unit); }
  var groups = byKeyOf_(getRows_('ProductGroups'), 'ID'), def = Pricing.DEFAULT_TIERS.join(',');
  var clean = (rows || []).map(function (r) {
    if (!groups[r.GroupID]) throw new Error('ไม่พบ Product group ' + r.GroupID);
    var empty = r.mins === null || r.mins === undefined || (Array.isArray(r.mins) && !r.mins.length) || String(r.mins).trim() === '';
    var mins = empty ? null : Pricing.normTiers(r.mins);
    if (mins && mins.join(',') === def) mins = null;   // the default needs no row
    return { GroupID: r.GroupID, mins: mins };
  });
  return withLock_(function () {
    var existing = {}, upd = [], add = [], del = {};
    getRows_('PriceTiers').forEach(function (r) { existing[r.GroupID] = r; });
    clean.forEach(function (r) {
      var row = existing[r.GroupID];
      if (!r.mins) { if (row) del[r.GroupID] = 1; return; }
      row = row || { GroupID: r.GroupID };
      row.Mins = r.mins.join(',');
      (row._row ? upd : add).push(row);
    });
    writeRows_('PriceTiers', upd);
    appendRows_('PriceTiers', add);
    if (Object.keys(del).length) deleteWhere_('PriceTiers', function (r) { return del[r.GroupID]; });
    invalidateMaster_();
    return { saved: upd.length + add.length, reset: Object.keys(del).length };
  });
}

function saveUnitTiers_(rows, unit) {
  var groups = byKeyOf_(getRows_('ProductGroups'), 'ID'), def = Pricing.DEFAULT_TIERS.join(','), other = unit === 'box' ? 'bottle' : 'box';
  var clean = (rows || []).map(function (r) {
    if (!groups[r.GroupID]) throw new Error('ไม่พบ Product group ' + r.GroupID);
    var empty = r.mins === null || r.mins === undefined || (Array.isArray(r.mins) && !r.mins.length) || String(r.mins).trim() === '';
    var mins = empty ? null : Pricing.normTiers(r.mins);
    if (mins && mins.join(',') === def) mins = null;
    return { GroupID: r.GroupID, mins: mins };
  });
  return withLock_(function () {
    var by = {}, upd = [], add = [], del = [];
    getRows_('PriceTiers').forEach(function (r) { by[r.GroupID + '|' + (r.Unit || '')] = r; });
    clean.forEach(function (r) {
      var shared = by[r.GroupID + '|'], mine = by[r.GroupID + '|' + unit];
      if (shared) {   // split: the other unit keeps the shared list as its own
        if (!by[r.GroupID + '|' + other]) add.push({ GroupID: r.GroupID, Unit: other, Mins: shared.Mins });
        del.push(shared);
      }
      if (!r.mins) { if (mine) del.push(mine); return; }
      mine = mine || { GroupID: r.GroupID, Unit: unit };
      mine.Mins = r.mins.join(',');
      (mine._row ? upd : add).push(mine);
    });
    writeRows_('PriceTiers', upd);
    appendRows_('PriceTiers', add);
    if (del.length) deleteWhere_('PriceTiers', function (r) { return del.some(function (d) { return d.GroupID === r.GroupID && (d.Unit || '') === (r.Unit || ''); }); });
    invalidateMaster_();
    return { saved: upd.length + add.length, reset: del.length };
  });
}

/* ---------- contexts used by Sales ---------- */
/** {agentRows, groupRows} keyed sku|unit → cells[6]. */
function loadPriceCtx_(groupId, agentId) {
  var agentRows = {}, groupRows = {};
  getRows_('FonPrices').forEach(function (r) {
    if (agentId && r.Scope === 'A:' + agentId) agentRows[r.SKU + '|' + r.Unit] = cells_(r, T_COLS_);
    if (groupId && r.Scope === 'G:' + groupId) groupRows[r.SKU + '|' + r.Unit] = cells_(r, T_COLS_);
  });
  return { agentRows: agentRows, groupRows: groupRows };
}
/** CO retail tiers keyed sku|unit → cells[6]. */
function loadRetailRows_() {
  var out = {};
  getRows_('CoPrices').forEach(function (r) { out[r.SKU + '|' + r.Unit] = cells_(r, R_COLS_); });
  return out;
}
/** ขาย K.Fon keyed sku|unit. */
function loadKFon_() {
  var out = {};
  getRows_('CoPrices').forEach(function (r) { if (r.KFon !== null && r.KFon !== '') out[r.SKU + '|' + r.Unit] = Number(r.KFon); });
  return out;
}
/** Commission rates keyed groupId|unit → cells[6]. */
function loadCommissionRates_() {
  var out = {};
  getRows_('CommissionRates').forEach(function (r) { out[r.GroupID + '|' + r.Unit] = cells_(r, T_COLS_); });
  return out;
}

function byKeyOf_(rows, key) { var m = {}; rows.forEach(function (r) { m[r[key]] = r; }); return m; }
