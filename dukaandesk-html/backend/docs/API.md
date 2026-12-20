# DukaanDesk API (Phase 2C)

Base URL (development): `http://127.0.0.1:3000`. All paths start with `/api`. All bodies are JSON. This file is generated from the code (`npm run docs:api`), so every route in the server is listed.

**Access in Phase 2C:** the **public** endpoints need no login. The **owner** endpoints (56 routes) need an owner session created by `POST /api/auth/login`; without one every owner endpoint answers `401`. There is no public registration: the owner account is created once, on the server, with `npm run owner:create` (see `OWNER-SETUP.md`).

## Conventions

- **Success:** `{ "data": ..., "meta": { "page", "limit", "total" } }` (`meta` only on lists, `totalAmount` also on expenses).
- **Error:** `{ "error": { "code", "message", "requestId", "details"? } }`. `details` only lists which fields are invalid, never the values sent. `requestId` also arrives in the `X-Request-Id` header and in the server log.
- **Money:** PKR numbers with at most 2 decimals. **Times:** ISO 8601 UTC (`2026-12-11T07:00:00Z`). **Business dates** in filters (`from`, `to`, `date`) are Pakistan dates `YYYY-MM-DD` (UTC+5).
- **Phone numbers** are accepted as `0321-4455667`, `03214455667` or `+92 321 4455667` and stored as `03214455667`.
- **IDs:** products and other records use numeric ids. (Phase 1 used strings such as `cl1`; the SKU is the stable human key, e.g. `CLT-001`.)
- **Paging:** `page` (from 1) and `limit` (1 to 100).
- **Unknown fields** in a request body or query string are rejected with `400 VALIDATION_FAILED` (this blocks mass-assignment).

## Status codes

| Code | Meaning |
|---|---|
| 200 / 201 | OK / created |
| 400 `VALIDATION_FAILED`, `MALFORMED_JSON`, `INVALID_INPUT` | the request is not acceptable; fix it |
| 401 `UNAUTHENTICATED` | owner endpoint without a valid session |
| 401 `INVALID_CREDENTIALS` | login failed. The message is always `Invalid email or password`, whatever the reason |
| 403 `FORBIDDEN` | missing or wrong `X-CSRF-Token`, or cross-site request |
| 400 `HTTPS_REQUIRED` | login attempted over plain http while the server is configured for Secure cookies |
| 400 `INVALID_CURRENT_PASSWORD`, `WEAK_PASSWORD` | password change refused |
| 404 `NOT_FOUND` | no such record (also used for any wrong order token) |
| 409 `DUPLICATE`, `STATUS_NOT_ALLOWED`, `INSUFFICIENT_STOCK`, `PRODUCT_UNAVAILABLE`, `SUPPLIER_UNAVAILABLE`, `ALREADY_VOIDED`, `RULE_VIOLATION`, `RELATED_RECORD` | a business rule refused the change |
| 413 / 415 | body too large (limit 50 kb) / not `application/json` |
| 422 `DATA_REJECTED` | a value was refused by the data rules |
| 429 `RATE_LIMITED` | too many requests |
| 500 `INTERNAL_ERROR` | unexpected; details are in the server log only |

## How a browser talks to the owner API

1. `GET /api/auth/csrf` returns `{ data: { csrfToken } }` and sets the session cookie (`HttpOnly`; JavaScript cannot read it).
2. `POST /api/auth/login` with `{ email, password }`, header `X-CSRF-Token: <token from step 1>` and `Content-Type: application/json`. On success the session id is replaced, the cookie is re-issued and the response carries a **new** `csrfToken`.
3. Every owner request sends the cookie automatically (`fetch(..., { credentials: 'include' })`). Every request other than GET must also send `X-CSRF-Token` and, if it has a body, `Content-Type: application/json`.
4. After a page reload call `GET /api/auth/session`: it confirms the login and returns the token again (and may rotate the session id).
5. `POST /api/auth/logout` ends the session. `POST /api/auth/change-password` ends **all** the owner's sessions; log in again afterwards.

Keep the CSRF token in memory only. Never put it, or anything else from the login response, in `localStorage` or `sessionStorage`; the session itself lives in the HttpOnly cookie. Cookie lifetime: 2 hours idle (extended by activity), 12 hours absolute.

Login protections: after 5 wrong passwords the account is locked for 15 minutes; failed logins are also limited per IP and per email (10 per 15 minutes each). A locked, unknown, wrong-password and deactivated login all look identical (`401 INVALID_CREDENTIALS`).


