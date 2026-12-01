// SQL Server repository using parameterised queries (no string concatenation, so no SQL injection).
const sql = require('mssql');
const { HttpError } = require('./repo.memory');

// Escape LIKE wildcards so a search for "50%" or "a_b" matches literally.
const likeEscape = (q) => q.replace(/[\\%_\[]/g, (c) => '\\' + c);

const FROM = 'dbo.Products p LEFT JOIN dbo.Categories c ON c.Id = p.CategoryId';
const COLS = 'p.Id AS id, p.Sku AS sku, p.Name AS name, CAST(p.Price AS FLOAT) AS price, p.Quantity AS quantity, p.ReorderLevel AS reorderLevel, p.CategoryId AS categoryId, c.Name AS categoryName, CAST(p.IsArchived AS BIT) AS isArchived';
// Sort columns come from this whitelist, never from user text.
const SORT_COL = { name: 'p.Name', sku: 'p.Sku', quantity: 'p.Quantity', price: 'p.Price' };

const USER_COLS = 'Id AS id, Username AS username, Role AS role, CAST(IsActive AS BIT) AS isActive';

async function createMssqlRepo(config) {
  const pool = await new sql.ConnectionPool(config).connect();
  return {
    // Users. getUser/listUsers never return the password hash; findUserByUsername does, for login only.
    async countUsers() { return (await pool.request().query('SELECT COUNT(*) AS n FROM dbo.Users')).recordset[0].n; },
    async getUser(id) {
      const r = await pool.request().input('id', sql.Int, id).query(`SELECT ${USER_COLS} FROM dbo.Users WHERE Id = @id`);
      return r.recordset[0] || null;
    },
    async findUserByUsername(name) {
      const r = await pool.request().input('u', sql.NVarChar(40), String(name).slice(0, 40))
        .query(`SELECT ${USER_COLS}, PasswordHash AS passwordHash FROM dbo.Users WHERE Username = @u`);
      return r.recordset[0] || null;
    },
    async listUsers() { return (await pool.request().query(`SELECT ${USER_COLS} FROM dbo.Users ORDER BY Username`)).recordset; },
    async createUser({ username, passwordHash, role }) {
      try {
        const r = await pool.request().input('u', sql.NVarChar(40), username).input('h', sql.NVarChar(200), passwordHash).input('r', sql.VarChar(10), role)
          .query(`INSERT INTO dbo.Users (Username, PasswordHash, Role) OUTPUT INSERTED.Id AS id, INSERTED.Username AS username, INSERTED.Role AS role, INSERTED.IsActive AS isActive
                  VALUES (@u, @h, @r)`);
        return r.recordset[0];
      } catch (e) {
        if (e.number === 2627 || e.number === 2601) throw new HttpError(409, 'username already exists');
        throw e;
      }
    },
    async setPassword(id, passwordHash) {
      const r = await pool.request().input('id', sql.Int, id).input('h', sql.NVarChar(200), passwordHash)
        .query('UPDATE dbo.Users SET PasswordHash = @h WHERE Id = @id');
      if (!r.rowsAffected[0]) throw new HttpError(404, 'user not found');
    },
    // The last-active-admin check and the update run in one serializable transaction, so two concurrent requests cannot both remove an admin.
    async updateUser(id, { role, isActive }) {
      const tx = new sql.Transaction(pool);
      await tx.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
      try {
        const cur = (await new sql.Request(tx).input('id', sql.Int, id).query(`SELECT ${USER_COLS} FROM dbo.Users WITH (UPDLOCK) WHERE Id = @id`)).recordset[0];
        if (!cur) throw new HttpError(404, 'user not found');
        const next = { role: role ?? cur.role, isActive: isActive ?? cur.isActive };
        if (cur.role === 'admin' && cur.isActive && (next.role !== 'admin' || !next.isActive)) {
          const n = (await new sql.Request(tx).query("SELECT COUNT(*) AS n FROM dbo.Users WITH (UPDLOCK) WHERE Role = 'admin' AND IsActive = 1")).recordset[0].n;
          if (n <= 1) throw new HttpError(409, 'cannot remove the last active admin');
        }
        const r = await new sql.Request(tx).input('id', sql.Int, id).input('r', sql.VarChar(10), next.role).input('a', sql.Bit, next.isActive)
          .query(`UPDATE dbo.Users SET Role = @r, IsActive = @a
                  OUTPUT INSERTED.Id AS id, INSERTED.Username AS username, INSERTED.Role AS role, INSERTED.IsActive AS isActive WHERE Id = @id`);
        await tx.commit();
        return r.recordset[0];
      } catch (e) {
        try { await tx.rollback(); } catch (_) {}
        throw e;
      }
    },
    async list({ q = '', categoryId, sort = 'name', dir = 'asc', page = 1, pageSize = 25, archived = 'exclude' } = {}) {
      const order = `${SORT_COL[sort] || 'p.Name'} ${dir === 'desc' ? 'DESC' : 'ASC'}, p.Id ASC`;
      const where = "(p.Name LIKE @q ESCAPE '\\' OR p.Sku LIKE @q ESCAPE '\\') AND (@cat IS NULL OR p.CategoryId = @cat) AND (@arch = 'include' OR (@arch = 'only' AND p.IsArchived = 1) OR (@arch = 'exclude' AND p.IsArchived = 0))";
      const req = () => pool.request().input('q', sql.NVarChar(120), `%${likeEscape(q)}%`).input('cat', sql.Int, categoryId ?? null).input('arch', sql.VarChar(7), archived);
      const total = (await req().query(`SELECT COUNT(*) AS n FROM ${FROM} WHERE ${where}`)).recordset[0].n;
      const r = await req().input('off', sql.Int, (page - 1) * pageSize).input('n', sql.Int, pageSize)
        .query(`SELECT ${COLS} FROM ${FROM} WHERE ${where} ORDER BY ${order} OFFSET @off ROWS FETCH NEXT @n ROWS ONLY`);
      return { items: r.recordset, total };
    },
    // With no threshold, each product is compared with its own reorder level.
    async lowStock(threshold) {
      const r = await pool.request().input('t', sql.Int, threshold ?? null)
        .query(`SELECT ${COLS} FROM ${FROM} WHERE p.IsArchived = 0 AND p.Quantity <= COALESCE(@t, p.ReorderLevel) ORDER BY p.Quantity, p.Id`);
      return r.recordset;
    },
    async getProduct(id) {
      return (await pool.request().input('id', sql.Int, id).query(`SELECT ${COLS} FROM ${FROM} WHERE p.Id = @id`)).recordset[0] || null;
    },
    async create(p) {
      try {
        const r = await pool.request()
          .input('sku', sql.NVarChar(40), p.sku).input('name', sql.NVarChar(120), p.name.trim())
          .input('price', sql.Decimal(10, 2), p.price).input('qty', sql.Int, p.quantity)
          .input('rl', sql.Int, p.reorderLevel ?? 5).input('cat', sql.Int, p.categoryId ?? null)
          .query(`INSERT INTO dbo.Products (Sku, Name, Price, Quantity, ReorderLevel, CategoryId)
                  OUTPUT INSERTED.Id AS id VALUES (@sku, @name, @price, @qty, @rl, @cat)`);
        return await this.getProduct(r.recordset[0].id);
      } catch (e) {
        if (e.number === 2627 || e.number === 2601) throw new HttpError(409, 'sku already exists'); // unique violation
        if (e.number === 547) throw new HttpError(400, 'unknown category'); // foreign key violation
        throw e;
      }
    },
    async updateProduct(id, patch) {
      const sets = []; const rq = pool.request().input('id', sql.Int, id);
      if (patch.name !== undefined) { sets.push('Name = @name'); rq.input('name', sql.NVarChar(120), patch.name.trim()); }
      if (patch.price !== undefined) { sets.push('Price = @price'); rq.input('price', sql.Decimal(10, 2), patch.price); }
      if (patch.reorderLevel !== undefined) { sets.push('ReorderLevel = @rl'); rq.input('rl', sql.Int, patch.reorderLevel); }
      if (patch.categoryId !== undefined) { sets.push('CategoryId = @cat'); rq.input('cat', sql.Int, patch.categoryId); }
      try {
        const r = await rq.query(`UPDATE dbo.Products SET ${sets.join(', ')} OUTPUT INSERTED.Id AS id WHERE Id = @id AND IsArchived = 0`);
        if (!r.recordset.length) {
          const cur = await this.getProduct(id);
          throw new HttpError(cur ? 409 : 404, cur ? 'product is archived, restore it first' : 'product not found');
        }
      } catch (e) {
        if (e.number === 547) throw new HttpError(400, 'unknown category');
        throw e;
      }
      return this.getProduct(id);
    },
    // Archiving hides a product from lists, low stock and valuation but keeps its history. Only products with no stock can be archived.
    // The quantity check is part of the UPDATE, so a concurrent stock change cannot slip in between check and write.
    async setArchived(id, archived) {
      const r = await pool.request().input('id', sql.Int, id).input('a', sql.Bit, archived)
        .query('UPDATE dbo.Products SET IsArchived = @a OUTPUT INSERTED.Id AS id WHERE Id = @id AND (@a = 0 OR IsArchived = 1 OR Quantity = 0)');
      if (!r.recordset.length) {
        const cur = await this.getProduct(id);
        throw new HttpError(cur ? 409 : 404, cur ? 'only products with zero stock can be archived' : 'product not found');
      }
      return this.getProduct(id);
    },
    async listCategories() { return (await pool.request().query('SELECT Id AS id, Name AS name FROM dbo.Categories ORDER BY Name')).recordset; },
    // Every product, for the valuation report. Sorted by name like the default list view.
    async valuation() { return (await pool.request().query(`SELECT ${COLS} FROM ${FROM} WHERE p.IsArchived = 0 ORDER BY p.Name, p.Id`)).recordset; },
    // Movements in [from, toExclusive), oldest first, joined with the product and user.
    async movements({ from, toExclusive, type, productId, limit = 500 } = {}) {
      const r = await pool.request()
        .input('f', sql.DateTime2, from).input('t', sql.DateTime2, toExclusive)
        .input('ty', sql.VarChar(10), type ?? null).input('p2', sql.Int, productId ?? null).input('n', sql.Int, limit)
        .query(`SELECT TOP (@n) m.Id AS id, m.ProductId AS productId, pr.Sku AS sku, pr.Name AS productName,
                       m.Delta AS delta, m.Type AS type, m.Reason AS reason, m.UserId AS userId, u.Username AS username,
                       CONVERT(VARCHAR(33), m.CreatedAt, 127) + 'Z' AS createdAt
                FROM dbo.StockMovements m
                JOIN dbo.Products pr ON pr.Id = m.ProductId
                LEFT JOIN dbo.Users u ON u.Id = m.UserId
                WHERE m.CreatedAt >= @f AND m.CreatedAt < @t
                  AND (@ty IS NULL OR m.Type = @ty) AND (@p2 IS NULL OR m.ProductId = @p2)
                ORDER BY m.CreatedAt ASC, m.Id ASC`);
      return r.recordset;
    },
    async createCategory(name) {
      try {
        const r = await pool.request().input('n', sql.NVarChar(60), name).query('INSERT INTO dbo.Categories (Name) OUTPUT INSERTED.Id AS id, INSERTED.Name AS name VALUES (@n)');
        return r.recordset[0];
      } catch (e) {
        if (e.number === 2627 || e.number === 2601) throw new HttpError(409, 'category already exists');
        throw e;
      }
    },
    async history(id, limit = 50) {
      const exists = await pool.request().input('id', sql.Int, id).query('SELECT 1 AS x FROM dbo.Products WHERE Id = @id');
      if (!exists.recordset.length) throw new HttpError(404, 'product not found');
      const r = await pool.request().input('id', sql.Int, id).input('n', sql.Int, limit)
        .query(`SELECT TOP (@n) m.Id AS id, m.ProductId AS productId, m.Delta AS delta, m.Type AS type, m.Reason AS reason,
                       m.UserId AS userId, u.Username AS username, CONVERT(VARCHAR(33), m.CreatedAt, 127) + 'Z' AS createdAt
                FROM dbo.StockMovements m LEFT JOIN dbo.Users u ON u.Id = m.UserId
                WHERE m.ProductId = @id ORDER BY m.CreatedAt DESC, m.Id DESC`);
      return r.recordset;
    },
    // Stock change, its movement row and its audit row are written in one transaction, so they cannot drift apart.
    async adjustStock(id, delta, { type, reason, userId } = {}) {
      const kind = type ?? (delta > 0 ? 'receive' : 'issue');
      const tx = new sql.Transaction(pool);
      await tx.begin();
      try {
        const upd = await new sql.Request(tx).input('id', sql.Int, id).input('d', sql.Int, delta)
          .query(`UPDATE dbo.Products SET Quantity = Quantity + @d
                  OUTPUT INSERTED.Id AS id, INSERTED.Sku AS sku, INSERTED.Name AS name,
                         CAST(INSERTED.Price AS FLOAT) AS price, INSERTED.Quantity AS quantity
                  WHERE Id = @id AND IsArchived = 0 AND Quantity + @d >= 0`);
        if (upd.recordset.length === 0) {
          const cur = (await new sql.Request(tx).input('id', sql.Int, id).query('SELECT IsArchived AS archived FROM dbo.Products WHERE Id = @id')).recordset[0];
          await tx.rollback();
          if (!cur) throw new HttpError(404, 'product not found');
          throw new HttpError(409, cur.archived ? 'product is archived, restore it first' : 'not enough stock');
        }
        await new sql.Request(tx).input('id', sql.Int, id).input('d', sql.Int, delta).input('t', sql.VarChar(10), kind)
          .input('r', sql.NVarChar(200), reason ?? null).input('u', sql.Int, userId ?? null)
          .query('INSERT INTO dbo.StockMovements (ProductId, Delta, Type, Reason, UserId) VALUES (@id, @d, @t, @r, @u)');
        await new sql.Request(tx).input('id', sql.Int, id).input('u', sql.Int, userId ?? null).input('a', sql.VarChar(40), 'stock.' + kind)
          .input('det', sql.NVarChar(300), `delta ${delta}${reason ? `: ${reason}` : ''}`.slice(0, 300))
          .query("INSERT INTO dbo.AuditLog (UserId, Action, EntityType, EntityId, Detail) VALUES (@u, @a, 'product', @id, @det)");
        await tx.commit();
        return await this.getProduct(id);
      } catch (e) {
        if (!(e instanceof HttpError)) { try { await tx.rollback(); } catch (_) {} }
        throw e;
      }
    },
    async addAudit({ userId, action, entityType, entityId, detail }) {
      await pool.request().input('u', sql.Int, userId ?? null).input('a', sql.VarChar(40), action).input('t', sql.VarChar(20), entityType)
        .input('e', sql.Int, entityId ?? null).input('d', sql.NVarChar(300), detail ? String(detail).slice(0, 300) : null)
        .query('INSERT INTO dbo.AuditLog (UserId, Action, EntityType, EntityId, Detail) VALUES (@u, @a, @t, @e, @d)');
    },
    async listAudit({ limit = 50, before, action } = {}) {
      const r = await pool.request().input('n', sql.Int, limit).input('b', sql.Int, before ?? null).input('a', sql.VarChar(40), action ?? null)
        .query(`SELECT TOP (@n) l.Id AS id, l.UserId AS userId, u.Username AS username, l.Action AS action, l.EntityType AS entityType,
                       l.EntityId AS entityId, l.Detail AS detail, CONVERT(VARCHAR(33), l.CreatedAt, 127) + 'Z' AS createdAt
                FROM dbo.AuditLog l LEFT JOIN dbo.Users u ON u.Id = l.UserId
                WHERE (@b IS NULL OR l.Id < @b) AND (@a IS NULL OR l.Action = @a) ORDER BY l.Id DESC`);
      return r.recordset;
    },
  };
}
module.exports = { createMssqlRepo };
