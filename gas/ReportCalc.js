// Pure: report and dashboard aggregations.
var ReportCalc = (function () {
  function r2(n) { return Math.round((Number(n) || 0) * 100) / 100; }
  function ymOf(date) { return String(date || '').replace(/-/g, '').slice(0, 6); }

  function activeDocs(sales, o) {
    o = o || {};
    return sales.filter(function (d) { return d.Status !== 'CANCELLED' && !(o.excludeCS && d.Type === 'CS'); });
  }

  function daySeries(sales, ym) {
    var y = Number(ym.slice(0, 4)), m = Number(ym.slice(4, 6));
    var days = new Date(Date.UTC(y, m, 0)).getUTCDate(), out = [];
    for (var i = 1; i <= days; i++) out.push({ day: i, revenue: 0, cost: 0, profit: 0 });
    activeDocs(sales).forEach(function (d) {
      if (ymOf(d.Date) !== ym) return;
      var e = out[Number(String(d.Date).slice(8, 10)) - 1];
      if (!e) return;
      e.revenue = r2(e.revenue + (d.Total || 0));
      e.cost = r2(e.cost + (d.CostTotal || 0));
      e.profit = r2(e.revenue - e.cost);
    });
    return out;
  }

  function topProducts(lines, n) {
    var by = {}, order = [];
    lines.forEach(function (l) {
      if (l.DocStatus === 'CANCELLED' || l.Kind !== 'product') return;
      if (!by[l.SKU]) { by[l.SKU] = { SKU: l.SKU, Bottles: 0, Amount: 0 }; order.push(l.SKU); }
      by[l.SKU].Bottles += Number(l.Bottles) || 0;
      by[l.SKU].Amount = r2(by[l.SKU].Amount + (Number(l.Amount) || 0));
    });
    return order.map(function (k) { return by[k]; }).sort(function (a, b) { return b.Amount - a.Amount; }).slice(0, n);
  }

  function sumBy(rows, keyFn, valFn) {
    var by = {}, order = [];
    rows.forEach(function (r) {
      var k = keyFn(r);
      if (!(k in by)) { by[k] = 0; order.push(k); }
      by[k] = r2(by[k] + (Number(valFn(r)) || 0));
    });
    return order.map(function (k) { return { key: k, value: by[k] }; }).sort(function (a, b) { return b.value - a.value; });
  }

  function profit(sales, expenses) {
    var act = activeDocs(sales);
    var s = r2(act.reduce(function (a, d) { return a + (Number(d.Total) || 0); }, 0));
    var c = r2(act.reduce(function (a, d) { return a + (Number(d.CostTotal) || 0); }, 0));
    var e = r2((expenses || []).reduce(function (a, x) { return a + (Number(x.Amount) || 0); }, 0));
    return { Sales: s, Cost: c, Expenses: e, Profit: r2(s - c - e) };
  }

  function prevYm(ym, k) {
    var y = Number(ym.slice(0, 4)), m = Number(ym.slice(4, 6)) - k;
    while (m < 1) { m += 12; y--; }
    return y + (m < 10 ? '0' : '') + m;
  }

  function monthSeries(sales, endYm, n) {
    var out = [];
    for (var i = n - 1; i >= 0; i--) out.push({ ym: prevYm(endYm, i), value: 0 });
    var idx = {};
    out.forEach(function (o, i) { idx[o.ym] = i; });
    activeDocs(sales).forEach(function (d) { var i = idx[ymOf(d.Date)]; if (i !== undefined) out[i].value = r2(out[i].value + (Number(d.Total) || 0)); });
    return out;
  }

  function toCsv(rows, headers) {
    var q = function (v) { v = v === null || v === undefined ? '' : String(v); return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    return '﻿' + headers.map(q).join(',') + '\n' + rows.map(function (r) { return headers.map(function (h) { return q(r[h]); }).join(','); }).join('\n') + (rows.length ? '\n' : '');
  }

  return { activeDocs: activeDocs, daySeries: daySeries, topProducts: topProducts, sumBy: sumBy, profit: profit, prevYm: prevYm, monthSeries: monthSeries, toCsv: toCsv };
})();
if (typeof module !== 'undefined') module.exports = ReportCalc;
