// In-memory repository: same behaviour as the SQL Server one, used by tests and local demos.
class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }

function createMemoryRepo(seed = [], userSeed = []) {
  let rows = seed.map((r) => ({ categoryId: null, reorderLevel: 5, ...r }));
  const view = (r) => ({ id: r.id, sku: r.sku, name: r.name, price: r.price, quantity: r.quantity, reorderLevel: r.reorderLevel, categoryId: r.categoryId, isArchived: !!r.isArchived, categoryName: (categories.find((c) => c.id === r.categoryId) || {}).name ?? null });
  let nextId = rows.reduce((m, r) => Math.max(m, r.id), 0) + 1;
  const movements = []; // newest last; mirrors dbo.StockMovements
  let nextMovementId = 1;
  const categories = []; let nextCategoryId = 1;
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
    async setPassword(id, passwordHash) {
      const u = users.find((x) => x.id === id);
      if (!u) throw new HttpError(404, 'user not found');
      u.passwordHash = passwordHash;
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
    // archived: 'exclude' (default), 'include' or 'only'.
    async list({ q = '', categoryId, sort = 'name', dir = 'asc', page = 1, pageSize = 25, archived = 'exclude' } = {}) {
      const s = q.toLowerCase();
      const hit = rows.filter((r) => (archived === 'include' || (archived === 'only') === !!r.isArchived) && (!s || r.name.toLowerCase().includes(s) || r.sku.toLowerCase().includes(s)) && (categoryId === undefined || r.categoryId === categoryId));
      const cmp = { name: (x, y) => x.name.localeCompare(y.name), sku: (x, y) => x.sku.localeCompare(y.sku), quantity: (x, y) => x.quantity - y.quantity, price: (x, y) => x.price - y.price }[sort];
      hit.sort((x, y) => (cmp(x, y) || x.id - y.id) * (dir === 'desc' ? -1 : 1));
      return { items: hit.slice((page - 1) * pageSize, page * pageSize).map(view), total: hit.length };
    },
    // With no threshold, each product is compared with its own reorder level.
    async lowStock(threshold) {
      return rows.filter((r) => !r.isArchived && r.quantity <= (threshold ?? r.reorderLevel)).sort((a, b) => a.quantity - b.quantity || a.id - b.id).map(view);
    },
    async getProduct(id) { const r = rows.find((x) => x.id === id); return r ? view(r) : null; },
    async create(p) {
      if (rows.some((r) => r.sku.toLowerCase() === p.sku.toLowerCase())) throw new HttpError(409, 'sku already exists');
      if (p.categoryId != null && !categories.some((c) => c.id === p.categoryId)) throw new HttpError(400, 'unknown category');
      const row = { id: nextId++, sku: p.sku, name: p.name.trim(), price: p.price, quantity: p.quantity, reorderLevel: p.reorderLevel ?? 5, categoryId: p.categoryId ?? null };
      rows.push(row);
      return view(row);
    },
    async updateProduct(id, patch) {
      const r = rows.find((x) => x.id === id);
      if (!r) throw new HttpError(404, 'product not found');
      if (r.isArchived) throw new HttpError(409, 'product is archived, restore it first');
      if (patch.categoryId != null && !categories.some((c) => c.id === patch.categoryId)) throw new HttpError(400, 'unknown category');
      for (const k of ['name', 'price', 'reorderLevel', 'categoryId']) if (patch[k] !== undefined) r[k] = k === 'name' ? patch[k].trim() : patch[k];
      return view(r);
    },
    // Archiving hides a product from lists, low stock and valuation but keeps its history. Only products with no stock can be archived.
    async setArchived(id, archived) {
      const r = rows.find((x) => x.id === id);
      if (!r) throw new HttpError(404, 'product not found');
      if (archived && !r.isArchived && r.quantity !== 0) throw new HttpError(409, 'only products with zero stock can be archived');
      r.isArchived = archived;
      return view(r);
    },
    async listCategories() { return categories.map((c) => ({ ...c })).sort((a, b) => a.name.localeCompare(b.name)); },
    // Every product, for the valuation report. Sorted by name like the default list view.
    async valuation() { return rows.filter((r) => !r.isArchived).map(view).sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id); },
    // Movements in [from, toExclusive), oldest first, joined with the product and user.
    async movements({ from, toExclusive, type, productId, limit = 500 } = {}) {
      return movements.filter((m) => {
        const t = Date.parse(m.createdAt);
        return t >= from.getTime() && t < toExclusive.getTime() && (!type || m.type === type) && (productId === undefined || m.productId === productId);
      }).slice(0, limit).map((m) => {
        const p = rows.find((r) => r.id === m.productId) || {};
        return { ...m, sku: p.sku ?? null, productName: p.name ?? null, username: (users.find((u) => u.id === m.userId) || {}).username ?? null };
      });
    },
    async createCategory(name) {
      if (categories.some((c) => c.name.toLowerCase() === name.toLowerCase())) throw new HttpError(409, 'category already exists');
      const c = { id: nextCategoryId++, name }; categories.push(c); return { ...c };
    },
    async adjustStock(id, delta, { type, reason, userId } = {}) {
      const row = rows.find((r) => r.id === id);
      if (!row) throw new HttpError(404, 'product not found');
      if (row.isArchived) throw new HttpError(409, 'product is archived, restore it first');
      if (row.quantity + delta < 0) throw new HttpError(409, 'not enough stock');
      row.quantity += delta;
      const m = { id: nextMovementId++, productId: id, delta, type: type ?? (delta > 0 ? 'receive' : 'issue'), reason: reason ?? null, userId: userId ?? null, createdAt: new Date().toISOString() };
      movements.push(m);
      audit.push({ id: nextAuditId++, userId: m.userId, action: 'stock.' + m.type, entityType: 'product', entityId: id, detail: `delta ${delta}${reason ? `: ${reason}` : ''}`, createdAt: m.createdAt });
      return view(row);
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
