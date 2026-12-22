// Purchase orders: OPEN (เปิดบิล) → RECEIVED (รับเข้า). Receiving creates one lot per line.

function validatePO_(s, o) {
  if (CONFIG.ENTITIES.indexOf(o.Entity) < 0) throw new Error('กรุณาเลือกฝั่ง');
  Perm.assert(Perm.canSee(s, o.Entity) && Perm.seesCost(s, o.Entity), 'ไม่มีสิทธิ์ทำใบสั่งซื้อของฝั่งนี้');
  if (!o.VendorID || !getRows_('Vendors').some(function (v) { return v.VendorID === o.VendorID; })) throw new Error('กรุณาเลือกผู้ขาย');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(o.Date || ''))) throw new Error('กรุณาระบุวันที่เปิดบิล');
  var lines = o.lines || [];
  if (!lines.length) throw new Error('กรุณาเพิ่มรายการอย่างน้อย 1 รายการ');
  var products = byKeyOf_(getRows_('Products'), 'SKU');
  return lines.map(function (l, i) {
    var p = products[l.SKU];
    if (!p) throw new Error('แถว ' + (i + 1) + ': ไม่พบสินค้า');
    if (p.StockOwner !== o.Entity) throw new Error(l.SKU + ' เป็นสินค้าของ' + stockName_(p.StockOwner) + ' ซื้อเข้าฝั่งนี้ไม่ได้');
    checkUnit_(l.Unit);
    var qty = Number(l.Qty), cost = Number(l.UnitCost);
    if (!(qty > 0)) throw new Error(l.SKU + ': จำนวนต้องมากกว่า 0');
    if (Math.floor(qty) !== qty) throw new Error(l.SKU + ': จำนวนต้องเป็นจำนวนเต็ม');
    if (!(cost >= 0) || l.UnitCost === '' || l.UnitCost === null) throw new Error(l.SKU + ': กรุณากรอกต้นทุนต่อหน่วย');
    return { LineNo: i + 1, SKU: l.SKU, Unit: l.Unit, Qty: qty, UnitCost: cost, Expiry: String(l.Expiry || '').trim(), LotID: '' };
  });
}

function savePO(token, o) {
  var s = requireAuth_(token);
  o = o || {};
  var lines = validatePO_(s, o);
  var total = round2_(lines.reduce(function (a, l) { return a + l.Qty * l.UnitCost; }, 0));
  return withLock_(function () {
    var docNo = o.DocNo, head;
    if (docNo) {
      head = getRows_('PO').filter(function (p) { return p.DocNo === docNo; })[0];
      if (!head) throw new Error('ไม่พบใบสั่งซื้อ ' + docNo);
      Perm.assert(Perm.seesCost(s, head.Entity), 'ไม่มีสิทธิ์แก้ใบสั่งซื้อนี้');
      if (head.Status !== 'OPEN') throw new Error(head.Status === 'CANCELLED' ? 'ใบสั่งซื้อนี้ถูกยกเลิกแล้ว แก้ไขไม่ได้' : 'ใบสั่งซื้อรับเข้าแล้ว แก้ไขไม่ได้');
      Object.assign(head, { Entity: o.Entity, VendorID: o.VendorID, VendorBillNo: o.VendorBillNo || '', Date: o.Date,
        ReceivedDate: o.ReceivedDate || '', VatIncluded: !!o.VatIncluded, Total: total, Note: o.Note || '' });
      writeRows_('PO', [head]);
      deleteWhere_('POLines', function (l) { return l.DocNo === docNo; });
    } else {
      var ym = ymNow_();
      docNo = DocNo.format(prefix_('PO'), ym, nextSeq_('PO' + ym));
      appendRows_('PO', [{ DocNo: docNo, Entity: o.Entity, VendorID: o.VendorID, VendorBillNo: o.VendorBillNo || '', Date: o.Date,
        ReceivedDate: o.ReceivedDate || '', VatIncluded: !!o.VatIncluded, Total: total, Status: 'OPEN', Note: o.Note || '', CreatedBy: s.name }]);
    }
    appendRows_('POLines', lines.map(function (l) { l.DocNo = docNo; return l; }));
    return { DocNo: docNo };
  });
}