## Endpoint index

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/api/health` | public | Liveness and database check |
| GET | `/api/public/shop` | public | Public shop details needed by the storefront (name, contact, delivery rule) |
| GET | `/api/public/categories` | public | List active categories |
| GET | `/api/public/products` | public | List active products with search, category filter, sorting and paging |
| GET | `/api/public/products/:id` | public | One active product with its image paths |
| POST | `/api/public/orders` | public | Place a Cash on Delivery order |
| GET | `/api/public/orders/:token` | public | Order confirmation for the buyer |
| GET | `/api/auth/csrf` | auth (no session needed) | Get a CSRF token before login |
| POST | `/api/auth/login` | auth (no session needed) | Owner login |
| GET | `/api/auth/session` | **owner session** | Who is logged in, plus a fresh copy of the CSRF token (use after a page reload) |
| POST | `/api/auth/logout` | **owner session** | Log out: destroys the server-side session and clears the cookie |
| POST | `/api/auth/change-password` | **owner session** | Change the owner password |
| GET | `/api/owner/products` | **owner** | List products (all statuses) with stock, cost and filters |
| GET | `/api/owner/products/:id` | **owner** | One product with its image paths |
| POST | `/api/owner/products` | **owner** | Create a product (stock starts at 0; add stock via inventory or purchases) |
| PATCH | `/api/owner/products/:id` | **owner** | Update product fields |
| PATCH | `/api/owner/products/:id/price` | **owner** | Change the selling price (and optionally the cost) |
| POST | `/api/owner/products/:id/archive` | **owner** | Archive (soft-delete) a product |
| PUT | `/api/owner/products/:id/images` | **owner** | Replace the product's image list with existing image paths (no upload) |
| GET | `/api/owner/categories` | **owner** | List all categories including inactive ones |
| POST | `/api/owner/categories` | **owner** | Create a category |
| PATCH | `/api/owner/categories/:id` | **owner** | Update or deactivate a category (categories are never deleted) |
| GET | `/api/owner/inventory` | **owner** | Inventory overview with stock level (ok|low|out) and stock value |
| GET | `/api/owner/inventory/low-stock` | **owner** | Active products at or below their reorder level |
| GET | `/api/owner/inventory/:productId/movements` | **owner** | Stock ledger for one product (newest first) |
| POST | `/api/owner/inventory/:productId/adjust` | **owner** | Add or remove stock by a relative amount, with a reason (writes a ledger row) |
| POST | `/api/owner/inventory/:productId/set` | **owner** | Set stock to a counted number, with a reason (writes a ledger row) |
| PATCH | `/api/owner/inventory/:productId/reorder-level` | **owner** | Change the low-stock threshold (does not change stock) |
| GET | `/api/owner/orders` | **owner** | List orders with search and filters |
| GET | `/api/owner/orders/:id` | **owner** | One order with its item snapshots (price and cost at order time) |
| GET | `/api/owner/orders/:id/history` | **owner** | Status timeline of an order |
| POST | `/api/owner/orders` | **owner** | Owner creates an order for a customer (same server-side pricing as checkout) |
| POST | `/api/owner/orders/:id/status` | **owner** | Move an order along the approved path: pending -> processing -> completed; pending|processing -> cancelled |
| GET | `/api/owner/sales` | **owner** | List walk-in sales |
| GET | `/api/owner/sales/:id` | **owner** | One sale with its item snapshots |
| POST | `/api/owner/sales` | **owner** | Record a walk-in sale |
| POST | `/api/owner/sales/:id/void` | **owner** | Void a sale: it stays on record and its stock returns exactly once |
| GET | `/api/owner/expenses` | **owner** | List expenses with filters; meta.totalAmount is the sum of all matches |
| GET | `/api/owner/expenses/categories` | **owner** | List expense categories |
| POST | `/api/owner/expenses/categories` | **owner** | Create an operating expense category |
| PATCH | `/api/owner/expenses/categories/:id` | **owner** | Rename or deactivate an expense category |
| GET | `/api/owner/expenses/:id` | **owner** | One expense |
| POST | `/api/owner/expenses` | **owner** | Record an expense |
| PATCH | `/api/owner/expenses/:id` | **owner** | Edit an expense |
| DELETE | `/api/owner/expenses/:id` | **owner** | Delete an expense |
| GET | `/api/owner/customers` | **owner** | List and search customers (contains personal data: owner only) |
| GET | `/api/owner/customers/:id` | **owner** | One customer |
| GET | `/api/owner/customers/:id/orders` | **owner** | A customer's order history |
| PATCH | `/api/owner/customers/:id` | **owner** | Edit contact details (the phone number is the identity and cannot be changed) |
| GET | `/api/owner/suppliers` | **owner** | List and search suppliers |
| GET | `/api/owner/suppliers/:id` | **owner** | One supplier |
| POST | `/api/owner/suppliers` | **owner** | Add a supplier |
| PATCH | `/api/owner/suppliers/:id` | **owner** | Update or deactivate a supplier (suppliers with purchases are never deleted) |
| GET | `/api/owner/purchases` | **owner** | Purchase history |
| GET | `/api/owner/purchases/:id` | **owner** | One purchase with its items |
| POST | `/api/owner/purchases` | **owner** | Record received stock from a supplier |
| GET | `/api/owner/reports/summary` | **owner** | Financial summary: revenue, order value, cancelled orders, profit and cash flow, kept strictly separate (see docs) |
| GET | `/api/owner/reports/daily-sales` | **owner** | Day-by-day sales (max 92 days) |
| GET | `/api/owner/reports/monthly-sales` | **owner** | Twelve monthly rows for a year |
| GET | `/api/owner/reports/orders` | **owner** | Orders placed in the period, counted and valued by status (pending value is NOT revenue) |
| GET | `/api/owner/reports/walk-in-sales` | **owner** | Walk-in sales by payment method, plus voided sales |
| GET | `/api/owner/reports/expenses` | **owner** | Expenses by category with operating expenses and stock purchases kept apart |
| GET | `/api/owner/reports/inventory` | **owner** | Inventory summary for active products |
| GET | `/api/owner/reports/low-stock` | **owner** | Active products at or below their reorder level |
| GET | `/api/owner/reports/best-sellers` | **owner** | Best-selling products from completed orders and live walk-in sales |
| GET | `/api/owner/settings` | **owner** | Shop settings including owner-only fields |
| PATCH | `/api/owner/settings` | **owner** | Update shop settings |
| GET | `/api/owner/audit-logs` | **owner** | Read the audit log (read-only; rows can never be edited or deleted) |

## Public (no login)

#### `GET /api/health`

Liveness and database check. Reveals nothing about the system.

- **Authentication:** none
- **Authorization:** public: returns only customer-safe fields
- **Response:** `200 { "status": "ok" } or 503 { "status": "unavailable" }`

#### `GET /api/public/shop`

Public shop details needed by the storefront (name, contact, delivery rule).

- **Authentication:** none
- **Authorization:** public: returns only customer-safe fields
- **Response:** `{ data: { name, phone, email, address, city, openingHours, deliveryFee, freeDeliveryOver, currency } }`

#### `GET /api/public/categories`

List active categories.

- **Authentication:** none
- **Authorization:** public: returns only customer-safe fields
- **Response:** `{ data: [{ id, name, slug, coverImage }] }`

#### `GET /api/public/products`

List active products with search, category filter, sorting and paging.

- **Authentication:** none
- **Authorization:** public: returns only customer-safe fields
- **Query parameters:** q (text), category (slug), page, limit (1-100, default 24), sort (name|price_asc|price_desc|newest)
- **Response:** `{ data: [product], meta: { page, limit, total } } where product = { id, sku, name, category, categorySlug, description, price, image, inStock, unitsLeft }`

#### `GET /api/public/products/:id`

One active product with its image paths.

- **Authentication:** none
- **Authorization:** public: returns only customer-safe fields
- **Response:** `{ data: product + { images: [path] } }`
- **Errors:** 404 NOT_FOUND (also for draft/archived products)

#### `POST /api/public/orders`

Place a Cash on Delivery order. Prices, delivery fee and totals are calculated by the database.

- **Authentication:** none
- **Authorization:** public: returns only customer-safe fields
- **Request body (JSON, unknown fields are rejected):** `{ customer: { name, phone, email?, city, address }, items: [{ productId, quantity }] } (no other fields allowed)`
- **Response:** `201 { data: { orderNumber, publicToken, subtotal, deliveryFee, total } }`
- **Errors:** 400 VALIDATION_FAILED, 409 PRODUCT_UNAVAILABLE / INSUFFICIENT_STOCK, 429 RATE_LIMITED
- **Rate limit:** orders per hour per IP

#### `GET /api/public/orders/:token`

Order confirmation for the buyer. The 32-character secret token is the only way in; the phone number is masked.

- **Authentication:** none
- **Authorization:** public: returns only customer-safe fields
- **Response:** `{ data: { orderNumber, status, placedAt, paymentMethod, customer: { name, phoneMasked, city, address }, items: [{ name, sku, quantity, unitPrice, lineTotal }], subtotal, deliveryFee, total } }`
- **Errors:** 404 NOT_FOUND for unknown or malformed tokens, 429 RATE_LIMITED
- **Rate limit:** lookups per 15 minutes per IP

## Authentication

#### `GET /api/auth/csrf`

Get a CSRF token before login. Creates a small anonymous session cookie that holds only this token.

- **Authentication:** none for the request itself; writes still need the pre-login `X-CSRF-Token` (from `GET /api/auth/csrf`) and an allowed Origin
- **Authorization:** anyone may call it; it can only create a session for the one owner account
- **Response:** `{ data: { csrfToken } }`
- **Rate limit:** 60 per 15 minutes per IP

#### `POST /api/auth/login`

Owner login. Needs the X-CSRF-Token from GET /api/auth/csrf. The session id is regenerated on success.

- **Authentication:** none for the request itself; writes still need the pre-login `X-CSRF-Token` (from `GET /api/auth/csrf`) and an allowed Origin
- **Authorization:** anyone may call it; it can only create a session for the one owner account
- **Request body (JSON, unknown fields are rejected):** `{ email, password }`
- **Response:** `200 { data: { owner: { email, displayName }, csrfToken } } and a Set-Cookie session cookie (HttpOnly)`
- **Errors:** 401 INVALID_CREDENTIALS (same message for unknown email, wrong password, locked or deactivated account), 403 FORBIDDEN (CSRF), 400 HTTPS_REQUIRED, 429 RATE_LIMITED
- **Rate limit:** failed attempts: 10 per 15 minutes per IP and 10 per 15 minutes per email; account lock after 5 failures for 15 minutes

#### `GET /api/auth/session`

Who is logged in, plus a fresh copy of the CSRF token (use after a page reload). May rotate the session id.

- **Authentication:** owner session cookie (from login); non-GET requests also need the `X-CSRF-Token` header and a JSON body
- **Authorization:** owner only (single-shop owner role), re-checked in the database on every request
- **Response:** `{ data: { owner: { email, displayName }, csrfToken } }`
- **Errors:** 401 UNAUTHENTICATED

#### `POST /api/auth/logout`

Log out: destroys the server-side session and clears the cookie.

- **Authentication:** owner session cookie (from login); non-GET requests also need the `X-CSRF-Token` header and a JSON body
- **Authorization:** owner only (single-shop owner role), re-checked in the database on every request
- **Response:** `{ data: { loggedOut: true } }`
- **Errors:** 401, 403 (CSRF)

#### `POST /api/auth/change-password`

Change the owner password. Destroys every session of the owner, including this one; log in again afterwards.

- **Authentication:** owner session cookie (from login); non-GET requests also need the `X-CSRF-Token` header and a JSON body
- **Authorization:** owner only (single-shop owner role), re-checked in the database on every request
- **Request body (JSON, unknown fields are rejected):** `{ currentPassword, newPassword }`
- **Response:** `{ data: { passwordChanged: true, reauthenticate: true } }`
- **Errors:** 400 INVALID_CURRENT_PASSWORD / WEAK_PASSWORD, 401, 403, 429
- **Rate limit:** 10 per hour per IP; wrong current passwords count toward the account lockout

## Owner (login required)

### Products

#### `GET /api/owner/products`

List products (all statuses) with stock, cost and filters.

- **Authentication:** owner session cookie (from `POST /api/auth/login`); non-GET requests also need the `X-CSRF-Token` header and a JSON body. Without a valid session the answer is always `401`
- **Authorization:** owner only (single-shop owner role), re-checked in the database on every request
- **Query parameters:** q, categoryId, status (active|draft|archived), page, limit, sort (name|sku|price|stock|updated), dir
- **Response:** `{ data: [product], meta }; product = { id, sku, name, categoryId, category, description, price, cost, status, stock, reorderLevel, image, createdAt, updatedAt }`

#### `GET /api/owner/products/:id`

One product with its image paths.

- **Authentication:** owner session cookie (from `POST /api/auth/login`); non-GET requests also need the `X-CSRF-Token` header and a JSON body. Without a valid session the answer is always `401`
- **Authorization:** owner only (single-shop owner role), re-checked in the database on every request
- **Response:** `{ data: product + { images } }`
- **Errors:** 404

#### `POST /api/owner/products`

Create a product (stock starts at 0; add stock via inventory or purchases).

- **Authentication:** owner session cookie (from `POST /api/auth/login`); non-GET requests also need the `X-CSRF-Token` header and a JSON body. Without a valid session the answer is always `401`
- **Authorization:** owner only (single-shop owner role), re-checked in the database on every request
- **Request body (JSON, unknown fields are rejected):** `{ sku, name, categoryId, description?, price, cost, status? (active|draft, default draft), images?: [path] }`
- **Response:** `201 { data: product }`
- **Errors:** 400, 409 DUPLICATE (SKU)

#### `PATCH /api/owner/products/:id`

Update product fields. Stock cannot be changed here.

- **Authentication:** owner session cookie (from `POST /api/auth/login`); non-GET requests also need the `X-CSRF-Token` header and a JSON body. Without a valid session the answer is always `401`
- **Authorization:** owner only (single-shop owner role), re-checked in the database on every request
- **Request body (JSON, unknown fields are rejected):** `any of { sku, name, categoryId, description, price, cost, status (active|draft) }`
- **Response:** `{ data: product }`
- **Errors:** 400, 404, 409

#### `PATCH /api/owner/products/:id/price`

Change the selling price (and optionally the cost). Existing orders keep their old price.

- **Authentication:** owner session cookie (from `POST /api/auth/login`); non-GET requests also need the `X-CSRF-Token` header and a JSON body. Without a valid session the answer is always `401`
- **Authorization:** owner only (single-shop owner role), re-checked in the database on every request
- **Request body (JSON, unknown fields are rejected):** `{ price, cost? }`
- **Response:** `{ data: product }`

#### `POST /api/owner/products/:id/archive`

Archive (soft-delete) a product. Products with history are never physically deleted.

- **Authentication:** owner session cookie (from `POST /api/auth/login`); non-GET requests also need the `X-CSRF-Token` header and a JSON body. Without a valid session the answer is always `401`
- **Authorization:** owner only (single-shop owner role), re-checked in the database on every request
- **Response:** `{ data: product }`

#### `PUT /api/owner/products/:id/images`

Replace the product's image list with existing image paths (no upload).

- **Authentication:** owner session cookie (from `POST /api/auth/login`); non-GET requests also need the `X-CSRF-Token` header and a JSON body. Without a valid session the answer is always `401`
- **Authorization:** owner only (single-shop owner role), re-checked in the database on every request
- **Request body (JSON, unknown fields are rejected):** `{ paths: [ "images/products/clothing/cl1.jpg" ] }`
- **Response:** `{ data: product + images }`
- **Errors:** 400 (path invalid or file missing)

### Categories

#### `GET /api/owner/categories`

List all categories including inactive ones.

- **Authentication:** owner session cookie (from `POST /api/auth/login`); non-GET requests also need the `X-CSRF-Token` header and a JSON body. Without a valid session the answer is always `401`
- **Authorization:** owner only (single-shop owner role), re-checked in the database on every request
- **Response:** `{ data: [{ id, name, slug, coverImage, sortOrder, isActive, productCount, createdAt }] }`

#### `POST /api/owner/categories`

Create a category.

- **Authentication:** owner session cookie (from `POST /api/auth/login`); non-GET requests also need the `X-CSRF-Token` header and a JSON body. Without a valid session the answer is always `401`
- **Authorization:** owner only (single-shop owner role), re-checked in the database on every request
- **Request body (JSON, unknown fields are rejected):** `{ name, slug?, coverImagePath?, sortOrder? }`
- **Response:** `201 { data: category }`
- **Errors:** 409 DUPLICATE

#### `PATCH /api/owner/categories/:id`

Update or deactivate a category (categories are never deleted).

- **Authentication:** owner session cookie (from `POST /api/auth/login`); non-GET requests also need the `X-CSRF-Token` header and a JSON body. Without a valid session the answer is always `401`
- **Authorization:** owner only (single-shop owner role), re-checked in the database on every request
- **Request body (JSON, unknown fields are rejected):** `any of { name, slug, coverImagePath, sortOrder, isActive }`
- **Response:** `{ data: category }`

### Inventory

#### `GET /api/owner/inventory`

Inventory overview with stock level (ok|low|out) and stock value.

- **Authentication:** owner session cookie (from `POST /api/auth/login`); non-GET requests also need the `X-CSRF-Token` header and a JSON body. Without a valid session the answer is always `401`
- **Authorization:** owner only (single-shop owner role), re-checked in the database on every request
- **Query parameters:** q, categoryId, level (all|low|out), status, page, limit
- **Response:** `{ data: [{ productId, sku, name, category, status, stock, reorderLevel, level, stockValueAtCost, stockValueAtPrice }], meta }`

#### `GET /api/owner/inventory/low-stock`

Active products at or below their reorder level.

- **Authentication:** owner session cookie (from `POST /api/auth/login`); non-GET requests also need the `X-CSRF-Token` header and a JSON body. Without a valid session the answer is always `401`
- **Authorization:** owner only (single-shop owner role), re-checked in the database on every request
- **Response:** `{ data: [{ productId, sku, name, category, stock, reorderLevel, level }] }`

#### `GET /api/owner/inventory/:productId/movements`

Stock ledger for one product (newest first).

- **Authentication:** owner session cookie (from `POST /api/auth/login`); non-GET requests also need the `X-CSRF-Token` header and a JSON body. Without a valid session the answer is always `401`
- **Authorization:** owner only (single-shop owner role), re-checked in the database on every request
- **Query parameters:** page, limit
- **Response:** `{ data: [{ id, type, change, stockAfter, reason, reference, by, at }], meta }`
- **Errors:** 404

#### `POST /api/owner/inventory/:productId/adjust`

Add or remove stock by a relative amount, with a reason (writes a ledger row).

- **Authentication:** owner session cookie (from `POST /api/auth/login`); non-GET requests also need the `X-CSRF-Token` header and a JSON body. Without a valid session the answer is always `401`
- **Authorization:** owner only (single-shop owner role), re-checked in the database on every request
- **Request body (JSON, unknown fields are rejected):** `{ delta: non-zero integer, reason }`
- **Response:** `{ data: { productId, stock } }`
- **Errors:** 409 INSUFFICIENT_STOCK (would go below 0), 404

#### `POST /api/owner/inventory/:productId/set`

Set stock to a counted number, with a reason (writes a ledger row).

- **Authentication:** owner session cookie (from `POST /api/auth/login`); non-GET requests also need the `X-CSRF-Token` header and a JSON body. Without a valid session the answer is always `401`
- **Authorization:** owner only (single-shop owner role), re-checked in the database on every request
- **Request body (JSON, unknown fields are rejected):** `{ quantity: integer >= 0, reason }`
- **Response:** `{ data: { productId, stock } }`
- **Errors:** 400 (same as current), 404

#### `PATCH /api/owner/inventory/:productId/reorder-level`

Change the low-stock threshold (does not change stock).

- **Authentication:** owner session cookie (from `POST /api/auth/login`); non-GET requests also need the `X-CSRF-Token` header and a JSON body. Without a valid session the answer is always `401`
- **Authorization:** owner only (single-shop owner role), re-checked in the database on every request
- **Request body (JSON, unknown fields are rejected):** `{ reorderLevel }`
- **Response:** `{ data: { productId, reorderLevel, stock } }`

### Orders

#### `GET /api/owner/orders`

List orders with search and filters.

- **Authentication:** owner session cookie (from `POST /api/auth/login`); non-GET requests also need the `X-CSRF-Token` header and a JSON body. Without a valid session the answer is always `401`
- **Authorization:** owner only (single-shop owner role), re-checked in the database on every request
- **Query parameters:** status, q (order number, name or phone), from, to (Pakistan dates, by placed date), page, limit, sort (newest|oldest|total)
- **Response:** `{ data: [order], meta }; order = { id, orderNumber, status, customerId, customer{name,phone,email,city,address}, paymentMethod, createdVia, subtotal, deliveryFee, total, itemCount, cancelReason, placedAt, completedAt, cancelledAt }`

#### `GET /api/owner/orders/:id`

One order with its item snapshots (price and cost at order time).

- **Authentication:** owner session cookie (from `POST /api/auth/login`); non-GET requests also need the `X-CSRF-Token` header and a JSON body. Without a valid session the answer is always `401`
- **Authorization:** owner only (single-shop owner role), re-checked in the database on every request
- **Response:** `{ data: order + { items: [{ productId, sku, name, quantity, unitPrice, unitCost, lineTotal, image }] } }`
- **Errors:** 404

#### `GET /api/owner/orders/:id/history`

Status timeline of an order.

- **Authentication:** owner session cookie (from `POST /api/auth/login`); non-GET requests also need the `X-CSRF-Token` header and a JSON body. Without a valid session the answer is always `401`
- **Authorization:** owner only (single-shop owner role), re-checked in the database on every request
- **Response:** `{ data: [{ from, to, note, by, at }] }`
- **Errors:** 404

#### `POST /api/owner/orders`

Owner creates an order for a customer (same server-side pricing as checkout).

- **Authentication:** owner session cookie (from `POST /api/auth/login`); non-GET requests also need the `X-CSRF-Token` header and a JSON body. Without a valid session the answer is always `401`
- **Authorization:** owner only (single-shop owner role), re-checked in the database on every request
- **Request body (JSON, unknown fields are rejected):** `{ customer: { name, phone, email?, city, address }, items: [{ productId, quantity }] }`
- **Response:** `201 { data: order }`
- **Errors:** 400, 409 PRODUCT_UNAVAILABLE / INSUFFICIENT_STOCK

#### `POST /api/owner/orders/:id/status`

Move an order along the approved path: pending -> processing -> completed; pending|processing -> cancelled. Cancelling returns the stock exactly once.

- **Authentication:** owner session cookie (from `POST /api/auth/login`); non-GET requests also need the `X-CSRF-Token` header and a JSON body. Without a valid session the answer is always `401`
- **Authorization:** owner only (single-shop owner role), re-checked in the database on every request
- **Request body (JSON, unknown fields are rejected):** `{ status: processing|completed|cancelled, note? }`
- **Response:** `{ data: order }`
- **Errors:** 404, 409 STATUS_NOT_ALLOWED (also for a repeated cancel)

### Sales

#### `GET /api/owner/sales`

List walk-in sales.

- **Authentication:** owner session cookie (from `POST /api/auth/login`); non-GET requests also need the `X-CSRF-Token` header and a JSON body. Without a valid session the answer is always `401`
- **Authorization:** owner only (single-shop owner role), re-checked in the database on every request
- **Query parameters:** q (sale number), method (cash|easypaisa|jazzcash|bank_transfer), from, to, state (all|live|voided), page, limit
- **Response:** `{ data: [{ id, saleNumber, paymentMethod, total, itemCount, soldAt, voided, voidedAt, voidReason, recordedBy }], meta }`

#### `GET /api/owner/sales/:id`

One sale with its item snapshots.

- **Authentication:** owner session cookie (from `POST /api/auth/login`); non-GET requests also need the `X-CSRF-Token` header and a JSON body. Without a valid session the answer is always `401`
- **Authorization:** owner only (single-shop owner role), re-checked in the database on every request
- **Response:** `{ data: sale + { items } }`
- **Errors:** 404

#### `POST /api/owner/sales`

Record a walk-in sale. Prices and total come from the database; stock is reduced in the same transaction.

- **Authentication:** owner session cookie (from `POST /api/auth/login`); non-GET requests also need the `X-CSRF-Token` header and a JSON body. Without a valid session the answer is always `401`
- **Authorization:** owner only (single-shop owner role), re-checked in the database on every request
- **Request body (JSON, unknown fields are rejected):** `{ paymentMethod, items: [{ productId, quantity }], soldAt? (ISO UTC datetime, not in the future) }`
- **Response:** `201 { data: sale }`
- **Errors:** 400, 409 PRODUCT_UNAVAILABLE / INSUFFICIENT_STOCK

#### `POST /api/owner/sales/:id/void`

Void a sale: it stays on record and its stock returns exactly once.

- **Authentication:** owner session cookie (from `POST /api/auth/login`); non-GET requests also need the `X-CSRF-Token` header and a JSON body. Without a valid session the answer is always `401`
- **Authorization:** owner only (single-shop owner role), re-checked in the database on every request
- **Request body (JSON, unknown fields are rejected):** `{ reason }`
- **Response:** `{ data: sale }`
- **Errors:** 404, 409 ALREADY_VOIDED

### Expenses

#### `GET /api/owner/expenses`

List expenses with filters; meta.totalAmount is the sum of all matches.

- **Authentication:** owner session cookie (from `POST /api/auth/login`); non-GET requests also need the `X-CSRF-Token` header and a JSON body. Without a valid session the answer is always `401`
- **Authorization:** owner only (single-shop owner role), re-checked in the database on every request
- **Query parameters:** q, categoryId, kind (all|operating|stock), from, to (YYYY-MM-DD), page, limit
- **Response:** `{ data: [{ id, date, categoryId, category, isStockPurchase, amount, description, purchaseId, linkedToPurchase, createdAt }], meta }`

#### `GET /api/owner/expenses/categories`

List expense categories.

- **Authentication:** owner session cookie (from `POST /api/auth/login`); non-GET requests also need the `X-CSRF-Token` header and a JSON body. Without a valid session the answer is always `401`
- **Authorization:** owner only (single-shop owner role), re-checked in the database on every request
- **Response:** `{ data: [{ id, name, isStockPurchase, isActive }] }`

#### `POST /api/owner/expenses/categories`

Create an operating expense category.

- **Authentication:** owner session cookie (from `POST /api/auth/login`); non-GET requests also need the `X-CSRF-Token` header and a JSON body. Without a valid session the answer is always `401`
- **Authorization:** owner only (single-shop owner role), re-checked in the database on every request
- **Request body (JSON, unknown fields are rejected):** `{ name }`
- **Response:** `201 { data: category }`
- **Errors:** 409 DUPLICATE

#### `PATCH /api/owner/expenses/categories/:id`

Rename or deactivate an expense category.

- **Authentication:** owner session cookie (from `POST /api/auth/login`); non-GET requests also need the `X-CSRF-Token` header and a JSON body. Without a valid session the answer is always `401`
- **Authorization:** owner only (single-shop owner role), re-checked in the database on every request
- **Request body (JSON, unknown fields are rejected):** `any of { name, isActive }`
- **Response:** `{ data: category }`

#### `GET /api/owner/expenses/:id`

One expense.

- **Authentication:** owner session cookie (from `POST /api/auth/login`); non-GET requests also need the `X-CSRF-Token` header and a JSON body. Without a valid session the answer is always `401`
- **Authorization:** owner only (single-shop owner role), re-checked in the database on every request
- **Response:** `{ data: expense }`
- **Errors:** 404

#### `POST /api/owner/expenses`

Record an expense.

- **Authentication:** owner session cookie (from `POST /api/auth/login`); non-GET requests also need the `X-CSRF-Token` header and a JSON body. Without a valid session the answer is always `401`
- **Authorization:** owner only (single-shop owner role), re-checked in the database on every request
- **Request body (JSON, unknown fields are rejected):** `{ date, categoryId, amount (>0), description }`
- **Response:** `201 { data: expense }`
- **Errors:** 400

#### `PATCH /api/owner/expenses/:id`

Edit an expense. Expenses created by a supplier purchase cannot be edited.

- **Authentication:** owner session cookie (from `POST /api/auth/login`); non-GET requests also need the `X-CSRF-Token` header and a JSON body. Without a valid session the answer is always `401`
- **Authorization:** owner only (single-shop owner role), re-checked in the database on every request
- **Request body (JSON, unknown fields are rejected):** `any of { date, categoryId, amount, description }`
- **Response:** `{ data: expense }`
- **Errors:** 404, 409 RULE_VIOLATION

#### `DELETE /api/owner/expenses/:id`

Delete an expense. Expenses created by a supplier purchase cannot be deleted.

- **Authentication:** owner session cookie (from `POST /api/auth/login`); non-GET requests also need the `X-CSRF-Token` header and a JSON body. Without a valid session the answer is always `401`
- **Authorization:** owner only (single-shop owner role), re-checked in the database on every request
- **Response:** `{ data: { id, deleted: true } }`
- **Errors:** 404, 409 RULE_VIOLATION

### Customers

#### `GET /api/owner/customers`

List and search customers (contains personal data: owner only).

- **Authentication:** owner session cookie (from `POST /api/auth/login`); non-GET requests also need the `X-CSRF-Token` header and a JSON body. Without a valid session the answer is always `401`
- **Authorization:** owner only (single-shop owner role), re-checked in the database on every request
- **Query parameters:** q (name, phone, email), city, page, limit
- **Response:** `{ data: [{ id, name, phone, email, city, address, source, orderCount, completedSpend, lastOrderAt, createdAt }], meta }`

#### `GET /api/owner/customers/:id`

One customer.

- **Authentication:** owner session cookie (from `POST /api/auth/login`); non-GET requests also need the `X-CSRF-Token` header and a JSON body. Without a valid session the answer is always `401`
- **Authorization:** owner only (single-shop owner role), re-checked in the database on every request
- **Response:** `{ data: customer }`
- **Errors:** 404

#### `GET /api/owner/customers/:id/orders`

A customer's order history.

- **Authentication:** owner session cookie (from `POST /api/auth/login`); non-GET requests also need the `X-CSRF-Token` header and a JSON body. Without a valid session the answer is always `401`
- **Authorization:** owner only (single-shop owner role), re-checked in the database on every request
- **Query parameters:** page, limit
- **Response:** `{ data: [{ id, orderNumber, status, total, placedAt }], meta }`
- **Errors:** 404

#### `PATCH /api/owner/customers/:id`

Edit contact details (the phone number is the identity and cannot be changed). Old orders keep the details they were placed with.

- **Authentication:** owner session cookie (from `POST /api/auth/login`); non-GET requests also need the `X-CSRF-Token` header and a JSON body. Without a valid session the answer is always `401`
- **Authorization:** owner only (single-shop owner role), re-checked in the database on every request
- **Request body (JSON, unknown fields are rejected):** `any of { name, email (or null), city, address }`
- **Response:** `{ data: customer }`

### Suppliers

#### `GET /api/owner/suppliers`

List and search suppliers.

- **Authentication:** owner session cookie (from `POST /api/auth/login`); non-GET requests also need the `X-CSRF-Token` header and a JSON body. Without a valid session the answer is always `401`
- **Authorization:** owner only (single-shop owner role), re-checked in the database on every request
- **Query parameters:** q, active (true|false), page, limit
- **Response:** `{ data: [{ id, name, contactPerson, phone, email, city, address, supplies, isActive, purchaseCount, purchaseTotal, createdAt }], meta }`

#### `GET /api/owner/suppliers/:id`

One supplier.

- **Authentication:** owner session cookie (from `POST /api/auth/login`); non-GET requests also need the `X-CSRF-Token` header and a JSON body. Without a valid session the answer is always `401`
- **Authorization:** owner only (single-shop owner role), re-checked in the database on every request
- **Response:** `{ data: supplier }`
- **Errors:** 404

#### `POST /api/owner/suppliers`

Add a supplier.

- **Authentication:** owner session cookie (from `POST /api/auth/login`); non-GET requests also need the `X-CSRF-Token` header and a JSON body. Without a valid session the answer is always `401`
- **Authorization:** owner only (single-shop owner role), re-checked in the database on every request
- **Request body (JSON, unknown fields are rejected):** `{ name, phone, contactPerson?, email?, city?, address?, supplies? }`
- **Response:** `201 { data: supplier }`
- **Errors:** 409 DUPLICATE (name)

#### `PATCH /api/owner/suppliers/:id`

Update or deactivate a supplier (suppliers with purchases are never deleted).

- **Authentication:** owner session cookie (from `POST /api/auth/login`); non-GET requests also need the `X-CSRF-Token` header and a JSON body. Without a valid session the answer is always `401`
- **Authorization:** owner only (single-shop owner role), re-checked in the database on every request
- **Request body (JSON, unknown fields are rejected):** `any of { name, phone, contactPerson, email, city, address, supplies, isActive }`
- **Response:** `{ data: supplier }`

### Purchases

#### `GET /api/owner/purchases`

Purchase history.

- **Authentication:** owner session cookie (from `POST /api/auth/login`); non-GET requests also need the `X-CSRF-Token` header and a JSON body. Without a valid session the answer is always `401`
- **Authorization:** owner only (single-shop owner role), re-checked in the database on every request
- **Query parameters:** supplierId, from, to, page, limit
- **Response:** `{ data: [{ id, poNumber, supplierId, supplier, date, status, total, itemCount, expenseId, createdAt }], meta }`

#### `GET /api/owner/purchases/:id`

One purchase with its items.

- **Authentication:** owner session cookie (from `POST /api/auth/login`); non-GET requests also need the `X-CSRF-Token` header and a JSON body. Without a valid session the answer is always `401`
- **Authorization:** owner only (single-shop owner role), re-checked in the database on every request
- **Response:** `{ data: purchase + { items: [{ productId, sku, name, quantity, unitCost, lineTotal }] } }`
- **Errors:** 404

#### `POST /api/owner/purchases`

Record received stock from a supplier. Adds stock, writes ledger rows and creates the linked Stock purchase expense in one transaction. Purchases cannot be edited or deleted afterwards.

- **Authentication:** owner session cookie (from `POST /api/auth/login`); non-GET requests also need the `X-CSRF-Token` header and a JSON body. Without a valid session the answer is always `401`
- **Authorization:** owner only (single-shop owner role), re-checked in the database on every request
- **Request body (JSON, unknown fields are rejected):** `{ supplierId, date, items: [{ productId, quantity, unitCost }] } (one line per product)`
- **Response:** `201 { data: purchase }`
- **Errors:** 400, 409 SUPPLIER_UNAVAILABLE / PRODUCT_UNAVAILABLE

### Reports

#### `GET /api/owner/reports/summary`

Financial summary: revenue, order value, cancelled orders, profit and cash flow, kept strictly separate (see docs).

- **Authentication:** owner session cookie (from `POST /api/auth/login`); non-GET requests also need the `X-CSRF-Token` header and a JSON body. Without a valid session the answer is always `401`
- **Authorization:** owner only (single-shop owner role), re-checked in the database on every request
- **Query parameters:** from, to (Pakistan dates YYYY-MM-DD, inclusive; default: this month to today)
- **Response:** `{ data: { from, to, currency, revenue{itemsRevenue,onlineItemsRevenue,walkInRevenue,deliveryFeesCollected}, orderValue{nonCancelledOrderValue,openOrderValueBookedInPeriod,currentOpenOrders{count,value}}, cancelledOrders{count,value}, profit{cogs,grossProfit,operatingExpenses,netProfit,netProfitInclDeliveryFees}, cashFlow{cashIn,operatingExpenses,stockPurchases,cashOut,netCashFlow} } }`

#### `GET /api/owner/reports/daily-sales`

Day-by-day sales (max 92 days). Revenue counts completed orders and live walk-in sales only.

- **Authentication:** owner session cookie (from `POST /api/auth/login`); non-GET requests also need the `X-CSRF-Token` header and a JSON body. Without a valid session the answer is always `401`
- **Authorization:** owner only (single-shop owner role), re-checked in the database on every request
- **Query parameters:** from, to (required)
- **Response:** `{ data: [{ date, completedSales, itemsRevenue, onlineItemsRevenue, walkInRevenue, deliveryFees, cogs, grossProfit, ordersPlaced, orderValueBooked, cancelledOrders, cancelledValue }] }`

#### `GET /api/owner/reports/monthly-sales`

Twelve monthly rows for a year.

- **Authentication:** owner session cookie (from `POST /api/auth/login`); non-GET requests also need the `X-CSRF-Token` header and a JSON body. Without a valid session the answer is always `401`
- **Authorization:** owner only (single-shop owner role), re-checked in the database on every request
- **Query parameters:** year (e.g. 2026)
- **Response:** `{ data: [{ month, itemsRevenue, onlineItemsRevenue, walkInRevenue, deliveryFees, cogs, grossProfit, ordersPlaced, orderValueBooked }] }`

#### `GET /api/owner/reports/orders`

Orders placed in the period, counted and valued by status (pending value is NOT revenue).

- **Authentication:** owner session cookie (from `POST /api/auth/login`); non-GET requests also need the `X-CSRF-Token` header and a JSON body. Without a valid session the answer is always `401`
- **Authorization:** owner only (single-shop owner role), re-checked in the database on every request
- **Query parameters:** from, to (Pakistan dates YYYY-MM-DD, inclusive; default: this month to today)
- **Response:** `{ data: { from, to, byStatus: { pending|processing|completed|cancelled: { count, value } } } }`

#### `GET /api/owner/reports/walk-in-sales`

Walk-in sales by payment method, plus voided sales.

- **Authentication:** owner session cookie (from `POST /api/auth/login`); non-GET requests also need the `X-CSRF-Token` header and a JSON body. Without a valid session the answer is always `401`
- **Authorization:** owner only (single-shop owner role), re-checked in the database on every request
- **Query parameters:** from, to (Pakistan dates YYYY-MM-DD, inclusive; default: this month to today)
- **Response:** `{ data: { from, to, byPaymentMethod: [{ method, count, total }], totalSales, totalAmount, voided: { count, value } } }`

#### `GET /api/owner/reports/expenses`

Expenses by category with operating expenses and stock purchases kept apart.

- **Authentication:** owner session cookie (from `POST /api/auth/login`); non-GET requests also need the `X-CSRF-Token` header and a JSON body. Without a valid session the answer is always `401`
- **Authorization:** owner only (single-shop owner role), re-checked in the database on every request
- **Query parameters:** from, to (Pakistan dates YYYY-MM-DD, inclusive; default: this month to today)
- **Response:** `{ data: { from, to, byCategory: [{ category, isStockPurchase, count, total }], operatingExpenses, stockPurchases, totalCashOut } }`

#### `GET /api/owner/reports/inventory`

Inventory summary for active products.

- **Authentication:** owner session cookie (from `POST /api/auth/login`); non-GET requests also need the `X-CSRF-Token` header and a JSON body. Without a valid session the answer is always `401`
- **Authorization:** owner only (single-shop owner role), re-checked in the database on every request
- **Response:** `{ data: { activeProducts, totalUnits, stockValueAtCost, stockValueAtPrice, outOfStock, lowStock } }`

#### `GET /api/owner/reports/low-stock`

Active products at or below their reorder level.

- **Authentication:** owner session cookie (from `POST /api/auth/login`); non-GET requests also need the `X-CSRF-Token` header and a JSON body. Without a valid session the answer is always `401`
- **Authorization:** owner only (single-shop owner role), re-checked in the database on every request
- **Response:** `{ data: [{ productId, sku, name, category, stock, reorderLevel, level }] }`

#### `GET /api/owner/reports/best-sellers`

Best-selling products from completed orders and live walk-in sales.

- **Authentication:** owner session cookie (from `POST /api/auth/login`); non-GET requests also need the `X-CSRF-Token` header and a JSON body. Without a valid session the answer is always `401`
- **Authorization:** owner only (single-shop owner role), re-checked in the database on every request
- **Query parameters:** limit (1-50, default 10), from, to (optional)
- **Response:** `{ data: [{ productId, sku, name, unitsSold, itemsRevenue, cogs, grossProfit }] }`

### Settings

#### `GET /api/owner/settings`

Shop settings including owner-only fields.

- **Authentication:** owner session cookie (from `POST /api/auth/login`); non-GET requests also need the `X-CSRF-Token` header and a JSON body. Without a valid session the answer is always `401`
- **Authorization:** owner only (single-shop owner role), re-checked in the database on every request
- **Response:** `{ data: { shopName, ownerName, phone, email, address, city, openingHours, deliveryFee, freeDeliveryOver, currency, updatedAt } }`

#### `PATCH /api/owner/settings`

Update shop settings. The delivery rule applies to new orders only.

- **Authentication:** owner session cookie (from `POST /api/auth/login`); non-GET requests also need the `X-CSRF-Token` header and a JSON body. Without a valid session the answer is always `401`
- **Authorization:** owner only (single-shop owner role), re-checked in the database on every request
- **Request body (JSON, unknown fields are rejected):** `any of { shopName, ownerName, phone, email, address, city, openingHours, deliveryFee, freeDeliveryOver }`
- **Response:** `{ data: settings }`

### Audit logs

#### `GET /api/owner/audit-logs`

Read the audit log (read-only; rows can never be edited or deleted).

- **Authentication:** owner session cookie (from `POST /api/auth/login`); non-GET requests also need the `X-CSRF-Token` header and a JSON body. Without a valid session the answer is always `401`
- **Authorization:** owner only (single-shop owner role), re-checked in the database on every request
- **Query parameters:** action, page, limit
- **Response:** `{ data: [{ id, action, entityType, entityId, details, ip, by, at }], meta }`

## Real examples

Captured from the running server against a throw-away demo database (long lists shortened). Amounts are PKR.

### List products (public)

**Request** (auth: none (public))

```http
GET /api/public/products?category=clothing&limit=2
```

**Response 200**

```json
{
  "data": [
    {
      "id": 6,
      "sku": "CLT-006",
      "name": "Beige Short Kurta with Shalwar and Maroon Dupatta",
      "category": "Clothing",
      "categorySlug": "clothing",
      "description": "Beige short kurta with maroon neckline embroidery, matching shalwar and a maroon dupatta.",
      "price": 5990,
      "image": "images/products/clothing/cl6.jpg",
      "inStock": true,
      "unitsLeft": null
    },
    {
      "id": 4,
      "sku": "CLT-004",
      "name": "Brown Embroidered Kurta, Palazzo and Dupatta Set",
      "category": "Clothing",
      "categorySlug": "clothing",
      "description": "Chocolate brown set with gold embroidery on the neckline and palazzo hem, finished with an organza dupatta.",
      "price": 9990,
      "image": "images/products/clothing/cl4.jpg",
      "inStock": true,
      "unitsLeft": null
    }
  ],
  "meta": {
    "page": 1,
    "limit": 2,
    "total": 11
  }
}
```

### One product (public)

**Request** (auth: none (public))

```http
GET /api/public/products/1
```

**Response 200**

```json
{
  "data": {
    "id": 1,
    "sku": "CLT-001",
    "name": "Embroidered Maroon 3-Piece Suit",
    "category": "Clothing",
    "categorySlug": "clothing",
    "description": "Maroon shirt with floral embroidery and a cutwork border, matching trousers and a cream dupatta.",
    "price": 7490,
    "image": "images/products/clothing/cl1.jpg",
    "inStock": true,
    "unitsLeft": null,
    "images": [
      "images/products/clothing/cl1.jpg"
    ]
  }
}
```

### Place a COD order

**Request** (auth: none (public))

```http
POST /api/public/orders
Content-Type: application/json

