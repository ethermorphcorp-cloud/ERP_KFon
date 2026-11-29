const test = require('node:test'); const assert = require('node:assert/strict');
const F = require('../gas/Fifo.js');
const lots = [
  {LotID:'LOT-2611-007', ReceivedDate:'2026-11-24', BottlesLeft:240, CostPerBottle:140},
  {LotID:'LOT-2611-003', ReceivedDate:'2026-11-12', BottlesLeft:99,  CostPerBottle:125}];
test('oldest first', () => assert.deepEqual(F.allocate(lots, 24).allocations, [{LotID:'LOT-2611-003', Bottles:24, CostPerBottle:125}]));
test('spans lots', () => {
  const r = F.allocate(lots, 110);
  assert.deepEqual(r.allocations.map(a => [a.LotID, a.Bottles]), [['LOT-2611-003',99],['LOT-2611-007',11]]);
  assert.equal(F.cost(r.allocations), 99*125 + 11*140);
  assert.equal(lots[1].BottlesLeft, 99); // input untouched
});
test('over-allocation refused', () => assert.throws(() => F.allocate(lots, 340), /สต๊อกไม่พอ/));
test('zero or negative refused', () => { assert.throws(() => F.allocate(lots, 0), /สต๊อกไม่พอ/); assert.throws(() => F.allocate(lots, -1), /สต๊อกไม่พอ/); });
test('release restores a lot that hit 0', () => {
  const r = F.allocate(lots, 110);
  assert.equal(r.lots.find(l => l.LotID === 'LOT-2611-003').BottlesLeft, 0);
  const back = Object.fromEntries(F.release(r.lots, r.allocations).map(l => [l.LotID, l.BottlesLeft]));
  assert.deepEqual(back, {'LOT-2611-003':99, 'LOT-2611-007':240});
});
test('release unknown lot throws', () => assert.throws(() => F.release(lots, [{LotID:'LOT-X', Bottles:1}]), /ไม่พบล็อต LOT-X/));
test('same date breaks tie by LotID', () => {
  const l2 = [{LotID:'LOT-2611-009', ReceivedDate:'2026-11-12', BottlesLeft:5, CostPerBottle:1},{LotID:'LOT-2611-002', ReceivedDate:'2026-11-12', BottlesLeft:5, CostPerBottle:2}];
  assert.equal(F.allocate(l2, 1).allocations[0].LotID, 'LOT-2611-002');
});
