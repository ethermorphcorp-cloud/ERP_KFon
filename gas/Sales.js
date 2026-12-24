// Sales: SO (คุณฝน, flow ก, auto CS for company-stock lines) and CO (company retail).

function saleHead_(docNo) { return getRows_('Sales').filter(function (d) { return d.DocNo === docNo; })[0]; }

/** Who may open a sale document: SO/CO need canSee; CS (company → คุณฝน, carries her cost) needs seesCost. */
function canOpenSale_(s, d) { return d.Type === 'CS' ? Perm.seesCost(s, 'CO') : Perm.canSee(s, d.Entity); }

function createSale(token, o) {
  var s = requireAuth_(token);
  o = o || {};
  var type = o.Type;
  if (type !== 'SO' && type !== 'CO') throw new Error('ประเภทบิลไม่ถูกต้อง');
  var entity = type === 'SO' ? 'FON' : 'CO';
  Perm.assert(Perm.canSee(s, entity), 'ไม่มีสิทธิ์ขายฝั่งนี้');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(o.Date || ''))) throw new Error('กรุณาระบุวันที่');
  Order.validatePay(o);
  var shipFee = type === 'SO' ? Order.shippingFee(o.ShippingFee) : 0;   // charged to the Sale: not revenue, not an expense
  var lines = (o.lines || []).map(function (l) {
    return { kind: l.kind === 'other' ? 'other' : 'product', ship: l.kind === 'other' && !!l.ship, SKU: String(l.SKU || '').trim(), Unit: l.Unit, Qty: Number(l.Qty),
      UnitPrice: l.UnitPrice, UnitCost: l.UnitCost, Description: String(l.Description || '').trim(), DeliveryDate: l.DeliveryDate || o.Date,
      Note: String(l.Note || '').trim(), ClinicBorrow: !!l.ClinicBorrow, ClinicID: l.ClinicBorrow ? (l.ClinicID || '') : '', WhID: String(l.WhID || '') };
  });
  Order.validateLines(lines);
  if (!!o.CustomerID === !!o.NewCustomer) throw new Error('กรุณาเลือกลูกค้า หรือกรอกลูกค้าใหม่');
  var nc = o.NewCustomer;
  if (nc && (!String(nc.Name || '').trim() || !String(nc.Phone || '').trim())) throw new Error('ลูกค้าใหม่ต้องมีชื่อและเบอร์โทร');
  if (nc && customerTypes_().indexOf(nc.Type) < 0) throw new Error('กรุณาเลือกประเภทลูกค้า');

  return withLock_(function () {
    var products = byKeyOf_(getRows_('Products'), 'SKU');
    lines.forEach(function (l) {
      if (l.kind !== 'product') { l.Source = ''; return; }
      var p = products[l.SKU];
      if (!p) throw new Error('ไม่พบสินค้า: ' + l.SKU);
      l.Source = p.StockOwner;
      if (type === 'CO' && p.StockOwner !== 'CO') throw new Error(l.SKU + ' เป็นสินค้าสต๊อก' + stockName_('FON') + ' ขายในบิล' + stockName_('CO') + 'ไม่ได้');
    });
    if (o.CustomerID && !getRows_('Customers').some(function (c) { return c.CustomerID === o.CustomerID; })) throw new Error('ไม่พบลูกค้า');

    var agent = null, groupId = '';
    if (type === 'SO') {
      if (o.AgentID) {
        agent = getRows_('SaleAgents').filter(function (a) { return a.AgentID === o.AgentID; })[0];
        if (!agent) throw new Error('ไม่พบ Sale ' + o.AgentID);
        groupId = agent.GroupID;
      } else {   // no Sale name: the bill is priced from a Sale group
        if (!o.SaleGroupID) throw new Error('กรุณาเลือก Sale หรือ Sale group');
        if (!getRows_('SaleGroups').some(function (g) { return g.GroupID === o.SaleGroupID; })) throw new Error('ไม่พบ Sale group ' + o.SaleGroupID);
        groupId = o.SaleGroupID;
      }
    }

    // 1. prices (server-side; client prices for product lines are ignored)
    // step by step: this warehouse's own price → the Sale's (คุณฝน) or the customer type's (company) → Standard
    var custType = nc ? nc.Type : ((getRows_('Customers').filter(function (c) { return c.CustomerID === o.CustomerID; })[0] || {}).Type || '');
    var L = loadPriceLayers_(type, groupId, agent ? agent.AgentID : '', custType);
    var ctx = { layersFor: function (l, key) { var w = whOfLine_(l, products[l.SKU]); return [w && L.wh[w] ? L.wh[w][key] || null : null, L.mid[key] || null, L.std[key] || null]; } };
    ctx.tiers = loadTiers_();
    ctx.productsBySku = products;
    var priced = Pricing.priceOrder(lines, ctx);
    var tot = Order.totals(priced, o.Discount);

    // 2. allocate every product line before any write. A clinic-borrow line takes nothing from our lots (the clinic's goods
    //    ship): its cost is estimated from our latest lot and our stock is cut when it goes back (markClinicReturned).
    //    Bottles owed to clinics, this bill's borrowed lines included, are held back: a normal line cannot sell them.
    var pools = {}, touched = {}, kfon = type === 'SO' ? loadKFon_() : {};
    var allLots = getRows_('Lots'), owed = clinicOwed_(products);
    priced.forEach(function (l) {
      if (l.kind !== 'product' || !l.ClinicBorrow) return;
      var k = l.Source + '|' + l.SKU;
      owed[k] = (owed[k] || 0) + Units.toBottles(l.Qty, l.Unit, Number(products[l.SKU].BottlesPerBox) || 1);
    });
    // each line takes from one warehouse: คุณฝน lines from the one picked (main by default); company lines from the main one
    var pool = function (entity, sku, wh) {
      var k = entity + '|' + sku + '|' + wh;
      if (!pools[k]) pools[k] = allLots.filter(function (l) { return l.Entity === entity && l.SKU === sku && Warehouse.of(l) === wh && Number(l.BottlesLeft) > 0; });
      return k;
    };
    var csTotal = 0, csCost = 0;
    priced.forEach(function (l) {
      if (l.kind === 'other') { l.UnitCost = Number(l.UnitCost); l.CostTotal = round2_(l.UnitCost * l.Qty); l.AllocJSON = ''; return; }
      l.WhID = l.Source === 'FON' && !l.ClinicBorrow ? whCheck_(l.WhID) : Warehouse.DEFAULT;
      var p = products[l.SKU], per = Number(p.BottlesPerBox) || 1, k = pool(l.Source, l.SKU, l.WhID);
      var bottles = Units.toBottles(l.Qty, l.Unit, per), fifoCost;
      if (l.ClinicBorrow) {
        fifoCost = borrowEstimate_(allLots, l, bottles);
        l.AllocJSON = Borrow.pendingJSON(fifoCost);
      } else {
        var held = l.WhID === Warehouse.DEFAULT ? owed[l.Source + '|' + l.SKU] || 0 : 0, free = pools[k].reduce(function (a, x) { return a + (Number(x.BottlesLeft) || 0); }, 0) - held;
        if (free < bottles) throw new Error('สต๊อกไม่พอ: ' + l.SKU + ' (สต๊อก' + stockName_(l.Source) + (l.Source === 'FON' ? ' · ' + whName_(l.WhID) : '') + (held ? ' · กันไว้คืนคลินิก ' + unitFmt_(l.SKU, held, per) : '') + ')');
        var res = Fifo.allocate(pools[k], bottles);
        pools[k] = res.lots;
        res.lots.forEach(function (x) { touched[x.LotID] = x; });
        l.Alloc = res.allocations;
        l.AllocJSON = JSON.stringify(res.allocations.map(function (a) { return { LotID: a.LotID, Bottles: a.Bottles }; }));
        fifoCost = Fifo.cost(res.allocations);
      }
      if (type === 'SO' && l.Source === 'CO') {
        var kp = kfon[l.SKU + '|' + l.Unit];
        if (kp === undefined) {   // no K.Fon price: the cost typed on the line is what คุณฝน pays the company
          if (!manualCost_(l)) throw new Error('ยังไม่ได้ตั้งราคาขาย K.Fon: ' + l.SKU + ' (' + unitTh_(l.SKU, l.Unit) + ') · กรอกราคาทุนในบิลได้');
          kp = Number(l.UnitCost); l.CostManual = true;
        }
        l.CostTotal = round2_(kp * l.Qty);
        csTotal += l.CostTotal;
        csCost += fifoCost;
      } else if (l.PriceManual && manualCost_(l)) { l.CostTotal = round2_(Number(l.UnitCost) * l.Qty); l.CostManual = true; }   // typed price: a typed cost wins over FIFO
      else l.CostTotal = fifoCost;
      l.UnitCost = l.Qty ? Math.round(l.CostTotal / l.Qty * 10000) / 10000 : 0;
    });
    var costTotal = round2_(priced.reduce(function (a, l) { return a + l.CostTotal; }, 0));

    // 3. writes
    var customerId = o.CustomerID;
    if (nc) {
      customerId = nextMasterId_('Customers');
      appendRows_('Customers', [{ CustomerID: customerId, Type: nc.Type, Name: String(nc.Name).trim(), DocName: String(nc.DocName || '').trim(),
        Address: String(nc.Address || '').trim(), TaxID: String(nc.TaxID || '').trim(), Phone: String(nc.Phone).trim(),
        SaleGroupID: groupId, AgentID: agent ? agent.AgentID : '', Active: true }]);
      invalidateMaster_();
    }
    var ym = ymNow_(), seq = nextSeq_(type + ym);
    var docNo = DocNo.format(prefix_(type), ym, seq);
    var hasCo = type === 'SO' && priced.some(function (l) { return l.Source === 'CO'; });
    var csNo = hasCo ? DocNo.format(prefix_('CS'), ym, seq) : '';
    var now = nowBkk_(), sameDay = function (l) { return String(l.DeliveryDate) === String(o.Date); };   // delivered on the bill date = delivered at save (borrowed lines too: the clinic ships)
    var allDone = priced.every(sameDay);
    var heads = [{ DocNo: docNo, Type: type, Entity: entity, Date: o.Date, CustomerID: customerId, AgentID: agent ? agent.AgentID : '', GroupID: groupId,
      CreatedBy: s.name, Subtotal: tot.Subtotal, Discount: tot.Discount, Total: tot.Total, CostTotal: costTotal, PayMethod: o.PayMethod,
      PayNote: String(o.PayNote || '').trim(), Status: allDone ? 'DELIVERED' : 'OPEN', LinkedDoc: csNo, Note: String(o.Note || '').trim(), ShippingFee: shipFee }];
    if (hasCo) heads.push({ DocNo: csNo, Type: 'CS', Entity: 'CO', Date: o.Date, CustomerID: '', AgentID: '', GroupID: '', CreatedBy: s.name,
      Subtotal: round2_(csTotal), Discount: 0, Total: round2_(csTotal), CostTotal: round2_(csCost), PayMethod: 'CREDIT', PayNote: '',
      Status: 'OPEN', LinkedDoc: docNo, Note: 'สร้างอัตโนมัติจาก ' + docNo, ShippingFee: 0 });
    appendRows_('Sales', heads);
    appendRows_('SaleLines', priced.map(function (l, i) {
      return { DocNo: docNo, LineNo: i + 1, Kind: l.kind, SKU: l.kind === 'product' ? l.SKU : '', Unit: l.kind === 'product' ? l.Unit : '',
        Description: l.Description, Qty: l.Qty, UnitPrice: l.UnitPrice, Amount: l.Amount, UnitCost: l.UnitCost, CostTotal: l.CostTotal,
        Source: l.Source, DeliveryDate: l.DeliveryDate, DeliveredAt: sameDay(l) ? now : '', Note: l.Note, ClinicBorrow: l.ClinicBorrow, ClinicID: l.ClinicID,
        ReturnedAt: '', AllocJSON: l.AllocJSON, WhID: l.kind === 'product' && l.Source === 'FON' ? l.WhID : '' };
    }));
    var moves = [];
    priced.forEach(function (l) {
      (l.Alloc || []).forEach(function (a) { moves.push({ Entity: l.Source, SKU: l.SKU, LotID: a.LotID, Bottles: -a.Bottles, Type: 'SALE_ALLOC', RefDoc: docNo }); });
    });
    addMoves_(moves);
    writeRows_('Lots', Object.keys(touched).map(function (id) { return touched[id]; }));
    // Commission goes to whoever keys the bill, unless Setting → พนักงาน has "คิดค่าคอม" off for them (checked at save time;
    // bills saved earlier keep their rows).
    var keyer = getRows_('Users').filter(function (x) { return x.UserID === s.userId; })[0];
    if (type === 'SO' && !(keyer && keyer.NoCommission)) {
      var comm = Commission.compute(priced, products, loadCommissionRates_(), loadTiers_());
      appendRows_('Commissions', comm.map(function (c) {
        return { Date: o.Date, DocNo: docNo, UserID: s.userId, GroupID: c.GroupID, Unit: c.Unit, Qty: c.Qty, PerUnit: c.PerUnit, Amount: c.Amount };
      }));
    }
    if (o.Paid) appendRows_('Payments', [{ PayID: 'PAY-' + DocNo.pad(nextSeq_('PAY'), 6), DocNo: docNo, Date: o.Date, Amount: tot.Total,
      Method: o.PayMethod, Note: String(o.PayNote || '').trim(), By: s.name }]);
    return { DocNo: docNo, LinkedDoc: csNo || null, CustomerID: customerId };
  });
}

