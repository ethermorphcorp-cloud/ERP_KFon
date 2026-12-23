/* LINE Messaging API: the daily sales summary as a Flex message (LineFlex.js builds it).
   The channel access token is a Script Property (never in the sheet, never sent to the browser). Who gets it: the users with a
   LINE ID and "รับข้อมูลผ่าน LINE" on (Setting → พนักงานและสิทธิ์); only Super admins get cost and profit.
   Sent by hand (Dashboard → ส่งสรุปไป LINE, Setting → LINE → ส่งทดสอบ) or by a daily time trigger (Setting → LINE). */
var LINE_TOKEN_PROP_ = 'LINE_TOKEN';
var LINE_HANDLER_ = 'lineDailyTrigger';
var LINE_ID_RE_ = /^[UCR][0-9a-f]{32}$/;

function lineToken_() { return String(PropertiesService.getScriptProperties().getProperty(LINE_TOKEN_PROP_) || '').trim(); }
function lineTriggers_() { return ScriptApp.getProjectTriggers().filter(function (t) { return t.getHandlerFunction() === LINE_HANDLER_; }); }
function lineTitle_() { var m = settingsMap_(); return String(m.FON_NAME || m.CO_NAME || '').trim() || 'ERP ระบบจัดการร้าน'; }
function lineAppUrl_() { try { return ScriptApp.getService().getUrl() || ''; } catch (e) { return ''; } }
function lineCfg_() {
  var m = settingsMap_();
  return { mode: m.LINE_MODE === 'AUTO' ? 'AUTO' : 'MANUAL', time: /^\d{2}:\d{2}$/.test(m.LINE_TIME || '') ? m.LINE_TIME : '20:00',
    day: m.LINE_DAY === 'yesterday' ? 'yesterday' : 'today', lastAt: m.LINE_LAST_AT || '', lastStatus: m.LINE_LAST_STATUS || '' };
}
function lineFetch_(path, method, body) {
  var r = UrlFetchApp.fetch('https://api.line.me/v2/bot/' + path, { method: method || 'get', contentType: 'application/json', muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + lineToken_() }, payload: body ? JSON.stringify(body) : undefined });
  var out = {}; try { out = JSON.parse(r.getContentText() || '{}'); } catch (e) { out = {}; }
  return { code: r.getResponseCode(), body: out };
}

/** The day's summary numbers (LineFlex.summarize) from the sheets. */
function lineSummaryFor_(date) {
  var products = byKeyOf_(getRows_('Products'), 'SKU');
  var lines = getRows_('SaleLines').map(function (l) { return { DocNo: l.DocNo, Kind: l.Kind, SKU: l.SKU, Amount: l.Amount, Bottles: l.Kind === 'product' ? lineBottles_(l, products) : 0 }; });
  return LineFlex.summarize({ sales: getRows_('Sales'), lines: lines, products: products, date: date, names: stockNames_() });
}

/** Sends the summary of `date` to every target; one multicast per version (with / without cost), groups by push. */
function sendLineSummary_(date) {
  if (!lineToken_()) throw new Error('ยังไม่ได้ใส่ Channel access token ที่ ตั้งค่า › LINE');
  var targets = LineFlex.targets(getRows_('Users'));
  if (!targets.length) throw new Error('ยังไม่มีผู้รับ — ที่ ตั้งค่า › พนักงานและสิทธิ์ ใส่ LINE ID แล้วเปิด "รับข้อมูลผ่าน LINE"');
  var sum = lineSummaryFor_(date), url = lineAppUrl_();
  var base = { title: lineTitle_(), dateLabel: thaiLongDate_(date) };
  [true, false].forEach(function (cost) {
    var to = targets.filter(function (t) { return t.cost === cost; });
    if (!to.length) return;
    var msg = LineFlex.flex(sum, { title: base.title, dateLabel: base.dateLabel, cost: cost, url: cost ? url : '' });
    var users = to.filter(function (t) { return t.id.charAt(0) === 'U'; }).map(function (t) { return t.id; });
    var calls = (users.length ? [['message/multicast', { to: users, messages: [msg] }]] : [])
      .concat(to.filter(function (t) { return t.id.charAt(0) !== 'U'; }).map(function (t) { return ['message/push', { to: t.id, messages: [msg] }]; }));
    calls.forEach(function (c) {
      var r = lineFetch_(c[0], 'post', c[1]);
      if (r.code >= 300) throw new Error('LINE ไม่รับข้อความ (HTTP ' + r.code + '): ' + (r.body.message || '') + (r.body.details ? ' · ' + JSON.stringify(r.body.details).slice(0, 200) : ''));
    });
  });
  var names = targets.map(function (t) { return t.name; });
  setSettings_({ LINE_LAST_AT: nowBkk_(), LINE_LAST_STATUS: 'OK · ' + date + ' → ' + names.join(', ') });
  return { date: date, total: sum.total, bills: sum.bills, to: names };
}

