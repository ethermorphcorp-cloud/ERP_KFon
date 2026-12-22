// Sheet I/O. Every table is described in SCHEMA (Schema.js).
// Columns in NUM_COLS_ are numbers ('' reads as null), BOOL_COLS_ are booleans,
// everything else is stored as plain text ('@'), so dates stay 'yyyy-MM-dd' strings
// and phone / tax / hash values never lose leading zeros.
var NUM_COLS_ = ['BottlesPerBox','MinStock','StdCost','KFon','R1','R3','R5','R10','R15','R20','OtherCost','T1','T3','T5','T10','T15','T20','T_7','T_8','T_9','T_10','R_7','R_8','R_9','R_10',
  'Total','Qty','UnitCost','BottlesIn','BottlesLeft','CostPerBottle','Bottles','CountedBottles','Subtotal','Discount','CostTotal',
  'UnitPrice','Amount','PerUnit','LineNo','FailCount','LockedUntil','LastSeq','QtyRecv','ShippingFee','Price'];
var BOOL_COLS_ = ['Active','CompanyAccess','MustChangePwd','VatIncluded','ClinicBorrow','NoCommission'];   // NoCommission: blank (old rows) = earns commission

var _ss_ = null, _sheets_ = {}, _rowsCache_ = {};

function getSS_() {
  if (_ss_) return _ss_;
  var id = PropertiesService.getScriptProperties().getProperty(CONFIG.PROPS.SPREADSHEET_ID) || CONFIG.SPREADSHEET_ID;
  _ss_ = SpreadsheetApp.openById(id);
  return _ss_;
}

function colFormat_(h) { return NUM_COLS_.indexOf(h) > -1 || BOOL_COLS_.indexOf(h) > -1 ? 'General' : '@'; }

function ensureSheet_(ss, name) {
  var headers = SCHEMA[name];
  var sh = ss.getSheetByName(name) || ss.insertSheet(name);
  var first = sh.getRange(1, 1, 1, headers.length).getValues()[0];
  if (headers.some(function (h, i) { return first[i] !== h; })) {
    sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold').setBackground('#e3f3f1');
    sh.setFrozenRows(1);
    var rows = Math.max(sh.getMaxRows(), 1000);
    headers.forEach(function (h, i) { sh.getRange(2, i + 1, rows - 1, 1).setNumberFormat(colFormat_(h)); });
  }
  return sh;
}

function getSheet_(name) {
  if (_sheets_[name]) return _sheets_[name];
  if (!SCHEMA[name]) throw new Error('ไม่รู้จักตาราง: ' + name);
  var ss = getSS_(), sh = ss.getSheetByName(name);
  if (!sh || sh.getLastColumn() < SCHEMA[name].length) sh = ensureSheet_(ss, name);
  _sheets_[name] = sh;
  return sh;
}

function readCell_(h, v) {
  if (NUM_COLS_.indexOf(h) > -1) return v === '' || v === null ? null : Number(v);
  if (BOOL_COLS_.indexOf(h) > -1) return v === true || String(v).toUpperCase() === 'TRUE';
  if (Object.prototype.toString.call(v) === '[object Date]') return Utilities.formatDate(v, CONFIG.TZ, 'yyyy-MM-dd');
  return v === null || v === undefined ? '' : String(v);
}

function writeCell_(h, v) {
  if (v === null || v === undefined) return '';
  if (BOOL_COLS_.indexOf(h) > -1) return v === true || String(v).toUpperCase() === 'TRUE';
  if (NUM_COLS_.indexOf(h) > -1) return v === '' ? '' : Number(v);
  return String(v);
}

/** All data rows as objects keyed by header, plus `_row` (1-based sheet row). Cached per request; writes clear it. */
function getRows_(name) {
  if (!_rowsCache_[name]) {
    var sh = getSheet_(name), headers = SCHEMA[name];
    var last = sh.getLastRow(), rows = [];
    if (last >= 2) {
      var values = sh.getRange(2, 1, last - 1, headers.length).getValues();
      for (var r = 0; r < values.length; r++) {
        if (values[r][0] === '' || values[r][0] === null) continue;
        var o = { _row: r + 2 };
        for (var c = 0; c < headers.length; c++) o[headers[c]] = readCell_(headers[c], values[r][c]);
        rows.push(o);
      }
    }
    _rowsCache_[name] = rows;
  }
  return _rowsCache_[name].map(function (x) { return Object.assign({}, x); });
}

