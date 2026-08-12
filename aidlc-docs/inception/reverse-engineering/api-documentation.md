# API Documentation

All endpoints are mounted under `/api` by `packages/api/src/index.ts`. Request and response bodies are JSON. Authentication is a bearer token in the `Authorization` header: `Authorization: Bearer <token>`.

## Endpoint Summary

| Method | Path | Auth | Role | Rate Limit | Business Transaction |
|--------|------|------|------|-----------|---------------------|
| POST | `/api/auth/login` | No | - | authRateLimit | BT-02 |
| POST | `/api/auth/register` | No | - | authRateLimit | BT-01 |
| GET | `/api/products` | No | - | none | BT-03 |
| GET | `/api/products/:id` | No | - | none | BT-04 |
| POST | `/api/products` | Yes | admin | protectedRouteRateLimit | BT-08 |
| PUT | `/api/products/:id` | Yes | admin | protectedRouteRateLimit | BT-09 |
| DELETE | `/api/products/:id` | Yes | admin | protectedRouteRateLimit | BT-10 |
| POST | `/api/products/generate-image` | Yes | admin | protectedRouteRateLimit | BT-11 |
| GET | `/api/orders` | Yes | any | protectedRouteRateLimit | BT-06 |
| GET | `/api/orders/:id` | Yes | any (ownership enforced) | protectedRouteRateLimit | BT-07 |
| POST | `/api/orders` | Yes | any | protectedRouteRateLimit | BT-05 |
| PATCH | `/api/orders/:id/status` | Yes | admin | protectedRouteRateLimit | BT-12 |
| GET | `/api/analytics/dashboard` | Yes | admin | protectedRouteRateLimit | BT-13 |
| GET | `/api/analytics/inventory` | Yes | admin | protectedRouteRateLimit | BT-14 |
| GET | `/images/*` | No | - | none | static asset serving |

Rate limits: `authRateLimit` is 20 requests per 15 minutes; `protectedRouteRateLimit` is 300 requests per 15 minutes. Both use an in-memory per-process store.

## REST APIs

### Login
- **Method**: POST
- **Path**: `/api/auth/login`
- **Purpose**: Authenticate a user and issue a bearer token (BT-02)
- **Auth**: none
- **Request**:
  ```json
  { "email": "admin@inventrix.com", "password": "admin123" }
  ```
- **Response 200**:
  ```json
  {
    "token": "<jwt>",
    "user": { "id": 1, "email": "admin@inventrix.com", "name": "Admin User", "role": "admin" }
  }
  ```
- **Response 401**: `{ "error": "Invalid credentials" }` - returned for both unknown email and wrong password
- **Response 429**: `{ "error": "Too many authentication attempts, please try again later" }`
- **Notes**: the token payload carries `id`, `email` and `role` and expires in 7 days. The password hash is never returned. `email` and `password` are not validated for presence or format before use.

### Register
- **Method**: POST
- **Path**: `/api/auth/register`
- **Purpose**: Create a customer account and authenticate immediately (BT-01)
- **Auth**: none
- **Request**:
  ```json
  { "email": "new@example.com", "password": "secret", "name": "New User" }
  ```
- **Response 201**:
  ```json
  {
    "token": "<jwt>",
    "user": { "id": 3, "email": "new@example.com", "name": "New User", "role": "customer" }
  }
  ```
- **Response 400**: `{ "error": "Email already registered" }`
- **Notes**: the role is always forced to `customer`; it cannot be supplied by the caller. There is no password strength policy, no email format validation and no confirmation step.

### List Products
- **Method**: GET
- **Path**: `/api/products`
- **Purpose**: Return the full catalog for the storefront (BT-03)
- **Auth**: none
- **Response 200**: array of Product objects ordered by `created_at` descending
- **Notes**: unpaginated. Returns every column of every row, including `stock`.

### Get Product
- **Method**: GET
- **Path**: `/api/products/:id`
- **Purpose**: Return a single catalog item (BT-04)
- **Auth**: none
- **Response 200**: a Product object
- **Response 404**: `{ "error": "Product not found" }`

### Create Product
- **Method**: POST
- **Path**: `/api/products`
- **Purpose**: Add a catalog item (BT-08)
- **Auth**: bearer token, role `admin`
- **Request**:
  ```json
  {
    "name": "Standing Desk",
    "description": "Height adjustable desk",
    "price": 499.99,
    "stock": 20,
    "image_url": "/images/standing-desk.png"
  }
  ```
- **Response 201**: the created object including its generated `id`
- **Response 401 / 403**: `{ "error": "Authentication required" }` / `{ "error": "Invalid token" }` / `{ "error": "Admin access required" }`
- **Notes**: no field validation. Missing fields are inserted as `undefined`, and `name` and `price` are declared `NOT NULL` in the schema, so an incomplete payload surfaces as an unhandled database error rather than a 400.

