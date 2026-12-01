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
cd api && npm test        # 10 API tests on the in-memory repository, plus 3 SQL Server tests when DB_SERVER is set
cd app && flutter test    # 8 tests: client, error mapping, widget flows (+3 opt-in, skipped by default)
```
CI runs both on every push (`.github/workflows/ci.yml`).

## Honest status
See `docs/PROJECT_STATUS.md` for the verified / not verified / remaining table.
- The SQL Server repository (`api/src/repo.mssql.js`) and `database/schema.sql` are written and the module loads, but the automated tests use the in-memory repository. Run the schema and the API against a real SQL Server before relying on them.
- Tests (last run locally, not in CI): API 10 on the in-memory repo plus 3 SQL Server integration tests, run against a real SQL Server 2022 Developer instance (13 of 13 passed). Flutter 8 widget/unit tests (all run locally, not on a device), plus opt-in tests: screenshots (`SCREENSHOT=1`) and a widget harness that drives the real screens over real HTTP against a running API (`LIVE_API=...`). See `docs/LOCAL_SQLSERVER_TESTING.md`. CI runs neither the SQL tests nor the opt-in ones.
- The Flutter app was never run on a device, emulator or browser. The live harness is a `flutter test` widget run, not a device run.
- `docker-compose.yml` (SQL Server + schema init + API) is written but has not been run. The Flutter web build was not run in CI-like conditions and the app was not run on an emulator or device.
- Security notes: queries are parameterised; search treats `%` and `_` literally; numbers are range-checked to fit the column types; bad JSON gets a JSON 400. CORS defaults to `*` (set `CORS_ORIGIN` to restrict it). There is no authentication or rate limiting, so do not expose this API to the internet as is.
- No authentication yet. Next steps: JWT login, orders, pagination, Docker Compose with SQL Server.

License: MIT
