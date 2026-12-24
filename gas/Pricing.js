// Pure: tiered prices. Each Product group has its own tiers: a rising list of minimum quantities starting at 1
// (each tier runs up to the next one's minimum − 1; the last is open-ended). A price row is up to 10 slots, slot i
// belonging to tier i (null = not set). Groups without their own list use DEFAULT_TIERS.
var Pricing = (function () {
  var DEFAULT_TIERS = [1, 3, 5, 10, 15, 20];
  var MAX_TIERS = 10;
  var UNIT_TH = { box: 'กล่อง', bottle: 'ขวด' };   // when the product names no unit (Products.BigUnit / SmallUnit)

  function cellOk_(v) { return v !== null && v !== undefined && v !== '' && !isNaN(Number(v)); }

  /** Validates a tier list ('1,3,5' or [1,3,5]) and returns it as numbers. */
  function normTiers(v) {
    var a = Array.isArray(v) ? v : String(v === null || v === undefined ? '' : v).split(',');
    a = a.map(function (x) { return String(x).trim(); }).filter(function (x) { return x !== ''; }).map(Number);
    if (!a.length) throw new Error('ต้องมีอย่างน้อย 1 ขั้น');
    if (a.length > MAX_TIERS) throw new Error('ตั้งได้ไม่เกิน ' + MAX_TIERS + ' ขั้น');
    a.forEach(function (n, i) {
      if (!(n >= 1) || Math.floor(n) !== n) throw new Error('จำนวนขั้นต่ำต้องเป็นจำนวนเต็มตั้งแต่ 1');
      if (i === 0 && n !== 1) throw new Error('ขั้นแรกต้องเริ่มที่ 1');
      if (i > 0 && n <= a[i - 1]) throw new Error('ขั้นที่ ' + (i + 1) + ' ต้องมากกว่าขั้นก่อนหน้า');
    });
    return a;
  }

  /** [{min, max}] with max = next min − 1; the last tier has max null (and up). */
  function tierRanges(mins) {
    return mins.map(function (m, i) { return { min: m, max: i + 1 < mins.length ? mins[i + 1] - 1 : null }; });
  }

  /** The tiers of a Product group for one unit: its own list ("group|unit"), else the group's shared list, else the default. */
  function tiersFor(tiersByGroup, groupId, unit) {
    var t = tiersByGroup && ((unit && tiersByGroup[groupId + '|' + unit]) || tiersByGroup[groupId]);
    return t && t.length ? t : DEFAULT_TIERS;
  }

  /** Per-cell fallback: the agent's cell when set, else the group's. */
  function mergeRow(agentCells, groupCells) {
    var out = [];
    for (var i = 0; i < MAX_TIERS; i++) {
      var a = agentCells ? agentCells[i] : null, g = groupCells ? groupCells[i] : null;
      out.push(cellOk_(a) && Number(a) > 0 ? Number(a) : cellOk_(g) && Number(g) > 0 ? Number(g) : null);
    }
    return out;
  }

  /** The cell of the largest tier <= qty that has a value; null when none. Slots past the tier list are ignored. */
  function pickTier(cells, qty, mins) {
    mins = mins || DEFAULT_TIERS;
    for (var i = mins.length - 1; i >= 0; i--) {
      if (mins[i] <= qty && cells && cellOk_(cells[i])) return Number(cells[i]);
    }
    return null;
  }

  /** The key a product's quantity is counted under: its Product group, or 'SKU:<sku>' when it has none (counted on its own). */
  function groupKey(p) { return p && p.GroupID ? String(p.GroupID) : 'SKU:' + (p ? p.SKU : ''); }

  /** {groupKey|unit: total qty} over product lines. */
  function tierQty(lines, productsBySku) {
    var out = {};
    lines.forEach(function (l) {
      if (l.kind !== 'product') return;
      var p = productsBySku[l.SKU];
      if (!p) throw new Error('ไม่พบสินค้า: ' + l.SKU);
      var k = groupKey(p) + '|' + l.Unit;
      out[k] = (out[k] || 0) + Number(l.Qty);
    });
    return out;
  }

  /** Step-by-step lookup: the first layer (row of tier cells, or null) with a price for qty wins. {price, layer: index} or null. */
  function layerPrice(layers, qty, mins) {
    for (var i = 0; i < layers.length; i++) {
      var row = layers[i];
      if (!row) continue;
      var clean = row.map(function (v) { return cellOk_(v) && Number(v) > 0 ? Number(v) : null; });
      var p = pickTier(clean, qty, mins);
      if (p !== null) return { price: p, layer: i };
    }
    return null;
  }

  function round2_(n) { return Math.round(n * 100) / 100; }

  /** Returns copies of lines with UnitPrice and Amount set. ctx = {productsBySku, tiers ({groupId: mins}), and either
   *  layersFor(line, 'sku|unit') → [cells|null, …] tried in order (layerPrice), or agentRows / groupRows (keyed sku|unit, merged per cell)}. */
  function priceOrder(lines, ctx) {
    var tq = tierQty(lines, ctx.productsBySku);
    return lines.map(function (l) {
      var c = {};
      for (var k in l) if (Object.prototype.hasOwnProperty.call(l, k)) c[k] = l[k];
      if (l.kind === 'product') {
        var key = l.SKU + '|' + l.Unit, gid = groupKey(ctx.productsBySku[l.SKU]);
        var layers = ctx.layersFor ? ctx.layersFor(l, key) : [mergeRow((ctx.agentRows || {})[key] || null, (ctx.groupRows || {})[key] || null)];
        var hit = layerPrice(layers, tq[gid + '|' + l.Unit], tiersFor(ctx.tiers, gid, l.Unit)), price = hit ? hit.price : null;
        // no price set at any step: the price typed on the line is used (last step: กรอกราคาเอง)
        if ((price === null || price <= 0) && Number(l.UnitPrice) > 0) { price = Number(l.UnitPrice); c.PriceManual = true; }
        if (price === null || price <= 0) throw new Error('ยังไม่ได้ตั้งราคา: ' + l.SKU + ' (' + (String(((ctx.productsBySku || {})[l.SKU] || {})[l.Unit === 'box' ? 'BigUnit' : 'SmallUnit'] || '').trim() || UNIT_TH[l.Unit] || l.Unit) + ') · กรอกราคาขายในบิลได้');
        c.UnitPrice = price;
      } else {
        c.UnitPrice = Number(l.UnitPrice);
      }
      c.Amount = round2_(c.UnitPrice * Number(l.Qty));
      return c;
    });
  }

  return { DEFAULT_TIERS: DEFAULT_TIERS, TIERS: DEFAULT_TIERS, MAX_TIERS: MAX_TIERS, normTiers: normTiers, tierRanges: tierRanges, tiersFor: tiersFor,
    mergeRow: mergeRow, pickTier: pickTier, layerPrice: layerPrice, tierQty: tierQty, groupKey: groupKey, priceOrder: priceOrder };
})();
if (typeof module !== 'undefined') module.exports = Pricing;
