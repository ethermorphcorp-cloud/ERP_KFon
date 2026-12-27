// Pure: stock summary per SKU from lots and open (undelivered) allocations.
var StockCalc = (function () {
  function U_() { return typeof Units !== 'undefined' ? Units : require('./Units.js'); }

  /** Available = Σ BottlesLeft − owed; Reserved = Σ bottles on undelivered lines + owed; OnHand = Available + Reserved.
   *  owed = bottles borrowed from clinics and not yet handed back ([{SKU, Bottles}]): they are promised out of our stock,
   *  so they sit in Reserved and come off Available (which goes below 0 while we are still short). */
  function summary(lots, openAllocs, productsBySku, owed) {
    var by = {}, order = [];
    function row_(sku) {
      if (!by[sku]) { by[sku] = { SKU: sku, Available: 0, Reserved: 0, OnHand: 0, Value: 0 }; order.push(sku); }
      return by[sku];
    }
    lots.forEach(function (l) {
      var r = row_(l.SKU), left = Number(l.BottlesLeft) || 0;
      r.Available += left;
      r.Value += left * (Number(l.CostPerBottle) || 0);
    });
    (openAllocs || []).forEach(function (a) { row_(a.SKU).Reserved += Number(a.Bottles) || 0; });
    (owed || []).forEach(function (a) { var r = row_(a.SKU), b = Number(a.Bottles) || 0; r.Reserved += b; r.Available -= b; });
    return order.map(function (sku) {
      var r = by[sku], p = productsBySku[sku] || {};
      r.OnHand = r.Available + r.Reserved;
      r.Value = Math.round(r.Value * 100) / 100;
      r.Display = U_().format(r.Available, Number(p.BottlesPerBox) || 1);
      return r;
    });
  }

  /** OUT when nothing on hand; LOW when available ≤ the product minimum (bottles), or < 5 boxes when no minimum is set. */
  function status(r, perBox, minBottles) {
    if (!(r.OnHand > 0)) return "OUT";
    var min = Number(minBottles) || 0;
    return (min > 0 ? r.Available <= min : r.Available < (Number(perBox) || 1) * 5) ? "LOW" : "OK";
  }

  /** Stock movement per SKU over [from, to] (YYYY-MM-DD, at most 62 days), from StockMoves {SKU, Date 'YYYY-MM-DD HH:mm:ss', Bottles, Day?} (Day = the document's date, when known).
   *  bySku[SKU] = {open: balance before 'from', remaining[i]: balance at the end of days[i], change[i]: net of days[i], moves[i]: count, close}. */
  function movement(moves, from, to) {
    var re = /^\d{4}-\d{2}-\d{2}$/;
    if (!re.test(from) || !re.test(to) || from > to) throw new Error('ช่วงวันที่ไม่ถูกต้อง');
    var days = [], t = Date.UTC(+from.slice(0, 4), +from.slice(5, 7) - 1, +from.slice(8, 10)), end = Date.UTC(+to.slice(0, 4), +to.slice(5, 7) - 1, +to.slice(8, 10));
    for (; t <= end; t += 86400000) { days.push(new Date(t).toISOString().slice(0, 10)); if (days.length > 62) throw new Error('เลือกช่วงได้ไม่เกิน 62 วัน'); }
    var idx = {}, bySku = {};
    days.forEach(function (d, i) { idx[d] = i; });
    moves.forEach(function (m) {
      var day = String(m.Day || m.Date || '').slice(0, 10), q = Number(m.Bottles) || 0;
      if (day > to) return;
      var o = bySku[m.SKU] || (bySku[m.SKU] = { open: 0, remaining: [], change: days.map(function () { return 0; }), moves: days.map(function () { return 0; }), close: 0 });
      if (day < from) o.open += q; else { o.change[idx[day]] += q; o.moves[idx[day]]++; }
    });
    Object.keys(bySku).forEach(function (k) {
      var o = bySku[k], run = o.open;
      o.remaining = o.change.map(function (c) { run += c; return run; });
      o.close = run;
    });
    return { days: days, bySku: bySku };
  }

  /** Stock-adjust lines [{SKU, Unit, Qty}] → [{SKU, Unit, Qty, Bottles}], each counted in its own unit (หน่วยใหญ่ / หน่วยย่อย).
   *  reason COUNT: Qty = counted (0 or more) · DAMAGE: Qty = damaged (more than 0) · OTHER: Qty = + add / − remove (not 0). */
  function adjustLines(lines, productsBySku, reason) {
    if (!lines || !lines.length) throw new Error('กรุณาเพิ่มสินค้าอย่างน้อย 1 รายการ');
    var seen = {};
    return lines.map(function (l, i) {
      var row = 'แถว ' + (i + 1) + ': ', p = productsBySku[l.SKU];
      if (!l.SKU || !p) throw new Error(row + 'กรุณาเลือกสินค้า');
      if (l.Unit !== 'box' && l.Unit !== 'bottle') throw new Error(row + 'กรุณาเลือกหน่วย');
      if (seen[l.SKU]) throw new Error(row + l.SKU + ' ซ้ำกับแถว ' + seen[l.SKU]);
      seen[l.SKU] = i + 1;
      var q = l.Qty === '' || l.Qty === null || l.Qty === undefined ? NaN : Number(l.Qty);
      if (Math.floor(q) !== q) throw new Error(row + 'จำนวนต้องเป็นจำนวนเต็ม');
      if (reason === 'COUNT' && !(q >= 0)) throw new Error(row + 'จำนวนที่นับได้ต้องไม่ติดลบ');
      if (reason === 'DAMAGE' && !(q > 0)) throw new Error(row + 'จำนวนของเสียต้องมากกว่า 0');
      if (reason === 'OTHER' && q === 0) throw new Error(row + 'กรุณากรอกจำนวน (+ เพิ่ม / − ลด)');
      return { SKU: l.SKU, Unit: l.Unit, Qty: q, Bottles: U_().toBottles(q, l.Unit, p.BottlesPerBox) };
    });
  }

  return { summary: summary, status: status, movement: movement, adjustLines: adjustLines };
})();
if (typeof module !== 'undefined') module.exports = StockCalc;
