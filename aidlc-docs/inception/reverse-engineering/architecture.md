# System Architecture

## System Overview

Inventrix is a two-package pnpm workspace monorepo implementing a monolithic full-stack web application. A React single-page application (Vite) communicates over HTTP/JSON with a single Express service. The Express service holds all business logic in route handlers and persists state in a local SQLite file through `better-sqlite3`. Product images are stored on the server filesystem and served as static content by the same Express process. The only external dependency at runtime is Amazon Bedrock, invoked synchronously for AI product image generation.

There is no separate service tier, no message broker, no cache and no managed database. In the deployed topology, both the built frontend bundle and the API run on a single EC2 instance, fronted by nginx which terminates TLS and reverse-proxies `/api` and `/images` to the Node process.

Architecture style: **modular monolith with a thin route-centric layering** (routes contain business logic; only image generation is factored into a service module).

## Architecture Diagram

```mermaid
flowchart TB
    Browser(["Browser<br/>Customer or Admin"])

    subgraph EC2["EC2 Instance - Amazon Linux 2023"]
        Nginx["nginx<br/>TLS termination and reverse proxy<br/>self-signed certificate"]

        subgraph Static["Static Assets"]
            Bundle["frontend dist<br/>React SPA bundle"]
        end

        subgraph Node["Node.js 22 process under PM2"]
            Express["Express app<br/>src/index.ts"]
            MwAuth["middleware/auth<br/>JWT verify, role guard"]
            MwRate["middleware/rateLimit<br/>in-memory counters"]
            RAuth["routes/auth"]
            RProd["routes/products"]
            ROrd["routes/orders"]
            RAna["routes/analytics"]
            SvcImg["services/imageGenerator"]
            DbMod["db.ts<br/>schema init and seed"]
        end

        subgraph Storage["Local Storage"]
            SQLite[("SQLite file<br/>inventrix.db")]
            Images[("public/images<br/>PNG files")]
        end
    end

    Bedrock["Amazon Bedrock Runtime<br/>amazon.nova-canvas-v1:0"]

    Browser -->|HTTPS| Nginx
    Nginx --> Bundle
    Nginx -->|proxy /api| Express
    Nginx -->|proxy /images| Express

    Express --> MwRate
    Express --> MwAuth
    Express --> RAuth
    Express --> RProd
    Express --> ROrd
    Express --> RAna
    Express -->|static /images| Images

    RProd --> SvcImg
    SvcImg -->|InvokeModel| Bedrock
    SvcImg -->|write PNG| Images

    RAuth --> DbMod
    RProd --> DbMod
    ROrd --> DbMod
    RAna --> DbMod
    DbMod --> SQLite
```

### Text Alternative

- The browser reaches nginx over HTTPS on the EC2 instance.
- nginx serves the React bundle from disk and reverse-proxies `/api` and `/images` to the Node process on port 3000.
- The Express app applies rate limiting and JWT authentication middleware, then dispatches to one of four routers: auth, products, orders, analytics.
- All four routers read and write the same SQLite database file through the shared `db.ts` module, which also creates the schema and seeds data on first start.
- The products router delegates to `services/imageGenerator`, which calls Amazon Bedrock Runtime (`amazon.nova-canvas-v1:0`), writes the returned PNG to `public/images`, and returns its URL.
- Express also serves `public/images` directly as static content.

## Component Descriptions

### packages/api
- **Purpose**: The single backend service. Hosts the REST API, all business logic, persistence and static image serving.
- **Responsibilities**: HTTP routing, authentication and authorization, rate limiting, stock validation, order pricing, catalog CRUD, analytics aggregation, schema initialisation and seeding, Bedrock invocation.
- **Dependencies**: express, cors, better-sqlite3, bcrypt, jsonwebtoken, express-rate-limit, @aws-sdk/client-bedrock-runtime; local SQLite file; Amazon Bedrock.
- **Type**: Application

### packages/frontend
- **Purpose**: The single-page web application serving both the customer storefront and the admin console.
- **Responsibilities**: routing and route guards, session state, catalog and product detail rendering, order submission, order history, admin product CRUD forms, admin order status management, KPI dashboard, inventory table.
- **Dependencies**: react, react-dom, react-router-dom; the API via relative `/api` paths (Vite dev proxy locally, nginx in deployment).
- **Type**: Application

### packages/api/src/index.ts
- **Purpose**: Application composition root.
- **Responsibilities**: enables CORS with default (permissive) configuration, installs the JSON body parser, mounts `public/images` as static, calls `initDb()`, mounts the four routers under `/api/*`, and starts the HTTP listener on `PORT` (default 3000).
- **Dependencies**: db.ts, all four routers.
- **Type**: Application

