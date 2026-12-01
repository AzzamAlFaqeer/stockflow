// Runs only when DB_SERVER is set (a SQL Server with database/schema.sql applied).
// Example: DB_SERVER=localhost DB_USER=sa DB_PASSWORD=... DB_TRUST_CERT=true npm test
const { test } = require('node:test');
const assert = require('node:assert/strict');
const skip = process.env.DB_SERVER ? false : 'DB_SERVER not set (needs a real SQL Server)';

async function repo() {
  const { createMssqlRepo } = require('../src/repo.mssql');
  return createMssqlRepo({
    server: process.env.DB_SERVER, database: process.env.DB_NAME || 'stockflow',
    user: process.env.DB_USER, password: process.env.DB_PASSWORD,
    options: { encrypt: process.env.DB_ENCRYPT !== 'false', trustServerCertificate: process.env.DB_TRUST_CERT === 'true' },
  });
}

test('sql: create, duplicate sku, adjust stock and history', { skip }, async () => {
  const r = await repo();
  const sku = 'IT-' + Date.now();
  const p = await r.create({ sku, name: 'Integration item', price: 9.5, quantity: 4 });
  await assert.rejects(r.create({ sku, name: 'dup', price: 1, quantity: 0 }), (e) => e.status === 409);
  const after = await r.adjustStock(p.id, 3, { reason: 'test delivery' });
  assert.equal(after.quantity, 7);
  await assert.rejects(r.adjustStock(p.id, -100), (e) => e.status === 409);
  await assert.rejects(r.adjustStock(999999999, 1), (e) => e.status === 404);
  const h = await r.history(p.id);
  assert.equal(h.length, 1); // the failed adjustment must not leave a history row
  assert.equal(h[0].delta, 3);
  assert.equal(h[0].reason, 'test delivery');
});

test('sql: search is parameterised (quote in query is harmless)', { skip }, async () => {
  const r = await repo();
  const rows = await r.list({ q: "'; DROP TABLE dbo.Products; --" });
  assert.ok(Array.isArray(rows.items));
  assert.equal(rows.total, 0);
  assert.ok((await r.list({})).total >= 0);
});

test('sql: % and _ in a search match literally, not as wildcards', { skip }, async () => {
  const r = await repo();
  const tag = 'W' + Date.now();
  await r.create({ sku: tag + '-A', name: tag + ' 50% off', price: 1, quantity: 1 });
  await r.create({ sku: tag + '-B', name: tag + ' 50x off', price: 1, quantity: 1 });
  assert.equal((await r.list({ q: tag + ' 50%' })).total, 1);
  assert.equal((await r.list({ q: tag + ' 5_ off' })).total, 0);
});

test('sql: users - create, duplicate username, case-insensitive lookup, last-admin guard', { skip }, async () => {
  const r = await repo();
  const name = 'it-' + Date.now();
  const u = await r.createUser({ username: name, passwordHash: 'scrypt$x$y$z', role: 'admin' });
  assert.equal(u.role, 'admin');
  await assert.rejects(r.createUser({ username: name.toUpperCase(), passwordHash: 'h', role: 'viewer' }), (e) => e.status === 409);
  const found = await r.findUserByUsername(name);
  assert.equal(found.id, u.id);
  assert.equal(found.passwordHash, 'scrypt$x$y$z');
  assert.equal((await r.getUser(u.id)).passwordHash, undefined);
  const second = await r.createUser({ username: name + '-b', passwordHash: 'h', role: 'viewer' });
  assert.equal((await r.updateUser(second.id, { role: 'manager' })).role, 'manager');
  await assert.rejects(r.updateUser(999999999, { role: 'viewer' }), (e) => e.status === 404);
  // Demoting an admin works while another active admin exists, and is refused for the last one.
  const admins = (await r.listUsers()).filter((x) => x.role === 'admin' && x.isActive);
  for (const a of admins.slice(1)) await r.updateUser(a.id, { isActive: false });
  await assert.rejects(r.updateUser(admins[0].id, { isActive: false }), (e) => e.status === 409);
});

test('sql: movements record type and user; audit log is append-only', { skip }, async () => {
  const r = await repo();
  const u = await r.createUser({ username: 'mv-' + Date.now(), passwordHash: 'h', role: 'manager' });
  const p = await r.create({ sku: 'MV-' + Date.now(), name: 'Movement item', price: 2, quantity: 5 });
  await r.adjustStock(p.id, -2, { type: 'count', reason: 'recount', userId: u.id });
  const h = await r.history(p.id);
  assert.equal(h[0].type, 'count');
  assert.equal(h[0].username, u.username);
  const audit = await r.listAudit({ limit: 5, action: 'stock.count' });
  assert.ok(audit.some((a) => a.entityId === p.id && a.userId === u.id));
  await r.addAudit({ userId: u.id, action: 'test.note', entityType: 'user', entityId: u.id, detail: 'x' });
  const sql = require('mssql');
  const pool = await new sql.ConnectionPool({
    server: process.env.DB_SERVER, database: process.env.DB_NAME || 'stockflow', user: process.env.DB_USER, password: process.env.DB_PASSWORD,
    options: { encrypt: process.env.DB_ENCRYPT !== 'false', trustServerCertificate: process.env.DB_TRUST_CERT === 'true' },
  }).connect();
  await assert.rejects(pool.request().query("UPDATE dbo.AuditLog SET Detail = 'tampered'"), /append-only/);
  await assert.rejects(pool.request().query('DELETE FROM dbo.StockMovements'), /append-only/);
  await pool.close();
});

