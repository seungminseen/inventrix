# Technology Stack

Versions are the declared semver ranges from the package manifests. The committed `pnpm-lock.yaml` holds the exact resolved versions; the ranges below are what the project asks for.

## Programming Languages

| Language | Version | Usage |
|----------|---------|-------|
| TypeScript | ^5.3.3 (both packages) | All application source. API targets ES2022; frontend targets ES2020. Both enable `strict`. |
| JavaScript (ESM) | ES2022 output | Compiled API output executed by Node.js. Both packages declare `"type": "module"`. |
| Bash | - | `deploy.sh`, `destroy.sh`, and the EC2 user data script embedded in `deploy.sh` |
| SQL (SQLite dialect) | - | DDL in `db.ts`; all queries as prepared statements across the four routers |
| CSS | - | `src/index.css` (49 lines). All component styling is inline JSX style objects. |
| HTML | - | `index.html` SPA host document |

## Runtime

| Runtime | Version | Notes |
|---------|---------|-------|
| Node.js | 22 | Required by the README; installed on EC2 via the NodeSource setup script in user data |
| Browser | Modern evergreen | ES2020 output, `localStorage`, `fetch` |

## Frameworks

| Framework | Version | Purpose |
|-----------|---------|---------|
| Express | ^4.18.2 | HTTP server, routing, middleware composition, static file serving |
| React | ^18.2.0 | UI rendering with hooks and StrictMode |
| React DOM | ^18.2.0 | Browser rendering target |
| React Router DOM | ^6.30.4 | Client-side routing, nested layout routes, guarded redirects |

## Data Layer

| Technology | Version | Purpose |
|-----------|---------|---------|
| SQLite | via better-sqlite3 | Embedded file-based relational database (`inventrix.db`) |
| better-sqlite3 | ^9.2.2 | Synchronous SQLite driver. Native module, requires a compiler toolchain at install time. |

No ORM, query builder or migration tool is present. Schema is created with `CREATE TABLE IF NOT EXISTS` at process start.

## Security and Auth Libraries

| Library | Version | Purpose |
|---------|---------|---------|
| jsonwebtoken | ^9.0.3 | Signs and verifies 7-day bearer tokens. Secret from `JWT_SECRET`, with a hard-coded fallback. |
| bcrypt | ^6.0.0 | Password hashing at cost factor 10. Native module. Synchronous APIs used. |
| express-rate-limit | ^8.5.2 | Auth (20/15min) and protected route (300/15min) throttling. Default in-memory store. |
| cors | ^2.8.5 | Cross-origin support. Called with no options, so any origin is permitted. |

## Cloud Services

| Service | Purpose |
|---------|---------|
| Amazon Bedrock Runtime - `amazon.nova-canvas-v1:0` | AI product image generation. One 512x512 standard-quality image per call, `cfgScale` 7.0, with a negative prompt. |
| Amazon EC2 | Single application host. Default `t3.small`, Amazon Linux 2023 (latest AMI resolved through SSM Parameter Store). |
| Amazon EBS | Root volume, encryption enabled at launch. Holds the SQLite file and generated images. |
| EC2 Security Groups | Single group, ingress on 22, 80, 443 and 3000 restricted to the operator's public IP `/32`. |
| EC2 Key Pairs | SSH access. Private key written locally as `<key-name>.pem`. |
| AWS Systems Manager Parameter Store | Read-only AMI resolution via `resolve:ssm:` in the launch call. |
| EC2 Instance Metadata Service v2 | Enforced at launch (`HttpTokens=required`, hop limit 1). |

Region defaults are inconsistent across the codebase: `deploy.sh` defaults to `ap-northeast-2`, `destroy.sh` to `ap-southeast-2`, and the Bedrock client to `us-east-1`.

## AWS SDK

| Package | Version | Purpose |
|---------|---------|---------|
| @aws-sdk/client-bedrock-runtime | ^3.1068.0 | `InvokeModel` calls to Nova Canvas. Credentials resolved by the default SDK credential chain. |

## Build Tools

| Tool | Version | Purpose |
|------|---------|---------|
| pnpm | (not pinned) | Workspace-aware package manager. `pnpm-workspace.yaml` declares `packages/*`. |
| TypeScript compiler (tsc) | ^5.3.3 | API build to `dist/`; frontend type-check before bundling |
| Vite | ^5.0.10 | Frontend dev server with HMR, dev proxy, and production bundling |
| @vitejs/plugin-react | ^4.2.1 | React support for Vite (JSX transform, HMR) |
| tsx | ^4.7.0 | Runs the API directly from TypeScript in watch mode during development |

## Type Definitions

| Package | Version |
|---------|---------|
| @types/node | ^20.10.6 |
| @types/express | ^4.17.21 |
| @types/better-sqlite3 | ^7.6.8 |
| @types/bcrypt | ^6.0.0 |
| @types/jsonwebtoken | ^9.0.5 |
| @types/cors | ^2.8.17 |
| @types/react | ^18.2.47 |
| @types/react-dom | ^18.2.18 |

Note: `@types/node` targets Node 20 while the runtime is Node 22.

## Runtime Operations Tooling

| Tool | Purpose |
|------|---------|
| PM2 | Process supervision on EC2. API registered as `inventrix-api` with `pm2 save` and a systemd startup hook for restart-on-boot. |
| nginx | Reverse proxy and TLS termination. Redirects port 80 to 443, serves the frontend bundle from disk, proxies `/api` and `/images` to port 3000. |
| OpenSSL | Generates a 2048-bit self-signed certificate valid 365 days on the instance during deployment. |

## Testing Tools

None. There is no test runner, assertion library, mocking library, coverage tool or end-to-end framework in either package, and no test script.

## Code Quality Tools

None in the application. There is no ESLint, Prettier, Biome, Husky or lint-staged configuration, and no editorconfig.

## CI/CD

No CI/CD for the application. The only workflow in the repository, `.github/workflows/sync-aidlc-rules.yml`, synchronises the AI-DLC rule files for the workshop template and does not build, test or deploy Inventrix. Deployment is a manual `./deploy.sh` invocation.

## Dependency Security Posture

`pnpm-workspace.yaml` pins two transitive Express dependencies via `overrides`:

```yaml
overrides:
  path-to-regexp: 0.1.13
  qs: 6.15.2
```

Both are known advisory-driven pins (ReDoS in `path-to-regexp`, prototype pollution in `qs`), indicating dependency vulnerabilities have been addressed deliberately at least once. There is no automated dependency scanning (no Dependabot, Renovate or `pnpm audit` step) to keep this current.

## Environment Variables

| Variable | Consumer | Default | Notes |
|----------|----------|---------|-------|
| `PORT` | `api/src/index.ts` | `3000` | HTTP listen port |
| `JWT_SECRET` | `api/src/middleware/auth.ts` | `inventrix-secret-key-change-in-production` | Falls back to a hard-coded literal when unset. See `code-quality-assessment.md`. |
| `AWS_REGION` | `api/src/services/imageGenerator.ts` | `us-east-1` | Bedrock client region |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | AWS SDK credential chain | - | Documented in the README as an option; an EC2 instance role would be preferable but none is created by `deploy.sh` |

There is no `.env` file, no `.env.example` and no configuration validation at startup, so a missing `JWT_SECRET` silently degrades to the insecure default rather than failing fast.
