const test = require('node:test'); const assert = require('node:assert/strict');
const CT = require('../gas/CustTypes.js');

test('parse: blank setting gives the built-in four; a saved list keeps its order', () => {
  assert.deepEqual(CT.parse(''), ['ปลีก', 'ตัวแทน', 'Sale', 'คลินิก']);
  assert.deepEqual(CT.parse(undefined), ['ปลีก', 'ตัวแทน', 'Sale', 'คลินิก']);
  assert.deepEqual(CT.parse('["คลินิก","ปลีก","ส่ง"]'), ['คลินิก', 'ปลีก', 'ส่ง']);
});
test('clean: trims, squeezes spaces, refuses blanks, repeats and long names', () => {
  assert.deepEqual(CT.clean(['  ปลีก ', 'ขาย  ส่ง']), ['ปลีก', 'ขาย ส่ง']);
  assert.throws(() => CT.clean([]), /อย่างน้อย 1/);
  assert.throws(() => CT.clean(['ปลีก', ' ']), /ว่าง/);
  assert.throws(() => CT.clean(['ปลีก', 'ปลีก ']), /ซ้ำ/);
  assert.throws(() => CT.clean(['x'.repeat(31)]), /30/);
});
test('plan: works out renames and removals from the old list, the new list and the rename map', () => {
  const p = CT.plan(['ปลีก', 'ตัวแทน', 'Sale', 'คลินิก'], ['ปลีก', 'ตัวแทนใหญ่', 'คลินิก', 'ส่ง'], { 'ตัวแทน': 'ตัวแทนใหญ่' });
  assert.deepEqual(p.renames, { 'ตัวแทน': 'ตัวแทนใหญ่' });
  assert.deepEqual(p.removed, ['Sale']);
  assert.deepEqual(p.added, ['ส่ง']);
  // a rename to a name that is not in the new list is ignored, and so is one from a name that never existed
  assert.deepEqual(CT.plan(['ปลีก'], ['ปลีก'], { 'ปลีก': 'ส่ง', 'ไม่มี': 'ปลีก' }).renames, {});
});
