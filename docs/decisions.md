


STANDING RULES (apply to this task and every later one)
- Read docs/decisions.md first. Do not contradict a decided entry. If a
  change needs one to change, stop and tell me.
- Do not run git commit or git push. I do that myself.
- Never ask me for real secrets. Never open, edit or print any .env file.
  Never connect to Atlas. Placeholders only.
- Every claim needs evidence from real command output. Do not write
  Pass over failing output. Do not report a check as passed unless you
  ran it. If a check cannot be run, say "not run" and why.
- A secret scan must show bytes scanned. Use: gitleaks dir . -v
  (and gitleaks git -v for history). Zero bytes scanned is not a pass.
- Every script you name must exist in package.json. Run it, don't assume.
- Audits are time-dependent. Report npm audit, npm audit --omit=dev and
  npm outdated --workspaces verbatim. Do not run npm audit fix --force.
- A test that cannot fail is not a test. For every new test or
  assertion, break the thing it protects, show it FAIL, then restore it
  and show it pass.
- Windows: renaming a directory can fail while the IDE holds a watch
  handle. Rename a file inside it instead, and say you did.
- Child processes get an explicit minimal env. Never spread process.env.
- Do not add dependencies without telling me why. Run npx depcheck.
- Finish with: files changed, real command output, what you did NOT do
  or are unsure about, and commands for me to verify.

SECURITY (report each of the 20 as pass, fail or not applicable, with
evidence): 1 api keys hidden, 2 env variables checked, 3 admin routes
protected, 4 authentication, 5 user access checks, 6 forms sanitised,
7 XSS, 8 rate limiting, 9 api endpoints secured, 10 CORS, 11 security
headers, 12 debug off, 13 dependencies updated, 14 unused packages
removed, 15 exposed files, 16 database secured, 17 passwords hashed
properly, 18 git checked for leaked secrets, 19 full security audit,
20 make no mistake.

TESTS: write the tests, run the tests, do not fake the tests.

# Decisions log

Project: turf-matchmaking (MERN + TypeScript)
Owner: Vijay
Created: 2026-11-16
Last updated: 2026-12-08




Full log with trade-offs: [`docs/decisions.md`](./docs/decisions.md). The decisions that shape the code most:

- **Same-origin API through Vercel (D-018):** The browser only talks to the Vercel domain and Vercel forwards `/api` to Render, so auth cookies are first-party; Safari blocks third-party cookies, so a cookie set by the Render domain would be dropped and login would break for iPhone and Safari users (not yet tested on a real device, see Known Limitations).
- **`TRUST_PROXY=4` (D-034):** A request through Vercel reaches the API with four entries in `X-Forwarded-For` (visitor, Vercel, Cloudflare, Render), so the real visitor is fourth from the right; I verified it with a temporary production log that showed my own address as the resolved client with four entries, and a unit test now guards it.
- **No `express-mongo-sanitize` (D-027):** Every request body and query is validated by strict Zod schemas that reject operator objects such as `{ "$gt": "" }`, Mongoose's `sanitizeFilter` is a second layer, and the package rewrites `req.query` in place, which sits badly with Express 5's read-only `req.query`.
- **Least-privilege database user (D-005, D-033):** The app's database user can only read and write one database and Atlas accepts connections only from Render's outbound ranges, so a leaked connection string cannot reach other databases or admin functions from most networks; the shared Render ranges and the password remain the exposure.

Planned, not built yet: a unique partial index on `(turfId, date, slotStart)` will make the database itself refuse double bookings (D-008), joining a match will be one atomic update so two people cannot take the last spot (D-009), money will be stored as integer paise to avoid rounding errors (D-010), and payments will go through a simulated adapter so the state machine and idempotency can be built without a real gateway (D-014).


## How to use this file

- One entry per decision. Never delete an entry. If a decision changes, add a new entry that supersedes the old one and mark the old one `Superseded by D-0xx`.
- Status values: `Decided` (I chose it), `Open` (still to choose), `Superseded`.
- The "Why" columns are starter drafts. Rewrite each one in your own words. In an interview, the why is what gets asked.
- Update this file in the same commit as the code that changes a decision.
- Never put secrets, connection strings, passwords or IP addresses in this file.

## Decisions made before coding