{
  "customer": {
    "name": "Ayesha Khan",
    "phone": "0321-4455667",
    "city": "Karachi",
    "address": "Block 7, Gulshan-e-Iqbal"
  },
  "items": [
    {
      "productId": 1,
      "quantity": 1
    },
    {
      "productId": 2,
      "quantity": 2
    }
  ]
}
```

**Response 201**

```json
{
  "data": {
    "orderNumber": "DD-1043",
    "publicToken": "7a54ae42ec5e7457f7f8bdbc5364672a",
    "subtotal": 21470,
    "deliveryFee": 0,
    "total": 21470
  }
}
```

### Order rejected: client tries to set a price

**Request** (auth: none (public))

```http
POST /api/public/orders
Content-Type: application/json

{
  "customer": {
    "name": "Ayesha Khan",
    "phone": "0321-4455667",
    "city": "Karachi",
    "address": "Block 7, Gulshan-e-Iqbal"
  },
  "items": [
    {
      "productId": 1,
      "quantity": 1,
      "price": 1
    }
  ]
}
```

**Response 400**

```json
{
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Some fields are invalid",
    "requestId": "85113c12-db8c-420f-a4ca-72af7206f381",
    "details": [
      {
        "field": "items.0",
        "message": "Unrecognized key: \"price\""
      }
    ]
  }
}
```

### Order confirmation by secret token

**Request** (auth: none (public))

```http
GET /api/public/orders/7a54ae42ec5e7457f7f8bdbc5364672a
```

**Response 200**

```json
{
  "data": {
    "orderNumber": "DD-1043",
    "status": "pending",
    "placedAt": "2026-12-12T12:59:06Z",
    "paymentMethod": "cod",
    "customer": {
      "name": "Ayesha Khan",
      "phoneMasked": "0321****667",
      "city": "Karachi",
      "address": "Block 7, Gulshan-e-Iqbal"
    },
    "items": [
      {
        "name": "Embroidered Maroon 3-Piece Suit",
        "sku": "CLT-001",
        "quantity": 1,
        "unitPrice": 7490,
        "lineTotal": 7490
      },
      {
        "name": "Teal Printed 3-Piece Suit with Embroidered Neckline",
        "sku": "CLT-002",
        "quantity": 2,
        "unitPrice": 6990,
        "lineTotal": 13980
      }
    ],
    "subtotal": 21470,
    "deliveryFee": 0,
    "total": 21470
  }
}
```

### Guessing an order number does not work

**Request** (auth: none (public))

```http
GET /api/public/orders/DD-1043
```

**Response 404**

```json
{
  "error": {
    "code": "NOT_FOUND",
    "message": "Order not found",
    "requestId": "5010d4cf-5e53-4646-9b9e-2ee2f8d85487"
  }
}
```

### Owner endpoint without a session

**Request** (auth: none)

```http
GET /api/owner/products
```

**Response 401**

```json
{
  "error": {
    "code": "UNAUTHENTICATED",
    "message": "Authentication required",
    "requestId": "a135e6f2-6364-48a7-b794-9c55690c65b6"
  }
}
```

### List orders

**Request** (auth: owner session + X-CSRF-Token)

```http
GET /api/owner/orders?status=pending&limit=1
```

**Response 200**

```json
{
  "data": [
    {
      "id": 15,
      "orderNumber": "DD-1043",
      "status": "pending",
      "customerId": 1,
      "customer": {
        "name": "Ayesha Khan",
        "phone": "03214455667",
        "email": null,
        "city": "Karachi",
        "address": "Block 7, Gulshan-e-Iqbal"
      },
      "paymentMethod": "cod",
      "createdVia": "storefront",
      "subtotal": 21470,
      "deliveryFee": 0,
      "total": 21470,
      "itemCount": 3,
      "cancelReason": null,
      "placedAt": "2026-12-12T12:59:06Z",
      "completedAt": null,
      "cancelledAt": null
    }
  ],
  "meta": {
    "page": 1,
    "limit": 1,
    "total": 3
  }
}
```

### Cancel an order (stock returns)

**Request** (auth: owner session + X-CSRF-Token)

```http
POST /api/owner/orders/15/status
Content-Type: application/json

