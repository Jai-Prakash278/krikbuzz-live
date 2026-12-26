# Krikbuzz Live — Deployment Guide

> **Deployment Status:** Public deployment has **not** been performed yet (scheduled for **Phase P12**). No live public URLs exist yet.

---

## 1. Planned Free-Tier Architecture

- **Frontend:** Render Static Site (`frontend/dist`, SPA rewrite via `frontend/public/_redirects`).
- **Backend + WebSocket:** Render Web Service (Node 24 LTS, single port serving `/api/*` and `/ws`).
- **Database:** Neon PostgreSQL 17 free tier (TLS required).
- **AI:** Existing Google AI Studio / Gemini free-tier API key (`gemini-3.5-flash-lite`).

---

## 2. Production Prerequisites

1. Repository pushed to GitHub (confirm `.env` files are ignored and absent from Git).
2. Render account (free tier) and Neon account (free tier).
3. Fresh production `JWT_SECRET` (minimum 32 bytes):
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```
4. Google AI Studio `GEMINI_API_KEY` (confirm project billing is disabled if targeting zero cost).

---

## 3. Complete Environment Variable Reference

Never copy real secrets from local `.env` files into Git or frontend variables.

### Backend (`backend/`)

| Variable | Required | Default | Example / Notes |
| --- | --- | --- | --- |
| `NODE_ENV` | Yes | `development` | `production` |
| `PORT` | No | `3000` | Provided by hosting platform; binds `0.0.0.0` |
| `TRUST_PROXY` | No | `false` | `1` behind Render single reverse-proxy hop |
| `DATABASE_URL` | Yes (non-test) | — | `postgresql://<user>:<pw>@<host>/<db>?sslmode=require` |
| `DATABASE_URL_TEST` | Test only | — | Isolated test DB (`krikbuzz_live_test`) |
| `DATABASE_SSL` | No | auto for Neon / `sslmode=require` | `true` in production |
| `CORS_ORIGINS` | Yes | `http://localhost:5173` | `https://<frontend-domain>` (comma-separated, no trailing slash) |
| `THROTTLE_TTL_MS` | No | `60000` | Global rate-limit window (ms) |
| `THROTTLE_LIMIT` | No | `100` | Global requests per IP per window |
| `SIGNUP_THROTTLE_TTL_MS` | No | `60000` | Signup window (ms) |
| `SIGNUP_THROTTLE_LIMIT` | No | `5` | Signup limit per IP |
| `LOGIN_THROTTLE_TTL_MS` | No | `60000` | Login window (ms) |
| `LOGIN_THROTTLE_LIMIT` | No | `10` | Login limit per IP |
| `JWT_SECRET` | Yes | — | CSPRNG secret, ≥ 32 bytes |
| `JWT_EXPIRES_IN` | No | `1d` | Format: `<n>(s\|m\|h\|d)` |
| `BCRYPT_ROUNDS` | No | `12` | Minimum `10` enforced in `production` |
| `ADMIN_NAME` | Seed only | — | Used solely by `pnpm db:seed:admin` |
| `ADMIN_EMAIL` | Seed only | — | Used solely by `pnpm db:seed:admin` |
| `ADMIN_PASSWORD` | Seed only | — | Min 8 chars, max 72 UTF-8 bytes |
| `SIMULATOR_ENABLED` | No | `true` (non-test) | `true` for live `demo` match |
| `DEMO_INIT_ENABLED` | No | `true` (non-test) | Automatically initializes teams, squads, and `demo` |
| `SIMULATOR_INTERVAL_MS` | No | `2500` | Delivery interval (ms); margin under `3000ms` |
| `WS_HEARTBEAT_INTERVAL_MS` | No | `30000` | Ping/pong sweep interval (ms) |
| `WS_MAX_CONNECTIONS` | No | `200` | Hard connection cap per process |
| `WS_MAX_PAYLOAD_BYTES` | No | `4096` | Max inbound WS frame size |
| `WS_MAX_BUFFERED_BYTES` | No | `1048576` | Slow-consumer close threshold (`1 MiB`) |
| `WS_REPLAY_BATCH_SIZE` | No | `200` | DB rows per replay batch |
| `GEMINI_API_KEY` | Optional | — | Server-side secret; chat returns `503` if absent |
| `GEMINI_MODEL` | Optional | `gemini-3.5-flash-lite` | Must be enabled on the API key's project |
| `GEMINI_REQUEST_TIMEOUT_MS` | No | `8000` | Abort timeout per provider call |
| `GEMINI_MAX_CONCURRENT_REQUESTS` | No | `10` | Max simultaneous Gemini calls |
| `AI_DAILY_TOTAL_BUDGET` | No | `450` | Daily cap (`America/Los_Angeles` reset) |
| `AI_MINUTE_TOTAL_BUDGET` | No | `12` | Rolling 60s cap (2 reserved for interactive) |
| `AI_DAILY_COMMENTARY_BUDGET` | No | `225` | Daily commentary request cap |
| `AI_DAILY_CHAT_MODERATION_BUDGET` | No | `110` | Daily chat moderation cap |
| `AI_DAILY_MATCH_QA_BUDGET` | No | `90` | Daily Q&A request cap |
| `AI_DAILY_RETRY_RESERVE` | No | `25` | Daily cap for transient retries |
| `AI_QUOTA_COOLDOWN_MS` | No | `60000` | Cooldown after provider `429` |
| `AI_COMMENTARY_ENABLED` | No | `true` (non-test) | Enables async commentary worker |
| `AI_COMMENTARY_BATCH_SIZE` | No | `12` | Deliveries batched per commentary call |
| `AI_COMMENTARY_MAX_WAIT_MS` | No | `30000` | Max wait before flushing partial batch |
| `AI_COMMENTARY_MAX_PENDING_AGE_MS` | No | `120000` | Expire older pending balls to `FALLBACK` |
| `AI_COMMENTARY_POLL_INTERVAL_MS` | No | `5000` | Worker poll frequency (ms) |

