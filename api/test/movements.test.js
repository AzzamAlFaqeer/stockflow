const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../src/app');
const { createMemoryRepo } = require('../src/repo.memory');
const { hashPassword, signToken } = require('../src/auth');

const SECRET = 'm'.repeat(32);
const users = ['admin', 'manager', 'viewer'].map((role, i) => ({ id: i + 1, username: role, role, passwordHash: hashPassword('x'.repeat(12)) }));

async function withServer(fn) {
  const repo = createMemoryRepo([{ id: 1, sku: 'A-1', name: 'Alpha', price: 10, quantity: 10 }], users);
  const server = createApp(repo, { authSecret: SECRET }).listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, body, as = 'manager') => {
    const headers = { 'content-type': 'application/json', authorization: 'Bearer ' + signToken({ sub: users.find((u) => u.role === as).id }, SECRET, 600) };
    const res = await fetch(base + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  try { await fn(call); } finally { server.close(); }
}

test('a movement records its type and who made it', () => withServer(async (call) => {
  await call('PATCH', '/products/1/stock', { delta: 5, reason: ' delivery ' });
  await call('PATCH', '/products/1/stock', { delta: -3, type: 'issue', reason: 'order 42' });
  const h = (await call('GET', '/products/1/history', undefined, 'viewer')).body;
  assert.deepEqual(h.map((m) => [m.type, m.delta, m.username]), [['issue', -3, 'manager'], ['receive', 5, 'manager']]);
  assert.equal(h[1].reason, 'delivery');
}));

test('movement types must match the sign of the delta, and adjust/count need a reason', () => withServer(async (call) => {
  const bad = [{ delta: -1, type: 'receive' }, { delta: 1, type: 'issue' }, { delta: 1, type: 'adjust' }, { delta: -1, type: 'count', reason: '  ' }, { delta: 1, type: 'bogus' }];
  for (const b of bad) assert.equal((await call('PATCH', '/products/1/stock', b)).status, 400, JSON.stringify(b));
  assert.equal((await call('PATCH', '/products/1/stock', { delta: -4, type: 'count', reason: 'recount' })).status, 200);
  assert.equal((await call('PATCH', '/products/1/stock', { delta: 2, type: 'adjust', reason: 'found a box' })).status, 200);
  assert.equal((await call('GET', '/products/1/history', undefined, 'viewer')).body.length, 2);
}));

test('a refused change leaves no movement and no audit row', () => withServer(async (call) => {
  assert.equal((await call('PATCH', '/products/1/stock', { delta: -99 })).status, 409);
  assert.equal((await call('GET', '/products/1/history')).body.length, 0);
  assert.equal((await call('GET', '/audit', undefined, 'admin')).body.length, 0);
}));

test('audit log records stock, product and user changes, admin only, newest first, pageable', () => withServer(async (call) => {
  await call('POST', '/products', { sku: 'N-1', name: 'New one', price: 1 });
  await call('PATCH', '/products/1/stock', { delta: 2, reason: 'delivery' });
  const made = await call('POST', '/users', { username: 'someone', password: 'a-long-password', role: 'viewer' }, 'admin');
  await call('PATCH', `/users/${made.body.id}`, { role: 'manager' }, 'admin');
  assert.equal((await call('GET', '/audit', undefined, 'manager')).status, 403);
  const log = (await call('GET', '/audit', undefined, 'admin')).body;
  assert.deepEqual(log.map((a) => a.action), ['user.update', 'user.create', 'stock.receive', 'product.create']);
  assert.equal(log[2].username, 'manager');
  assert.match(log[2].detail, /delta 2: delivery/);
  const page = (await call('GET', `/audit?limit=2&before=${log[1].id}`, undefined, 'admin')).body;
  assert.deepEqual(page.map((a) => a.action), ['stock.receive', 'product.create']);
  assert.deepEqual((await call('GET', '/audit?action=user.create', undefined, 'admin')).body.map((a) => a.action), ['user.create']);
  for (const q of ['limit=0', 'limit=999', 'before=abc']) assert.equal((await call('GET', `/audit?${q}`, undefined, 'admin')).status, 400, q);
}));

test('audit rows are not exposed or changeable through the API', () => withServer(async (call) => {
  for (const m of ['POST', 'PATCH', 'PUT']) assert.equal((await call(m, '/audit', {}, 'admin')).status, 404, m);
  assert.equal((await call('DELETE', '/audit', undefined, 'admin')).status, 404);
}));
