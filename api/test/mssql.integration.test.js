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
  const rows = await r.list("'; DROP TABLE dbo.Products; --");
  assert.ok(Array.isArray(rows));
  assert.ok((await r.list('')).length >= 0);
});

test('sql: % and _ in a search match literally, not as wildcards', { skip }, async () => {
  const r = await repo();
  const tag = 'W' + Date.now();
  await r.create({ sku: tag + '-A', name: tag + ' 50% off', price: 1, quantity: 1 });
  await r.create({ sku: tag + '-B', name: tag + ' 50x off', price: 1, quantity: 1 });
  assert.equal((await r.list(tag + ' 50%')).length, 1);
  assert.equal((await r.list(tag + ' 5_ off')).length, 0);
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
