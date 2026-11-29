// Pure: backup naming, retention and folder-link parsing.
var BackupCalc = (function () {
  var PREFIX = 'ERP คุณฝน backup';
  function p2(n) { return (n < 10 ? '0' : '') + n; }

  /** 'ERP คุณฝน backup YYYY-MM-DD HHmm' in Bangkok time (UTC+7, no DST). */
  function name(date) {
    var d = new Date(date.getTime() + 7 * 3600000);
    return PREFIX + ' ' + d.getUTCFullYear() + '-' + p2(d.getUTCMonth() + 1) + '-' + p2(d.getUTCDate()) + ' ' + p2(d.getUTCHours()) + p2(d.getUTCMinutes());
  }

  /** Ids of every file except the `keep` newest. */
  function toTrash(files, keep) {
    return files.slice().sort(function (a, b) { return b.created - a.created; }).slice(Math.max(0, keep)).map(function (f) { return f.id; });
  }

  /** A raw Drive folder id, or the id inside a drive.google.com/.../folders/<id> link. */
  function folderId(input) {
    var s = String(input || '').trim();
    var m = s.match(/^https?:\/\/drive\.google\.com\/.*\/folders\/([A-Za-z0-9_-]{10,})/);
    if (m) return m[1];
    if (/^[A-Za-z0-9_-]{10,}$/.test(s)) return s;
    throw new Error('ลิงก์โฟลเดอร์ไม่ถูกต้อง');
  }

  return { PREFIX: PREFIX, name: name, toTrash: toTrash, folderId: folderId };
})();
if (typeof module !== 'undefined') module.exports = BackupCalc;
