// Applies database/schema.sql to the configured SQL Server, splitting on GO batches
// (GO is a client tool command, not T-SQL, so the mssql driver cannot see it).
// With a file argument (e.g. database/upgrade-archive.sql) it runs that file's batches on the existing database instead, without creating or dropping anything.
// Used by CI; also handy locally: DB_SERVER=localhost DB_USER=sa DB_PASSWORD=... node scripts/apply-schema.js
const fs = require('fs');
const path = require('path');
const sql = require('mssql');

const dbName = process.env.DB_NAME || 'stockflow';
const connect = (database) => new sql.ConnectionPool({
  server: process.env.DB_SERVER,
  database,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  options: { encrypt: process.env.DB_ENCRYPT !== 'false', trustServerCertificate: process.env.DB_TRUST_CERT === 'true' },
}).connect();

async function main() {
  const file = process.argv[2];
  const text = fs.readFileSync(file ? path.resolve(file) : path.join(__dirname, '..', '..', 'database', 'schema.sql'), 'utf8');
  // The standalone USE batch is dropped: the first batch creates the database on a master connection,
  // and every later batch runs on a second connection opened on that database. (A "USE x;" prefix would
  // break CREATE TRIGGER, which must be the first statement in its batch.)
  const batches = text.split(/^\s*GO\s*$/im).map((b) => b.trim()).filter(Boolean).filter((b) => !/^USE\s+\w+\s*;?$/i.test(b));
  if (file) {
    const pool = await connect(dbName);
    for (const [i, batch] of batches.entries()) {
      await pool.request().batch(batch);
      console.log(`batch ${i + 1}/${batches.length} ok`);
    }
    await pool.close();
    return;
  }
  const master = await connect('master');
  await master.request().batch(batches[0]);
  console.log(`batch 1/${batches.length} ok`);
  await master.close();
  const pool = await connect(dbName);
  for (const [i, batch] of batches.slice(1).entries()) {
    await pool.request().batch(batch);
    console.log(`batch ${i + 2}/${batches.length} ok`);
  }
  await pool.close();
}

main().catch((e) => { console.error(e.message); process.exit(1); });
