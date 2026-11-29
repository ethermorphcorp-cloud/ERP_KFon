// Expenses: one EX document with one or more category lines.

function addExpense(token, o) {
  var s = requireAuth_(token);
  o = o || {};
  var clean = expenseInput_(s, o), refDoc = String(o.RefDoc || '').trim().toUpperCase();
  return withLock_(function () {
    if (refDoc && !getRows_('Sales').some(function (d) { return d.DocNo === refDoc; })) throw new Error('ไม่พบบิลขาย ' + refDoc);
    var ym = ymNow_(), docNo = DocNo.format(prefix_('EX'), ym, nextSeq_('EX' + ym));
    appendRows_('Expenses', [{ DocNo: docNo, Date: o.Date, Entity: o.Entity, PayMethod: o.PayMethod, RefDoc: refDoc,
      Total: round2_(clean.reduce(function (a, l) { return a + l.Amount; }, 0)), By: s.name }]);
    appendRows_('ExpenseLines', clean.map(function (l) { l.DocNo = docNo; return l; }));
    return { DocNo: docNo };
  });
}

/** Validated lines for an EX document (shared by add and update). */
function expenseInput_(s, o) {
  Perm.assert(CONFIG.ENTITIES.indexOf(o.Entity) > -1 && Perm.canSee(s, o.Entity), 'ไม่มีสิทธิ์บันทึกค่าใช้จ่ายฝั่งนี้');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(o.Date || ''))) throw new Error('กรุณาระบุวันที่');
  if (PAY_METHODS_.indexOf(o.PayMethod) < 0) throw new Error('วิธีจ่ายไม่ถูกต้อง');
  var lines = o.lines || [];
  if (!lines.length) throw new Error('กรุณาเพิ่มรายการอย่างน้อย 1 รายการ');
  var cats = byKeyOf_(getRows_('ExpenseCategories'), 'ID');
  var clean = lines.map(function (l, i) {
    var amt = round2_(l.Amount);
    if (!cats[l.CategoryID]) throw new Error('แถว ' + (i + 1) + ': กรุณาเลือกหมวดหมู่');
    if (!String(l.Description || '').trim()) throw new Error('แถว ' + (i + 1) + ': กรุณาระบุรายการ');
    if (!(amt > 0)) throw new Error('แถว ' + (i + 1) + ': จำนวนเงินต้องมากกว่า 0');
    return { LineNo: i + 1, CategoryID: l.CategoryID, Description: String(l.Description).trim(), Amount: amt, Note: String(l.Note || '').trim() };
  });
  return clean;
}

function expenseHeadForWrite_(s, docNo) {
  var head = getRows_('Expenses').filter(function (d) { return d.DocNo === docNo; })[0];
  if (!head) throw new Error('ไม่พบเอกสาร ' + docNo);
  Perm.assert(Perm.canSee(s, head.Entity), 'ไม่มีสิทธิ์แก้ค่าใช้จ่ายนี้');
  return head;
}

/** Replaces an EX document's header and lines; the document number stays. */
function updateExpense(token, docNo, o) {
  var s = requireAuth_(token);
  o = o || {};
  var clean = expenseInput_(s, o), refDoc = String(o.RefDoc || '').trim().toUpperCase();
  return withLock_(function () {
    var head = expenseHeadForWrite_(s, docNo);
    if (refDoc && !getRows_('Sales').some(function (d) { return d.DocNo === refDoc; })) throw new Error('ไม่พบบิลขาย ' + refDoc);
    Object.assign(head, { Date: o.Date, Entity: o.Entity, PayMethod: o.PayMethod, RefDoc: refDoc, Total: round2_(clean.reduce(function (a, l) { return a + l.Amount; }, 0)) });
    writeRows_('Expenses', [head]);
    deleteWhere_('ExpenseLines', function (l) { return l.DocNo === docNo; });
    appendRows_('ExpenseLines', clean.map(function (l) { l.DocNo = docNo; return l; }));
    return { DocNo: docNo };
  });
}

/** Deletes an EX document and all its lines. */
function deleteExpense(token, docNo) {
  var s = requireAuth_(token);
  return withLock_(function () {
    expenseHeadForWrite_(s, docNo);
    var n = deleteWhere_('ExpenseLines', function (l) { return l.DocNo === docNo; });
    deleteWhere_('Expenses', function (d) { return d.DocNo === docNo; });
    return { DocNo: docNo, lines: n };
  });
}

/** Cached front door (see cachedRead_ in Db.js). */
function listExpenses(token, f) {
  var s = requireAuth_(token);
  return cachedRead_(s, 'listExpenses', [f], function () { return listExpensesRaw_(token, f); });
}
function listExpensesRaw_(token, f) {
  var s = requireAuth_(token);
  f = f || {};
  var heads = {};
  getRows_('Expenses').forEach(function (d) {
    if (!Perm.canSee(s, d.Entity)) return;
    if (f.Entity && d.Entity !== f.Entity) return;
    if (f.ym && String(d.Date).replace(/-/g, '').slice(0, 6) !== f.ym) return;
    heads[d.DocNo] = d;
  });
  var cats = byKeyOf_(getRows_('ExpenseCategories'), 'ID'), by = {}, total = 0;
  var rows = getRows_('ExpenseLines').filter(function (l) { return heads[l.DocNo]; }).map(function (l) {
    var d = heads[l.DocNo];
    by[l.CategoryID] = round2_((by[l.CategoryID] || 0) + l.Amount);
    total = round2_(total + l.Amount);
    return { DocNo: l.DocNo, LineNo: l.LineNo, Date: d.Date, Entity: d.Entity, PayMethod: d.PayMethod, RefDoc: d.RefDoc, By: d.By,
      CategoryID: l.CategoryID, CategoryName: cats[l.CategoryID] ? cats[l.CategoryID].Name : l.CategoryID, Description: l.Description, Amount: l.Amount, Note: l.Note };
  }).sort(function (a, b) { return a.Date === b.Date ? (a.DocNo === b.DocNo ? a.LineNo - b.LineNo : (a.DocNo < b.DocNo ? 1 : -1)) : (a.Date < b.Date ? 1 : -1); });
  var byCategory = Object.keys(by).map(function (k) { return { CategoryID: k, Name: cats[k] ? cats[k].Name : k, Amount: by[k] }; })
    .sort(function (a, b) { return b.Amount - a.Amount; });
  return { rows: rows, byCategory: byCategory, total: total };
}
