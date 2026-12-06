'use strict';
/*
 * Customer sign-in: scrypt password hashes, random session tokens in an HttpOnly cookie
 * (only a SHA-256 of the token is stored), and password-reset tokens that expire after 1 hour.
 */
const crypto = require('crypto');

const SESSION_DAYS = 30;
const COOKIE = 'lam_sid';
const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(String(pw), salt, 32, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString('hex')}$${key.toString('hex')}`;
}
function verifyPassword(pw, stored) {
  const [alg, saltHex, keyHex] = String(stored || '').split('$');
  if (alg !== 'scrypt' || !saltHex || !keyHex) return false;
  const key = crypto.scryptSync(String(pw), Buffer.from(saltHex, 'hex'), 32, { N: 16384, r: 8, p: 1 });
  const want = Buffer.from(keyHex, 'hex');
  return want.length === key.length && crypto.timingSafeEqual(key, want);
}
// Used to spend the same time on unknown emails as on wrong passwords.
const DUMMY_HASH = hashPassword(crypto.randomBytes(12).toString('hex'));

function parseCookies(header) {
  const out = {};
  String(header || '').split(';').forEach((p) => {
    const i = p.indexOf('=');
    if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  });
  return out;
}

function createAuth(db, cfg) {
  const secure = cfg.baseUrl.startsWith('https://');
  const cookieAttrs = `Path=/; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`;

  function startSession(res, userId) {
    const token = crypto.randomBytes(32).toString('hex');
    const expires = new Date(Date.now() + SESSION_DAYS * 864e5);
    db.createSession(sha256(token), userId, expires.toISOString());
    res.append('Set-Cookie', `${COOKIE}=${token}; ${cookieAttrs}; Max-Age=${SESSION_DAYS * 86400}`);
  }
  function endSession(req, res) {
    const t = parseCookies(req.headers.cookie)[COOKIE];
    if (t) db.deleteSession(sha256(t));
    res.append('Set-Cookie', `${COOKIE}=; ${cookieAttrs}; Max-Age=0`);
  }
  /** Middleware: sets req.user when a valid session cookie is present. */
  function loadUser(req, res, next) {
    const t = parseCookies(req.headers.cookie)[COOKIE];
    req.user = t && /^[0-9a-f]{64}$/.test(t) ? db.sessionUser(sha256(t)) : null;
    next();
  }
  function requireUser(req, res, next) {
    if (!req.user) return res.status(401).json({ error: 'Please sign in.' });
    next();
  }
  /** State-changing JSON endpoints: only accept JSON bodies, which a cross-site form cannot send. */
  function requireJson(req, res, next) {
    if (!req.is('application/json')) return res.status(415).json({ error: 'Expected JSON.' });
    next();
  }
  function newResetToken(userId) {
    const token = crypto.randomBytes(32).toString('hex');
    db.setReset(userId, sha256(token), new Date(Date.now() + 3600e3).toISOString());
    return token;
  }
  const userByResetToken = (token) => (/^[0-9a-f]{64}$/.test(token) ? db.userByReset(sha256(token)) : null);

  return { startSession, endSession, loadUser, requireUser, requireJson, newResetToken, userByResetToken };
}

module.exports = { createAuth, hashPassword, verifyPassword, DUMMY_HASH, sha256 };
