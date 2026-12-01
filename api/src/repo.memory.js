// In-memory repository: same behaviour as the SQL Server one, used by tests and local demos.
class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }

function createMemoryRepo(seed = [], userSeed = []) {
  let rows = seed.map((r) => ({ ...r }));
  let nextId = rows.reduce((m, r) => Math.max(m, r.id), 0) + 1;
  const movements = []; // newest last; mirrors dbo.StockMovements
  let nextMovementId = 1;
  const audit = []; // append-only: there is deliberately no update or delete method
  let nextAuditId = 1;
  const users = userSeed.map((u) => ({ isActive: true, ...u }));
  let nextUserId = users.reduce((m, u) => Math.max(m, u.id), 0) + 1;
  const pub = (u) => ({ id: u.id, username: u.username, role: u.role, isActive: u.isActive });
  return {
    // Users. passwordHash never leaves the repository except through findUserByUsername (used for login).
    async countUsers() { return users.length; },
    async getUser(id) { const u = users.find((x) => x.id === id); return u ? pub(u) : null; },
    async findUserByUsername(name) { const u = users.find((x) => x.username.toLowerCase() === String(name).toLowerCase()); return u ? { ...pub(u), passwordHash: u.passwordHash } : null; },
    async listUsers() { return users.map(pub).sort((a, b) => a.username.localeCompare(b.username)); },
    async createUser({ username, passwordHash, role }) {
      if (users.some((u) => u.username.toLowerCase() === username.toLowerCase())) throw new HttpError(409, 'username already exists');
      const u = { id: nextUserId++, username, passwordHash, role, isActive: true };
      users.push(u);
      return pub(u);
    },
    async updateUser(id, { role, isActive }) {
      const u = users.find((x) => x.id === id);
      if (!u) throw new HttpError(404, 'user not found');
      const next = { role: role ?? u.role, isActive: isActive ?? u.isActive };
      const losesAdmin = u.role === 'admin' && u.isActive && (next.role !== 'admin' || !next.isActive);
      if (losesAdmin && users.filter((x) => x.role === 'admin' && x.isActive).length <= 1) throw new HttpError(409, 'cannot remove the last active admin');
      Object.assign(u, next);
      return pub(u);
    },
    async list(q = '') {
      const s = q.toLowerCase();
      return rows.filter((r) => !s || r.name.toLowerCase().includes(s) || r.sku.toLowerCase().includes(s))
                 .sort((a, b) => a.name.localeCompare(b.name));
    },
    async lowStock(threshold) { return rows.filter((r) => r.quantity <= threshold).sort((a, b) => a.quantity - b.quantity); },
    async create(p) {
      if (rows.some((r) => r.sku.toLowerCase() === p.sku.toLowerCase())) throw new HttpError(409, 'sku already exists');
      const row = { id: nextId++, sku: p.sku, name: p.name.trim(), price: p.price, quantity: p.quantity };
      rows.push(row);
      return { ...row };
    },
    async adjustStock(id, delta, { type, reason, userId } = {}) {
      const row = rows.find((r) => r.id === id);
      if (!row) throw new HttpError(404, 'product not found');
      if (row.quantity + delta < 0) throw new HttpError(409, 'not enough stock');
      row.quantity += delta;
      const m = { id: nextMovementId++, productId: id, delta, type: type ?? (delta > 0 ? 'receive' : 'issue'), reason: reason ?? null, userId: userId ?? null, createdAt: new Date().toISOString() };
      movements.push(m);
      audit.push({ id: nextAuditId++, userId: m.userId, action: 'stock.' + m.type, entityType: 'product', entityId: id, detail: `delta ${delta}${reason ? `: ${reason}` : ''}`, createdAt: m.createdAt });
      return { ...row };
    },
    async addAudit({ userId, action, entityType, entityId, detail }) {
      audit.push({ id: nextAuditId++, userId: userId ?? null, action, entityType, entityId: entityId ?? null, detail: detail ?? null, createdAt: new Date().toISOString() });
    },
    // Newest first. `before` is an audit id, for paging: pass the last id of the previous page.
    async listAudit({ limit = 50, before, action } = {}) {
      return audit.filter((a) => (before === undefined || a.id < before) && (!action || a.action === action)).reverse().slice(0, limit)
        .map((a) => ({ ...a, username: (users.find((u) => u.id === a.userId) || {}).username ?? null }));
    },
    async history(id, limit = 50) {
      if (!rows.some((r) => r.id === id)) throw new HttpError(404, 'product not found');
      return movements.filter((m) => m.productId === id).reverse().slice(0, limit)
        .map((m) => ({ ...m, username: (users.find((u) => u.id === m.userId) || {}).username ?? null }));
    },
  };
}
module.exports = { createMemoryRepo, HttpError };
