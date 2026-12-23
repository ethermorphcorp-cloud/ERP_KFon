const test = require('node:test'); const assert = require('node:assert/strict');
const LF = require('../gas/LineFlex.js');

const D = '2026-12-22';
const sales = [
  { DocNo: 'SO-1', Type: 'SO', Entity: 'FON', Date: D, Status: 'OPEN', Total: 1000, CostTotal: 700, PayMethod: 'TRANSFER' },
  { DocNo: 'CS-1', Type: 'CS', Entity: 'CO', Date: D, Status: 'OPEN', Total: 300, CostTotal: 200, PayMethod: 'CREDIT', LinkedDoc: 'SO-1' },
  { DocNo: 'CO-1', Type: 'CO', Entity: 'CO', Date: D, Status: 'OPEN', Total: 500, CostTotal: 350, PayMethod: 'CASH' },
  { DocNo: 'SO-2', Type: 'SO', Entity: 'FON', Date: D, Status: 'CANCELLED', Total: 9999, CostTotal: 1, PayMethod: 'CASH' },
  { DocNo: 'SO-3', Type: 'SO', Entity: 'FON', Date: '2026-12-21', Status: 'OPEN', Total: 4444, CostTotal: 1, PayMethod: 'CASH' }];
const lines = [
  { DocNo: 'SO-1', Kind: 'product', SKU: 'A', Bottles: 12, Amount: 800 },
  { DocNo: 'SO-1', Kind: 'other', SKU: '', Bottles: 0, Amount: 200 },
  { DocNo: 'CO-1', Kind: 'product', SKU: 'B', Bottles: 2, Amount: 500 },
  { DocNo: 'CS-1', Kind: 'product', SKU: 'A', Bottles: 12, Amount: 300 },
  { DocNo: 'SO-2', Kind: 'product', SKU: 'B', Bottles: 99, Amount: 9999 }];
const products = { A: { Name: 'Alpha', BottlesPerBox: 10 }, B: { Name: 'Beta', BottlesPerBox: 1 } };
const names = { CO: 'บริษัท', FON: 'คุณฝน' };
const sum = LF.summarize({ sales, lines, products, date: D, names });

test('a day counts what customers paid: คุณฝน bills + company bills, not the company→คุณฝน transfer (CS), not cancelled bills or other days', () => {
  assert.equal(sum.total, 1500);
  assert.equal(sum.bills, 2);
  const fon = sum.ents.find(e => e.entity === 'FON'), co = sum.ents.find(e => e.entity === 'CO');
  assert.deepEqual([fon.sales, fon.bills, fon.profit], [1000, 1, 300]);
  assert.deepEqual([co.sales, co.bills, co.toFon, co.profit], [500, 1, 300, 250]);   // company profit = its own bills + what it made on the CS
});
test('gross profit for the day uses the company FIFO cost on company stock sold through คุณฝน bills', () => {
  assert.equal(sum.cost, 950);     // 700 − 300 + 200 (SO with its CS swapped) + 350
  assert.equal(sum.profit, 550);
  assert.equal(sum.profit, sum.ents.reduce((a, e) => a + e.profit, 0));
});
test('payments are grouped by method, and top products by amount from customer bills only', () => {
  assert.deepEqual(sum.pay, [{ method: 'TRANSFER', label: 'โอน', amount: 1000 }, { method: 'CASH', label: 'เงินสด', amount: 500 }]);
  assert.deepEqual(sum.top.map(t => [t.name, t.qty, t.amount]), [['Alpha', '1 กล่อง 2 ขวด', 800], ['Beta', '2 กล่อง', 500]]);
});

test('targets: active users with a LINE ID who turned the toggle on; only Super admin gets the cost figures', () => {
  const t = LF.targets([
    { Name: 'ฝน', Role: 'super', Active: true, LineID: ' Uaaa ', LineNotify: true },
    { Name: 'ต้น', Role: 'staff', Active: 'TRUE', LineID: 'Ubbb', LineNotify: 'true' },   // a sheet can hand back text
    { Name: 'ปิด', Role: 'staff', Active: true, LineID: 'Uccc', LineNotify: false },
    { Name: 'ไม่มีไอดี', Role: 'super', Active: true, LineID: '', LineNotify: true },
    { Name: 'ระงับ', Role: 'super', Active: false, LineID: 'Uddd', LineNotify: true }]);
  assert.deepEqual(t, [{ id: 'Uaaa', name: 'ฝน', cost: true }, { id: 'Ubbb', name: 'ต้น', cost: false }]);
});

const flat = o => JSON.stringify(o);
test('the Flex message is a bubble with the date, total and both sides; cost lines only in the cost version', () => {
  const full = LF.flex(sum, { title: 'ร้านคุณฝน', dateLabel: '22 ธ.ค. 2569', cost: true, url: 'https://example.test/exec' });
  assert.equal(full.type, 'flex');
  assert.equal(full.contents.type, 'bubble');
  assert.ok(full.altText.includes('1,500.00') && full.altText.length <= 400);
  const s = flat(full);
  for (const w of ['ร้านคุณฝน', '22 ธ.ค. 2569', '1,500.00', 'คุณฝน', 'บริษัท', 'Alpha', 'กำไรขั้นต้น', '550.00']) assert.ok(s.includes(w), w);
  assert.ok(s.includes('"uri":"https://example.test/exec"'));
  const lite = flat(LF.flex(sum, { title: 'ร้านคุณฝน', dateLabel: '22 ธ.ค. 2569', cost: false }));
  assert.ok(!lite.includes('กำไร') && !lite.includes('550.00') && !lite.includes('"uri"'));
});
test('a day with no sales still makes a valid message', () => {
  const empty = LF.summarize({ sales: [], lines: [], products, date: D, names });
  const m = LF.flex(empty, { title: 'x', dateLabel: 'y', cost: true });
  assert.equal(empty.total, 0);
  assert.ok(flat(m).includes('ยังไม่มียอดขาย'));
  (function walk(n) { if (n && typeof n === 'object') { if (n.type === 'text') assert.ok(String(n.text).length > 0, 'LINE rejects empty text'); Object.values(n).forEach(walk); } })(m);
});
