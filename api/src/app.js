const express = require('express');
const { validateProduct, validateProductUpdate, validateCategory, validateDelta, validateNewUser, validateNewPassword, validateUserUpdate, MOVEMENT_TYPES } = require('./validate');
const { dayRange, toCsv, round2 } = require('./reports');
const { hashPassword, verifyPassword, DUMMY_HASH, signToken, authenticate, requireRole } = require('./auth');
const { createLimiter } = require('./ratelimit');

// The repository is injected, so the same routes run on SQL Server in production
// and on an in-memory store in tests.
function createApp(repo, opts = {}) {
  const secret = opts.authSecret;
  if (typeof secret !== 'string' || secret.length < 32) throw new Error('authSecret must be a string of at least 32 characters');
  const tokenTtl = opts.tokenTtlSeconds || 8 * 60 * 60;
  const corsOrigin = opts.corsOrigin; // undefined: no CORS headers at all (same-origin only)
  const loginLimiter = opts.loginLimiter || createLimiter({ max: 5, windowMs: 15 * 60 * 1000 });
  const apiLimiter = opts.apiLimiter || createLimiter({ max: 600, windowMs: 15 * 60 * 1000 });
  const app = express();
  app.set('trust proxy', opts.trustProxy ?? false);
  // Allow the Flutter web build (served from another origin) to call the API.
  app.use((req, res, next) => {
    if (corsOrigin) {
      res.set('Access-Control-Allow-Origin', corsOrigin);
      res.set('Vary', 'Origin');
      res.set('Access-Control-Allow-Methods', 'GET,POST,PATCH,OPTIONS');
      res.set('Access-Control-Allow-Headers', 'Content-Type,Authorization');
    }
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });
  app.use((req, res, next) => (apiLimiter.hit(req.ip) ? res.status(429).json({ error: 'too many requests' }) : next()));
  app.use(express.json({ limit: '10kb' }));

  const wrap = (fn) => (req, res) => fn(req, res).catch((e) => {
    if (e.status) return res.status(e.status).json({ error: e.message });
    console.error(e);
    res.status(500).json({ error: 'internal error' });
  });

  app.get('/health', (_req, res) => res.json({ ok: true }));

  // Login. Failed attempts are counted per client address and username, so one account cannot be hammered
  // and one address cannot spray many accounts.
  app.post('/auth/login', wrap(async (req, res) => {
    const { username, password } = req.body || {};
    if (typeof username !== 'string' || typeof password !== 'string' || username.length > 40 || password.length > 200) {
      return res.status(400).json({ error: 'username and password are required' });
    }
    const keys = [`ip:${req.ip}`, `user:${username.toLowerCase()}`];
    if (keys.some((k) => loginLimiter.isBlocked(k))) return res.status(429).json({ error: 'too many failed attempts, try again later' });
    const user = await repo.findUserByUsername(username);
    const ok = verifyPassword(password, user ? user.passwordHash : DUMMY_HASH) && !!user && user.isActive;
    if (!ok) {
      keys.forEach((k) => loginLimiter.hit(k));
      return res.status(401).json({ error: 'invalid username or password' });
    }
    loginLimiter.reset(`user:${username.toLowerCase()}`);
    res.json({ token: signToken({ sub: user.id }, secret, tokenTtl), expiresIn: tokenTtl, user: { id: user.id, username: user.username, role: user.role } });
  }));

  // Everything below needs a valid token.
  app.use(authenticate(repo, secret));
  const viewer = requireRole('viewer');
  const manager = requireRole('manager');
  const admin = requireRole('admin');

  // Audit log, admin only. Newest first; page with ?before=<last id seen>.
  app.get('/audit', admin, wrap(async (req, res) => {
    const limit = req.query.limit === undefined ? 50 : Number(req.query.limit);
    const before = req.query.before === undefined ? undefined : Number(req.query.before);
    if (!Number.isInteger(limit) || limit < 1 || limit > 200) return res.status(400).json({ error: 'limit must be an integer from 1 to 200' });
    if (before !== undefined && (!Number.isInteger(before) || before < 1)) return res.status(400).json({ error: 'before must be a positive integer' });
    const action = typeof req.query.action === 'string' && req.query.action.length <= 40 ? req.query.action : undefined;
    res.json(await repo.listAudit({ limit, before, action }));
  }));

  app.get('/auth/me', (req, res) => res.json(req.user));

  // Self-service password change. Wrong current passwords count toward the same lockout as login, and answer
  // 403 (not 401) so a client does not mistake it for an expired session. Tokens are stateless, so tokens
  // issued earlier stay valid until they expire (see PROJECT_STATUS).
  app.post('/auth/change-password', wrap(async (req, res) => {
    const { currentPassword, newPassword } = req.body || {};
    if (typeof currentPassword !== 'string' || typeof newPassword !== 'string' || currentPassword.length > 200) {
      return res.status(400).json({ error: 'currentPassword and newPassword are required' });
    }
    const pwErr = validateNewPassword(newPassword);
    if (pwErr) return res.status(400).json({ error: pwErr });
    if (newPassword === currentPassword) return res.status(400).json({ error: 'new password must differ from the current one' });
    const key = `pw:${req.user.id}`;
    if (loginLimiter.isBlocked(key)) return res.status(429).json({ error: 'too many failed attempts, try again later' });
    const user = await repo.findUserByUsername(req.user.username);
    if (!user || !verifyPassword(currentPassword, user.passwordHash)) {
      loginLimiter.hit(key);
      return res.status(403).json({ error: 'current password is wrong' });
    }
    loginLimiter.reset(key);
    await repo.setPassword(req.user.id, hashPassword(newPassword));
    await repo.addAudit({ userId: req.user.id, action: 'user.password', entityType: 'user', entityId: req.user.id, detail: req.user.username });
    res.json({ ok: true });
  }));

  app.get('/users', admin, wrap(async (_req, res) => res.json(await repo.listUsers())));
  app.post('/users', admin, wrap(async (req, res) => {
    const err = validateNewUser(req.body);
    if (err) return res.status(400).json({ error: err });
    const u = await repo.createUser({ username: req.body.username, passwordHash: hashPassword(req.body.password), role: req.body.role });
    await repo.addAudit({ userId: req.user.id, action: 'user.create', entityType: 'user', entityId: u.id, detail: `${u.username} (${u.role})` });
    res.status(201).json(u);
  }));
  app.patch('/users/:id', admin, wrap(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'invalid id' });
    const err = validateUserUpdate(req.body);
    if (err) return res.status(400).json({ error: err });
    const u = await repo.updateUser(id, { role: req.body.role, isActive: req.body.isActive });
    await repo.addAudit({ userId: req.user.id, action: 'user.update', entityType: 'user', entityId: id, detail: `${u.username}: role ${u.role}, active ${u.isActive}` });
    res.json(u);
  }));

  const SORTS = ['name', 'sku', 'quantity', 'price'];
  const intParam = (v, def, min, max) => (v === undefined ? def : (/^\d+$/.test(v) && Number(v) >= min && Number(v) <= max ? Number(v) : null));
  // Paged list: { items, total, page, pageSize }. Filters: q, categoryId. Sort: sort=name|sku|quantity|price, dir=asc|desc.
  app.get('/products', viewer, wrap(async (req, res) => {
    const { q, sort = 'name', dir = 'asc', archived = 'exclude' } = req.query;
    if (!['exclude', 'include', 'only'].includes(archived)) return res.status(400).json({ error: 'archived must be exclude, include or only' });
    const page = intParam(req.query.page, 1, 1, 1000000);
    const pageSize = intParam(req.query.pageSize, 25, 1, 100);
    const categoryId = intParam(req.query.categoryId, undefined, 1, 2147483647);
    if (page === null || pageSize === null || categoryId === null) return res.status(400).json({ error: 'page, pageSize (1-100) and categoryId must be positive integers' });
    if (!SORTS.includes(sort) || !['asc', 'desc'].includes(dir)) return res.status(400).json({ error: `sort must be one of ${SORTS.join(', ')}; dir asc or desc` });
    const out = await repo.list({ q: typeof q === 'string' ? q.slice(0, 100) : '', categoryId, sort, dir, page, pageSize, archived });
    res.json({ ...out, page, pageSize });
  }));

  app.get('/categories', viewer, wrap(async (_req, res) => res.json(await repo.listCategories())));

  // Reports, read-only for any signed-in role.
  // Stock valuation: value of what is on the shelves right now, grouped by category.
  app.get('/reports/stock-valuation', viewer, wrap(async (_req, res) => {
    const items = await repo.valuation();
    const groups = new Map();
    for (const p of items) {
      const key = p.categoryId ?? 0;
      const g = groups.get(key) || { categoryId: p.categoryId, categoryName: p.categoryName, productCount: 0, quantity: 0, value: 0 };
      g.productCount += 1; g.quantity += p.quantity; g.value = round2(g.value + p.price * p.quantity);
      groups.set(key, g);
    }
    const byCategory = [...groups.values()].sort((a, b) => (a.categoryName || '').localeCompare(b.categoryName || ''));
    res.json({
      productCount: items.length,
      totalQuantity: items.reduce((s, p) => s + p.quantity, 0),
      totalValue: round2(items.reduce((s, p) => s + p.price * p.quantity, 0)),
      byCategory,
    });
  }));

  // Movement report for a date range (whole UTC days), oldest first, with a small summary.
  const movementQuery = (req) => {
    const range = dayRange(req.query);
    if (range.error) return range;
    const limit = intParam(req.query.limit, 500, 1, 500);
    const productId = intParam(req.query.productId, undefined, 1, 2147483647);
    const { type } = req.query;
    if (limit === null || productId === null) return { error: 'limit (1-500) and productId must be positive integers' };
    if (type !== undefined && !MOVEMENT_TYPES.includes(type)) return { error: `type must be one of ${MOVEMENT_TYPES.join(', ')}` };
    return { range, opts: { from: range.from, toExclusive: range.toExclusive, type, productId, limit } };
  };
  const summarize = (items) => {
    const byType = {};
    for (const m of items) {
      const t = byType[m.type] || { count: 0, delta: 0 };
      t.count += 1; t.delta += m.delta;
      byType[m.type] = t;
    }
    return { count: items.length, totalIn: items.filter((m) => m.delta > 0).reduce((s, m) => s + m.delta, 0), totalOut: -items.filter((m) => m.delta < 0).reduce((s, m) => s + m.delta, 0), byType };
  };
  app.get('/reports/movements', viewer, wrap(async (req, res) => {
    const q = movementQuery(req);
    if (q.error) return res.status(400).json({ error: q.error });
    const items = await repo.movements(q.opts);
    res.json({ from: q.range.fromDay, to: q.range.toDay, items, summary: summarize(items) });
  }));

  // The same two reports as CSV downloads.
  const sendCsv = (res, name, csv) => {
    res.set('Content-Type', 'text/csv; charset=utf-8');
    res.set('Content-Disposition', `attachment; filename="${name}"`);
    res.send(csv);
  };
  app.get('/reports/stock-valuation.csv', viewer, wrap(async (_req, res) => {
    const items = await repo.valuation();
    const rows = items.map((p) => [p.sku, p.name, p.categoryName ?? '', p.quantity, p.price.toFixed(2), round2(p.price * p.quantity).toFixed(2)]);
    rows.push(['TOTAL', '', '', items.reduce((s, p) => s + p.quantity, 0), '', round2(items.reduce((s, p) => s + p.price * p.quantity, 0)).toFixed(2)]);
    sendCsv(res, 'stock-valuation.csv', toCsv(['sku', 'name', 'category', 'quantity', 'unit_price', 'value'], rows));
  }));
  app.get('/reports/movements.csv', viewer, wrap(async (req, res) => {
    const q = movementQuery(req);
    if (q.error) return res.status(400).json({ error: q.error });
    const items = await repo.movements(q.opts);
    const rows = items.map((m) => [m.createdAt, m.sku ?? '', m.productName ?? '', m.type, m.delta, m.reason ?? '', m.username ?? '']);
    sendCsv(res, 'movements.csv', toCsv(['at', 'sku', 'product', 'type', 'delta', 'reason', 'by'], rows));
  }));
  app.post('/categories', manager, wrap(async (req, res) => {
    const err = validateCategory(req.body);
    if (err) return res.status(400).json({ error: err });
    const c = await repo.createCategory(req.body.name.trim());
    await repo.addAudit({ userId: req.user.id, action: 'category.create', entityType: 'category', entityId: c.id, detail: c.name });
    res.status(201).json(c);
  }));

  // Products at or below their own reorder level, or below ?threshold=N when given.
  app.get('/products/low-stock', viewer, wrap(async (req, res) => {
    const t = req.query.threshold === undefined ? undefined : Number(req.query.threshold);
    if (t !== undefined && (!Number.isInteger(t) || t < 0)) return res.status(400).json({ error: 'threshold must be an integer >= 0' });
    res.json(await repo.lowStock(t));
  }));

  app.get('/products/:id/history', viewer, wrap(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'invalid id' });
    const limit = req.query.limit === undefined ? 50 : Number(req.query.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 200) return res.status(400).json({ error: 'limit must be an integer from 1 to 200' });
    res.json(await repo.history(id, limit));
  }));

  app.post('/products', manager, wrap(async (req, res) => {
    const err = validateProduct(req.body);
    if (err) return res.status(400).json({ error: err });
    const created = await repo.create({ ...req.body, quantity: req.body.quantity ?? 0 });
    await repo.addAudit({ userId: req.user.id, action: 'product.create', entityType: 'product', entityId: created.id, detail: `${created.sku} ${created.name}` });
    res.status(201).json(created);
  }));

  app.patch('/products/:id', manager, wrap(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'invalid id' });
    const err = validateProductUpdate(req.body);
    if (err) return res.status(400).json({ error: err });
    const { name, price, reorderLevel, categoryId } = req.body;
    const p = await repo.updateProduct(id, { name, price, reorderLevel, categoryId });
    await repo.addAudit({ userId: req.user.id, action: 'product.update', entityType: 'product', entityId: id, detail: Object.keys({ name, price, reorderLevel, categoryId }).filter((k) => req.body[k] !== undefined).join(', ') });
    res.json(p);
  }));

  // Archive hides a product (lists, low stock, valuation) but keeps its history. Needs zero stock. Restore undoes it.
  for (const [verb, flag] of [['archive', true], ['restore', false]]) {
    app.post(`/products/:id/${verb}`, manager, wrap(async (req, res) => {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'invalid id' });
      const before = await repo.getProduct(id);
      const p = await repo.setArchived(id, flag);
      if (before && before.isArchived !== flag) {
        await repo.addAudit({ userId: req.user.id, action: `product.${verb}`, entityType: 'product', entityId: id, detail: `${p.sku} ${p.name}` });
      }
      res.json(p);
    }));
  }

  app.patch('/products/:id/stock', manager, wrap(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'invalid id' });
    const err = validateDelta(req.body);
    if (err) return res.status(400).json({ error: err });
    res.json(await repo.adjustStock(id, req.body.delta, { type: req.body.type, reason: req.body.reason?.trim() || undefined, userId: req.user.id }));
  }));

  // Bad JSON or an oversized body gets a JSON 4xx, not Express's HTML error page with a stack trace.
  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err && err.status >= 400 && err.status < 500) return res.status(err.status).json({ error: err.type === 'entity.parse.failed' ? 'invalid JSON' : 'bad request' });
    console.error(err);
    res.status(500).json({ error: 'internal error' });
  });

  return app;
}
module.exports = { createApp };