### Update Product
- **Method**: PUT
- **Path**: `/api/products/:id`
- **Purpose**: Revise a catalog item, including stock and price (BT-09)
- **Auth**: bearer token, role `admin`
- **Request**: same shape as create
- **Response 200**: the submitted fields echoed back with the path `id`
- **Notes**: a full replacement, not a partial update - every column is overwritten. The response is not read back from the database, and no 404 is returned when the id does not exist.

### Delete Product
- **Method**: DELETE
- **Path**: `/api/products/:id`
- **Purpose**: Remove a catalog item (BT-10)
- **Auth**: bearer token, role `admin`
- **Response 204**: empty body
- **Notes**: a hard delete with no check for referencing `order_items`. Because SQLite does not enforce foreign keys unless `PRAGMA foreign_keys = ON` is set (it is not set here), deleting a product leaves order line items pointing at a missing product, which breaks the joins used by order detail and the analytics top-products query.

### Generate Product Image
- **Method**: POST
- **Path**: `/api/products/generate-image`
- **Purpose**: Produce an AI product photograph (BT-11)
- **Auth**: bearer token, role `admin`
- **Request**:
  ```json
  { "productName": "Standing Desk", "description": "Height adjustable desk" }
  ```
- **Response 200**: `{ "imageUrl": "/images/1754963969000-standing-desk.png" }`
- **Response 500**: `{ "error": "Image generation failed" }`
- **Notes**: synchronous call to Amazon Bedrock `amazon.nova-canvas-v1:0`, one 512x512 standard-quality image, `cfgScale` 7.0, with a negative prompt excluding people, hands and low-quality artefacts. The PNG is written to `public/images` with a `Date.now()`-prefixed slug of the product name. The underlying error is logged nowhere and not surfaced to the caller.

### List Orders
- **Method**: GET
- **Path**: `/api/orders`
- **Purpose**: Return orders visible to the caller (BT-06)
- **Auth**: bearer token
- **Response 200 (admin)**: all orders joined to users, including `user_name` and `user_email`, ordered by `created_at` descending
- **Response 200 (customer)**: only the caller's own orders, ordered by `created_at` descending
- **Notes**: unpaginated. Role scoping is applied server-side, so a customer cannot see other customers' orders.

### Get Order
- **Method**: GET
- **Path**: `/api/orders/:id`
- **Purpose**: Return one order with its line items (BT-07)
- **Auth**: bearer token
- **Response 200**:
  ```json
  {
    "id": 12,
    "user_id": 2,
    "subtotal": 1299.99,
    "gst": 129.999,
    "total": 1429.989,
    "status": "pending",
    "created_at": "2026-08-12 01:00:00",
    "user_name": "Customer User",
    "user_email": "customer@inventrix.com",
    "items": [
      { "id": 20, "order_id": 12, "product_id": 1, "quantity": 1, "price": 1299.99, "product_name": "Laptop Pro 15\"" }
    ]
  }
  ```
- **Response 403**: `{ "error": "Access denied" }` when a non-admin requests another user's order
- **Response 404**: `{ "error": "Order not found" }`
- **Notes**: this endpoint returns `user_name` and `user_email` to the owning customer as well as to admins.

### Create Order
- **Method**: POST
- **Path**: `/api/orders`
- **Purpose**: Place an order, price it and draw down stock (BT-05)
- **Auth**: bearer token
- **Request**:
  ```json
  { "items": [ { "product_id": 1, "quantity": 2 } ] }
  ```
- **Response 201**:
  ```json
  { "id": 12, "subtotal": 2599.98, "gst": 259.998, "total": 2859.978, "status": "pending" }
  ```
- **Response 400**: `{ "error": "Insufficient stock for product <id>" }` - also returned when the product does not exist
- **Business rules**:
  1. Every line item must reference an existing product with `stock >= quantity`
  2. `subtotal` is the sum of the current server-side product price multiplied by quantity; the client cannot influence price
  3. `gst` is `subtotal * 0.1` (hard-coded 10%)
  4. `total` is `subtotal + gst`
  5. The order is created with status `pending`
  6. Each line item records the unit price at time of purchase
  7. Each product's stock is decremented by the ordered quantity
- **Notes**: validation and mutation are separate loops with no enclosing transaction and no atomic stock guard, so concurrent requests can oversell and a mid-loop failure can leave a partially written order. Monetary values are stored as SQLite `REAL`, so `gst` and `total` carry floating-point representation error (visible above as `129.999`). `items` is not validated as a non-empty array, so an empty array creates a zero-value order and a missing `items` field throws.

