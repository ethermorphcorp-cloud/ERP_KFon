// Pure: box/bottle conversion. Stock is always stored in bottles.
var Units = (function () {
  function ratio_(bottlesPerBox) {
    var r = Number(bottlesPerBox);
    if (!(r >= 1) || Math.floor(r) !== r) throw new Error('จำนวนขวดต่อกล่องไม่ถูกต้อง');
    return r;
  }
  function toBottles(qty, unit, bottlesPerBox) {
    var q = Number(qty);
    if (unit === 'bottle') return q;
    if (unit === 'box') return q * ratio_(bottlesPerBox);
    throw new Error('หน่วยไม่ถูกต้อง: ' + unit);
  }
  function split(bottles, bottlesPerBox) {
    var r = ratio_(bottlesPerBox), b = Number(bottles) || 0;
    var sign = b < 0 ? -1 : 1, a = Math.abs(b);
    return { boxes: sign * Math.floor(a / r), bottles: sign * (a % r) };
  }
  /** A product's unit name: BigUnit for 'box' (หน่วยใหญ่), SmallUnit for 'bottle' (หน่วยย่อย); blank = กล่อง / ขวด. */
  function name(p, unit) {
    var n = unit === 'box' ? p && p.BigUnit : p && p.SmallUnit;
    return String(n || '').trim() || (unit === 'box' ? 'กล่อง' : 'ขวด');
  }
  /** One unit only: 1 หน่วยย่อย per หน่วยใหญ่ — counted and sold in the หน่วยใหญ่. */
  function isOne(p) { return Number(p && p.BottlesPerBox) === 1; }
  /** '2 กล่อง 3 ขวด' in the product's own unit names (p optional). */
  function format(bottles, bottlesPerBox, p) {
    var s = split(bottles, bottlesPerBox), parts = [];
    if (s.boxes) parts.push(s.boxes + ' ' + name(p, 'box'));
    if (s.bottles || !s.boxes) parts.push(s.bottles + ' ' + name(p, Number(bottlesPerBox) === 1 ? 'box' : 'bottle'));
    return parts.join(' ');
  }
  return { toBottles: toBottles, split: split, format: format, name: name, isOne: isOne };
})();
if (typeof module !== 'undefined') module.exports = Units;
