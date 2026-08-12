# Code Quality Assessment

Assessment basis: static reading of all 24 source modules, both package manifests, the workspace configuration and the two deployment scripts. The application was not executed and no dynamic or penetration testing was performed, so runtime behaviour, actual performance and exploitability are inferred from code, not measured. Findings are stated with that limitation in mind.

## Test Coverage

- **Overall**: None (0%)
- **Unit Tests**: None. No test runner, assertion library or test files exist.
- **Integration Tests**: None.
- **End-to-End Tests**: None.
- **Test Infrastructure**: absent. Neither package declares a `test` script or a testing dependency.

**Consequence for brownfield work**: there is no regression safety net. Any change to order pricing, stock handling or authorization is unverifiable without first establishing a test harness. This is the single largest constraint on safely modifying this codebase.

**Testability barriers** (these must be addressed before meaningful tests can be written):
- Business logic lives inside Express route handlers, so it cannot be exercised without an HTTP layer.
- `db.ts` opens a real SQLite file at module import time, so importing any router creates a database side effect. There is no injection point for a test database.
- `services/imageGenerator.ts` constructs its Bedrock client at module scope, so the AWS call cannot be substituted without module mocking.

## Code Quality Indicators

| Indicator | Status | Detail |
|-----------|--------|--------|
| Linting | Not configured | No ESLint, Biome or equivalent in either package |
| Formatting | Not configured | No Prettier or editorconfig |
| Type checking | Configured, partially undermined | `strict: true` in both packages, but the API casts query results with `as any` in every router, discarding type safety at the persistence boundary |
| Code style consistency | Good | Consistent ESM imports, arrow handlers, naming and file layout across modules |
| Documentation | Fair | The README covers setup, stack and deployment accurately. There are no code comments, no JSDoc and no API specification (no OpenAPI or Smithy model). |
| CI/CD | Absent for the application | The only workflow syncs workshop rule files and does not build, test or deploy Inventrix |
| Dependency hygiene | Fair | Deliberate security overrides for `path-to-regexp` and `qs`, and a narrow native build allowlist, but no automated advisory scanning |
| Error handling | Poor | Only the image generation endpoint has a `try/catch`. There is no Express error-handling middleware, so any unexpected throw yields a default 500 with a stack trace in development. |
| Logging and observability | Absent | No structured logging, no request ids, no metrics, no health check endpoint, no tracing. Operational visibility is limited to nginx access logs and PM2 stdout. |
| Input validation | Absent | No schema validation library. No endpoint validates body shape, types or ranges. |
| Secrets management | Poor | See Security Findings below. |

## Security Findings

Ordered by severity. These are code-level observations, not the output of a security review or penetration test. A formal review is recommended before any production use.

### Critical

**C-1. EC2 private key present in the working tree**
`inventrix-code/inventrix-key.pem` exists on disk. `.gitignore` does contain `*.pem`, so it is not tracked by git, but the file is physically present in the project directory and would be included by any archiving or copying operation that does not honour git ignore rules. Note that `deploy.sh` itself creates this file, and `destroy.sh` deletes it, so its presence indicates a live or recently torn-down deployment. Its contents were deliberately not read during this analysis.
*Recommendation*: confirm whether the corresponding EC2 key pair is still active. If so, treat the key as potentially exposed, rotate it, and store future keys outside the project tree.

**C-2. Hard-coded JWT signing secret fallback**
`middleware/auth.ts` line 4: `process.env.JWT_SECRET || 'inventrix-secret-key-change-in-production'`. When `JWT_SECRET` is unset the application silently signs tokens with a value that is committed to the repository. `deploy.sh` never sets `JWT_SECRET`, so the deployed instance runs on the known default. Anyone with repository access can forge a token with `role: "admin"` and obtain full administrative access.
*Recommendation*: require `JWT_SECRET` at startup and exit if absent. Source it from AWS Secrets Manager or SSM Parameter Store rather than an environment literal.

**C-3. Default credentials seeded and documented**
`db.ts` seeds `admin@inventrix.com` / `admin123` and `customer@inventrix.com` / `customer123` on first start. Both are printed by `deploy.sh` at the end of deployment and published in the README. There is no forced password change on first login.
*Recommendation*: seed only in a development profile, or generate a random admin password at first start and require a reset.

### High

**H-1. Order creation is not transactional**
`routes/orders.ts` inserts the order, then in a separate loop inserts each line item and decrements each product's stock, with no enclosing transaction. `better-sqlite3` provides `db.transaction()`, which is not used. A failure partway through leaves an order with missing line items and inconsistent stock, and there is no compensating logic or recovery path.
*Recommendation*: wrap the entire order write in `db.transaction()`.

