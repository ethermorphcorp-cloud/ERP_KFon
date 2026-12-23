// Pure: document and lot numbers. Months follow Bangkok time (UTC+7, no DST).
var DocNo = (function () {
  function pad_(n, w) { var s = String(n); while (s.length < w) s = '0' + s; return s; }
  function format(prefix, ym, seq) { return prefix + '-' + ym + '-' + pad_(seq, 4); }
  function lot(ym, seq) { return 'LOT-' + ym + '-' + pad_(seq, 3); }
  function ymBangkok(date) {
    var d = new Date(date.getTime() + 7 * 3600000);
    return d.getUTCFullYear() + pad_(d.getUTCMonth() + 1, 2);
  }
  /** Next product SKU: the newest SKU (last in the list) that ends in a number sets the prefix and width; the number is one past
   *  the highest with that prefix. None yet: SKU-0001. */
  function nextSku(skus) {
    var parsed = (skus || []).map(function (s) { return String(s).match(/^(.*?)(\d+)$/); }).filter(Boolean);
    if (!parsed.length) return 'SKU-0001';
    var last = parsed[parsed.length - 1], pre = last[1], max = 0;
    parsed.forEach(function (m) { if (m[1] === pre) max = Math.max(max, Number(m[2])); });
    return pre + pad_(max + 1, last[2].length);
  }
  return { format: format, lot: lot, ymBangkok: ymBangkok, pad: pad_, nextSku: nextSku };
})();
if (typeof module !== 'undefined') module.exports = DocNo;
