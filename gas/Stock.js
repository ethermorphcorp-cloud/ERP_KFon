// Stock: summary per entity, lots, reserved lines and manual adjustments.
var ADJ_REASONS_ = ['COUNT', 'DAMAGE', 'OTHER'];

function fifoOrder_(a, b) {
  if (a.ReceivedDate !== b.ReceivedDate) return a.ReceivedDate < b.ReceivedDate ? -1 : 1;
  return a.LotID < b.LotID ? -1 : a.LotID > b.LotID ? 1 : 0;
}

/** One row per product of this stock owner (zero-stock products included). */
/** Cached front door (see cachedRead_ in Db.js). */
/** wh (optional, คุณฝน only): one warehouse; omitted = all, each row then carries ByWh {whId: bottles left}. */
function getStock(token, entity, wh) {
  var s = requireAuth_(token);
  return cachedRead_(s, 'getStock', [entity, wh || ''], function () { return getStockRaw_(token, entity, wh); });
}
function getStockRaw_(token, entity, wh) {
  var s = requireAuth_(token);
  Perm.assert(CONFIG.ENTITIES.indexOf(entity) > -1 && Perm.canSee(s, entity), 'ไม่มีสิทธิ์ดูสต๊อกนี้');
  var products = getRows_('Products').filter(function (p) { return p.StockOwner === entity; });
  var bySku = byKeyOf_(products, 'SKU');
  wh = wh || '';
  var allLots = getRows_('Lots').filter(function (l) { return l.Entity === entity; });
  var lots = wh ? allLots.filter(Warehouse.inWh(wh)) : allLots, byWh = {};
  allLots.forEach(function (l) { var w = Warehouse.of(l), b = byWh[l.SKU] || (byWh[l.SKU] = {}); b[w] = (b[w] || 0) + (Number(l.BottlesLeft) || 0); });
  var owedMap = clinicOwed_(byKeyOf_(getRows_('Products'), 'SKU')), owed = [];
  // bottles owed to clinics are held in the main warehouse (hand-backs come out of it)
  if (!wh || wh === Warehouse.DEFAULT) Object.keys(owedMap).forEach(function (k) { var i = k.indexOf('|'); if (k.slice(0, i) === entity) owed.push({ SKU: k.slice(i + 1), Bottles: owedMap[k] }); });
  var sum = byKeyOf_(StockCalc.summary(lots, listOpenLines_(entity, wh), bySku, owed), 'SKU');
  var next = {};
  lots.filter(function (l) { return Number(l.BottlesLeft) > 0; }).sort(fifoOrder_).forEach(function (l) { if (!next[l.SKU]) next[l.SKU] = l.LotID; });
  var rows = products.map(function (p) {
    var r = sum[p.SKU] || { Available: 0, Reserved: 0, OnHand: 0, Value: 0 }, per = Number(p.BottlesPerBox) || 1;
    return { SKU: p.SKU, Name: p.Name, CategoryID: p.CategoryID, BrandID: p.BrandID, GroupID: p.GroupID, BottlesPerBox: per, Active: p.Active,
      Available: r.Available, Reserved: r.Reserved, OnHand: r.OnHand, Value: r.Value, NextLot: next[p.SKU] || '', ByWh: byWh[p.SKU] || {},
      MinStock: Number(p.MinStock) > 0 ? Number(p.MinStock) : null, Status: StockCalc.status(r, per, p.MinStock) };
  }).sort(function (a, b) { return String(a.GroupID).localeCompare(String(b.GroupID)) || a.SKU.localeCompare(b.SKU); });
  return Perm.stripCost(rows, s);
}

function getLots(token, entity, sku) {
  var s = requireAuth_(token);
  Perm.assert(Perm.canSee(s, entity), 'ไม่มีสิทธิ์ดูสต๊อกนี้');
  var lots = getRows_('Lots').filter(function (l) { return l.Entity === entity && l.SKU === sku; }).sort(fifoOrder_).map(clean_);
  return Perm.stripCost(lots, s);
}

