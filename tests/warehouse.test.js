const test = require('node:test'); const assert = require('node:assert/strict');
const W = require('../gas/Warehouse.js');

test('a lot or line without a warehouse belongs to the main one (WH-01)', () => {
  assert.equal(W.DEFAULT, 'WH-01');
  assert.equal(W.of({ WhID: '' }), 'WH-01');
  assert.equal(W.of({}), 'WH-01');
  assert.equal(W.of({ WhID: 'WH-03' }), 'WH-03');
});

test('inWh keeps only the lots of one warehouse', () => {
  const lots = [{ LotID: 'a', WhID: '' }, { LotID: 'b', WhID: 'WH-02' }, { LotID: 'c', WhID: 'WH-01' }];
  assert.deepEqual(lots.filter(W.inWh('WH-01')).map(l => l.LotID), ['a', 'c']);
  assert.deepEqual(lots.filter(W.inWh('WH-02')).map(l => l.LotID), ['b']);
});

test('transfer takes oldest-first from the source lots and makes new lots in the target with the same cost, date and expiry', () => {
  const lots = [
    { LotID: 'L2', Entity: 'FON', SKU: 'S', ReceivedDate: '2026-11-02', BottlesIn: 10, BottlesLeft: 4, CostPerBottle: 12, Expiry: '2027-05', WhID: '' },
    { LotID: 'L1', Entity: 'FON', SKU: 'S', ReceivedDate: '2026-11-01', BottlesIn: 5, BottlesLeft: 3, CostPerBottle: 10, Expiry: '2027-01', WhID: '' }];
  const r = W.transfer(lots, 5, 'WH-02', ['N1', 'N2'], 'TRF-1');
  assert.deepEqual(r.lots.map(l => [l.LotID, l.BottlesLeft]), [['L2', 2], ['L1', 0]]);
  assert.deepEqual(r.created, [
    { LotID: 'N1', Entity: 'FON', SKU: 'S', ReceivedDate: '2026-11-01', SourceDoc: 'TRF-1', BottlesIn: 3, BottlesLeft: 3, CostPerBottle: 10, Expiry: '2027-01', WhID: 'WH-02' },
    { LotID: 'N2', Entity: 'FON', SKU: 'S', ReceivedDate: '2026-11-02', SourceDoc: 'TRF-1', BottlesIn: 2, BottlesLeft: 2, CostPerBottle: 12, Expiry: '2027-05', WhID: 'WH-02' }]);
  assert.equal(lots[0].BottlesLeft, 4);   // input untouched
});

test('transfer refuses more than the source holds', () => {
  assert.throws(() => W.transfer([{ LotID: 'a', ReceivedDate: '2026-01-01', BottlesLeft: 2 }], 3, 'WH-02', ['n'], 'T'), /สต๊อกไม่พอ/);
});
