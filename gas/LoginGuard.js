// Pure: 5 failures in a row lock the user for 15 minutes.
var LoginGuard = (function () {
  var MAX = 5, LOCK_MS = 15 * 60000;
  function next(state, success, now) {
    var fails = Number(state.FailCount) || 0, until = Number(state.LockedUntil) || 0;
    if (until > now) return { FailCount: fails, LockedUntil: until, locked: true, left: 0 };
    if (until) fails = 0; // lock expired
    if (success) return { FailCount: 0, LockedUntil: 0, locked: false, left: MAX };
    fails++;
    if (fails >= MAX) return { FailCount: fails, LockedUntil: now + LOCK_MS, locked: true, left: 0 };
    return { FailCount: fails, LockedUntil: 0, locked: false, left: MAX - fails };
  }
  return { next: next, MAX: MAX };
})();
if (typeof module !== 'undefined') module.exports = LoginGuard;