### Frontend (`frontend/` — embedded at build time!)

| Variable | Required | Example |
| --- | --- | --- |
| `VITE_API_BASE_URL` | Yes | `https://<backend-domain>/api` |
| `VITE_WS_URL` | Yes | `wss://<backend-domain>/ws` |

---

## 4. Database Setup (Neon PostgreSQL)

- **Direct vs Pooled Connection:** Neon offers both direct (`ep-xxx.region.aws.neon.tech`) and pooled (`ep-xxx-pooler.region.aws.neon.tech`) URLs. For this **single-instance backend**, prefer the **direct connection URL** (or at minimum always use the direct URL for migrations and advisory-locked demo initialization, since PgBouncer transaction pooling can interfere with session-level advisory locks).
- **TLS Verification:** TypeORM enables strict TLS certificate verification (`ssl: { rejectUnauthorized: true }`) automatically when `DATABASE_URL` includes `sslmode=require` or `.neon.tech` (or when `DATABASE_SSL=true`).
- Never copy local development users or simulated match history into the production Neon database.

1. Create a PostgreSQL 17 project in Neon.
2. Copy the **direct** connection string including `?sslmode=require`.
3. Run migrations **before** starting the production server (free Render instances do not include paid pre-deploy commands or interactive shells; run from a local terminal or inside your build step using the compiled JS script that needs zero `ts-node`):
   ```bash
   DATABASE_URL="postgresql://<user>:<pw>@<direct-host>/<db>?sslmode=require" DATABASE_SSL=true pnpm --filter backend migration:run:prod
   ```
   *(Or locally with TypeScript sources: `pnpm db:migrate`.)*
4. Verify all 5 migrations are marked `[X]`:
   ```bash
   DATABASE_URL="postgresql://<user>:<pw>@<direct-host>/<db>?sslmode=require" DATABASE_SSL=true pnpm --filter backend migration:show:prod
   ```
5. *(Optional, manual)* Seed an admin account using temporary env vars (`ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`):
   ```bash
   pnpm db:seed:admin
   ```
6. On first backend boot with `DEMO_INIT_ENABLED=true`, `DemoMatchInitializerService` idempotently initializes `India`, `Australia`, both 11-player squads, and match `demo`.

---

## 5. Backend Deployment (Render Web Service)

- **Root Directory:** repository root (keeps workspace resolution intact)
- **Runtime:** Node 24 (`engines >= 24`)
- **Build Command:** `pnpm install --frozen-lockfile && pnpm build:backend`
- **Start Command:** `pnpm --filter backend start:prod` *(executes `node dist/main`, binding `0.0.0.0:$PORT`)*
- **Health Check Path:** `/api/health` (must return HTTP `200` `{"status":"ok"}`)
- **Pre-deploy / Migrations:** Run `pnpm db:migrate` against the production `DATABASE_URL`.
- **WebSockets:** Render terminates TLS automatically and forwards `Upgrade` requests to `/ws` over `wss://`.
- Set `TRUST_PROXY=1` and `CORS_ORIGINS=https://<frontend-domain>`.

