# Client (`turf-matchmaking`)

React + TypeScript + Vite frontend for the turf matchmaking monorepo.

## Local Development

Run from the repository root:

```powershell
npm run dev -w client
```

Vite dev server runs on `http://localhost:5173` and proxies `/api/*` requests to `http://localhost:4000`.

## Build Order

Run from the repository root:

```powershell
npm run build -w @turf-matchmaking/shared
npm run build -w client
```

Or build all workspaces in order (`shared` -> `server` -> `client`):

```powershell
npm run build
```

## Security: `VITE_` Environment Variables

Never put secrets, API keys, database URLs, or tokens in any `VITE_` environment variable. Vite embeds all `VITE_*` variables directly into the public static JavaScript bundle sent to users' browsers.

## Recommended Vercel Deployment Settings

- **Framework Preset:** Vite
- **Root Directory:** `client`
- **Include source files outside of the Root Directory:** Enabled (`ON`), so Vercel can access the root `package.json`, `package-lock.json`, and `shared/` workspace.
- **Install Command:** `cd .. && npm ci --include=dev`
- **Build Command:** `cd .. && npm run build -w @turf-matchmaking/shared && npm run build -w client`
- **Output Directory:** `dist`

[`vercel.json`](./vercel.json) rewrites `/api/:path*` to `https://turf-matchmaking-api.onrender.com/api/:path*` before the SPA fallback to `/index.html`, keeping auth cookies same-origin per decision D-018, and attaches strict CSP and security headers.
