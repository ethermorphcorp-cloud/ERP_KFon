// Pure: FIFO lot allocation. Lots of one entity+SKU: {LotID, ReceivedDate:'yyyy-MM-dd', BottlesLeft, CostPerBottle}.
var Fifo = (function () {
  function copy_(o) { var c = {}; for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) c[k] = o[k]; return c; }
  function order_(a, b) {
    if (a.ReceivedDate !== b.ReceivedDate) return a.ReceivedDate < b.ReceivedDate ? -1 : 1;
    return a.LotID < b.LotID ? -1 : a.LotID > b.LotID ? 1 : 0;
  }

  /** Takes `bottles` oldest-first. Returns {allocations, lots (updated copies)}; never mutates input. */
  function allocate(lots, bottles) {
    bottles = Number(bottles);
    var copies = lots.map(copy_);
    var total = copies.reduce(function (a, l) { return a + (Number(l.BottlesLeft) || 0); }, 0);
    if (!(bottles > 0) || total < bottles) throw new Error('สต๊อกไม่พอ');
    var need = bottles, allocations = [];
    copies.slice().sort(order_).forEach(function (l) {
      if (need <= 0) return;
      var left = Number(l.BottlesLeft) || 0;
      if (left <= 0) return;
      var take = Math.min(left, need);
      l.BottlesLeft = left - take;
      need -= take;
      allocations.push({ LotID: l.LotID, Bottles: take, CostPerBottle: Number(l.CostPerBottle) || 0 });
    });
    return { allocations: allocations, lots: copies };
  }

  /** Puts allocated bottles back into their lots. */
  function release(lots, allocations) {
    var copies = lots.map(copy_), byId = {};
    copies.forEach(function (l) { byId[l.LotID] = l; });
    allocations.forEach(function (a) {
      var l = byId[a.LotID];
      if (!l) throw new Error('ไม่พบล็อต ' + a.LotID);
      l.BottlesLeft = (Number(l.BottlesLeft) || 0) + Number(a.Bottles);
    });
    return copies;
  }

  function cost(allocations) {
    var c = allocations.reduce(function (s, a) { return s + Number(a.Bottles) * Number(a.CostPerBottle); }, 0);
    return Math.round(c * 100) / 100;
  }

  return { allocate: allocate, release: release, cost: cost };
})();
if (typeof module !== 'undefined') module.exports = Fifo;