/** Bottles owed to clinics per 'entity|SKU' (borrowed, not handed back, stock not cut yet) on live SO/CO bills. */
function clinicOwed_(products) {
  var live = {};
  getRows_('Sales').forEach(function (d) { if (d.Status !== 'CANCELLED' && (d.Type === 'SO' || d.Type === 'CO')) live[d.DocNo] = 1; });
  return Borrow.owed(getRows_('SaleLines'), live, products);
}

/** Cost estimate for a borrowed line: our newest lot's cost per bottle, else the company standard cost of the unit, else 0. */
function borrowEstimate_(lots, l, bottles) {
  var cpb = Borrow.latestCostPerBottle(lots, l.Source, l.SKU);
  if (cpb !== null) return round2_(cpb * bottles);
  var std = getRows_('CoPrices').filter(function (r) { return r.SKU === l.SKU && r.Unit === l.Unit; })[0];
  return std && Number(std.StdCost) > 0 ? round2_(Number(std.StdCost) * l.Qty) : 0;
}

function saleLineOut_(l, products) {
  var r = clean_(l), p = products[l.SKU] || {};
  delete r.AllocJSON;
  r.Name = l.Kind === 'other' ? l.Description : (p.Name || l.SKU);
  r.GroupID = p.GroupID || '';
  return r;
}

