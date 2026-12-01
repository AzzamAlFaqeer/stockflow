// SQL Server repository using parameterised queries (no string concatenation, so no SQL injection).
const sql = require('mssql');
const { HttpError } = require('./repo.memory');

// Escape LIKE wildcards so a search for "50%" or "a_b" matches literally.
const likeEscape = (q) => q.replace(/[\\%_\[]/g, (c) => '\\' + c);

const COLS = 'Id AS id, Sku AS sku, Name AS name, CAST(Price AS FLOAT) AS price, Quantity AS quantity';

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
    async list(q = '') {
      const r = await pool.request()
        .input('q', sql.NVarChar(120), `%${likeEscape(q)}%`)
        .query(`SELECT ${COLS} FROM dbo.Products WHERE Name LIKE @q ESCAPE '\\' OR Sku LIKE @q ESCAPE '\\' ORDER BY Name`);
      return r.recordset;
    },
    async lowStock(threshold) {
      const r = await pool.request().input('t', sql.Int, threshold)
        .query(`SELECT ${COLS} FROM dbo.Products WHERE Quantity <= @t ORDER BY Quantity`);
      return r.recordset;
    },
    async create(p) {
      try {
        const r = await pool.request()
          .input('sku', sql.NVarChar(40), p.sku).input('name', sql.NVarChar(120), p.name.trim())
          .input('price', sql.Decimal(10, 2), p.price).input('qty', sql.Int, p.quantity)
          .query(`INSERT INTO dbo.Products (Sku, Name, Price, Quantity)
                  OUTPUT INSERTED.Id AS id, INSERTED.Sku AS sku, INSERTED.Name AS name,
                         CAST(INSERTED.Price AS FLOAT) AS price, INSERTED.Quantity AS quantity
                  VALUES (@sku, @name, @price, @qty)`);
        return r.recordset[0];
      } catch (e) {
        if (e.number === 2627 || e.number === 2601) throw new HttpError(409, 'sku already exists'); // unique violation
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
                  WHERE Id = @id AND Quantity + @d >= 0`);
        if (upd.recordset.length === 0) {
          const exists = await new sql.Request(tx).input('id', sql.Int, id).query('SELECT 1 AS x FROM dbo.Products WHERE Id = @id');
          await tx.rollback();
          throw new HttpError(exists.recordset.length ? 409 : 404, exists.recordset.length ? 'not enough stock' : 'product not found');
        }
        await new sql.Request(tx).input('id', sql.Int, id).input('d', sql.Int, delta).input('t', sql.VarChar(10), kind)
          .input('r', sql.NVarChar(200), reason ?? null).input('u', sql.Int, userId ?? null)
          .query('INSERT INTO dbo.StockMovements (ProductId, Delta, Type, Reason, UserId) VALUES (@id, @d, @t, @r, @u)');
        await new sql.Request(tx).input('id', sql.Int, id).input('u', sql.Int, userId ?? null).input('a', sql.VarChar(40), 'stock.' + kind)
          .input('det', sql.NVarChar(300), `delta ${delta}${reason ? `: ${reason}` : ''}`.slice(0, 300))
          .query("INSERT INTO dbo.AuditLog (UserId, Action, EntityType, EntityId, Detail) VALUES (@u, @a, 'product', @id, @det)");
        await tx.commit();
        return upd.recordset[0];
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
