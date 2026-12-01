const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../src/app');
const { createMemoryRepo } = require('../src/repo.memory');
const { hashPassword, signToken } = require('../src/auth');

const SECRET = 'c'.repeat(32);
const users = ['admin', 'manager', 'viewer'].map((role, i) => ({ id: i + 1, username: role, role, passwordHash: hashPassword('x'.repeat(12)) }));

// Prices and quantities chosen so the valuation math is easy to check by hand:
// item k costs k*2 and holds k*3, so its value is 6k^2 and the 12-item total is 3900.
async function withServer(fn) {
  const items = Array.from({ length: 12 }, (_, i) => ({ id: i + 1, sku: `P-${String(i + 1).padStart(2, '0')}`, name: `Item ${String.fromCharCode(65 + i)}`, price: (i + 1) * 2, quantity: (i + 1) * 3 }));
  const repo = createMemoryRepo(items, users);
  const server = createApp(repo, { authSecret: SECRET }).listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, body, as = 'viewer') => {
    const headers = { 'content-type': 'application/json', authorization: 'Bearer ' + signToken({ sub: users.find((u) => u.role === as).id }, SECRET, 600) };
    const res = await fetch(base + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch (_) {}
    return { status: res.status, body: json, text, headers: res.headers };
  };
  try { await fn(call, base); } finally { server.close(); }
}

test('stock valuation totals and category grouping are correct', () => withServer(async (call) => {
  const v = (await call('GET', '/reports/stock-valuation')).body;
  assert.equal(v.productCount, 12);
  assert.equal(v.totalQuantity, 3 * 78); // 3 * (1+..+12)
  assert.equal(v.totalValue, 3900);
  assert.equal(v.byCategory.length, 1);
  assert.equal(v.byCategory[0].categoryName, null);
  // Assign a category to items 1 and 2 (values 6 and 24, quantities 3 and 6).
  const c = (await call('POST', '/categories', { name: 'Cables' }, 'manager')).body;
  await call('PATCH', '/products/1', { categoryId: c.id }, 'manager');
  await call('PATCH', '/products/2', { categoryId: c.id }, 'manager');
  const v2 = (await call('GET', '/reports/stock-valuation')).body;
  assert.equal(v2.totalValue, 3900);
  const cables = v2.byCategory.find((g) => g.categoryName === 'Cables');
  assert.deepEqual({ productCount: cables.productCount, quantity: cables.quantity, value: cables.value }, { productCount: 2, quantity: 9, value: 30 });
  const rest = v2.byCategory.find((g) => g.categoryName === null);
  assert.equal(rest.value, 3900 - 30);
}));

test('movement report: range, type and product filters, summary', () => withServer(async (call) => {
  const today = new Date().toISOString().slice(0, 10);
  await call('PATCH', '/products/1/stock', { delta: 5 }, 'manager'); // receive +5
  await call('PATCH', '/products/1/stock', { delta: -2 }, 'manager'); // issue -2
  await call('PATCH', '/products/2/stock', { delta: 1, type: 'count', reason: 'found one' }, 'manager');
  const all = (await call('GET', `/reports/movements?from=${today}&to=${today}`)).body;
  assert.equal(all.items.length, 3);
  assert.deepEqual(all.summary.byType, { receive: { count: 1, delta: 5 }, issue: { count: 1, delta: -2 }, count: { count: 1, delta: 1 } });
  assert.equal(all.summary.totalIn, 6);
  assert.equal(all.summary.totalOut, 2);
  assert.equal(all.items[0].username, 'manager');
  assert.equal(all.items[0].sku, 'P-01');
  // Oldest first.
  assert.ok(all.items[0].createdAt <= all.items[2].createdAt);
  // Filters.
  assert.equal((await call('GET', '/reports/movements?type=issue')).body.items.length, 1);
  assert.equal((await call('GET', '/reports/movements?productId=2')).body.items.length, 1);
  assert.equal((await call('GET', '/reports/movements?productId=2&type=issue')).body.items.length, 0);
  // A range in the past holds nothing.
  assert.equal((await call('GET', '/reports/movements?from=2020-01-01&to=2020-01-31')).body.items.length, 0);
  // Bad input.
  for (const q of ['from=not-a-date', 'from=2026-02-30', 'from=2026-12-02&to=2026-12-01', 'type=bogus', 'limit=0', 'limit=501']) {
    assert.equal((await call('GET', `/reports/movements?${q}`)).status, 400, q);
  }
}));

test('reports need a token, and any role can read them', () => withServer(async (call, base) => {
  for (const role of ['viewer', 'manager', 'admin']) {
    assert.equal((await call('GET', '/reports/stock-valuation', undefined, role)).status, 200, role);
    assert.equal((await call('GET', '/reports/movements', undefined, role)).status, 200, role);
  }
  for (const p of ['/reports/stock-valuation', '/reports/movements', '/reports/stock-valuation.csv', '/reports/movements.csv']) {
    assert.equal((await fetch(base + p)).status, 401, p);
  }
}));

test('CSV export: valuation and movements, escaping, headers', () => withServer(async (call, base) => {
  const v = await call('GET', '/reports/stock-valuation.csv');
  assert.equal(v.status, 200);
  assert.match(v.headers.get('content-type'), /text\/csv/);
  assert.match(v.headers.get('content-disposition'), /attachment; filename="stock-valuation.csv"/);
  const lines = v.text.split('\r\n');
  assert.equal(lines[0], 'sku,name,category,quantity,unit_price,value'); // fetch().text() strips the BOM
  assert.equal(lines[1], 'P-01,Item A,,3,2.00,6.00');
  assert.equal(lines[13], 'TOTAL,,,234,,3900.00');
  assert.equal(lines.length, 15); // header + 12 items + TOTAL + trailing empty
  // The raw bytes start with the UTF-8 BOM, so Excel opens the file as UTF-8.
  const raw = new Uint8Array(await (await fetch(base + '/reports/stock-valuation.csv', { headers: { authorization: 'Bearer ' + signToken({ sub: users[0].id }, SECRET, 600) } })).arrayBuffer());
  assert.deepEqual([...raw.slice(0, 3)], [0xef, 0xbb, 0xbf]);
  // A name with a comma and a quote is quoted and doubled.
  await call('POST', '/products', { sku: 'TRICKY', name: 'Bolts, 3" long', price: 1, quantity: 2 }, 'manager');
  const v2 = await call('GET', '/reports/stock-valuation.csv');
  assert.ok(v2.text.includes('"Bolts, 3"" long"'), v2.text.split('\r\n').find((l) => l.includes('Bolts')));
  // Movements CSV.
  await call('PATCH', '/products/1/stock', { delta: 4 }, 'manager');
  const m = await call('GET', '/reports/movements.csv');
  assert.match(m.headers.get('content-disposition'), /movements\.csv/);
  const mlines = m.text.split('\r\n');
  assert.equal(mlines[0], 'at,sku,product,type,delta,reason,by');
  assert.equal(mlines.length, 3); // header + 1 movement + trailing empty
  assert.ok(mlines[1].endsWith(',P-01,Item A,receive,4,,manager'));
  // Bad range still 400 on the CSV route.
  assert.equal((await call('GET', '/reports/movements.csv?from=oops')).status, 400);
}));
