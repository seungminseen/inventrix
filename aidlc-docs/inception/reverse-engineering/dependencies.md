# Dependencies

## Internal Dependencies

```mermaid
flowchart TD
    root["inventrix<br/>workspace root"]
    api["packages/api"]
    fe["packages/frontend"]
    dep["deploy.sh / destroy.sh"]

    root -->|workspace member| api
    root -->|workspace member| fe
    root -->|build and dev scripts| dep

    fe -.->|HTTP at runtime only<br/>relative /api and /images| api
```

### Text Alternative

The workspace root orchestrates both packages through pnpm scripts. There is no compile-time dependency between `packages/api` and `packages/frontend`: neither appears in the other's `package.json`. The frontend depends on the API only at runtime, over HTTP, using relative paths that are resolved by the Vite dev proxy locally and by nginx in deployment.

### packages/api depends on nothing internal
- **Type**: -
- **Reason**: The API is self-contained. It has no workspace dependencies.

### packages/frontend depends on packages/api
- **Type**: Runtime (HTTP), not a package dependency
- **Reason**: All pages call relative `/api/*` endpoints and load images from `/images/*`. The coupling is by URL contract, not by import.
- **Consequence**: the two packages can be built and deployed independently, but there is nothing enforcing that the request and response shapes agree. Because there is no shared types package and no generated client, the API contract is duplicated by hand in the frontend page components. A breaking API change compiles cleanly and fails only at runtime.

### Workspace-level coupling notes
- **Build order**: the root `build` script runs `api` then `frontend` sequentially, though nothing requires that order.
- **Dev mode**: the root `dev` script backgrounds the api process with `&` and then runs the frontend. Because it is not a proper process group, terminating the foreground process can leave the API running.
- **Duplicated domain shapes**: `Product` is declared independently in `Storefront.tsx`, `ProductDetail.tsx` and `AdminProducts.tsx`; `Order` in `Orders.tsx` and `AdminOrders.tsx`; `InventoryItem` in `AdminInventory.tsx`; `User` in `AuthContext.tsx`. None derive from an API-owned type.

## External Dependencies

### packages/api - Runtime

#### express
- **Version**: ^4.18.2
- **Purpose**: HTTP server, routing, middleware pipeline, static file serving
- **License**: MIT
- **Notes**: Express 4, not 5. Two of its transitive dependencies are pinned by workspace overrides (see below).

#### better-sqlite3
- **Version**: ^9.2.2
- **Purpose**: Synchronous embedded SQLite driver, the system of record
- **License**: MIT
- **Notes**: Native module. Requires `gcc`, `gcc-c++`, `make` and Python-free node-gyp toolchain at install time, which is why `deploy.sh` installs a compiler on the instance. Allowlisted in `pnpm-workspace.yaml` `onlyBuiltDependencies`. Being synchronous and file-based, it blocks the event loop per query and confines the system to one writer process.

#### bcrypt
- **Version**: ^6.0.0
- **Purpose**: Password hashing at cost factor 10
- **License**: MIT
- **Notes**: Native module, also allowlisted for build. Only the synchronous variants are used (`hashSync`, `compareSync`), which blocks the event loop for the hash duration on every login and registration.

#### jsonwebtoken
- **Version**: ^9.0.3
- **Purpose**: Bearer token signing and verification, 7-day expiry
- **License**: MIT
- **Notes**: Secret resolved from `JWT_SECRET` with a hard-coded fallback literal.

#### express-rate-limit
- **Version**: ^8.5.2
- **Purpose**: Brute-force and abuse throttling
- **License**: MIT
- **Notes**: Uses the default in-memory store, so limits are per-process and reset on restart. Behind nginx, the client IP seen by Express is whatever nginx forwards; `trust proxy` is not configured, so all requests may be attributed to a single upstream address.

#### cors
- **Version**: ^2.8.5
- **Purpose**: Cross-origin resource sharing
- **License**: MIT
- **Notes**: Invoked as `cors()` with no options, which reflects any origin.

#### @aws-sdk/client-bedrock-runtime
- **Version**: ^3.1068.0
- **Purpose**: `InvokeModel` against `amazon.nova-canvas-v1:0`
- **License**: Apache-2.0
- **Notes**: The only cloud SDK in the application. Region from `AWS_REGION` (default `us-east-1`). Credentials via the default chain. No retry, timeout or circuit-breaker configuration is supplied beyond SDK defaults.

### packages/api - Development

