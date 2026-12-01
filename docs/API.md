# StockFlow API reference

Base URL: wherever the API runs (demo: `http://localhost:3000`). Everything is JSON unless a path says CSV.
All dates are UTC ISO-8601 strings (`2026-12-01T15:00:00.000Z`).

## Authentication

Login first, then send the token on every other request:

```
POST /auth/login
{ "username": "demo-admin", "password": "demo-password-123" }
-> 200 { "token": "...", "expiresIn": 28800, "user": { "id": 1, "username": "demo-admin", "role": "admin" } }
```

Then: `Authorization: Bearer <token>` on every request below. No token or an expired/tampered token -> `401 { "error": "..." }`.
`GET /auth/me` returns the current user (`{ "id", "username", "role" }`); useful to check a saved token on app start.

`POST /auth/change-password` with `{ "currentPassword", "newPassword" }` (any role) changes your own password. 200 `{ "ok": true }`; 400 invalid or unchanged password (new one needs 10-200 characters); 403 wrong current password; 429 after 5 wrong attempts. Tokens issued earlier stay valid until they expire.

Demo mode (the API started without `DB_SERVER`) has three users, all with password `demo-password-123`:
`demo-admin`, `demo-manager`, `demo-viewer`. Against a real database the first admin is created from the
`ADMIN_USERNAME` / `ADMIN_PASSWORD` environment variables on first start.

### Roles (viewer < manager < admin)

| Role | Can do |
|---|---|
| viewer | read everything: products, categories, low stock, history, reports |
| manager | + create/edit products, create categories, adjust stock |
| admin | + manage users, read the audit log |

Calling something above your role -> `403 { "error": "forbidden" }`.

### Errors

Every error is `{ "error": "<message>" }`. Codes: `400` bad input (the message says what), `401` no/invalid token,
`403` role too low, `404` not found, `409` conflict (duplicate sku/username/category, not enough stock, last admin),
`429` rate limited (login: 5 failures per 15 min per account or address; API overall: 600 requests per 15 min per address).

## Products

```
GET /products?q=&categoryId=&sort=name|sku|quantity|price&dir=asc|desc&page=1&pageSize=25
-> 200 { "items": [ Product ], "total": 123, "page": 1, "pageSize": 25 }
```
`q` matches name or SKU (`%` and `_` are literal, not wildcards). `pageSize` 1-100. Sort columns are whitelisted; anything else is a 400.

```
Product = { "id": 1, "sku": "P-01", "name": "Item A", "price": 2.00, "quantity": 3,
            "reorderLevel": 5, "categoryId": 2, "categoryName": "Cables" }
```

```
POST /products            (manager)   { "sku", "name", "price", "quantity"?, "reorderLevel"?, "categoryId"? } -> 201 Product
PATCH /products/:id       (manager)   any of { "name", "price", "reorderLevel", "categoryId" } (categoryId may be null) -> 200 Product
PATCH /products/:id/stock (manager)   { "delta": int != 0, "type"?, "reason"? } -> 200 Product
```

Stock rules: `receive` needs a positive delta, `issue` a negative one (these are the defaults by sign when `type` is
omitted). `adjust` and `count` can go either way but **must** carry a `reason`. Stock may not go below 0 (`409 not enough stock`).
Every successful change writes a movement row and an audit row in one transaction.

```
GET /products/low-stock?threshold=   -> 200 [ Product ]   (no threshold: each product vs its own reorderLevel)
GET /products/:id/history?limit=50   -> 200 [ Movement ]
Movement = { "id", "productId", "delta", "type", "reason", "userId", "username", "createdAt" }  (newest first here)
```

## Categories

```
GET /categories            -> 200 [ { "id", "name" } ]
POST /categories (manager) { "name" } -> 201 { "id", "name" }    (409 on duplicate, case-insensitive)
```

## Reports (any role)

```
GET /reports/stock-valuation
-> 200 { "productCount": 12, "totalQuantity": 234, "totalValue": 3900,
         "byCategory": [ { "categoryId", "categoryName", "productCount", "quantity", "value" } ] }
```
Products with no category group under `categoryId: null, categoryName: null`. Value = price x quantity, rounded to 2 decimals.

```
GET /reports/movements?from=YYYY-MM-DD&to=YYYY-MM-DD&type=&productId=&limit=500
-> 200 { "from": "...", "to": "...", "items": [ Movement+ ], "summary": { "count", "totalIn", "totalOut", "byType" } }
```
Whole UTC days, inclusive on both ends; defaults are the beginning of time to today. `type` is one of
`receive|issue|adjust|count`. Items are **oldest first** (unlike the per-product history) and carry `sku` and `productName`.

### CSV downloads

`GET /reports/stock-valuation.csv` and `GET /reports/movements.csv` (same filters as the JSON version) return
`text/csv` with a `Content-Disposition: attachment` header and a UTF-8 BOM so Excel opens Arabic names correctly.
The valuation CSV ends with a `TOTAL` row. In the app these are "download/open in browser" actions, not JSON calls.

## Users and audit (admin)

```
GET /users                              -> 200 [ { "id", "username", "role", "isActive" } ]
POST /users                             { "username", "password" (10-200 chars), "role" } -> 201
PATCH /users/:id                        { "role"? , "isActive"? } -> 200   (409 removing the last active admin)
GET /audit?limit=50&before=<id>&action= -> 200 [ { "id", "userId", "username", "action", "entityType", "entityId", "detail", "createdAt" } ]
```
The audit log is newest-first, paged by passing the last seen id as `before`, filterable by `action`
(e.g. `product.create`, `product.update`, `stock.receive`, `stock.issue`, `stock.adjust`, `stock.count`, `category.create`,
`user.create`, `user.update`). It is append-only: SQL triggers refuse UPDATE and DELETE, and there are no write routes.

## Misc

`GET /health` -> `{ "ok": true }`, no token needed. Request bodies are capped at 10 KB; malformed JSON gets a JSON 400, not an HTML error page.
CORS: no headers at all unless the server sets `CORS_ORIGIN` (demo mode sets none). A Flutter mobile app does not need CORS; a web build does.

## Product archive
- `GET /products` accepts `archived=exclude` (default), `include` or `only`. Every product has `isArchived`.
- `POST /products/:id/archive` (manager+): 200 with the product; 409 `only products with zero stock can be archived`; 404 unknown id. Already archived is a no-op 200.
- `POST /products/:id/restore` (manager+): 200 with the product. Already active is a no-op 200.
- While archived: `PATCH /products/:id` and `PATCH /products/:id/stock` answer 409 `product is archived, restore it first`; the product is left out of `/products/low-stock` and `/reports/stock-valuation`; history and the movement report still include it.
