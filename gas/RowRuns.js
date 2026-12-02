// Pure: groups sheet rows into runs of consecutive row numbers, so each run is one Sheets call instead of one per row.
var RowRuns = (function () {
  /** Objects with `_row` → [{start, rows}] in ascending row order. The same row given twice: the later object wins. */
  function contiguous(rows) {
    var by = {}, out = [];
    rows.forEach(function (r) { by[r._row] = r; });
    Object.keys(by).map(Number).sort(function (a, b) { return a - b; }).forEach(function (n) {
      var last = out[out.length - 1];
      if (last && last.start + last.rows.length === n) last.rows.push(by[n]);
      else out.push({ start: n, rows: [by[n]] });
    });
    return out;
  }

  /** Row numbers → [{start, count}] from the bottom up, so deleting the runs in order never shifts a run still to come. */
  function deleteRuns(nums) {
    var seen = {}, out = [];
    nums.map(Number).filter(function (n) { return seen[n] ? false : (seen[n] = true); }).sort(function (a, b) { return a - b; }).forEach(function (n) {
      var last = out[out.length - 1];
      if (last && last.start + last.count === n) last.count++;
      else out.push({ start: n, count: 1 });
    });
    return out.reverse();
  }

  return { contiguous: contiguous, deleteRuns: deleteRuns };
})();
if (typeof module !== 'undefined') module.exports = RowRuns;