/** recv (optional): [{LineNo, Qty}] actually received, in each line's unit; lines left out arrive as ordered, 0 = none (no lot).
 *  wh (optional, คุณฝน POs): the warehouse the goods go into; blank = main warehouse. */
function receivePO(token, docNo, receivedDate, recv, wh) {
  var s = requireAuth_(token);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(receivedDate || ''))) throw new Error('กรุณาระบุวันที่รับเข้า');
  return withLock_(function () {
    var head = getRows_('PO').filter(function (p) { return p.DocNo === docNo; })[0];
    if (!head) throw new Error('ไม่พบใบสั่งซื้อ ' + docNo);
    Perm.assert(Perm.seesCost(s, head.Entity), 'ไม่มีสิทธิ์รับเข้าใบสั่งซื้อนี้');
    if (head.Status !== 'OPEN') throw new Error(head.Status === 'CANCELLED' ? 'ใบสั่งซื้อนี้ถูกยกเลิกแล้ว' : 'ใบสั่งซื้อนี้รับเข้าแล้ว');
    var products = byKeyOf_(getRows_('Products'), 'SKU');
    var lines = getRows_('POLines').filter(function (l) { return l.DocNo === docNo; }).sort(function (a, b) { return a.LineNo - b.LineNo; });
    if (!lines.length) throw new Error('ใบสั่งซื้อไม่มีรายการ');
    var got = Order.receiveQty(lines, recv);
    lines.forEach(function (l) { l.QtyRecv = got[l.LineNo]; });
    var arriving = lines.filter(function (l) { return l.QtyRecv > 0; });
    var whIn = head.Entity === 'FON' ? whCheck_(wh) : Warehouse.DEFAULT;
    var ym = ymNow_(), first = nextSeqN_('LOT' + ym, arriving.length), lots = [], moves = [];
    arriving.forEach(function (l, i) {
      var ratio = Number(products[l.SKU].BottlesPerBox) || 1;
      var bottles = Units.toBottles(l.QtyRecv, l.Unit, ratio);
      var lotId = DocNo.lot(ym.slice(2), first + i);
      var cpb = Math.round(l.UnitCost / (l.Unit === 'box' ? ratio : 1) * 10000) / 10000;
      lots.push({ LotID: lotId, Entity: head.Entity, SKU: l.SKU, ReceivedDate: receivedDate, SourceDoc: docNo,
        BottlesIn: bottles, BottlesLeft: bottles, CostPerBottle: cpb, Expiry: l.Expiry, WhID: whIn === Warehouse.DEFAULT ? '' : whIn });
      moves.push({ Entity: head.Entity, SKU: l.SKU, LotID: lotId, Bottles: bottles, Type: 'PO_IN', RefDoc: docNo });
      l.LotID = lotId;
    });
    appendRows_('Lots', lots);
    addMoves_(moves);
    writeRows_('POLines', lines);
    head.Status = 'RECEIVED';
    head.ReceivedDate = receivedDate;
    head.Total = Order.receivedTotal(lines);   // the vendor bills what arrived
    writeRows_('PO', [head]);
    return { DocNo: docNo, lots: lots.map(function (l) { return l.LotID; }) };
  });
}

/** Cached front door (see cachedRead_ in Db.js). */
function listPO(token, f) {
  var s = requireAuth_(token);
  return cachedRead_(s, 'listPO', [f], function () { return listPORaw_(token, f); });
}
function listPORaw_(token, f) {
  var s = requireAuth_(token);
  f = f || {};
  var vendors = byKeyOf_(getRows_('Vendors'), 'VendorID'), paid = paidByDoc_();
  return getRows_('PO').filter(function (p) {
    if (!Perm.seesCost(s, p.Entity)) return false;
    if (f.Entity && p.Entity !== f.Entity) return false;
    if (f.ym && String(p.Date).replace(/-/g, '').slice(0, 6) !== f.ym) return false;
    return true;
  }).map(function (p) {
    var r = clean_(p), pd = paid[p.DocNo] || 0;
    r.VendorName = vendors[p.VendorID] ? vendors[p.VendorID].Name : p.VendorID;
    r.Paid = pd;
    r.Outstanding = round2_((p.Total || 0) - pd);
    r.PayStatus = pd <= 0 ? 'UNPAID' : r.Outstanding <= 0 ? 'PAID' : 'PARTIAL';
    return r;
  }).sort(function (a, b) { return a.DocNo < b.DocNo ? 1 : -1; });
}

