// Pure: deterministic 3-month demo data (counts and conditions: Dev Plan doc, "Seed data 3 เดือน").
// Prices, commission and lot allocation come from the real engines, so the rows follow the app's rules.
// Every stamp is a historical date from the period; nothing reads the clock.
var SeedGen = (function () {
  var L_ = null;
  function lib_() {
    if (!L_) L_ = {
      Pricing: typeof Pricing !== 'undefined' ? Pricing : require('./Pricing.js'),
      Commission: typeof Commission !== 'undefined' ? Commission : require('./Commission.js'),
      Fifo: typeof Fifo !== 'undefined' ? Fifo : require('./Fifo.js'),
      Order: typeof Order !== 'undefined' ? Order : require('./Order.js'),
      Units: typeof Units !== 'undefined' ? Units : require('./Units.js'),
      DocNo: typeof DocNo !== 'undefined' ? DocNo : require('./DocNo.js'),
      Warehouse: typeof Warehouse !== 'undefined' ? Warehouse : require('./Warehouse.js'),
      SCHEMA: typeof SCHEMA !== 'undefined' ? SCHEMA : require('./Schema.js')
    };
    return L_;
  }

  var N_SO = 360, N_CO = 90;
  var TIERS = [1, 3, 5, 10, 15, 20];
  var RANGES = [[1, 2], [3, 4], [5, 9], [10, 14], [15, 19], [20, 24]];
  var MULT = [1, 0.97, 0.94, 0.91, 0.88, 0.85];
  // product index → popularity; CO 0..13, FON 14..23. 13 = inactive, sold in the first month only.
  var WEIGHTS = [14, 12, 10, 8, 7, 6, 5, 5, 4, 4, 3, 1.5, 1.5, 2, 14, 12, 10, 8, 6, 5, 4, 3, 1.5, 1.5];
  // scarce SKUs get one exact receipt: 'oos' ends at 0 bottles, a number = bottles left (under one box).
  var SCARCE = { 11: 3, 12: 5, 13: 'oos', 22: 'oos', 23: 2 };
  var NO_GROUP_PRICE = { group: 'SG-03', idx: 5, unit: 'bottle' };
  var NO_GROUP = [9, 21];   // one company and one คุณฝน product without a Product group
  var WH_NAMES = ['สต๊อกคลัง', 'สต๊อกคลินิกบางนา', 'สต๊อกคลินิกลาดพร้าว', 'สต๊อกคลินิกพญาไท', 'สต๊อกร้านแยก'];   // = Master.js WAREHOUSE_DEFAULTS_
  var SHIPPING = [['พัสดุแพคเย็น 150', 150], ['พัสดุแพคเย็น 100', 100], ['พัสดุธรรมดา 60', 60], ['INTER รถเย็น 300', 300], ['รถตู้/รถทัวร์ 350', 350],
    ['จัดส่งฟรี', 0], ['Messenger (ระบุยอดเอง)', null], ['ค่าส่ง (รวมส่งแยก) (ระบุยอดเอง)', null]];   // = Master.js SHIPPING_DEFAULTS_   // the one missing FonPrices group row
  var CO_REFILL = { 0: [0, 3, 5], 1: [1, 3, 6], 2: [2, 4, 6], 3: [0], 4: [1], 5: [2], 6: [4], 7: [5], 8: [3], 9: [6], 10: [2] };
  var FON_REFILL = { 14: [0, 2, 4], 15: [1, 3, 4], 16: [1], 17: [0], 18: [2], 19: [3], 20: [4], 21: [2] };
  var CO_REFILL_DAYS = [14, 28, 35, 42, 56, 63, 70], FON_REFILL_DAYS = [14, 28, 42, 56, 70];
  var CO_COST_VAR = [0.02, -0.03, 0.04, 0.05, -0.02, 0.06, 0.03], FON_COST_VAR = [0.03, -0.02, 0.05, 0.04, 0.06];
  var THAI_MONTH = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  var NAMES = ['คุณมาลี', 'คุณสมศรี', 'คุณวิภา', 'คุณอรุณี', 'คุณจันทร์เพ็ญ', 'คุณพรทิพย์', 'คุณสุดารัตน์', 'คุณกมลวรรณ', 'คุณนภา', 'คุณศิริพร',
    'คุณปิยะนุช', 'คุณรัตนา', 'คุณอัมพร', 'คุณวาสนา', 'คุณบุษบา', 'คุณชไมพร', 'คุณกาญจนา', 'คุณดวงใจ', 'คุณเพ็ญศรี', 'คุณสายสุนีย์',
    'คุณอรพิน', 'คุณจิราพร', 'คุณธิดา', 'คุณนันทนา', 'คุณประภา', 'คุณลัดดา', 'คุณสุภาพร', 'คุณอุไร', 'คุณเยาวลักษณ์', 'คุณพิมพ์ชนก',
    'คุณณัฐธิดา', 'คุณกัลยา', 'คุณมยุรี', 'คุณศศิธร', 'คุณทิพวรรณ', 'คุณวรรณา', 'คุณสมใจ', 'คุณเกศินี', 'คุณปราณี', 'คุณรุ่งนภา'];
  var NEW_NAMES = ['คุณแพรวา', 'คุณชลธิชา', 'คุณปวีณา', 'คุณอาภรณ์', 'คุณบงกช'];

  /* ---------- dates (strings 'yyyy-MM-dd'; Date is used for arithmetic only) ---------- */
  function d_(s) { return new Date(s + 'T00:00:00Z'); }
  function add_(s, n) { var d = d_(s); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  function dow_(s) { return d_(s).getUTCDay(); }
  function ym_(s) { return s.slice(0, 4) + s.slice(5, 7); }
  function after_(s) { while (dow_(s) === 0) s = add_(s, 1); return s; }
  function before_(s) { while (dow_(s) === 0) s = add_(s, -1); return s; }
  function min_(a, b) { return a < b ? a : b; }
  function pad_(n, w) { var s = String(n); while (s.length < w) s = '0' + s; return s; }
  function r2_(n) { return Math.round((Number(n) || 0) * 100) / 100; }
  function r5_(n) { return Math.round(n / 5) * 5; }
  function r10_(n) { return Math.round(n / 10) * 10; }
  function sum_(a, f) { return a.reduce(function (s, x) { return s + (f ? f(x) : x); }, 0); }

  function rng_(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function apportion_(total, weights) {
    var s = sum_(weights), raw = weights.map(function (w) { return w / s * total; });
    var out = raw.map(Math.floor), rem = total - sum_(out);
    raw.map(function (r, i) { return { i: i, f: r - Math.floor(r) }; }).sort(function (a, b) { return b.f - a.f || a.i - b.i; })
      .slice(0, rem).forEach(function (x) { out[x.i]++; });
    return out;
  }

  function build(opts) {
    opts = opts || {};
    var X = lib_(), from = opts.from, to = opts.to;
    var pre = { SO: 'SO', CO: 'CO', CS: 'CS', PO: 'PO', EX: 'EX', ADJ: 'ADJ', TRF: 'TRF' };
    Object.keys(opts.prefix || {}).forEach(function (k) { if (opts.prefix[k]) pre[k] = String(opts.prefix[k]); });
    var rnd = rng_(opts.seed === undefined || opts.seed === null ? 1 : Number(opts.seed));
    function int(a, b) { return a + Math.floor(rnd() * (b - a + 1)); }
    function chance(p) { return rnd() < p; }
    function pick(a) { return a[Math.floor(rnd() * a.length)]; }
    function wpick(items, weights) {
      var r = rnd() * sum_(weights);
      for (var i = 0; i < items.length; i++) { r -= weights[i]; if (r < 0) return items[i]; }
      return items[items.length - 1];
    }
    function shuffle(a) {
      a = a.slice();
      for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(rnd() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t; }
      return a;
    }
    function ts(date, h1, h2) { return date + ' ' + pad_(int(h1 || 10, h2 || 17), 2) + ':' + pad_(int(0, 59), 2) + ':00'; }

    /* ---------- calendar ---------- */
    var W = [];
    for (var s = from; s <= to; s = add_(s, 1)) if (dow_(s) !== 0) W.push(s);
    var months = [], mdays = {};
    W.forEach(function (d) { var m = ym_(d); if (!mdays[m]) { mdays[m] = []; months.push(m); } mdays[m].push(d); });
    var lastWork = function (m) { return mdays[m][mdays[m].length - 1]; };
    var last3 = W.slice(-3);
    var firstMonthEnd = lastWork(months[0]);

    /* ---------- master data ---------- */
    var users = [
      { UserID: 'U-001', Name: 'คุณฝน', Username: 'fon', Role: 'super', CompanyAccess: true, Active: true },
      { UserID: 'U-002', Name: 'แอดมินบริษัท', Username: 'co_admin', Role: 'company', CompanyAccess: true, Active: true },
      { UserID: 'U-003', Name: 'พนักงาน 1', Username: 'staff1', Role: 'staff', CompanyAccess: false, Active: true },
      { UserID: 'U-004', Name: 'พนักงาน 2', Username: 'staff2', Role: 'staff', CompanyAccess: true, Active: true },
      { UserID: 'U-005', Name: 'พนักงาน 3', Username: 'staff3', Role: 'staff', CompanyAccess: false, Active: false }];
    users.forEach(function (u) { u.PasswordHash = ''; u.PasswordSalt = ''; u.MustChangePwd = true; u.FailCount = 0; u.LockedUntil = 0; });
    var FON_U = users[0], CO_U = users[1];

    var categories = [{ ID: 'CAT-01', Name: 'เวชสำอาง', Active: true }, { ID: 'CAT-02', Name: 'สกินแคร์', Active: true }, { ID: 'CAT-03', Name: 'อาหารเสริม', Active: true }];
    var brandNames = ['Brand X', 'Brand Y', 'Brand Z', 'Brand W'], brandCodes = ['BX', 'BY', 'BZ', 'BW'];
    var brands = brandNames.map(function (n, i) { return { ID: 'BR-0' + (i + 1), Name: n, Active: true }; });
    var GROUPS = ['PG-01', 'PG-02', 'PG-03', 'PG-04'];
    var groups = GROUPS.map(function (g, i) { return { ID: g, Name: 'Product group ' + 'ABCD'[i], Active: true }; });
    var KIND = ['เซรั่ม', 'ครีม', 'โลชั่น', 'เจล', 'โทนเนอร์', 'วิตามิน'];
    var products = [];
    for (var i = 0; i < 24; i++) {
      var isCo = i < 14;
      products.push({ SKU: brandCodes[i % 4] + '-' + pad_(i + 1, 3), Name: brandNames[i % 4] + ' ' + KIND[i % 6] + ' ' + (i + 1),
        CategoryID: categories[i % 3].ID, BrandID: brands[i % 4].ID, GroupID: GROUPS[isCo ? i % 4 : (i - 14) % 4],
        BottlesPerBox: i % 6 === 5 ? 10 : (i === 7 || i === 20) ? 1 : 8, StockOwner: isCo ? 'CO' : 'FON', Active: i !== 13,
        _i: i, _cost: 80 + int(0, 12) * 10, _w: WEIGHTS[i] });
    }
    NO_GROUP.forEach(function (i) { products[i].GroupID = ''; });   // counted on their own quantity (tiers and commission)
    var bySku = {};
    products.forEach(function (p) { bySku[p.SKU] = p; });
    var CO_IDX = [], FON_IDX = [];
    products.forEach(function (p) { (p.StockOwner === 'CO' ? CO_IDX : FON_IDX).push(p._i); });

    var vendors = [{ VendorID: 'VEN-001', Name: 'บริษัท ฟาร์มาเทรด จำกัด', Phone: '02-111-2233', Active: true },
      { VendorID: 'VEN-002', Name: 'บริษัท เมดิคอส ซัพพลาย จำกัด', Phone: '02-222-3344', Active: true },
      { VendorID: 'VEN-003', Name: 'หจก. บิวตี้ดีลเลอร์', Phone: '081-333-4455', Active: true },
      { VendorID: 'VEN-004', Name: 'ร้าน สกินแคร์โฮลเซล', Phone: '089-444-5566', Active: true }];
    var clinics = [{ ClinicID: 'CL-001', Name: 'คลินิกสวยใส', Active: true }, { ClinicID: 'CL-002', Name: 'คลินิกหมอเก่ง', Active: true },
      { ClinicID: 'CL-003', Name: 'คลินิกผิวดี', Active: true }];
    var warehouses = WH_NAMES.map(function (n, k) { return { ID: 'WH-0' + (k + 1), Name: n, Active: true }; });
    var SUB_WH = warehouses.slice(1).map(function (w) { return w.ID; });
    var shippingRates = SHIPPING.map(function (s, k) { return { ID: 'SHP-' + pad_(k + 1, 2), Name: s[0], Price: s[1], Active: true }; });
    var saleGroups = [{ GroupID: 'SG-01', Name: 'Sale group 1' }, { GroupID: 'SG-02', Name: 'Sale group 2' }, { GroupID: 'SG-03', Name: 'Sale group 3' }];
    var agentNames = ['Sale แพร', 'Sale ต้น', 'Sale นิด', 'Sale บอย', 'Sale ฝ้าย', 'Sale เจ', 'Sale โอ๊ต', 'Sale มิ้นท์'];
    var agents = agentNames.map(function (n, k) {
      return { AgentID: 'AG-00' + (k + 1), Name: n, GroupID: k < 3 ? 'SG-01' : k < 6 ? 'SG-02' : 'SG-03', Active: k !== 7 };
    });
    var agentById = {};
    agents.forEach(function (a) { agentById[a.AgentID] = a; });
    var activeAgents = agents.filter(function (a) { return a.Active; });

    var TYPES = ['ปลีก', 'ปลีก', 'ตัวแทน', 'คลินิก', 'Sale'], TAX_AT = [2, 5, 8, 12, 17, 21, 26, 30];
    function phone() { return '08' + int(1, 9) + '-' + pad_(int(0, 999), 3) + '-' + pad_(int(0, 9999), 4); }
    var customers = NAMES.map(function (n, k) {
      var type = TYPES[k % 5], ag = activeAgents[(k * 3 + int(0, 6)) % activeAgents.length];
      return { CustomerID: 'CUS-' + pad_(k + 1, 4), Type: type, Name: n,
        DocName: type === 'ตัวแทน' ? 'ร้าน ' + n.slice(3) + ' บิวตี้' : type === 'คลินิก' ? 'คลินิก ' + n.slice(3) : n,
        Address: k % 3 === 0 ? 'เลขที่ ' + int(1, 199) + ' ถ.สุขุมวิท แขวงคลองเตย กรุงเทพฯ 10110' : '',
        TaxID: TAX_AT.indexOf(k) > -1 ? '0' + pad_(int(0, 999999), 6) + pad_(int(0, 999999), 6) : '', Phone: phone(),
        SaleGroupID: ag.GroupID, AgentID: ag.AgentID, Active: true, _w: k < 8 ? 10 : k < 37 ? 20 / 29 : 0 };
    });
    var buyers = customers.filter(function (c) { return c._w > 0; }), buyerW = buyers.map(function (c) { return c._w; });

    var expenseCats = ['โฆษณา', 'ค่าส่ง', 'ค่าคอม', 'บรรจุภัณฑ์', 'อื่นๆ', 'เงินเดือน', 'ค่าเช่า']
      .map(function (n, k) { return { ID: 'EC-0' + (k + 1), Name: n, Active: true }; });
    var EC = {};
    expenseCats.forEach(function (c) { EC[c.Name] = c.ID; });

    /* ---------- prices and commission ---------- */
    function unitN(p, u) { return u === 'box' ? p.BottlesPerBox : 1; }
    function unitF(p, u) { return u === 'box' && p.BottlesPerBox > 1 ? 0.92 : 1; }
    var coPrices = [];
    CO_IDX.forEach(function (idx, k) {
      var p = products[idx];
      ['box', 'bottle'].forEach(function (u, j) {
        var n = unitN(p, u), std = p._cost * n, r1 = r10_(p._cost * 2.2 * n * unitF(p, u));
        var row = { SKU: p.SKU, Unit: u, StdCost: std, KFon: r5_(std * 1.3) };
        ['R1', 'R3', 'R5', 'R10', 'R15', 'R20'].forEach(function (c, t) { row[c] = r10_(r1 * MULT[t]); });
        if ((k * 2 + j) % 4 === 1) row.R15 = null;
        if ((k * 2 + j) % 4 === 3) row.R10 = null;
        coPrices.push(row);
      });
    });
    FON_IDX.forEach(function (idx) {   // Standard for คุณฝน's own products: the last step of the price lookup
      var p = products[idx];
      ['box', 'bottle'].forEach(function (u) {
        var r1 = r10_(p._cost * 2.0 * unitN(p, u) * unitF(p, u)), row = { SKU: p.SKU, Unit: u, StdCost: '', KFon: '' };
        ['R1', 'R3', 'R5', 'R10', 'R15', 'R20'].forEach(function (c, t) { row[c] = r10_(r1 * MULT[t]); });
        coPrices.push(row);
      });
    });
    var GF = { 'SG-01': 1, 'SG-02': 0.97, 'SG-03': 0.95 }, TCOLS = ['T1', 'T3', 'T5', 'T10', 'T15', 'T20'];
    var fonPrices = [], groupCells = {};
    saleGroups.forEach(function (g) {
      products.forEach(function (p) {
        ['box', 'bottle'].forEach(function (u) {
          if (g.GroupID === NO_GROUP_PRICE.group && p._i === NO_GROUP_PRICE.idx && u === NO_GROUP_PRICE.unit) return;
          var base = p._cost * 1.9 * unitN(p, u) * unitF(p, u) * GF[g.GroupID], row = { Scope: 'G:' + g.GroupID, SKU: p.SKU, Unit: u };
          TCOLS.forEach(function (c, t) { row[c] = u === 'box' ? r10_(base * MULT[t]) : r5_(base * MULT[t]); });
          groupCells[g.GroupID + '|' + p.SKU + '|' + u] = TCOLS.map(function (c) { return row[c]; });
          fonPrices.push(row);
        });
      });
    });
    var OV_AGENTS = ['AG-001', 'AG-003', 'AG-004', 'AG-007'];
    var OV_POOL = [[0, 'box'], [1, 'box'], [14, 'box'], [15, 'bottle'], [2, 'box'], [16, 'box'], [3, 'bottle'], [17, 'box']];
    OV_AGENTS.forEach(function (aid, k) {
      for (var j = 0; j < 5; j++) {
        var pr = OV_POOL[(k * 2 + j) % OV_POOL.length], p = products[pr[0]], g = groupCells[agentById[aid].GroupID + '|' + p.SKU + '|' + pr[1]];
        var cells = [r5_(g[0] * 0.97), null, r5_(g[2] * 0.97), k % 2 ? r5_(g[3] * 0.96) : null, null, null];
        var row = { Scope: 'A:' + aid, SKU: p.SKU, Unit: pr[1] };
        TCOLS.forEach(function (c, t) { row[c] = cells[t]; });
        fonPrices.push(row);
      }
    });
    // a warehouse with its own price (ลาดพร้าว sells a few products dearer), and company prices by customer type
    [14, 15, 16, 18].forEach(function (idx) {
      var p = products[idx];
      ['box', 'bottle'].forEach(function (u) {
        var g = groupCells['SG-01|' + p.SKU + '|' + u], row = { Scope: 'W:WH-03', SKU: p.SKU, Unit: u };
        TCOLS.forEach(function (c, t) { row[c] = t < 3 ? (u === 'box' ? r10_(g[t] * 1.08) : r5_(g[t] * 1.08)) : null; });
        fonPrices.push(row);
      });
    });
    coPrices.filter(function (r) { return bySku[r.SKU].StockOwner === 'CO'; }).forEach(function (r) {
      [['ตัวแทน', 0.85], ['คลินิก', 0.9]].forEach(function (ct, k) {
        if (k === 1 && bySku[r.SKU]._i % 2) return;   // clinics get a price on half of the products; the rest use Standard
        var row = { Scope: 'C:' + ct[0], SKU: r.SKU, Unit: r.Unit };
        TCOLS.forEach(function (c, t) { var v = r[['R1', 'R3', 'R5', 'R10', 'R15', 'R20'][t]]; row[c] = v ? r10_(v * ct[1]) : null; });
        fonPrices.push(row);
      });
    });
    var fonCosts = [];
    FON_IDX.forEach(function (idx) {
      var p = products[idx], b = 5 * int(1, 4);
      fonCosts.push({ SKU: p.SKU, Unit: 'box', OtherCost: b * p.BottlesPerBox }, { SKU: p.SKU, Unit: 'bottle', OtherCost: b });
    });
    var RATES = { 'PG-01': [[20, 22, 24, 26, 28, 30], [2, 2.5, 3, 3.5, 4, 4.5]], 'PG-02': [[15, 16, 17, 18, 19, 20], [1.5, 2, 2, 2.5, 2.5, 3]],
      'PG-03': [[10, 11, 12, 13, 14, 15], [1, 1, 1.5, 1.5, 2, 2]] };
    var commissionRates = [];
    Object.keys(RATES).forEach(function (g) {
      ['box', 'bottle'].forEach(function (u, j) {
        var row = { GroupID: g, Unit: u };
        TCOLS.forEach(function (c, t) { row[c] = RATES[g][j][t]; });
        commissionRates.push(row);
      });
    });

    NO_GROUP.forEach(function (i) {
      if (products[i].StockOwner !== 'FON') return;
      ['box', 'bottle'].forEach(function (u, j) {
        var row = { GroupID: 'SKU:' + products[i].SKU, Unit: u };
        TCOLS.forEach(function (c, t) { row[c] = [[12, 13, 14, 15, 16, 18], [1.5, 1.5, 2, 2, 2.5, 3]][j][t]; });
        commissionRates.push(row);
      });
    });

    // engine lookups, shaped like Prices.js loaders
    var retailRows = {}, kfon = {}, rates = {};
    coPrices.forEach(function (r) { retailRows[r.SKU + '|' + r.Unit] = ['R1', 'R3', 'R5', 'R10', 'R15', 'R20'].map(function (c) { return r[c]; }); kfon[r.SKU + '|' + r.Unit] = r.KFon; });
    commissionRates.forEach(function (r) { rates[r.GroupID + '|' + r.Unit] = TCOLS.map(function (c) { return r[c]; }); });
    var scopeRows = {};
    fonPrices.forEach(function (r) { (scopeRows[r.Scope] = scopeRows[r.Scope] || {})[r.SKU + '|' + r.Unit] = TCOLS.map(function (c) { return r[c]; }); });
    /* the app's lookup (Prices.js loadPriceLayers_): the line's warehouse → the Sale (A over G) or the customer type → Standard */
    function priceCtx(b) {
      var at = function (scope, key) { return (scopeRows[scope] || {})[key] || null; };
      return { productsBySku: bySku, layersFor: function (l, key) {
        var a = b.type === 'SO' ? at('A:' + b.agent, key) : null, g = b.type === 'SO' ? at('G:' + b.group, key) : null;
        var mid = b.type === 'SO' ? (a || g ? X.Pricing.mergeRow(a, g) : null) : at('C:' + b.custType, key);
        return [l.WhID ? at('W:' + l.WhID, key) : null, mid, retailRows[key] || null];
      } };
    }

    /* ---------- pass 1: what happens (bills, lines, cancels, deliveries, adjustments) ---------- */
    var soN = apportion_(N_SO, W.map(function () { return 0.6 + rnd() * 0.8; }));
    var coN = apportion_(N_CO, W.map(function () { return 0.5 + rnd(); }));
    var bills = [];
    W.forEach(function (d, di) {
      var day = [], k;
      for (k = 0; k < soN[di]; k++) day.push({ type: 'SO', date: d });
      for (k = 0; k < coN[di]; k++) day.push({ type: 'CO', date: d });
      shuffle(day).forEach(function (b) { bills.push(b); });
    });

    function cands(type, m, pred) {
      return bills.filter(function (b) { return b.type === type && ym_(b.date) === m && !b.role && (!pred || pred(b)); });
    }
    function take(list, n, role, extra) {
      var got = shuffle(list).slice(0, n);
      if (got.length < n) throw new Error('SeedGen: not enough bills for ' + role);
      got.forEach(function (b) { b.role = role; if (extra) { var e = extra(b); Object.keys(e).forEach(function (k) { b[k] = e[k]; }); } });
      return got;
    }
    var at = function (arr, mi) { return arr[Math.min(mi, arr.length - 1)]; };
    var afterDelivery = [];
    months.forEach(function (m, mi) {
      var days = mdays[m];
      if (mi < months.length - 1) {   // cancelled in the next month: negative commission lands there; no CS (CS is paid at month end)
        var nextFirst = mdays[months[mi + 1]][0];
        take(cands('SO', m, function (b) { return b.date >= days[days.length - 2]; }), 1, 'cancel', function () { return { cancel: nextFirst, noCO: true }; });
      }
      afterDelivery = afterDelivery.concat(take(cands('SO', m, function (b) { return b.date <= add_(lastWork(m), -5); }), at([1, 2, 1], mi), 'cancel',
        function (b) { return { cancel: after_(add_(b.date, 3)), delivered: true }; }));
      take(cands('SO', m, function (b) { return b.date < last3[0]; }), at([2, 1, 3], mi), 'cancel', function (b) { return { cancel: b.date }; });
      take(cands('CO', m, function (b) { return b.date < add_(lastWork(m), -2); }), at([1, 2, 1], mi), 'cancel', function (b) { return { cancel: b.date }; });
      take(cands('SO', m), at([2, 2, 1], mi), 'new');
      take(cands('SO', m, function (b) { return b.date < last3[0]; }), 3, 'clinic');
      take(cands('CO', m, function (b) { return b.date < last3[0]; }), 2, 'clinic');
    });
    take(cands('SO', months[0]), 4, 'ag8');
    afterDelivery.slice(0, 3).forEach(function (b) { b.mustCO = true; });
    shuffle(bills.filter(function (b) { return b.type === 'SO' && !b.cancel; })).slice(0, 15).forEach(function (b) { b.other = true; });
    shuffle(bills.filter(function (b) { return b.type === 'CO' && !b.cancel; })).slice(0, 5).forEach(function (b) { b.other = true; });

    var OTHER_DESC = ['ค่าแพ็คกล่องของขวัญ', 'ค่าบริการจัดชุดโปรโมชั่น', 'ค่าการ์ดอวยพร'];
    var REASONS = ['ลูกค้ายกเลิกออเดอร์', 'คีย์รายการผิด', 'ลูกค้าเปลี่ยนสินค้า', 'ซ้ำกับบิลอื่น'];
    var newK = 0, shipK = 0;
    bills.forEach(function (b) {
      if (b.type === 'SO') {
        if (b.role === 'new') {
          var ag = pick(activeAgents);
          b.agent = ag.AgentID;
          b.newCustomer = { Type: 'ปลีก', Name: NEW_NAMES[newK++], Phone: phone() };
        } else {
          var c = wpick(buyers, buyerW);
          b.customer = c.CustomerID;
          b.agent = c.AgentID;
          if (b.role === 'ag8') b.agent = 'AG-008';   // the Sale closed after the first month
        }
        b.group = agentById[b.agent].GroupID;
        b.by = wpick([users[0], users[2], users[3]], [30, 40, 30]);
        // 28% of bills are FON-stock only, the rest 76% company-stock lines: ≈55% CO lines overall and ≈250 CS documents
        if (!b.mustCO && chance(0.28)) b.noCO = true;
        b.wh = chance(0.2) ? pick(SUB_WH) : 'WH-01';   // which of คุณฝน's warehouses the bill's own-stock lines come from
      } else {
        var cb = wpick(buyers, buyerW);
        b.customer = cb.CustomerID;
        b.custType = cb.Type;
        b.by = wpick([users[1], users[3]], [60, 40]);
      }
      b.method = wpick(['TRANSFER', 'CASH', 'CREDIT', 'OTHER'], [50, 20, 25, 5]);
      b.payNote = b.method === 'OTHER' ? pick(['QR พร้อมเพย์', 'เช็คธนาคาร', 'บัตรเครดิต']) : '';
      b.paidAtCreate = !b.cancel && b.method !== 'CREDIT' && chance(0.8);
      b.discount = chance(0.25) ? int(5, 50) * 10 : 0;
      if (b.cancel) b.reason = pick(REASONS);

      // lines
      var nProd = wpick([1, 2, 3, 4, 5, 6], [15, 20, 25, 20, 12, 8]);
      if (b.other && nProd > 1) nProd--;
      var T = wpick([0, 1, 2, 3, 4, 5], b.type === 'SO' ? [40, 28, 17, 9, 3, 3] : [60, 25, 10, 4, 1, 0]);
      var used = {}, lines = [];
      for (var k = 0; k < nProd; k++) {
        for (var tries = 0; tries < 30; tries++) {
          var co = b.type === 'CO' || (b.mustCO && k === 0) ? true : b.noCO ? false : chance(0.76);
          var pool = (co ? CO_IDX : FON_IDX).filter(function (j) { return !(b.cancel && SCARCE[j] !== undefined) && !(j === 13 && b.date > firstMonthEnd); });
          var idx = wpick(pool, pool.map(function (j) { return WEIGHTS[j]; })), p = products[idx];
          var unit = chance(0.7) ? 'box' : 'bottle';
          if (b.group === NO_GROUP_PRICE.group && idx === NO_GROUP_PRICE.idx && unit === NO_GROUP_PRICE.unit) unit = 'box';
          if (used[p.SKU + '|' + unit]) continue;
          used[p.SKU + '|' + unit] = 1;
          var r = k === 0 || chance(0.4) ? RANGES[T] : RANGES[0];
          lines.push({ kind: 'product', SKU: p.SKU, Unit: unit, Qty: int(r[0], r[1]), _i: idx, ClinicBorrow: false, ClinicID: '' });
          break;
        }
      }
      if (b.other) {
        var sr = chance(0.7) ? pick(shippingRates) : null;
        if (sr && shipK++ % 5 === 0) sr = shippingRates.filter(function (x) { return x.Price === 0; })[0];   // every 5th is free shipping   // most extra lines are shipping picked from Setting → ค่าขนส่ง
        var up = sr ? (sr.Price === null ? int(8, 30) * 10 : sr.Price) : int(10, 50) * 10;
        lines.push({ kind: 'other', SKU: '', Unit: '', Description: sr ? sr.Name : pick(OTHER_DESC), Qty: 1, UnitPrice: up, UnitCost: sr ? Math.round(up * 0.8) : Math.round(up * 0.6), ClinicBorrow: false, ClinicID: '' });
      }
      if (b.type === 'SO' && !b.cancel && chance(0.12)) { var sf = pick(shippingRates.filter(function (r) { return r.Price !== 0; })); b.shipFee = sf.Price === null ? int(8, 30) * 10 : sf.Price; }
      if (b.role === 'clinic') { lines[0].ClinicBorrow = true; lines[0].ClinicID = pick(clinics).ClinicID; }
      lines.forEach(function (l) { l.WhID = l.kind === 'product' && !l.ClinicBorrow && products[l._i].StockOwner === 'FON' ? b.wh || 'WH-01' : ''; });
      lines.forEach(function (l) {
        l.DeliveryDate = min_(add_(b.date, int(0, 3)), to);
        l.DeliveredAt = '';
        l.ReturnedAt = '';
        if (l.ClinicBorrow) {
          if (ym_(b.date) !== months[months.length - 1]) { l.ReturnedAt = ts(min_(add_(b.date, int(3, 20)), to)); l.DeliveredAt = l.ReturnedAt; }
        } else if (b.delivered) { l.DeliveryDate = b.date; l.DeliveredAt = b.date + ' 14:' + pad_(int(0, 59), 2) + ':00'; }
        else if (!b.cancel && b.date < last3[0]) l.DeliveredAt = ts(l.DeliveryDate);
      });
      b.lines = lines;
    });
    // the last 3 working days: ~20 lines still to deliver, 5 of them already late
    var tail = [];
    bills.forEach(function (b) { if (!b.cancel && b.date >= last3[0]) b.lines.forEach(function (l) { if (!l.ClinicBorrow) tail.push({ b: b, l: l }); }); });
    shuffle(tail).forEach(function (x, k) {
      if (k < 5) x.l.DeliveryDate = min_(add_(x.b.date, int(0, 1)), to);
      else if (k < 20) x.l.DeliveryDate = add_(to, int(1, 3));
      else { x.l.DeliveryDate = min_(add_(x.b.date, int(0, 2)), to); x.l.DeliveredAt = ts(x.l.DeliveryDate); }
    });

    var off = function (n) { return min_(before_(add_(from, n)), to); };
    var adjPlan = [
      { date: off(18), i: 1, type: 'DAMAGE', d: -3, note: 'ขวดแตกระหว่างขนส่ง' },
      { date: off(29), i: 14, type: 'COUNT', d: -2, note: 'นับสต๊อกสิ้นเดือน' },
      { date: off(39), i: 16, type: 'DAMAGE', d: -2, note: 'ฉลากเสียหาย' },
      { date: off(46), i: 3, type: 'OTHER', d: -2, note: 'แจกตัวอย่างงานออกบูธ' },
      { date: off(60), i: 0, type: 'COUNT', d: -3, note: 'นับสต๊อกสิ้นเดือน' },
      { date: off(67), i: 2, type: 'DAMAGE', d: -1, note: 'ขวดรั่ว' },
      { date: off(74), i: 15, type: 'COUNT', d: 4, note: 'นับเจอของเกินจากรอบก่อน' },
      { date: off(81), i: 17, type: 'DAMAGE', d: -2, note: 'หมดอายุ' },
      { date: off(85), i: 18, type: 'OTHER', d: 6, note: 'ผู้ขายแถมของ' }];

    /* ---------- purchase orders sized from demand ---------- */
    var demand = {};
    bills.forEach(function (b) {
      b.lines.forEach(function (l) {
        if (l.kind !== 'product') return;
        (demand[l._i] = demand[l._i] || []).push({ date: b.date, bottles: X.Units.toBottles(l.Qty, l.Unit, products[l._i].BottlesPerBox) });
      });
    });
    adjPlan.forEach(function (a) { if (a.d < 0) (demand[a.i] = demand[a.i] || []).push({ date: a.date, bottles: -a.d }); });
    function refillRecv(days, j) { var po = before_(add_(from, days[j])); return { po: po, recv: after_(add_(po, 2)) }; }
    function receipts(idx) {   // [{date, k}] k = refill date index (-1 = opening stock)
      var plan = idx < 14 ? CO_REFILL[idx] : FON_REFILL[idx], days = idx < 14 ? CO_REFILL_DAYS : FON_REFILL_DAYS;
      return [{ date: from, k: -1 }].concat((plan || []).map(function (j) { return { date: refillRecv(days, j).recv, k: j }; }));
    }
    function sizeLine(idx, rc, n) {
      var p = products[idx], dem = demand[idx] || [];
      var need = sum_(dem.filter(function (x) { return x.date >= rc[n].date && (n === rc.length - 1 || x.date < rc[n + 1].date); }), function (x) { return x.bottles; });
      if (SCARCE[idx] !== undefined) return { Unit: 'bottle', Qty: need + (SCARCE[idx] === 'oos' ? 0 : SCARCE[idx]) };
      var bottles = Math.ceil(need * 1.08) + (n === rc.length - 1 ? Math.ceil(need * 0.25) + 2 * p.BottlesPerBox : 0);
      if (bottles <= 0) bottles = 2 * p.BottlesPerBox;
      return { Unit: 'box', Qty: Math.ceil(bottles / p.BottlesPerBox) };
    }
    var pos = [];
    function addPO(entity, vendor, date, recv, items, costVar, payPlan) {
      pos.push({ Entity: entity, VendorID: vendor, Date: date, ReceivedDate: recv || '', items: items, costVar: costVar, pay: payPlan });
    }
    var opening = function (lo, hi) {
      var items = [];
      for (var x = lo; x <= hi; x++) { var sz = sizeLine(x, receipts(x), 0); items.push({ idx: x, Unit: sz.Unit, Qty: sz.Qty }); }
      return items;
    };
    addPO('CO', 'VEN-001', from, from, opening(0, 6), 0, 'full');
    addPO('CO', 'VEN-002', from, from, opening(7, 13), 0, 'full');
    addPO('FON', 'VEN-003', from, from, opening(14, 18), 0, 'full');
    addPO('FON', 'VEN-004', from, from, opening(19, 23), 0, 'full');
    function refills(entity, plan, days, vars, vendorsFor, payFor) {
      days.forEach(function (dd, j) {
        var items = [];
        Object.keys(plan).forEach(function (key) {
          var idx = Number(key), rc = receipts(idx);
          rc.forEach(function (r, n) { if (r.k === j) { var sz = sizeLine(idx, rc, n); items.push({ idx: idx, Unit: sz.Unit, Qty: sz.Qty }); } });
        });
        var t = refillRecv(days, j);
        addPO(entity, vendorsFor[j % 2], t.po, t.recv, items, vars[j], payFor[j] || 'full');
      });
    }
    refills('CO', CO_REFILL, CO_REFILL_DAYS, CO_COST_VAR, ['VEN-001', 'VEN-002'], { 0: 'partial', 4: 'none' });
    refills('FON', FON_REFILL, FON_REFILL_DAYS, FON_COST_VAR, ['VEN-003', 'VEN-004'], { 1: 'partial', 3: 'partial' });
    addPO('CO', 'VEN-001', before_(add_(to, -3)), '', [{ idx: 0, Unit: 'box', Qty: int(5, 15) }, { idx: 1, Unit: 'box', Qty: int(5, 15) }, { idx: 4, Unit: 'box', Qty: int(5, 15) }], 0.04, 'none');
    addPO('FON', 'VEN-003', before_(add_(to, -1)), '', [{ idx: 14, Unit: 'box', Qty: int(5, 15) }, { idx: 15, Unit: 'box', Qty: int(5, 15) }], 0.05, 'none');

    /* ---------- pass 2: run the period day by day ---------- */
    var seq = {};
    function next(key) { seq[key] = (seq[key] || 0) + 1; return seq[key]; }
    var poRows = [], poLines = [], lots = [], lotById = {}, moves = [], sales = [], saleLines = [], comms = [], pays = [], adjRows = [], newCustomers = [];
    function move(stamp, m) {
      moves.push({ MoveID: 'MV-' + pad_(next('MOVE'), 7), Date: stamp, Entity: m.Entity, SKU: m.SKU, LotID: m.LotID, Bottles: m.Bottles, Type: m.Type, RefDoc: m.RefDoc });
    }
    var trfRows = [];
    function whOf(l) { return l.WhID || 'WH-01'; }
    function inWh(ent, sku, wh) { return lots.filter(function (x) { return x.Entity === ent && x.SKU === sku && x.BottlesLeft > 0 && (ent !== 'FON' || whOf(x) === wh); }); }
    function lotOrder(a, b) { return a.ReceivedDate === b.ReceivedDate ? (a.LotID < b.LotID ? -1 : 1) : (a.ReceivedDate < b.ReceivedDate ? -1 : 1); }
    /* move bottles of a คุณฝน product between warehouses, like transferStock: oldest lots first, new lots keep cost and dates */
    function transfer(stamp, sku, from, toWh, bottles, note) {
      var d = stamp.slice(0, 10), ym = ym_(d), src = inWh('FON', sku, from).sort(lotOrder);
      if (!bottles || sum_(src, function (l) { return l.BottlesLeft; }) < bottles) return 0;
      var docNo = X.DocNo.format(pre.TRF, ym, next('TRF' + ym)), n = X.Fifo.allocate(src, bottles).allocations.length, ids = [];
      for (var k = 0; k < n; k++) ids.push(X.DocNo.lot(ym.slice(2), next('LOT' + ym)));
      var r = X.Warehouse.transfer(src, bottles, toWh === 'WH-01' ? '' : toWh, ids, docNo);
      r.lots.forEach(function (x) { lotById[x.LotID].BottlesLeft = x.BottlesLeft; });
      r.created.forEach(function (x, k) {
        x.ReceivedDate = String(x.ReceivedDate); lots.push(x); lotById[x.LotID] = x;
        move(stamp, { Entity: 'FON', SKU: sku, LotID: r.allocations[k].LotID, Bottles: -r.allocations[k].Bottles, Type: 'TRANSFER_OUT', RefDoc: docNo });
        move(stamp, { Entity: 'FON', SKU: sku, LotID: x.LotID, Bottles: x.BottlesIn, Type: 'TRANSFER_IN', RefDoc: docNo });
      });
      trfRows.push({ DocNo: docNo, Date: d, Entity: 'FON', SKU: sku, FromWh: from, ToWh: toWh, Bottles: bottles, Note: note || '', By: FON_U.Name });
      return bottles;
    }
    /* a warehouse short of what a line needs is topped up from the others first (main warehouse first) */
    function ensure(stamp, sku, wh, need) {
      var have = sum_(inWh('FON', sku, wh), function (l) { return l.BottlesLeft; });
      ['WH-01'].concat(SUB_WH).forEach(function (w) {
        if (have >= need || w === wh) return;
        var can = Math.min(need - have, sum_(inWh('FON', sku, w), function (l) { return l.BottlesLeft; }));
        if (can > 0) have += transfer(stamp, sku, w, wh, can, wh === 'WH-01' ? 'ย้ายของกลับคลังหลัก' : 'เติมของให้ ' + WH_NAMES[Number(wh.slice(3)) - 1]);
      });
    }
    function pay(docNo, date, amount, method, note, by) { pays.push({ DocNo: docNo, Date: date, Amount: r2_(amount), Method: method, Note: note || '', By: by }); }

    pos.slice().sort(function (a, b) { return a.Date < b.Date ? -1 : a.Date > b.Date ? 1 : 0; }).forEach(function (po) {
      var ym = ym_(po.Date);
      po.DocNo = X.DocNo.format(pre.PO, ym, next('PO' + ym));
      po.lines = po.items.map(function (it, n) {
        var p = products[it.idx], cost = Math.round(p._cost * unitN(p, it.Unit) * (1 + po.costVar));
        return { DocNo: po.DocNo, LineNo: n + 1, SKU: p.SKU, Unit: it.Unit, Qty: it.Qty, UnitCost: cost, Expiry: add_(po.Date, int(300, 700)), LotID: '' };
      });
      po.Total = r2_(sum_(po.lines, function (l) { return l.Qty * l.UnitCost; }));
    });
    pos.forEach(function (po, n) {
      po.row = { DocNo: po.DocNo, Entity: po.Entity, VendorID: po.VendorID, VendorBillNo: 'INV-' + pad_(int(10000, 99999), 5), Date: po.Date,
        ReceivedDate: po.ReceivedDate, VatIncluded: n % 2 === 0, Total: po.Total, Status: po.ReceivedDate ? 'RECEIVED' : 'OPEN', Note: '',
        CreatedBy: po.Entity === 'CO' ? CO_U.Name : FON_U.Name };
    });

    var custSeq = customers.length, bookedLines = [];
    function reservedAt(entity, sku, stamp) {
      return sum_(bookedLines.filter(function (x) {
        return x.row.Source === entity && x.row.SKU === sku && !x.bill.cancelledAt && (!x.row.DeliveredAt || x.row.DeliveredAt > stamp);
      }), function (x) { return x.bottles; });
    }

    W.forEach(function (d) {
      var ym = ym_(d);
      // 1. receipts
      pos.forEach(function (po) {
        if (po.ReceivedDate !== d) return;
        var first = null;
        po.lines.forEach(function (l) {
          var p = bySku[l.SKU], n = next('LOT' + ym), bottles = X.Units.toBottles(l.Qty, l.Unit, p.BottlesPerBox);
          var lot = { LotID: X.DocNo.lot(ym.slice(2), n), Entity: po.Entity, SKU: l.SKU, ReceivedDate: d, SourceDoc: po.DocNo, BottlesIn: bottles, BottlesLeft: bottles,
            CostPerBottle: Math.round(l.UnitCost / unitN(p, l.Unit) * 10000) / 10000, Expiry: l.Expiry };
          lots.push(lot); lotById[lot.LotID] = lot; l.LotID = lot.LotID;
          move(d + ' 09:00:00', { Entity: po.Entity, SKU: l.SKU, LotID: lot.LotID, Bottles: bottles, Type: 'PO_IN', RefDoc: po.DocNo });
          first = first || lot;
        });
      });
      // 1b. stock sent out to the clinics' and the shop's warehouses every ~2 weeks
      var wi = W.indexOf(d);
      if (wi > 0 && wi % 12 === 6) [14, 15, 16, 17, 18, 19, 20, 21].forEach(function (idx, k) {
        if ((wi / 6 + k) % 3) return;
        var p = products[idx], main = sum_(inWh('FON', p.SKU, 'WH-01'), function (l) { return l.BottlesLeft; });
        var n = Math.min(2 * p.BottlesPerBox, Math.floor(main * 0.3));
        if (n > 0) transfer(d + ' 09:30:00', p.SKU, 'WH-01', SUB_WH[(wi / 6 + k) % SUB_WH.length], n, 'ส่งของไปคลังย่อย');
      });
      // 2. sales
      bills.filter(function (b) { return b.date === d; }).forEach(function (b, bi) {
        var stamp = d + ' ' + pad_(10 + Math.floor(bi / 6), 2) + ':' + pad_((bi % 6) * 9 + 3, 2) + ':00';
        var lines = b.lines.map(function (l) {
          var p = l.kind === 'product' ? products[l._i] : null;
          return { kind: l.kind, SKU: l.SKU, Unit: l.Unit, Qty: l.Qty, UnitPrice: l.UnitPrice, UnitCost: l.UnitCost, Description: l.Description || '',
            DeliveryDate: l.DeliveryDate, DeliveredAt: l.DeliveredAt, ReturnedAt: l.ReturnedAt, Note: '', ClinicBorrow: l.ClinicBorrow, ClinicID: l.ClinicID,
            Source: p ? p.StockOwner : '', WhID: l.WhID || '' };
        });
        var ctx = priceCtx(b);
        var priced = X.Pricing.priceOrder(lines, ctx);
        var sub = r2_(sum_(priced, function (l) { return l.Amount; }));
        var tot = X.Order.totals(priced, b.discount < sub ? b.discount : 0);
        var csTotal = 0, csCost = 0;
        priced.forEach(function (l) {
          if (l.kind === 'other') { l.UnitCost = Number(l.UnitCost); l.CostTotal = r2_(l.UnitCost * l.Qty); l.AllocJSON = ''; return; }
          var p = bySku[l.SKU], bottles = X.Units.toBottles(l.Qty, l.Unit, p.BottlesPerBox);
          var wh = l.Source === 'FON' ? l.WhID || 'WH-01' : '';
          if (wh) ensure(stamp, l.SKU, wh, bottles);
          var pool = inWh(l.Source, l.SKU, wh);
          var res = X.Fifo.allocate(pool, bottles);
          res.lots.forEach(function (x) { lotById[x.LotID].BottlesLeft = x.BottlesLeft; });
          l.Alloc = res.allocations;
          l.Bottles = bottles;
          l.AllocJSON = JSON.stringify(res.allocations.map(function (a) { return { LotID: a.LotID, Bottles: a.Bottles }; }));
          var fifoCost = X.Fifo.cost(res.allocations);
          if (b.type === 'SO' && l.Source === 'CO') { l.CostTotal = r2_(kfon[l.SKU + '|' + l.Unit] * l.Qty); csTotal += l.CostTotal; csCost += fifoCost; }
          else l.CostTotal = fifoCost;
          l.UnitCost = l.Qty ? Math.round(l.CostTotal / l.Qty * 10000) / 10000 : 0;
        });
        var customerId = b.customer;
        if (b.newCustomer) {
          customerId = 'CUS-' + pad_(++custSeq, 4);
          var ag = agentById[b.agent];
          newCustomers.push({ CustomerID: customerId, Type: b.newCustomer.Type, Name: b.newCustomer.Name, DocName: '', Address: '', TaxID: '',
            Phone: b.newCustomer.Phone, SaleGroupID: ag.GroupID, AgentID: ag.AgentID, Active: true });
        }
        var n = next(b.type + ym);
        b.docNo = X.DocNo.format(pre[b.type], ym, n);
        var hasCo = b.type === 'SO' && priced.some(function (l) { return l.Source === 'CO'; });
        b.csNo = hasCo ? X.DocNo.format(pre.CS, ym, n) : '';
        b.head = { DocNo: b.docNo, Type: b.type, Entity: b.type === 'SO' ? 'FON' : 'CO', Date: d, CustomerID: customerId, AgentID: b.agent || '',
          GroupID: b.group || '', CreatedBy: b.by.Name, Subtotal: tot.Subtotal, Discount: tot.Discount, Total: tot.Total,
          CostTotal: r2_(sum_(priced, function (l) { return l.CostTotal; })), PayMethod: b.method, PayNote: b.payNote, Status: 'OPEN', LinkedDoc: b.csNo, Note: '', ShippingFee: b.shipFee || 0 };
        sales.push(b.head);
        if (hasCo) {
          b.csHead = { DocNo: b.csNo, Type: 'CS', Entity: 'CO', Date: d, CustomerID: '', AgentID: '', GroupID: '', CreatedBy: b.by.Name,
            Subtotal: r2_(csTotal), Discount: 0, Total: r2_(csTotal), CostTotal: r2_(csCost), PayMethod: 'CREDIT', PayNote: '',
            Status: 'OPEN', LinkedDoc: b.docNo, Note: 'สร้างอัตโนมัติจาก ' + b.docNo };
          sales.push(b.csHead);
        }
        b.rows = priced.map(function (l, k) {
          var row = { DocNo: b.docNo, LineNo: k + 1, Kind: l.kind, SKU: l.kind === 'product' ? l.SKU : '', Unit: l.kind === 'product' ? l.Unit : '',
            Description: l.Description, Qty: l.Qty, UnitPrice: l.UnitPrice, Amount: l.Amount, UnitCost: l.UnitCost, CostTotal: l.CostTotal,
            Source: l.Source, DeliveryDate: l.DeliveryDate, DeliveredAt: l.DeliveredAt, Note: l.Note, ClinicBorrow: l.ClinicBorrow, ClinicID: l.ClinicID,
            ReturnedAt: l.ReturnedAt, AllocJSON: l.AllocJSON, WhID: l.kind === 'product' && l.Source === 'FON' ? l.WhID || 'WH-01' : '' };
          saleLines.push(row);
          if (l.Alloc) {
            bookedLines.push({ bill: b, row: row, bottles: l.Bottles });
            l.Alloc.forEach(function (a) { move(stamp, { Entity: l.Source, SKU: l.SKU, LotID: a.LotID, Bottles: -a.Bottles, Type: 'SALE_ALLOC', RefDoc: b.docNo }); });
          }
          return row;
        });
        if (b.type === 'SO') {
          X.Commission.compute(priced, bySku, rates).forEach(function (c) {
            comms.push({ Date: d, DocNo: b.docNo, UserID: b.by.UserID, GroupID: c.GroupID, Unit: c.Unit, Qty: c.Qty, PerUnit: c.PerUnit, Amount: c.Amount });
          });
        }
        if (b.paidAtCreate) pay(b.docNo, d, tot.Total, b.method, b.payNote, b.by.Name);
      });
      // 3. stock adjustments
      adjPlan.forEach(function (a) {
        if (a.date !== d) return;
        var p = products[a.i], ent = p.StockOwner, stamp = d + ' 17:30:00', who = ent === 'CO' ? CO_U.Name : FON_U.Name;
        if (ent === 'FON' && a.d < 0) ensure(stamp, p.SKU, 'WH-01', -a.d);   // counts and write-offs are done in the main warehouse
        var skuLots = lots.filter(function (l) { return l.Entity === ent && l.SKU === p.SKU && whOf(l) === 'WH-01'; });
        var system = sum_(skuLots, function (l) { return l.BottlesLeft; }), reserved = reservedAt(ent, p.SKU, stamp);
        var docNo = X.DocNo.format(pre.ADJ, ym, next('ADJ' + ym));
        if (a.d > 0) {
          var latest = skuLots.slice().sort(function (x, y) { return x.ReceivedDate === y.ReceivedDate ? (x.LotID < y.LotID ? -1 : 1) : (x.ReceivedDate < y.ReceivedDate ? -1 : 1); }).pop();
          var lot = { LotID: X.DocNo.lot(ym.slice(2), next('LOT' + ym)), Entity: ent, SKU: p.SKU, ReceivedDate: d, SourceDoc: docNo, BottlesIn: a.d, BottlesLeft: a.d,
            CostPerBottle: latest ? latest.CostPerBottle : 0, Expiry: '' };
          lots.push(lot); lotById[lot.LotID] = lot;
          move(stamp, { Entity: ent, SKU: p.SKU, LotID: lot.LotID, Bottles: a.d, Type: 'ADJ_IN', RefDoc: docNo });
        } else {
          var res = X.Fifo.allocate(skuLots.filter(function (l) { return l.BottlesLeft > 0; }), -a.d);
          res.lots.forEach(function (x) { lotById[x.LotID].BottlesLeft = x.BottlesLeft; });
          res.allocations.forEach(function (al) { move(stamp, { Entity: ent, SKU: p.SKU, LotID: al.LotID, Bottles: -al.Bottles, Type: 'ADJ_OUT', RefDoc: docNo }); });
        }
        adjRows.push({ DocNo: docNo, Date: d, Entity: ent, SKU: p.SKU, ReasonType: a.type, CountedBottles: a.type === 'COUNT' ? system + reserved + a.d : null,
          Bottles: a.d, Note: a.note, By: who });
      });
      // 4. cancellations
      bills.forEach(function (b) {
        if (b.cancel !== d) return;
        var stamp = d + ' 18:00:00', who = b.type === 'SO' ? FON_U.Name : CO_U.Name, allocs = [], touched = {};
        b.rows.forEach(function (row) {
          if (!row.AllocJSON) return;
          JSON.parse(row.AllocJSON).forEach(function (a) {
            allocs.push(a); touched[a.LotID] = 1;
            move(stamp, { Entity: row.Source, SKU: row.SKU, LotID: a.LotID, Bottles: a.Bottles, Type: 'CANCEL_RETURN', RefDoc: b.docNo });
          });
        });
        X.Fifo.release(lots.filter(function (x) { return touched[x.LotID]; }), allocs).forEach(function (x) { lotById[x.LotID].BottlesLeft = x.BottlesLeft; });
        [b.head, b.csHead].forEach(function (h) { if (h) { h.Status = 'CANCELLED'; h.Note = (h.Note ? h.Note + ' · ' : '') + 'ยกเลิก: ' + b.reason + ' (' + who + ')'; } });
        X.Commission.negate(comms.filter(function (c) { return c.DocNo === b.docNo; })).forEach(function (c) { c.Date = d; comms.push(c); });
        b.cancelledAt = d;
      });
    });

    // delivery status
    bills.forEach(function (b) {
      if (b.cancel) return;
      if (b.rows.every(function (r) { return r.DeliveredAt; })) b.head.Status = 'DELIVERED';
    });

    /* ---------- payments ---------- */
    bills.forEach(function (b) {
      if (b.cancel || b.paidAtCreate) return;
      var total = b.head.Total, dt;
      if (b.method !== 'CREDIT') {
        if (chance(0.7) && (dt = after_(add_(b.date, int(1, 10)))) <= to) pay(b.docNo, dt, total, b.method, b.payNote, b.by.Name);
        return;
      }
      var r = rnd();
      if (r < 0.5) { if ((dt = after_(add_(b.date, int(7, 45)))) <= to) pay(b.docNo, dt, total, 'TRANSFER', '', b.by.Name); }
      else if (r < 0.7) {
        var part = Math.round(total * (0.3 + rnd() * 0.4) / 100) * 100;
        if (part > 0 && part < total && (dt = after_(add_(b.date, int(7, 30)))) <= to) pay(b.docNo, dt, part, 'TRANSFER', 'ชำระบางส่วน', b.by.Name);
      }
    });
    months.forEach(function (m, mi) {   // คุณฝน pays the company at month end; the last month only half
      var cs = bills.filter(function (b) { return b.csHead && !b.cancel && ym_(b.date) === m; });
      if (mi === months.length - 1) cs = cs.slice(0, Math.floor(cs.length / 2));
      cs.forEach(function (b) { pay(b.csNo, lastWork(m), b.csHead.Total, 'TRANSFER', 'โอนจ่ายบริษัทสิ้นเดือน', FON_U.Name); });
    });
    pos.forEach(function (po) {
      var by = po.Entity === 'CO' ? CO_U.Name : FON_U.Name, base = po.ReceivedDate || po.Date;
      if (po.pay === 'full') pay(po.DocNo, min_(after_(add_(base, int(0, 7))), to), po.Total, 'TRANSFER', '', by);
      if (po.pay === 'partial') pay(po.DocNo, base, Math.round(po.Total / 2 / 100) * 100, 'TRANSFER', 'มัดจำ 50%', by);
    });
    pays = pays.map(function (p, k) { p._k = k; return p; }).sort(function (a, b) { return a.Date < b.Date ? -1 : a.Date > b.Date ? 1 : a._k - b._k; });
    pays.forEach(function (p) { p.PayID = 'PAY-' + pad_(next('PAY'), 6); });

    /* ---------- expenses ---------- */
    var exp = [];
    function ex(date, entity, method, refDoc, lines) { exp.push({ Date: date, Entity: entity, PayMethod: method, RefDoc: refDoc || '', lines: lines, By: entity === 'CO' ? CO_U.Name : FON_U.Name }); }
    function L(cat, desc, amount) { return { CategoryID: EC[cat], Description: desc, Amount: amount, Note: '' }; }
    function dayOf(m, dd) { var s = after_(m.slice(0, 4) + '-' + m.slice(4) + '-' + pad_(dd, 2)); return ym_(s) === m ? min_(s, lastWork(m)) : lastWork(m); }
    function mname(m) { return THAI_MONTH[Number(m.slice(4)) - 1] + ' ' + String(Number(m.slice(0, 4)) + 543).slice(2); }
    function prevYm(m) { var y = Number(m.slice(0, 4)), mo = Number(m.slice(4)) - 1; if (!mo) { y--; mo = 12; } return y + pad_(mo, 2); }
    var weeks = {};
    W.forEach(function (d) { var mon = add_(d, -((dow_(d) + 6) % 7)); weeks[mon] = d; });   // last working day of each week
    Object.keys(weeks).sort().forEach(function (mon) {
      var d = weeks[mon], lines = [L('ค่าส่ง', 'ค่าส่งพัสดุ สัปดาห์ ' + mon.slice(8) + '/' + mon.slice(5, 7), int(8, 25) * 100)], ref = '';
      if (chance(0.4)) {
        var wk = bills.filter(function (b) { return b.type === 'SO' && !b.cancel && b.date >= mon && b.date <= d; });
        if (wk.length) { ref = pick(wk).docNo; lines.push(L('ค่าส่ง', 'ส่งด่วน Grab ' + ref, int(15, 45) * 10)); }
      }
      ex(d, 'FON', 'TRANSFER', ref, lines);
    });
    months.forEach(function (m, mi) {
      var pm = prevYm(m), byUser = {};
      comms.forEach(function (c) { if (ym_(c.Date) === pm) byUser[c.UserID] = r2_((byUser[c.UserID] || 0) + c.Amount); });
      var lines = users.filter(function (u) { return byUser[u.UserID] > 0; }).map(function (u) { return L('ค่าคอม', 'ค่าคอม ' + u.Name + ' เดือน ' + mname(pm), byUser[u.UserID]); });
      if (!lines.length) lines = [L('ค่าคอม', 'ค่าคอม ' + users[2].Name + ' เดือน ' + mname(pm), 2450), L('ค่าคอม', 'ค่าคอม ' + users[3].Name + ' เดือน ' + mname(pm), 3180)];
      ex(mdays[m][0], 'FON', 'TRANSFER', '', lines);
      ex(dayOf(m, 5), 'FON', 'TRANSFER', '', [L('ค่าเช่า', 'ค่าเช่าโกดัง ' + mname(m), 15000)]);
      ex(dayOf(m, 10), 'FON', 'TRANSFER', '', [L('โฆษณา', 'Facebook Ads ' + mname(m), int(30, 60) * 100), L('โฆษณา', 'LINE OA ' + mname(m), 1200)]);
      ex(dayOf(m, 15), 'FON', 'CASH', '', [L('บรรจุภัณฑ์', 'กล่องพัสดุ + บับเบิ้ล', int(15, 30) * 100)]);
      ex(lastWork(m), 'FON', 'TRANSFER', '', [L('เงินเดือน', 'เงินเดือน ' + users[2].Name, 12000), L('เงินเดือน', 'เงินเดือน ' + users[3].Name, 13000)]);
      if (mi !== 1) ex(dayOf(m, 18), 'FON', 'CASH', '', [L('อื่นๆ', 'ค่าน้ำมันรถส่งของ', int(8, 20) * 100), L('อื่นๆ', 'ค่าเครื่องเขียน', int(2, 6) * 100)]);
      ex(dayOf(m, 5), 'CO', 'TRANSFER', '', [L('ค่าเช่า', 'ค่าเช่าหน้าร้าน ' + mname(m), 20000)]);
      ex(dayOf(m, 8), 'CO', 'TRANSFER', '', [L('โฆษณา', 'Facebook Ads ' + mname(m), int(20, 50) * 100), L('โฆษณา', 'TikTok Ads ' + mname(m), int(10, 30) * 100)]);
      ex(dayOf(m, 12), 'CO', 'CASH', '', [L('บรรจุภัณฑ์', 'ถุงและกล่องหน้าร้าน', int(8, 20) * 100), L('อื่นๆ', 'ค่าไฟหน้าร้าน', int(25, 45) * 100)]);
      ex(dayOf(m, 20), 'CO', 'TRANSFER', '', [L('ค่าส่ง', 'ค่าส่งพัสดุ ' + mname(m), int(10, 25) * 100), L('ค่าส่ง', 'ค่าส่งด่วน Lalamove', int(3, 9) * 100)]);
      ex(lastWork(m), 'CO', 'TRANSFER', '', [L('เงินเดือน', 'เงินเดือนพนักงานหน้าร้าน', 11000), L('เงินเดือน', 'เงินเดือน ' + users[3].Name + ' (ครึ่งหนึ่ง)', 6500)]);
    });
    exp = exp.map(function (e, k) { e._k = k; return e; }).sort(function (a, b) { return a.Date < b.Date ? -1 : a.Date > b.Date ? 1 : a._k - b._k; });
    var exRows = [], exLines = [];
    exp.forEach(function (e) {
      var ym = ym_(e.Date), docNo = X.DocNo.format(pre.EX, ym, next('EX' + ym));
      exRows.push({ DocNo: docNo, Date: e.Date, Entity: e.Entity, PayMethod: e.PayMethod, RefDoc: e.RefDoc, Total: r2_(sum_(e.lines, function (l) { return l.Amount; })), By: e.By });
      e.lines.forEach(function (l, k) { exLines.push({ DocNo: docNo, LineNo: k + 1, CategoryID: l.CategoryID, Description: l.Description, Amount: l.Amount, Note: l.Note }); });
    });

    /* ---------- finishing: expiry warnings, PO rows ---------- */
    shuffle(lots.filter(function (l) { return l.BottlesLeft > 0 && l.Expiry; })).slice(0, 5).forEach(function (l, k) { l.Expiry = add_(to, [20, 33, 41, 50, 57][k]); });
    var lotExpiry = {};
    lots.forEach(function (l) { lotExpiry[l.LotID] = l.Expiry; });
    pos.forEach(function (po) {
      poRows.push(po.row);
      po.lines.forEach(function (l) { if (l.LotID) l.Expiry = lotExpiry[l.LotID]; poLines.push(l); });
    });

    lots.forEach(function (l) { if (!l.WhID) l.WhID = ''; });
    var tables = {
      Warehouses: warehouses, ShippingRates: shippingRates, Transfers: trfRows,
      Users: users, Categories: categories, Brands: brands, ProductGroups: groups, ExpenseCategories: expenseCats, Products: products,
      Vendors: vendors, Customers: customers.concat(newCustomers), Clinics: clinics, SaleGroups: saleGroups, SaleAgents: agents,
      CoPrices: coPrices, FonCosts: fonCosts, FonPrices: fonPrices, CommissionRates: commissionRates,
      PO: poRows, POLines: poLines, Lots: lots, StockMoves: moves, Adjustments: adjRows, Sales: sales, SaleLines: saleLines,
      Commissions: comms, Payments: pays, Expenses: exRows, ExpenseLines: exLines };
    var outT = {};
    Object.keys(tables).forEach(function (name) {
      var cols = X.SCHEMA[name];
      outT[name] = tables[name].map(function (r) { var o = {}; cols.forEach(function (c) { o[c] = r[c] === undefined ? '' : r[c]; }); return o; });
    });
    return { tables: outT, seq: seq };
  }

  /* ---------- invariants and report coverage ---------- */
  function check(t) {
    var X = lib_(), errs = [];
    var err = function (m) { errs.push(m); };
    var products = {};
    t.Products.forEach(function (p) { products[p.SKU] = p; });

    // stock
    var movesBy = {};
    t.StockMoves.forEach(function (m) { (movesBy[m.LotID] = movesBy[m.LotID] || []).push(m); });
    var leftBy = {};
    t.Lots.forEach(function (l) {
      if (l.BottlesLeft < 0) err('Lot ' + l.LotID + ': BottlesLeft < 0');
      var mv = movesBy[l.LotID] || [];
      var isIn = function (m) { return m.Type === 'PO_IN' || m.Type === 'ADJ_IN' || m.Type === 'TRANSFER_IN'; };
      var ins = sum_(mv.filter(isIn), function (m) { return m.Bottles; });
      var rest = sum_(mv.filter(function (m) { return !isIn(m); }), function (m) { return m.Bottles; });
      if (ins !== l.BottlesIn) err('Lot ' + l.LotID + ': BottlesIn ' + l.BottlesIn + ' ≠ receipt moves ' + ins);
      if (l.BottlesLeft !== l.BottlesIn + rest) err('Lot ' + l.LotID + ': BottlesLeft ' + l.BottlesLeft + ' ≠ BottlesIn + StockMoves ' + (l.BottlesIn + rest));
      var k = l.Entity + '|' + l.SKU;
      leftBy[k] = (leftBy[k] || 0) + l.BottlesLeft;
    });
    t.SaleLines.forEach(function (l) {
      if (l.Kind !== 'product') return;
      var got = sum_(JSON.parse(l.AllocJSON || '[]'), function (a) { return a.Bottles; });
      if (got !== X.Units.toBottles(l.Qty, l.Unit, products[l.SKU].BottlesPerBox)) err(l.DocNo + ' line ' + l.LineNo + ': AllocJSON ≠ line bottles');
    });

    // CS = Σ ขาย K.Fon × Qty of the SO's company-stock lines
    var kfon = {};
    t.CoPrices.forEach(function (r) { kfon[r.SKU + '|' + r.Unit] = r.KFon; });
    var linesOf = {};
    t.SaleLines.forEach(function (l) { (linesOf[l.DocNo] = linesOf[l.DocNo] || []).push(l); });
    t.Sales.forEach(function (d) {
      if (d.Type !== 'CS') return;
      var want = r2_(sum_((linesOf[d.LinkedDoc] || []).filter(function (l) { return l.Source === 'CO'; }), function (l) { return r2_(kfon[l.SKU + '|' + l.Unit] * l.Qty); }));
      if (Math.abs(want - d.Total) > 0.005) err(d.DocNo + ': CS Total ' + d.Total + ' ≠ ' + want);
    });

    // cancelled bills net to zero commission
    var commBy = {};
    t.Commissions.forEach(function (c) { commBy[c.DocNo] = r2_((commBy[c.DocNo] || 0) + c.Amount); });
    t.Sales.forEach(function (d) {
      if (d.Type === 'SO' && d.Status === 'CANCELLED' && Math.abs(commBy[d.DocNo] || 0) > 0.005) err('Commissions ของ ' + d.DocNo + ' (ยกเลิก) รวมไม่เป็น 0: ' + commBy[d.DocNo]);
    });

    // coverage: every report has rows in every month for each entity it applies to
    var months = {}, to = '';
    t.Sales.forEach(function (d) { months[d.Date.slice(0, 7)] = 1; if (d.Date > to) to = d.Date; });
    months = Object.keys(months).sort();
    var paid = {};
    t.Payments.forEach(function (p) { paid[p.DocNo] = r2_((paid[p.DocNo] || 0) + p.Amount); });
    var live = t.Sales.filter(function (d) { return d.Status !== 'CANCELLED'; }), liveBy = {};
    live.forEach(function (d) { liveBy[d.DocNo] = d; });
    var exHead = {};
    t.Expenses.forEach(function (e) { exHead[e.DocNo] = e; });
    months.forEach(function (m) {
      ['CO', 'FON'].forEach(function (e) {
        var docs = live.filter(function (d) { return d.Entity === e && d.Date.slice(0, 7) === m; });
        if (!docs.length) err('coverage: ไม่มีบิลขาย ' + e + ' ' + m);
        var ownLines = docs.some(function (d) { return d.Type !== 'CS' && (linesOf[d.DocNo] || []).some(function (l) { return l.Kind === 'product'; }); });
        if (!ownLines) err('coverage: ไม่มียอดขายรายสินค้า ' + e + ' ' + m);
        if (!t.Expenses.some(function (x) { return x.Entity === e && x.Date.slice(0, 7) === m; })) err('coverage: ไม่มีค่าใช้จ่าย ' + e + ' ' + m);
        var clinic = t.SaleLines.some(function (l) { var d = liveBy[l.DocNo]; return l.ClinicBorrow && d && d.Entity === e && d.Date.slice(0, 7) === m; });
        if (!clinic) err('coverage: ไม่มียืมยาคลินิก ' + e + ' ' + m);
        var owe = t.PO.some(function (p) { return p.Entity === e && p.Date.slice(0, 7) === m && r2_(p.Total - (paid[p.DocNo] || 0)) > 0; }) ||
          (e === 'FON' && live.some(function (d) { return d.Type === 'CS' && d.Date.slice(0, 7) === m && r2_(d.Total - (paid[d.DocNo] || 0)) > 0; }));
        if (!owe) err('coverage: ไม่มียอดค้างจ่าย ' + e + ' ' + m);
      });
      if (!live.some(function (d) { return d.Type === 'SO' && d.Date.slice(0, 7) === m; })) err('coverage: ไม่มียอดขายรายเซลล์ ' + m);
      if (!t.Commissions.some(function (c) { return c.Date.slice(0, 7) === m; })) err('coverage: ไม่มีค่าคอม ' + m);
      var cats = {};
      t.ExpenseLines.forEach(function (l) { if (exHead[l.DocNo].Date.slice(0, 7) === m) cats[l.CategoryID] = 1; });
      if (Object.keys(cats).length < t.ExpenseCategories.length) err('coverage: ใช้หมวดค่าใช้จ่ายไม่ครบ ' + m);
    });
    ['CO', 'FON'].forEach(function (e) {
      if (!t.Lots.some(function (l) { return l.Entity === e && l.BottlesLeft > 0; })) err('coverage: ไม่มีมูลค่าสต๊อก ' + e);
    });

    // tiers, SKUs, mixes, agents
    var tierBills = [0, 0, 0, 0, 0, 0], mix = 0, overrideAgents = {}, ovBills = 0, skus = {};
    t.FonPrices.forEach(function (r) { if (r.Scope.indexOf('A:') === 0) overrideAgents[r.Scope.slice(2)] = 1; });
    live.forEach(function (d) {
      if (d.Type === 'CS') return;
      var ls = (linesOf[d.DocNo] || []).filter(function (l) { return l.Kind === 'product'; });
      ls.forEach(function (l) { skus[l.SKU] = 1; });
      if (d.Type !== 'SO') return;
      var tq = X.Pricing.tierQty(ls.map(function (l) { return { kind: 'product', SKU: l.SKU, Unit: l.Unit, Qty: l.Qty }; }), products), used = {};
      Object.keys(tq).forEach(function (k) { for (var i = TIERS.length - 1; i >= 0; i--) if (tq[k] >= TIERS[i]) { used[i] = 1; break; } });
      Object.keys(used).forEach(function (i) { tierBills[i]++; });
      var g = {};
      ls.forEach(function (l) { var p = products[l.SKU]; g[p.GroupID] = (g[p.GroupID] || '') + l.Unit; });
      if (Object.keys(g).some(function (k) { return g[k].indexOf('box') > -1 && g[k].indexOf('bottle') > -1; })) mix++;
      if (overrideAgents[d.AgentID]) ovBills++;
    });
    tierBills.forEach(function (n, i) { if (n < 5) err('coverage: tier ' + TIERS[i] + '+ ใช้ใน ' + n + ' บิล (ต้อง ≥ 5)'); });
    if (Object.keys(skus).length < 22) err('coverage: ขาย ' + Object.keys(skus).length + ' SKU (ต้อง ≥ 22)');
    if (mix < 10) err('coverage: บิลที่มีทั้งกล่องและขวดใน group เดียวกัน ' + mix + ' (ต้อง ≥ 10)');
    if (ovBills < 30) err('coverage: บิลของ Sale ที่มีราคาเฉพาะ ' + ovBills + ' (ต้อง ≥ 30)');
    t.SaleAgents.forEach(function (a) {
      if (!a.Active && !live.some(function (d) { return d.AgentID === a.AgentID && d.Date.slice(0, 7) === months[0]; })) err('coverage: Sale ที่ปิดใช้ ' + a.AgentID + ' ไม่มีบิลเดือนแรก');
    });
    t.Products.forEach(function (p) {
      if (p.Active) return;
      var ds = t.SaleLines.filter(function (l) { return l.SKU === p.SKU && liveBy[l.DocNo]; }).map(function (l) { return liveBy[l.DocNo].Date.slice(0, 7); });
      if (!ds.length || ds.some(function (m) { return m !== months[0]; })) err('coverage: สินค้าปิดใช้ ' + p.SKU + ' ต้องขายเฉพาะเดือนแรก');
    });

    // clinic, delivery, cancels, credit
    var clinicLines = t.SaleLines.filter(function (l) { return l.ClinicBorrow && liveBy[l.DocNo]; });
    var returned = clinicLines.filter(function (l) { return l.ReturnedAt; }).length;
    if (returned !== 10 || clinicLines.length - returned !== 5) err('coverage: ยืมยาคลินิก คืนแล้ว ' + returned + ' ค้าง ' + (clinicLines.length - returned) + ' (ต้อง 10 + 5)');
    var pending = t.SaleLines.filter(function (l) { var d = liveBy[l.DocNo]; return d && d.Type !== 'CS' && !l.DeliveredAt && !l.ClinicBorrow; });
    var overdue = pending.filter(function (l) { return l.DeliveryDate <= to; }).length;
    if (pending.length < 15 || pending.length > 25 || overdue !== 5) err('coverage: รอส่ง ' + pending.length + ' รายการ เลยกำหนด ' + overdue + ' (ต้อง ~20 / 5)');
    var cancelled = function (type) { return t.Sales.filter(function (d) { return d.Type === type && d.Status === 'CANCELLED'; }).length; };
    if (cancelled('SO') !== 12 || cancelled('CO') !== 4) err('coverage: ยกเลิก SO ' + cancelled('SO') + ' CO ' + cancelled('CO') + ' (ต้อง 12 / 4)');
    if (t.Sales.filter(function (d) { return d.Type === 'CS' && d.Status === 'CANCELLED'; }).length < 3) err('coverage: CS ที่ถูกยกเลิก < 3');
    var lateNeg = t.Commissions.filter(function (c) { var d = t.Sales.filter(function (x) { return x.DocNo === c.DocNo; })[0]; return c.Amount < 0 && d && c.Date.slice(0, 7) !== d.Date.slice(0, 7); });
    if (!lateNeg.length) err('coverage: ไม่มีค่าคอมติดลบข้ามเดือน');
    var oldDue = live.filter(function (d) { return d.PayMethod === 'CREDIT' && d.Type !== 'CS' && !(paid[d.DocNo] > 0) && d.Date <= addDays_(to, -30); }).length;
    if (oldDue < 5) err('coverage: บิลเครดิตค้างเกิน 30 วัน ' + oldDue + ' (ต้อง ≥ 5)');

    // stock shape
    var oos = 0, under = 0;
    t.Products.forEach(function (p) {
      var left = leftBy[p.StockOwner + '|' + p.SKU];
      if (left === undefined) return;
      if (left === 0) oos++;
      else if (left < p.BottlesPerBox) under++;
    });
    if (oos !== 2 || under !== 3) err('coverage: สินค้าหมด ' + oos + ' ต่ำกว่า 1 กล่อง ' + under + ' (ต้อง 2 / 3)');
    var lotsBy = {};
    t.Lots.forEach(function (l) { var k = l.Entity + '|' + l.SKU; (lotsBy[k] = lotsBy[k] || {})[l.CostPerBottle] = 1; });
    if (Object.keys(lotsBy).filter(function (k) { return Object.keys(lotsBy[k]).length >= 3; }).length < 3) err('coverage: SKU ที่มี ≥ 3 ล็อตต้นทุนต่างกัน < 3');
    if (t.Lots.filter(function (l) { return l.BottlesLeft === 0; }).length < 4) err('coverage: ล็อตที่หมด < 4');
    var split = {};
    t.SaleLines.forEach(function (l) { if (l.AllocJSON && JSON.parse(l.AllocJSON).length > 1) split[l.DocNo] = 1; });
    if (Object.keys(split).length < 5) err('coverage: บิลที่ตัดจาก 2 ล็อต < 5');
    var soon = t.Lots.filter(function (l) { return l.Expiry && l.BottlesLeft > 0 && l.Expiry <= addDays_(to, 60); }).length;
    if (soon !== 5) err('coverage: ล็อตใกล้หมดอายุ (≤ 60 วัน) ' + soon + ' (ต้อง 5)');
    return errs;
  }
  function addDays_(s, n) { return add_(s, n); }

  return { build: build, check: check };
})();
if (typeof module !== 'undefined') module.exports = SeedGen;
