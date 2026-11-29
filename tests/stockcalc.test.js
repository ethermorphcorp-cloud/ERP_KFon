const test = require('node:test'); const assert = require('node:assert/strict');
const S = require('../gas/StockCalc.js');
const lots = [
  {LotID:'LOT-2611-007', SKU:'BX-001', ReceivedDate:'2026-11-24', BottlesLeft:240, CostPerBottle:140},
  {LotID:'LOT-2611-003', SKU:'BX-001', ReceivedDate:'2026-11-12', BottlesLeft:99,  CostPerBottle:125}];
test('summary row', () => {
  const rows = S.summary(lots, [{SKU:'BX-001', Bottles:24}], {'BX-001':{BottlesPerBox:8}});
  const r = rows.find(x => x.SKU === 'BX-001');
  assert.equal(r.Available, 339); assert.equal(r.Reserved, 24); assert.equal(r.OnHand, 363);
  assert.equal(r.Value, 99*125 + 240*140); assert.equal(r.Display, '42 กล่อง 3 ขวด');
});
