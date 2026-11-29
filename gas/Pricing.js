// Pure: tiered prices. A row is 6 cells for the tiers 1+, 3+, 5+, 10+, 15+, 20+ (null = not set).
var Pricing = (function () {
  var TIERS = [1, 3, 5, 10, 15, 20];
  var UNIT_TH = { box: 'กล่อง', bottle: 'ขวด' };

  function cellOk_(v) { return v !== null && v !== undefined && v !== '' && !isNaN(Number(v)); }

  /** Per-cell fallback: the agent's cell when set, else the group's. */
  function mergeRow(agentCells, groupCells) {
    var out = [];
    for (var i = 0; i < TIERS.length; i++) {
      var a = agentCells ? agentCells[i] : null, g = groupCells ? groupCells[i] : null;
      out.push(cellOk_(a) && Number(a) > 0 ? Number(a) : cellOk_(g) && Number(g) > 0 ? Number(g) : null);
    }
    return out;
  }

  /** The cell of the largest tier <= qty that has a value; null when none. */
  function pickTier(cells, qty) {
    for (var i = TIERS.length - 1; i >= 0; i--) {
      if (TIERS[i] <= qty && cells && cellOk_(cells[i])) return Number(cells[i]);
    }
    return null;
  }

  /** {groupId|unit: total qty} over product lines. */
  function tierQty(lines, productsBySku) {
    var out = {};
    lines.forEach(function (l) {
      if (l.kind !== 'product') return;
      var p = productsBySku[l.SKU];
      if (!p) throw new Error('ไม่พบสินค้า: ' + l.SKU);
      var k = p.GroupID + '|' + l.Unit;
      out[k] = (out[k] || 0) + Number(l.Qty);
    });
    return out;
  }

  function round2_(n) { return Math.round(n * 100) / 100; }

  /** Returns copies of lines with UnitPrice and Amount set. ctx = {productsBySku, agentRows, groupRows} keyed sku|unit. */
  function priceOrder(lines, ctx) {
    var tq = tierQty(lines, ctx.productsBySku);
    return lines.map(function (l) {
      var c = {};
      for (var k in l) if (Object.prototype.hasOwnProperty.call(l, k)) c[k] = l[k];
      if (l.kind === 'product') {
        var key = l.SKU + '|' + l.Unit;
        var row = mergeRow((ctx.agentRows || {})[key] || null, (ctx.groupRows || {})[key] || null);
        var price = pickTier(row, tq[ctx.productsBySku[l.SKU].GroupID + '|' + l.Unit]);
        if (price === null || price <= 0) throw new Error('ยังไม่ได้ตั้งราคา: ' + l.SKU + ' (' + (UNIT_TH[l.Unit] || l.Unit) + ')');
        c.UnitPrice = price;
      } else {
        c.UnitPrice = Number(l.UnitPrice);
      }
      c.Amount = round2_(c.UnitPrice * Number(l.Qty));
      return c;
    });
  }

  return { TIERS: TIERS, mergeRow: mergeRow, pickTier: pickTier, tierQty: tierQty, priceOrder: priceOrder };
})();
if (typeof module !== 'undefined') module.exports = Pricing;
