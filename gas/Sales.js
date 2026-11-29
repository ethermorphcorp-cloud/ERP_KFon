// Sales: SO (คุณฝน, flow ก, auto CS for company-stock lines) and CO (company retail).
var SALE_CUSTOMER_TYPES_ = ['Sale', 'ตัวแทน', 'ปลีก', 'คลินิก'];

function saleHead_(docNo) { return getRows_('Sales').filter(function (d) { return d.DocNo === docNo; })[0]; }

/** Who may open a sale document: SO/CO need canSee; CS (company → คุณฝน, carries her cost) needs seesCost. */
function canOpenSale_(s, d) { return d.Type === 'CS' ? Perm.seesCost(s, 'FON') && Perm.canSee(s, 'CO') : Perm.canSee(s, d.Entity); }

function createSale(token, o) {
  var s = requireAuth_(token);
  o = o || {};
  var type = o.Type;
  if (type !== 'SO' && type !== 'CO') throw new Error('ประเภทบิลไม่ถูกต้อง');
  var entity = type === 'SO' ? 'FON' : 'CO';
  Perm.assert(Perm.canSee(s, entity), 'ไม่มีสิทธิ์ขายฝั่งนี้');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(o.Date || ''))) throw new Error('กรุณาระบุวันที่');
  Order.validatePay(o);
  var lines = (o.lines || []).map(function (l) {
    return { kind: l.kind === 'other' ? 'other' : 'product', SKU: String(l.SKU || '').trim(), Unit: l.Unit, Qty: Number(l.Qty),
      UnitPrice: l.UnitPrice, UnitCost: l.UnitCost, Description: String(l.Description || '').trim(), DeliveryDate: l.DeliveryDate || o.Date,
      Note: String(l.Note || '').trim(), ClinicBorrow: !!l.ClinicBorrow, ClinicID: l.ClinicBorrow ? (l.ClinicID || '') : '' };
  });
  Order.validateLines(lines);
  if (!!o.CustomerID === !!o.NewCustomer) throw new Error('กรุณาเลือกลูกค้า หรือกรอกลูกค้าใหม่');
  var nc = o.NewCustomer;
  if (nc && (!String(nc.Name || '').trim() || !String(nc.Phone || '').trim())) throw new Error('ลูกค้าใหม่ต้องมีชื่อและเบอร์โทร');
  if (nc && SALE_CUSTOMER_TYPES_.indexOf(nc.Type) < 0) throw new Error('กรุณาเลือกประเภทลูกค้า');

  return withLock_(function () {
    var products = byKeyOf_(getRows_('Products'), 'SKU');
    lines.forEach(function (l) {
      if (l.kind !== 'product') { l.Source = ''; return; }
      var p = products[l.SKU];
      if (!p) throw new Error('ไม่พบสินค้า: ' + l.SKU);
      l.Source = p.StockOwner;
      if (type === 'CO' && p.StockOwner !== 'CO') throw new Error(l.SKU + ' เป็นสินค้าสต๊อกคุณฝน ขายในบิลบริษัทไม่ได้');
    });
    if (o.CustomerID && !getRows_('Customers').some(function (c) { return c.CustomerID === o.CustomerID; })) throw new Error('ไม่พบลูกค้า');

    var agent = null, groupId = '';
    if (type === 'SO') {
      if (!o.AgentID) throw new Error('กรุณาเลือก Sale');
      agent = getRows_('SaleAgents').filter(function (a) { return a.AgentID === o.AgentID; })[0];
      if (!agent) throw new Error('ไม่พบ Sale ' + o.AgentID);
      groupId = agent.GroupID;
    }

    // 1. prices (server-side; client prices for product lines are ignored)
    var ctx = type === 'SO' ? loadPriceCtx_(groupId, agent.AgentID) : { agentRows: {}, groupRows: loadRetailRows_() };
    ctx.productsBySku = products;
    var priced = Pricing.priceOrder(lines, ctx);
    var tot = Order.totals(priced, o.Discount);

    // 2. allocate every product line before any write
    var pools = {}, touched = {}, kfon = type === 'SO' ? loadKFon_() : {};
    var allLots = getRows_('Lots');
    var pool = function (entity, sku) {
      var k = entity + '|' + sku;
      if (!pools[k]) pools[k] = allLots.filter(function (l) { return l.Entity === entity && l.SKU === sku && Number(l.BottlesLeft) > 0; });
      return k;
    };
    var csTotal = 0, csCost = 0;
    priced.forEach(function (l) {
      if (l.kind === 'other') { l.UnitCost = Number(l.UnitCost); l.CostTotal = round2_(l.UnitCost * l.Qty); l.AllocJSON = ''; return; }
      var p = products[l.SKU], k = pool(l.Source, l.SKU);
      var bottles = Units.toBottles(l.Qty, l.Unit, Number(p.BottlesPerBox) || 1);
      var res;
      try { res = Fifo.allocate(pools[k], bottles); }
      catch (e) { throw new Error('สต๊อกไม่พอ: ' + l.SKU + ' (' + (l.Source === 'CO' ? 'สต๊อกบริษัท' : 'สต๊อกคุณฝน') + ')'); }
      pools[k] = res.lots;
      res.lots.forEach(function (x) { touched[x.LotID] = x; });
      l.Alloc = res.allocations;
      l.AllocJSON = JSON.stringify(res.allocations.map(function (a) { return { LotID: a.LotID, Bottles: a.Bottles }; }));
      var fifoCost = Fifo.cost(res.allocations);
      if (type === 'SO' && l.Source === 'CO') {
        var kp = kfon[l.SKU + '|' + l.Unit];
        if (kp === undefined) throw new Error('ยังไม่ได้ตั้งราคาขาย K.Fon: ' + l.SKU + ' (' + (l.Unit === 'box' ? 'กล่อง' : 'ขวด') + ')');
        l.CostTotal = round2_(kp * l.Qty);
        csTotal += l.CostTotal;
        csCost += fifoCost;
      } else l.CostTotal = fifoCost;
      l.UnitCost = l.Qty ? Math.round(l.CostTotal / l.Qty * 10000) / 10000 : 0;
    });
    var costTotal = round2_(priced.reduce(function (a, l) { return a + l.CostTotal; }, 0));

    // 3. writes
    var customerId = o.CustomerID;
    if (nc) {
      customerId = nextMasterId_('Customers');
      appendRows_('Customers', [{ CustomerID: customerId, Type: nc.Type, Name: String(nc.Name).trim(), DocName: String(nc.DocName || '').trim(),
        Address: String(nc.Address || '').trim(), TaxID: String(nc.TaxID || '').trim(), Phone: String(nc.Phone).trim(),
        SaleGroupID: agent ? agent.GroupID : '', AgentID: agent ? agent.AgentID : '', Active: true }]);
      invalidateMaster_();
    }
    var ym = ymNow_(), seq = nextSeq_(type + ym);
    var docNo = DocNo.format(prefix_(type), ym, seq);
    var hasCo = type === 'SO' && priced.some(function (l) { return l.Source === 'CO'; });
    var csNo = hasCo ? DocNo.format(prefix_('CS'), ym, seq) : '';
    var heads = [{ DocNo: docNo, Type: type, Entity: entity, Date: o.Date, CustomerID: customerId, AgentID: agent ? agent.AgentID : '', GroupID: groupId,
      CreatedBy: s.name, Subtotal: tot.Subtotal, Discount: tot.Discount, Total: tot.Total, CostTotal: costTotal, PayMethod: o.PayMethod,
      PayNote: String(o.PayNote || '').trim(), Status: 'OPEN', LinkedDoc: csNo, Note: String(o.Note || '').trim() }];
    if (hasCo) heads.push({ DocNo: csNo, Type: 'CS', Entity: 'CO', Date: o.Date, CustomerID: '', AgentID: '', GroupID: '', CreatedBy: s.name,
      Subtotal: round2_(csTotal), Discount: 0, Total: round2_(csTotal), CostTotal: round2_(csCost), PayMethod: 'CREDIT', PayNote: '',
      Status: 'OPEN', LinkedDoc: docNo, Note: 'สร้างอัตโนมัติจาก ' + docNo });
    appendRows_('Sales', heads);
    appendRows_('SaleLines', priced.map(function (l, i) {
      return { DocNo: docNo, LineNo: i + 1, Kind: l.kind, SKU: l.kind === 'product' ? l.SKU : '', Unit: l.kind === 'product' ? l.Unit : '',
        Description: l.Description, Qty: l.Qty, UnitPrice: l.UnitPrice, Amount: l.Amount, UnitCost: l.UnitCost, CostTotal: l.CostTotal,
        Source: l.Source, DeliveryDate: l.DeliveryDate, DeliveredAt: '', Note: l.Note, ClinicBorrow: l.ClinicBorrow, ClinicID: l.ClinicID,
        ReturnedAt: '', AllocJSON: l.AllocJSON };
    }));
    var moves = [];
    priced.forEach(function (l) {
      (l.Alloc || []).forEach(function (a) { moves.push({ Entity: l.Source, SKU: l.SKU, LotID: a.LotID, Bottles: -a.Bottles, Type: 'SALE_ALLOC', RefDoc: docNo }); });
    });
    addMoves_(moves);
    writeRows_('Lots', Object.keys(touched).map(function (id) { return touched[id]; }));
    if (type === 'SO') {
      var comm = Commission.compute(priced, products, loadCommissionRates_());
      appendRows_('Commissions', comm.map(function (c) {
        return { Date: o.Date, DocNo: docNo, UserID: s.userId, GroupID: c.GroupID, Unit: c.Unit, Qty: c.Qty, PerUnit: c.PerUnit, Amount: c.Amount };
      }));
    }
    if (o.Paid) appendRows_('Payments', [{ PayID: 'PAY-' + DocNo.pad(nextSeq_('PAY'), 6), DocNo: docNo, Date: o.Date, Amount: tot.Total,
      Method: o.PayMethod, Note: String(o.PayNote || '').trim(), By: s.name }]);
    return { DocNo: docNo, LinkedDoc: csNo || null, CustomerID: customerId };
  });
}

