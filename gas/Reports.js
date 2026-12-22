// Dashboard and reports. Aggregation maths lives in ReportCalc (pure, tested).

function inYm_(date, ym) { return String(date || '').replace(/-/g, '').slice(0, 6) === ym; }
function inRange_(date, from, to) { date = String(date || '').slice(0, 10); return (!from || date >= from) && (!to || date <= to); }
function pct_(a, b) { return b ? Math.round(a / b * 1000) / 10 : 0; }

/** Bottles of a sale line (product lines only). */
function lineBottles_(l, products) {
  var p = products[l.SKU];
  return p ? Units.toBottles(Number(l.Qty) || 0, l.Unit, Number(p.BottlesPerBox) || 1) : 0;
}

/** Report-ready lines for a set of docs: own lines for SO/CO; for CS, the SO's company-stock lines valued at ขาย K.Fon (= CostTotal). */
function docLines_(docs) {
  var byDoc = {}, csOf = {};
  docs.forEach(function (d) { if (d.Type === 'CS') csOf[d.LinkedDoc] = d; else byDoc[d.DocNo] = d; });
  var out = [];
  getRows_('SaleLines').forEach(function (l) {
    if (byDoc[l.DocNo]) out.push({ DocNo: l.DocNo, DocStatus: byDoc[l.DocNo].Status, Kind: l.Kind, SKU: l.SKU, Unit: l.Unit, Qty: l.Qty, Amount: l.Amount, line: l });
    var cs = csOf[l.DocNo];
    if (cs && l.Source === 'CO') out.push({ DocNo: cs.DocNo, DocStatus: cs.Status, Kind: l.Kind, SKU: l.SKU, Unit: l.Unit, Qty: l.Qty, Amount: l.CostTotal, line: l });
  });
  return out;
}