test('sql: categories, reorder level, paging, sorting and low stock', { skip }, async () => {
  const r = await repo();
  const tag = 'PG' + Date.now();
  const cat = await r.createCategory(tag);
  await assert.rejects(r.createCategory(tag.toLowerCase()), (e) => e.status === 409);
  for (let i = 1; i <= 3; i++) await r.create({ sku: `${tag}-${i}`, name: `${tag} item ${i}`, price: i, quantity: i * 10, categoryId: cat.id, reorderLevel: i === 1 ? 15 : 1 });
  await assert.rejects(r.create({ sku: tag + '-X', name: 'bad cat', price: 1, quantity: 1, categoryId: 999999999 }), (e) => e.status === 400);
  const page = await r.list({ q: tag, sort: 'quantity', dir: 'desc', page: 1, pageSize: 2 });
  assert.equal(page.total, 3);
  assert.deepEqual(page.items.map((p) => p.quantity), [30, 20]);
  assert.equal(page.items[0].categoryName, tag);
  assert.equal((await r.list({ q: tag, categoryId: cat.id, page: 2, pageSize: 2 })).items.length, 1);
  const low = await r.lowStock();
  assert.ok(low.some((p) => p.sku === tag + '-1'));   // 10 <= its reorder level 15
  assert.ok(!low.some((p) => p.sku === tag + '-2'));  // 20 > 1
  const p1 = low.find((p) => p.sku === tag + '-1');
  assert.equal((await r.updateProduct(p1.id, { reorderLevel: 2, name: 'Renamed' })).name, 'Renamed');
  await assert.rejects(r.updateProduct(999999999, { name: 'Nope' }), (e) => e.status === 404);
});

test('sql: valuation and movement report', { skip }, async () => {
  const r = await repo();
  const tag = 'RP' + Date.now();
  const u = await r.createUser({ username: tag.toLowerCase(), passwordHash: 'h', role: 'viewer' });
  const a = await r.create({ sku: tag + '-A', name: tag + ' A', price: 2.5, quantity: 4 });
  await r.create({ sku: tag + '-B', name: tag + ' B', price: 1, quantity: 10 });
  const val = await r.valuation();
  const mine = val.filter((p) => p.sku.startsWith(tag));
  assert.equal(mine.length, 2);
  assert.ok(val.every((p) => 'categoryName' in p && 'reorderLevel' in p));
  await r.adjustStock(a.id, -1, { type: 'issue', userId: u.id });
  const now = new Date();
  const mv = await r.movements({ from: new Date(now.getTime() - 60000), toExclusive: new Date(now.getTime() + 60000), productId: a.id });
  assert.equal(mv.length, 1);
  assert.equal(mv[0].sku, tag + '-A');
  assert.equal(mv[0].username, u.username);
  assert.equal((await r.movements({ from: new Date(0), toExclusive: new Date(now.getTime() - 60000) })).length, 0);
});

test('sql: setPassword changes the stored hash and 404s for a missing user', { skip }, async () => {
  const r = await repo();
  const name = 'pw' + Date.now();
  const u = await r.createUser({ username: name, passwordHash: 'old-hash', role: 'viewer' });
  await r.setPassword(u.id, 'new-hash');
  assert.equal((await r.findUserByUsername(name)).passwordHash, 'new-hash');
  await assert.rejects(r.setPassword(999999999, 'x'), (e) => e.status === 404);
});

test('sql: archive - zero-stock rule, hidden from list/low-stock/valuation, history kept, edits blocked, restore', { skip }, async () => {
  const r = await repo();
  const sku = 'AR-' + Date.now();
  const p = await r.create({ sku, name: 'Archive me', price: 3, quantity: 2, reorderLevel: 100 });
  assert.equal(p.isArchived, false);
  await assert.rejects(r.setArchived(p.id, true), (e) => e.status === 409 && /zero stock/.test(e.message));
  await assert.rejects(r.setArchived(999999999, true), (e) => e.status === 404);

  await r.adjustStock(p.id, -2, { type: 'issue', reason: 'sold out' });
  const archived = await r.setArchived(p.id, true);
  assert.equal(archived.isArchived, true);
  assert.equal((await r.setArchived(p.id, true)).isArchived, true); // idempotent

  const names = async (opts) => (await r.list({ q: sku, ...opts })).items.map((x) => x.sku);
  assert.deepEqual(await names({}), []);
  assert.deepEqual(await names({ archived: 'only' }), [sku]);
  assert.deepEqual(await names({ archived: 'include' }), [sku]);
  assert.ok(!(await r.lowStock(1000000)).some((x) => x.sku === sku));
  assert.ok(!(await r.valuation()).some((x) => x.sku === sku));
  assert.equal((await r.history(p.id)).length, 1);

  await assert.rejects(r.updateProduct(p.id, { name: 'x' }), (e) => e.status === 409 && /archived/.test(e.message));
  await assert.rejects(r.adjustStock(p.id, 1), (e) => e.status === 409 && /archived/.test(e.message));
  assert.equal((await r.history(p.id)).length, 1, 'the refused change left no movement row');
  await assert.rejects(r.create({ sku, name: 'dup', price: 1, quantity: 0 }), (e) => e.status === 409);

  const back = await r.setArchived(p.id, false);
  assert.equal(back.isArchived, false);
  assert.deepEqual(await names({}), [sku]);
  assert.equal((await r.adjustStock(p.id, 5, { type: 'receive' })).quantity, 5);
});
