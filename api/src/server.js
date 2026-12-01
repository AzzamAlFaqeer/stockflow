const crypto = require('crypto');
const { createApp } = require('./app');
const { createMemoryRepo } = require('./repo.memory');
const { hashPassword } = require('./auth');

// Synthetic demo accounts, created only in in-memory demo mode (no DB_SERVER). Never used with a real database.
const DEMO_PASSWORD = 'demo-password-123';
const demoUsers = () => ['admin', 'manager', 'viewer'].map((role, i) => ({ id: i + 1, username: `demo-${role}`, role, passwordHash: hashPassword(DEMO_PASSWORD) }));

async function main() {
  const demo = !process.env.DB_SERVER;
  let repo;
  if (!demo) {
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
    ], demoUsers());
    console.log(`DB_SERVER not set: in-memory demo data. Demo logins: demo-admin / demo-manager / demo-viewer, password ${DEMO_PASSWORD}`);
  }

  let authSecret = process.env.AUTH_SECRET;
  if (!authSecret) {
    if (!demo) { console.error('AUTH_SECRET (at least 32 characters) is required when DB_SERVER is set'); process.exit(1); }
    authSecret = crypto.randomBytes(32).toString('hex'); // demo only: tokens stop working on restart
  }

  // First start against an empty database: create the first admin from the environment.
  if (!demo && (await repo.countUsers()) === 0) {
    const { ADMIN_USERNAME: u, ADMIN_PASSWORD: p } = process.env;
    if (u && p && p.length >= 10) {
      await repo.createUser({ username: u, passwordHash: hashPassword(p), role: 'admin' });
      console.log(`Created first admin "${u}". Remove ADMIN_PASSWORD from the environment now.`);
    } else {
      console.warn('No users exist. Set ADMIN_USERNAME and ADMIN_PASSWORD (10+ characters) and restart to create the first admin.');
    }
  }

  const port = process.env.PORT || 3000;
  const corsOrigin = process.env.CORS_ORIGIN || (demo ? '*' : undefined);
  createApp(repo, { authSecret, corsOrigin, trustProxy: process.env.TRUST_PROXY === 'true' })
    .listen(port, () => console.log(`StockFlow API on :${port}`));
}
main().catch((e) => { console.error(e); process.exit(1); });