{
  "status": "cancelled",
  "note": "Customer changed mind"
}
```

**Response 200**

```json
{
  "data": {
    "id": 15,
    "orderNumber": "DD-1043",
    "status": "cancelled",
    "customerId": 1,
    "customer": {
      "name": "Ayesha Khan",
      "phone": "03214455667",
      "email": null,
      "city": "Karachi",
      "address": "Block 7, Gulshan-e-Iqbal"
    },
    "paymentMethod": "cod",
    "createdVia": "storefront",
    "subtotal": 21470,
    "deliveryFee": 0,
    "total": 21470,
    "itemCount": 3,
    "cancelReason": "Customer changed mind",
    "placedAt": "2026-12-12T12:59:06Z",
    "completedAt": null,
    "cancelledAt": "2026-12-12T12:59:06Z",
    "items": [
      {
        "productId": 1,
        "sku": "CLT-001",
        "name": "Embroidered Maroon 3-Piece Suit",
        "quantity": 1,
        "unitPrice": 7490,
        "unitCost": 5100,
        "lineTotal": 7490,
        "image": "images/products/clothing/cl1.jpg"
      },
      {
        "productId": 2,
        "sku": "CLT-002",
        "name": "Teal Printed 3-Piece Suit with Embroidered Neckline",
        "quantity": 2,
        "unitPrice": 6990,
        "unitCost": 4700,
        "lineTotal": 13980,
        "image": "images/products/clothing/cl2.jpg"
      }
    ]
  }
}
```

### Cancel again is refused

**Request** (auth: owner session + X-CSRF-Token)

```http
POST /api/owner/orders/15/status
Content-Type: application/json