function getReserved(token) {
  var s = requireAuth_(token);
  return cachedRead_(s, 'getReserved', [], function () { return getReservedRaw_(token); });
}
function getReservedRaw_(token) {
  var s = requireAuth_(token);
  var heads = {}, cust = byKeyOf_(getRows_('Customers'), 'CustomerID'), products = byKeyOf_(getRows_('Products'), 'SKU');
  getRows_('Sales').forEach(function (d) { if (d.Status !== 'CANCELLED' && (d.Type === 'SO' || d.Type === 'CO')) heads[d.DocNo] = d; });
  return getRows_('SaleLines').filter(function (l) {
    if (!heads[l.DocNo] || l.Kind !== 'product' || !Perm.canSee(s, l.Source)) return false;
    return Borrow.isPending(l) ? !l.ReturnedAt : !l.DeliveredAt;   // owed to a clinic until handed back; otherwise until shipped
  }).map(function (l) {
    var d = heads[l.DocNo], p = products[l.SKU] || {};
    return { DocNo: l.DocNo, Date: d.Date, Customer: cust[d.CustomerID] ? cust[d.CustomerID].Name : '', SKU: l.SKU, Name: p.Name || l.SKU, Entity: l.Source,
      Display: l.Qty + ' ' + unitTh_(l.SKU, l.Unit), DeliveryDate: l.DeliveryDate, ClinicBorrow: !!l.ClinicBorrow, ClinicID: l.ClinicID, Owed: Borrow.isPending(l) && !l.ReturnedAt, Delivered: !!l.DeliveredAt };
  }).sort(function (a, b) { return a.DeliveryDate < b.DeliveryDate ? -1 : a.DeliveryDate > b.DeliveryDate ? 1 : 0; });
}

function adjustStock(token, o) {
  var s = requireAuth_(token);
  o = o || {};
  Perm.assert(CONFIG.ENTITIES.indexOf(o.Entity) > -1 && Perm.seesCost(s, o.Entity), 'ไม่มีสิทธิ์ปรับสต๊อกนี้');
  if (ADJ_REASONS_.indexOf(o.ReasonType) < 0) throw new Error('กรุณาเลือกเหตุผล');
  var note = String(o.Note || '').trim();
  if (o.ReasonType === 'COUNT' && !(Number(o.CountedBottles) >= 0 && Math.floor(Number(o.CountedBottles)) === Number(o.CountedBottles) && o.CountedBottles !== '' && o.CountedBottles !== null)) throw new Error('กรุณากรอกจำนวนที่นับได้');
  if (o.ReasonType === 'DAMAGE' && !(Number(o.Bottles) > 0 && Math.floor(Number(o.Bottles)) === Number(o.Bottles))) throw new Error('จำนวนของเสียต้องเป็นจำนวนเต็มมากกว่า 0');
  if (o.ReasonType === 'OTHER') {
    if (!(Number(o.Bottles) !== 0 && Math.floor(Number(o.Bottles)) === Number(o.Bottles))) throw new Error('กรุณากรอกจำนวน (+ เพิ่ม / − ลด)');
    if (!note) throw new Error('กรุณาระบุหมายเหตุ');
  }
  return withLock_(function () {
    var p = getRows_('Products').filter(function (x) { return x.SKU === o.SKU; })[0];
    if (!p) throw new Error('ไม่พบสินค้า ' + o.SKU);
    if (p.StockOwner !== o.Entity) throw new Error(o.SKU + ' ไม่ใช่สินค้าของสต๊อกนี้');
    var wh = o.Entity === 'FON' ? whCheck_(o.WhID) : Warehouse.DEFAULT;
    var lots = getRows_('Lots').filter(function (l) { return l.Entity === o.Entity && l.SKU === o.SKU && Warehouse.of(l) === wh; });
    var system = lots.reduce(function (a, l) { return a + (Number(l.BottlesLeft) || 0); }, 0);
    var reserved = listOpenLines_(o.Entity, wh).reduce(function (a, x) { return x.SKU === o.SKU ? a + x.Bottles : a; }, 0);
    var delta = o.ReasonType === 'COUNT' ? Number(o.CountedBottles) - (system + reserved) : o.ReasonType === 'DAMAGE' ? -Number(o.Bottles) : Number(o.Bottles);
    if (delta === 0) return { delta: 0, system: system, reserved: reserved };
    var ym = ymNow_(), docNo = DocNo.format(prefix_('ADJ'), ym, nextSeq_('ADJ' + ym));
    if (delta > 0) {
      var latest = lots.slice().sort(fifoOrder_).pop();
      var cpb = o.CostPerBottle !== undefined && o.CostPerBottle !== null && o.CostPerBottle !== '' ? Number(o.CostPerBottle) : latest ? Number(latest.CostPerBottle) || 0 : 0;
      if (!(cpb >= 0)) throw new Error('ต้นทุนต่อขวดไม่ถูกต้อง');
      var lotId = DocNo.lot(ym.slice(2), nextSeqN_('LOT' + ym, 1));
      appendRows_('Lots', [{ LotID: lotId, Entity: o.Entity, SKU: o.SKU, ReceivedDate: todayBkk_(), SourceDoc: docNo, BottlesIn: delta, BottlesLeft: delta, CostPerBottle: cpb, Expiry: '', WhID: wh === Warehouse.DEFAULT ? '' : wh }]);
      addMoves_([{ Entity: o.Entity, SKU: o.SKU, LotID: lotId, Bottles: delta, Type: 'ADJ_IN', RefDoc: docNo }]);
    } else {
      var res;
      try { res = Fifo.allocate(lots.filter(function (l) { return Number(l.BottlesLeft) > 0; }), -delta); }
      catch (e) { throw new Error('ลดได้ไม่เกินของที่ยังไม่ถูกจอง (' + system + ' ขวด) · จองไว้ ' + reserved + ' ขวด'); }
      writeRows_('Lots', res.lots);
      addMoves_(res.allocations.map(function (a) { return { Entity: o.Entity, SKU: o.SKU, LotID: a.LotID, Bottles: -a.Bottles, Type: 'ADJ_OUT', RefDoc: docNo }; }));
    }
    appendRows_('Adjustments', [{ DocNo: docNo, Date: todayBkk_(), Entity: o.Entity, SKU: o.SKU, ReasonType: o.ReasonType,
      CountedBottles: o.ReasonType === 'COUNT' ? Number(o.CountedBottles) : null, Bottles: delta, Note: note, By: s.name, WhID: wh === Warehouse.DEFAULT ? '' : wh }]);
    return { DocNo: docNo, delta: delta, system: system };
  });
}