### packages/api/src/db.ts
- **Purpose**: Database access and bootstrap.
- **Responsibilities**: opens `inventrix.db` at process start, creates the four tables if absent, and on an empty `users` table seeds two default accounts (admin and customer, with hard-coded passwords) plus 24 catalog products. Exports the shared `Database` handle as the default export.
- **Dependencies**: better-sqlite3, bcrypt.
- **Type**: Application (persistence)

### packages/api/src/middleware/auth.ts
- **Purpose**: Authentication and authorization.
- **Responsibilities**: `authenticate` extracts the bearer token, verifies it and attaches `{ id, email, role }` to the request; `requireAdmin` rejects non-admin callers with HTTP 403; `generateToken` signs a 7-day token. Signing secret comes from `JWT_SECRET`, falling back to a hard-coded default.
- **Dependencies**: jsonwebtoken.
- **Type**: Application (cross-cutting)

### packages/api/src/middleware/rateLimit.ts
- **Purpose**: Request throttling.
- **Responsibilities**: `authRateLimit` allows 20 requests per 15 minutes for auth endpoints; `protectedRouteRateLimit` allows 300 requests per 15 minutes for the remaining endpoints. Uses the library's default in-memory store.
- **Dependencies**: express-rate-limit.
- **Type**: Application (cross-cutting)

### packages/api/src/routes/auth.ts
- **Purpose**: Registration and login.
- **Responsibilities**: verifies credentials with bcrypt and returns a token plus a sanitised user object; rejects duplicate email at registration; always assigns the `customer` role on registration.
- **Type**: Application

### packages/api/src/routes/products.ts
- **Purpose**: Catalog read and write.
- **Responsibilities**: unauthenticated list and get-by-id; admin-only create, update, delete; admin-only image generation endpoint delegating to the image service.
- **Type**: Application

### packages/api/src/routes/orders.ts
- **Purpose**: Order placement and fulfillment.
- **Responsibilities**: role-scoped order listing (admins see all with customer details, customers see only their own); order detail with ownership check and line items; order creation with per-item stock validation, subtotal and 10% GST computation, order and line-item insertion, and stock decrement; admin-only status update.
- **Type**: Application

### packages/api/src/routes/analytics.ts
- **Purpose**: Admin reporting.
- **Responsibilities**: dashboard aggregation (revenue excluding cancelled, order count, product count, low-stock count, 10 recent orders, top 5 products by units sold, order counts by status) and an inventory listing with a derived stock status.
- **Type**: Application

### packages/api/src/services/imageGenerator.ts
- **Purpose**: AI image generation.
- **Responsibilities**: builds a product-photography prompt with a negative prompt, invokes `amazon.nova-canvas-v1:0` for one 512x512 standard-quality image, decodes the base64 result, writes it to `public/images` under a timestamped filename, and returns the public URL path.
- **Dependencies**: @aws-sdk/client-bedrock-runtime, Node fs and path.
- **Type**: Application (service layer) - the only module factored out of the routes

### packages/frontend/src/context/AuthContext.tsx
- **Purpose**: Client-side session management.
- **Responsibilities**: exposes `user`, `token`, `login`, `register`, `logout`; persists the token and user profile to `localStorage`; rehydrates the user on mount. Note that `token` initialises from `localStorage` while `user` is restored asynchronously in an effect.
- **Type**: Application

### packages/frontend/src/App.tsx
- **Purpose**: Route table and client-side access control.
- **Responsibilities**: declares public routes (`/login`, `/register`, `/`, `/products/:id`) and guarded routes (`/orders` authenticated, `/admin/*` admin-only) via a `ProtectedRoute` wrapper that redirects unauthenticated users to login and non-admins to the storefront.
- **Type**: Application

### deploy.sh / destroy.sh
- **Purpose**: Environment provisioning and teardown.
- **Responsibilities**: interactive AWS profile and region selection; security group, key pair and EC2 instance lifecycle; runtime installation via user data; code upload, build and PM2 start; nginx TLS configuration; recording of resource identifiers to `setup_info.txt` and deletion of all resources on teardown.
- **Type**: Infrastructure (imperative shell scripts, not declarative IaC)

## Data Flow

### BT-05 Place Order

```mermaid
sequenceDiagram
    participant C as Customer Browser
    participant N as nginx
    participant E as Express
    participant RL as rateLimit
    participant A as authenticate
    participant R as routes/orders
    participant DB as SQLite

    C->>N: POST /api/orders with items and bearer token
    N->>E: proxy request
    E->>RL: protectedRouteRateLimit
    RL-->>E: within limit
    E->>A: authenticate
    A-->>E: user id, email, role attached
    E->>R: handler
    loop for each item
        R->>DB: SELECT product by id
        DB-->>R: product row
        alt product missing or stock below quantity
            R-->>C: 400 Insufficient stock
        end
        R->>R: accumulate subtotal
    end
    R->>R: gst equals subtotal times 0.1, total equals subtotal plus gst
    R->>DB: INSERT order with status pending
    DB-->>R: order id
    loop for each validated item
        R->>DB: INSERT order_item
        R->>DB: UPDATE product stock minus quantity
    end
    R-->>C: 201 with order id, subtotal, gst, total, status
```

