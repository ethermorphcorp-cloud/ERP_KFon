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
test('receive: no list means every line as ordered', () => assert.deepEqual(O.receiveQty([{LineNo:1, Qty:5}, {LineNo:2, Qty:2}]), {1:5, 2:2}));
test('receive: actual quantities per line, missing lines default to ordered', () => assert.deepEqual(O.receiveQty([{LineNo:1, Qty:5}, {LineNo:2, Qty:2}], [{LineNo:1, Qty:3}]), {1:3, 2:2}));
test('receive: zero skips a line but not every line', () => {
  assert.deepEqual(O.receiveQty([{LineNo:1, Qty:5}, {LineNo:2, Qty:2}], [{LineNo:2, Qty:0}]), {1:5, 2:0});
  assert.throws(() => O.receiveQty([{LineNo:1, Qty:5}], [{LineNo:1, Qty:0}]), /อย่างน้อย/);
});
test('receive: whole, non-negative numbers on known lines only', () => {
  assert.throws(() => O.receiveQty([{LineNo:1, Qty:5}], [{LineNo:1, Qty:1.5}]), /จำนวนเต็ม/);
  assert.throws(() => O.receiveQty([{LineNo:1, Qty:5}], [{LineNo:1, Qty:-1}]), /จำนวนเต็ม/);
  assert.throws(() => O.receiveQty([{LineNo:1, Qty:5}], [{LineNo:9, Qty:1}]), /แถว/);
});
test('receive: the PO total follows what actually arrived', () => {
  assert.equal(O.receivedTotal([{LineNo:1, Qty:10, UnitCost:1250.5, QtyRecv:8}, {LineNo:2, Qty:3, UnitCost:100, QtyRecv:0}, {LineNo:3, Qty:2, UnitCost:10}]), 10024);
});
test('shipping fee: blank is 0, money is rounded, negative or text is refused', () => {
  assert.equal(O.shippingFee(''), 0); assert.equal(O.shippingFee(undefined), 0); assert.equal(O.shippingFee('1,210.456'), 1210.46); assert.equal(O.shippingFee(210), 210);
  assert.throws(() => O.shippingFee(-1), /ค่าจัดส่ง/); assert.throws(() => O.shippingFee('abc'), /ค่าจัดส่ง/);
});
test('a shipping line may be free (price 0); other custom lines still need a price', () => {
  O.validateLines([{ kind: 'other', ship: true, Description: 'จัดส่งฟรี', Qty: 1, UnitPrice: 0, UnitCost: 0 }]);
  assert.throws(() => O.validateLines([{ kind: 'other', Description: 'x', Qty: 1, UnitPrice: 0, UnitCost: 0 }]), /รายการอื่นๆ/);
});
