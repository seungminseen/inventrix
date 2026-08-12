# Interaction Diagrams

How each business transaction is implemented across components. Component names refer to the modules inventoried in `code-structure.md`.

## Business Transaction to Component Map

| ID | Business Transaction | Frontend | API Route | Middleware | Service | Persistence |
|----|---------------------|----------|-----------|------------|---------|-------------|
| BT-01 | Customer Registration | Register.tsx, AuthContext | POST /api/auth/register | authRateLimit | - | users |
| BT-02 | User Login | Login.tsx, AuthContext | POST /api/auth/login | authRateLimit | - | users |
| BT-03 | Browse Catalog | Storefront.tsx | GET /api/products | none | - | products |
| BT-04 | View Product Detail | ProductDetail.tsx | GET /api/products/:id | none | - | products |
| BT-05 | Place Order | ProductDetail.tsx | POST /api/orders | rateLimit, authenticate | - | products, orders, order_items |
| BT-06 | View My Orders | Orders.tsx | GET /api/orders | rateLimit, authenticate | - | orders |
| BT-07 | View Order Detail | (no dedicated page) | GET /api/orders/:id | rateLimit, authenticate | - | orders, users, order_items, products |
| BT-08 | Create Product | AdminProducts.tsx | POST /api/products | rateLimit, authenticate, requireAdmin | - | products |
| BT-09 | Update Product | AdminProducts.tsx | PUT /api/products/:id | rateLimit, authenticate, requireAdmin | - | products |
| BT-10 | Delete Product | AdminProducts.tsx | DELETE /api/products/:id | rateLimit, authenticate, requireAdmin | - | products |
| BT-11 | Generate Product Image | AdminProducts.tsx | POST /api/products/generate-image | rateLimit, authenticate, requireAdmin | imageGenerator | filesystem, Bedrock |
| BT-12 | Manage Order Fulfillment | AdminOrders.tsx | PATCH /api/orders/:id/status | rateLimit, authenticate, requireAdmin | - | orders |
| BT-13 | View Business Dashboard | AdminDashboard.tsx | GET /api/analytics/dashboard | rateLimit, authenticate, requireAdmin | - | orders, users, products, order_items |
| BT-14 | Review Inventory Status | AdminInventory.tsx | GET /api/analytics/inventory | rateLimit, authenticate, requireAdmin | - | products |

**Coverage gap**: `GET /api/orders/:id` (BT-07) is fully implemented on the API but no frontend page calls it. `Orders.tsx` and `AdminOrders.tsx` both use the list endpoint only, so order line items are never displayed in the UI.

## BT-01 Customer Registration

```mermaid
sequenceDiagram
    participant U as Visitor
    participant P as Register.tsx
    participant C as AuthContext
    participant R as routes/auth
    participant RL as authRateLimit
    participant B as bcrypt
    participant DB as users table
    participant LS as localStorage

    U->>P: submit name, email, password
    P->>C: register(email, password, name)
    C->>R: POST /api/auth/register
    R->>RL: within 20 per 15 min
    RL-->>R: allowed
    R->>DB: SELECT id WHERE email = ?
    alt email exists
        DB-->>R: row found
        R-->>C: 400 Email already registered
        C-->>P: throw Registration failed
        P-->>U: show generic error
    else email available
        R->>B: hashSync(password, 10)
        B-->>R: hash
        R->>DB: INSERT user with role customer
        DB-->>R: lastInsertRowid
        R->>R: generateToken(id, email, customer)
        R-->>C: 201 token and user
        C->>LS: store token and user
        C-->>P: resolve
        P-->>U: navigate to storefront
    end
```

### Text Alternative
Register.tsx delegates to AuthContext.register, which posts to the auth router. The router rate-limits, checks email uniqueness, bcrypt-hashes the password at cost 10, inserts the user with the role forced to `customer`, signs a 7-day token, and returns it. AuthContext persists the token and user to localStorage and the page navigates to the storefront. A duplicate email produces a 400 which the frontend collapses into a generic "Registration failed" message.

## BT-02 User Login