| Package | Version | Purpose | License |
|---------|---------|---------|---------|
| typescript | ^5.3.3 | Compilation | Apache-2.0 |
| tsx | ^4.7.0 | Run TypeScript directly with watch mode | MIT |
| @types/node | ^20.10.6 | Node type definitions (targets Node 20 while runtime is Node 22) | MIT |
| @types/express | ^4.17.21 | Express type definitions | MIT |
| @types/better-sqlite3 | ^7.6.8 | Driver type definitions | MIT |
| @types/bcrypt | ^6.0.0 | bcrypt type definitions | MIT |
| @types/jsonwebtoken | ^9.0.5 | JWT type definitions | MIT |
| @types/cors | ^2.8.17 | cors type definitions | MIT |

### packages/frontend - Runtime

#### react
- **Version**: ^18.2.0
- **Purpose**: UI rendering with hooks
- **License**: MIT

#### react-dom
- **Version**: ^18.2.0
- **Purpose**: Browser render target, `createRoot`
- **License**: MIT

#### react-router-dom
- **Version**: ^6.30.4
- **Purpose**: Routing, nested layout routes, `Navigate` based guards
- **License**: MIT

### packages/frontend - Development

| Package | Version | Purpose | License |
|---------|---------|---------|---------|
| vite | ^5.0.10 | Dev server, dev proxy, production bundling | MIT |
| @vitejs/plugin-react | ^4.2.1 | React JSX transform and HMR | MIT |
| typescript | ^5.3.3 | Type checking before bundling | Apache-2.0 |
| @types/react | ^18.2.47 | React type definitions | MIT |
| @types/react-dom | ^18.2.18 | React DOM type definitions | MIT |

## Transitive Dependency Overrides

Declared in `pnpm-workspace.yaml` and applied across the whole workspace:

```yaml
overrides:
  path-to-regexp: 0.1.13
  qs: 6.15.2
```

| Package | Pinned Version | Reason |
|---------|---------------|--------|
| path-to-regexp | 0.1.13 | Express 4 route parsing. Pinned to a patched release addressing a regular-expression denial-of-service advisory. |
| qs | 6.15.2 | Express query string parsing. Pinned to a patched release addressing a prototype pollution advisory. |

These pins show that dependency advisories have been remediated deliberately at least once. There is no automated scanning (no Dependabot, Renovate or `pnpm audit` in CI) to keep them current, so the pins will drift as new advisories are published.

## Native Build Configuration

```yaml
allowBuilds:
  bcrypt: true
  better-sqlite3: true
  esbuild: true

onlyBuiltDependencies:
  - bcrypt
  - better-sqlite3
  - esbuild
```

Only these three packages are permitted to run install scripts. This is a deliberate supply-chain control: it prevents arbitrary post-install script execution from any other dependency. `esbuild` is required because Vite bundles with it.

The consequence for deployment is that `bcrypt` and `better-sqlite3` must be compiled on the target platform, which is why `deploy.sh` installs `gcc`, `gcc-c++` and `make` in user data and runs `pnpm install` on the instance rather than shipping `node_modules`.

## External Service Dependencies

| Dependency | Type | Criticality | Failure Behaviour |
|-----------|------|-------------|-------------------|
| Amazon Bedrock (`amazon.nova-canvas-v1:0`) | Runtime, synchronous | Non-critical, single feature | BT-11 returns HTTP 500 with a generic message. All other transactions are unaffected. No retry or fallback. |
| SQLite file (`inventrix.db`) | Runtime, local | Critical | Every business transaction fails. The file is on instance storage with no replication or backup. |
| Local filesystem (`public/images`) | Runtime, local | Degraded | Product images fail to load; image generation fails. Catalog and ordering still work. |
| `checkip.amazonaws.com` | Deploy time only | Blocking for deployment | `deploy.sh` exits with an error before provisioning anything. |
| SSM Parameter Store (AMI resolution) | Deploy time only | Blocking for deployment | `run-instances` fails to resolve the AMI alias. |

## Dependency Risk Summary

- **Single points of failure**: the SQLite file and the single EC2 instance. There is no replica, no backup and no automated recovery. Loss of the instance means loss of all orders and generated images.
- **Native module coupling**: two native dependencies mean the deployment target must carry a compiler toolchain, which enlarges the runtime image and lengthens deployment.
- **Node version drift**: `@types/node` targets Node 20 while the documented and provisioned runtime is Node 22.
- **Unpinned toolchain**: pnpm itself is not pinned by a `packageManager` field, so different operators may resolve different pnpm versions.
- **Contract drift risk**: the API and frontend share no types, so the request and response contract is enforced only at runtime.
- **No scanning in the loop**: manual overrides exist but nothing continuously checks for new advisories.
