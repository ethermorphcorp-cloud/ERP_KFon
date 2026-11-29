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