**H-2. Check-then-act stock validation allows overselling**
Stock is validated in a first pass and decremented in a second, with no atomic guard. Two concurrent orders for the last unit of a product can both pass validation and both decrement, driving stock negative. There is also no `CHECK (stock >= 0)` constraint on the column.
*Recommendation*: perform the decrement as `UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?` inside the transaction and treat a zero row count as insufficient stock. Add a non-negative check constraint.

**H-3. No input validation on any endpoint**
No request body is validated. Concrete consequences observed:
- `POST /api/orders` with a missing `items` field throws on iteration; with `items: []` it creates a zero-value order.
- `POST /api/products` with missing fields violates `NOT NULL` and surfaces as an unhandled database error rather than a 400.
- `PATCH /api/orders/:id/status` with an out-of-enum value violates the `CHECK` constraint and produces an unhandled 500.
- Registration accepts any string as an email and any password, including an empty one.
- No quantity is checked for positivity, so a negative quantity would increase stock and reduce the subtotal.
*Recommendation*: introduce a schema validation layer (for example Zod) at the route boundary, returning 400 with field-level detail.

**H-4. Permissive CORS**
`app.use(cors())` with no options reflects any origin. Combined with a bearer token held in `localStorage`, this widens the impact of any cross-site scripting on the origin.
*Recommendation*: restrict `origin` to the known application origin.

**H-5. Foreign keys are declared but not enforced**
The schema declares four foreign keys, but `PRAGMA foreign_keys = ON` is never set, and SQLite defaults to off. `DELETE /api/products/:id` therefore succeeds even when the product is referenced by `order_items`, leaving orphaned line items that break the joins used by order detail and the top-products analytics query.
*Recommendation*: enable the pragma on connection, and replace product deletion with a soft delete or an explicit referential check.

### Medium

**M-1. Session token in `localStorage`**
`AuthContext` stores the bearer token in `localStorage`, which is readable by any script on the origin. There is no `httpOnly` cookie option and no CSRF consideration because no cookies are used.

**M-2. Stale client session after token expiry**
Tokens expire after 7 days, but `logout` is the only path that clears `localStorage`. After expiry the UI still shows a logged-in user while every API call returns 401, and no page handles that status. There is no token refresh and no global 401 interceptor.

**M-3. `user` state races on page load**
`AuthContext` initialises `token` synchronously from `localStorage` but restores `user` in a `useEffect`. On the first render `user` is `null`, so `ProtectedRoute` redirects an authenticated user to `/login` on a hard refresh of a guarded route.

**M-4. Frontend responses are not checked**
`Storefront.tsx`, `ProductDetail.tsx`, `Orders.tsx`, `AdminDashboard.tsx`, `AdminInventory.tsx` and `AdminOrders.tsx` all call `.then(res => res.json()).then(setState)` without inspecting `res.ok`. An error body is written into state, producing a permanent loading state or a render crash rather than an error message.

**M-5. Monetary values stored as floating point**
`subtotal`, `gst`, `total` and `price` are SQLite `REAL`. GST at 10% of a price ending in `.99` produces values such as `129.999`, and revenue aggregates accumulate representation error. Totals are rounded only at display time with `toFixed(2)`, so the stored value and the displayed value can disagree.
*Recommendation*: store monetary amounts as integer minor units.

**M-6. Product update overwrites stock**
`PUT /api/products/:id` replaces every column, and the admin form is seeded from the row it loaded. An admin editing a description also rewrites `stock` to the value that was loaded, silently reverting any decrement caused by orders placed in the meantime.

**M-7. No order status state machine**
Any status may transition to any other, including from `delivered` back to `pending`. Cancelling an order removes it from revenue but does not return its stock to inventory, so cancellations permanently lose sellable units. There is no audit trail of who changed a status or when.

**M-8. Rate limiter cannot see the real client IP**
`express-rate-limit` runs behind nginx, but `trust proxy` is not configured on the Express app and nginx does not set `X-Forwarded-For` in the provided configuration. All requests are likely attributed to a single upstream address, which makes the auth limiter either ineffective per-attacker or a shared-bucket denial of service for legitimate users.

**M-9. Image path resolution mismatch**
`index.ts` mounts static images relative to the compiled module directory, while `imageGenerator.ts` writes using `process.cwd()`. The two agree only when the process is started from `packages/api`. PM2 is started from that directory in `deploy.sh`, so it currently works, but the coupling is implicit and fragile.

**M-10. No health check endpoint**
There is no `/health` or readiness endpoint, so neither PM2, nginx nor any future load balancer can distinguish a running process from a working application.

