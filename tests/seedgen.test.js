const test = require('node:test'); const assert = require('node:assert/strict');
const SeedGen = require('../gas/SeedGen.js');
const out = SeedGen.build({seed: 42, from: '2026-09-01', to: '2026-11-28'});
const t = out.tables;

test('deterministic', () => assert.deepEqual(SeedGen.build({seed: 42, from: '2026-09-01', to: '2026-11-28'}).tables.Sales, t.Sales));
test('another seed gives other rows', () => assert.notDeepEqual(SeedGen.build({seed: 7, from: '2026-09-01', to: '2026-11-28'}).tables.SaleLines, t.SaleLines));
test('volumes', () => {
  const by = type => t.Sales.filter(r => r.Type === type).length;
  assert.equal(by('SO'), 360); assert.equal(by('CO'), 90);
  assert.equal(t.PO.length, 18); assert.equal(t.Products.length, 24); assert.equal(t.Customers.length, 45);
  assert.equal(t.FonPrices.filter(r => r.Scope.startsWith('G:')).length, 143);
  assert.equal(t.FonPrices.filter(r => r.Scope.startsWith('A:')).length, 20);
  assert.equal(t.CoPrices.length, 48); assert.equal(t.CommissionRates.length, 8);   // + Standard of the 10 คุณฝน products; + one no-group product
  assert.equal(t.Expenses.length, 45);
  assert.equal(t.Adjustments.length, 9);
});
test('no invariant broken', () => assert.deepEqual(SeedGen.check(t), []));
test('check catches a broken lot and an unbalanced cancel', () => {
  const bad = JSON.parse(JSON.stringify(t));
  bad.Lots[0].BottlesLeft = -1;
  const cancelled = bad.Sales.find(d => d.Type === 'SO' && d.Status === 'CANCELLED' && bad.Commissions.some(c => c.DocNo === d.DocNo && c.Amount < 0));
  bad.Commissions = bad.Commissions.filter(c => !(c.DocNo === cancelled.DocNo && c.Amount < 0));
  const errs = SeedGen.check(bad);
  assert.ok(errs.some(e => /BottlesLeft/.test(e)), errs.join('\n'));
  assert.ok(errs.some(e => e.includes(cancelled.DocNo)), errs.join('\n'));
});
test('no future dates', () => {
  for (const name of ['Sales', 'Payments', 'Expenses', 'StockMoves', 'Commissions', 'Adjustments', 'PO'])
    for (const r of t[name]) assert.ok(String(r.Date).slice(0, 10) <= '2026-11-28', name + ' ' + r.Date);
  for (const l of t.SaleLines) {
    assert.ok(!l.DeliveredAt || l.DeliveredAt.slice(0, 10) <= '2026-11-28', 'DeliveredAt ' + l.DeliveredAt);
    assert.ok(!l.ReturnedAt || l.ReturnedAt.slice(0, 10) <= '2026-11-28', 'ReturnedAt ' + l.ReturnedAt);
  }
});
test('running numbers match the last document of each month', () => {
  assert.equal(out.seq.SO202611, Math.max(...t.Sales.filter(d => d.Type === 'SO' && d.DocNo.includes('-202611-')).map(d => Number(d.DocNo.slice(-4)))));
  assert.equal(out.seq.PAY, t.Payments.length);
  assert.equal(out.seq.MOVE, t.StockMoves.length);
});
test('every row has exactly the schema columns', () => {
  const SCHEMA = require('../gas/Schema.js');
  for (const name of Object.keys(t)) {
    assert.ok(SCHEMA[name], 'unknown table ' + name);
    for (const r of t[name]) assert.deepEqual(Object.keys(r).sort(), SCHEMA[name].slice().sort(), name);
  }
});

/* ---- the newer shapes: sub-warehouses, products without a group, shipping, layered prices ---- */
test('sample data has products without a Product group, and they sell', () => {
  const none = t.Products.filter(p => !p.GroupID);
  assert.ok(none.some(p => p.StockOwner === 'CO') && none.some(p => p.StockOwner === 'FON'), 'one per stock owner');
  for (const p of none) assert.ok(t.SaleLines.some(l => l.SKU === p.SKU), p.SKU + ' is sold');
  assert.ok(t.CommissionRates.some(r => r.GroupID === 'SKU:' + none.find(p => p.StockOwner === 'FON').SKU), 'own commission rate');
});
test('sample data uses sub-warehouses: transfers, stock left in more than one, bills from them', () => {
  assert.equal(t.Warehouses.length, 5);
  assert.ok(t.Transfers.length >= 5, 'transfers ' + t.Transfers.length);
  const whs = new Set(t.Lots.filter(l => l.Entity === 'FON' && l.BottlesLeft > 0).map(l => l.WhID || 'WH-01'));
  assert.ok(whs.size >= 3, 'warehouses holding stock: ' + [...whs]);
  assert.ok(t.SaleLines.filter(l => l.WhID && l.WhID !== 'WH-01').length >= 20, 'lines from sub-warehouses');
  assert.ok(t.SaleLines.every(l => !l.WhID || l.Source === 'FON'), 'only คุณฝน lines carry a warehouse');
});
test('sample data has the shipping list, shipping lines (one free) and Sale shipping fees', () => {
  assert.ok(t.ShippingRates.length >= 6);
  const names = new Set(t.ShippingRates.map(r => r.Name));
  const ship = t.SaleLines.filter(l => l.Kind === 'other' && names.has(l.Description));
  assert.ok(ship.length >= 10, 'shipping lines ' + ship.length);
  assert.ok(ship.some(l => Number(l.UnitPrice) === 0), 'a free-shipping line');
  assert.ok(t.Sales.filter(d => Number(d.ShippingFee) > 0).length >= 20, 'bills with a Sale shipping fee');
});
test('sample prices cover every step: warehouse, customer type, and a Standard for คุณฝน products', () => {
  assert.ok(t.FonPrices.some(r => r.Scope.startsWith('W:')));
  assert.ok(t.FonPrices.some(r => r.Scope.startsWith('C:')));
  const fon = t.Products.filter(p => p.StockOwner === 'FON').map(p => p.SKU);
  assert.ok(fon.every(s => t.CoPrices.some(r => r.SKU === s && r.R1 !== '')), 'Standard for every คุณฝน product');
});