---

## 6. Frontend Deployment (Render Static Site)

- **Build Command:** `pnpm install --frozen-lockfile && pnpm build:frontend`
- **Publish Directory:** `frontend/dist`
- **Build-time Env Vars:** `VITE_API_BASE_URL` (`https://.../api`) and `VITE_WS_URL` (`wss://.../ws`). Any change requires a rebuild.
- **SPA Rewrite (Required on Render Dashboard):** `frontend/public/_redirects` works on Netlify/Cloudflare Pages, **not automatically on Render Static Sites**. In the Render Dashboard under **Redirects/Rewrites**, add a rule:
  - **Source:** `/*`
  - **Destination:** `/index.html`
  - **Action:** `Rewrite`
  This ensures direct refreshes on `/match/demo`, `/login`, `/signup`, and `/admin` return `index.html`.

---

## 7. Post-Deployment Verification Checklist

- [ ] `GET https://<backend-domain>/api/health` → `200 {"status":"ok"}`
- [ ] `GET https://<backend-domain>/api/matches` returns `demo`
- [ ] Swagger loads at `https://<backend-domain>/api/docs`
- [ ] Frontend loads cleanly over HTTPS with zero mixed-content or CORS errors
- [ ] Direct browser refresh works on `/match/demo`, `/login`, `/signup`, `/admin`
- [ ] Signup, login, and logout work (`FAN` cannot access `/admin`)
- [ ] Native `wss://` connects to `/ws?matchId=demo&since=0` and streams live balls
- [ ] Disconnect/reconnect replays missed deliveries in ascending order with 0 duplicates
- [ ] Predictions submit while open, lock on first ball, settle on over completion, update leaderboard
- [ ] Fan chat approves normal message (`201`) and blocks abusive message (`422`)
- [ ] Ask the Match returns grounded `AI` and `DATABASE` responses
- [ ] Mobile viewport (`390×844`) shows zero horizontal overflow
- [ ] Run `node scripts/load-test/ws-load-test.mjs` against public URLs (respecting platform rate limits)
- [ ] Confirm no secrets appear in browser bundle or server logs

---

## 8. Free-Tier Limitations & Troubleshooting

**Free-tier limitations:**
- **Hosting sleep & cold starts:** Inactive free web services spin down (30–60s cold start, dropped WebSockets). Do not implement artificial keep-alive traffic to bypass free-tier rules; note clearly that uninterrupted 24/7 ticking requires always-on hosting.
- **Neon compute suspend:** Idle databases wake automatically on next query; connection timeouts allow brief wake latency.
- **Gemini quotas:** Free-tier limits restrict per-ball commentary and burst chat/Q&A; quota exhaustion never stops the cricket simulator.

| Issue | Likely Cause / Fix |
| --- | --- |
| Build fails on Render | Ensure root directory is repo root and `--frozen-lockfile` uses `pnpm@10.30.1`. |
| DB connection error / TLS failure | Append `?sslmode=require` to `DATABASE_URL` and set `DATABASE_SSL=true`. |
| `relation "..." does not exist` | Run `pnpm db:migrate` against production `DATABASE_URL`. |
| CORS blocked in browser | Set `CORS_ORIGINS` to the exact `https://` frontend origin (no trailing slash). |
| WebSocket upgrade fails (`403` / `404`) | Confirm `VITE_WS_URL` uses `wss://`, ends with `/ws` (no `/api`, no trailing slash), and origin is in `CORS_ORIGINS`. |
| Refresh on `/match/demo` returns `404` | Configure SPA rewrite `/* → /index.html (200)`. |
| Gemini `404` model unavailable | Switch `GEMINI_MODEL` to a model enabled for your API key (e.g., `gemini-3.5-flash-lite`). |
| Gemini `429` quota exceeded | Expected cooldown (`AI_QUOTA_COOLDOWN_MS`); check Google AI Studio quota console. |
| Chat returns `503` | `GEMINI_API_KEY` missing/invalid, timed out, or quota exhausted (fail-closed by design). |
| Backend exits immediately on boot | Check `JWT_SECRET` (must be ≥ 32 bytes) and `DATABASE_URL` in env validation log. |
