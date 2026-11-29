const test = require('node:test'); const assert = require('node:assert/strict');
const G = require('../gas/LoginGuard.js'); const t0 = Date.parse('2026-11-29T03:00:00Z');
test('locks after 5 failures for 15 min', () => {
  let st = {FailCount:0, LockedUntil:0};
  for (let i = 0; i < 4; i++) st = G.next(st, false, t0);
  assert.equal(st.left, 1); assert.equal(st.locked, false);
  st = G.next(st, false, t0); assert.equal(st.locked, true); assert.equal(st.LockedUntil, t0 + 15*60000);
  assert.equal(G.next(st, true, t0 + 60000).locked, true);           // right password during the lock
  assert.deepEqual(G.next(st, true, t0 + 16*60000), {FailCount:0, LockedUntil:0, locked:false, left:5});
});