/** A cost typed on a product line (0 or more), or false. */
function manualCost_(l) { return l.UnitCost !== undefined && l.UnitCost !== null && String(l.UnitCost).trim() !== '' && Number(l.UnitCost) >= 0; }

function getSale(token, docNo) {
  var s = requireAuth_(token);
  var head = saleHead_(docNo);
  if (!head) throw new Error('ไม่พบเอกสาร ' + docNo);
  Perm.assert(canOpenSale_(s, head), 'ไม่มีสิทธิ์ดูเอกสารนี้');
  var products = byKeyOf_(getRows_('Products'), 'SKU');
  // a CS document has no lines of its own: it shows the company-stock lines of its SO
  var srcDoc = head.Type === 'CS' ? head.LinkedDoc : docNo;
  var lines = getRows_('SaleLines').filter(function (l) { return l.DocNo === srcDoc && (head.Type !== 'CS' || l.Source === 'CO'); })
    .sort(function (a, b) { return a.LineNo - b.LineNo; }).map(function (l) { return saleLineOut_(l, products); });
  if (head.Type === 'CS') {
    var kfon = loadKFon_();
    lines.forEach(function (l) { var k = kfon[l.SKU + '|' + l.Unit]; l.UnitPrice = k !== undefined ? k : (l.Qty ? Math.round(l.CostTotal / l.Qty * 100) / 100 : 0); l.Amount = l.CostTotal; });   // no K.Fon price: the cost typed on the bill
  }
  var linkedHead = head.LinkedDoc ? saleHead_(head.LinkedDoc) : null;
  var linked = linkedHead && canOpenSale_(s, linkedHead) ? clean_(linkedHead) : null;
  var payments = paymentsOf_(docNo), h = clean_(head);
  var cust = getRows_('Customers').filter(function (c) { return c.CustomerID === head.CustomerID; })[0];
  var agent = getRows_('SaleAgents').filter(function (a) { return a.AgentID === head.AgentID; })[0];
  h.CustomerName = cust ? cust.Name : '';
  h.Customer = cust ? clean_(cust) : null;
  h.AgentName = agent ? agent.Name : '';
  h.GroupName = head.GroupID ? ((getRows_('SaleGroups').filter(function (g) { return g.GroupID === head.GroupID; })[0] || {}).Name || '') : '';
  h.Paid = round2_(payments.reduce(function (a, p) { return a + p.Amount; }, 0));
  h.Outstanding = round2_((head.Total || 0) - h.Paid);
  h.PayStatus = Order.payStatus(head.Total, h.Paid);
  if (head.Type === 'SO') h.Commission = round2_(getRows_('Commissions').reduce(function (a, c) { return c.DocNo === docNo ? a + (c.Amount || 0) : a; }, 0));
  return Perm.stripCost({ header: h, lines: lines, linked: linked, payments: payments }, s);
}