### BT-11 Generate Product Image

```mermaid
sequenceDiagram
    participant Ad as Admin Browser
    participant E as Express
    participant A as authenticate and requireAdmin
    participant R as routes/products
    participant S as imageGenerator
    participant B as Amazon Bedrock
    participant FS as public/images

    Ad->>E: POST /api/products/generate-image
    E->>A: verify token and admin role
    A-->>E: authorized
    E->>R: handler
    R->>S: generateProductImage(name, description)
    S->>B: InvokeModel amazon.nova-canvas-v1:0
    B-->>S: base64 PNG
    S->>FS: write timestamped PNG
    S-->>R: /images/filename.png
    R-->>Ad: 200 with imageUrl
    Ad->>Ad: populate image_url field on the product form
```

### BT-13 View Business Dashboard

```mermaid
sequenceDiagram
    participant Ad as Admin Browser
    participant E as Express
    participant A as authenticate and requireAdmin
    participant R as routes/analytics
    participant DB as SQLite

    Ad->>E: GET /api/analytics/dashboard
    E->>A: verify token and admin role
    A-->>E: authorized
    E->>R: handler
    R->>DB: SUM total where status not cancelled
    R->>DB: COUNT orders
    R->>DB: COUNT products
    R->>DB: COUNT products where stock below 10
    R->>DB: 10 most recent orders joined to users
    R->>DB: top 5 products by units sold from order_items
    R->>DB: order counts grouped by status
    DB-->>R: result sets
    R-->>Ad: 200 with summary, recentOrders, topProducts, ordersByStatus
```

### Text Alternative for Data Flows

- **Place Order**: browser posts line items with a bearer token; rate limit and authentication run first; the handler validates each product's stock, sums the subtotal, adds 10% GST, inserts the order as `pending`, inserts each line item, decrements each product's stock, and returns the order summary. Note that these writes are not wrapped in a single database transaction.
- **Generate Product Image**: an admin posts a product name and description; the handler delegates to the image service, which calls Bedrock Nova Canvas, writes the PNG to `public/images`, and returns a URL that the admin form uses as the product image.
- **View Dashboard**: an admin request triggers seven separate aggregate queries whose results are combined into one JSON response.

## Integration Points

- **External APIs**:
  - Amazon Bedrock Runtime `InvokeModel` with model `amazon.nova-canvas-v1:0` - synchronous AI product image generation. Region from `AWS_REGION`, default `us-east-1`. Credentials resolved by the default AWS SDK credential chain.
  - `https://checkip.amazonaws.com` - called by `deploy.sh` only, to discover the operator's public IP for security group rules.
- **Databases**:
  - SQLite file `inventrix.db`, created in the API process working directory. Accessed synchronously via `better-sqlite3`. Four tables: `users`, `products`, `orders`, `order_items`.
- **Third-party Services**: none beyond AWS. No payment gateway, no email or notification provider, no identity provider.
- **File Storage**: server local filesystem at `packages/api/public/images`. Note that `imageGenerator` resolves this path from `process.cwd()` while `index.ts` resolves the static mount relative to the compiled module directory, so the two agree only when the process is started from the `packages/api` directory.

## Infrastructure Components

- **CDK Stacks**: none. There is no CDK, Terraform or CloudFormation in the repository. Infrastructure is provisioned imperatively by `deploy.sh` using AWS CLI commands.
- **Deployment Model**: single EC2 instance (default `t3.small`, Amazon Linux 2023, latest AMI resolved via SSM). User data installs gcc/make (needed to build the native `better-sqlite3` and `bcrypt` modules), git, Node.js 22, nginx, pnpm and PM2. The application tarball is uploaded over SCP, built in place with `pnpm build`, and the API is started under PM2 as `inventrix-api` with a persisted startup hook. nginx serves the frontend bundle from `/home/ec2-user/packages/frontend/dist`, redirects port 80 to 443, and terminates TLS with a self-signed certificate generated on the instance.
- **Networking**: one security group (default `inventrix-sg`) with ingress on TCP 22, 80, 443 and 3000 restricted to the operator's detected public IP `/32`. The instance is launched into the default VPC and subnet with a public IP. Port 3000 is exposed directly in addition to being proxied.
- **Instance Hardening Present**: IMDSv2 enforced (`HttpTokens=required`, hop limit 1) and EBS root volume encryption enabled.
- **Persistence Model**: state lives on the instance. The SQLite file and generated images are on instance storage, are not backed up, and are excluded from the deployment tarball, so redeployment starts from a freshly seeded database.
- **Region Defaults**: `deploy.sh` defaults to `ap-northeast-2`; `destroy.sh` defaults to `ap-southeast-2`; the Bedrock client defaults to `us-east-1`. These three defaults are inconsistent.