/** Adjusts several products of one stock (and sub-warehouse) under one reason and one ADJ document:
 *  o = {Entity, WhID, ReasonType, Note, lines: [{SKU, Unit, Qty}]} — each line counted in its own unit.
 *  Every line is checked before anything is written, so a bad line leaves the stock untouched. */
function adjustStockMany(token, o) {
  var s = requireAuth_(token);
  o = o || {};
  Perm.assert(CONFIG.ENTITIES.indexOf(o.Entity) > -1 && Perm.seesCost(s, o.Entity), 'ไม่มีสิทธิ์ปรับสต๊อกนี้');
  if (ADJ_REASONS_.indexOf(o.ReasonType) < 0) throw new Error('กรุณาเลือกเหตุผล');
  var note = String(o.Note || '').trim();
  if (o.ReasonType === 'OTHER' && !note) throw new Error('กรุณาระบุหมายเหตุ');
  return withLock_(function () {
    var products = byKeyOf_(getRows_('Products'), 'SKU');
    var lines = StockCalc.adjustLines(o.lines, products, o.ReasonType);
    lines.forEach(function (l, i) { if (products[l.SKU].StockOwner !== o.Entity) throw new Error('แถว ' + (i + 1) + ': ' + l.SKU + ' ไม่ใช่สินค้าของสต๊อกนี้'); });
    var wh = o.Entity === 'FON' ? whCheck_(o.WhID) : Warehouse.DEFAULT;
    var allLots = getRows_('Lots'), open = listOpenLines_(o.Entity, wh);
    // 1. plan every line (no writes)
    var plans = lines.map(function (l, i) {
      var p = products[l.SKU], per = Number(p.BottlesPerBox) || 1;
      var lots = allLots.filter(function (x) { return x.Entity === o.Entity && x.SKU === l.SKU && Warehouse.of(x) === wh; });
      var system = lots.reduce(function (a, x) { return a + (Number(x.BottlesLeft) || 0); }, 0);
      var reserved = open.reduce(function (a, x) { return x.SKU === l.SKU ? a + x.Bottles : a; }, 0);
      var delta = o.ReasonType === 'COUNT' ? l.Bottles - (system + reserved) : o.ReasonType === 'DAMAGE' ? -l.Bottles : l.Bottles;
      var plan = { line: l, lots: lots, system: system, delta: delta };
      if (delta < 0) {
        try { plan.res = Fifo.allocate(lots.filter(function (x) { return Number(x.BottlesLeft) > 0; }), -delta); }
        catch (e) { throw new Error('แถว ' + (i + 1) + ': ' + l.SKU + ' ลดได้ไม่เกินของที่ยังไม่ถูกจอง (' + Units.format(system, per, p) + ')' + (reserved ? ' · จองไว้ ' + Units.format(reserved, per, p) : '')); }
      }
      return plan;
    });
    var changed = plans.filter(function (pl) { return pl.delta !== 0; });
    if (!changed.length) return { DocNo: '', changed: 0, lines: plans.map(function (pl) { return { SKU: pl.line.SKU, delta: 0 }; }) };
    // 2. write: one ADJ document for every changed line
    var ym = ymNow_(), docNo = DocNo.format(prefix_('ADJ'), ym, nextSeq_('ADJ' + ym)), today = todayBkk_();
    var adds = changed.filter(function (pl) { return pl.delta > 0; }), firstLot = adds.length ? nextSeqN_('LOT' + ym, adds.length) : 0;
    var newLots = [], upd = [], moves = [], adj = [];
    changed.forEach(function (pl) {
      var sku = pl.line.SKU;
      if (pl.delta > 0) {
        var latest = pl.lots.slice().sort(fifoOrder_).pop(), lotId = DocNo.lot(ym.slice(2), firstLot + newLots.length);
        newLots.push({ LotID: lotId, Entity: o.Entity, SKU: sku, ReceivedDate: today, SourceDoc: docNo, BottlesIn: pl.delta, BottlesLeft: pl.delta, CostPerBottle: latest ? Number(latest.CostPerBottle) || 0 : 0, Expiry: '', WhID: wh === Warehouse.DEFAULT ? '' : wh });
        moves.push({ Entity: o.Entity, SKU: sku, LotID: lotId, Bottles: pl.delta, Type: 'ADJ_IN', RefDoc: docNo });
      } else {
        upd = upd.concat(pl.res.lots);
        pl.res.allocations.forEach(function (a) { moves.push({ Entity: o.Entity, SKU: sku, LotID: a.LotID, Bottles: -a.Bottles, Type: 'ADJ_OUT', RefDoc: docNo }); });
      }
      adj.push({ DocNo: docNo, Date: today, Entity: o.Entity, SKU: sku, ReasonType: o.ReasonType, CountedBottles: o.ReasonType === 'COUNT' ? pl.line.Bottles : null,
        Bottles: pl.delta, Note: note, By: s.name, WhID: wh === Warehouse.DEFAULT ? '' : wh });
    });
    if (upd.length) writeRows_('Lots', upd);
    if (newLots.length) appendRows_('Lots', newLots);
    addMoves_(moves);
    appendRows_('Adjustments', adj);
    return { DocNo: docNo, changed: changed.length, lines: plans.map(function (pl) { return { SKU: pl.line.SKU, delta: pl.delta }; }) };
  });
}

