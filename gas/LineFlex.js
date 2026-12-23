// Pure: the daily sales summary sent to LINE — the numbers for one day, who gets it, and the Flex message.
var LineFlex = (function () {
  function U_() { return typeof Units !== 'undefined' ? Units : require('./Units.js'); }
  function r2(n) { return Math.round((Number(n) || 0) * 100) / 100; }
  function money(n) { return Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  var PAY = { TRANSFER: 'โอน', CASH: 'เงินสด', CREDIT: 'เครดิต', OTHER: 'อื่นๆ' };
  var TOP_N = 5;

  /** o: {sales, lines (with Bottles), products by SKU, date 'YYYY-MM-DD', names {CO, FON}}.
   *  What customers paid = คุณฝน bills (SO) + company bills (CO); the company→คุณฝน transfer (CS) is the company's sale to คุณฝน,
   *  shown under the company (toFon) but not added to the total. Profit swaps the SO's cost of company stock for the CS's FIFO cost. */
  function summarize(o) {
    var day = (o.sales || []).filter(function (d) { return String(d.Date).slice(0, 10) === o.date && d.Status !== 'CANCELLED'; });
    var cust = day.filter(function (d) { return d.Type !== 'CS'; }), cs = {}, byNo = {};
    day.forEach(function (d) { if (d.Type === 'CS') cs[d.LinkedDoc] = d; });
    cust.forEach(function (d) { byNo[d.DocNo] = d; });
    var sumOf = function (docs, f) { return r2(docs.reduce(function (a, d) { return a + (Number(d[f]) || 0); }, 0)); };
    var fonDocs = cust.filter(function (d) { return d.Entity === 'FON'; }), coDocs = cust.filter(function (d) { return d.Entity === 'CO'; });
    var csDocs = day.filter(function (d) { return d.Type === 'CS'; });
    var fon = { entity: 'FON', name: o.names.FON, sales: sumOf(fonDocs, 'Total'), bills: fonDocs.length };
    fon.profit = r2(fon.sales - sumOf(fonDocs, 'CostTotal'));
    var co = { entity: 'CO', name: o.names.CO, sales: sumOf(coDocs, 'Total'), bills: coDocs.length, toFon: sumOf(csDocs, 'Total') };
    co.profit = r2(co.sales - sumOf(coDocs, 'CostTotal') + co.toFon - sumOf(csDocs, 'CostTotal'));
    var cost = r2(cust.reduce(function (a, d) { var c = cs[d.DocNo]; return a + (Number(d.CostTotal) || 0) - (c ? (Number(c.Total) || 0) - (Number(c.CostTotal) || 0) : 0); }, 0));
    var total = r2(fon.sales + co.sales);

    var pay = {}, order = [];
    cust.forEach(function (d) { var k = d.PayMethod || 'OTHER'; if (!(k in pay)) { pay[k] = 0; order.push(k); } pay[k] = r2(pay[k] + (Number(d.Total) || 0)); });
    var top = {}, tOrder = [];
    (o.lines || []).forEach(function (l) {
      if (!byNo[l.DocNo] || l.Kind !== 'product') return;
      if (!top[l.SKU]) { top[l.SKU] = { SKU: l.SKU, bottles: 0, amount: 0 }; tOrder.push(l.SKU); }
      top[l.SKU].bottles += Number(l.Bottles) || 0;
      top[l.SKU].amount = r2(top[l.SKU].amount + (Number(l.Amount) || 0));
    });
    return {
      date: o.date, total: total, bills: cust.length, cost: cost, profit: r2(total - cost),
      ents: [fon, co],
      pay: order.map(function (k) { return { method: k, label: PAY[k] || k, amount: pay[k] }; }).sort(function (a, b) { return b.amount - a.amount; }),
      top: tOrder.map(function (k) { return top[k]; }).sort(function (a, b) { return b.amount - a.amount; }).slice(0, TOP_N).map(function (t) {
        var p = (o.products || {})[t.SKU] || {};
        return { name: p.Name || t.SKU, qty: U_().format(t.bottles, Number(p.BottlesPerBox) || 1, p), amount: t.amount };
      })
    };
  }

  /** Users who get the summary: Active, a LINE ID, "รับข้อมูลผ่าน LINE" on. Only Super admin gets cost and profit. */
  function targets(users) {
    var yes = function (v) { return v === true || String(v).toUpperCase() === 'TRUE'; };   // a sheet can hand back text
    return (users || []).filter(function (u) { return yes(u.Active) && String(u.LineID || '').trim() && yes(u.LineNotify); })
      .map(function (u) { return { id: String(u.LineID).trim(), name: u.Name, cost: u.Role === 'super' }; });
  }

  /* ---------- Flex ---------- */
  var C = { brand: '#0d7068', brandSoft: '#e6f3f1', ink: '#1f2a30', muted: '#6b7a82', sep: '#e5ebee', good: '#0f7b4a', bad: '#c0392b' };
  function txt(t, x) { var o = { type: 'text', text: String(t === '' || t == null ? '-' : t), size: 'sm', color: C.ink, wrap: true }; for (var k in x || {}) o[k] = x[k]; return o; }
  function row(label, value, x) {
    x = x || {};
    return { type: 'box', layout: 'horizontal', margin: x.margin || 'sm', contents: [
      txt(label, { color: x.labelColor || C.muted, flex: 5, size: x.size || 'sm' }),
      txt(value, { align: 'end', flex: 4, weight: x.bold ? 'bold' : 'regular', color: x.color || C.ink, size: x.size || 'sm' })] };
  }
  function section(title, items) {
    return [{ type: 'separator', margin: 'lg', color: C.sep }, txt(title, { weight: 'bold', margin: 'lg', size: 'sm', color: C.brand })].concat(items);
  }

  /** o: {title, dateLabel, cost (show cost/profit), url (opens the app; optional)}. */
  function flex(s, o) {
    var pc = function (n) { return s.total ? ' (' + Math.round(n / s.total * 1000) / 10 + '%)' : ''; };
    var body = [
      txt('ยอดขายรวม', { color: C.muted, size: 'xs' }),
      txt(money(s.total) + ' บาท', { weight: 'bold', size: 'xxl', color: C.brand, margin: 'xs' }),
      txt(s.bills ? s.bills + ' บิล' : 'ยังไม่มียอดขาย', { color: C.muted, size: 'xs', margin: 'xs' })];
    if (o.cost) {
      body.push({ type: 'box', layout: 'horizontal', margin: 'lg', spacing: 'sm', contents: [
        { type: 'box', layout: 'vertical', flex: 1, paddingAll: '10px', cornerRadius: '10px', backgroundColor: C.brandSoft, contents: [
          txt('ต้นทุน', { size: 'xxs', color: C.muted }), txt(money(s.cost), { weight: 'bold', size: 'sm' })] },
        { type: 'box', layout: 'vertical', flex: 1, paddingAll: '10px', cornerRadius: '10px', backgroundColor: C.brandSoft, contents: [
          txt('กำไรขั้นต้น', { size: 'xxs', color: C.muted }), txt(money(s.profit) + pc(s.profit), { weight: 'bold', size: 'sm', color: s.profit < 0 ? C.bad : C.good })] }] });
    }
    var ents = [];
    s.ents.forEach(function (e, i) {
      ents.push(row(e.name + ' · ' + e.bills + ' บิล', money(e.sales), { bold: true, labelColor: C.ink, margin: i ? 'md' : 'sm' }));
      if (e.toFon) ents.push(row('  ขายให้' + s.ents[0].name, money(e.toFon), { size: 'xs' }));
      if (o.cost) ents.push(row('  กำไรขั้นต้น', money(e.profit), { size: 'xs', color: e.profit < 0 ? C.bad : C.good }));
    });
    body = body.concat(section('แยกตามฝั่ง', ents));
    if (s.pay.length) body = body.concat(section('ช่องทางชำระ', s.pay.map(function (p) { return row(p.label, money(p.amount)); })));
    if (s.top.length) body = body.concat(section('สินค้าขายดี', s.top.map(function (t, i) {
      return { type: 'box', layout: 'horizontal', margin: 'sm', contents: [
        txt((i + 1) + '. ' + t.name, { flex: 6, size: 'xs' }), txt(t.qty, { flex: 3, size: 'xs', color: C.muted, align: 'end' }), txt(money(t.amount), { flex: 3, size: 'xs', align: 'end' })] };
    })));
    var bubble = {
      type: 'bubble', size: 'mega',
      header: { type: 'box', layout: 'vertical', backgroundColor: C.brand, paddingAll: '16px', contents: [
        txt(o.title, { color: '#ffffff', weight: 'bold', size: 'md' }),
        txt('สรุปยอดขายประจำวัน · ' + o.dateLabel, { color: '#d5ecea', size: 'xs', margin: 'xs' })] },
      body: { type: 'box', layout: 'vertical', paddingAll: '16px', contents: body }
    };
    if (o.url) bubble.footer = { type: 'box', layout: 'vertical', paddingAll: '12px', contents: [
      { type: 'button', style: 'primary', color: C.brand, height: 'sm', action: { type: 'uri', label: 'เปิดระบบ', uri: o.url } }] };
    return { type: 'flex', altText: (o.title + ' สรุปยอดขาย ' + o.dateLabel + ': ' + money(s.total) + ' บาท ' + s.bills + ' บิล').slice(0, 400), contents: bubble };
  }

  return { summarize: summarize, targets: targets, flex: flex, money: money };
})();
if (typeof module !== 'undefined') module.exports = LineFlex;
