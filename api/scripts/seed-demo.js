// Fills a RUNNING demo API (in-memory mode) with synthetic categories, products and stock movements
// through its public HTTP routes, so the UI has something realistic to show.
// Usage: node scripts/seed-demo.js [http://localhost:3000]
const base = process.argv[2] || 'http://localhost:3000';

async function call(method, path, token, body) {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${json.error || ''}`);
  return json;
}

(async () => {
  const { token } = await call('POST', '/auth/login', null, { username: 'demo-admin', password: 'demo-password-123' });
  const cat = {};
  for (const name of ['كابلات', 'ملحقات', 'تخزين', 'شبكات']) cat[name] = (await call('POST', '/categories', token, { name })).id;
  const items = [
    ['CAB-HDMI-2', 'كابل HDMI 2 متر', 25, 60, 15, 'كابلات'],
    ['CAB-LAN-5', 'كابل شبكة 5 متر', 18, 4, 10, 'كابلات'],
    ['ACC-KB-AR', 'لوحة مفاتيح عربية', 89, 22, 8, 'ملحقات'],
    ['ACC-MS-BT', 'ماوس بلوتوث', 55, 2, 6, 'ملحقات'],
    ['ACC-STD-LP', 'حامل لابتوب', 70, 30, 10, 'ملحقات'],
    ['STO-SSD-1T', 'قرص SSD سعة 1 تيرا', 340, 14, 5, 'تخزين'],
    ['STO-USB-64', 'فلاش USB 64 جيجا', 32, 120, 25, 'تخزين'],
    ['NET-RTR-AX', 'راوتر AX3000', 410, 3, 4, 'شبكات'],
    ['NET-SWT-8', 'سويتش 8 منافذ', 120, 9, 5, 'شبكات'],
    ['MISC-TAPE', 'شريط لاصق', 4.5, 200, 40, null],
  ];
  for (let n = 0; n < 12; n++) items.push([`BULK-${String(n + 1).padStart(2, '0')}`, `منتج تجريبي ${n + 1}`, 10 + n * 3, 20 + n, 8, n % 2 ? 'كابلات' : 'ملحقات']);
  const ids = [];
  for (const [sku, name, price, quantity, reorderLevel, c] of items) {
    const p = await call('POST', '/products', token, { sku, name, price, quantity, reorderLevel, categoryId: c ? cat[c] : undefined });
    ids.push(p.id);
  }
  await call('PATCH', `/products/${ids[0]}/stock`, token, { delta: 40, type: 'receive', reason: 'شحنة المورّد' });
  await call('PATCH', `/products/${ids[0]}/stock`, token, { delta: -15, type: 'issue', reason: 'طلب عميل' });
  await call('PATCH', `/products/${ids[1]}/stock`, token, { delta: -3, type: 'adjust', reason: 'تلف أثناء التخزين' });
  await call('PATCH', `/products/${ids[5]}/stock`, token, { delta: 2, type: 'count', reason: 'جرد نهاية الأسبوع' });
  console.log(`seeded ${cat && Object.keys(cat).length} categories, ${items.length} products, 4 movements`);
})().catch((e) => { console.error(e.message); process.exit(1); });