/** Stock movement report: per product, the balance at the end of each day and the net change, for one stock (Entity) over [from, to]. */
/** Moves bottles of one คุณฝน product between its sub-warehouses: o = {SKU, From, To, Bottles, Note}.
 *  Takes oldest lots first from From (bottles promised to clinics stay in the main warehouse) and makes new lots in To
 *  with the same cost and dates. Logged in Transfers + StockMoves (TRANSFER_OUT / TRANSFER_IN, net 0). */
function transferStock(token, o) {
  var s = requireAuth_(token);
  o = o || {};
  Perm.assert(Perm.seesCost(s, 'FON'), 'ไม่มีสิทธิ์ย้ายสต๊อกนี้');
  var bottles = Number(o.Bottles);
  if (!(bottles > 0) || Math.floor(bottles) !== bottles) throw new Error('จำนวนที่ย้ายต้องเป็นจำนวนเต็มมากกว่า 0 (ขวด)');
  return withLock_(function () {
    var from = whCheck_(o.From), to = whCheck_(o.To);
    if (from === to) throw new Error('คลังต้นทางและปลายทางต้องไม่ซ้ำกัน');
    var p = getRows_('Products').filter(function (x) { return x.SKU === o.SKU; })[0];
    if (!p) throw new Error('ไม่พบสินค้า ' + o.SKU);
    if (p.StockOwner !== 'FON') throw new Error(o.SKU + ' ไม่ใช่สินค้าสต๊อก' + stockName_('FON'));
    var per = Number(p.BottlesPerBox) || 1;
    var lots = getRows_('Lots').filter(function (l) { return l.Entity === 'FON' && l.SKU === o.SKU && Warehouse.of(l) === from && Number(l.BottlesLeft) > 0; });
    var have = lots.reduce(function (a, l) { return a + Number(l.BottlesLeft); }, 0);
    var held = from === Warehouse.DEFAULT ? clinicOwed_(byKeyOf_(getRows_('Products'), 'SKU'))['FON|' + o.SKU] || 0 : 0;
    if (have - held < bottles) throw new Error('สต๊อกใน ' + whName_(from) + ' ไม่พอ: มี ' + Units.format(have, per, p) + (held ? ' (กันไว้คืนคลินิก ' + Units.format(held, per, p) + ')' : ''));
    var ym = ymNow_(), docNo = DocNo.format(prefix_('TRF'), ym, nextSeq_('TRF' + ym));
    var pieces = Fifo.allocate(lots, bottles).allocations.length, first = nextSeqN_('LOT' + ym, pieces), ids = [];
    for (var i = 0; i < pieces; i++) ids.push(DocNo.lot(ym.slice(2), first + i));
    var r = Warehouse.transfer(lots, bottles, to === Warehouse.DEFAULT ? '' : to, ids, docNo);
    r.created.forEach(function (l) { if (!l.WhID) l.WhID = ''; });
    writeRows_('Lots', r.lots);
    appendRows_('Lots', r.created);
    var moves = [];
    r.allocations.forEach(function (a, i) {
      moves.push({ Entity: 'FON', SKU: o.SKU, LotID: a.LotID, Bottles: -a.Bottles, Type: 'TRANSFER_OUT', RefDoc: docNo });
      moves.push({ Entity: 'FON', SKU: o.SKU, LotID: r.created[i].LotID, Bottles: a.Bottles, Type: 'TRANSFER_IN', RefDoc: docNo });
    });
    addMoves_(moves);
    appendRows_('Transfers', [{ DocNo: docNo, Date: todayBkk_(), Entity: 'FON', SKU: o.SKU, FromWh: from, ToWh: to, Bottles: bottles, Note: String(o.Note || '').trim(), By: s.name }]);
    return { DocNo: docNo, Bottles: bottles, From: whName_(from), To: whName_(to) };
  });
}

