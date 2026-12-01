const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../src/app');
const { createMemoryRepo } = require('../src/repo.memory');
const { hashPassword, verifyPassword, signToken, verifyToken } = require('../src/auth');
const { createLimiter } = require('../src/ratelimit');

const SECRET = 's'.repeat(32);
const pw = (role) => `password-${role}`;
const seedUsers = () => ['admin', 'manager', 'viewer'].map((role, i) => ({ id: i + 1, username: role, role, passwordHash: hashPassword(pw(role)) }));

async function withServer(fn, opts = {}) {
  const repo = createMemoryRepo([{ id: 1, sku: 'A-1', name: 'Alpha', price: 10, quantity: 2 }], seedUsers());
  const server = createApp(repo, { authSecret: SECRET, ...opts }).listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, body, token) => {
    const headers = { 'content-type': 'application/json' };
    if (token) headers.authorization = 'Bearer ' + token;
    const res = await fetch(base + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, headers: res.headers, body: await res.json().catch(() => null) };
  };
  const login = async (username) => (await call('POST', '/auth/login', { username, password: pw(username) })).body.token;
  try { await fn(call, login); } finally { server.close(); }
}

test('password hashes verify, differ per call and reject wrong passwords', () => {
  const h1 = hashPassword('correct horse'); const h2 = hashPassword('correct horse');
  assert.notEqual(h1, h2);
  assert.ok(verifyPassword('correct horse', h1));
  assert.ok(!verifyPassword('wrong', h1));
  assert.ok(!verifyPassword('x', 'garbage'));
});

test('tokens verify, expire and reject tampering', () => {
  const t = signToken({ sub: 7 }, SECRET, 60);
  assert.equal(verifyToken(t, SECRET).sub, 7);
  assert.equal(verifyToken(t, 'o'.repeat(32)), null);
  assert.equal(verifyToken(t.slice(0, -2) + 'AA', SECRET), null);
  assert.equal(verifyToken(signToken({ sub: 7 }, SECRET, -1), SECRET), null);
  const [body, sig] = t.split('.');
  const forged = Buffer.from(JSON.stringify({ sub: 1, exp: 9999999999 })).toString('base64url');
  assert.equal(verifyToken(`${forged}.${sig}`, SECRET), null);
  assert.ok(body);
});

test('refuses to start without a long secret', () => {
  assert.throws(() => createApp(createMemoryRepo(), { authSecret: 'short' }));
});

test('every route except health and login needs a token', () => withServer(async (call) => {
  assert.equal((await call('GET', '/health')).status, 200);
  for (const [m, p] of [['GET', '/products'], ['GET', '/products/low-stock'], ['GET', '/products/1/history'], ['POST', '/products'], ['PATCH', '/products/1/stock'], ['GET', '/users'], ['GET', '/auth/me']]) {
    assert.equal((await call(m, p, m === 'GET' ? undefined : {})).status, 401, `${m} ${p}`);
  }
  assert.equal((await call('GET', '/products', undefined, 'garbage')).status, 401);
}));

test('login returns a token that works, and a wrong password or unknown user gets the same 401', () => withServer(async (call, login) => {
  const ok = await call('POST', '/auth/login', { username: 'viewer', password: pw('viewer') });
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.body.user, { id: 3, username: 'viewer', role: 'viewer' });
  assert.ok(!JSON.stringify(ok.body).includes('scrypt'));
  assert.equal((await call('GET', '/auth/me', undefined, ok.body.token)).body.username, 'viewer');
  const bad = await call('POST', '/auth/login', { username: 'viewer', password: 'nope' });
  const none = await call('POST', '/auth/login', { username: 'ghost', password: 'nope' });
  assert.equal(bad.status, 401);
  assert.deepEqual(bad.body, none.body);
  assert.equal((await call('POST', '/auth/login', { username: 5 })).status, 400);
  assert.ok(await login('admin'));
}));

