const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../src/app');
const { createMemoryRepo } = require('../src/repo.memory');
const { hashPassword } = require('../src/auth');

const SECRET = 's'.repeat(32);
const pw = (role) => `password-${role}`;

async function withServer(fn) {
  const users = ['admin', 'manager', 'viewer'].map((role, i) => ({ id: i + 1, username: role, role, passwordHash: hashPassword(pw(role)) }));
  const repo = createMemoryRepo([
    { id: 1, sku: 'A-1', name: 'Alpha', price: 10, quantity: 0 },
    { id: 2, sku: 'B-2', name: 'Beta', price: 20, quantity: 4 },
  ], users);
  const server = createApp(repo, { authSecret: SECRET }).listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, body, token) => {
    const headers = { 'content-type': 'application/json' };
    if (token) headers.authorization = 'Bearer ' + token;
    const res = await fetch(base + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  const login = async (u) => (await call('POST', '/auth/login', { username: u, password: pw(u) })).body.token;
  try { await fn(call, login); } finally { server.close(); }
}

test('archive: roles, zero-stock rule, hidden from lists/low-stock/valuation, history kept, restore', async () => {
  await withServer(async (call, login) => {
    const manager = await login('manager'); const viewer = await login('viewer'); const admin = await login('admin');

    assert.equal((await call('POST', '/products/1/archive')).status, 401);
    assert.equal((await call('POST', '/products/1/archive', undefined, viewer)).status, 403);
    assert.equal((await call('POST', '/products/abc/archive', undefined, manager)).status, 400);
    assert.equal((await call('POST', '/products/99/archive', undefined, manager)).status, 404);
    const stocked = await call('POST', '/products/2/archive', undefined, manager);
    assert.equal(stocked.status, 409);
    assert.match(stocked.body.error, /zero stock/);

    // Give product 1 a history first, so we can check it survives.
    assert.equal((await call('PATCH', '/products/1/stock', { delta: 3, type: 'receive' }, manager)).status, 200);
    assert.equal((await call('PATCH', '/products/1/stock', { delta: -3, type: 'issue', reason: 'sold' }, manager)).status, 200);

    const ok = await call('POST', '/products/1/archive', undefined, manager);
    assert.equal(ok.status, 200);
    assert.equal(ok.body.isArchived, true);
    // Archiving twice is harmless and is audited once.
    assert.equal((await call('POST', '/products/1/archive', undefined, manager)).status, 200);

    let list = (await call('GET', '/products', undefined, viewer)).body;
    assert.deepEqual(list.items.map((p) => p.sku), ['B-2']);
    assert.equal(list.total, 1);
    assert.deepEqual((await call('GET', '/products?archived=only', undefined, viewer)).body.items.map((p) => p.sku), ['A-1']);
    assert.equal((await call('GET', '/products?archived=include', undefined, viewer)).body.total, 2);
    assert.equal((await call('GET', '/products?archived=bogus', undefined, viewer)).status, 400);
    assert.ok(!(await call('GET', '/products/low-stock?threshold=100', undefined, viewer)).body.some((p) => p.sku === 'A-1'));
    const val = (await call('GET', '/reports/stock-valuation', undefined, viewer)).body;
    assert.equal(val.productCount, 1, 'archived product is not in the valuation');

    // History is still readable and the movement report still shows the product.
    assert.equal((await call('GET', '/products/1/history', undefined, viewer)).body.length, 2);
    const mv = (await call('GET', '/reports/movements', undefined, viewer)).body;
    assert.equal(mv.items.filter((m) => m.sku === 'A-1').length, 2);

    // Archived products cannot be edited or moved until restored.
    assert.equal((await call('PATCH', '/products/1', { name: 'New name' }, manager)).status, 409);
    const moved = await call('PATCH', '/products/1/stock', { delta: 1, type: 'receive' }, manager);
    assert.equal(moved.status, 409);
    assert.match(moved.body.error, /archived/);
    // The SKU stays reserved.
    assert.equal((await call('POST', '/products', { sku: 'A-1', name: 'Dup', price: 1 }, manager)).status, 409);

    const back = await call('POST', '/products/1/restore', undefined, manager);
    assert.equal(back.body.isArchived, false);
    assert.equal((await call('POST', '/products/1/restore', undefined, manager)).status, 200);
    assert.equal((await call('GET', '/products', undefined, viewer)).body.total, 2);
    assert.equal((await call('PATCH', '/products/1/stock', { delta: 1, type: 'receive' }, manager)).status, 200);

    const actions = (await call('GET', '/audit', undefined, admin)).body.map((a) => a.action);
    assert.equal(actions.filter((a) => a === 'product.archive').length, 1);
    assert.equal(actions.filter((a) => a === 'product.restore').length, 1);
  });
});
