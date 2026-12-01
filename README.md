# StockFlow

Small inventory app: a Flutter mobile client, a Node.js REST API, and a Microsoft SQL Server database.
Products, stock adjustments with a history table, search, and a low-stock report. Tap a product in the app to see its stock history (`GET /products/:id/history`).

```
Flutter app  --HTTP/JSON-->  Express API  --parameterised T-SQL-->  SQL Server
 (app/)                       (api/)                                 (database/)
```

## Screenshot
![Product list](docs/screenshots/products.png)

Product list and stock-history sheet (`docs/screenshots/history.png`) rendered from the real screens by `app/test/screenshot_test.dart` with a mocked API (not a live server).

## What it shows
- **Flutter**: model / service / screen split, injected HTTP client, loading, error and retry states, widget tests.
- **SQL Server**: normalised schema with constraints (unique SKU, no negative stock), indexes, and a transaction that updates stock and writes the history row together.
- **API design**: input validation, correct status codes (400, 404, 409), repository pattern so the same routes run on SQL Server or an in-memory store.

## Run it
API without a database (demo data):
```bash
cd api && npm install && npm start      # http://localhost:3000/products
```
API with SQL Server:
```bash
# run database/schema.sql in SSMS / sqlcmd, then:
DB_SERVER=localhost DB_USER=sa DB_PASSWORD=... DB_TRUST_CERT=true npm start
```
Flutter app (Android emulator reaches the API at 10.0.2.2):
```bash
cd app && flutter run --dart-define=API_URL=http://10.0.2.2:3000
```

## API
| Method | Path | Purpose |
|---|---|---|
| GET | /products?q= | list / search by name or SKU |
| POST | /products | create `{sku, name, price, quantity?}` |
| PATCH | /products/:id/stock | `{delta, reason?}`, 409 if stock would go below 0 |
| GET | /products/low-stock?threshold=5 | low-stock report |

## Tests
```bash
cd api && npm test        # 5 API tests (in-memory repository)
cd app && flutter test    # 5 tests: client, error mapping, widget flows
```
CI runs both on every push (`.github/workflows/ci.yml`).

## Honest status
- The SQL Server repository (`api/src/repo.mssql.js`) and `database/schema.sql` are written and the module loads, but the automated tests use the in-memory repository. Run the schema and the API against a real SQL Server before relying on them.
- Tests (last run locally): API 8 with the in-memory repo plus 2 SQL Server integration tests, Flutter 6 widget/unit tests, and an opt-in screenshot test (`SCREENSHOT=1`). The 2 integration tests and the API (create, search, stock change, history, 409 on insufficient stock) were run against a real SQL Server 2022 Developer instance (10 of 10 passed). See `docs/LOCAL_SQLSERVER_TESTING.md`. CI does not run them. The Flutter app was not run on a device or emulator.
- `docker-compose.yml` (SQL Server + schema init + API) is written but has not been run. The Flutter web build was not run in CI-like conditions and the app was not run on an emulator or device.
- No authentication yet. Next steps: JWT login, orders, pagination, Docker Compose with SQL Server.

License: MIT