```mermaid
sequenceDiagram
    participant U as User
    participant P as Login.tsx
    participant C as AuthContext
    participant R as routes/auth
    participant B as bcrypt
    participant DB as users table
    participant LS as localStorage

    U->>P: submit email and password
    P->>C: login(email, password)
    C->>R: POST /api/auth/login
    R->>DB: SELECT * WHERE email = ?
    DB-->>R: user row or undefined
    R->>B: compareSync(password, hash)
    alt no user or hash mismatch
        R-->>C: 401 Invalid credentials
        C-->>P: throw Login failed
        P-->>U: show Invalid credentials
    else match
        R->>R: generateToken(id, email, role)
        R-->>C: 200 token and sanitized user
        C->>LS: store token and user
        C-->>P: resolve
        P-->>U: navigate to storefront
    end
```

### Text Alternative
Login.tsx calls AuthContext.login, which posts credentials. The router looks up the user by email and compares the bcrypt hash. Unknown email and wrong password both return the same 401 message, which avoids user enumeration. On success a 7-day token and a user object without the password hash are returned and persisted to localStorage.

## BT-03 and BT-04 Browse Catalog and Product Detail

```mermaid
sequenceDiagram
    participant V as Visitor
    participant SF as Storefront.tsx
    participant PD as ProductDetail.tsx
    participant R as routes/products
    participant DB as products table
    participant IMG as express.static images

    V->>SF: open storefront
    SF->>R: GET /api/products
    R->>DB: SELECT * ORDER BY created_at DESC
    DB-->>R: all product rows
    R-->>SF: 200 product array
    SF->>IMG: GET each image_url
    IMG-->>SF: PNG
    SF-->>V: grid with price and stock badge

    V->>SF: click a product card
    SF->>PD: route to /products/:id
    PD->>R: GET /api/products/:id
    R->>DB: SELECT * WHERE id = ?
    alt not found
        R-->>PD: 404 Product not found
        PD-->>V: stuck on Loading
    else found
        R-->>PD: 200 product
        PD-->>V: detail with quantity input when stock above 0
    end
```

### Text Alternative
Both endpoints are unauthenticated. Storefront.tsx fetches the whole catalog in one unpaginated request and renders a card grid with an in-stock or out-of-stock badge. Clicking a card routes to ProductDetail.tsx, which fetches the single product. Note that ProductDetail.tsx does not check `res.ok`, so a 404 error body is passed to `setProduct` and the page renders "Loading..." indefinitely. The quantity input and Place Order button are only rendered when stock is above zero.

## BT-05 Place Order

```mermaid
sequenceDiagram
    participant Cu as Customer
    participant PD as ProductDetail.tsx
    participant RL as protectedRouteRateLimit
    participant A as authenticate
    participant R as routes/orders
    participant DB as SQLite

    Cu->>PD: choose quantity and Place Order
    alt not logged in
        PD-->>Cu: redirect to /login
    else logged in
        PD->>R: POST /api/orders with bearer token
        R->>RL: within 300 per 15 min
        R->>A: verify token
        A-->>R: req.user set
        loop validation pass, per item
            R->>DB: SELECT * FROM products WHERE id = ?
            DB-->>R: product row
            alt missing or stock below quantity
                R-->>PD: 400 Insufficient stock for product id
                PD-->>Cu: show Order failed
            end
            R->>R: subtotal plus price times quantity
        end
        R->>R: gst equals subtotal times 0.1
        R->>R: total equals subtotal plus gst
        R->>DB: INSERT orders status pending
        DB-->>R: orderId
        loop mutation pass, per item
            R->>DB: INSERT order_items with captured price
            R->>DB: UPDATE products SET stock equals stock minus quantity
        end
        R-->>PD: 201 order summary
        PD-->>Cu: Order placed successfully, then navigate to /orders after 2s
    end
```

### Text Alternative
ProductDetail.tsx redirects unauthenticated users to login. Otherwise it posts a single line item with the chosen quantity. The order router runs a validation pass that reads each product and rejects the whole request on the first insufficient-stock finding, accumulating the subtotal from server-side prices so the client cannot influence pricing. It then applies a hard-coded 10% GST, inserts the order as `pending`, and in a second pass inserts each line item with the captured unit price and decrements stock.

