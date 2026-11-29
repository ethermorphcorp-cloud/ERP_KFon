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
        if (!(Number(l.UnitPrice) > 0) || l.UnitCost === undefined || l.UnitCost === null || l.UnitCost === '' || !(Number(l.UnitCost) >= 0))
          throw new Error(row + 'รายการอื่นๆ ต้องกรอกราคาขายและราคาทุน');
      } else if (l.kind === 'product') {
        if (!l.SKU || (l.Unit !== 'box' && l.Unit !== 'bottle')) throw new Error(row + 'กรุณาเลือกสินค้าและหน่วย');
      } else throw new Error(row + 'ชนิดรายการไม่ถูกต้อง');
      if (!(Number(l.Qty) > 0)) throw new Error(row + 'จำนวนต้องมากกว่า 0');
      if (l.kind === 'product' && Math.floor(Number(l.Qty)) !== Number(l.Qty)) throw new Error(row + 'จำนวนต้องเป็นจำนวนเต็ม');
      if (l.ClinicBorrow && !l.ClinicID) throw new Error(row + 'กรุณาเลือกคลินิกที่ยืม');
    });
  }

  return { METHODS: METHODS, totals: totals, payStatus: payStatus, validatePay: validatePay, validateLines: validateLines };
})();
if (typeof module !== 'undefined') module.exports = Order;