| ID | Decision | Status | Why (draft, rewrite in your words) |
| --- | --- | --- | --- |
| D-001 | Domain: sports turf booking with open matches and split payment | Decided | Covers the gaps Project 1 left (auth, MongoDB, real-time, roles, user-owned CRUD) and has real concurrency problems to solve and test. |
| D-002 | Stack: MongoDB, Express, React, Node, TypeScript in all packages | Decided | Matches Project 1's TypeScript standard and the MERN roles I am applying for. |
| D-003 | Delivery: 3 phases over 8 weeks. Phase 1 (auth, roles, turfs, bookings) deployed by week 4. Phase 3 (split payment) can be cut. | Decided | I am applying for jobs now, so a deployed Phase 1 must exist early. |
| D-004 | Database host: MongoDB Atlas free tier (M0), Mumbai region, cluster name `turf-matchmaking` | Decided | Free, closest region to me, enough for a portfolio app. |
| D-005 | Database access: one app user with `readWrite` on `turf_matchmaking` only. IP access list limited to my own IPs. No `0.0.0.0/0` unless Render's published IP ranges cannot be used, and then it is documented in the README. | Decided | Limits the damage if the connection string leaks. |
| D-006 | Repository: one monorepo with npm workspaces `client`, `server`, `shared` | Decided | One place for the API contract (Zod schemas and types in `shared`), one repo to review and deploy. |

## Technical decisions (confirmed 2026-11-16 as recommended in the blueprint)

| ID | Decision | Status | Why (draft, rewrite in your words) |
| --- | --- | --- | --- |
| D-007 | Available slots are computed from turf hours minus confirmed bookings. Empty slots are not stored. | Decided | Avoids thousands of empty documents and a sync problem. Trade-off: slightly more work on read. |
| D-008 | Double-booking is prevented by a unique partial index on `(turfId, date, slotStart)` where `status` is `confirmed`. The service inserts and handles the duplicate-key error. It never checks first and inserts second. | Decided | The database enforces the rule, so a bug in service code cannot break it. Check-then-insert is a race condition. |
| D-009 | Joining a match is one atomic `findOneAndUpdate` that matches only if status is `open`, the user is not already in, and the count is below `capacity`. | Decided | Two people grabbing the last spot cannot both succeed. |
| D-010 | Money is stored as integer paise, never floats. | Decided | Avoids rounding errors in split payments. |
| D-011 | Dates are stored as an IST calendar string (`YYYY-MM-DD`) plus slot start (`HH:mm`). | Decided | Avoids the timezone bugs from Project 1. |
| D-012 | Match participants are embedded in the match document (max 30). | Decided | A match is always read with its roster. Needs an index on `participants.userId` for "my matches". |
| D-013 | Sockets only broadcast. Every write goes through REST. | Decided | One set of authorization rules to secure and test. |
| D-014 | Payments sit behind an adapter. The gateway is simulated and labelled as simulated in the README. | Decided | Teaches the state machine and idempotency without weeks of gateway work. |
| D-015 | Unpaid payment holds expire through a `holdExpiresAt` timestamp checked on read and write, plus a sweep job. A MongoDB TTL index is not used on payments. | Decided | A TTL index deletes the whole document and runs only about once a minute. (Corrects the earlier TTL suggestion.) |
| D-016 | Request validation uses Zod schemas defined once in `shared` and used by both client and server. | Decided | The API contract is written once. |

## Product and platform decisions (confirmed 2026-11-16, recommended option chosen)

### D-017 Unfilled match payment rule

- Decision: each player pays within a 15-minute window. Unpaid spots are released.
- Rejected: host pays upfront and is reimbursed.
- Why: reuses the expiry mechanism from D-015 and avoids chasing friends for money. (Rewrite in your words.)
- Status: Decided

### D-018 Auth cookies across Vercel and Render

- Decision: a Vercel rewrite proxies `/api` to Render so cookies are same-origin. Sockets use a short-lived token from the API.
- Rejected: cross-site cookies with `SameSite=None; Secure`.
- Why: Safari blocks third-party cookies, so the rejected option can break the demo for iPhone viewers. (Rewrite in your words.)
- Revisit when: the first deploy. Test login on Safari or an iPhone, and confirm the socket connection still works through the token.
- Status: Decided

### D-019 Cancellation rule

- Decision: a booking can be cancelled free until 2 hours before the slot starts.
- Rejected: free until the slot starts.
- Why: keeps the cancel logic testable. (Rewrite in your words.)
- Status: Decided

### D-020 Slot length

- Decision: fixed 60 minutes for the MVP.
- Rejected: set per turf.
- Why: simplest overlap logic. (Rewrite in your words.)
- Status: Decided

### D-021 Token lifetimes

- Decision: access token 15 minutes, refresh token 7 days, rotated on use.
- Why: short-lived access limits the damage of a stolen token, and rotation lets the server detect reuse. (Rewrite in your words.)
- Status: Decided

