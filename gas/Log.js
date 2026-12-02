// Logging at the RPC boundary. Lines go to console (Cloud Logging + Apps Script → Executions), prefixed with the
// function google.script.run called, e.g. "[createSale] lock wait=12ms hold=1840ms". Never log passwords or tokens.

var _entry_ = null, _inLogged_ = false;   // per execution
var _global_ = typeof globalThis !== 'undefined' ? globalThis : this;

/** Outermost frame on the stack that is one of this project's global functions = the entry point the browser
 *  (or a trigger) called. Runtime wrapper frames are skipped because they are not our globals. */
function entryFn_() {
  if (_entry_) return _entry_;
  var keep = Error.stackTraceLimit, name = '?';
  try {
    Error.stackTraceLimit = 40;
    String(new Error().stack || '').split('\n').forEach(function (l) {
      var m = l.match(/^\s*at (?:Object\.)?([\w$]+) \(/);
      if (m && typeof _global_[m[1]] === 'function') name = m[1];
    });
  } catch (e) { /* stack unavailable: keep '?' */ }
  Error.stackTraceLimit = keep;
  return (_entry_ = name);
}

/** One "in" line per execution, once the caller is known (requireAuth_ calls it). */
function logIn_(s) {
  if (_inLogged_) return;
  _inLogged_ = true;
  console.log('[' + entryFn_() + '] in user=' + s.userId + ' role=' + s.role + ' v=' + APP_VERSION);
}

/** Browser errors reported by App.html (phones have no DevTools). Open without a session, since the login page can
 *  fail too, so every field is capped. */
function logClientError(token, p) {
  var who = '';
  try { if (token) who = requireAuth_(token).userId; } catch (e) { who = 'expired-session'; }
  p = p || {};
  var cap = function (v, n) { return String(v === undefined || v === null ? '' : v).slice(0, n); };
  console.error('[client] ' + JSON.stringify({ user: who, kind: cap(p.kind, 20), message: cap(p.message, 500), source: cap(p.source, 200),
    line: Number(p.line) || 0, col: Number(p.col) || 0, page: cap(p.page, 40), version: cap(p.version, 40), serverVersion: APP_VERSION,
    ua: cap(p.ua, 200), stack: cap(p.stack, 2000) }));
  return true;
}