/** Cached front door (see cachedRead_ in Db.js). */
function listSales(token, f) {
  var s = requireAuth_(token);
  return cachedRead_(s, 'listSales', [f], function () { return listSalesRaw_(token, f); });
}
function listSalesRaw_(token, f) {
  var s = requireAuth_(token);
  f = f || {};
  var paid = paidByDoc_(), cust = byKeyOf_(getRows_('Customers'), 'CustomerID'), agents = byKeyOf_(getRows_('SaleAgents'), 'AgentID'), sgroups = byKeyOf_(getRows_('SaleGroups'), 'GroupID');
  var pending = {}, lineCount = {};
  getRows_('SaleLines').forEach(function (l) {
    lineCount[l.DocNo] = (lineCount[l.DocNo] || 0) + 1;
    if (!l.DeliveredAt) pending[l.DocNo] = (pending[l.DocNo] || 0) + 1;
  });
  var rows = getRows_('Sales').filter(function (d) {
    if (!canOpenSale_(s, d)) return false;
    if (f.Type ? d.Type !== f.Type : d.Type === 'CS') return false;
    if (f.ym && String(d.Date).replace(/-/g, '').slice(0, 6) !== f.ym) return false;
    if (f.status && d.Status !== f.status) return false;
    return true;
  }).map(function (d) {
    var r = clean_(d), pd = paid[d.DocNo] || 0;
    r.CustomerName = cust[d.CustomerID] ? cust[d.CustomerID].Name : (d.Type === 'CS' ? stockName_('FON') : '');
    r.AgentName = agents[d.AgentID] ? agents[d.AgentID].Name : d.Type === 'SO' && sgroups[d.GroupID] ? sgroups[d.GroupID].Name + ' (ไม่ระบุชื่อ Sale)' : '';
    r.Paid = pd;
    r.Outstanding = d.Status === 'CANCELLED' ? 0 : round2_((d.Total || 0) - pd);
    r.PayStatus = Order.payStatus(d.Total, pd);
    r.Lines = lineCount[d.DocNo] || 0;
    r.Pending = d.Type === 'CS' ? 0 : (pending[d.DocNo] || 0);
    return r;
  }).sort(function (a, b) { return a.Date === b.Date ? (a.DocNo < b.DocNo ? 1 : -1) : (a.Date < b.Date ? 1 : -1); });
  return Perm.stripCost(rows, s);
}