Two structural risks are visible in this flow. First, the two passes are not wrapped in a database transaction, so a failure after the order insert leaves an order with missing line items or partially decremented stock. Second, validation and decrement are separated with no atomic guard, so two concurrent orders for the same low-stock product can both pass validation and oversell.

## BT-06 and BT-07 Order History and Order Detail

```mermaid
sequenceDiagram
    participant Cu as Customer
    participant Ad as Admin
    participant O as Orders.tsx
    participant AO as AdminOrders.tsx
    participant A as authenticate
    participant R as routes/orders
    participant DB as SQLite

    Cu->>O: open My Orders
    O->>R: GET /api/orders with token
    R->>A: verify token
    R->>R: role is customer
    R->>DB: SELECT * FROM orders WHERE user_id = ?
    DB-->>R: caller's orders
    R-->>O: 200 orders
    O-->>Cu: cards with subtotal, GST 10 percent, total, status badge

    Ad->>AO: open Manage Orders
    AO->>R: GET /api/orders with token
    R->>R: role is admin
    R->>DB: SELECT orders JOIN users
    DB-->>R: all orders with customer name and email
    R-->>AO: 200 orders
    AO-->>Ad: table with customer column and status selector

    Note over R,DB: GET /api/orders/:id exists and returns line items<br/>with an ownership check, but no page calls it
```

### Text Alternative
A single list endpoint serves both audiences and branches on role. Customers receive only their own orders; admins receive all orders joined to the users table for the customer name and email. Order detail with line items is implemented server-side, including a 403 ownership check for non-admins, but no frontend page consumes it, so line items are never shown.

## BT-08 to BT-10 Product Catalog Management

```mermaid
sequenceDiagram
    participant Ad as Admin
    participant AP as AdminProducts.tsx
    participant A as authenticate and requireAdmin
    participant R as routes/products
    participant DB as products table

    Ad->>AP: open Manage Products
    AP->>R: GET /api/products
    R-->>AP: 200 catalog
    AP-->>Ad: form plus product table

    alt create
        Ad->>AP: fill form and submit
        AP->>R: POST /api/products with token
        R->>A: verify admin
        R->>DB: INSERT product
        R-->>AP: 201 created
    else update
        Ad->>AP: click Edit then submit
        AP->>R: PUT /api/products/:id with token
        R->>DB: UPDATE all columns
        R-->>AP: 200 echoed fields
    else delete
        Ad->>AP: click Delete and confirm
        AP->>R: DELETE /api/products/:id with token
        R->>DB: DELETE row
        R-->>AP: 204
    end
    AP->>R: GET /api/products
    R-->>AP: refreshed catalog
    AP-->>Ad: updated table
```

### Text Alternative
AdminProducts.tsx holds one form used for both create and edit, switching on an `editing` state. After every mutation it refetches the whole catalog rather than updating local state. Delete is a hard delete guarded only by a browser `confirm()`. Because the update is a full replacement of all columns and the form is seeded from the selected row, an admin editing a product also rewrites its stock value, which can silently overwrite a concurrent stock change from an order.

## BT-11 Generate Product Image

```mermaid
sequenceDiagram
    participant Ad as Admin
    participant AP as AdminProducts.tsx
    participant A as authenticate and requireAdmin
    participant R as routes/products
    participant S as imageGenerator
    participant BR as Amazon Bedrock Nova Canvas
    participant FS as public/images

    Ad->>AP: enter product name then click Generate Image
    alt name empty
        AP-->>Ad: alert Please enter a product name first
    else name present
        AP->>AP: set generating true, disable button
        AP->>R: POST /api/products/generate-image with token
        R->>A: verify admin
        R->>S: generateProductImage(name, description)
        S->>S: build prompt and negative prompt
        S->>BR: InvokeModel amazon.nova-canvas-v1:0, 512x512, cfgScale 7
        alt Bedrock or filesystem error
            BR-->>S: error
            S-->>R: throw
            R-->>AP: 500 Image generation failed
            AP-->>Ad: alert Image generation failed
        else success
            BR-->>S: base64 PNG
            S->>FS: mkdir recursive then write timestamped PNG
            S-->>R: /images/filename.png
            R-->>AP: 200 imageUrl
            AP->>AP: set form image_url
            AP-->>Ad: inline preview rendered
        end
        AP->>AP: set generating false
    end
```

