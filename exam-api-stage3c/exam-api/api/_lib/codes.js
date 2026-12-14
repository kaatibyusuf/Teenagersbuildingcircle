'use strict';
// Port of Codes.gs code_ok_: checks a typed access code against what the sheet holds ("h1$salt$hash", or a plain code that is not protected yet).
const crypto = require('crypto');
const isHashed = (s) => /^h1\$[0-9a-f]{8}\$[0-9a-f]{64}$/.test(String(s == null ? '' : s).trim());
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const mac = (code, salt, pepper) => crypto.createHmac('sha256', pepper + salt).update(String(code), 'utf8').digest('hex');   // = Utilities.computeHmacSha256Signature(code, pepper + salt), as hex
function codeOk(stored, typed, pepper) {
  stored = String(stored == null ? '' : stored).trim(); typed = String(typed == null ? '' : typed).trim();
  if (!stored || !typed) return false;
  if (!isHashed(stored)) return same(stored, typed);
  if (!pepper) throw new Error('CODE_PEPPER is not set.');
  const p = stored.split('$');
  return same(p[2], mac(typed, p[1], pepper));
}
module.exports = { codeOk, isHashed, mac };
