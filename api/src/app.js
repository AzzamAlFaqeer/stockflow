const express = require('express');
const { validateProduct, validateDelta } = require('./validate');

// The repository is injected, so the same routes run on SQL Server in production
// and on an in-memory store in tests.
function createApp(repo) {
  const app = express();
  // Allow the Flutter web build (served from another origin) to call the API.
  app.use((req, res, next) => {
    res.set('Access-Control-Allow-Origin', process.env.CORS_ORIGIN || '*');
    res.set('Access-Control-Allow-Methods', 'GET,POST,PATCH,OPTIONS');
    res.set('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });
  app.use(express.json({ limit: '10kb' }));

  const wrap = (fn) => (req, res) => fn(req, res).catch((e) => {
    if (e.status) return res.status(e.status).json({ error: e.message });
    console.error(e);
    res.status(500).json({ error: 'internal error' });
  });

  app.get('/health', (_req, res) => res.json({ ok: true }));

  app.get('/products', wrap(async (req, res) => {
    res.json(await repo.list(typeof req.query.q === 'string' ? req.query.q.slice(0, 100) : ''));
  }));

  app.get('/products/low-stock', wrap(async (req, res) => {
    const t = req.query.threshold === undefined ? 5 : Number(req.query.threshold);
    if (!Number.isInteger(t) || t < 0) return res.status(400).json({ error: 'threshold must be an integer >= 0' });
    res.json(await repo.lowStock(t));
  }));

  app.get('/products/:id/history', wrap(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'invalid id' });
    const limit = req.query.limit === undefined ? 50 : Number(req.query.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 200) return res.status(400).json({ error: 'limit must be an integer from 1 to 200' });
    res.json(await repo.history(id, limit));
  }));

  app.post('/products', wrap(async (req, res) => {
    const err = validateProduct(req.body);
    if (err) return res.status(400).json({ error: err });
    res.status(201).json(await repo.create({ ...req.body, quantity: req.body.quantity ?? 0 }));
  }));

  app.patch('/products/:id/stock', wrap(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'invalid id' });
    const err = validateDelta(req.body);
    if (err) return res.status(400).json({ error: err });
    res.json(await repo.adjustStock(id, req.body.delta, req.body.reason));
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