test('roles: viewer reads, manager writes stock, only admin manages users', () => withServer(async (call, login) => {
  const [v, m, a] = [await login('viewer'), await login('manager'), await login('admin')];
  assert.equal((await call('GET', '/products', undefined, v)).status, 200);
  assert.equal((await call('POST', '/products', { sku: 'N-1', name: 'New one', price: 1 }, v)).status, 403);
  assert.equal((await call('PATCH', '/products/1/stock', { delta: 1 }, v)).status, 403);
  assert.equal((await call('PATCH', '/products/1/stock', { delta: 1 }, m)).status, 200);
  assert.equal((await call('POST', '/products', { sku: 'N-1', name: 'New one', price: 1 }, m)).status, 201);
  assert.equal((await call('GET', '/users', undefined, m)).status, 403);
  assert.equal((await call('GET', '/users', undefined, a)).status, 200);
  assert.ok(!JSON.stringify((await call('GET', '/users', undefined, a)).body).includes('scrypt'));
}));

test('admin creates, changes and disables users; a disabled user is locked out at once', () => withServer(async (call, login) => {
  const a = await login('admin');
  const made = await call('POST', '/users', { username: 'new.user', password: 'a-long-password', role: 'viewer' }, a);
  assert.equal(made.status, 201);
  assert.equal((await call('POST', '/users', { username: 'NEW.user', password: 'a-long-password', role: 'viewer' }, a)).status, 409);
  for (const bad of [{ username: 'x', password: 'a-long-password', role: 'viewer' }, { username: 'okname', password: 'short', role: 'viewer' }, { username: 'okname', password: 'a-long-password', role: 'root' }]) {
    assert.equal((await call('POST', '/users', bad, a)).status, 400);
  }
  const tok = (await call('POST', '/auth/login', { username: 'new.user', password: 'a-long-password' })).body.token;
  assert.equal((await call('GET', '/products', undefined, tok)).status, 200);
  assert.equal((await call('PATCH', `/users/${made.body.id}`, { role: 'manager' }, a)).body.role, 'manager');
  assert.equal((await call('PATCH', `/users/${made.body.id}`, { isActive: false }, a)).body.isActive, false);
  assert.equal((await call('GET', '/products', undefined, tok)).status, 401);
  assert.equal((await call('POST', '/auth/login', { username: 'new.user', password: 'a-long-password' })).status, 401);
  assert.equal((await call('PATCH', '/users/999', { role: 'viewer' }, a)).status, 404);
  assert.equal((await call('PATCH', `/users/${made.body.id}`, {}, a)).status, 400);
}));

test('the last active admin cannot be demoted or disabled', () => withServer(async (call, login) => {
  const a = await login('admin');
  assert.equal((await call('PATCH', '/users/1', { role: 'manager' }, a)).status, 409);
  assert.equal((await call('PATCH', '/users/1', { isActive: false }, a)).status, 409);
  assert.equal((await call('PATCH', '/users/1', { role: 'admin' }, a)).status, 200);
}));

test('login locks out after repeated failures, even for the right password', () => withServer(async (call) => {
  for (let i = 0; i < 5; i++) assert.equal((await call('POST', '/auth/login', { username: 'manager', password: 'bad' })).status, 401);
  assert.equal((await call('POST', '/auth/login', { username: 'manager', password: pw('manager') })).status, 429);
}));

test('general rate limit returns 429', () => withServer(async (call) => {
  let last;
  for (let i = 0; i < 4; i++) last = await call('GET', '/health');
  assert.equal(last.status, 429);
}, { apiLimiter: createLimiter({ max: 3, windowMs: 60000 }) }));

test('limiter window resets', () => {
  let t = 0; const l = createLimiter({ max: 1, windowMs: 100, now: () => t });
  assert.equal(l.hit('k'), false); assert.equal(l.hit('k'), true);
  t = 101; assert.equal(l.hit('k'), false);
});

test('CORS: no headers by default, origin and Authorization allowed when configured', async () => {
  await withServer(async (call) => assert.equal((await call('GET', '/health')).headers.get('access-control-allow-origin'), null));
  await withServer(async (call) => {
    const r = await call('GET', '/health');
    assert.equal(r.headers.get('access-control-allow-origin'), 'http://app.test');
    assert.match(r.headers.get('access-control-allow-headers'), /Authorization/);
  }, { corsOrigin: 'http://app.test' });
});