### Text Alternative
The admin form validates that a product name is present, then calls the generate-image endpoint with the name and description. The image service composes a product-photography prompt with a negative prompt excluding people and low-quality artefacts, invokes Nova Canvas synchronously for a single 512x512 image, writes the decoded PNG under a timestamped filename, and returns its URL. The form stores the URL in `image_url` and shows a preview; the product itself is only persisted when the admin submits the form. Failures surface as a generic browser alert with no diagnostic detail, and the underlying error is neither logged nor returned.

## BT-12 Manage Order Fulfillment

```mermaid
sequenceDiagram
    participant Ad as Admin
    participant AO as AdminOrders.tsx
    participant A as authenticate and requireAdmin
    participant R as routes/orders
    participant DB as orders table

    Ad->>AO: pick a status from the row selector
    AO->>R: PATCH /api/orders/:id/status with token
    R->>A: verify admin
    R->>DB: UPDATE orders SET status = ?
    alt value outside the CHECK constraint
        DB-->>R: constraint error
        R-->>AO: unhandled 500 from Express default handler
    else valid
        DB-->>R: ok
        R-->>AO: 200 id and status
    end
    AO->>R: GET /api/orders
    R-->>AO: refreshed orders
    AO-->>Ad: table reflects new status
```

### Text Alternative
The admin order table renders a select per row bound to the current status. Choosing a value PATCHes the order and then refetches the list. The API accepts any status value the database `CHECK` constraint allows, in any order, with no state machine, no audit trail and no side effects. In particular, moving an order to `cancelled` removes it from revenue but does not return its stock to inventory.

## BT-13 and BT-14 Analytics and Inventory

```mermaid
sequenceDiagram
    participant Ad as Admin
    participant AD as AdminDashboard.tsx
    participant AI as AdminInventory.tsx
    participant A as authenticate and requireAdmin
    participant R as routes/analytics
    participant DB as SQLite

    Ad->>AD: open Admin Dashboard
    AD->>R: GET /api/analytics/dashboard with token
    R->>A: verify admin
    R->>DB: SUM total where status not cancelled
    R->>DB: COUNT orders
    R->>DB: COUNT products
    R->>DB: COUNT products where stock below 10
    R->>DB: 10 recent orders JOIN users
    R->>DB: top 5 products by SUM quantity from order_items JOIN products
    R->>DB: COUNT grouped by status
    DB-->>R: seven result sets
    R-->>AD: 200 summary, recentOrders, topProducts, ordersByStatus
    AD-->>Ad: four KPI cards, recent orders table, top products list

    Ad->>AI: open Inventory
    AI->>R: GET /api/analytics/inventory with token
    R->>DB: SELECT with CASE deriving stock status ORDER BY stock ASC
    DB-->>R: inventory rows
    R-->>AI: 200 inventory
    AI-->>Ad: colour coded stock table
```

### Text Alternative
Both admin reporting pages call a single endpoint each and render the response directly. The dashboard endpoint issues seven independent aggregate queries and assembles one JSON payload; `ordersByStatus` is returned but not rendered by the current dashboard page. The inventory endpoint derives the stock status in SQL with a CASE expression and sorts ascending by stock so the most urgent items appear first. Neither endpoint is paginated or cached, and no indexes support the aggregates.

## Cross-Cutting Interaction Notes

- **Authentication is per-route, not per-router.** Each protected handler lists `authenticate` (and `requireAdmin` where relevant) in its own middleware chain. Adding a new privileged endpoint requires remembering to attach the guards; there is no deny-by-default posture.
- **The frontend token is read from context on every call.** Pages read `token` from `AuthContext` and set the `Authorization` header manually per `fetch`. There is no shared HTTP client, so header handling and error handling are duplicated across pages.
- **No global 401 handling.** When a token expires after 7 days, individual pages receive a 401 and typically fail silently, leaving the stale `user` in `localStorage` so the UI still appears logged in. There is no refresh or automatic logout path.
- **Refetch-after-mutation is the only cache strategy.** Admin pages reload the full collection after each write. There is no optimistic update and no client cache.
- **No request correlation or logging.** No component emits structured logs, request ids or metrics, so none of these flows is traceable in production beyond nginx access logs and PM2 stdout.
