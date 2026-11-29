// Pure: role rules. Roles: super, company, staff. Entities: CO, FON.
var Perm = (function () {
  var COST_KEYS = ['StdCost','KFon','OtherCost','UnitCost','CostTotal','CostPerBottle','AllocJSON','Cost','Value','Profit','profit','stockValue'];
  function canSee(s, entity) {
    if (!s) return false;
    if (s.role === 'super') return true;
    if (s.role === 'company') return entity === 'CO';
    if (s.role === 'staff') return entity === 'FON' || (entity === 'CO' && !!s.companyAccess);
    return false;
  }
  function seesCost(s, entity) {
    if (!s) return false;
    if (s.role === 'super') return true;
    if (s.role === 'company') return entity === 'CO';
    return false;
  }
  function canEditPrices(s, entity) { return seesCost(s, entity); }
  function strip_(v) {
    if (Array.isArray(v)) return v.map(strip_);
    if (v && typeof v === 'object' && !(v instanceof Date)) {
      var out = {};
      for (var k in v) if (Object.prototype.hasOwnProperty.call(v, k) && COST_KEYS.indexOf(k) < 0) out[k] = strip_(v[k]);
      return out;
    }
    return v;
  }
  function stripCost(data, s) { return s && s.role === 'staff' ? strip_(data) : data; }
  function assert(cond, msg) { if (!cond) throw new Error('PERM: ' + msg); }
  return { COST_KEYS: COST_KEYS, canSee: canSee, seesCost: seesCost, canEditPrices: canEditPrices, stripCost: stripCost, assert: assert };
})();
if (typeof module !== 'undefined') module.exports = Perm;
