// Login with username + salted SHA-256 (same scheme as ARICH).
// A session lives in Script Properties (SESS_<token> → {userId, exp}) so it can last 8 h or 30 days;
// CacheService holds a 10-minute read-through copy. Every cache miss re-checks Users.Active.

var BAD_LOGIN_ = 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง';

function hashPassword_(password, salt) {
  var digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(password) + '::' + String(salt), Utilities.Charset.UTF_8);
  return digest.map(function (b) { return ('0' + (b & 0xFF).toString(16)).slice(-2); }).join('');
}

function sessionUser_(u) {
  return { userId: u.UserID, name: u.Name, username: u.Username, role: u.Role, companyAccess: !!u.CompanyAccess };
}

function lockMsg_(until) {
  return 'บัญชีถูกล็อกชั่วคราว ลองใหม่ในอีก ' + Math.max(1, Math.ceil((until - Date.now()) / 60000)) + ' นาที';
}

function login(username, password, remember) {
  try {
    username = String(username || '').trim();
    console.log('[login] in username=' + username.slice(0, 60));   // never the password
    if (!username || !password) return { ok: false, message: 'กรุณากรอกชื่อผู้ใช้และรหัสผ่าน' };
    var now = Date.now();
    var user = getRows_('Users').filter(function (u) { return u.Username.toLowerCase() === username.toLowerCase(); })[0];

    if (!user) {
      // Count failures for unknown names too, so the reply never tells which part was wrong.
      // Key = a digest of the name: any length or script fits CacheService's 250-character key limit.
      var cache = CacheService.getScriptCache(), key = CONFIG.CACHE.FAIL_PREFIX +
        Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, username.toLowerCase(), Utilities.Charset.UTF_8));
      var st = LoginGuard.next(JSON.parse(cache.get(key) || '{"FailCount":0,"LockedUntil":0}'), false, now);
      cache.put(key, JSON.stringify(st), 1800);
      return { ok: false, message: st.locked ? lockMsg_(st.LockedUntil) : BAD_LOGIN_ + ' (เหลือ ' + st.left + ' ครั้ง)' };
    }

    var good = hashPassword_(password, user.PasswordSalt) === user.PasswordHash;
    var g = LoginGuard.next(user, good, now);
    if (g.FailCount !== (user.FailCount || 0) || g.LockedUntil !== (user.LockedUntil || 0)) {
      withLock_(function () { updateWhere_('Users', 'UserID', user.UserID, { FailCount: g.FailCount, LockedUntil: g.LockedUntil }); });
    }
    if (g.locked) return { ok: false, message: lockMsg_(g.LockedUntil) };
    if (!good) return { ok: false, message: BAD_LOGIN_ + ' (เหลือ ' + g.left + ' ครั้ง)' };
    if (!user.Active) return { ok: false, message: 'บัญชีนี้ถูกระงับการใช้งาน' };

    pruneSessions_();
    var token = Utilities.getUuid();
    var exp = now + (remember ? CONFIG.SESSION_REMEMBER_MS : CONFIG.SESSION_MS);
    PropertiesService.getScriptProperties().setProperty(CONFIG.PROPS.SESSION_PREFIX + token, JSON.stringify({ userId: user.UserID, exp: exp }));
    var s = sessionUser_(user);
    return { ok: true, token: token, user: s, mustChangePassword: !!user.MustChangePwd };
  } catch (err) {
    return { ok: false, message: 'เกิดข้อผิดพลาด: ' + err.message };
  }
}

function logout(token) {
  if (!token) return { ok: true };
  PropertiesService.getScriptProperties().deleteProperty(CONFIG.PROPS.SESSION_PREFIX + token);
  CacheService.getScriptCache().remove(CONFIG.CACHE.SESSION_PREFIX + token);
  return { ok: true };
}

/** Returns the session ({userId, name, role, companyAccess, ...}) or throws 'AUTH: ...'. */
function requireAuth_(token) {
  if (!token) throw new Error('AUTH: กรุณาเข้าสู่ระบบ');
  var cache = CacheService.getScriptCache(), ckey = CONFIG.CACHE.SESSION_PREFIX + token;
  var hit = cache.get(ckey);
  if (hit) {
    var s = JSON.parse(hit);
    if (s.exp > Date.now()) { logIn_(s); return s; }
  }
  var raw = PropertiesService.getScriptProperties().getProperty(CONFIG.PROPS.SESSION_PREFIX + token);
  if (!raw) throw new Error('AUTH: เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่');
  var p = JSON.parse(raw);
  if (p.exp <= Date.now()) { logout(token); throw new Error('AUTH: เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่'); }
  var user = getRows_('Users').filter(function (u) { return u.UserID === p.userId; })[0];
  if (!user || !user.Active) { logout(token); throw new Error('AUTH: บัญชีนี้ถูกระงับการใช้งาน'); }
  var sess = sessionUser_(user);
  sess.exp = p.exp;
  cache.put(ckey, JSON.stringify(sess), Math.max(1, Math.min(CONFIG.CACHE.SESSION_TTL, Math.floor((p.exp - Date.now()) / 1000))));
  logIn_(sess);
  return sess;
}

function getCurrentUser(token) {
  var s = requireAuth_(token);
  var u = getRows_('Users').filter(function (x) { return x.UserID === s.userId; })[0];
  return { user: { userId: s.userId, name: s.name, username: s.username, role: s.role, companyAccess: s.companyAccess },
    mustChangePassword: !!(u && u.MustChangePwd) };
}

function changePassword(token, oldPassword, newPassword) {
  var s = requireAuth_(token);
  if (String(newPassword || '').length < 8) throw new Error('รหัสผ่านใหม่ต้องมีอย่างน้อย 8 ตัวอักษร');
  return withLock_(function () {
    var u = getRows_('Users').filter(function (x) { return x.UserID === s.userId; })[0];
    if (hashPassword_(oldPassword, u.PasswordSalt) !== u.PasswordHash) throw new Error('รหัสผ่านเดิมไม่ถูกต้อง');
    var salt = Utilities.getUuid();
    updateWhere_('Users', 'UserID', s.userId, { PasswordHash: hashPassword_(newPassword, salt), PasswordSalt: salt, MustChangePwd: false });
    return { ok: true };
  });
}

/** Ends every open session of a user (used when a user is disabled or their password is reset). */
function endUserSessions_(userId) {
  var props = PropertiesService.getScriptProperties(), all = props.getProperties(), cache = CacheService.getScriptCache();
  Object.keys(all).forEach(function (k) {
    if (k.indexOf(CONFIG.PROPS.SESSION_PREFIX) !== 0) return;
    try { if (JSON.parse(all[k]).userId !== userId) return; } catch (e) { /* malformed: drop it */ }
    props.deleteProperty(k);
    cache.remove(CONFIG.CACHE.SESSION_PREFIX + k.slice(CONFIG.PROPS.SESSION_PREFIX.length));
  });
}

function pruneSessions_() {
  var props = PropertiesService.getScriptProperties(), all = props.getProperties(), now = Date.now();
  Object.keys(all).forEach(function (k) {
    if (k.indexOf(CONFIG.PROPS.SESSION_PREFIX) !== 0) return;
    var exp = 0;
    try { exp = JSON.parse(all[k]).exp; } catch (e) { /* malformed */ }
    if (exp <= now) props.deleteProperty(k);
  });
}
