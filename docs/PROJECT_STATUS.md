# Project status (what was checked, and what was not)

Last updated with the commit that added this file. Everything below was run by the author's tooling in a Linux sandbox, not on a phone.

| Area | State | Evidence |
|---|---|---|
| API logic (routes, validation, status codes) | Verified locally | `cd api && npm test`: 48 tests, 39 pass and 9 skip without a SQL Server (the skipped ones are the SQL integration tests, which run in CI). Every route is covered on the in-memory repository |
| SQL Server repository and schema | Verified locally against SQL Server 2022 Developer | `DB_SERVER=... npm test`: 13 of 13, including transaction rollback, duplicate SKU, literal `%` search |
| Flutter screens | Verified locally with widget tests | `cd app && flutter test`: 21 pass (`app_test.dart` x18 against a fake backend, `models_test.dart` x3). The old product-list tests were replaced |
| Flutter web + real demo API | Verified in a real browser (phase 6) | Headless Chrome drove the Flutter web build against `api/src/server.js` in demo mode seeded by `api/scripts/seed-demo.js`: all three roles, search, paging, validation, stock movement, reports, CSV download, users, audit, mobile width. Not run against SQL Server through the UI. |
| Screenshots in `docs/screenshots` | Taken from the running web build in a browser | Synthetic demo data |
| GitHub Actions CI | Jobs for API tests, Flutter tests and a SQL Server service container were added in phase 5 | The `sql` job applies `database/schema.sql` and runs the whole API suite, including the integration tests, against SQL Server 2022. Validation run: see the phase 5 row below |
| Phase 5 validation run | Passed (manual `workflow_dispatch`, run #71) | All three jobs green: `api`, `app`, `sql`. The first run (#70) FAILED in the `sql` job: the schema apply script prefixed each batch with `USE`, which breaks `CREATE TRIGGER` (must be first in its batch). Fixed in the script, not the schema; #71 applied the schema and ran the suite on SQL Server 2022. The `sql` test step took 38 s against about 3 s locally, which is consistent with the integration tests running rather than skipping, but I could not read the final pass/skip counts from the truncated web log, so the exact counts are unconfirmed |
| docs/API.md | Written | Full endpoint reference for the app phase: auth, roles, request/response shapes, error codes, CSV notes |
| Docker Compose | Written, never run | |
| App on a browser | Run (phase 6) | Flutter web build in headless Chrome; the earlier rendering problem did not recur once the API was served separately |
| APK build via the Build APK workflow | Written, not yet run | Added with the INTERNET permission and cleartext HTTP, which the release manifest lacked |
| App on an Android device or emulator | Never run | No device or emulator available (no KVM) |
| Authentication, roles, rate limiting (phase 1) | Implemented, verified on the in-memory repository | `cd api && npm test`: 22 tests pass at the time (12 new in `auth.test.js`): login, token expiry and tampering, role checks, user management, last-admin guard, login lockout, general rate limit, CORS |
| SQL Server users table and user queries (phase 1) | Written; ran in CI run #71 | `dbo.Users` and the user methods in `repo.mssql.js` load but have not run against a SQL Server (none in the authoring sandbox). 1 new integration test exists and is skipped without `DB_SERVER`. Validated only when the CI SQL job lands |
| Flutter app vs the API (phase 6) | Rebuilt and verified in a browser | Login/token, role-aware navigation, dashboard, products (search/sort/paging/category/reorder level/create/edit), stock movements, history, reports with CSV, admin users and audit. See the phase 6 rows below |
| Stock movements with type and user, audit log (phase 2) | Implemented, verified on the in-memory repository | `npm test`: 27 pass (5 new in `movements.test.js`): types match the sign of the delta, adjust and count need a reason, refused changes leave no rows, audit log is admin-only, newest first, pageable, with no write routes |
| SQL side of phase 2 (Type/UserId columns, AuditLog table, append-only triggers, joined history) | Written; ran in CI run #71 (see phase 5 row) | Needs a SQL Server; 2 more integration tests exist (skipped without `DB_SERVER`), including a check that the triggers refuse UPDATE and DELETE. Validated only when the CI SQL job lands |
| Categories, per-product reorder level, product edit, paging and sorting (phase 3) | Implemented, verified on the in-memory repository | `npm test`: 32 pass (5 new in `catalog.test.js`). `GET /products` now returns `{items, total, page, pageSize}` (breaking change for the old app), with `q`, `categoryId`, `sort`, `dir`, `page`, `pageSize`. `PATCH /products/:id` edits name, price, reorder level and category, audited as `product.update`. `/products/low-stock` uses each product's own reorder level (optional `?threshold` override) |
| SQL side of phase 3 (Categories table, ReorderLevel/CategoryId columns, OFFSET/FETCH paging, whitelisted sort) | Written; ran in CI run #71 (see phase 5 row) | Needs a SQL Server; 1 more integration test exists (skipped without `DB_SERVER`) |
| Reports: stock valuation, movement report by date range, CSV export (phase 4) | Implemented, verified on the in-memory repository | `npm test`: 36 pass (4 new in `reports.test.js`): totals and category grouping, range/type/product filters, CSV shape, quoting and the UTF-8 BOM, 401 without a token. `GET /reports/stock-valuation`, `GET /reports/movements`, and `.csv` versions of both |
| SQL side of phase 4 (valuation join, movement report query) | Written; ran in CI run #71 (see phase 5 row) | Needs a SQL Server; 1 more integration test exists (skipped without `DB_SERVER`) |

## Phase 6: Flutter UI (this change)
- Structure: `core/` (API exception, token store, formatting, labels, CSV saver), `models/`, `data/stockflow_api.dart` (typed wrapper of docs/API.md, bearer token on every call, 401 handling), `state/providers.dart` (Riverpod: session, products query, reports filters), `features/` (auth, shell, dashboard, products, reports, admin), `widgets/async_view.dart` (shared loading/error/empty).
- Roles: viewer sees dashboard, products, reports; manager also gets create/edit and stock movements; admin also gets Users and the audit log. The server stays the authority (403 if bypassed).
- Stock movement form mirrors the server rules (receive positive, issue negative and not above stock, adjust/count need a reason) and still shows server errors.
- 401 from a signed-in session clears the token and returns to login with a notice.
- Browser run found and fixed one real bug: the floating "new product" button covered the next-page arrow on the products list (the pager is now the Scaffold bottom bar). The widget test that caught it is `products: search sends q, paging sends page=2...`.
- Known limits: CSV on non-web platforms goes to the clipboard, not a file; the `flutter analyze` run reports info-level deprecation hints from the framework transition (no errors); the browser harness reads Flutter's accessibility tree, and one semantic node for the valuation CSV button reports a wrong click position, so that click was done by coordinates (the download itself was verified: file saved, UTF-8 BOM, Arabic names).
- Test data: `api/scripts/seed-demo.js` fills a running demo API with synthetic categories, products and movements through the public routes.

## Fixed during review
- Search treated `%` and `_` as wildcards. Now literal.
- Out-of-range numbers (price, quantity, delta) could reach SQL Server and cause a 500. Now a 400.
- Malformed JSON returned an HTML error page. Now a JSON 400.
- App: a network failure on add or adjust failed silently. Now shows a message.
- App: an unreadable quantity such as `abc` was sent as 0. Now rejected with a message before any request.

## Change password (review round)
- `POST /auth/change-password` `{currentPassword, newPassword}`: any signed-in role, new password 10-200 characters and different from the old one. A wrong current password answers 403 (not 401, so the app does not treat it as an expired session) and counts toward the same 5-attempt lockout as login (429). Audited as `user.password` with no secret in the detail. SQL side is one `UPDATE dbo.Users`; its integration test is skipped locally and runs in the CI `sql` job (not yet run on this change).
- App: lock icon in the top bar opens a dialog with validation and Arabic error messages. Verified in a real browser against the demo API: wrong current password shows the error and keeps the dialog open, success shows a confirmation, the old password is then rejected at login and the new one works. Widget test covers the same.
- Limit: tokens are stateless, so a token issued before the change stays valid until it expires (8 hours). Revoking them needs a token version column; not built.

## Product archive (review round)
- `POST /products/:id/archive` and `/restore` (manager and admin). A product can be archived only at zero stock (409 otherwise), so archiving never hides value. Archived products leave the default product list, low-stock and the valuation report, can be listed with `GET /products?archived=only|include`, keep their full movement history (history and the movement report still show them), cannot be edited or have stock moved until restored (409), and keep their SKU reserved. Archive and restore are idempotent and audited as `product.archive` / `product.restore` (once per real change).
- SQL: new `Products.IsArchived BIT NOT NULL DEFAULT 0` in `database/schema.sql`; `database/upgrade-archive.sql` adds it to an existing database (idempotent). The zero-stock check is inside the UPDATE statement and the stock update checks `IsArchived = 0`, so concurrent changes cannot slip past either rule.
- App: archive/restore button in the product detail (confirm dialog; an explanation instead when stock is above zero), banner on archived products, "المؤرشفة" filter chip on the list. Verified in a real browser against the demo API: archive confirm dialog, archived banner with the edit and stock buttons gone, API shows it only under `archived=only`, restore brings it back (I viewed the screenshots). Widget tests cover the refusal, cancel, archive, list filter, restore and the viewer case.
- SQL verification: the new SQL integration test (`sql: archive ...`) and an upgrade-script check (drop the column, run the script twice, confirm the column) were added to the CI `sql` job. They were not run locally (no SQL Server here); they count as verified only once that job's output is read.

## Remaining before this can be called production-ready
1. Run the app on a real Android device or emulator and check keyboard handling (RTL and layout were checked in a browser only). The Build APK workflow exists; its result is not recorded here.
2. Run `docker compose up` and fix whatever breaks.
3. Products cannot be deleted for good (by design: archive keeps history). Archive's SQL side still needs its first CI run.
4. Authentication, rate limiting, pagination and reports are done (phases 1 to 4). Set `AUTH_SECRET`; CORS is off unless `CORS_ORIGIN` is set (demo mode allows any origin). Rate limits are in memory, one process only.
