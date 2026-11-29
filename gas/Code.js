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

/** Printable HTML for an SO (A5), CO, CS or PO (A4). Reuses getSale / getPO, so permissions and cost stripping match the screens. */
function getDocHtml(token, docNo) {
  var s = requireAuth_(token);
  var isPO = getRows_('PO').some(function (p) { return p.DocNo === docNo; });
  var settings = settingsMap_(), d = { settings: settings, docNo: docNo };
  if (isPO) {
    var po = getPO(token, docNo), v = getRows_('Vendors').filter(function (x) { return x.VendorID === po.header.VendorID; })[0] || {};
    d.type = 'PO'; d.header = po.header;
    d.party = { label: 'ผู้ขาย', name: v.Name || po.header.VendorID, address: '', taxId: '', phone: v.Phone || '' };
    d.lines = po.lines.map(function (l) { return { name: l.Name || l.SKU, sku: l.SKU, unit: l.Unit === 'box' ? 'กล่อง' : 'ขวด', qty: l.Qty, price: l.UnitCost, amount: round2_(l.Qty * l.UnitCost), note: l.Expiry ? 'หมดอายุ ' + l.Expiry : '' }; });
    d.totals = Order.totals(d.lines.map(function (l) { return { Amount: l.amount }; }), 0);
    d.vat = !!po.header.VatIncluded;
    d.extra = [['เลขที่บิลผู้ขาย', po.header.VendorBillNo || '–'], ['วันที่รับเข้า', po.header.ReceivedDate || '–']];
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
  d.paper = d.type === "SO" ? "A5" : "A4";   // คุณฝน bills are half-page; company documents (CO, CS, PO) stay A4
  d.cancelled = d.header.Status === 'CANCELLED';
  var t = HtmlService.createTemplateFromFile('Doc');
  t.d = d;
  return t.evaluate().getContent();
}

/** The same document as a PDF file: {name, data(base64)}. The Apps Script HTML to PDF converter reads only plain CSS, so the template is table-based. */
function getDocPdf(token, docNo) {
  var html = getDocHtml(token, docNo);
  var pdf = Utilities.newBlob(html, "text/html", docNo + ".html").getAs("application/pdf");
  return { name: docNo + ".pdf", data: Utilities.base64Encode(pdf.getBytes()) };
}
