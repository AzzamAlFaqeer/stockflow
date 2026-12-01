# Project status (what was checked, and what was not)

Last updated with the commit that added this file. Everything below was run by the author's tooling in a Linux sandbox, not on a phone.

| Area | State | Evidence |
|---|---|---|
| API logic (routes, validation, status codes) | Verified locally | `cd api && npm test`: 10 tests on the in-memory repository |
| SQL Server repository and schema | Verified locally against SQL Server 2022 Developer | `DB_SERVER=... npm test`: 13 of 13, including transaction rollback, duplicate SKU, literal `%` search |
| Flutter screens | Verified locally with widget tests | `cd app && flutter test`: 8 pass, 3 opt-in tests skipped by default |
| Flutter + real API + SQL Server together | Verified once, as a widget-test harness | `LIVE_API=... flutter test test/live_api_test.dart`. This is not a device, emulator or browser run. |
| Screenshots in `docs/screenshots` | Rendered by `flutter test` from the real screens with a mocked API | `SCREENSHOT=1 flutter test test/screenshot_test.dart` |
| GitHub Actions CI | Not validated on the current code | Last green run was an older commit. Recent commits were pushed with `[skip ci]`. CI does not run SQL or the opt-in tests. |
| Docker Compose | Written, never run | |
| App on a device, emulator or browser | Never run | A browser attempt did not finish rendering in the 2 GB sandbox, so there is no evidence either way |
| Authentication, rate limiting, pagination | Not implemented | Do not expose the API to the internet as is |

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
4. Add authentication and rate limiting; restrict CORS with `CORS_ORIGIN`.
5. Add pagination to `GET /products`.