/* ---------- delivery, clinic return, cancel (Task 10) ---------- */

/** Marks the bill DELIVERED once every line has DeliveredAt. Call inside withLock_. */
function refreshDelivered_(docNo) {
  var head = saleHead_(docNo);
  if (!head || head.Status !== 'OPEN') return;
  var lines = getRows_('SaleLines').filter(function (l) { return l.DocNo === docNo; });
  if (lines.length && lines.every(function (l) { return l.DeliveredAt; })) { head.Status = 'DELIVERED'; writeRows_('Sales', [head]); }
}

function openSaleForWrite_(s, docNo) {
  var head = saleHead_(docNo);
  if (!head) throw new Error('ไม่พบเอกสาร ' + docNo);
  Perm.assert(canOpenSale_(s, head), 'ไม่มีสิทธิ์แก้เอกสารนี้');
  if (head.Type === 'CS') throw new Error('ยกเลิกที่ใบขาย SO');
  if (head.Status === 'CANCELLED') throw new Error('บิลนี้ถูกยกเลิกแล้ว');
  return head;
}

function deliverLines(token, docNo, lineNos) {
  var s = requireAuth_(token);
  lineNos = (lineNos || []).map(Number);
  if (!lineNos.length) throw new Error('กรุณาเลือกรายการ');
  return withLock_(function () {
    openSaleForWrite_(s, docNo);
    var lines = getRows_('SaleLines').filter(function (l) { return l.DocNo === docNo && lineNos.indexOf(Number(l.LineNo)) > -1; });
    if (lines.length !== lineNos.length) throw new Error('ไม่พบรายการ');
    var now = nowBkk_();
    lines.forEach(function (l) { if (!l.DeliveredAt) l.DeliveredAt = now; });
    writeRows_('SaleLines', lines);
    refreshDelivered_(docNo);
    return { delivered: lines.length, Status: saleHead_(docNo).Status };
  });
}

