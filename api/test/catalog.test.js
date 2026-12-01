const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../src/app');
const { createMemoryRepo } = require('../src/repo.memory');
const { hashPassword, signToken } = require('../src/auth');

const SECRET = 'c'.repeat(32);
const users = ['admin', 'manager', 'viewer'].map((role, i) => ({ id: i + 1, username: role, role, passwordHash: hashPassword('x'.repeat(12)) }));

async function withServer(fn) {
  const items = Array.from({ length: 12 }, (_, i) => ({ id: i + 1, sku: `P-${String(i + 1).padStart(2, '0')}`, name: `Item ${String.fromCharCode(65 + i)}`, price: (i + 1) * 2, quantity: (i + 1) * 3 }));
  const repo = createMemoryRepo(items, users);
  const server = createApp(repo, { authSecret: SECRET }).listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, body, as = 'manager') => {
    const headers = { 'content-type': 'application/json', authorization: 'Bearer ' + signToken({ sub: users.find((u) => u.role === as).id }, SECRET, 600) };
    const res = await fetch(base + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  try { await fn(call); } finally { server.close(); }
}

test('products are paged with a total, and page size is capped', () => withServer(async (call) => {
  const p1 = (await call('GET', '/products?pageSize=5')).body;
  assert.equal(p1.total, 12); assert.equal(p1.items.length, 5); assert.equal(p1.page, 1); assert.equal(p1.pageSize, 5);
  assert.equal((await call('GET', '/products?pageSize=5&page=3')).body.items.length, 2);
  assert.equal((await call('GET', '/products?pageSize=5&page=9')).body.items.length, 0);
  assert.equal((await call('GET', '/products')).body.pageSize, 25);
  for (const q of ['page=0', 'pageSize=101', 'pageSize=abc', 'page=-1', 'categoryId=x']) assert.equal((await call('GET', `/products?${q}`)).status, 400, q);
}));

test('sorting works in both directions and rejects unknown columns', () => withServer(async (call) => {
  assert.deepEqual((await call('GET', '/products?sort=quantity&dir=desc&pageSize=3')).body.items.map((p) => p.quantity), [36, 33, 30]);
  assert.deepEqual((await call('GET', '/products?sort=price&pageSize=2')).body.items.map((p) => p.price), [2, 4]);
  assert.equal((await call('GET', '/products?sort=name;drop')).status, 400);
  assert.equal((await call('GET', '/products?dir=sideways')).status, 400);
}));

test('categories: create, duplicate, assign, filter', () => withServer(async (call) => {
  assert.equal((await call('POST', '/categories', { name: 'Cables' }, 'viewer')).status, 403);
  const cat = await call('POST', '/categories', { name: 'Cables' });
  assert.equal(cat.status, 201);
  assert.equal((await call('POST', '/categories', { name: 'cables' })).status, 409);
  assert.equal((await call('POST', '/categories', { name: 'x' })).status, 400);
  assert.equal((await call('PATCH', '/products/1', { categoryId: cat.body.id })).body.categoryName, 'Cables');
  assert.equal((await call('PATCH', '/products/1', { categoryId: 999 })).status, 400);
  assert.deepEqual((await call('GET', `/products?categoryId=${cat.body.id}`)).body.items.map((p) => p.id), [1]);
  assert.deepEqual((await call('GET', '/categories', undefined, 'viewer')).body.map((c) => c.name), ['Cables']);
  const made = await call('POST', '/products', { sku: 'NEW-1', name: 'Categorised', price: 3, categoryId: cat.body.id, reorderLevel: 7 });
  assert.equal(made.status, 201); assert.equal(made.body.reorderLevel, 7);
  assert.equal((await call('POST', '/products', { sku: 'NEW-2', name: 'Bad cat', price: 3, categoryId: 999 })).status, 400);
}));

test('low stock uses each product\'s own reorder level, or an explicit threshold', () => withServer(async (call) => {
  assert.deepEqual((await call('GET', '/products/low-stock')).body.map((p) => p.id), [1]); // 3 <= default level 5
  await call('PATCH', '/products/5', { reorderLevel: 20 });  // quantity 15
  assert.deepEqual((await call('GET', '/products/low-stock')).body.map((p) => p.id), [1, 5]);
  assert.deepEqual((await call('GET', '/products/low-stock?threshold=7')).body.map((p) => p.id), [1, 2]);
  assert.equal((await call('GET', '/products/low-stock?threshold=-1')).status, 400);
}));

test('editing a product validates input, needs the manager role and is audited', () => withServer(async (call) => {
  assert.equal((await call('PATCH', '/products/2', { name: 'Renamed', price: 9.5 }, 'viewer')).status, 403);
  const ok = await call('PATCH', '/products/2', { name: ' Renamed ', price: 9.5 });
  assert.equal(ok.body.name, 'Renamed'); assert.equal(ok.body.price, 9.5); assert.equal(ok.body.sku, 'P-02');
  for (const bad of [{}, { name: 'x' }, { price: -1 }, { price: 1e12 }, { reorderLevel: 1.5 }, { reorderLevel: -1 }]) assert.equal((await call('PATCH', '/products/2', bad)).status, 400, JSON.stringify(bad));
  assert.equal((await call('PATCH', '/products/999', { name: 'Nope' })).status, 404);
  assert.equal((await call('PATCH', '/products/abc', { name: 'Nope' })).status, 400);
  const log = (await call('GET', '/audit?action=product.update', undefined, 'admin')).body;
  assert.equal(log.length, 1); assert.match(log[0].detail, /name, price/);
}));
