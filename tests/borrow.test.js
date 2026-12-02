const test = require('node:test'); const assert = require('node:assert/strict');
const B = require('../gas/Borrow.js');
const S = require('../gas/StockCalc.js');

test('pending marker, estimate and allocations', () => {
  const pend = { AllocJSON: B.pendingJSON(123.456) };
  assert.equal(B.isPending(pend), true);
  assert.equal(B.estimate(pend), 123.46);
  assert.deepEqual(B.allocsOf(pend), []);
  const cut = { AllocJSON: JSON.stringify([{ LotID: 'L1', Bottles: 8 }]) };
  assert.equal(B.isPending(cut), false);
  assert.equal(B.estimate(cut), 0);
  assert.deepEqual(B.allocsOf(cut), [{ LotID: 'L1', Bottles: 8 }]);
  assert.deepEqual(B.allocsOf({ AllocJSON: '' }), []);
  assert.deepEqual(B.allocsOf({ AllocJSON: 'not json' }), []);
});

test('latest lot cost: newest received date, then lot id; empty lots count', () => {
  const lots = [
    { Entity: 'CO', SKU: 'A', LotID: 'LOT-1', ReceivedDate: '2026-11-01', CostPerBottle: 100, BottlesLeft: 50 },
    { Entity: 'CO', SKU: 'A', LotID: 'LOT-3', ReceivedDate: '2026-11-20', CostPerBottle: 120, BottlesLeft: 0 },
    { Entity: 'CO', SKU: 'A', LotID: 'LOT-2', ReceivedDate: '2026-11-20', CostPerBottle: 110, BottlesLeft: 5 },
    { Entity: 'FON', SKU: 'A', LotID: 'LOT-9', ReceivedDate: '2026-12-01', CostPerBottle: 999, BottlesLeft: 5 }];
  assert.equal(B.latestCostPerBottle(lots, 'CO', 'A'), 120);
  assert.equal(B.latestCostPerBottle(lots, 'CO', 'B'), null);
});

test('owed counts only pending, unreturned borrow lines of live bills, in bottles', () => {
  const products = { A: { BottlesPerBox: 8 } };
  const lines = [
    { DocNo: 'SO1', Kind: 'product', SKU: 'A', Unit: 'box', Qty: 2, Source: 'CO', ClinicBorrow: true, ReturnedAt: '', AllocJSON: B.pendingJSON(0) },
    { DocNo: 'SO1', Kind: 'product', SKU: 'A', Unit: 'bottle', Qty: 3, Source: 'CO', ClinicBorrow: true, ReturnedAt: '', AllocJSON: B.pendingJSON(0) },
    { DocNo: 'SO2', Kind: 'product', SKU: 'A', Unit: 'box', Qty: 1, Source: 'CO', ClinicBorrow: true, ReturnedAt: '2026-12-01', AllocJSON: '[]' },   // returned
    { DocNo: 'SO3', Kind: 'product', SKU: 'A', Unit: 'box', Qty: 1, Source: 'CO', ClinicBorrow: true, ReturnedAt: '', AllocJSON: '[{"LotID":"L","Bottles":8}]' }, // old style: cut on the bill
    { DocNo: 'SO4', Kind: 'product', SKU: 'A', Unit: 'box', Qty: 5, Source: 'CO', ClinicBorrow: true, ReturnedAt: '', AllocJSON: B.pendingJSON(0) },   // cancelled bill
    { DocNo: 'SO1', Kind: 'product', SKU: 'A', Unit: 'box', Qty: 9, Source: 'CO', ClinicBorrow: false, ReturnedAt: '', AllocJSON: '[]' }];
  assert.deepEqual(B.owed(lines, { SO1: 1, SO2: 1, SO3: 1 }, products), { 'CO|A': 19 });
});

test('stock summary: owed sits in Reserved and comes off Available', () => {
  const lots = [{ SKU: 'A', BottlesLeft: 10, CostPerBottle: 100 }];
  const r = S.summary(lots, [{ SKU: 'A', Bottles: 4 }], { A: { BottlesPerBox: 8 } }, [{ SKU: 'A', Bottles: 16 }])[0];
  assert.equal(r.Available, -6);   // 10 on the shelf, 16 promised to the clinic
  assert.equal(r.Reserved, 20);    // 4 waiting to ship + 16 owed
  assert.equal(r.OnHand, 14);      // physically here: 10 free + 4 waiting to ship
  assert.equal(r.Value, 1000);
});