/** Cached front door (see cachedRead_ in Db.js). */
function getDashboard(token, o) {
  var s = requireAuth_(token);
  return cachedRead_(s, 'getDashboard', [o], function () { return getDashboardRaw_(token, o); });
}
function getDashboardRaw_(token, o) {
  var s = requireAuth_(token);
  o = o || {};
  Perm.assert(s.role !== 'staff', 'Dashboard มีข้อมูลต้นทุน');
  var view = o.view || 'CO', ym = o.ym || ymNow_();
  if (s.role === 'company') Perm.assert(view === 'CO', 'Company admin ดูได้เฉพาะฝั่ง' + stockName_('CO'));
  var ents = view === 'ALL' ? ['CO', 'FON'] : [view];
  ents.forEach(function (e) { Perm.assert(Perm.canSee(s, e) && Perm.seesCost(s, e), 'ไม่มีสิทธิ์ดูข้อมูลฝั่งนี้'); });
  var sales = getRows_('Sales').filter(function (d) { return ents.indexOf(d.Entity) > -1; });
  var all = ReportCalc.activeDocs(sales, { excludeCS: view === 'ALL' });
  if (view === 'ALL') {   // swap the SO's ขาย K.Fon cost of company-stock lines for the CS's FIFO cost
    var cs = byKeyOf_(sales.filter(function (d) { return d.Type === 'CS' && d.Status !== 'CANCELLED'; }), 'LinkedDoc');
    all = all.map(function (d) { var c = cs[d.DocNo]; if (c) d.CostTotal = round2_((d.CostTotal || 0) - (c.Total || 0) + (c.CostTotal || 0)); return d; });
  }
  var month = all.filter(function (d) { return inYm_(d.Date, ym); });
  var exHeads = {};
  getRows_('Expenses').forEach(function (e) { if (ents.indexOf(e.Entity) > -1) exHeads[e.DocNo] = e; });
  var exLines = getRows_('ExpenseLines').filter(function (l) { return exHeads[l.DocNo]; }).map(function (l) { return { Date: exHeads[l.DocNo].Date, CategoryID: l.CategoryID, Amount: l.Amount }; });
  var monthEx = exLines.filter(function (l) { return inYm_(l.Date, ym); });

  var p = ReportCalc.profit(month, monthEx), gross = round2_(p.Sales - p.Cost);
  var custs = {};
  month.forEach(function (d) { if (d.CustomerID) custs[d.CustomerID] = 1; });
  var cards = { revenue: p.Sales, cost: p.Cost, profit: gross, marginPct: pct_(gross, p.Sales), customers: Object.keys(custs).length,
    expenses: p.Expenses, netProfit: p.Profit, netPct: pct_(p.Profit, p.Sales) };

  var monthly = ReportCalc.monthSeries(all, ym, 6).map(function (m) {
    var docs = all.filter(function (d) { return inYm_(d.Date, m.ym); }), ex = exLines.filter(function (l) { return inYm_(l.Date, m.ym); });
    var q = ReportCalc.profit(docs, ex);
    return { ym: m.ym, revenue: q.Sales, costPlusExpense: round2_(q.Cost + q.Expenses), netProfit: q.Profit };
  });

  var cats = byKeyOf_(getRows_('ExpenseCategories'), 'ID');
  var expenseShare = ReportCalc.sumBy(monthEx, function (l) { return l.CategoryID; }, function (l) { return l.Amount; }).map(function (r) {
    return { CategoryID: r.key, Name: cats[r.key] ? cats[r.key].Name : r.key, Amount: r.value, Pct: pct_(r.value, p.Expenses) };
  });

  var products = byKeyOf_(getRows_('Products'), 'SKU');
  var lines = docLines_(month).map(function (l) { l.Bottles = l.Kind === 'product' ? lineBottles_(l, products) : 0; return l; });
  var top20 = ReportCalc.topProducts(lines, 20).map(function (t) {
    var pr = products[t.SKU] || {};
    return { SKU: t.SKU, Name: pr.Name || t.SKU, Qty: Units.format(t.Bottles, Number(pr.BottlesPerBox) || 1), Bottles: t.Bottles, GroupID: pr.GroupID, Amount: t.Amount };
  });
  return { view: view, ym: ym, cards: cards, daily: ReportCalc.daySeries(month, ym), monthly: monthly, expenseShare: expenseShare, top20: top20 };
}

var REPORTS_ = {
  sales_by_doc: { title: 'ยอดขายรายบิล', cost: false },
  sales_by_customer: { title: 'ยอดขายรายลูกค้า', cost: false },
  sales_by_product: { title: 'ยอดขายรายสินค้า', cost: false },
  sales_by_agent: { title: 'ยอดขายรายเซลล์', cost: false, fonOnly: true },
  profit: { title: 'กำไรขาดทุน', cost: true },
  commission_by_admin: { title: 'ค่าคอมแอดมิน', cost: false, fonOnly: true },
  payables: { title: 'ยอดค้างจ่าย', cost: true },
  stock_value: { title: 'มูลค่าสต๊อก', cost: true },
  clinic_borrow: { title: 'ยืม-คืนยาคลินิก', cost: false }
};

/** Cached front door (see cachedRead_ in Db.js). */
function getReport(token, name, f) {
  var s = requireAuth_(token);
  return cachedRead_(s, 'getReport', [name, f], function () { return getReportRaw_(token, name, f); });
}
function getReportRaw_(token, name, f) {
  var s = requireAuth_(token);
  f = f || {};
  var def = REPORTS_[name];
  if (!def) throw new Error('ไม่รู้จักรายงาน ' + name);
  var ent = f.Entity;
  Perm.assert(CONFIG.ENTITIES.indexOf(ent) > -1 && Perm.canSee(s, ent), 'ไม่มีสิทธิ์ดูรายงานฝั่งนี้');
  if (def.cost) Perm.assert(Perm.seesCost(s, ent), 'รายงานนี้มีข้อมูลต้นทุน');
  if (def.fonOnly && ent !== 'FON') throw new Error('รายงานนี้มีเฉพาะฝั่ง' + stockName_('FON'));
  var from = f.from || '', to = f.to || '';
  var out = REPORT_BUILDERS_[name](s, ent, from, to);
  out.title = def.title;
  out = Perm.stripCost(out, s);
  out.csv = ReportCalc.toCsv(out.rows.map(function (r) { var o = {}; out.headers.forEach(function (h) { o[h.label] = r[h.key]; }); return o; }), out.headers.map(function (h) { return h.label; }));
  return out;
}

