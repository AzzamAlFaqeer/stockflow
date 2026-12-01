# Architecture

```
Flutter app (app/lib)                         API (api/src)
  features/*  screens (UI only)    HTTP+JSON    routes -> auth/roles -> services
  state/      Riverpod providers  <---------->  repository (in-memory | SQL Server)
  data/       StockflowApi client  Bearer JWT   audit log, rate limit, validation
  models/     typed JSON models
  core/       config, token store, errors, formatting, labels, CSV saver
```

- **Dependency direction:** features -> state -> data -> models/core. Screens never call HTTP directly.
- **Auth:** login returns a signed token, kept in secure storage. `StockflowApi` adds it to every request. A 401 clears the session and shows the login screen.
- **Roles:** viewer < manager < admin. The UI hides what a role cannot do; the API enforces it (403).
- **State:** a provider per query (products filters, reports, users, audit). `AsyncView` renders loading, error with retry, and empty states the same way everywhere.
- **Stock changes** go through movements (receive, issue, adjust, count) with a reason; quantity is never edited directly. The audit log records who did what.
- **Tests:** API tests run on the in-memory repository, and in CI on SQL Server. App tests use `test/fake_backend.dart` to stand in for the API.
- **Known gaps:** see `PROJECT_STATUS.md` (no device run, one UI language, per-process rate limits).
