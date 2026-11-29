const test = require('node:test'); const assert = require('node:assert/strict');
const P = require('../gas/Pricing.js');
const { products, agentRows, groupRows, lines } = require('./fixtures.js');
test('mergeRow per cell', () => assert.deepEqual(P.mergeRow([1800,null,1650,null,null,null], [1900,1800,1700,1650,1600,1550]), [1800,1800,1650,1650,1600,1550]));
test('tierQty sums group+unit', () => assert.deepEqual(P.tierQty(lines, products), {'A|box':5, 'B|bottle':4}));
test('pickTier falls back to lower filled tier', () => { assert.equal(P.pickTier([450,420,null,null,null,null], 12), 420); assert.equal(P.pickTier([null,420,null,null,null,null], 2), null); });
test('mockup order prices', () => {
  const out = P.priceOrder(lines, {productsBySku:products, agentRows, groupRows});
  assert.deepEqual(out.map(l => l.UnitPrice), [1650, 1590, 420, 300]);
  assert.deepEqual(out.map(l => l.Amount), [4950, 3180, 1680, 300]);
});
test('missing price is refused', () => assert.throws(() => P.priceOrder([{kind:'product', SKU:'BY-203', Unit:'box', Qty:1}], {productsBySku:products, agentRows, groupRows}), /ยังไม่ได้ตั้งราคา: BY-203 \(กล่อง\)/));
test('input lines are not mutated', () => { P.priceOrder(lines, {productsBySku:products, agentRows, groupRows}); assert.equal(lines[0].UnitPrice, undefined); });
test('a 0 agent cell falls back to the group (never a ฿0 price)', () => assert.deepEqual(P.mergeRow([0,null,null,null,null,null], [1900,null,null,null,null,null]), [1900,null,null,null,null,null]));
test('a 0 or negative price is refused like a missing one', () => assert.throws(() => P.priceOrder([{kind:'product', SKU:'BY-203', Unit:'box', Qty:1}], {productsBySku:products, agentRows:{}, groupRows:{'BY-203|box':[0,null,null,null,null,null]}}), /ยังไม่ได้ตั้งราคา: BY-203/));
