// Pure: clinic borrow. A borrowed sale line ships the clinic's goods when our own stock is short, so the bill
// takes nothing from our lots; our stock is cut (FIFO) on the day we hand the goods back to the clinic.
// Until then the line's AllocJSON holds {"pending":true,"est":<baht>}: a cost estimate from our latest lot,
// replaced by the real FIFO cost at return. Lines borrowed before this rule carry a normal allocation array
// (their stock was cut on the bill) and are left as they are.
var Borrow = (function () {
  function U_() { return typeof Units !== 'undefined' ? Units : require('./Units.js'); }

  function parse_(l) {
    if (!l || !l.AllocJSON) return null;
    try { return JSON.parse(l.AllocJSON); } catch (e) { return null; }
  }

  /** True for a borrowed line whose stock has not been cut yet. */
  function isPending(l) { var a = parse_(l); return !!(a && !Array.isArray(a) && a.pending); }

  /** The cost estimate booked on a pending line (0 otherwise). */
  function estimate(l) { var a = parse_(l); return a && !Array.isArray(a) && a.pending ? Number(a.est) || 0 : 0; }

  /** The lot allocations a line took from our stock ([] for a pending borrow or a non-product line). */
  function allocsOf(l) { var a = parse_(l); return Array.isArray(a) ? a : []; }

  function pendingJSON(est) { return JSON.stringify({ pending: true, est: Math.round((Number(est) || 0) * 100) / 100 }); }

  /** Cost per bottle of the newest lot of entity+SKU (empty lots count: it is the latest price paid), or null. */
  function latestCostPerBottle(lots, entity, sku) {
    var best = null;
    (lots || []).forEach(function (l) {
      if (l.Entity !== entity || l.SKU !== sku) return;
      if (!best || String(l.ReceivedDate) > String(best.ReceivedDate) || (String(l.ReceivedDate) === String(best.ReceivedDate) && String(l.LotID) > String(best.LotID))) best = l;
    });
    return best ? Number(best.CostPerBottle) || 0 : null;
  }

  /** Bottles still owed to clinics per entity|SKU: borrowed lines of live bills that are pending (not returned, not cut).
   *  live = {DocNo: true}; products = {SKU: product}. Returns {'CO|BX-001': 16, ...}. */
  function owed(lines, live, products) {
    var out = {};
    (lines || []).forEach(function (l) {
      if (!live[l.DocNo] || !l.ClinicBorrow || l.ReturnedAt || l.Kind !== 'product' || !isPending(l)) return;
      var p = products[l.SKU] || {}, k = l.Source + '|' + l.SKU;
      out[k] = (out[k] || 0) + U_().toBottles(l.Qty, l.Unit, Number(p.BottlesPerBox) || 1);
    });
    return out;
  }

  return { isPending: isPending, estimate: estimate, allocsOf: allocsOf, pendingJSON: pendingJSON, latestCostPerBottle: latestCostPerBottle, owed: owed };
})();
if (typeof module !== 'undefined') module.exports = Borrow;
