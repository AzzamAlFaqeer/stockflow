# StockFlow

Inventory app: a Flutter mobile client, a Node.js REST API, and a Microsoft SQL Server database.
Products with categories and reorder levels, stock movements with reasons and an audit trail, user accounts with roles, paged search, valuation and movement reports with CSV export.

```
Flutter app  --HTTP/JSON-->  Express API  --parameterised T-SQL-->  SQL Server
 (app/)                       (api/)                                 (database/)
```

## Screenshots
Taken from the running Flutter web build against the demo API (synthetic data), in a real browser (headless Chrome).

| | |
|---|---|
| ![Dashboard](docs/screenshots/dashboard.png) | ![Products](docs/screenshots/products.png) |
| ![Product detail and history](docs/screenshots/product-detail.png) | ![Stock movement validation](docs/screenshots/stock-adjust.png) |
| ![Reports](docs/screenshots/reports.png) | ![Users (admin)](docs/screenshots/users.png) |
| ![Audit log (admin)](docs/screenshots/audit.png) | ![Mobile width](docs/screenshots/mobile-products.png) |
| ![Change password](docs/screenshots/change-password.png) | ![Archived product](docs/screenshots/archived-product.png) |

## What it shows
- **Flutter**: model / service / screen split, injected HTTP client, loading, error and retry states, widget tests.
- **SQL Server**: normalised schema with constraints (unique SKU, no negative stock, category FK), indexes, transactions that update stock and write the movement and audit rows together, and triggers that make the audit log and movement history append-only.
- **API design**: token auth with three roles, input validation, correct status codes (400, 401, 403, 404, 409, 429), rate limiting, repository pattern so the same routes run on SQL Server or an in-memory store, paged lists with whitelisted sorting, and reports with CSV export.

## Run it
API without a database (in-memory demo data, three demo users, all with password `demo-password-123`: `demo-admin`, `demo-manager`, `demo-viewer`):
```bash
cd api && npm install && npm start      # http://localhost:3000
```
API with SQL Server:
```bash
# apply database/schema.sql (or: node scripts/apply-schema.js with the env below), then:
DB_SERVER=localhost DB_USER=sa DB_PASSWORD=... DB_TRUST_CERT=true \
AUTH_SECRET=<at least 32 random characters> \
ADMIN_USERNAME=admin ADMIN_PASSWORD=<first admin's password, one-time> \
npm start
```
Flutter app (Android emulator reaches the API at 10.0.2.2; for the web build use the API's own address):
```bash
cd app && flutter run --dart-define=API_URL=http://10.0.2.2:3000
# browser: flutter run -d chrome --dart-define=API_URL=http://localhost:3000
# optional demo data for the UI (API running): node api/scripts/seed-demo.js
```

## API
Full reference with request/response shapes, roles and error codes: [`docs/API.md`](docs/API.md).

| Method | Path | Role | Purpose |
|---|---|---|---|
| POST | /auth/login | - | `{username, password}` -> token + user |
| GET | /auth/me | any | current user |
| GET | /products | viewer | paged list: `q, categoryId, sort, dir, page, pageSize` -> `{items, total, page, pageSize}` |
| POST | /products | manager | create |
| PATCH | /products/:id | manager | edit name, price, reorder level, category |
| PATCH | /products/:id/stock | manager | `{delta, type?, reason?}`, 409 below 0 |
| GET | /products/low-stock | viewer | at/below each product's reorder level (or `?threshold=`) |
| GET | /products/:id/history | viewer | movement history, newest first |
| GET/POST | /categories | viewer/manager | list / create |
| GET | /reports/stock-valuation | viewer | value on hand, grouped by category |
| GET | /reports/movements | viewer | movements by date range, with summary |
| GET | /reports/*.csv | viewer | both reports as CSV downloads |
| GET/POST/PATCH | /users, /users/:id | admin | user management |
| GET | /audit | admin | append-only audit log, paged |

## Tests
```bash
cd api && npm test        # 36 tests on the in-memory repository; +7 SQL Server integration tests when DB_SERVER is set
cd app && flutter test    # 8 tests: client, error mapping, widget flows (+3 opt-in, skipped by default)
```
CI (`.github/workflows/ci.yml`) runs the API tests, the Flutter tests, and a `sql` job that starts a SQL Server 2022 service container, applies `database/schema.sql`, and runs the whole API suite against it including the integration tests.

## Honest status
See `docs/PROJECT_STATUS.md` for the full verified / not verified / remaining table.
- The API (auth, roles, rate limiting, paging, categories, movements, audit, reports) is verified by automated tests on the in-memory repository. The SQL Server code paths are covered by integration tests that run in CI's `sql` job; locally they are skipped without `DB_SERVER`.
- The Flutter app (phase 6) is rebuilt for the current API: login with a stored token, role-aware navigation (viewer < manager < admin), dashboard, products (search, category, sort, paging, create/edit, reorder level, archive/restore), stock movements with type and reason, history, valuation and movement reports with CSV download, admin users and audit log. Arabic RTL, loading/error/empty states. 18 widget tests (app_test) plus 3 model tests run against a fake backend.
- **Verified in a real browser** (headless Chrome, Flutter web build) against the demo API with synthetic data: about 30 scripted checks plus screenshots, see below. **Not run on an Android device or emulator** (none available in the build environment). CSV download saves a file on web; on other platforms it copies the CSV text to the clipboard (no file plugin is bundled).
- CI run #71 (manual dispatch) passed all three jobs, including the SQL Server job. The first run failed on a real schema-apply bug, since fixed. See `docs/PROJECT_STATUS.md`.
- `docker-compose.yml` (SQL Server + schema init + API) is written but has not been run.
- Security notes: passwords are scrypt-hashed, tokens are HMAC-signed and expire, queries are parameterised, search treats `%` and `_` literally, numbers are range-checked to fit the column types, bad JSON gets a JSON 400, login failures lock out after 5 tries per 15 minutes, and a general API rate limit applies. CORS sends no headers unless `CORS_ORIGIN` is set. Rate limits are per-process (in memory), so scale-out needs a shared store.

## Android APK
Actions -> Build APK -> Run workflow, with `api_base` set to the address of your running API (for example `http://192.168.1.10:3000` on the same Wi-Fi). The arm64 release APK is attached to the run as the `stockflow-apk` artifact. It is signed with the debug key (fine for sideloading, not for a store) and allows plain HTTP so it can reach a local API; put the API behind HTTPS before any real use. The APK build has not been verified yet (see `docs/PROJECT_STATUS.md`).

Architecture: `docs/ARCHITECTURE.md`.

License: MIT