**M-11. Missing database indexes**
Only the implicit primary keys and the unique index on `users.email` exist. `orders.user_id`, `order_items.order_id`, `order_items.product_id` and `products.stock` are all queried or sorted without index support. Not a problem at seed scale, but every analytics request performs full scans.

**M-12. Unpaginated collection endpoints**
`GET /api/products`, `GET /api/orders` and `GET /api/analytics/inventory` return every row. Response size grows linearly with the catalog and order history.

### Low

**L-1. Synchronous crypto and database calls block the event loop**
`bcrypt.hashSync` / `compareSync` and all `better-sqlite3` calls are synchronous. Under concurrency this serialises request handling in the single Node process.

**L-2. Duplicated domain type declarations**
`Product`, `Order`, `User` and `InventoryItem` are redeclared across page components with no shared types package, so the API contract is maintained by hand in several places.

**L-3. Hard-coded GST rate**
`0.1` is embedded in the order handler. A tax rate change requires a code change, and the rate is not recorded on the order, so historical orders cannot be reinterpreted if it changes.

**L-4. Inline styles throughout**
Every component styles via JSX object literals, including hover handlers that mutate `currentTarget.style` directly. There is no design system, no theming and heavy duplication of style values.

**L-5. Analytics field returned but unused**
`ordersByStatus` is computed and returned by the dashboard endpoint but never rendered by `AdminDashboard.tsx`.

**L-6. Implemented endpoint with no consumer**
`GET /api/orders/:id` returns order line items with a correct ownership check, but no page calls it, so customers can never see what they ordered.

**L-7. Inconsistent AWS region defaults**
`deploy.sh` defaults to `ap-northeast-2`, `destroy.sh` to `ap-southeast-2`, and the Bedrock client to `us-east-1`. An operator accepting all defaults would run `destroy.sh` against the wrong region and find nothing to delete.

**L-8. Duplicate seed product name**
The seed catalog contains two products named `Tablet 10"` at different prices (349.99 and 299.99), which will confuse the top-products report and any name-based lookup.

**L-9. Port 3000 exposed publicly**
`deploy.sh` opens TCP 3000 to the operator's IP in addition to 443. The API is reachable directly, bypassing TLS termination. The port does not need to be open for the application to function.

**L-10. Self-signed TLS certificate**
nginx terminates TLS with a locally generated self-signed certificate, so every browser shows a warning and there is no certificate rotation path. Acceptable for a workshop, not for production.

**L-11. Deployment uploads the full working tree**
`deploy.sh` tars the project directory excluding only `node_modules`, `dist`, `.git` and `inventrix.db`. The `.pem` file, `setup_info.txt` and the duplicated `.kiro/` rule tree are all uploaded to the instance.

**L-12. Fragile root `dev` script**
`pnpm --filter api dev & pnpm --filter frontend dev` backgrounds the API without process group management, so the API can outlive the foreground process.

**L-13. `@types/node` version drift**
Types target Node 20 while the documented and provisioned runtime is Node 22.

**L-14. Duplicated `.kiro` rule tree**
`inventrix-code/.kiro/` duplicates most of the root `.kiro/` rule content, creating two sources of truth that can drift.

## Technical Debt Register

| ID | Debt | Location | Impact | Effort |
|----|------|----------|--------|--------|
| TD-1 | No automated tests or test harness | whole codebase | Blocks safe change to any business rule | High |
| TD-2 | Business logic embedded in route handlers | `routes/*.ts` | Untestable and unreusable; blocks TD-1 | High |
| TD-3 | Non-transactional, non-atomic order write | `routes/orders.ts` | Data integrity and overselling | Medium |
| TD-4 | No input validation layer | all routes | Unhandled 500s, invalid data accepted | Medium |
| TD-5 | Secrets and default credentials in source | `middleware/auth.ts`, `db.ts` | Full authentication bypass | Low |
| TD-6 | Untyped query results (`as any`) | all routes | Defeats `strict` mode at the data boundary | Medium |
| TD-7 | No shared types or API client between packages | both packages | Contract drift caught only at runtime | Medium |
| TD-8 | Monetary values as floating point | schema and order logic | Accumulating rounding error in revenue | Medium |
| TD-9 | No error-handling middleware or logging | `index.ts` | Not diagnosable in production | Low |
| TD-10 | No migration tooling | `db.ts` | Schema cannot evolve after first run | Medium |
| TD-11 | No linter or formatter | both packages | Style and correctness drift unchecked | Low |
| TD-12 | Single-instance, single-file persistence with no backup | architecture | Total data loss on instance failure | High |
| TD-13 | Imperative shell deployment instead of IaC | `deploy.sh` | Not reproducible, no drift detection, no rollback | High |
| TD-14 | No CI pipeline for the application | repository | Nothing verifies a change before deployment | Medium |
| TD-15 | Inline styles with no design system | frontend | Duplication, no theming, hard to restyle | Medium |

