# turf-matchmaking

[![CI](https://github.com/rjvi1771/turf-matchmaking/actions/workflows/ci.yml/badge.svg)](https://github.com/rjvi1771/turf-matchmaking/actions/workflows/ci.yml)

## What It Is

`turf-matchmaking` is a TypeScript MERN monorepo (`shared`, `server`, `client` npm workspaces) for a sports turf booking and matchmaking application. At the current stage (Phase 0 foundation), the repository provides shared Zod validation schemas and enums, an Express 5 + Mongoose 9 API server with `/api/v1/health` and `/api/v1/health/ready` probes, security middleware, a React 19 + Vite health status page configured for same-origin `/api` proxying, a production smoke test harness, and GitHub Actions CI. Authentication, turf management, slot bookings, open matches, and split payments are not implemented yet (`Planned`).

## Live Links

- **Client (Vercel):** https://turf-matchmaking.vercel.app
- **API Health Endpoint (Render):** https://turf-matchmaking-api.onrender.com/api/v1/health

> **Note:** The Render free tier sleeps when idle, so the first request after inactivity can take up to 60 seconds. The client status page shows a 'waking the server' message after 4 seconds and times out after 70 seconds.

## Architecture

```mermaid
flowchart LR
  Browser["Browser (React SPA)"] -->|"GET / (static React files)"| Vercel["Vercel Edge"]
  Browser -->|"GET/POST /api/* (same-origin)"| Vercel
  Vercel -->|"Rewrite /api/:path*"| Cloudflare["Cloudflare"]
  Cloudflare -->|"X-Forwarded-For has 4 entries"| Render["Render (Express 5 API, TRUST_PROXY=4)"]
  Render -->|"Mongoose 9 (TLS)"| Atlas["MongoDB Atlas (M0)"]
```

## Tech Stack

- **Runtime & Tooling:** Node.js 24 (`.nvmrc`), npm workspaces, TypeScript 5 (`strict` mode), ESLint 9, Prettier 3
- **Shared (`@turf-matchmaking/shared`):** ESM TypeScript package, Zod 4 strict schemas and enums
- **Server (`server`):** Express 5, Mongoose 9, Pino + `pino-http`, Helmet, `cors`, `cookie-parser`, `express-rate-limit`, `tsx` (dev), `mongodb-memory-server` (tests/smoke)
- **Client (`client`):** React 19, Vite 8 (dev `/api` proxy to `http://localhost:4000`, `vercel.json` production rewrite & security headers)
- **Testing & Security Scanning:** Vitest 5, Supertest, React Testing Library (`jsdom`), Gitleaks

## How to Run Locally (Windows PowerShell)

1. **Prerequisites:** Node.js 24 (matching `.nvmrc`).
2. **Install dependencies:**
   ```powershell
   npm ci --include=dev
   ```
3. **Configure environment variables:**
   Copy the example file and fill in your local or Atlas MongoDB URI (never commit `.env` files):
   ```powershell
   Copy-Item server\.env.example server\.env
   ```
   Use a local MongoDB or a separate Atlas database with its own user for development. Never point local development at the production database.
4. **Build shared contracts:**
   ```powershell
   npm run build -w @turf-matchmaking/shared
   ```
5. **Run dev servers (separate terminals):**
   ```powershell
   npm run dev -w server
   npm run dev -w client
   ```
   The Vite dev server runs on `http://localhost:5173` and proxies `/api` requests to `http://localhost:4000`.
6. **Run tests and production smoke checks:**
   ```powershell
   npm test
   npm run smoke:prod -w server
   ```

## Environment Variables

Server variables validated by Zod in [`server/src/config/env.ts`](./server/src/config/env.ts) (see [`server/.env.example`](./server/.env.example)):

| Variable                    | Required / Default                                    | Purpose                                                                                       |
| --------------------------- | ----------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `NODE_ENV`                  | Default `'development'`                               | Runtime mode (`development`, `test`, `production`)                                            |
| `PORT`                      | Default `4000` (1–65535)                              | HTTP port for the Express server                                                              |
| `MONGODB_URI`               | Required (all environments)                           | MongoDB connection string (`mongodb://` or `mongodb+srv://`)                                  |
| `CLIENT_ORIGIN`             | Required (all environments)                           | Comma-separated exact CORS origin allowlist (wildcard `*` rejected)                           |
| `TRUST_PROXY`               | Required in `production`; default `0` in `dev`/`test` | Reverse-proxy hop count (`>= 0`; set to `4` on Render behind Vercel + Cloudflare per `D-034`) |
| `RATE_LIMIT_MAX`            | Default `300` (`>= 1`)                                | Global rate-limiter request cap per window                                                    |
| `RATE_LIMIT_WINDOW_MINUTES` | Default `15` (`>= 1`)                                 | Global rate-limiter window duration in minutes                                                |
| `LOG_LEVEL`                 | Default `'info'`                                      | Pino log verbosity (`fatal`, `error`, `warn`, `info`, `debug`, `trace`, `silent`)             |

The client currently uses no environment variables; any future `VITE_*` variables are public in the static browser bundle and must never hold secrets.

## Tests and CI

Run `npm test` for the full suite and `npm run smoke:prod -w server` for the production-mode smoke checks. CI runs both on every push and pull request.

GitHub Actions ([`.github/workflows/ci.yml`](./.github/workflows/ci.yml)) runs on `push` to `main` and on `pull_request` with `npm ci --include=dev`, formatting (`npx prettier --check .`), linting (`npm run lint`), typechecking (`npm run typecheck`), workspace builds (`npm run build`), `npm test`, `npm run smoke:prod -w server`, blocking `npm audit --omit=dev`, advisory visible `npm audit`, and full-history `gitleaks`.

## Security

Implemented controls verified in the repository today:

- **HTTP Security Headers:** `helmet()` on the server and strict headers in `client/vercel.json` (`Content-Security-Policy` with `default-src 'self'`, `script-src 'self'`, `style-src 'self'`, `img-src 'self'`, `connect-src 'self'`, `frame-ancestors 'none'`; `X-Content-Type-Options: nosniff`; `Referrer-Policy: no-referrer`; `Permissions-Policy` denying camera, microphone, and geolocation; `X-Frame-Options: DENY`).
- **CORS:** Exact-origin allowlist parsed from `CLIENT_ORIGIN` with `credentials: true` (wildcard `*` rejected).
- **Rate Limiting:** Configurable global limiter (`globalLimiter`, with health endpoints `/api/v1/health` and `/api/v1/health/ready` exempt via exact path match) keyed using `TRUST_PROXY=4` in production (`D-034`), plus `authLimiter` (`max: 10`, `skipSuccessfulRequests: true`) defined; applied to the auth routes in Phase 1 (`Planned`).
- **Input Validation & Injection Defense:** Shared `.strict()` Zod schemas in `@turf-matchmaking/shared` and the Express `validate()` middleware (`res.locals.validated`) are defined and tested (applied to API routes in Phase 1, `Planned`), alongside a 10 KB JSON body cap (`express.json({ limit: '10kb' })`) and `mongoose.set('sanitizeFilter', true)`.
- **Safe Error & Log Handling:** Production 500 errors return generic `"Internal server error"` without stack traces; Pino redacts `authorization`, `cookie`, and `set-cookie` headers; client renders all server text as plain JSX text (no `dangerouslySetInnerHTML` or `innerHTML`) with source maps disabled (`build.sourcemap: false`).
- **CI Supply-Chain & Secret Scanning:** Gitleaks full-history secret scan (`gitleaks/gitleaks-action`), blocking `npm audit --omit=dev`, and weekly Dependabot updates.

## Key Design Decisions

Full log with trade-offs: [`docs/decisions.md`](./docs/decisions.md). The decisions that shape the code most:

- **Same-origin API through Vercel (D-018):** The browser only talks to the Vercel domain and Vercel forwards `/api` to Render, so auth cookies are first-party; Safari blocks third-party cookies, so a cookie set by the Render domain would be dropped and login would break for iPhone and Safari users (not yet tested on a real device, see Known Limitations).
- **`TRUST_PROXY=4` (D-034):** A request through Vercel reaches the API with four entries in `X-Forwarded-For` (visitor, Vercel, Cloudflare, Render), so the real visitor is fourth from the right; I verified it with a temporary production log that showed my own address as the resolved client with four entries, and a unit test now guards it.
- **No `express-mongo-sanitize` (D-027):** Every request body and query is validated by strict Zod schemas that reject operator objects such as `{ "$gt": "" }`, Mongoose's `sanitizeFilter` is a second layer, and the package rewrites `req.query` in place, which sits badly with Express 5's read-only `req.query`.
- **Least-privilege database user (D-005, D-033):** The app's database user can only read and write one database and Atlas accepts connections only from Render's outbound ranges, so a leaked connection string cannot reach other databases or admin functions from most networks; the shared Render ranges and the password remain the exposure.

Planned, not built yet: a unique partial index on `(turfId, date, slotStart)` will make the database itself refuse double bookings (D-008), joining a match will be one atomic update so two people cannot take the last spot (D-009), money will be stored as integer paise to avoid rounding errors (D-010), and payments will go through a simulated adapter so the state machine and idempotency can be built without a real gateway (D-014).

## Known Limitations

- **Free-tier cold starts:** Render free-tier web services sleep after inactivity, adding up to ~60s latency on the first request.
- **MongoDB Atlas access list & backups:** MongoDB Atlas (M0): no automated backups. The access list allows Render's regional outbound range only (no 0.0.0.0/0), which is shared with other Render customers, so the database user's readWrite-on-one-database scope and its password are the main protection (D-005, D-033).
- **Safari & iPhone cookie behaviour (`D-018` revisit):** Safari and iPhone cookie behaviour behind the Vercel rewrite is untested (`D-018` revisit).
- **Direct Render requests bypass per-IP rate limits (`D-034`):** Because `TRUST_PROXY=4` expects 4 proxy hops (`[visitor, Vercel, Cloudflare, Render]`), callers hitting the Render URL directly can forge `X-Forwarded-For` entries to evade per-IP rate limiting. Compensating per-email login limiting is `Planned`.
- **Feature scope:** Authentication, turf CRUD, slot availability, bookings, open matches, real-time sockets, and simulated payments are not built yet.

## Roadmap (Planned)

- **Phase 1 (`Planned`):** User authentication (JWT access + rotating refresh cookies), roles (`player`, `owner`), turf listings, slot availability, and booking endpoints/UI.
- **Phase 2 (`Planned`):** Open matches with atomic join (`D-009`) and Socket.IO broadcasts (`D-013`).
- **Phase 3 (`Planned`):** Simulated split-payment adapter, 15-minute holds, and expiration sweep job (`D-014`, `D-015`, `D-017`).