function markClinicReturned(token, docNo, lineNo, returnedDate) {
  var s = requireAuth_(token);
  var day = String(returnedDate || todayBkk_());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error('กรุณาระบุวันที่คืน');
  if (day > todayBkk_()) throw new Error('วันที่คืนต้องไม่เกินวันนี้');
  return withLock_(function () {
    var head = openSaleForWrite_(s, docNo);
    if (day < String(head.Date)) throw new Error('วันที่คืนต้องไม่ก่อนวันที่ยืม (' + head.Date + ')');
    var l = getRows_('SaleLines').filter(function (x) { return x.DocNo === docNo && Number(x.LineNo) === Number(lineNo); })[0];
    if (!l) throw new Error('ไม่พบรายการ');
    if (!l.ClinicBorrow) throw new Error('รายการนี้ไม่ได้ยืมจากคลินิก');
    if (l.ReturnedAt) throw new Error('คืนแล้ว');
    var now = nowBkk_(), when = day === todayBkk_() ? now : day;
    // Lines borrowed under the current rule took nothing on the bill: hand-back is when our stock goes (FIFO, real cost).
    // Older borrowed lines were cut on the bill and just get the date.
    if (Borrow.isPending(l)) {
      var p = getRows_('Products').filter(function (x) { return x.SKU === l.SKU; })[0] || {}, per = Number(p.BottlesPerBox) || 1;
      var bottles = Units.toBottles(l.Qty, l.Unit, per);
      // hand-back to the clinic comes out of the main warehouse (สต๊อกคลัง)
      var lots = getRows_('Lots').filter(function (x) { return x.Entity === l.Source && x.SKU === l.SKU && Warehouse.of(x) === Warehouse.DEFAULT && Number(x.BottlesLeft) > 0; });
      var have = lots.reduce(function (a, x) { return a + Number(x.BottlesLeft); }, 0);
      if (have < bottles) throw new Error('สต๊อก' + stockName_(l.Source) + 'ยังไม่พอคืนคลินิก: ' + l.SKU + ' ต้องใช้ ' + unitFmt_(l.SKU, bottles, per) + ' มี ' + unitFmt_(l.SKU, have, per));
      var res = Fifo.allocate(lots, bottles), real = Fifo.cost(res.allocations), delta = round2_(real - Borrow.estimate(l));
      l.AllocJSON = JSON.stringify(res.allocations.map(function (a) { return { LotID: a.LotID, Bottles: a.Bottles }; }));
      if (head.Type === 'SO' && l.Source === 'CO') {
        // the line's own cost is the K.Fon price; the real FIFO cost belongs to the company's CS document
        var cs = head.LinkedDoc ? saleHead_(head.LinkedDoc) : null;
        if (cs) { cs.CostTotal = round2_((Number(cs.CostTotal) || 0) + delta); writeRows_('Sales', [cs]); }
      } else {
        l.CostTotal = real;
        l.UnitCost = l.Qty ? Math.round(real / l.Qty * 10000) / 10000 : 0;
        head.CostTotal = round2_((Number(head.CostTotal) || 0) + delta);
        writeRows_('Sales', [head]);
      }
      writeRows_('Lots', res.lots);
      addMoves_(res.allocations.map(function (a) { return { Entity: l.Source, SKU: l.SKU, LotID: a.LotID, Bottles: -a.Bottles, Type: 'CLINIC_RETURN', RefDoc: docNo, Date: when }; }));
    }
    l.ReturnedAt = when;
    if (!l.DeliveredAt) l.DeliveredAt = now;
    writeRows_('SaleLines', [l]);
    refreshDelivered_(docNo);
    return { ok: true };
  });
}

