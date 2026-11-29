const test = require('node:test'); const assert = require('node:assert/strict');
const Perm = require('../gas/Perm.js');
const sup = {role:'super'}, co = {role:'company'}, st = {role:'staff', companyAccess:false}, stCo = {role:'staff', companyAccess:true};
test('canSee', () => {
  assert.ok(Perm.canSee(sup,'CO') && Perm.canSee(sup,'FON'));
  assert.ok(Perm.canSee(co,'CO') && !Perm.canSee(co,'FON'));
  assert.ok(Perm.canSee(st,'FON') && !Perm.canSee(st,'CO') && Perm.canSee(stCo,'CO'));
});
test('seesCost', () => { assert.ok(!Perm.seesCost(stCo,'CO')); assert.ok(Perm.seesCost(co,'CO') && !Perm.seesCost(co,'FON')); });
test('stripCost removes nested cost keys for staff only', () => {
  const doc = {Total:10000, CostTotal:7000, lines:[{SKU:'BX-001', UnitPrice:1650, UnitCost:1400, alloc:[{CostPerBottle:125}]}]};
  assert.deepEqual(Perm.stripCost(doc, st), {Total:10000, lines:[{SKU:'BX-001', UnitPrice:1650, alloc:[{}]}]});
  assert.equal(Perm.stripCost(doc, sup).CostTotal, 7000);
});
