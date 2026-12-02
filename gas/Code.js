function doGet(e) {
  var t = HtmlService.createTemplateFromFile('index');
  t.appVersion = APP_VERSION;
  t.debug = !!(e && e.parameter && e.parameter.debug === '1');   // /exec?debug=1 → every RPC's arguments and result in the browser console
  return t.evaluate()
    .setTitle('ERP ระบบจัดการร้าน')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/** Inlines another HTML file. A page that is not built yet renders as nothing. */
function include_(name) {
  try {
    return HtmlService.createHtmlOutputFromFile(name).getContent();
  } catch (e) {
    return '';
  }
}

var DOC_TITLE_ = { SO: 'ใบขายสินค้า / ใบแจ้งหนี้', CO: 'ใบขายสินค้า / ใบแจ้งหนี้', CS: 'ใบขายสินค้า (บริษัท → คุณฝน)', PO: 'ใบสั่งซื้อ' };
/** 'YYYY-MM-DD' → 'DD/MM/YYYY' (anything else unchanged). */
function dmy_(s) { return String(s || '').replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$3/$2/$1'); }
var DOC_TITLE_EN_ = { SO: 'INVOICE', CO: 'INVOICE', CS: 'SALES NOTE', PO: 'PURCHASE ORDER' };

/** Letterhead of a document by stock owner: คุณฝน's documents use the FON_* settings once FON_NAME is set, otherwise the company's. */
function docHead_(entity) {
  var m = settingsMap_(), p = entity === 'FON' && String(m.FON_NAME || '').trim() ? 'FON_' : 'CO_';
  return { name: String(m[p + 'NAME'] || ''), address: String(m[p + 'ADDRESS'] || ''), taxId: String(m[p + 'TAXID'] || ''), phone: String(m[p + 'PHONE'] || ''), logo: String(m[p + 'LOGO'] || '') };
}

/** Printable HTML for an SO (A5), CO, CS or PO (A4). Reuses getSale / getPO, so permissions and cost stripping match the screens. */
function getDocHtml(token, docNo) {
  var s = requireAuth_(token);
  var isPO = getRows_('PO').some(function (p) { return p.DocNo === docNo; });
  var settings = settingsMap_(), d = { settings: settings, docNo: docNo };
  if (isPO) {
    var po = getPO(token, docNo), v = getRows_('Vendors').filter(function (x) { return x.VendorID === po.header.VendorID; })[0] || {};
    d.type = 'PO'; d.header = po.header;
    d.party = { label: 'ผู้ขาย', name: v.Name || po.header.VendorID, address: '', taxId: '', phone: v.Phone || '' };
    d.lines = po.lines.map(function (l) {
      var u = l.Unit === 'box' ? 'กล่อง' : 'ขวด', got = l.QtyRecv !== null && l.QtyRecv !== undefined && l.QtyRecv !== '', q = got ? Number(l.QtyRecv) : l.Qty;
      return { name: l.Name || l.SKU, sku: l.SKU, unit: u, qty: q, price: l.UnitCost, amount: round2_(q * l.UnitCost),
        note: [l.Expiry ? 'หมดอายุ ' + dmy_(l.Expiry) : '', got && q !== Number(l.Qty) ? 'สั่ง ' + l.Qty + ' ' + u + ' · รับจริง ' + q + ' ' + u : ''].filter(String).join(' · ') };
    });
    d.totals = Order.totals(d.lines.map(function (l) { return { Amount: l.amount }; }), 0);
    d.vat = !!po.header.VatIncluded;
    d.extra = [['เลขที่บิลผู้ขาย', po.header.VendorBillNo || '–'], ['วันที่รับเข้า', dmy_(po.header.ReceivedDate) || '–']];
  } else {
    var sale = getSale(token, docNo), h = sale.header, c = h.Customer || {};
    d.type = h.Type; d.header = h;
    d.party = h.Type === 'CS' ? { label: 'ลูกค้า', name: stockName_('FON'), address: '', taxId: '', phone: '' }
      : { label: 'ลูกค้า', name: c.DocName || c.Name || '–', address: c.Address || '', taxId: c.TaxID || '', phone: c.Phone || '' };
    d.lines = sale.lines.map(function (l) { return { name: l.Name, sku: l.Kind === 'product' ? l.SKU : '', unit: l.Unit ? (l.Unit === 'box' ? 'กล่อง' : 'ขวด') : '', qty: l.Qty, price: l.UnitPrice, amount: l.Amount, note: l.Note || '' }; });
    d.totals = Order.totals(d.lines.map(function (l) { return { Amount: l.amount }; }), h.Type === 'CS' ? 0 : h.Discount);
    d.vat = true;
    d.extra = [['วิธีชำระ', ({ TRANSFER: 'โอน', CASH: 'เงินสด', CREDIT: 'เครดิต', OTHER: 'อื่นๆ' })[h.PayMethod] + (h.PayNote ? ' · ' + h.PayNote : '')]]
      .concat(h.AgentName ? [['Sale', h.AgentName]] : []).concat(h.LinkedDoc ? [['เอกสารอ้างอิง', h.LinkedDoc]] : []);
  }
  d.head = docHead_(d.header.Entity || (d.type === 'SO' ? 'FON' : 'CO'));
  d.title = DOC_TITLE_[d.type];
  d.titleEn = DOC_TITLE_EN_[d.type];
  d.dateText = dmy_(d.header.Date);
  d.sign = d.type === 'PO' ? [['ผู้รับสินค้า', 'Received by'], ['ผู้สั่งซื้อ', 'Ordered by']] : [['ผู้รับสินค้า', 'Received by'], ['ผู้ออกเอกสาร', 'Issued by']];
  d.paper = d.type === "SO" ? "A5" : "A4";   // คุณฝน bills are half-page; company documents (CO, CS, PO) stay A4
  d.cancelled = d.header.Status === 'CANCELLED';
  var t = HtmlService.createTemplateFromFile('Doc');
  t.d = d;
  return t.evaluate().getContent();
}

var TH_MONTH_ = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
/** 'YYYY-MM-DD' → '25 พฤศจิกายน 2569'. */
function thaiLongDate_(s) { var m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? Number(m[3]) + ' ' + TH_MONTH_[Number(m[2]) - 1] + ' ' + (Number(m[1]) + 543) : String(s || ''); }

/** Printable summary of one Sale's bills over [from, to] (คุณฝน side, SO, not cancelled): each bill with its lines,
 *  goods, shipping fee (collected from the Sale, not revenue) and net, then the grand totals. */
function getAgentSummaryHtml(token, o) {
  var s = requireAuth_(token);
  o = o || {};
  Perm.assert(Perm.canSee(s, 'FON'), 'ไม่มีสิทธิ์ดูข้อมูลฝั่ง' + stockName_('FON'));
  var from = String(o.from || ''), to = String(o.to || from), agentId = String(o.AgentID || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || from > to) throw new Error('ช่วงวันที่ไม่ถูกต้อง');
  var agents = byKeyOf_(getRows_('SaleAgents'), 'AgentID'), agent = agentId ? agents[agentId] : { Name: 'ทุก Sale' };
  if (!agent) throw new Error('ไม่พบ Sale ' + agentId);
  var heads = getRows_('Sales').filter(function (d) { return d.Entity === 'FON' && d.Type === 'SO' && d.Status !== 'CANCELLED' && (!agentId || d.AgentID === agentId) && inRange_(d.Date, from, to); })
    .sort(function (a, b) { return a.Date === b.Date ? (a.DocNo < b.DocNo ? -1 : 1) : (a.Date < b.Date ? -1 : 1); });
  var byDoc = {}, products = byKeyOf_(getRows_('Products'), 'SKU'), cust = byKeyOf_(getRows_('Customers'), 'CustomerID');
  heads.forEach(function (h) { byDoc[h.DocNo] = []; });
  getRows_('SaleLines').forEach(function (l) { if (byDoc[l.DocNo]) byDoc[l.DocNo].push(l); });
  var T = { goods: 0, ship: 0, discount: 0, net: 0 }, per = {};
  var bills = heads.map(function (h, i) {
    var lines = byDoc[h.DocNo].sort(function (a, b) { return a.LineNo - b.LineNo; }).map(function (l) {
      return { name: l.Kind === 'other' ? l.Description : ((products[l.SKU] || {}).Name || l.SKU), qty: Number(l.Qty) || 0, unit: l.Unit ? (l.Unit === 'box' ? 'กล่อง' : 'ขวด') : '', price: Number(l.UnitPrice) || 0, amount: Number(l.Amount) || 0, product: l.Kind === 'product' };
    });
    var goods = round2_(lines.reduce(function (a, l) { return a + l.amount; }, 0)), ship = Number(h.ShippingFee) || 0, disc = Number(h.Discount) || 0;
    var net = round2_((Number(h.Total) || 0) + ship);
    T.goods += goods; T.ship += ship; T.discount += disc; T.net += net;
    var an = (agents[h.AgentID] || {}).Name || h.AgentID || '–';
    if (!agentId) { var pa = per[an] = per[an] || { name: an, bills: 0, goods: 0, discount: 0, ship: 0, net: 0 }; pa.bills++; pa.goods = round2_(pa.goods + goods); pa.discount = round2_(pa.discount + disc); pa.ship = round2_(pa.ship + ship); pa.net = round2_(pa.net + net); }
    return { n: i + 1, docNo: h.DocNo, date: dmy_(h.Date), customer: (cust[h.CustomerID] || {}).Name || '–', agent: agentId ? '' : an, note: h.Note || '', lines: lines,
      goods: goods, ship: ship, discount: disc, net: net, pieces: lines.reduce(function (a, l) { return a + (l.product ? l.qty : 0); }, 0) };
  });
  Object.keys(T).forEach(function (k) { T[k] = round2_(T[k]); });
  var now = nowBkk_();   // 'yyyy-MM-dd HH:mm:ss'
  var t = HtmlService.createTemplateFromFile('AgentSummary');
  t.d = { head: docHead_('FON'), agent: agent.Name, docNo: 'SR-' + to.replace(/-/g, '') + '-' + (agentId ? agent.Name : 'ALL'),
    byAgent: Object.keys(per).sort(function (a, b) { return a.localeCompare(b, 'th'); }).map(function (k) { return per[k]; }), dateText: from === to ? thaiLongDate_(from) : thaiLongDate_(from) + ' – ' + thaiLongDate_(to),
    bills: bills, totals: T, printedAt: now.slice(8, 10) + '/' + now.slice(5, 7) + '/' + (Number(now.slice(0, 4)) + 543) + ' ' + now.slice(11, 16) };
  return t.evaluate().getContent();
}
