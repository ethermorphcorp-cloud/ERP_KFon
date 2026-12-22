const test = require('node:test'); const assert = require('node:assert/strict');
const C = require('../gas/Commission.js');
const { lines, products } = require('./fixtures.js');
const rates = {'A|box':[20,22,24,26,28,30], 'B|bottle':[2.5,null,null,null,null,null]};
test('mockup order = 130', () => {
  const rows = C.compute(lines, products, rates);
  assert.deepEqual(rows, [{GroupID:'A',Unit:'box',Qty:5,PerUnit:24,Amount:120},{GroupID:'B',Unit:'bottle',Qty:4,PerUnit:2.5,Amount:10}]);
});
test('no table → no rows', () => assert.deepEqual(C.compute(lines, products, {}), []));
test('negate', () => assert.equal(C.negate([{Qty:5,Amount:120}])[0].Amount, -120));
test('commission steps on the group tiers when given', () => {
  const rows = C.compute(lines, products, rates, {A:[1, 6]});
  assert.equal(rows[0].PerUnit, 20);   // A box qty 5 < 6 → first tier
});
test('products without a Product group count on their own (key SKU:<sku>), grouped ones on the group total', () => {
  const prods = { G1: { SKU: 'G1', GroupID: 'A' }, G2: { SKU: 'G2', GroupID: 'A' }, N1: { SKU: 'N1', GroupID: '' }, N2: { SKU: 'N2' } };
  const ls = [{ kind: 'product', SKU: 'G1', Unit: 'box', Qty: 2 }, { kind: 'product', SKU: 'G2', Unit: 'box', Qty: 3 },
    { kind: 'product', SKU: 'N1', Unit: 'box', Qty: 3 }, { kind: 'product', SKU: 'N2', Unit: 'box', Qty: 1 }];
  const r = { 'A|box': [10, 20, 30], 'SKU:N1|box': [5, 6, 7], 'SKU:N2|box': [1, 2, 3] };
  const rows = C.compute(ls, prods, r);
  assert.deepEqual(rows.map(x => [x.GroupID, x.Qty, x.PerUnit]), [['A', 5, 30], ['SKU:N1', 3, 6], ['SKU:N2', 1, 1]]);
});
