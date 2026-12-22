// Pure: sale order totals and validation.
var Order = (function () {
  var METHODS = ['TRANSFER', 'CASH', 'CREDIT', 'OTHER'];
  function r2(n) { return Math.round(n * 100) / 100; }

  /** {Subtotal, Discount, Total, Vat, BeforeVat}; prices include VAT, so Vat = Total × 7/107. */
  function totals(lines, discount) {
    var sub = r2(lines.reduce(function (a, l) { return a + (Number(l.Amount) || 0); }, 0));
    var d = r2(Number(discount) || 0);
    if (d < 0 || d > sub) throw new Error('ส่วนลดไม่ถูกต้อง');
    var total = r2(sub - d), vat = r2(total * 7 / 107);
    return { Subtotal: sub, Discount: d, Total: total, Vat: vat, BeforeVat: r2(total - vat) };
  }

  function payStatus(total, paid) {
    paid = Number(paid) || 0;
    if (paid <= 0) return 'UNPAID';
    return r2(total - paid) <= 0 ? 'PAID' : 'PARTIAL';
  }

  function validatePay(o) {
    if (METHODS.indexOf(o.PayMethod) < 0) throw new Error('วิธีชำระไม่ถูกต้อง');
    if (o.PayMethod === 'OTHER' && !String(o.PayNote || '').trim()) throw new Error('ระบุวิธีชำระ');
    if (o.Paid && o.PayMethod === 'CREDIT') throw new Error('เครดิตเลือก "ชำระแล้ว" ไม่ได้');
  }

  function validateLines(lines) {
    if (!lines || !lines.length) throw new Error('กรุณาเพิ่มรายการอย่างน้อย 1 รายการ');
    lines.forEach(function (l, i) {
      var row = 'แถว ' + (i + 1) + ': ';
      if (l.kind === 'other') {
        if (!String(l.Description || '').trim()) throw new Error(row + 'กรุณาระบุชื่อรายการ');
        if (!(Number(l.UnitPrice) > 0 || (l.ship && Number(l.UnitPrice) === 0)) || l.UnitCost === undefined || l.UnitCost === null || l.UnitCost === '' || !(Number(l.UnitCost) >= 0))
          throw new Error(row + 'รายการอื่นๆ ต้องกรอกราคาขายและราคาทุน');
      } else if (l.kind === 'product') {
        if (!l.SKU || (l.Unit !== 'box' && l.Unit !== 'bottle')) throw new Error(row + 'กรุณาเลือกสินค้าและหน่วย');
      } else throw new Error(row + 'ชนิดรายการไม่ถูกต้อง');
      if (!(Number(l.Qty) > 0)) throw new Error(row + 'จำนวนต้องมากกว่า 0');
      if (l.kind === 'product' && Math.floor(Number(l.Qty)) !== Number(l.Qty)) throw new Error(row + 'จำนวนต้องเป็นจำนวนเต็ม');
      if (l.ClinicBorrow && !l.ClinicID) throw new Error(row + 'กรุณาเลือกคลินิกที่ยืม');
    });
  }

  /** PO receive: {LineNo: qty actually received}, in each line's own unit. Lines not listed arrive as ordered; 0 = nothing came. */
  function receiveQty(lines, recv) {
    var out = {};
    lines.forEach(function (l) { out[l.LineNo] = Number(l.Qty) || 0; });
    (recv || []).forEach(function (r) {
      if (!(r.LineNo in out)) throw new Error('ไม่พบแถว ' + r.LineNo + ' ในใบสั่งซื้อ');
      var q = Number(r.Qty);
      if (!(q >= 0) || Math.floor(q) !== q) throw new Error('แถว ' + r.LineNo + ': จำนวนรับเข้าต้องเป็นจำนวนเต็มตั้งแต่ 0');
      out[r.LineNo] = q;
    });
    if (!Object.keys(out).some(function (k) { return out[k] > 0; })) throw new Error('ต้องรับเข้าอย่างน้อย 1 รายการ');
    return out;
  }

  /** PO value of what arrived: Σ QtyRecv × UnitCost (a line without QtyRecv counts as ordered). */
  function receivedTotal(lines) {
    return r2(lines.reduce(function (a, l) { var q = l.QtyRecv === null || l.QtyRecv === undefined || l.QtyRecv === '' ? l.Qty : l.QtyRecv; return a + (Number(q) || 0) * (Number(l.UnitCost) || 0); }, 0));
  }

  /** Shipping fee on a bill (charged to the Sale, not revenue): blank = 0, '1,210' ok, negative or not a number is refused. */
  function shippingFee(v) {
    if (v === undefined || v === null || String(v).trim() === '') return 0;
    var n = Number(String(v).replace(/,/g, ''));
    if (!(n >= 0) || !isFinite(n)) throw new Error('ค่าจัดส่งต้องเป็นตัวเลขตั้งแต่ 0');
    return r2(n);
  }

  return { shippingFee: shippingFee, METHODS: METHODS, totals: totals, payStatus: payStatus, validatePay: validatePay, validateLines: validateLines, receiveQty: receiveQty, receivedTotal: receivedTotal };
})();
if (typeof module !== 'undefined') module.exports = Order;
