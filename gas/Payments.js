// Payments against SO, CO, CS and PO documents.
var PAY_METHODS_ = ['TRANSFER', 'CASH', 'CREDIT', 'OTHER'];

/** Finds a sale or purchase document: {kind:'SALE'|'PO', Entity, Type, Total}. */
function findDoc_(docNo) {
  var s = getRows_('Sales').filter(function (d) { return d.DocNo === docNo; })[0];
  if (s) return { kind: 'SALE', Entity: s.Entity, Type: s.Type, Total: s.Total, Status: s.Status };
  var p = getRows_('PO').filter(function (d) { return d.DocNo === docNo; })[0];
  if (p) return { kind: 'PO', Entity: p.Entity, Type: 'PO', Total: p.Total, Status: p.Status };
  return null;
}

/** Who may record or see money on a document: SO/CO need canSee; PO and CS carry cost, so they need seesCost. */
function canTouchPayments_(s, doc) {
  return doc.Type === 'PO' || doc.Type === 'CS' ? Perm.seesCost(s, doc.Entity) : Perm.canSee(s, doc.Entity);
}

function outstanding_(docNo, total) {
  var paid = getRows_('Payments').reduce(function (a, p) { return p.DocNo === docNo ? a + (p.Amount || 0) : a; }, 0);
  return round2_((total || 0) - paid);
}

function paymentsOf_(docNo) {
  return getRows_('Payments').filter(function (p) { return p.DocNo === docNo; }).map(clean_)
    .sort(function (a, b) { return a.Date < b.Date ? -1 : 1; });
}

function addPayment(token, p) {
  var s = requireAuth_(token);
  p = p || {};
  var amount = round2_(p.Amount);
  if (!(amount > 0)) throw new Error('จำนวนเงินต้องมากกว่า 0');
  if (PAY_METHODS_.indexOf(p.Method) < 0) throw new Error('วิธีชำระไม่ถูกต้อง');
  if (p.Method === 'OTHER' && !String(p.Note || '').trim()) throw new Error('ระบุวิธีชำระ');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(p.Date || ''))) throw new Error('กรุณาระบุวันที่');
  return withLock_(function () {
    var doc = findDoc_(p.DocNo);
    if (!doc) throw new Error('ไม่พบเอกสาร ' + p.DocNo);
    Perm.assert(canTouchPayments_(s, doc), 'ไม่มีสิทธิ์บันทึกการชำระเอกสารนี้');
    if (doc.Status === 'CANCELLED') throw new Error('เอกสารถูกยกเลิกแล้ว');
    var out = outstanding_(p.DocNo, doc.Total);
    if (amount > out) throw new Error('จำนวนเงินเกินยอดค้าง (' + out.toFixed(2) + ')');
    var row = { PayID: 'PAY-' + DocNo.pad(nextSeq_('PAY'), 6), DocNo: p.DocNo, Date: p.Date, Amount: amount, Method: p.Method,
      Note: String(p.Note || '').trim(), By: s.name };
    appendRows_('Payments', [row]);
    return { PayID: row.PayID, Outstanding: round2_(out - amount) };
  });
}
