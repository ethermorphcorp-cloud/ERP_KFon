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
test('status uses the product minimum when set', () => {
  assert.equal(S.status({ OnHand: 0, Available: 0 }, 8, 20), 'OUT');
  assert.equal(S.status({ OnHand: 30, Available: 20 }, 8, 20), 'LOW');   // at the minimum
  assert.equal(S.status({ OnHand: 30, Available: 21 }, 8, 20), 'OK');
  assert.equal(S.status({ OnHand: 30, Available: 30 }, 8, null), 'LOW'); // no minimum → old rule (< 5 boxes)
  assert.equal(S.status({ OnHand: 40, Available: 40 }, 8, 0), 'OK');
});
test('movement: opening balance, end-of-day balance and net change per day', () => {
  const moves = [
    {SKU:'A', Date:'2026-11-01 09:00:00', Bottles:24},
    {SKU:'A', Date:'2026-11-03 10:00:00', Bottles:-5},
    {SKU:'A', Date:'2026-11-03 15:00:00', Bottles:-1},
    {SKU:'A', Date:'2026-11-04 08:00:00', Bottles:2},
    {SKU:'A', Date:'2026-11-06 08:00:00', Bottles:-3},
    {SKU:'B', Date:'2026-11-04 08:00:00', Bottles:6},
  ];
  const r = S.movement(moves, '2026-11-03', '2026-11-05');
  assert.deepEqual(r.days, ['2026-11-03', '2026-11-04', '2026-11-05']);
  assert.deepEqual(r.bySku.A, { open: 24, remaining: [18, 20, 20], change: [-6, 2, 0], moves: [2, 1, 0], close: 20 });
  assert.deepEqual(r.bySku.B, { open: 0, remaining: [0, 6, 6], change: [0, 6, 0], moves: [0, 1, 0], close: 6 });
});
test('movement: a range longer than 62 days is refused', () => assert.throws(() => S.movement([], '2026-01-01', '2026-03-31'), /62/));
test('movement: from after to is refused', () => assert.throws(() => S.movement([], '2026-11-05', '2026-11-01'), /วันที่/));
test('movement: a move counts on its business day when one is given', () => {
  const r = S.movement([{SKU:'A', Date:'2026-11-05 09:00:00', Day:'2026-11-03', Bottles:10}], '2026-11-03', '2026-11-05');
  assert.deepEqual(r.bySku.A.change, [10, 0, 0]);
});
test('adjustLines turns each line into bottles from its own unit', () => {
  const prods = { A: { SKU: 'A', BottlesPerBox: 10 }, B: { SKU: 'B', BottlesPerBox: 1 } };
  assert.deepEqual(S.adjustLines([{ SKU: 'A', Unit: 'box', Qty: 3 }, { SKU: 'A2', Unit: 'bottle', Qty: 1 }].slice(0, 1).concat([{ SKU: 'B', Unit: 'box', Qty: 0 }]), prods, 'COUNT').map(l => [l.SKU, l.Bottles]), [['A', 30], ['B', 0]]);
  assert.deepEqual(S.adjustLines([{ SKU: 'A', Unit: 'bottle', Qty: -4 }], prods, 'OTHER').map(l => l.Bottles), [-4]);
});
test('adjustLines refuses empty lists, unknown products, repeats and bad quantities', () => {
  const prods = { A: { SKU: 'A', BottlesPerBox: 10 } };
  assert.throws(() => S.adjustLines([], prods, 'COUNT'), /อย่างน้อย 1/);
  assert.throws(() => S.adjustLines([{ SKU: 'X', Unit: 'box', Qty: 1 }], prods, 'COUNT'), /แถว 1: กรุณาเลือกสินค้า/);
  assert.throws(() => S.adjustLines([{ SKU: 'A', Unit: 'pack', Qty: 1 }], prods, 'COUNT'), /แถว 1: กรุณาเลือกหน่วย/);
  assert.throws(() => S.adjustLines([{ SKU: 'A', Unit: 'box', Qty: 1 }, { SKU: 'A', Unit: 'bottle', Qty: 2 }], prods, 'COUNT'), /แถว 2: .*ซ้ำ/);
  assert.throws(() => S.adjustLines([{ SKU: 'A', Unit: 'box', Qty: 0 }], prods, 'DAMAGE'), /แถว 1/);
  assert.throws(() => S.adjustLines([{ SKU: 'A', Unit: 'box', Qty: 0 }], prods, 'OTHER'), /แถว 1/);
  assert.throws(() => S.adjustLines([{ SKU: 'A', Unit: 'box', Qty: 1.5 }], prods, 'COUNT'), /แถว 1/);
  assert.throws(() => S.adjustLines([{ SKU: 'A', Unit: 'box', Qty: '' }], prods, 'COUNT'), /แถว 1/);
});
