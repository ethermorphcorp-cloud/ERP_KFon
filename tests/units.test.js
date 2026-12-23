const test = require('node:test'); const assert = require('node:assert/strict');
const Units = require('../gas/Units.js');
test('toBottles', () => { assert.equal(Units.toBottles(3,'box',8), 24); assert.equal(Units.toBottles(4,'bottle',8), 4); });
test('split/format', () => {
  assert.deepEqual(Units.split(99,8), {boxes:12, bottles:3});
  assert.equal(Units.format(99,8), '12 กล่อง 3 ขวด');
  assert.equal(Units.format(40,8), '5 กล่อง');
  assert.equal(Units.format(3,8), '3 ขวด');
  assert.equal(Units.format(0,8), '0 ขวด');
});
test('rejects bad unit', () => assert.throws(() => Units.toBottles(1,'pack',8)));

test('each product can name its own units; blank names fall back to กล่อง / ขวด', () => {
  const p = { BigUnit: 'แพ็ค', SmallUnit: 'ซอง', BottlesPerBox: 10 };
  assert.equal(Units.name(p, 'box'), 'แพ็ค');
  assert.equal(Units.name(p, 'bottle'), 'ซอง');
  assert.equal(Units.name({}, 'box'), 'กล่อง');
  assert.equal(Units.name(null, 'bottle'), 'ขวด');
  assert.equal(Units.format(23, 10, p), '2 แพ็ค 3 ซอง');
  assert.equal(Units.format(3, 10, p), '3 ซอง');
  assert.equal(Units.format(23, 10), '2 กล่อง 3 ขวด');
});
test('a one-unit product (1 per big unit) is counted in its one unit', () => {
  const one = { BigUnit: 'หลอด', SmallUnit: 'หลอด', BottlesPerBox: 1 };
  assert.equal(Units.isOne(one), true);
  assert.equal(Units.isOne({ BottlesPerBox: 6 }), false);
  assert.equal(Units.format(7, 1, one), '7 หลอด');
});
