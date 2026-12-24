const test = require('node:test'); const assert = require('node:assert/strict');
const P = require('../gas/Pricing.js');
const { products, agentRows, groupRows, lines } = require('./fixtures.js');
test('mergeRow per cell', () => assert.deepEqual(P.mergeRow([1800,null,1650,null,null,null], [1900,1800,1700,1650,1600,1550]), [1800,1800,1650,1650,1600,1550,null,null,null,null]));
test('tierQty sums group+unit', () => assert.deepEqual(P.tierQty(lines, products), {'A|box':5, 'B|bottle':4}));
test('pickTier falls back to lower filled tier', () => { assert.equal(P.pickTier([450,420,null,null,null,null], 12), 420); assert.equal(P.pickTier([null,420,null,null,null,null], 2), null); });
test('mockup order prices', () => {
  const out = P.priceOrder(lines, {productsBySku:products, agentRows, groupRows});
  assert.deepEqual(out.map(l => l.UnitPrice), [1650, 1590, 420, 300]);
  assert.deepEqual(out.map(l => l.Amount), [4950, 3180, 1680, 300]);
});
test('missing price is refused', () => assert.throws(() => P.priceOrder([{kind:'product', SKU:'BY-203', Unit:'box', Qty:1}], {productsBySku:products, agentRows, groupRows}), /ยังไม่ได้ตั้งราคา: BY-203 \(กล่อง\)/));
test('input lines are not mutated', () => { P.priceOrder(lines, {productsBySku:products, agentRows, groupRows}); assert.equal(lines[0].UnitPrice, undefined); });
test('a 0 agent cell falls back to the group (never a ฿0 price)', () => assert.deepEqual(P.mergeRow([0,null,null,null,null,null], [1900,null,null,null,null,null]), [1900,null,null,null,null,null,null,null,null,null]));
test('a 0 or negative price is refused like a missing one', () => assert.throws(() => P.priceOrder([{kind:'product', SKU:'BY-203', Unit:'box', Qty:1}], {productsBySku:products, agentRows:{}, groupRows:{'BY-203|box':[0,null,null,null,null,null]}}), /ยังไม่ได้ตั้งราคา: BY-203/));

/* ---- configurable tiers per product group ---- */
test('normTiers accepts a rising list starting at 1, from text or array', () => {
  assert.deepEqual(P.normTiers('1, 2, 6, 11'), [1, 2, 6, 11]);
  assert.deepEqual(P.normTiers([1, 5]), [1, 5]);
});
test('normTiers refuses a bad list', () => {
  assert.throws(() => P.normTiers([2, 5]), /ขั้นแรกต้องเริ่มที่ 1/);
  assert.throws(() => P.normTiers([1, 5, 5]), /มากกว่าขั้นก่อนหน้า/);
  assert.throws(() => P.normTiers([1, 2.5]), /จำนวนเต็ม/);
  assert.throws(() => P.normTiers([]), /อย่างน้อย 1 ขั้น/);
  assert.throws(() => P.normTiers([1,2,3,4,5,6,7,8,9,10,11]), /ไม่เกิน 10 ขั้น/);
});
test('tierRanges gives min–max, the last one open', () => assert.deepEqual(P.tierRanges([1, 3, 10]), [{min:1,max:2},{min:3,max:9},{min:10,max:null}]));
test('tiersFor falls back to the default set', () => {
  assert.deepEqual(P.tiersFor({A:[1,2]}, 'A'), [1, 2]);
  assert.deepEqual(P.tiersFor({A:[1,2]}, 'B'), [1, 3, 5, 10, 15, 20]);
  assert.deepEqual(P.tiersFor(null, 'B'), P.DEFAULT_TIERS);
});
test('pickTier uses the given mins and ignores slots past them', () => {
  assert.equal(P.pickTier([100, 90, 80], 2, [1, 2]), 90);
  assert.equal(P.pickTier([100, 90, 80], 50, [1, 2]), 90);
  assert.equal(P.pickTier([100, 90, 80, 70, 60, 50, 40], 7, [1, 2, 3, 4, 5, 6, 7]), 40);
});
test('mergeRow covers all ten slots', () => assert.equal(P.mergeRow(null, [1,2,3,4,5,6,7,8,9,10]).length, 10));
test('priceOrder steps each group on its own tiers', () => {
  const ctx = {productsBySku:products, agentRows:{}, groupRows:{'BX-001|box':[1000, 900, 800], 'BY-203|bottle':[500, 400, 300]}, tiers:{A:[1, 4, 6]}};
  const out = P.priceOrder([{kind:'product', SKU:'BX-001', Unit:'box', Qty:5}, {kind:'product', SKU:'BY-203', Unit:'bottle', Qty:5}], ctx);
  assert.deepEqual(out.map(l => l.UnitPrice), [900, 300]);   // A on 1/4/6: qty 5 → 2nd tier; B on the default 1/3/5…: qty 5 → 3rd tier
});
test('priceOrder: a product without a Product group steps on its own quantity', () => {
  const P = require('../gas/Pricing.js');
  const prods = { N1: { SKU: 'N1', GroupID: '' }, N2: { SKU: 'N2', GroupID: '' } };
  const ls = [{ kind: 'product', SKU: 'N1', Unit: 'box', Qty: 1 }, { kind: 'product', SKU: 'N2', Unit: 'box', Qty: 3 }];
  const out = P.priceOrder(ls, { productsBySku: prods, groupRows: { 'N1|box': [100, 90, 80], 'N2|box': [100, 90, 80] } });
  assert.deepEqual(out.map(l => l.UnitPrice), [100, 90]);   // N1 alone = 1 (tier 1), not 4 together
  assert.equal(P.groupKey({ SKU: 'N1', GroupID: '' }), 'SKU:N1');
  assert.equal(P.groupKey({ SKU: 'G', GroupID: 'A' }), 'A');
});

