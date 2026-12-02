const test = require('node:test'); const assert = require('node:assert/strict');
const RowRuns = require('../gas/RowRuns.js');

const starts = (runs) => runs.map((r) => [r.start, r.rows.map((x) => x._row)]);

test('contiguous: one run for adjacent rows, in any input order', () => {
  assert.deepEqual(starts(RowRuns.contiguous([{ _row: 7 }, { _row: 5 }, { _row: 6 }])), [[5, [5, 6, 7]]]);
});
test('contiguous: gaps split runs', () => {
  assert.deepEqual(starts(RowRuns.contiguous([{ _row: 2 }, { _row: 3 }, { _row: 9 }, { _row: 11 }, { _row: 10 }])), [[2, [2, 3]], [9, [9, 10, 11]]]);
});
test('contiguous: a repeated row keeps the later object', () => {
  const runs = RowRuns.contiguous([{ _row: 4, v: 'a' }, { _row: 5, v: 'b' }, { _row: 4, v: 'c' }]);
  assert.deepEqual(runs.map((r) => r.rows.map((x) => x.v)), [['c', 'b']]);
});
test('contiguous: empty in, empty out', () => assert.deepEqual(RowRuns.contiguous([]), []));

test('deleteRuns: bottom-up runs, duplicates ignored', () => {
  assert.deepEqual(RowRuns.deleteRuns([3, 4, 5, 9, 4, 10, 2]), [{ start: 9, count: 2 }, { start: 2, count: 4 }]);
});
test('deleteRuns: deleting the runs in order removes exactly the asked rows', () => {
  const sheet = Array.from({ length: 12 }, (_, i) => i + 1);   // row n holds value n
  const gone = [2, 3, 7, 8, 9, 12];
  RowRuns.deleteRuns(gone).forEach((r) => sheet.splice(r.start - 1, r.count));
  assert.deepEqual(sheet, [1, 4, 5, 6, 10, 11]);
});