/** Dashboard → ส่งสรุปไป LINE. */
function sendLineDailySummary(token, date) {
  var s = requireAuth_(token);
  Perm.assert(s.role !== 'staff', 'เฉพาะ Admin');
  date = String(date || todayBkk_());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('วันที่ไม่ถูกต้อง');
  try { return sendLineSummary_(date); }
  catch (e) { setSettings_({ LINE_LAST_AT: nowBkk_(), LINE_LAST_STATUS: 'ไม่สำเร็จ: ' + e.message }); throw e; }
}

/** Time-trigger handler: today's or yesterday's summary (Setting → LINE → ส่งยอดของ). */
function lineDailyTrigger() {
  var cfg = lineCfg_(), d = new Date();
  if (cfg.day === 'yesterday') d = new Date(d.getTime() - 24 * 3600 * 1000);
  var date = Utilities.formatDate(d, CONFIG.TZ, 'yyyy-MM-dd');
  try { sendLineSummary_(date); }
  catch (e) { console.error('[lineDailyTrigger] ' + e.message); setSettings_({ LINE_LAST_AT: nowBkk_(), LINE_LAST_STATUS: 'ไม่สำเร็จ (อัตโนมัติ): ' + e.message }); }
}

function getLineSettings(token) {
  var s = requireAuth_(token);
  Perm.assert(s.role === 'super', 'เฉพาะ Super admin');
  var tok = lineToken_(), cfg = lineCfg_(), on = false;
  try { on = lineTriggers_().length > 0; } catch (e) { on = false; }
  return { hasToken: !!tok, tokenTail: tok ? tok.slice(-4) : '', mode: cfg.mode, time: cfg.time, day: cfg.day, triggerOn: on,
    lastAt: cfg.lastAt, lastStatus: cfg.lastStatus, webhookUrl: lineAppUrl_(),
    targets: LineFlex.targets(getRows_('Users')).map(function (t) { return { name: t.name, cost: t.cost }; }) };
}

/** o: {token?: new token ('' keeps the old one), clearToken?, mode: MANUAL|AUTO, time: 'HH:MM', day: today|yesterday}. */
function saveLineSettings(token, o) {
  var s = requireAuth_(token);
  Perm.assert(s.role === 'super', 'เฉพาะ Super admin');
  o = o || {};
  var props = PropertiesService.getScriptProperties(), tok = String(o.token || '').trim();
  if (tok) {
    if (tok.length < 100 || /\s/.test(tok)) throw new Error('Channel access token ไม่ถูกต้อง — คัดลอก Channel access token (long-lived) จาก LINE Developers ให้ครบ');
    props.setProperty(LINE_TOKEN_PROP_, tok);
  } else if (o.clearToken) props.deleteProperty(LINE_TOKEN_PROP_);
  var mode = o.mode === 'AUTO' ? 'AUTO' : 'MANUAL', time = String(o.time || '20:00'), day = o.day === 'yesterday' ? 'yesterday' : 'today';
  var m = time.match(/^(\d{2}):(\d{2})$/);
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) throw new Error('เวลาไม่ถูกต้อง (ชั่วโมง:นาที)');
  if (mode === 'AUTO' && !lineToken_()) throw new Error('ใส่ Channel access token ก่อนเปิดส่งอัตโนมัติ');
  withLock_(function () {
    lineTriggers_().forEach(function (t) { ScriptApp.deleteTrigger(t); });
    if (mode === 'AUTO') ScriptApp.newTrigger(LINE_HANDLER_).timeBased().atHour(Number(m[1])).nearMinute(Number(m[2])).everyDays(1).inTimezone(CONFIG.TZ).create();
    setSettings_({ LINE_MODE: mode, LINE_TIME: time, LINE_DAY: day });
  });
  return getLineSettings(token);
}