### Update Order Status
- **Method**: PATCH
- **Path**: `/api/orders/:id/status`
- **Purpose**: Advance order fulfillment (BT-12)
- **Auth**: bearer token, role `admin`
- **Request**: `{ "status": "shipped" }`
- **Response 200**: `{ "id": "12", "status": "shipped" }`
- **Notes**: allowed values are constrained only by the table `CHECK` constraint, so an invalid value produces an unhandled database error rather than a 400. There is no state machine: any status may transition to any other, including from `delivered` back to `pending`. Cancelling an order does not restore product stock, although cancelled orders are excluded from revenue.

### Analytics Dashboard
- **Method**: GET
- **Path**: `/api/analytics/dashboard`
- **Purpose**: Admin KPI summary (BT-13)
- **Auth**: bearer token, role `admin`
- **Response 200**:
  ```json
  {
    "summary": { "totalRevenue": 4289.97, "totalOrders": 3, "totalProducts": 24, "lowStockItems": 0 },
    "recentOrders": [ { "id": 12, "total": 1429.99, "status": "pending", "created_at": "...", "user_name": "Customer User" } ],
    "topProducts": [ { "name": "Laptop Pro 15\"", "total_sold": 3, "revenue": 3899.97 } ],
    "ordersByStatus": [ { "status": "pending", "count": 3 } ]
  }
  ```
- **Business rules**: revenue excludes orders with status `cancelled`; low stock means `stock < 10`; `recentOrders` is capped at 10; `topProducts` is the top 5 by units sold
- **Notes**: seven separate aggregate queries per request, each a full scan of the relevant table. Acceptable at seed scale, but there are no supporting indexes.

### Inventory Status
- **Method**: GET
- **Path**: `/api/analytics/inventory`
- **Purpose**: Stock overview sorted most-urgent-first (BT-14)
- **Auth**: bearer token, role `admin`
- **Response 200**:
  ```json
  [ { "id": 7, "name": "Desk Lamp LED", "stock": 4, "price": 39.99, "status": "low_stock" } ]
  ```
- **Business rules**: `status` is derived as `out_of_stock` when stock equals 0, `low_stock` when stock is below 10, otherwise `in_stock`. Ordered by `stock` ascending.

### Static Images
- **Method**: GET
- **Path**: `/images/<filename>`
- **Purpose**: Serve seeded and AI-generated product images
- **Auth**: none
- **Notes**: served by `express.static` from `packages/api/public/images`. The static mount is resolved relative to the compiled module directory, while `imageGenerator` writes using `process.cwd()`, so generated images are only reachable when the process is started from the `packages/api` directory.

## Internal APIs

### middleware/auth.ts
- `authenticate(req: AuthRequest, res: Response, next: NextFunction): void`
  - Reads `Authorization`, strips the `Bearer ` prefix, verifies the token, assigns `req.user = { id, email, role }`, calls `next()`. Responds 401 `Authentication required` when the header is absent, 401 `Invalid token` on verification failure.
- `requireAdmin(req: AuthRequest, res: Response, next: NextFunction): void`
  - Responds 403 `Admin access required` unless `req.user.role === 'admin'`. Must be placed after `authenticate`.
- `generateToken(user: { id: number; email: string; role: string }): string`
  - Signs the supplied claims with `JWT_SECRET` (fallback: the literal `inventrix-secret-key-change-in-production`) and a 7-day expiry.
- `interface AuthRequest extends Request` with optional `user?: { id: number; email: string; role: string }`

### middleware/rateLimit.ts
- `authRateLimit: RequestHandler` - 15-minute window, 20 requests, draft-8 standard headers, legacy headers disabled
- `protectedRouteRateLimit: RequestHandler` - 15-minute window, 300 requests, same header configuration

### db.ts
- `initDb(): void` - creates the four tables if absent, then seeds two users and 24 products when `users` is empty
- `default export: Database` - the shared synchronous `better-sqlite3` handle opened against `inventrix.db`

### services/imageGenerator.ts
- `generateProductImage(productName: string, description: string): Promise<string>`
  - Builds the prompt `professional product photography of {productName}, {description}, clean white background, studio lighting, high quality, commercial photography` with a negative prompt, invokes `amazon.nova-canvas-v1:0` for one 512x512 standard image at `cfgScale` 7.0, decodes `result.images[0]` from base64, ensures `public/images` exists, writes `{timestamp}-{slugified-name}.png`, and returns `/images/{filename}`. Throws on SDK or filesystem failure; the caller converts this to a 500.