/** Expense lines of one side in a date range: [{Date, Amount}]. */
function expenseLinesFor_(ent, from, to) {
  var heads = {};
  getRows_('Expenses').forEach(function (e) { if (e.Entity === ent && inRange_(e.Date, from, to)) heads[e.DocNo] = e; });
  return getRows_('ExpenseLines').filter(function (l) { return heads[l.DocNo]; }).map(function (l) { return { Date: heads[l.DocNo].Date, Amount: l.Amount }; });
}

/** P&L drill-down for a date range: the summary plus every sale line with its cost and price.
 *  CS lines (company -> K.Fon) are the SO's company-stock lines: sold at the K.Fon price, costed at their FIFO lots. */
function getProfitDetail(token, f) {
  var s = requireAuth_(token);
  f = f || {};
  var ent = f.Entity, from = f.from || '', to = f.to || '';
  Perm.assert(CONFIG.ENTITIES.indexOf(ent) > -1 && Perm.canSee(s, ent), 'ไม่มีสิทธิ์ดูรายงานฝั่งนี้');
  Perm.assert(Perm.seesCost(s, ent), 'รายงานนี้มีข้อมูลต้นทุน');
  return cachedRead_(s, 'getProfitDetail', [f], function () {
    var docs = ReportCalc.activeDocs(saleDocsFor_(s, ent, from, to)), own = {}, csOf = {};
    docs.forEach(function (d) { if (d.Type === 'CS') csOf[d.LinkedDoc] = d; else own[d.DocNo] = d; });
    var products = byKeyOf_(getRows_('Products'), 'SKU'), lotCost = {}, rows = [];
    getRows_('Lots').forEach(function (l) { lotCost[l.LotID] = Number(l.CostPerBottle) || 0; });
    var r4 = function (n) { return Math.round(n * 10000) / 10000; };
    getRows_('SaleLines').forEach(function (l) {
      var d = own[l.DocNo], cs = l.Source === 'CO' ? csOf[l.DocNo] : null;
      if (!d && !cs) return;
      var qty = Number(l.Qty) || 0, prod = l.Kind === 'product';
      var base = { Item: prod ? ((products[l.SKU] || {}).Name || l.SKU) : (l.Description || 'รายการอื่น'), SKU: prod ? l.SKU : '', Qty: qty, Unit: prod ? (l.Unit === 'box' ? 'กล่อง' : 'ขวด') : '', LineNo: Number(l.LineNo) || 0 };
      if (d) rows.push(Object.assign({ Date: String(d.Date).slice(0, 10), DocNo: d.DocNo, Cost: Number(l.CostTotal) || 0, UnitCost: Number(l.UnitCost) || 0, Sales: Number(l.Amount) || 0, UnitPrice: Number(l.UnitPrice) || 0 }, base));
      if (cs) {
        var c = 0;
        if (Borrow.isPending(l)) c = Borrow.estimate(l);
        else Borrow.allocsOf(l).forEach(function (a) { c += (Number(a.Bottles) || 0) * (lotCost[a.LotID] || 0); });
        c = round2_(c);
        rows.push(Object.assign({ Date: String(cs.Date).slice(0, 10), DocNo: cs.DocNo, Cost: c, UnitCost: qty ? r4(c / qty) : 0, Sales: Number(l.CostTotal) || 0, UnitPrice: Number(l.UnitCost) || 0 }, base));
      }
    });
    docs.forEach(function (d) {
      if (Number(d.Discount)) rows.push({ Date: String(d.Date).slice(0, 10), DocNo: d.DocNo, Item: 'ส่วนลดท้ายบิล', SKU: '', Qty: 0, Unit: '', LineNo: 1e6, Cost: 0, UnitCost: 0, Sales: -Number(d.Discount), UnitPrice: 0, disc: true });
    });
    rows.sort(function (a, b) { return a.Date !== b.Date ? (a.Date < b.Date ? -1 : 1) : a.DocNo !== b.DocNo ? (a.DocNo < b.DocNo ? -1 : 1) : a.LineNo - b.LineNo; });
    var p = ReportCalc.profit(docs, expenseLinesFor_(ent, from, to));
    return { from: from, to: to, rows: rows,
      summary: { Bills: docs.length, Lines: rows.filter(function (r) { return !r.disc; }).length, Sales: p.Sales, Cost: p.Cost, Gross: round2_(p.Sales - p.Cost), MarginPct: pct_(p.Sales - p.Cost, p.Sales), Expenses: p.Expenses, Profit: p.Profit } };
  });
}