/* ---- step-by-step price lookup: warehouse → customer type / Sale → Standard ---- */
test('layerPrice takes the first layer that has a price for the quantity, and says which layer', () => {
  const P = require('../gas/Pricing.js');
  const wh = [550, null, null], mid = [500, 480, 450], std = [520, 500, 470];
  assert.deepEqual(P.layerPrice([wh, mid, std], 5), { price: 550, layer: 0 });     // the warehouse has its own price: used even at qty 5
  assert.deepEqual(P.layerPrice([null, mid, std], 5), { price: 450, layer: 1 });
  assert.deepEqual(P.layerPrice([null, null, std], 3), { price: 500, layer: 2 });
  assert.deepEqual(P.layerPrice([[0, null], [null, null], std], 1), { price: 520, layer: 2 });   // 0 / blank = not set
  assert.equal(P.layerPrice([null, null, null], 1), null);
});
test('priceOrder with layersFor prices each line from its own layers', () => {
  const P = require('../gas/Pricing.js');
  const prods = { F: { SKU: 'F', GroupID: 'A' }, C: { SKU: 'C', GroupID: '' } };
  const ctx = { productsBySku: prods, layersFor: l => l.SKU === 'F' ? [l.WhID === 'WH-03' ? [700] : null, null, [600]] : [null, null, null] };
  const out = P.priceOrder([{ kind: 'product', SKU: 'F', Unit: 'box', Qty: 1, WhID: 'WH-03' }, { kind: 'product', SKU: 'F', Unit: 'box', Qty: 1 }], ctx);
  assert.deepEqual(out.map(l => l.UnitPrice), [700, 600]);
  assert.throws(() => P.priceOrder([{ kind: 'product', SKU: 'C', Unit: 'box', Qty: 1 }], ctx), /ยังไม่ได้ตั้งราคา: C/);
});
test('tiersFor: a unit\'s own list wins, then the group\'s shared list, then the default', () => {
  const t = { A: [1, 5], 'A|bottle': [1, 12, 24], 'B|box': [1, 2] };
  assert.deepEqual(P.tiersFor(t, 'A', 'bottle'), [1, 12, 24]);
  assert.deepEqual(P.tiersFor(t, 'A', 'box'), [1, 5]);
  assert.deepEqual(P.tiersFor(t, 'B', 'box'), [1, 2]);
  assert.deepEqual(P.tiersFor(t, 'B', 'bottle'), P.DEFAULT_TIERS);
});
test('priceOrder picks the tier from the line unit\'s own list', () => {
  const products = { S1: { SKU: 'S1', GroupID: 'G', BottlesPerBox: 10 } };
  const cells = [100, 90, 80, null, null, null];
  const ctx = { productsBySku: products, tiers: { 'G|bottle': [1, 12, 24] }, layersFor: () => [null, cells, null] };
  const r = P.priceOrder([{ kind: 'product', SKU: 'S1', Unit: 'bottle', Qty: 12 }], ctx);
  assert.equal(r[0].UnitPrice, 90);   // 12 bottles = tier 2 of the bottle list (the default list would give tier 4 → empty)
});
test('priceOrder: a product with no price set uses the price typed on the line, and says so', () => {
  const products = { S1: { SKU: 'S1', GroupID: 'G', BottlesPerBox: 10 } };
  const ctx = { productsBySku: products, tiers: {}, layersFor: () => [null, null, null] };
  const r = P.priceOrder([{ kind: 'product', SKU: 'S1', Unit: 'box', Qty: 2, UnitPrice: 150 }], ctx);
  assert.equal(r[0].UnitPrice, 150);
  assert.equal(r[0].PriceManual, true);
  assert.throws(() => P.priceOrder([{ kind: 'product', SKU: 'S1', Unit: 'box', Qty: 2 }], ctx), /ยังไม่ได้ตั้งราคา/);
});
test('priceOrder: a set price wins over a typed one', () => {
  const products = { S1: { SKU: 'S1', GroupID: 'G', BottlesPerBox: 10 } };
  const ctx = { productsBySku: products, tiers: {}, layersFor: () => [null, null, [100, null, null, null, null, null]] };
  const r = P.priceOrder([{ kind: 'product', SKU: 'S1', Unit: 'box', Qty: 1, UnitPrice: 999 }], ctx);
  assert.equal(r[0].UnitPrice, 100);
  assert.ok(!r[0].PriceManual);
});