function saleLineOut_(l, products) {
  var r = clean_(l), p = products[l.SKU] || {};
  delete r.AllocJSON;
  r.Name = l.Kind === 'other' ? l.Description : (p.Name || l.SKU);
  r.GroupID = p.GroupID || '';
  return r;
}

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
    lines.forEach(function (l) { l.UnitPrice = kfon[l.SKU + '|' + l.Unit] || 0; l.Amount = l.CostTotal; });
  }
  var linkedHead = head.LinkedDoc ? saleHead_(head.LinkedDoc) : null;
  var linked = linkedHead && canOpenSale_(s, linkedHead) ? clean_(linkedHead) : null;
  var payments = paymentsOf_(docNo), h = clean_(head);
  var cust = getRows_('Customers').filter(function (c) { return c.CustomerID === head.CustomerID; })[0];
  var agent = getRows_('SaleAgents').filter(function (a) { return a.AgentID === head.AgentID; })[0];
  h.CustomerName = cust ? cust.Name : '';
  h.Customer = cust ? clean_(cust) : null;
  h.AgentName = agent ? agent.Name : '';
  h.Paid = round2_(payments.reduce(function (a, p) { return a + p.Amount; }, 0));
  h.Outstanding = round2_((head.Total || 0) - h.Paid);
  h.PayStatus = Order.payStatus(head.Total, h.Paid);
  if (head.Type === 'SO') h.Commission = round2_(getRows_('Commissions').reduce(function (a, c) { return c.DocNo === docNo ? a + (c.Amount || 0) : a; }, 0));
  return Perm.stripCost({ header: h, lines: lines, linked: linked, payments: payments }, s);
}

function listSales(token, f) {
  var s = requireAuth_(token);
  f = f || {};
  var paid = paidByDoc_(), cust = byKeyOf_(getRows_('Customers'), 'CustomerID'), agents = byKeyOf_(getRows_('SaleAgents'), 'AgentID');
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
    r.CustomerName = cust[d.CustomerID] ? cust[d.CustomerID].Name : (d.Type === 'CS' ? 'คุณฝน' : '');
    r.AgentName = agents[d.AgentID] ? agents[d.AgentID].Name : '';
    r.Paid = pd;
    r.Outstanding = d.Status === 'CANCELLED' ? 0 : round2_((d.Total || 0) - pd);
    r.PayStatus = Order.payStatus(d.Total, pd);
    r.Lines = lineCount[d.DocNo] || 0;
    r.Pending = d.Type === 'CS' ? 0 : (pending[d.DocNo] || 0);
    return r;
  }).sort(function (a, b) { return a.Date === b.Date ? (a.DocNo < b.DocNo ? 1 : -1) : (a.Date < b.Date ? 1 : -1); });
  return Perm.stripCost(rows, s);
}
