// In-memory repository: same behaviour as the SQL Server one, used by tests and local demos.
class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }

function createMemoryRepo(seed = []) {
  let rows = seed.map((r) => ({ ...r }));
  let nextId = rows.reduce((m, r) => Math.max(m, r.id), 0) + 1;
  const movements = []; // newest last; mirrors dbo.StockMovements
  let nextMovementId = 1;
  return {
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
    async adjustStock(id, delta, reason) {
      const row = rows.find((r) => r.id === id);
      if (!row) throw new HttpError(404, 'product not found');
      if (row.quantity + delta < 0) throw new HttpError(409, 'not enough stock');
      row.quantity += delta;
      movements.push({ id: nextMovementId++, productId: id, delta, reason: reason ?? null, createdAt: new Date().toISOString() });
      return { ...row };
    },
    async history(id, limit = 50) {
      if (!rows.some((r) => r.id === id)) throw new HttpError(404, 'product not found');
      return movements.filter((m) => m.productId === id).reverse().slice(0, limit);
    },
  };
}
module.exports = { createMemoryRepo, HttpError };