/** Setting → LINE → ตรวจสอบ: [{label, status: ok|warn|error, detail}]. */
function checkLineSetup(token) {
  var s = requireAuth_(token);
  Perm.assert(s.role === 'super', 'เฉพาะ Super admin');
  var out = [], add = function (label, status, detail) { out.push({ label: label, status: status, detail: detail }); };
  if (!lineToken_()) add('Channel access token', 'error', 'ยังไม่ได้ใส่');
  else {
    try {
      var info = lineFetch_('info');
      if (info.code === 200) add('Channel access token', 'ok', 'ใช้งานได้ · บัญชี ' + (info.body.displayName || '-') + (info.body.basicId ? ' (' + info.body.basicId + ')' : ''));
      else add('Channel access token', 'error', info.code === 401 ? 'LINE ไม่รับ token นี้ (401) — คัดลอกใหม่ให้ครบ' : 'ตรวจไม่สำเร็จ (HTTP ' + info.code + ')');
      var wh = lineFetch_('channel/webhook/endpoint');
      if (wh.code === 200) add('Webhook (ใช้ดู LINE ID)', wh.body.endpoint && wh.body.active ? 'ok' : 'warn',
        !wh.body.endpoint ? 'ยังไม่ได้ตั้ง — ถ้าต้องการให้พนักงานพิมพ์ id เพื่อดู LINE ID ของตัวเอง' : (wh.body.active ? 'เปิดใช้แล้ว' : 'ตั้งแล้วแต่ยังไม่ได้เปิด Use webhook') + (wh.body.endpoint === lineAppUrl_() ? '' : ' · URL ไม่ตรงกับแอปนี้'));
    } catch (e) { add('Channel access token', 'error', 'เชื่อมต่อ LINE ไม่ได้: ' + e.message); }
  }
  var t = LineFlex.targets(getRows_('Users'));
  add('ผู้รับ', t.length ? 'ok' : 'error', t.length ? t.length + ' คน: ' + t.map(function (x) { return x.name + (x.cost ? ' (เห็นกำไร)' : ''); }).join(', ') : 'ยังไม่มี — ใส่ LINE ID และเปิด "รับข้อมูลผ่าน LINE" ที่พนักงานและสิทธิ์');
  var cfg = lineCfg_(), on = false;
  try { on = lineTriggers_().length > 0; } catch (e) { on = false; }
  if (cfg.mode === 'AUTO') add('ส่งอัตโนมัติ', on ? 'ok' : 'error', on ? 'ทุกวัน ' + cfg.time + ' น. · ยอดของ' + (cfg.day === 'yesterday' ? 'เมื่อวาน' : 'วันนี้') : 'ตั้งไว้แต่ไม่พบตัวตั้งเวลา — กดบันทึกอีกครั้ง');
  else add('ส่งอัตโนมัติ', 'ok', 'ปิด (ส่งเองจากหน้า Dashboard)');
  return { checks: out, ok: out.every(function (c) { return c.status !== 'error'; }) };
}

/** LINE webhook: someone types "id" to the LINE OA and gets back their LINE ID (and the group's, in a group), to paste
 *  into Setting → พนักงานและสิทธิ์. Replies need LINE's one-time replyToken, so a forged call can do nothing. */
function doPost(e) {
  try {
    var body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (lineToken_()) (body.events || []).forEach(function (ev) {
      var t = ev.type === 'message' && ev.message && ev.message.type === 'text' ? String(ev.message.text).trim().toLowerCase() : '';
      if (!ev.replyToken || ['id', 'ไอดี', 'myid'].indexOf(t) < 0) return;
      var src = ev.source || {}, lines = ['LINE ID ของคุณ:', src.userId || '(LINE ไม่ส่งมา — ลองพิมพ์ในแชทส่วนตัวกับบัญชีนี้)'];
      if (src.groupId || src.roomId) lines.push('', 'LINE ID ของกลุ่มนี้:', src.groupId || src.roomId);
      lines.push('', 'นำไปใส่ที่ ตั้งค่า › พนักงานและสิทธิ์ › LINE ID');
      lineFetch_('message/reply', 'post', { replyToken: ev.replyToken, messages: [{ type: 'text', text: lines.join('\n') }] });
    });
  } catch (err) { console.error('[doPost] ' + err); }
  return ContentService.createTextOutput('OK');
}

/** Run once from the Apps Script editor after deploying the LINE feature: Google asks the owner to allow
 *  "connect to an external service" (UrlFetchApp), which the web app needs before it can reach LINE. Sends nothing. */
function authorizeLine() {
  var r = UrlFetchApp.fetch('https://api.line.me/v2/bot/info', { muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + (lineToken_() || 'none') } });
  return 'อนุญาตแล้ว · LINE ตอบ HTTP ' + r.getResponseCode() + (lineToken_() ? '' : ' (ยังไม่ได้ใส่ token — ปกติ)');
}
