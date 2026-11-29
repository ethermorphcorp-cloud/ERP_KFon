// Pure: document and lot numbers. Months follow Bangkok time (UTC+7, no DST).
var DocNo = (function () {
  function pad_(n, w) { var s = String(n); while (s.length < w) s = '0' + s; return s; }
  function format(prefix, ym, seq) { return prefix + '-' + ym + '-' + pad_(seq, 4); }
  function lot(ym, seq) { return 'LOT-' + ym + '-' + pad_(seq, 3); }
  function ymBangkok(date) {
    var d = new Date(date.getTime() + 7 * 3600000);
    return d.getUTCFullYear() + pad_(d.getUTCMonth() + 1, 2);
  }
  return { format: format, lot: lot, ymBangkok: ymBangkok, pad: pad_ };
})();
if (typeof module !== 'undefined') module.exports = DocNo;