## Patterns and Anti-patterns

### Good Patterns
- **Prepared statements with bound parameters everywhere.** No SQL string concatenation was found in any route, so SQL injection is not a concern in the current code.
- **Server-side pricing authority.** `POST /api/orders` reads prices from the database and ignores any client-supplied price, so order totals cannot be manipulated by the caller.
- **Historical price capture.** `order_items.price` records the unit price at purchase time, so later catalog changes do not retroactively alter past orders.
- **Server-side authorization, not just UI gating.** `requireAdmin` and the ownership check in `GET /api/orders/:id` enforce access on the API. The `ProtectedRoute` component is a usability layer on top, not the control itself.
- **Role-scoped list queries.** `GET /api/orders` branches on role so a customer cannot retrieve another customer's orders.
- **Uniform authentication failure message.** Login returns the same 401 for unknown email and wrong password, avoiding user enumeration.
- **Role escalation not possible at registration.** The role is forced to `customer` server-side and cannot be supplied by the caller.
- **Deliberate supply-chain controls.** `onlyBuiltDependencies` restricts post-install script execution to three packages, and two vulnerable transitive dependencies are explicitly pinned.
- **Some instance hardening already in place.** IMDSv2 is required, the EBS root volume is encrypted, and SSH plus HTTP ingress is scoped to the operator's `/32` rather than open to the internet.
- **Rate limiting exists and is tighter on auth.** 20 requests per 15 minutes on auth versus 300 elsewhere shows intent, even though the proxy configuration undermines it (M-8).
- **Idempotent bootstrap.** `CREATE TABLE IF NOT EXISTS` plus conditional seeding makes a fresh environment immediately usable.
- **Consistent, readable structure.** Router-per-resource, one concern per file, consistent naming. The codebase is easy to navigate.

### Anti-patterns
- **Fat route handlers.** Pricing, stock control and analytics aggregation live in HTTP handlers with no domain or service layer (TD-2).
- **Check-then-act on shared mutable state.** Stock validation and decrement are separated with no atomic guard (H-2).
- **Multi-write without a transaction.** Order creation performs three kinds of write with no atomicity (H-1).
- **Type escape hatches at the persistence boundary.** `as any` on every query result (TD-6).
- **Secrets with insecure defaults.** A missing `JWT_SECRET` degrades silently instead of failing fast (C-2).
- **Full-replacement update.** `PUT /api/products/:id` rewrites all columns including stock (M-6).
- **Missing error boundaries at both ends.** No Express error middleware; no `res.ok` checks in the frontend (M-4).
- **Copy-paste domain models.** Duplicated interfaces instead of shared types (L-2).
- **Style logic in markup.** Inline style objects and direct DOM style mutation in event handlers (L-4).
- **Configuration drift across scripts.** Three different default regions (L-7).

## Overall Assessment

Inventrix is a coherent, readable and functionally complete demonstration application. The structure is consistent, the layering intent is clear, and several security decisions are genuinely deliberate: server-side pricing authority, role-scoped queries, uniform auth errors, dependency pinning, a native-build allowlist, IMDSv2 enforcement and EBS encryption. Someone thought about these.

What it is not is production-ready, and the gap is not cosmetic. Three things dominate:

1. **No tests and no testable seams.** Business logic sits inside HTTP handlers, and the database handle is created as an import side effect. Establishing a test harness requires extracting a domain layer first, which makes TD-1 and TD-2 a single piece of work and a prerequisite for confidently changing anything else.
2. **Order integrity is not guaranteed.** The non-transactional write path and the check-then-act stock decrement can produce partial orders, negative stock and oversold inventory under ordinary concurrency, not just adversarial load.
3. **Authentication can be bypassed as deployed.** The JWT secret falls back to a value committed to the repository, `deploy.sh` does not set the real one, and default admin credentials are seeded and published. Anyone with repository access can mint an admin token against a default deployment.

For workshop and demonstration purposes the codebase is fit for purpose and, helpfully, its weaknesses are realistic rather than contrived. Before any production or shared-environment use, the critical items (C-1 to C-3) should be resolved first, then the order integrity items (H-1, H-2), then the validation and error-handling gaps (H-3, TD-9), with a test harness established alongside rather than after.

A formal security review and load testing are recommended and are outside the scope of this static analysis.
