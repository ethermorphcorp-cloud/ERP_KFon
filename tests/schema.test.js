const test = require('node:test'); const assert = require('node:assert/strict');
const SCHEMA = require('../gas/Schema.js');
test('every sheet has unique, non-empty headers', () => {
  for (const [name, h] of Object.entries(SCHEMA)) { assert.ok(h.length, name); assert.equal(new Set(h).size, h.length, name); }
});
test('price tables carry all six tiers', () => {
  for (const t of ['FonPrices','CommissionRates']) for (const c of ['T1','T3','T5','T10','T15','T20']) assert.ok(SCHEMA[t].includes(c));
  for (const c of ['R1','R3','R5','R10','R15','R20']) assert.ok(SCHEMA.CoPrices.includes(c));
});
test('price tables have ten tier slots and PriceTiers holds the tiers per group', () => {
  for (const t of ['FonPrices','CommissionRates']) for (const c of ['T_7','T_8','T_9','T_10']) assert.ok(SCHEMA[t].includes(c), t + ' ' + c);
  for (const c of ['R_7','R_8','R_9','R_10']) assert.ok(SCHEMA.CoPrices.includes(c));
  assert.deepEqual(SCHEMA.PriceTiers, ['GroupID','Mins','Unit']);
});
