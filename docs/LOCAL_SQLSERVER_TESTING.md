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

## Flutter app against the API

The old `live_api_test.dart` was removed in phase 6. To try the UI against a SQL Server backed API, start the API with `DB_SERVER` set, run `node api/scripts/seed-demo.js` if you want sample data, then `cd app && flutter run -d chrome --dart-define=API_URL=http://localhost:3000`. The browser run in `PROJECT_STATUS.md` used the in-memory demo API, not SQL Server.

## Upgrading an existing database
`database/schema.sql` drops and recreates every table, so it is only for fresh databases. To add the product archive column to a database you want to keep: `DB_SERVER=... DB_USER=sa DB_PASSWORD=... node api/scripts/apply-schema.js database/upgrade-archive.sql`. It is safe to run twice.