function rowArray_(name, obj) {
  return SCHEMA[name].map(function (h) { return writeCell_(h, obj[h]); });
}

function appendRows_(name, objs) {
  if (!objs || !objs.length) return;
  var sh = getSheet_(name), headers = SCHEMA[name];
  var range = sh.getRange(sh.getLastRow() + 1, 1, objs.length, headers.length);
  range.setNumberFormats(objs.map(function () { return headers.map(colFormat_); }));
  range.setValues(objs.map(function (o) { return rowArray_(name, o); }));
  delete _rowsCache_[name];
}

/** Writes whole rows back by their `_row`: one setValues per run of adjacent rows (a bill's lines sit together). */
function writeRows_(name, rows) {
  if (!rows || !rows.length) return;
  rows.forEach(function (r) { if (!r._row) throw new Error('writeRows_: missing _row'); });
  var sh = getSheet_(name), headers = SCHEMA[name];
  RowRuns.contiguous(rows).forEach(function (run) {
    sh.getRange(run.start, 1, run.rows.length, headers.length).setValues(run.rows.map(function (r) { return rowArray_(name, r); }));
  });
  delete _rowsCache_[name];
}

/** Merges `patch` into every row whose idCol equals id. Returns the number of rows changed. */
function updateWhere_(name, idCol, id, patch) {
  var hits = getRows_(name).filter(function (r) { return String(r[idCol]) === String(id); });
  hits.forEach(function (r) { Object.assign(r, patch); });
  writeRows_(name, hits);
  return hits.length;
}

/** Deletes rows matching pred: one deleteRows per run of adjacent rows, bottom-up so row numbers stay valid. */
function deleteWhere_(name, pred) {
  var sh = getSheet_(name);
  var hits = getRows_(name).filter(pred).map(function (r) { return r._row; });
  RowRuns.deleteRuns(hits).forEach(function (run) { sh.deleteRows(run.start, run.count); });
  delete _rowsCache_[name];
  return hits.length;
}

/** Next number for a counter key. Call inside withLock_. */
function nextSeq_(key) {
  var found = getRows_('Counters').filter(function (r) { return r.Key === key; })[0];
  var next = found ? Number(found.LastSeq) + 1 : 1;
  if (found) { found.LastSeq = next; writeRows_('Counters', [found]); }
  else appendRows_('Counters', [{ Key: key, LastSeq: next }]);
  return next;
}

/** Reserves n consecutive numbers for a counter key in one write; returns the first. Call inside withLock_. */
function nextSeqN_(key, n) {
  var found = getRows_('Counters').filter(function (r) { return r.Key === key; })[0];
  var first = found ? Number(found.LastSeq) + 1 : 1;
  if (found) { found.LastSeq = first + n - 1; writeRows_('Counters', [found]); }
  else appendRows_('Counters', [{ Key: key, LastSeq: first + n - 1 }]);
  return first;
}

/** Appends stock moves, numbering them MV-0000001… Each move: {Entity, SKU, LotID, Bottles(signed), Type, RefDoc}. */
function addMoves_(moves) {
  if (!moves.length) return;
  var first = nextSeqN_('MOVE', moves.length), now = nowBkk_();
  appendRows_('StockMoves', moves.map(function (m, i) {
    return { MoveID: 'MV-' + DocNo.pad(first + i, 7), Date: m.Date || now, Entity: m.Entity, SKU: m.SKU, LotID: m.LotID, Bottles: m.Bottles, Type: m.Type, RefDoc: m.RefDoc };
  }));
}