### D-022 App name and domain

- Decision: not made yet. The repo name stays `turf-matchmaking`.
- Needed before: README v1 and the resume line.
- Status: Open

### D-023

-Node 24 (Active LTS) for local, CI and deploy; .nvmrc 24, engines >=24.
- Why: Node 20 is end-of-life, and I test on the version I ship..
- Status: Decided

### D-024 
- Decision: ESLint 9 and TypeScript 5.9 for now, not ESLint 10 or TypeScript 7.
- Why: A major toolchain jump mid-project risks breaking tooling. The audit is clean, so waiting has no security cost. Revisit after Phase 1.
- Status: Decided

| D-025 | ESM everywhere (`"type": "module"`, NodeNext). Relative imports use `.js` extensions. | Decided | One module system across shared, server and client. `shared` is built and imported by the server under plain Node, so a CommonJS/ESM mix would break at runtime. |

| D-026 | Express 5 and Mongoose 9, with `mongoose.set('sanitizeFilter', true)`. | Decided | Current majors, so no migration later. Express 5 makes `req.query` read-only, so validated query values live in `res.locals.validated.query`. |

| D-027 | No `express-mongo-sanitize`. Operator injection is blocked by Zod strict schemas at the edge plus Mongoose `sanitizeFilter`. | Decided | The package mutates `req.query`, which Express 5 doesn't allow, and two layers already cover the risk. Trade-off: every route must validate its input, and a missing schema is a bug. |

| D-028 | Logging with Pino and pino-http. `authorization`, `cookie` and `set-cookie` are redacted. | Decided | Structured logs that are safe to read on Render. Redaction is tested, so it can't silently regress when auth is added. |

| D-029 | Process rule: before every push, `npm audit --omit=dev` must report 0, and the full `npm audit` is read and either fixed or explained. | Decided | Audits are time-dependent. A clean result last week proved nothing (`cross-spawn` appeared on 2026-12-02). Production dependencies are blocking, and dev-only findings are reviewed. |
| D-030 | Client stack: Vite, React 19 and TypeScript (strict). Tests with Vitest, React Testing Library and jsdom. Native `fetch`, with no HTTP library and no CSS framework yet. | Decided | Fewer dependencies means a smaller audit surface and less to keep updated. The same test runner is used in all three workspaces. |
| D-031 | Cold-start behaviour: the client calls the API with a relative URL, shows "waking the server" after 4 seconds, aborts after 70 seconds and offers a Retry button. | Decided | Render's free tier sleeps and can take 30 to 60 seconds to wake. A first-time visitor must see a clear message, not a blank or broken page. |
| D-032 | Vercel build and headers: root directory `client` with source files outside the root included. `shared` is built before `client`. `/api/:path*` is rewritten to the Render service before the SPA fallback. CSP is `default-src 'self'` with no inline scripts or styles. Source maps are off in production. | Decided | Same-origin `/api` keeps cookies working without third-party cookie problems (D-018). A strict CSP limits the damage of any XSS bug. |
| D-033 | Atlas access list contains only Render's published outbound ranges for the Singapore region. No 0.0.0.0/0. My own address is added only while needed and removed afterwards; everyday development uses a local MongoDB.| Decided | 

| D-034 | Proxy hop count: `TRUST_PROXY=4` on Render. See the D-034 section below. | Decided | Rate limits must key on the real visitor, not on a proxy. |

### D-034 Proxy hop count (TRUST_PROXY)

- Decision: `TRUST_PROXY=4` on the Render service.
- Evidence: a request made through the Vercel rewrite logged an
  `X-Forwarded-For` with 4 entries. In order: the visitor, Vercel,
  Cloudflare, and the address Render's proxy saw. The visitor was
  4th from the right. A numeric `TRUST_PROXY=N` makes Express take
  the Nth entry from the right as the client, so N = 4.
- Rejected:
  - `TRUST_PROXY=1`: it resolved to the rightmost proxy address, so
    every visitor shared one rate-limit bucket (including the login
    limit of 10), and one person's failed logins could lock everyone out.
  - `TRUST_PROXY=true`: it trusts the whole header, so any caller
    can choose their own address.
- Known limitation: a request sent straight to the Render address,
  skipping Vercel, has fewer hops. Express then falls back to the
  leftmost entry, which the caller controls. A caller can fake their
  address and avoid per-IP limits. Free tiers give no way to close
  this, so it is listed in the README limitations.