{
  "status": "cancelled"
}
```

**Response 409**

```json
{
  "error": {
    "code": "STATUS_NOT_ALLOWED",
    "message": "This order status change is not allowed",
    "requestId": "e846ce28-fdbe-4935-9667-86050481dd19"
  }
}
```

### Record a walk-in sale

**Request** (auth: owner session + X-CSRF-Token)

```http
POST /api/owner/sales
Content-Type: application/json

{
  "paymentMethod": "cash",
  "items": [
    {
      "productId": 3,
      "quantity": 1
    }
  ]
}
```

**Response 201**

```json
{
  "data": {
    "id": 13,
    "saleNumber": "S-311",
    "paymentMethod": "cash",
    "total": 8950,
    "itemCount": 1,
    "soldAt": "2026-12-12T12:59:06Z",
    "voided": false,
    "voidedAt": null,
    "voidReason": null,
    "recordedBy": "Test Owner",
    "items": [
      {
        "productId": 3,
        "sku": "CLT-003",
        "name": "Printed Winter Suit with Shawl Dupatta, Charcoal",
        "quantity": 1,
        "unitPrice": 8950,
        "unitCost": 6200,
        "lineTotal": 8950
      }
    ]
  }
}
```

### Stock adjustment below zero is refused

**Request** (auth: owner session + X-CSRF-Token)

```http
POST /api/owner/inventory/3/adjust
Content-Type: application/json