### frontend context/AuthContext.tsx
- `useAuth(): AuthContextType` - throws `useAuth must be used within AuthProvider` when the provider is absent
- `AuthContextType`:
  - `user: User | null`
  - `token: string | null`
  - `login(email: string, password: string): Promise<void>` - throws `Login failed` on a non-2xx response
  - `register(email: string, password: string, name: string): Promise<void>` - throws `Registration failed` on a non-2xx response
  - `logout(): void` - clears state and both `localStorage` keys

## Data Models

### User
- **Table**: `users`
- **Fields**:
  - `id` INTEGER PRIMARY KEY AUTOINCREMENT
  - `email` TEXT UNIQUE NOT NULL
  - `password` TEXT NOT NULL - bcrypt hash, cost 10
  - `name` TEXT NOT NULL
  - `role` TEXT NOT NULL CHECK IN ('admin', 'customer')
  - `created_at` DATETIME DEFAULT CURRENT_TIMESTAMP
- **Relationships**: one User has many Orders
- **Validation**: uniqueness of `email` and the `role` enum are enforced by the database only. There is no application-level email format or password strength validation.
- **Seeded rows**: `admin@inventrix.com` / `admin123` (admin) and `customer@inventrix.com` / `customer123` (customer)

### Product
- **Table**: `products`
- **Fields**:
  - `id` INTEGER PRIMARY KEY AUTOINCREMENT
  - `name` TEXT NOT NULL
  - `description` TEXT
  - `price` REAL NOT NULL
  - `stock` INTEGER NOT NULL DEFAULT 0
  - `image_url` TEXT
  - `created_at` DATETIME DEFAULT CURRENT_TIMESTAMP
- **Relationships**: one Product appears in many OrderItems
- **Validation**: `NOT NULL` on `name` and `price` only. There is no non-negative constraint on `price` or `stock`, and no uniqueness on `name` - the seed data itself contains two rows named `Tablet 10"` at different prices.
- **Derived attributes**: inventory status (`out_of_stock`, `low_stock`, `in_stock`) is computed in the analytics query, not stored.

### Order
- **Table**: `orders`
- **Fields**:
  - `id` INTEGER PRIMARY KEY AUTOINCREMENT
  - `user_id` INTEGER NOT NULL, FOREIGN KEY to `users(id)`
  - `subtotal` REAL NOT NULL
  - `gst` REAL NOT NULL
  - `total` REAL NOT NULL
  - `status` TEXT NOT NULL CHECK IN ('pending', 'processing', 'shipped', 'delivered', 'cancelled')
  - `created_at` DATETIME DEFAULT CURRENT_TIMESTAMP
- **Relationships**: one Order belongs to one User and has many OrderItems
- **Validation**: the status enum is enforced by the `CHECK` constraint. Monetary totals are stored as computed snapshots, not recomputed on read.
- **Notes**: the declared foreign key is not enforced at runtime because `PRAGMA foreign_keys` is left at its default `OFF`.

### OrderItem
- **Table**: `order_items`
- **Fields**:
  - `id` INTEGER PRIMARY KEY AUTOINCREMENT
  - `order_id` INTEGER NOT NULL, FOREIGN KEY to `orders(id)`
  - `product_id` INTEGER NOT NULL, FOREIGN KEY to `products(id)`
  - `quantity` INTEGER NOT NULL
  - `price` REAL NOT NULL - the unit price captured at purchase time
- **Relationships**: belongs to one Order and references one Product
- **Validation**: none beyond `NOT NULL`. No positive-quantity constraint.
- **Purpose of `price`**: preserves historical pricing so that later catalog price changes do not retroactively alter past orders.

### Entity Relationship Diagram

```mermaid
erDiagram
    USERS ||--o{ ORDERS : places
    ORDERS ||--o{ ORDER_ITEMS : contains
    PRODUCTS ||--o{ ORDER_ITEMS : referenced_by

    USERS {
        INTEGER id PK
        TEXT email UK
        TEXT password
        TEXT name
        TEXT role
        DATETIME created_at
    }
    PRODUCTS {
        INTEGER id PK
        TEXT name
        TEXT description
        REAL price
        INTEGER stock
        TEXT image_url
        DATETIME created_at
    }
    ORDERS {
        INTEGER id PK
        INTEGER user_id FK
        REAL subtotal
        REAL gst
        REAL total
        TEXT status
        DATETIME created_at
    }
    ORDER_ITEMS {
        INTEGER id PK
        INTEGER order_id FK
        INTEGER product_id FK
        INTEGER quantity
        REAL price
    }
```

### Text Alternative

- `users` one-to-many `orders` via `orders.user_id`
- `orders` one-to-many `order_items` via `order_items.order_id`
- `products` one-to-many `order_items` via `order_items.product_id`
- No indexes are defined beyond the implicit primary keys and the unique index on `users.email`