/** Latest transfers between คุณฝน warehouses (newest first, at most 200). */
function getTransfers(token) {
  var s = requireAuth_(token);
  Perm.assert(Perm.canSee(s, 'FON'), 'ไม่มีสิทธิ์ดูสต๊อกนี้');
  var prods = byKeyOf_(getRows_('Products'), 'SKU'), whs = byKeyOf_(getRows_('Warehouses'), 'ID');
  return getRows_('Transfers').slice(-200).reverse().map(function (t) {
    var p = prods[t.SKU] || {};
    return { DocNo: t.DocNo, Date: t.Date, SKU: t.SKU, Name: p.Name || t.SKU, From: (whs[t.FromWh] || {}).Name || t.FromWh, To: (whs[t.ToWh] || {}).Name || t.ToWh,
      Qty: Units.format(Number(t.Bottles) || 0, Number(p.BottlesPerBox) || 1, p), Note: t.Note, By: t.By };
  });
}

function getStockMovement(token, f) {
  var s = requireAuth_(token);
  return cachedRead_(s, 'getStockMovement', [f], function () { return getStockMovementRaw_(token, f); });
}
function getStockMovementRaw_(token, f) {
  var s = requireAuth_(token);
  f = f || {};
  Perm.assert(CONFIG.ENTITIES.indexOf(f.Entity) > -1 && Perm.canSee(s, f.Entity), 'ไม่มีสิทธิ์ดูสต๊อกนี้');
  var day = moveDayFn_();
  var moves = getRows_('StockMoves').filter(function (m) { return m.Entity === f.Entity; }).map(function (m) { return { SKU: m.SKU, Date: m.Date, Day: day(m), Bottles: m.Bottles }; });
  var calc = StockCalc.movement(moves, f.from, f.to);
  var items = getRows_('Products').filter(function (p) { return p.StockOwner === f.Entity; }).map(function (p) {
    var m = calc.bySku[p.SKU] || { open: 0, remaining: calc.days.map(function () { return 0; }), change: calc.days.map(function () { return 0; }), moves: calc.days.map(function () { return 0; }), close: 0 };
    return { SKU: p.SKU, Name: p.Name, GroupID: p.GroupID, CategoryID: p.CategoryID, BottlesPerBox: Number(p.BottlesPerBox) || 1, Active: p.Active,
      MinStock: Number(p.MinStock) > 0 ? Number(p.MinStock) : null, open: m.open, close: m.close, remaining: m.remaining, change: m.change, moves: m.moves };
  }).filter(function (it) { return it.Active !== false || it.open || it.moves.some(Boolean); })
    .sort(function (a, b) { return String(a.GroupID).localeCompare(String(b.GroupID)) || a.SKU.localeCompare(b.SKU); });
  return { days: calc.days, items: items };
}