/** Runs fn while holding the script lock; drops the per-request row cache first so reads are fresh. */
function withLock_(fn) {
  var lock = LockService.getScriptLock(), t0 = Date.now();
  if (!lock.tryLock(30000)) { console.warn('[' + entryFn_() + '] lock busy after 30s'); throw new Error('ระบบกำลังบันทึกรายการอื่น กรุณาลองใหม่อีกครั้ง'); }
  var t1 = Date.now();
  try {
    _rowsCache_ = {};
    var out = fn();
    SpreadsheetApp.flush();
    bumpDataVer_();
    return out;
  } finally {
    lock.releaseLock();
    console.log('[' + entryFn_() + '] lock wait=' + (t1 - t0) + 'ms hold=' + (Date.now() - t1) + 'ms');
  }
}

function todayBkk_() { return Utilities.formatDate(new Date(), CONFIG.TZ, 'yyyy-MM-dd'); }
function nowBkk_() { return Utilities.formatDate(new Date(), CONFIG.TZ, 'yyyy-MM-dd HH:mm:ss'); }
/** 'YYYYMM' of the save time in Bangkok: document numbers follow when they are taken. */
function ymNow_() { return DocNo.ymBangkok(new Date()); }
function round2_(n) { return Math.round((Number(n) || 0) * 100) / 100; }
function uuid_() { return Utilities.getUuid(); }

/* ---- read cache ----
 * DATA_VER changes on every write (withLock_), so a cached read can never outlive the data it came from.
 * Keys carry the user (permissions strip cost per user), today's date (overdue flags) and the arguments.
 * Sheets edited by hand show up within READ_TTL_. Values over CacheService's 100 KB limit are simply not cached. */
var READ_TTL_ = 600;
function dataVer_() {
  var c = CacheService.getScriptCache(), v = c.get('DATA_VER');
  if (!v) { v = String(Date.now()); c.put('DATA_VER', v, 21600); }
  return v;
}
function bumpDataVer_() { try { CacheService.getScriptCache().put('DATA_VER', String(Date.now()), 21600); } catch (e) { /* cache down: reads go to the sheet */ } }

/* ---- named caches (MASTER, SETTINGS, BACKUP_STATUS) ----
 * Key = name + APP_VERSION + a generation. The generation (GEN_<name>) carries no version, so clearing from one
 * version, e.g. production, also reaches another running at the same time, e.g. /dev right after a push.
 * Clear with bumpGen_(name); never cache.remove() a named key (that only reaches the caller's own version). */
var _gen_ = {};   // per execution
function genOf_(name) {
  if (_gen_[name]) return _gen_[name];
  var v = '';
  try {
    var c = CacheService.getScriptCache(), k = 'GEN_' + name;
    v = c.get(k);
    if (!v) { v = newGen_(); c.put(k, v, 21600); }
  } catch (e) { v = newGen_(); /* cache down: a fresh generation = a miss, never stale */ }
  return (_gen_[name] = v);
}
function newGen_() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }   // unique even for two bumps in one ms
function bumpGen_(name) {
  var v = newGen_();
  _gen_[name] = v;
  try { CacheService.getScriptCache().put('GEN_' + name, v, 21600); } catch (e) { /* cache down: entries expire on their TTL */ }
}
function cacheKey_(name) { return name + '_' + APP_VERSION + '_' + genOf_(name); }

function cachedRead_(s, name, args, fn) {
  var cache = null, key = '';
  try {
    cache = CacheService.getScriptCache();
    var raw = [APP_VERSION, s.userId, s.role, s.companyAccess ? 1 : 0, dataVer_(), todayBkk_(), JSON.stringify(args || [])].join('|');
    key = 'RD_' + name + '_' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, raw, Utilities.Charset.UTF_8));
    var hit = cache.get(key);
    if (hit) { console.log('[' + name + '] cache hit'); return JSON.parse(hit); }
  } catch (e) { cache = null; console.warn('[' + name + '] cache unavailable: ' + e.message); }
  var t0 = Date.now(), out = fn(), json = JSON.stringify(out), note = 'cached';
  if (cache) { try { cache.put(key, json, READ_TTL_); } catch (e) { note = 'NOT cached (' + json.length + ' chars, over the 100 KB limit?)'; } }
  console.log('[' + name + '] cache miss ' + (Date.now() - t0) + 'ms ' + json.length + ' chars, ' + note);
  return out;
}
