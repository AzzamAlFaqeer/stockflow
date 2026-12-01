# Running the SQL Server integration tests

The integration tests (`api/test/mssql.integration.test.js`) need a SQL Server with `database/schema.sql` applied.
They run only when `DB_SERVER` is set.

```
DB_SERVER=localhost DB_USER=sa DB_PASSWORD=<your sa password> DB_TRUST_CERT=true npm test
```

How it was verified here: SQL Server 2022 Developer (free for development) was started without root by extracting
Microsoft's `mssql-server` Debian package into a user directory, extracting the one missing shared library
(`libsss-nss-idmap0`), and running `sqlservr` inside a `bwrap` sandbox with `/.system` and `/var/opt/mssql` mapped to
writable folders and `MSSQL_MEMORY_LIMIT_MB=1100`. The schema was applied with the `mssql` Node driver, splitting on `GO`.
With Docker, `docker-compose.yml` is the intended route but has not been run.

## API-connected Flutter widget harness (opt-in)

`app/test/live_api_test.dart` pumps the real `StockFlowApp` widget tree in `flutter test` against a running API backed by SQL Server. It creates a product, lists it, adds stock and opens the history sheet.

```
LIVE_API=http://localhost:3112 flutter test test/live_api_test.dart
```

This is a widget-test harness with real HTTP and a real database. It is not a device, emulator or browser run, and it is skipped unless `LIVE_API` is set. It has only been run locally, not in CI.
