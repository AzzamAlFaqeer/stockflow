const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../src/app');
const { createMemoryRepo } = require('../src/repo.memory');
const { hashPassword } = require('../src/auth');

const SECRET = 's'.repeat(32);
const pw = (role) => `password-${role}`;

async function withServer(fn) {
  const users = ['admin', 'manager', 'viewer'].map((role, i) => ({ id: i + 1, username: role, role, passwordHash: hashPassword(pw(role)) }));
  const repo = createMemoryRepo([], users);
  const server = createApp(repo, { authSecret: SECRET }).listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, body, token) => {
    const headers = { 'content-type': 'application/json' };
    if (token) headers.authorization = 'Bearer ' + token;
    const res = await fetch(base + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  try { await fn(call, repo); } finally { server.close(); }
}

test('change password: every role can change their own, old one stops working, audit has no secrets', async () => {
  await withServer(async (call, repo) => {
    const login = async (u, p) => call('POST', '/auth/login', { username: u, password: p });
    const token = (await login('viewer', pw('viewer'))).body.token;

    assert.equal((await call('POST', '/auth/change-password', { currentPassword: 'x', newPassword: 'another-long-pw' })).status, 401);
    assert.equal((await call('POST', '/auth/change-password', {}, token)).status, 400);
    assert.equal((await call('POST', '/auth/change-password', { currentPassword: pw('viewer'), newPassword: 'short' }, token)).status, 400);
    assert.equal((await call('POST', '/auth/change-password', { currentPassword: pw('viewer'), newPassword: pw('viewer') }, token)).status, 400);
    const wrong = await call('POST', '/auth/change-password', { currentPassword: 'not-the-password', newPassword: 'another-long-pw' }, token);
    assert.equal(wrong.status, 403, 'wrong current password must not look like an expired session');

    const ok = await call('POST', '/auth/change-password', { currentPassword: pw('viewer'), newPassword: 'another-long-pw' }, token);
    assert.equal(ok.status, 200);
    assert.equal((await login('viewer', pw('viewer'))).status, 401);
    assert.equal((await login('viewer', 'another-long-pw')).status, 200);
    // other accounts are untouched
    assert.equal((await login('manager', pw('manager'))).status, 200);

    const adminToken = (await login('admin', pw('admin'))).body.token;
    const audit = (await call('GET', '/audit', undefined, adminToken)).body;
    const entry = audit.find((a) => a.action === 'user.password');
    assert.ok(entry);
    assert.ok(!JSON.stringify(entry).includes('another-long-pw'));
    assert.ok(!JSON.stringify(entry).includes(pw('viewer')));
  });
});

test('change password: repeated wrong current passwords lock out further attempts', async () => {
  await withServer(async (call) => {
    const token = (await call('POST', '/auth/login', { username: 'manager', password: pw('manager') })).body.token;
    let last;
    for (let i = 0; i < 12; i++) last = await call('POST', '/auth/change-password', { currentPassword: 'bad-bad-bad', newPassword: 'another-long-pw' }, token);
    assert.equal(last.status, 429);
    // even the right password is refused while blocked
    assert.equal((await call('POST', '/auth/change-password', { currentPassword: pw('manager'), newPassword: 'another-long-pw' }, token)).status, 429);
  });
});
