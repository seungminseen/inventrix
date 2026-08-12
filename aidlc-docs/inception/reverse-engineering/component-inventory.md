# Component Inventory

Scope: the application codebase at `inventrix-code/`. Workshop scaffolding at the repository root (`.kiro/`, `.github/`, `AGENTS.md`, root `README.md`) is tooling, not part of the system under development, and is excluded from the counts below.

## Application Packages

- `packages/api` - Express + TypeScript backend. Owns the REST API, all business logic, SQLite persistence, static image serving and the Amazon Bedrock integration.
- `packages/frontend` - Vite + React + TypeScript single-page application. Serves both the customer storefront and the admin console.

## Infrastructure Packages

None. There is no CDK, Terraform or CloudFormation package.

Infrastructure is provisioned imperatively by two shell scripts at the application root, which are not packages:

- `deploy.sh` - AWS CLI based provisioning: security group, key pair, EC2 instance (Amazon Linux 2023), runtime installation via user data, code upload over SCP, `pnpm build`, PM2 start, nginx TLS reverse proxy configuration, and recording of resource identifiers to `setup_info.txt`.
- `destroy.sh` - Teardown of the instance, security group, key pair, local `.pem` file and `setup_info.txt`.

## Shared Packages

None. There is no shared models, types, utilities or client package.

This is a notable structural gap: the `Product`, `Order` and `User` shapes are redeclared independently in the API routes and in several frontend page components, with no single source of truth. The frontend also has no generated or hand-written API client; each page calls `fetch` directly.

## Test Packages

None. There are no test files (`*.test.*`, `*.spec.*`), no test runner dependency, and no test script in either package.

## Modules Within Packages

### packages/api (10 source modules)

| Module | Type | Responsibility |
|--------|------|----------------|
| `src/index.ts` | Composition root | CORS, JSON parsing, static images mount, `initDb()`, router mounts, HTTP listener |
| `src/db.ts` | Persistence | SQLite connection, DDL for 4 tables, seeding of 2 users and 24 products |
| `src/middleware/auth.ts` | Cross-cutting | JWT verification, admin guard, token issuance, `AuthRequest` type |
| `src/middleware/rateLimit.ts` | Cross-cutting | Auth (20/15min) and protected route (300/15min) limiters |
| `src/routes/auth.ts` | Route | Login, register |
| `src/routes/products.ts` | Route | Catalog list, get, create, update, delete, generate-image |
| `src/routes/orders.ts` | Route | Order list, detail, create, status update |
| `src/routes/analytics.ts` | Route | Dashboard aggregation, inventory listing |
| `src/services/imageGenerator.ts` | Service | Bedrock Nova Canvas invocation and PNG persistence |
| `public/images/` | Static assets | 24 seeded product PNGs plus any AI-generated images |

### packages/frontend (14 source modules)

| Module | Type | Responsibility |
|--------|------|----------------|
| `index.html` | Entry document | SPA host page |
| `src/main.tsx` | Entry point | React root with StrictMode |
| `src/index.css` | Styles | Global styles (49 lines); all component styling is inline |
| `src/App.tsx` | Routing | Route table and `ProtectedRoute` guard |
| `src/context/AuthContext.tsx` | State | Session state, login, register, logout, localStorage persistence |
| `src/components/Layout.tsx` | Layout | Navigation shell with role-conditional links, renders `Outlet` |
| `src/pages/Login.tsx` | Page | BT-02 login form |
| `src/pages/Register.tsx` | Page | BT-01 registration form |
| `src/pages/Storefront.tsx` | Page | BT-03 catalog grid with stock badges |
| `src/pages/ProductDetail.tsx` | Page | BT-04 detail and BT-05 order placement |
| `src/pages/Orders.tsx` | Page | BT-06 customer order history with GST breakdown |
| `src/pages/AdminDashboard.tsx` | Page | BT-13 KPI cards, recent orders, top products |
| `src/pages/AdminProducts.tsx` | Page | BT-08 to BT-11 product CRUD and image generation |
| `src/pages/AdminOrders.tsx` | Page | BT-12 order queue with inline status selector |
| `src/pages/AdminInventory.tsx` | Page | BT-14 stock table with derived status |

Note: the table lists 15 rows because `index.html` is counted alongside the 14 TypeScript and CSS modules.

## Data Stores

| Store | Technology | Location | Contents |
|-------|-----------|----------|----------|
| Primary database | SQLite via `better-sqlite3` | `inventrix.db` in the API process working directory | `users`, `products`, `orders`, `order_items` |
| Image storage | Server filesystem | `packages/api/public/images` | Seeded product PNGs and AI-generated images |
| Client session | Browser `localStorage` | Browser | `token`, `user` |
| Rate limit counters | In-process memory | Node heap | Per-IP request counts, lost on restart |

No managed database, cache, object store or message broker is used.

## External Services

| Service | Integration Point | Purpose |
|---------|------------------|---------|
| Amazon Bedrock Runtime (`amazon.nova-canvas-v1:0`) | `services/imageGenerator.ts` | AI product image generation (BT-11) |
| `checkip.amazonaws.com` | `deploy.sh` | Detect the operator's public IP for security group rules (deploy-time only) |

## Configuration and Metadata Files

| File | Purpose |
|------|---------|
| `package.json` (root) | Workspace scripts: `dev`, `build`, `start` |
| `pnpm-workspace.yaml` | Workspace packages, `path-to-regexp` and `qs` overrides, native build allowlist |
| `pnpm-lock.yaml` | Locked dependency graph |
| `packages/api/package.json`, `tsconfig.json` | API dependencies and compiler options |
| `packages/frontend/package.json`, `tsconfig.json`, `tsconfig.node.json`, `vite.config.ts` | Frontend dependencies, compiler options, dev proxy |
| `README.md` | Setup, tech stack, default credentials, deployment instructions |
| `.gitignore` | Ignores `node_modules`, `dist`, `*.log`, `.env`, `*.db`, `.DS_Store`, `*.pem` |
| `setup_info.txt` | Deployment output: AWS profile, region, instance id, key name, security group. Present in the working tree, indicating a deployment has been run. |
| `inventrix-key.pem` | EC2 private key present in the working tree. Git-ignored but on disk. Flagged in `code-quality-assessment.md`. |
| `LICENSE` | MIT-0 |
| `.kiro/` (inside `inventrix-code/`) | A second, package-local copy of the AI-DLC rules plus agent definitions and a drawio skill. Duplicates the root `.kiro/` content. |

## Total Count

- **Total Packages**: 2
- **Application**: 2 (`packages/api`, `packages/frontend`)
- **Infrastructure**: 0 packages (2 shell scripts instead)
- **Shared**: 0
- **Test**: 0

### Supporting Counts

- Source modules: 24 (10 API, 14 frontend including `index.html` and `index.css`)
- Analysed source and configuration files (excluding `node_modules`, images and `.kiro/`): 35
- REST endpoints: 14 plus one static asset route
- Database tables: 4
- Business transactions identified: 14
- Test files: 0
- Linter, formatter and CI configurations in the application: 0
