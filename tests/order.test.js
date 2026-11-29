const test = require('node:test');
const assert = require('node:assert/strict');
const O = require('../gas/Order.js');

test('mockup totals', () => assert.deepEqual(O.totals([{Amount:4950},{Amount:3180},{Amount:1680},{Amount:300}], 110),
  {Subtotal:10110, Discount:110, Total:10000, Vat:654.21, BeforeVat:9345.79}));
test('bad discount', () => assert.throws(() => O.totals([{Amount:100}], 101), /ส่วนลด/));
test('negative discount', () => assert.throws(() => O.totals([{Amount:100}], -1), /ส่วนลด/));
test('other line needs price and cost', () => assert.throws(() => O.validateLines([{kind:'other', Description:'x', Qty:1, UnitPrice:300}]), /รายการอื่นๆ/));
test('clinic borrow needs clinic', () => assert.throws(() => O.validateLines([{kind:'product', SKU:'BX-001', Unit:'box', Qty:1, ClinicBorrow:true}])));
test('product line needs qty', () => assert.throws(() => O.validateLines([{kind:'product', SKU:'BX-001', Unit:'box', Qty:0}])));
test('valid lines pass', () => O.validateLines([{kind:'product', SKU:'BX-001', Unit:'box', Qty:1}, {kind:'other', Description:'x', Qty:1, UnitPrice:300, UnitCost:0}]));
test('pay status', () => { assert.equal(O.payStatus(10000, 0), 'UNPAID'); assert.equal(O.payStatus(10000, 4000), 'PARTIAL'); assert.equal(O.payStatus(10000, 10000), 'PAID'); });
test('other pay method needs a note', () => { assert.throws(() => O.validatePay({PayMethod:'OTHER'}), /ระบุวิธีชำระ/); assert.throws(() => O.validatePay({PayMethod:'CREDIT', Paid:true})); assert.throws(() => O.validatePay({PayMethod:'BITCOIN'})); O.validatePay({PayMethod:'TRANSFER', Paid:true}); });
test('product quantity must be a whole number', () => assert.throws(() => O.validateLines([{kind:'product', SKU:'BX-001', Unit:'bottle', Qty:1.5}]), /จำนวนเต็ม/));