- Compensating control (planned, Week 1): a login limiter keyed on the
  normalised email being attempted, so rotating fake addresses does not
  help against one account.
- Revisit when: any provider in the chain changes (a CDN, a custom
  domain behind Cloudflare, a Vercel or Render plan change), when a
  re-check at deploy shows a different entry count, and before
  README v1.
  - V1: through Vercel, the logged client address is my own address: yes (2026-12-08)
  - V2: the entry count is 4 on at least 3 requests: yes (2026-12-08)
  - V3: a direct request with a forged `X-Forwarded-For` was logged as
    the forged address: yes (2026-12-08)

- Status: Decided

### D-035 CI dependency audit policy

- Decision: in `.github/workflows/ci.yml`, `npm audit --omit=dev` is blocking (must pass with 0 vulnerabilities per D-029), while full `npm audit` runs with `continue-on-error: true` so its output remains visible in CI logs without blocking pushes on dev-only advisories.
- Why: - Why: A failing production-dependency audit means shipped code has a known vulnerability, so it blocks the build. Dev-only advisories don't ship to users and can appear without any change from me (the cross-spawn one did), so blocking on them would turn CI red for reasons unrelated to the commit. The full audit stays visible in the log so I still read it. Trade-off: a green step can hide a dev-only finding, so I review it (D-029).
- Status: Decided

### D-036 Dependabot update schedule and grouping

- Decision: configure `.github/dependabot.yml` for weekly grouped updates on root `npm` (minor and patch, open PR limit 5) and `github-actions` (open PR limit 3).
- Why: Dependencies and actions go stale between my commits. Weekly grouped pull requests give small updates that CI tests before I merge, without one PR per package. Trade-off: it costs review time, and major updates such as a new mongodb-memory-server major are decided case by case, not merged automatically.
- Status: Decided

### D-037 GitHub Actions pinning approach

- Decision: workflow actions (`actions/checkout@v7`, `actions/setup-node@v7`, `actions/cache@v6`, `gitleaks/gitleaks-action@v3`) are pinned to major version tags rather than commit SHAs, and kept current via Dependabot (D-036). Major tags are mutable, and commit SHA pinning would be stronger.
- Why: Major-version tags like @v7 pick up fixes without editing the workflow, and Dependabot raises a PR when a new major appears. Trade-off: tags can be moved, so a compromised action could change what runs. Pinning to a commit SHA is stronger and a later hardening step. This workflow has read-only permissions and no secrets, which limits the damage.
- Status: Decided


### D-038 Branch protection on main

- Decision: `main` is protected by a GitHub ruleset named `protect-main` (enforcement Active, bypass list empty). Changes reach `main` only through a pull request (0 required approvals) with the `ci` status check passing. Force pushes and branch deletion are blocked. Linear history and "require branches to be up to date" are off.
- Why: (rewrite in your own words) Render and Vercel deploy every push to `main`. On 2026-12-15 a dependency patch went straight to `main` and to production with no CI, because the workflow was not on `main` yet. Making the PR and the `ci` check mandatory means a broken commit cannot be deployed by accident. The bypass list is empty so the rule applies to me too. Approvals are 0 because I am the only developer.
- Alternatives considered: required approvals (not possible solo); requiring up-to-date branches (more rebases on every Dependabot PR, so deferred); classic branch protection (same effect, less flexible).
- Trade-off: every change, even a one-line fix, needs a branch, a PR and about a minute of CI. For an emergency, set enforcement to Disabled, fix, then re-enable it.
- Verified: a direct `git push origin main` was rejected on 2026-12-18 with GH013 ("Changes must be made through a pull request" and required check "ci" expected).
- Pending verification: Render Auto-Deploy is set to "After CI Checks Pass". Confirm on the next merge that the deploy waits for CI, then change this line to Verified.
- Status: Decided

## Change log

| Date | Change |
| --- | --- |
| 2026-11-16 | File created. D-015 corrects the earlier TTL-index suggestion for payment holds. |
| 2026-11-16 | D-007 to D-021 confirmed as recommended. D-022 (app name) still open. |
| 2026-12-04 | D-034 written in full: TRUST_PROXY=4 from a logged 4-hop chain. Left Open until verification V1 to V3 are done. |
| 2026-12-08 | D-034 verified (V1 to V3) and set to Decided: TRUST_PROXY=4. |
| 2026-12-08 | Added D-035 (CI audit policy), D-036 (Dependabot), and D-037 (action pinning) as Decided; updated Last updated date. |
| 2026-12-18 | D-038 added: main protected by ruleset (PR + ci required). |