function cancelSale(token, docNo, reason) {
  var s = requireAuth_(token);
  reason = String(reason || '').trim();
  if (!reason) throw new Error('กรุณาระบุเหตุผลที่ยกเลิก');
  return withLock_(function () {
    var head = openSaleForWrite_(s, docNo);
    var lines = getRows_('SaleLines').filter(function (l) { return l.DocNo === docNo; });
    var lots = getRows_('Lots'), touchedIds = {}, moves = [], allocs = [];
    lines.forEach(function (l) {
      if (l.ClinicBorrow && l.ReturnedAt) return;   // already handed to the clinic: those goods do not come back
      Borrow.allocsOf(l).forEach(function (a) {
        allocs.push(a);
        touchedIds[a.LotID] = 1;
        moves.push({ Entity: l.Source, SKU: l.SKU, LotID: a.LotID, Bottles: Number(a.Bottles), Type: 'CANCEL_RETURN', RefDoc: docNo });
      });
    });
    var released = Fifo.release(lots.filter(function (x) { return touchedIds[x.LotID]; }), allocs);
    writeRows_('Lots', released);
    addMoves_(moves);
    var heads = [head];
    if (head.LinkedDoc) { var cs = saleHead_(head.LinkedDoc); if (cs) heads.push(cs); }
    heads.forEach(function (h) { h.Status = 'CANCELLED'; h.Note = (h.Note ? h.Note + ' · ' : '') + 'ยกเลิก: ' + reason + ' (' + s.name + ')'; });
    writeRows_('Sales', heads);
    var comm = getRows_('Commissions').filter(function (c) { return c.DocNo === docNo; }).map(clean_);
    var today = todayBkk_();
    appendRows_('Commissions', Commission.negate(comm).map(function (c) { c.Date = today; return c; }));
    return { DocNo: docNo, LinkedDoc: head.LinkedDoc || null, returned: allocs.length };
  });
}

/** Cached front door (see cachedRead_ in Db.js). */
function listPendingLines(token, f) {
  var s = requireAuth_(token);
  return cachedRead_(s, 'listPendingLines', [f], function () { return listPendingLinesRaw_(token, f); });
}
function listPendingLinesRaw_(token, f) {
  var s = requireAuth_(token);
  f = f || {};
  var today = todayBkk_(), heads = {}, cust = byKeyOf_(getRows_('Customers'), 'CustomerID'), products = byKeyOf_(getRows_('Products'), 'SKU');
  getRows_('Sales').forEach(function (d) {
    if (d.Status === 'CANCELLED' || (d.Type !== 'SO' && d.Type !== 'CO') || !Perm.canSee(s, d.Entity)) return;
    if (f.Entity && d.Entity !== f.Entity) return;
    heads[d.DocNo] = d;
  });
  return getRows_('SaleLines').filter(function (l) { return heads[l.DocNo] && !l.DeliveredAt; }).map(function (l) {
    var d = heads[l.DocNo], p = products[l.SKU] || {};
    return { DocNo: l.DocNo, LineNo: l.LineNo, Date: d.Date, Type: d.Type, Customer: cust[d.CustomerID] ? cust[d.CustomerID].Name : '', SKU: l.SKU,
      Name: l.Kind === 'other' ? l.Description : (p.Name || l.SKU),
      Display: l.Kind === 'other' ? l.Qty + ' รายการ' : l.Qty + ' ' + unitTh_(l.SKU, l.Unit),
      Source: l.Source, DeliveryDate: l.DeliveryDate, Note: l.Note, Overdue: !!l.DeliveryDate && l.DeliveryDate < today };
  }).sort(function (a, b) { return a.DeliveryDate === b.DeliveryDate ? (a.DocNo < b.DocNo ? -1 : 1) : (a.DeliveryDate < b.DeliveryDate ? -1 : 1); });
}

