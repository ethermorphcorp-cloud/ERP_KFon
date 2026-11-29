// Pure: stock summary per SKU from lots and open (undelivered) allocations.
var StockCalc = (function () {
  function U_() { return typeof Units !== 'undefined' ? Units : require('./Units.js'); }

  /** Available = Σ BottlesLeft; Reserved = Σ bottles on undelivered lines; OnHand = Available + Reserved. */
  function summary(lots, openAllocs, productsBySku) {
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

  return { summary: summary, status: status };
})();
if (typeof module !== 'undefined') module.exports = StockCalc;