function getPO(token, docNo) {
  var s = requireAuth_(token);
  var head = getRows_('PO').filter(function (p) { return p.DocNo === docNo; })[0];
  if (!head) throw new Error('ไม่พบใบสั่งซื้อ ' + docNo);
  Perm.assert(Perm.seesCost(s, head.Entity), 'ไม่มีสิทธิ์ดูใบสั่งซื้อนี้');
  var products = byKeyOf_(getRows_('Products'), 'SKU');
  var lines = getRows_('POLines').filter(function (l) { return l.DocNo === docNo; }).sort(function (a, b) { return a.LineNo - b.LineNo; })
    .map(function (l) { var r = clean_(l), p = products[l.SKU] || {}; r.Name = p.Name; r.GroupID = p.GroupID; r.BottlesPerBox = p.BottlesPerBox; return r; });
  var payments = paymentsOf_(docNo);
  var h = clean_(head);
  h.Paid = round2_(payments.reduce(function (a, p) { return a + p.Amount; }, 0));
  h.Outstanding = round2_((head.Total || 0) - h.Paid);
  return Perm.stripCost({ header: h, lines: lines, payments: payments }, s);
}

function poHeadForWrite_(s, docNo) {
  var head = getRows_('PO').filter(function (p) { return p.DocNo === docNo; })[0];
  if (!head) throw new Error('ไม่พบใบสั่งซื้อ ' + docNo);
  Perm.assert(Perm.seesCost(s, head.Entity), 'ไม่มีสิทธิ์แก้ใบสั่งซื้อนี้');
  if (head.Status === 'CANCELLED') throw new Error('ใบสั่งซื้อนี้ถูกยกเลิกแล้ว');
  return head;
}

/**
 * Cancels a PO. An open PO just changes status. A received PO takes its lots back out of stock, which is only
 * possible while none of them has been sold or adjusted. A PO with payments cannot be cancelled.
 */
function cancelPO(token, docNo, reason) {
  var s = requireAuth_(token);
  reason = String(reason || '').trim();
  if (!reason) throw new Error('กรุณาระบุเหตุผลที่ยกเลิก');
  return withLock_(function () {
    var head = poHeadForWrite_(s, docNo);
    if (outstanding_(docNo, head.Total) < round2_(head.Total)) throw new Error('ใบสั่งซื้อนี้มีการจ่ายเงินแล้ว ยกเลิกไม่ได้');
    var lots = [];
    if (head.Status === 'RECEIVED') {
      lots = getRows_('Lots').filter(function (l) { return l.SourceDoc === docNo; });
      var used = lots.filter(function (l) { return Number(l.BottlesLeft) !== Number(l.BottlesIn); });
      if (used.length) throw new Error('สินค้าจาก Lot ' + used.map(function (l) { return l.LotID; }).join(', ') + ' ถูกใช้ไปแล้ว ยกเลิกไม่ได้');
      addMoves_(lots.map(function (l) { return { Entity: l.Entity, SKU: l.SKU, LotID: l.LotID, Bottles: -Number(l.BottlesLeft), Type: 'PO_CANCEL', RefDoc: docNo }; }));
      lots.forEach(function (l) { l.BottlesLeft = 0; });
      writeRows_('Lots', lots);
    }
    head.Status = 'CANCELLED';
    head.Note = (head.Note ? head.Note + ' · ' : '') + 'ยกเลิก: ' + reason + ' (' + s.name + ')';
    writeRows_('PO', [head]);
    return { DocNo: docNo, lots: lots.length };
  });
}

/** Header details that stay editable after receiving: vendor bill number and note. */
function updatePOInfo(token, docNo, o) {
  var s = requireAuth_(token);
  o = o || {};
  return withLock_(function () {
    var head = poHeadForWrite_(s, docNo);
    head.VendorBillNo = String(o.VendorBillNo || '').trim();
    head.Note = String(o.Note || '').trim();
    writeRows_('PO', [head]);
    return { DocNo: docNo };
  });
}
