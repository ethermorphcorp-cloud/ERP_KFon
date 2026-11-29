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
