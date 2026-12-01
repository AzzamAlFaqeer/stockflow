// Applies database/schema.sql to the configured SQL Server, splitting on GO batches
// (GO is a client tool command, not T-SQL, so the mssql driver cannot see it).
// Used by CI; also handy locally: DB_SERVER=localhost DB_USER=sa DB_PASSWORD=... node scripts/apply-schema.js
const fs = require('fs');
const path = require('path');
const sql = require('mssql');

async function main() {
  const text = fs.readFileSync(path.join(__dirname, '..', '..', 'database', 'schema.sql'), 'utf8');
  // Connect to master: the schema creates the database itself, so it may not exist yet.
  // USE only holds for its own batch, so every later batch gets the prefix; the standalone USE batch is dropped.
  const dbName = process.env.DB_NAME || 'stockflow';
  const batches = text.split(/^\s*GO\s*$/im).map((b) => b.trim()).filter(Boolean)
    .filter((b) => !/^USE\s+\w+\s*;?$/i.test(b))
    .map((b, i) => (i === 0 ? b : `USE ${dbName};\n` + b));
  const pool = await new sql.ConnectionPool({
    server: process.env.DB_SERVER,
    database: 'master',
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    options: { encrypt: process.env.DB_ENCRYPT !== 'false', trustServerCertificate: process.env.DB_TRUST_CERT === 'true' },
  }).connect();
  for (const [i, batch] of batches.entries()) {
    await pool.request().batch(batch);
    console.log(`batch ${i + 1}/${batches.length} ok`);
  }
  await pool.close();
}

main().catch((e) => { console.error(e.message); process.exit(1); });