/** Bottles reserved by undelivered lines of non-cancelled bills, for one stock entity: [{SKU, Bottles}] (wh given: only lines of that warehouse). */
function listOpenLines_(entity, wh) {
  var live = {};
  getRows_('Sales').forEach(function (d) { if (d.Status !== 'CANCELLED' && (d.Type === 'SO' || d.Type === 'CO')) live[d.DocNo] = 1; });
  var by = {};
  getRows_('SaleLines').forEach(function (l) {
    if (!live[l.DocNo] || l.DeliveredAt || l.Kind !== 'product' || l.Source !== entity || (wh && Warehouse.of(l) !== wh)) return;
    var a = Borrow.allocsOf(l);
    if (a.length) by[l.SKU] = (by[l.SKU] || 0) + a.reduce(function (t, x) { return t + Number(x.Bottles); }, 0);
  });
  return Object.keys(by).map(function (k) { return { SKU: k, Bottles: by[k] }; });
}

/**
 * Edits the parts of a bill that do not touch stock or money: date, customer, payment method / note, bill note,
 * and per line the delivery date and note. Items, quantities and prices stay; to change those, cancel and re-issue.
 * A new date moves the linked CS document and the bill's commission rows with it.
 */
function updateSaleInfo(token, docNo, o) {
  var s = requireAuth_(token);
  o = o || {};
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(o.Date || ''))) throw new Error('กรุณาระบุวันที่');
  Order.validatePay({ PayMethod: o.PayMethod, PayNote: o.PayNote });
  return withLock_(function () {
    var head = openSaleForWrite_(s, docNo);
    if (o.CustomerID && o.CustomerID !== head.CustomerID && !getRows_('Customers').some(function (c) { return c.CustomerID === o.CustomerID; })) throw new Error('ไม่พบลูกค้า');
    var moved = o.Date !== head.Date;
    Object.assign(head, { Date: o.Date, CustomerID: o.CustomerID || head.CustomerID, PayMethod: o.PayMethod, PayNote: String(o.PayNote || '').trim(), Note: String(o.Note || '').trim() });
    if (o.ShippingFee !== undefined && head.Type === 'SO') head.ShippingFee = Order.shippingFee(o.ShippingFee);
    var heads = [head];
    if (moved && head.LinkedDoc) { var cs = saleHead_(head.LinkedDoc); if (cs) { cs.Date = o.Date; heads.push(cs); } }
    writeRows_('Sales', heads);
    var byLine = {};
    (o.lines || []).forEach(function (l) { byLine[Number(l.LineNo)] = l; });
    var changed = getRows_('SaleLines').filter(function (l) { return l.DocNo === docNo && byLine[Number(l.LineNo)]; }).map(function (l) {
      var p = byLine[Number(l.LineNo)];
      if (p.DeliveryDate !== undefined) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(String(p.DeliveryDate))) throw new Error('แถว ' + l.LineNo + ': วันที่ส่งไม่ถูกต้อง');
        l.DeliveryDate = p.DeliveryDate;
      }
      if (p.Note !== undefined) l.Note = String(p.Note || '').trim();
      return l;
    });
    writeRows_('SaleLines', changed);
    if (moved) writeRows_('Commissions', getRows_('Commissions').filter(function (c) { return c.DocNo === docNo && c.Amount >= 0; }).map(function (c) { c.Date = o.Date; return c; }));
    return { DocNo: docNo };
  });
}
