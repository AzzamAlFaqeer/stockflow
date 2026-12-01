# StockFlow: project summary and demo walkthrough

A small inventory app: a Flutter client, a Node.js (Express) REST API and a Microsoft SQL Server database. It was built with the help of an AI assistant, and every claim below is limited to what was actually run (see `PROJECT_STATUS.md` for the full table).

## What it does
- List and search products by name or SKU.
- Create a product (unique SKU, price, starting quantity).
- Add or remove stock with the + and - buttons. Removing more than is in stock is refused.
- Every stock change is written to a history table, and tapping a product shows its stock history.

## Technical points worth discussing
| Topic | What the code does | Where |
|---|---|---|
| Data integrity | Stock update and history row are written in one SQL transaction. The "not below zero" rule is inside the `UPDATE` itself and backed by a `CHECK` constraint, so concurrent requests cannot oversell. | `api/src/repo.mssql.js`, `database/schema.sql` |
| Injection safety | All queries are parameterised. Search treats `%` and `_` as plain characters. | `api/src/repo.mssql.js` |
| API design | Input validation with 400, 404 and 409 responses. Out-of-range numbers and bad JSON give JSON errors, not 500s. | `api/src/app.js`, `api/src/validate.js` |
| Testability | A repository interface with two implementations (in-memory and SQL Server), so the same routes are tested both ways. | `api/src/repo.*.js` |
| Flutter structure | Model, service and screen split. The HTTP client is injected, so screens are tested without a network. Loading, error with retry, and network-failure messages are handled. | `app/lib/` |

## Evidence that exists
- API: 10 tests on the in-memory repository, plus 3 SQL tests. 13 of 13 passed against SQL Server 2022 Developer (local run).
- Flutter: 8 widget and unit tests pass locally. Two of them were checked to fail without the fix they cover.
- One widget-test run drives the real screens over real HTTP against the running API and SQL Server (`app/test/live_api_test.dart`).
- Screenshots in `docs/screenshots` are renders from the real screens with a mocked API. They are not photos of a running phone.

## What not to claim
- Not run on a phone, emulator or browser. Not deployed.
- GitHub Actions has not run on the current code. Docker Compose has never been run.
- No authentication, rate limiting or pagination.
- It shows a basic working knowledge of SQL Server through a small project. It is not production SQL Server experience.

## Demo script (5 minutes, in the order that works without a device)
1. `cd api && npm install && npm test`: show 10 passing tests and 3 skipped SQL tests.
2. With a SQL Server available: set `DB_SERVER`, `DB_USER`, `DB_PASSWORD`, `DB_TRUST_CERT=true`, apply `database/schema.sql`, run `npm test` again, show 13 passing. See `LOCAL_SQLSERVER_TESTING.md`.
3. `npm start`, then `curl localhost:3000/products`. Adjust stock with `curl -X PATCH localhost:3000/products/2/stock -H "content-type: application/json" -d '{"delta":-3,"reason":"sold"}'`, then read `/products/2/history`. Try `-9999` to show the 409.
4. `cd app && flutter test`: show the widget tests, then open `docs/screenshots/products.png` and `history.png`.
5. Explain the one design decision you can defend best: the transaction plus the conditional `UPDATE`.

## Likely questions
- Why a transaction? So stock and history cannot drift apart.
- How do you prevent overselling? The conditional `UPDATE` and the `CHECK` constraint.
- What would you add next? Authentication, pagination, SQL tests in CI, then a real device run.
- How was AI used? To write most of the first version. You reviewed it, ran the tests and can explain each file (use `WALKTHROUGH_AR.md` to practise).
