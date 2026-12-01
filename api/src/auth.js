// Authentication helpers with no extra dependencies: scrypt password hashes and HMAC-signed tokens.
const crypto = require('crypto');

const ROLES = ['viewer', 'manager', 'admin']; // each role includes everything the previous one can do
const roleRank = (r) => ROLES.indexOf(r);

// Format: scrypt$N$salt(base64)$hash(base64). N is stored so the cost can be raised later.
const SCRYPT_N = 16384;
function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 32, { N: SCRYPT_N });
  return `scrypt$${SCRYPT_N}$${salt.toString('base64')}$${hash.toString('base64')}`;
}
function verifyPassword(password, stored) {
  if (typeof stored !== 'string') return false;
  const [scheme, n, salt, hash] = stored.split('$');
  if (scheme !== 'scrypt' || !n || !salt || !hash) return false;
  const expected = Buffer.from(hash, 'base64');
  const actual = crypto.scryptSync(password, Buffer.from(salt, 'base64'), expected.length, { N: Number(n) });
  return crypto.timingSafeEqual(actual, expected);
}
// A hash to compare against when the user does not exist, so a missing user costs the same time as a wrong password.
const DUMMY_HASH = hashPassword(crypto.randomBytes(8).toString('hex'));

const b64 = (b) => Buffer.from(b).toString('base64url');
function signToken(payload, secret, ttlSeconds) {
  const body = b64(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + ttlSeconds }));
  const sig = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${sig}`;
}
function verifyToken(token, secret) {
  if (typeof token !== 'string') return null;
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const expected = crypto.createHmac('sha256', secret).update(body).digest();
  const given = Buffer.from(sig, 'base64url');
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString());
    return p.exp > Math.floor(Date.now() / 1000) ? p : null;
  } catch (_) { return null; }
}

// Express middleware. The token only carries the user id; the role and active flag are read from the
// repository on every request, so disabling a user or changing a role takes effect immediately.
function authenticate(repo, secret) {
  return async (req, res, next) => {
    const m = /^Bearer (.+)$/.exec(req.get('authorization') || '');
    const payload = m && verifyToken(m[1], secret);
    if (!payload) return res.status(401).json({ error: 'authentication required' });
    try {
      const user = await repo.getUser(payload.sub);
      if (!user || !user.isActive) return res.status(401).json({ error: 'authentication required' });
      req.user = { id: user.id, username: user.username, role: user.role };
      next();
    } catch (e) { next(e); }
  };
}
const requireRole = (minRole) => (req, res, next) =>
  roleRank(req.user.role) >= roleRank(minRole) ? next() : res.status(403).json({ error: 'insufficient role' });

module.exports = { ROLES, hashPassword, verifyPassword, DUMMY_HASH, signToken, verifyToken, authenticate, requireRole };
