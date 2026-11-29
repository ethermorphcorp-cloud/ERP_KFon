const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../gas/ReportCalc.js');

const sales = [{DocNo:'SO-1',Date:'2026-11-03',Total:10000,CostTotal:7000,Status:'OPEN'},{DocNo:'SO-2',Date:'2026-10-10',Total:5000,CostTotal:4000,Status:'CANCELLED'},{DocNo:'SO-3',Date:'2026-09-01',Total:2000,CostTotal:1500,Status:'OPEN'}];
test('profit ignores cancelled', () => assert.deepEqual(R.profit(sales, [{Amount:500}]), {Sales:12000, Cost:8500, Expenses:500, Profit:3000}));
test('monthSeries fills gaps', () => assert.deepEqual(R.monthSeries(sales, '202611', 3), [{ym:'202609',value:2000},{ym:'202610',value:0},{ym:'202611',value:10000}]));
test('monthSeries crosses a year', () => assert.deepEqual(R.monthSeries([], '202601', 2).map(m => m.ym), ['202512', '202601']));
test('ALL view drops CS', () => assert.equal(R.activeDocs([{Type:'SO',Status:'OPEN'},{Type:'CS',Status:'OPEN'}], {excludeCS:true}).length, 1));
test('top products', () => assert.deepEqual(R.topProducts([{DocStatus:'OPEN',Kind:'product',SKU:'A',Amount:100},{DocStatus:'OPEN',Kind:'product',SKU:'B',Amount:300},{DocStatus:'OPEN',Kind:'product',SKU:'A',Amount:250},{DocStatus:'CANCELLED',Kind:'product',SKU:'B',Amount:999},{DocStatus:'OPEN',Kind:'other',Amount:500}], 2).map(r => [r.SKU, r.Amount]), [['A',350],['B',300]]));
test('csv quoting', () => assert.equal(R.toCsv([{a:'x,y', b:'say "hi"'}], ['a','b']), '﻿a,b\n"x,y","say ""hi"""\n'));
test('daySeries covers every day', () => {
  const d = R.daySeries(sales, '202611');
  assert.equal(d.length, 30);
  assert.deepEqual(d[2], { day: 3, revenue: 10000, cost: 7000, profit: 3000 });
});
test('sumBy sorts descending', () => assert.deepEqual(R.sumBy([{k:'a',v:1},{k:'b',v:5},{k:'a',v:2}], r => r.k, r => r.v), [{key:'b',value:5},{key:'a',value:3}]));