function saleDocsFor_(s, ent, from, to) {
  return getRows_('Sales').filter(function (d) { return d.Entity === ent && (d.Type === 'SO' || d.Type === 'CO' || (d.Type === 'CS' && canOpenSale_(s, d))) && inRange_(d.Date, from, to); });
}

/** Bills and total per (key, day): [{key, Date, Bills, Total}]. */
function perKeyDay_(docs, keyFn) {
  var by = {}, out = [];
  docs.forEach(function (d) {
    var k = keyFn(d), dt = String(d.Date).slice(0, 10), id = k + '|' + dt;
    if (!by[id]) { by[id] = { key: k, Date: dt, Bills: 0, Total: 0 }; out.push(by[id]); }
    by[id].Bills++; by[id].Total = round2_(by[id].Total + (Number(d.Total) || 0));
  });
  return out;
}
/** Sort report rows by a text column, then by date. */
function sortKeyDay_(rows, col) {
  return rows.sort(function (a, b) { var c = String(a[col]).localeCompare(String(b[col]), 'th'); return c || (a.Date < b.Date ? -1 : a.Date > b.Date ? 1 : 0); });
}

var REPORT_BUILDERS_ = {
  sales_by_doc: function (s, ent, from, to) {
    var paid = paidByDoc_(), cust = byKeyOf_(getRows_('Customers'), 'CustomerID'), ag = byKeyOf_(getRows_('SaleAgents'), 'AgentID');
    var docs = saleDocsFor_(s, ent, from, to).sort(function (a, b) { return a.Date === b.Date ? (a.DocNo < b.DocNo ? -1 : 1) : (a.Date < b.Date ? -1 : 1); });
    var rows = docs.map(function (d) {
      var c = d.Status === 'CANCELLED';
      return { DocNo: d.DocNo, Date: d.Date, Customer: d.Type === 'CS' ? stockName_('FON') : (cust[d.CustomerID] ? cust[d.CustomerID].Name : ''), Agent: ag[d.AgentID] ? ag[d.AgentID].Name : '',
        Total: d.Total, Paid: paid[d.DocNo] || 0, Outstanding: c ? 0 : round2_(d.Total - (paid[d.DocNo] || 0)), Status: c ? 'ยกเลิก' : d.Status === 'DELIVERED' ? 'ส่งครบ' : 'รอส่ง', neg: c };
    });
    var act = rows.filter(function (r) { return !r.neg; });
    return { headers: [{ key: 'DocNo', label: 'เลขที่' }, { key: 'Date', label: 'วันที่' }, { key: 'Customer', label: 'ลูกค้า' }, { key: 'Agent', label: 'Sale' },
      { key: 'Total', label: 'ยอดสุทธิ', num: true }, { key: 'Paid', label: 'ชำระแล้ว', num: true }, { key: 'Outstanding', label: 'ค้างชำระ', num: true }, { key: 'Status', label: 'สถานะ' }],
      rows: rows, totals: { Total: round2_(act.reduce(function (a, r) { return a + r.Total; }, 0)), Paid: round2_(act.reduce(function (a, r) { return a + r.Paid; }, 0)), Outstanding: round2_(act.reduce(function (a, r) { return a + r.Outstanding; }, 0)) } };
  },
  sales_by_customer: function (s, ent, from, to) {
    var cust = byKeyOf_(getRows_('Customers'), 'CustomerID');
    var docs = ReportCalc.activeDocs(saleDocsFor_(s, ent, from, to));
    var name = function (k) { return k === '-' ? stockName_('FON') + ' (CS)' : (cust[k] ? cust[k].Name : k); };
    var rows = docs.map(function (d) { return { Customer: name(d.CustomerID || '-'), Date: String(d.Date).slice(0, 10), DocNo: d.DocNo, Bills: 1, Total: round2_(Number(d.Total) || 0) }; });
    rows.sort(function (a, b) { var c = String(a.Customer).localeCompare(String(b.Customer), 'th'); return c || (a.Date === b.Date ? (a.DocNo < b.DocNo ? -1 : 1) : (a.Date < b.Date ? -1 : 1)); });
    return { headers: [{ key: 'Customer', label: 'ลูกค้า' }, { key: 'Date', label: 'วันที่' }, { key: 'DocNo', label: 'เลขที่ SO' }, { key: 'Bills', label: 'จำนวนบิล', num: true }, { key: 'Total', label: 'ยอดขาย', num: true }], rows: rows,
      totals: { Bills: docs.length, Total: round2_(docs.reduce(function (a, d) { return a + d.Total; }, 0)) } };
  },
  sales_by_product: function (s, ent, from, to) {
    var products = byKeyOf_(getRows_('Products'), 'SKU'), docs = ReportCalc.activeDocs(saleDocsFor_(s, ent, from, to)), day = {};
    docs.forEach(function (d) { day[d.DocNo] = String(d.Date).slice(0, 10); });
    var byDay = {};
    docLines_(docs).forEach(function (l) { l.Bottles = l.Kind === 'product' ? lineBottles_(l, products) : 0; (byDay[day[l.DocNo]] = byDay[day[l.DocNo]] || []).push(l); });
    var rows = [];
    Object.keys(byDay).forEach(function (dt) {
      ReportCalc.topProducts(byDay[dt], 100000).forEach(function (t) {
        var p = products[t.SKU] || {};
        rows.push({ Name: t.SKU + ' · ' + (p.Name || t.SKU), SKU: t.SKU, Date: dt, Qty: Units.format(t.Bottles, Number(p.BottlesPerBox) || 1), Bottles: t.Bottles, Amount: t.Amount });
      });
    });
    return { headers: [{ key: 'Name', label: 'SKU · สินค้า' }, { key: 'Date', label: 'วันที่' }, { key: 'Qty', label: 'จำนวน', num: true }, { key: 'Amount', label: 'ยอดขาย', num: true }], rows: sortKeyDay_(rows, 'Name'),
      totals: { Amount: round2_(rows.reduce(function (a, r) { return a + r.Amount; }, 0)) } };
  },
  sales_by_agent: function (s, ent, from, to) {
    var ag = byKeyOf_(getRows_('SaleAgents'), 'AgentID'), grp = byKeyOf_(getRows_('SaleGroups'), 'GroupID');
    var docs = ReportCalc.activeDocs(saleDocsFor_(s, ent, from, to)).filter(function (d) { return d.Type === 'SO'; });
    var cust = byKeyOf_(getRows_('Customers'), 'CustomerID');
    var rows = docs.map(function (d) {
      var a = ag[d.AgentID] || {};
      return { Group: grp[a.GroupID] ? grp[a.GroupID].Name : '', Agent: a.Name || d.AgentID || '–', Date: String(d.Date).slice(0, 10), DocNo: d.DocNo, Customer: cust[d.CustomerID] ? cust[d.CustomerID].Name : '',
        Bills: 1, Total: round2_(Number(d.Total) || 0), AgentID: d.AgentID || '' };
    });
    rows.sort(function (a, b) {
      var c = String(a.Group).localeCompare(String(b.Group), 'th') || String(a.Agent).localeCompare(String(b.Agent), 'th');
      return c || (a.Date === b.Date ? (a.DocNo < b.DocNo ? -1 : 1) : (a.Date < b.Date ? -1 : 1));
    });
    return { headers: [{ key: 'Group', label: 'Sale group' }, { key: 'Agent', label: 'Sale' }, { key: 'Date', label: 'วันที่' }, { key: 'DocNo', label: 'เลขที่ SO' }, { key: 'Customer', label: 'ลูกค้า' },
      { key: 'Bills', label: 'จำนวนบิล', num: true }, { key: 'Total', label: 'ยอดขาย', num: true }], rows: rows,
      totals: { Bills: docs.length, Total: round2_(docs.reduce(function (a, d) { return a + d.Total; }, 0)) } };
  },
  profit: function (s, ent, from, to) {
    var docs = ReportCalc.activeDocs(saleDocsFor_(s, ent, from, to));
    var ex = expenseLinesFor_(ent, from, to);
    var months = {};
    docs.forEach(function (d) { months[String(d.Date).slice(0, 7)] = 1; });
    ex.forEach(function (e) { months[String(e.Date).slice(0, 7)] = 1; });
    var rows = Object.keys(months).sort().map(function (m) {
      var p = ReportCalc.profit(docs.filter(function (d) { return String(d.Date).slice(0, 7) === m; }), ex.filter(function (e) { return String(e.Date).slice(0, 7) === m; }));
      return { Month: m, Sales: p.Sales, Cost: p.Cost, Gross: round2_(p.Sales - p.Cost), Expenses: p.Expenses, Profit: p.Profit, neg: p.Profit < 0 };
    });
    var t = ReportCalc.profit(docs, ex);
    return { headers: [{ key: 'Month', label: 'เดือน' }, { key: 'Sales', label: 'ยอดขาย', num: true }, { key: 'Cost', label: 'ต้นทุน', num: true }, { key: 'Gross', label: 'กำไรขั้นต้น', num: true },
      { key: 'Expenses', label: 'ค่าใช้จ่าย', num: true }, { key: 'Profit', label: 'กำไรสุทธิ', num: true }], rows: rows,
      totals: { Sales: t.Sales, Cost: t.Cost, Gross: round2_(t.Sales - t.Cost), Expenses: t.Expenses, Profit: t.Profit } };
  },
  commission_by_admin: function (s, ent, from, to) {
    var users = byKeyOf_(getRows_('Users'), 'UserID'), grp = byKeyOf_(getRows_('ProductGroups'), 'ID'), prod = byKeyOf_(getRows_('Products'), 'SKU');
    var inRng = getRows_('Commissions').filter(function (c) { return inRange_(c.Date, from, to); }), need = {}, linesBy = {};
    inRng.forEach(function (c) { need[c.DocNo] = 1; });
    getRows_('SaleLines').forEach(function (l) { if (need[l.DocNo] && l.Kind === 'product') (linesBy[l.DocNo] = linesBy[l.DocNo] || []).push(l); });
    var rows = inRng.map(function (c) {
      return { Admin: users[c.UserID] ? users[c.UserID].Name : c.UserID, Date: c.Date, DocNo: c.DocNo, Group: grp[c.GroupID] ? grp[c.GroupID].Name : /^SKU:/.test(c.GroupID) && prod[c.GroupID.slice(4)] ? prod[c.GroupID.slice(4)].Name + ' (ไม่มี group)' : c.GroupID,
        Unit: c.Unit === 'box' ? 'กล่อง' : 'ขวด', Qty: c.Qty, QtyU: c.Qty + ' ' + (c.Unit === 'box' ? 'กล่อง' : 'ขวด'), PerUnit: c.PerUnit, Amount: c.Amount, neg: c.Amount < 0,
        Items: (linesBy[c.DocNo] || []).filter(function (l) { return l.Unit === c.Unit && prod[l.SKU] && Pricing.groupKey(prod[l.SKU]) === c.GroupID; }).map(function (l) {
          return { SKU: l.SKU, Name: prod[l.SKU].Name, QtyU: (c.Qty < 0 ? -Number(l.Qty) : Number(l.Qty)) + ' ' + (c.Unit === 'box' ? 'กล่อง' : 'ขวด') };
        }) };
    }).sort(function (a, b) { return a.Admin === b.Admin ? (a.Date === b.Date ? (a.DocNo < b.DocNo ? -1 : 1) : (a.Date < b.Date ? -1 : 1)) : (a.Admin < b.Admin ? -1 : 1); });
    var byAdmin = ReportCalc.sumBy(rows, function (r) { return r.Admin; }, function (r) { return r.Amount; }).map(function (r) { return { Admin: r.key, Amount: r.value }; });
    return { headers: [{ key: 'Admin', label: 'แอดมิน' }, { key: 'Date', label: 'วันที่' }, { key: 'DocNo', label: 'บิล' }, { key: 'Group', label: 'Product group' },
      { key: 'QtyU', label: 'จำนวน', num: true }, { key: 'PerUnit', label: 'ต่อหน่วย', num: true }, { key: 'Amount', label: 'ค่าคอม', num: true }], rows: rows,
      totals: { Amount: round2_(rows.reduce(function (a, r) { return a + r.Amount; }, 0)) }, byAdmin: byAdmin };
  },
  payables: function (s, ent, from, to) {
    var paid = paidByDoc_(), vendors = byKeyOf_(getRows_('Vendors'), 'VendorID'), rows = [];
    getRows_('PO').forEach(function (p) {
      if (p.Entity !== ent || p.Status === 'CANCELLED' || !inRange_(p.Date, from, to)) return;
      var out = round2_(p.Total - (paid[p.DocNo] || 0));
      if (out > 0) rows.push({ DocNo: p.DocNo, Date: p.Date, Creditor: vendors[p.VendorID] ? vendors[p.VendorID].Name : p.VendorID, Total: p.Total, Paid: paid[p.DocNo] || 0, Outstanding: out });
    });
    if (ent === 'FON') getRows_('Sales').forEach(function (d) {   // ค้างจ่ายบริษัท = outstanding on CS documents
      if (d.Type !== 'CS' || d.Status === 'CANCELLED' || !inRange_(d.Date, from, to)) return;
      var out = round2_(d.Total - (paid[d.DocNo] || 0));
      if (out > 0) rows.push({ DocNo: d.DocNo, Date: d.Date, Creditor: stockName_('CO') + ' (ค้างจ่าย' + stockName_('CO') + ')', Total: d.Total, Paid: paid[d.DocNo] || 0, Outstanding: out });
    });
    rows.sort(function (a, b) { return a.Date < b.Date ? -1 : a.Date > b.Date ? 1 : 0; });
    return { headers: [{ key: 'DocNo', label: 'เอกสาร' }, { key: 'Date', label: 'วันที่' }, { key: 'Creditor', label: 'เจ้าหนี้' }, { key: 'Total', label: 'ยอดรวม', num: true },
      { key: 'Paid', label: 'จ่ายแล้ว', num: true }, { key: 'Outstanding', label: 'ค้างจ่าย', num: true }], rows: rows,
      totals: { Total: round2_(rows.reduce(function (a, r) { return a + r.Total; }, 0)), Outstanding: round2_(rows.reduce(function (a, r) { return a + r.Outstanding; }, 0)) } };
  },
  stock_value: function (s, ent) {
    var products = getRows_('Products').filter(function (p) { return p.StockOwner === ent; }), bySku = byKeyOf_(products, 'SKU');
    var lots = getRows_('Lots').filter(function (l) { return l.Entity === ent; }), rows = [];
    // คุณฝน's stock: one row per product per sub-warehouse (company stock has no sub-warehouses)
    var whs = ent === 'FON' ? getRows_('Warehouses') : [], names = byKeyOf_(whs, 'ID'), ids = {};
    lots.forEach(function (l) { ids[ent === 'FON' ? Warehouse.of(l) : ''] = 1; });
    Object.keys(ids).sort().forEach(function (wh) {
      var mine = wh ? lots.filter(Warehouse.inWh(wh)) : lots;
      StockCalc.summary(mine, listOpenLines_(ent, wh), bySku).filter(function (r) { return r.Available > 0; }).forEach(function (r) {
        var p = bySku[r.SKU] || {}, row = { SKU: r.SKU, Name: p.Name || r.SKU, Available: r.Display, Bottles: r.Available, Value: r.Value };
        if (wh) { row.Warehouse = names[wh] ? names[wh].Name : wh; row.WhID = wh; }
        rows.push(row);
      });
    });
    rows.sort(function (a, b) { return (a.WhID || '').localeCompare(b.WhID || '') || b.Value - a.Value; });
    var heads = [{ key: 'SKU', label: 'SKU' }, { key: 'Name', label: 'สินค้า' }];
    if (ent === 'FON') heads.push({ key: 'Warehouse', label: 'คลัง' });
    return { headers: heads.concat([{ key: 'Available', label: 'คงเหลือ (พร้อมขาย)', num: true }, { key: 'Value', label: 'มูลค่า', num: true }]), rows: rows,
      totals: { Value: round2_(rows.reduce(function (a, r) { return a + r.Value; }, 0)) } };
  },
  clinic_borrow: function (s, ent, from, to) {
    var heads = {}, cust = byKeyOf_(getRows_('Customers'), 'CustomerID'), clinics = byKeyOf_(getRows_('Clinics'), 'ClinicID'), products = byKeyOf_(getRows_('Products'), 'SKU');
    getRows_('Sales').forEach(function (d) { if (d.Entity === ent && d.Status !== 'CANCELLED' && (d.Type === 'SO' || d.Type === 'CO') && inRange_(d.Date, from, to)) heads[d.DocNo] = d; });
    var rows = getRows_('SaleLines').filter(function (l) { return heads[l.DocNo] && l.ClinicBorrow; }).map(function (l) {
      var d = heads[l.DocNo];
      return { Date: d.Date, Clinic: clinics[l.ClinicID] ? clinics[l.ClinicID].Name : l.ClinicID, ClinicID: l.ClinicID, DocNo: l.DocNo, LineNo: l.LineNo,
        Customer: cust[d.CustomerID] ? cust[d.CustomerID].Name : '', Product: (products[l.SKU] || {}).Name || l.SKU, Qty: l.Qty + ' ' + (l.Unit === 'box' ? 'กล่อง' : 'ขวด'),
        Status: l.ReturnedAt ? 'คืนแล้ว' : 'ค้างคืน', ReturnedAt: l.ReturnedAt ? String(l.ReturnedAt).slice(0, 10) : '', open: !l.ReturnedAt };
    }).sort(function (a, b) { return a.Date < b.Date ? 1 : a.Date > b.Date ? -1 : 0; });
    return { headers: [{ key: 'Date', label: 'วันที่ยืม' }, { key: 'Clinic', label: 'คลินิก' }, { key: 'DocNo', label: 'บิลขาย' }, { key: 'Customer', label: 'ลูกค้า' }, { key: 'Product', label: 'สินค้า' },
      { key: 'Qty', label: 'จำนวน', num: true }, { key: 'Status', label: 'สถานะ' }, { key: 'ReturnedAt', label: 'วันที่คืน' }], rows: rows,
      totals: { open: rows.filter(function (r) { return r.open; }).length } };
  }
};
