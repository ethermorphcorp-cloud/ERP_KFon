// Pure: sub-warehouses of a stock owner. A lot (or sale line, adjustment) with no WhID sits in the main warehouse,
// so stock recorded before sub-warehouses existed — and all company stock — counts as the main one.
var Warehouse = (function () {
  var DEFAULT = 'WH-01';
  function F_() { return typeof Fifo !== 'undefined' ? Fifo : require('./Fifo.js'); }

  /** Warehouse of a lot / line: its WhID, else the main warehouse. */
  function of(rec) { return rec && rec.WhID ? String(rec.WhID) : DEFAULT; }

  /** Filter predicate: records in warehouse wh. */
  function inWh(wh) { return function (rec) { return of(rec) === wh; }; }

  /** Moves `bottles` out of `lots` (one SKU, one warehouse) oldest-first into warehouse toWh.
   *  Each piece taken becomes a new lot (ids from newIds, in order) keeping the source lot's received date, cost and expiry,
   *  so FIFO age and cost carry over. Returns {lots: updated source copies, created: new lots, allocations}; never mutates input. */
  function transfer(lots, bottles, toWh, newIds, docNo) {
    var res = F_().allocate(lots, bottles), byId = {};
    lots.forEach(function (l) { byId[l.LotID] = l; });
    var created = res.allocations.map(function (a, i) {
      var src = byId[a.LotID];
      if (!newIds || !newIds[i]) throw new Error('ไม่มีเลขล็อตใหม่พอ');
      return { LotID: newIds[i], Entity: src.Entity, SKU: src.SKU, ReceivedDate: src.ReceivedDate, SourceDoc: docNo,
        BottlesIn: a.Bottles, BottlesLeft: a.Bottles, CostPerBottle: Number(src.CostPerBottle) || 0, Expiry: src.Expiry, WhID: toWh };
    });
    return { lots: res.lots, created: created, allocations: res.allocations };
  }

  return { DEFAULT: DEFAULT, of: of, inWh: inWh, transfer: transfer };
})();
if (typeof module !== 'undefined') module.exports = Warehouse;
