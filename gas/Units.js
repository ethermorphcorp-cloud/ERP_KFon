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
  function format(bottles, bottlesPerBox) {
    var s = split(bottles, bottlesPerBox), parts = [];
    if (s.boxes) parts.push(s.boxes + ' กล่อง');
    if (s.bottles || !s.boxes) parts.push(s.bottles + ' ขวด');
    return parts.join(' ');
  }
  return { toBottles: toBottles, split: split, format: format };
})();
if (typeof module !== 'undefined') module.exports = Units;
