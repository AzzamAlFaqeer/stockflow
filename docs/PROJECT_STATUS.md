# Project status (what was checked, and what was not)

Last updated with the commit that added this file. Everything below was run by the author's tooling in a Linux sandbox, not on a phone.

| Area | State | Evidence |
|---|---|---|
| API logic (routes, validation, status codes) | Verified locally | `cd api && npm test`: 10 tests on the in-memory repository |
| SQL Server repository and schema | Verified locally against SQL Server 2022 Developer | `DB_SERVER=... npm test`: 13 of 13, including transaction rollback, duplicate SKU, literal `%` search |
| Flutter screens | Verified locally with widget tests | `cd app && flutter test`: 8 pass, 3 opt-in tests skipped by default |
| Flutter + real API + SQL Server together | Verified once, as a widget-test harness | `LIVE_API=... flutter test test/live_api_test.dart`. This is not a device, emulator or browser run. |
| Screenshots in `docs/screenshots` | Rendered by `flutter test` from the real screens with a mocked API | `SCREENSHOT=1 flutter test test/screenshot_test.dart` |
| GitHub Actions CI | Jobs for API tests, Flutter tests and a SQL Server service container were added in phase 5 | The `sql` job applies `database/schema.sql` and runs the whole API suite, including the integration tests, against SQL Server 2022. Validation run: see the phase 5 row below |
| Phase 5 validation run | Passed (manual `workflow_dispatch`, run #71) | All three jobs green: `api`, `app`, `sql`. The first run (#70) FAILED in the `sql` job: the schema apply script prefixed each batch with `USE`, which breaks `CREATE TRIGGER` (must be first in its batch). Fixed in the script, not the schema; #71 applied the schema and ran the suite on SQL Server 2022. The `sql` test step took 38 s against about 3 s locally, which is consistent with the integration tests running rather than skipping, but I could not read the final pass/skip counts from the truncated web log, so the exact counts are unconfirmed |
| docs/API.md | Written | Full endpoint reference for the app phase: auth, roles, request/response shapes, error codes, CSV notes |
| Docker Compose | Written, never run | |
| App on a device, emulator or browser | Never run | A browser attempt did not finish rendering in the 2 GB sandbox, so there is no evidence either way |
| Authentication, roles, rate limiting (phase 1) | Implemented, verified on the in-memory repository | `cd api && npm test`: 22 tests pass at the time (12 new in `auth.test.js`): login, token expiry and tampering, role checks, user management, last-admin guard, login lockout, general rate limit, CORS |
| SQL Server users table and user queries (phase 1) | Written; ran in CI run #71 | `dbo.Users` and the user methods in `repo.mssql.js` load but have not run against a SQL Server (none in the authoring sandbox). 1 new integration test exists and is skipped without `DB_SERVER`. Validated only when the CI SQL job lands |
| Flutter app vs the phase 1 API | BROKEN until the login screen is built | The existing app sends no token, so every call now gets 401. Phase 3 also changed the `GET /products` response shape, so the product list needs updating too. Needs the login screen and token handling (UI phase) |
| Stock movements with type and user, audit log (phase 2) | Implemented, verified on the in-memory repository | `npm test`: 27 pass (5 new in `movements.test.js`): types match the sign of the delta, adjust and count need a reason, refused changes leave no rows, audit log is admin-only, newest first, pageable, with no write routes |
| SQL side of phase 2 (Type/UserId columns, AuditLog table, append-only triggers, joined history) | Written; ran in CI run #71 (see phase 5 row) | Needs a SQL Server; 2 more integration tests exist (skipped without `DB_SERVER`), including a check that the triggers refuse UPDATE and DELETE. Validated only when the CI SQL job lands |
| Categories, per-product reorder level, product edit, paging and sorting (phase 3) | Implemented, verified on the in-memory repository | `npm test`: 32 pass (5 new in `catalog.test.js`). `GET /products` now returns `{items, total, page, pageSize}` (breaking change for the old app), with `q`, `categoryId`, `sort`, `dir`, `page`, `pageSize`. `PATCH /products/:id` edits name, price, reorder level and category, audited as `product.update`. `/products/low-stock` uses each product's own reorder level (optional `?threshold` override) |
| SQL side of phase 3 (Categories table, ReorderLevel/CategoryId columns, OFFSET/FETCH paging, whitelisted sort) | Written; ran in CI run #71 (see phase 5 row) | Needs a SQL Server; 1 more integration test exists (skipped without `DB_SERVER`) |
| Reports: stock valuation, movement report by date range, CSV export (phase 4) | Implemented, verified on the in-memory repository | `npm test`: 36 pass (4 new in `reports.test.js`): totals and category grouping, range/type/product filters, CSV shape, quoting and the UTF-8 BOM, 401 without a token. `GET /reports/stock-valuation`, `GET /reports/movements`, and `.csv` versions of both |
| SQL side of phase 4 (valuation join, movement report query) | Written; ran in CI run #71 (see phase 5 row) | Needs a SQL Server; 1 more integration test exists (skipped without `DB_SERVER`) |

## Fixed during review
- Search treated `%` and `_` as wildcards. Now literal.
- Out-of-range numbers (price, quantity, delta) could reach SQL Server and cause a 500. Now a 400.
- Malformed JSON returned an HTML error page. Now a JSON 400.
- App: a network failure on add or adjust failed silently. Now shows a message.
- App: an unreadable quantity such as `abc` was sent as 0. Now rejected with a message before any request.

## Remaining before this can be called production-ready
1. Run the app on a real device or emulator and check layout, keyboard handling and Arabic/RTL.
2. Run `docker compose up` and fix whatever breaks.
3. Run CI on the current code, and add the SQL tests to CI (a SQL Server service container).
4. ~~Add authentication and rate limiting~~ done in phase 1 (API only). Set `AUTH_SECRET`; CORS is off unless `CORS_ORIGIN` is set (demo mode allows any origin). Rate limits are in memory, one process only.
5. ~~Add pagination to `GET /products`~~ done in phase 3.
6. ~~Add reports (valuation, movements, CSV)~~ done in phase 4 (API only).
