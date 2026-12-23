// Pure: the customer-type list (Settings CUSTOMER_TYPES, a JSON array). Company bills price by customer type (FonPrices scope C:<type>).
var CustTypes = (function () {
  var DEFAULT = ['ปลีก', 'ตัวแทน', 'Sale', 'คลินิก'];
  function parse(v) {
    try { var a = JSON.parse(String(v || '')); if (Array.isArray(a) && a.length) return a.map(String); } catch (e) { /* blank or broken: the built-in list */ }
    return DEFAULT.slice();
  }
  /** Tidy names; refuse an empty list, blank, repeated or over-long names. */
  function clean(list) {
    var out = (list || []).map(function (t) { return String(t === null || t === undefined ? '' : t).replace(/\s+/g, ' ').trim(); });
    if (!out.length) throw new Error('ต้องมีประเภทลูกค้าอย่างน้อย 1 ประเภท');
    out.forEach(function (t, i) {
      if (!t) throw new Error('ชื่อประเภทลูกค้าว่างไม่ได้');
      if (t.length > 30) throw new Error('ชื่อประเภทลูกค้ายาวได้ไม่เกิน 30 ตัวอักษร');
      if (out.indexOf(t) !== i) throw new Error('ชื่อประเภทลูกค้าซ้ำ: ' + t);
    });
    return out;
  }
  /** What changed: renames {old: new} (old was in the old list, new is in the new list), removed and added names. */
  function plan(oldList, newList, renames) {
    var r = {};
    Object.keys(renames || {}).forEach(function (o) {
      var n = renames[o];
      if (o !== n && oldList.indexOf(o) >= 0 && newList.indexOf(n) >= 0 && oldList.indexOf(n) < 0) r[o] = n;
    });
    var targets = Object.keys(r).map(function (o) { return r[o]; });
    return {
      renames: r,
      removed: oldList.filter(function (o) { return !r[o] && newList.indexOf(o) < 0; }),
      added: newList.filter(function (n) { return oldList.indexOf(n) < 0 && targets.indexOf(n) < 0; })
    };
  }
  return { DEFAULT: DEFAULT, parse: parse, clean: clean, plan: plan };
})();
if (typeof module !== 'undefined') module.exports = CustTypes;
