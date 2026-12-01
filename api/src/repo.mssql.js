// SQL Server repository using parameterised queries (no string concatenation, so no SQL injection).
const sql = require('mssql');
const { HttpError } = require('./repo.memory');

// Escape LIKE wildcards so a search for "50%" or "a_b" matches literally.
const likeEscape = (q) => q.replace(/[\\%_\[]/g, (c) => '\\' + c);

const COLS = 'Id AS id, Sku AS sku, Name AS name, CAST(Price AS FLOAT) AS price, Quantity AS quantity';

async function createMssqlRepo(config) {
  const pool = await new sql.ConnectionPool(config).connect();
  return {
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
        .query(`SELECT TOP (@n) Id AS id, ProductId AS productId, Delta AS delta, Reason AS reason,
                       CONVERT(VARCHAR(33), CreatedAt, 127) + 'Z' AS createdAt
                FROM dbo.StockMovements WHERE ProductId = @id ORDER BY CreatedAt DESC, Id DESC`);
      return r.recordset;
    },
    // Stock change and its history row are written in one transaction, so they cannot drift apart.
    async adjustStock(id, delta, reason) {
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
        await new sql.Request(tx).input('id', sql.Int, id).input('d', sql.Int, delta).input('r', sql.NVarChar(200), reason ?? null)
          .query('INSERT INTO dbo.StockMovements (ProductId, Delta, Reason) VALUES (@id, @d, @r)');
        await tx.commit();
        return upd.recordset[0];
      } catch (e) {
        if (!(e instanceof HttpError)) { try { await tx.rollback(); } catch (_) {} }
        throw e;
      }
    },
  };
}
module.exports = { createMssqlRepo };
