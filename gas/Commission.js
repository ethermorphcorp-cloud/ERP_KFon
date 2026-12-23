// Pure: admin commission per (product group, unit), stepped on the same tiers as prices.
var Commission = (function () {
  function P_() { return typeof Pricing !== 'undefined' ? Pricing : require('./Pricing.js'); }
  function round2_(n) { return Math.round(n * 100) / 100; }

  /** rates: {groupId|unit: cells} (baht per unit); tiers: {groupId: mins} (default tiers when missing). Rows in first-appearance order; zero rows dropped. */
  function compute(lines, productsBySku, rates, tiers) {
    var tq = P_().tierQty(lines, productsBySku), out = [];
    Object.keys(tq).forEach(function (k) {
      var per = P_().pickTier((rates || {})[k] || null, tq[k], P_().tiersFor(tiers, k.split('|')[0], k.split('|')[1]));
      if (!per) return;
      var parts = k.split('|');
      out.push({ GroupID: parts[0], Unit: parts[1], Qty: tq[k], PerUnit: per, Amount: round2_(per * tq[k]) });
    });
    return out;
  }

  function negate(rows) {
    return rows.map(function (r) {
      var c = {};
      for (var k in r) if (Object.prototype.hasOwnProperty.call(r, k)) c[k] = r[k];
      c.Qty = -Number(r.Qty);
      c.Amount = -Number(r.Amount);
      return c;
    });
  }

  return { compute: compute, negate: negate };
})();
if (typeof module !== 'undefined') module.exports = Commission;