{
  "delta": -100000,
  "reason": "Test below zero"
}
```

**Response 409**

```json
{
  "error": {
    "code": "INSUFFICIENT_STOCK",
    "message": "Stock cannot go below zero",
    "requestId": "f0eb2f51-e81a-47ba-8970-0c0284212ff0"
  }
}
```

### Record a supplier purchase

**Request** (auth: owner session + X-CSRF-Token)

```http
POST /api/owner/purchases
Content-Type: application/json

{
  "supplierId": 1,
  "date": "2026-12-12",
  "items": [
    {
      "productId": 3,
      "quantity": 5,
      "unitCost": 400
    }
  ]
}
```

**Response 201**

```json
{
  "data": {
    "id": 4,
    "poNumber": "PO-105",
    "supplierId": 1,
    "supplier": "Gul Ahmed Wholesale Traders",
    "date": "2026-12-12",
    "status": "received",
    "total": 2000,
    "itemCount": 5,
    "expenseId": 10,
    "createdAt": "2026-12-12T12:59:06Z",
    "items": [
      {
        "productId": 3,
        "sku": "CLT-003",
        "name": "Printed Winter Suit with Shawl Dupatta, Charcoal",
        "quantity": 5,
        "unitCost": 400,
        "lineTotal": 2000
      }
    ]
  }
}
```

### Financial summary

**Request** (auth: owner session + X-CSRF-Token)

```http
GET /api/owner/reports/summary?from=2020-01-01&to=2026-12-13
```

**Response 200**

```json
{
  "data": {
    "from": "2020-01-01",
    "to": "2026-12-13",
    "currency": "PKR",
    "revenue": {
      "itemsRevenue": 141690,
      "onlineItemsRevenue": 91370,
      "walkInRevenue": 50320,
      "deliveryFeesCollected": 500
    },
    "orderValue": {
      "nonCancelledOrderValue": 116109,
      "openOrderValueBookedInPeriod": 24239,
      "currentOpenOrders": {
        "count": 4,
        "value": 24239
      }
    },
    "cancelledOrders": {
      "count": 2,
      "value": 26470
    },
    "profit": {
      "cogs": 96750,
      "grossProfit": 44940,
      "operatingExpenses": 107300,
      "netProfit": -62360,
      "netProfitInclDeliveryFees": -61860
    },
    "cashFlow": {
      "cashIn": 142190,
      "operatingExpenses": 107300,
      "stockPurchases": 191000,
      "cashOut": 298300,
      "netCashFlow": -156110
    }
  }
}
```

