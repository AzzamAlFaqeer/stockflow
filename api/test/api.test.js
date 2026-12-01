const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../src/app');
const { createMemoryRepo } = require('../src/repo.memory');
const { hashPassword, signToken } = require('../src/auth');

const SECRET = 'x'.repeat(32);
const users = ['admin', 'manager', 'viewer'].map((role, i) => ({ id: i + 1, username: role, role, passwordHash: hashPassword('password-' + role) }));

async function withServer(fn) {
  const repo = createMemoryRepo([
    { id: 1, sku: 'A-1', name: 'Alpha', price: 10, quantity: 2 },
    { id: 2, sku: 'B-1', name: 'Beta', price: 20, quantity: 50 },
  ], users);
  const server = createApp(repo, { authSecret: SECRET, corsOrigin: 'http://app.test' }).listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  // Calls as the manager by default; pass a role name, or null for no token.
  const call = async (method, path, body, as = 'manager') => {
    const headers = { 'content-type': 'application/json' };
    if (as) headers.authorization = 'Bearer ' + signToken({ sub: users.find((u) => u.role === as).id }, SECRET, 600);
    const res = await fetch(base + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, body: res.status === 204 ? null : await res.json() };
  };
  try { await fn(call, base); } finally { server.close(); }
}

test('lists products and searches by name or sku', () => withServer(async (call) => {
  assert.equal((await call('GET', '/products')).body.items.length, 2);
  assert.deepEqual((await call('GET', '/products?q=alp')).body.items.map((p) => p.sku), ['A-1']);
}));

test('creates a product and rejects a duplicate sku', () => withServer(async (call) => {
  const ok = await call('POST', '/products', { sku: 'C-1', name: 'Gamma', price: 5 });
  assert.equal(ok.status, 201);
  assert.equal(ok.body.quantity, 0);
  assert.equal((await call('POST', '/products', { sku: 'c-1', name: 'Again', price: 5 })).status, 409);
}));

test('validates product input', () => withServer(async (call) => {
  for (const bad of [{}, { sku: 'x', name: 'Gamma', price: 1 }, { sku: 'OK-1', name: 'G', price: 1 }, { sku: 'OK-1', name: 'Gamma', price: -1 }, { sku: 'OK-1', name: 'Gamma', price: 1, quantity: 1.5 }]) {
    assert.equal((await call('POST', '/products', bad)).status, 400, JSON.stringify(bad));
  }
}));

test('adjusts stock and blocks going below zero', () => withServer(async (call) => {
  assert.equal((await call('PATCH', '/products/1/stock', { delta: 3 })).body.quantity, 5);
  const r = await call('PATCH', '/products/1/stock', { delta: -10 });
  assert.equal(r.status, 409);
  assert.equal((await call('PATCH', '/products/99/stock', { delta: 1 })).status, 404);
  assert.equal((await call('PATCH', '/products/1/stock', { delta: 0 })).status, 400);
}));

test('low-stock report', () => withServer(async (call) => {
  assert.deepEqual((await call('GET', '/products/low-stock?threshold=5')).body.map((p) => p.sku), ['A-1']);
  assert.equal((await call('GET', '/products/low-stock?threshold=abc')).status, 400);
}));

test('answers CORS preflight with 204 and no token', () => withServer(async (call) => {
  const res = await call('OPTIONS', '/products', undefined, null);
  assert.equal(res.status, 204);
}));

test('records stock movements and returns them newest first', () => withServer(async (call) => {
  await call('PATCH', '/products/1/stock', { delta: 5, reason: 'delivery' });
  await call('PATCH', '/products/1/stock', { delta: -2 });
  const h = await call('GET', '/products/1/history');
  assert.equal(h.status, 200);
  assert.deepEqual(h.body.map((m) => m.delta), [-2, 5]);
  assert.equal(h.body[1].reason, 'delivery');
  assert.equal(h.body[0].reason, null);
}));

test('history rejects bad input and unknown products', () => withServer(async (call) => {
  assert.equal((await call('GET', '/products/999/history')).status, 404);
  assert.equal((await call('GET', '/products/abc/history')).status, 400);
  assert.equal((await call('GET', '/products/1/history?limit=0')).status, 400);
  await call('PATCH', '/products/1/stock', { delta: -99 }); // fails: not enough stock
  assert.deepEqual((await call('GET', '/products/1/history')).body, []);
}));

test('out-of-range numbers give a 400 instead of reaching the database', () => withServer(async (call) => {
  assert.equal((await call('POST', '/products', { sku: 'BIG-1', name: 'Too pricey', price: 1e12 })).status, 400);
  assert.equal((await call('POST', '/products', { sku: 'BIG-2', name: 'Too many', price: 1, quantity: 3e9 })).status, 400);
  assert.equal((await call('PATCH', '/products/2/stock', { delta: 3e9 })).status, 400);
}));

test('malformed JSON gets a JSON 400 with no stack trace', () => withServer(async (call, base) => {
  const res = await fetch(base + '/products', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{bad json' });
  assert.equal(res.status, 400);
  const text = await res.text();
  assert.deepEqual(JSON.parse(text), { error: 'invalid JSON' });
}));
