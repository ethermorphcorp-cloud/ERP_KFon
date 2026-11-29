function doGet() {
  return HtmlService.createTemplateFromFile('index').evaluate()
    .setTitle('ERP คุณฝน')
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