/** Day a move belongs to in reports: the receive date for PO_IN, the bill date for SALE_ALLOC, the adjustment date for ADJ_*;
 *  cancellations (CANCEL_RETURN, PO_CANCEL) count on the day they were made; CLINIC_RETURN carries the hand-back date itself. */
function moveDayFn_() {
  var lots = byKeyOf_(getRows_('Lots'), 'LotID'), sales = byKeyOf_(getRows_('Sales'), 'DocNo'), adj = byKeyOf_(getRows_('Adjustments'), 'DocNo');
  return function (m) {
    var stamp = String(m.Date || '').slice(0, 10), x;
    if (m.Type === 'PO_IN' && (x = lots[m.LotID]) && x.ReceivedDate) return String(x.ReceivedDate).slice(0, 10);
    if (m.Type === 'SALE_ALLOC' && (x = sales[m.RefDoc]) && x.Date) return String(x.Date).slice(0, 10);
    if (/^ADJ_/.test(m.Type) && (x = adj[m.RefDoc]) && x.Date) return String(x.Date).slice(0, 10);
    return stamp;
  };
}

/** The moves of one product on one day (newest last), with the document's other party. */
function getStockMovesDay(token, f) {
  var s = requireAuth_(token);
  f = f || {};
  Perm.assert(CONFIG.ENTITIES.indexOf(f.Entity) > -1 && Perm.canSee(s, f.Entity), 'ไม่มีสิทธิ์ดูสต๊อกนี้');
  var day = moveDayFn_();
  var list = getRows_('StockMoves').filter(function (m) { return m.Entity === f.Entity && m.SKU === f.SKU && day(m) === f.day; })
    .sort(function (a, b) { return a.MoveID < b.MoveID ? -1 : 1; });
  if (!list.length) return [];
  var sales = byKeyOf_(getRows_('Sales'), 'DocNo'), pos = byKeyOf_(getRows_('PO'), 'DocNo'), adj = byKeyOf_(getRows_('Adjustments'), 'DocNo');
  var cust = byKeyOf_(getRows_('Customers'), 'CustomerID'), ven = byKeyOf_(getRows_('Vendors'), 'VendorID');
  return list.map(function (m) {
    var party = '', note = '', d;
    if ((d = sales[m.RefDoc])) party = d.Type === 'CS' ? stockName_('FON') : (cust[d.CustomerID] ? cust[d.CustomerID].Name : '');
    else if ((d = pos[m.RefDoc])) party = ven[d.VendorID] ? ven[d.VendorID].Name : d.VendorID;
    else if ((d = adj[m.RefDoc])) { party = d.By || ''; note = d.Note || ''; }
    return { MoveID: m.MoveID, time: String(m.Date).slice(11, 16), recorded: String(m.Date).slice(0, 10), Type: m.Type, RefDoc: m.RefDoc, LotID: m.LotID, Bottles: Number(m.Bottles) || 0, party: party, note: note };
  });
}
