const { createApp } = require('./app');
const { createMemoryRepo } = require('./repo.memory');

async function main() {
  let repo;
  if (process.env.DB_SERVER) {
    const { createMssqlRepo } = require('./repo.mssql');
    repo = await createMssqlRepo({
      server: process.env.DB_SERVER,
      database: process.env.DB_NAME || 'stockflow',
      user: process.env.DB_USER,
      password: process.env.DB_PASSWORD,
      options: { encrypt: process.env.DB_ENCRYPT !== 'false', trustServerCertificate: process.env.DB_TRUST_CERT === 'true' },
    });
    console.log('Using SQL Server');
  } else {
    repo = createMemoryRepo([
      { id: 1, sku: 'USB-C-1M', name: 'USB-C cable 1m', price: 19, quantity: 120 },
      { id: 2, sku: 'PWR-20K', name: 'Power bank 20000mAh', price: 129, quantity: 8 },
      { id: 3, sku: 'MSE-WL', name: 'Wireless mouse', price: 45.5, quantity: 3 },
    ]);
    console.log('DB_SERVER not set: using in-memory demo data');
  }
  const port = process.env.PORT || 3000;
  createApp(repo).listen(port, () => console.log(`StockFlow API on :${port}`));
}
main().catch((e) => { console.error(e); process.exit(1); });
