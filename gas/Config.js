/* Bump on every deploy ('YYYY.MM.DD-n'). Shown on the login page and user menu, sent with client error reports,
 * and part of every server cache key, so a deploy that changes a payload's shape never serves the old shape. */
var APP_VERSION = '2026.12.02-11';

var CONFIG = {
  APP_VERSION: APP_VERSION,
  SPREADSHEET_ID: '1HOwWmg6DIz2PBEPprDiF5WLPlyfyqGk8e2pXR2IWRp8', // used when Script Property SPREADSHEET_ID is not set
  DEFAULT_ROOT_FOLDER_ID: '1mA9WeRRSgS3FclG6ryWybBq1TiZcVjGb',    // Ethermorph dev folder; the customer sets their own in Setting
  BACKUP_KEEP: 30,
  TZ: 'Asia/Bangkok',
  ENTITIES: ['CO', 'FON'],
  ROLES: ['super', 'company', 'staff'],
  DOC_TYPES: ['SO', 'CO', 'CS', 'PO', 'EX', 'ADJ'],
  PROPS: { SPREADSHEET_ID: 'SPREADSHEET_ID', SESSION_PREFIX: 'SESS_' },
  CACHE: {
    MASTER: 'MASTER',          // named caches: key = cacheKey_(name), cleared with bumpGen_(name) (Db.js)
    MASTER_TTL: 21600,         // 6h, CacheService max
    SETTINGS: 'SETTINGS',
    SETTINGS_TTL: 21600,
    SESSION_PREFIX: 'SESSION_',
    SESSION_TTL: 600,          // 10 min read-through; the real expiry lives in Script Properties
    FAIL_PREFIX: 'LOGINFAIL_'  // failure counter for usernames that do not exist
  },
  SESSION_MS: 8 * 3600000,           // 8 h
  SESSION_REMEMBER_MS: 30 * 86400000 // 30 days with "จำฉัน"
};

/**
 * Editor / trigger entry points have no trailing underscore, so the browser can call them too.
 * The web app runs as the owner for anonymous visitors, where getActiveUser() is blank; in the
 * editor and in the owner's installable triggers it equals the effective (owner) account.
 */
function assertOwner_() {
  var active = Session.getActiveUser().getEmail();
  if (!active || active !== Session.getEffectiveUser().getEmail()) throw new Error('PERM: ใช้ได้จาก Apps Script editor เท่านั้น');
}

// Run once from the editor to authorize and confirm the sheet link.
function checkSetup() {
  assertOwner_();
  Logger.log('Connected to: ' + getSS_().getName());
}
