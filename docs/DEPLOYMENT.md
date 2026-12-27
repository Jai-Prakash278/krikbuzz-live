# Krikbuzz Live — Deployment Guide

> **Deployment Status:** **Live** on zero-cost free-tier infrastructure (latest backend commit: `5ba2e2ec6d5ea4caab6cde0bbb1deab15caaf959`).

## 1. Deployed Free-Tier Architecture

| Component | Provider (Free Tier) | URL / Endpoint |
| --- | --- | --- |
| Frontend SPA | Vercel Free Tier | https://krikbuzz-live-lemon-beta.vercel.app (match: `/match/demo`) |
| Backend REST API | Render Free Tier | https://krikbuzz-live-backend-95ib.onrender.com/api |
| Health Probe | Render Free Tier | https://krikbuzz-live-backend-95ib.onrender.com/api/health |
| Swagger UI | Render Free Tier | https://krikbuzz-live-backend-95ib.onrender.com/api/docs |
| Native WebSocket | Render Free Tier (`wss://`) | `wss://krikbuzz-live-backend-95ib.onrender.com/ws` |
| Database | Neon Free Tier (PostgreSQL 17, TLS verified) | Direct/pooled SSL connection via `DATABASE_URL` |
| AI Provider | Google Gemini Free Tier | `gemini-3.5-flash-lite` via `@google/genai` |
| Source & CI | GitHub & GitHub Actions | https://github.com/Jai-Prakash278/krikbuzz-live |

Zero paid infrastructure is used.

---

## 2. Complete Environment Variable Reference

Never copy real secrets into Git or frontend variables.

### Backend (`backend/`)

| Variable | Required | Default | Example / Notes |
| --- | --- | --- | --- |
| `NODE_ENV` | Yes | `development` | `production` |
| `PORT` | No | `3000` | Provided by Render; binds `0.0.0.0` |
| `TRUST_PROXY` | No | `false` | `1` behind Render single reverse-proxy hop |
| `DATABASE_URL` | Yes (non-test) | — | `postgresql://<user>:<pw>@<host>/<db>?sslmode=require` |
| `DATABASE_URL_TEST` | Test only | — | Isolated local test DB (`krikbuzz_live_test`) |
| `DATABASE_SSL` | No | auto for Neon / `sslmode=require` | `true` in production (`rejectUnauthorized: true`) |
| `DB_POOL_MAX` | No | `15` | Conservative pool max (`1..50`) |
| `DB_CONNECTION_TIMEOUT_MS` | No | `8000` | Pool acquire timeout (`1000..30000`) |
| `DB_IDLE_TIMEOUT_MS` | No | `30000` | Idle client timeout (`1000..300000`) |
| `CORS_ORIGINS` | Yes | `http://localhost:5173` | `https://krikbuzz-live-lemon-beta.vercel.app` (no trailing slash) |
| `THROTTLE_TTL_MS` / `THROTTLE_LIMIT` | No | `60000` / `100` | Global IP rate limit |
| `SIGNUP_THROTTLE_TTL_MS` / `SIGNUP_THROTTLE_LIMIT` | No | `60000` / `5` | Signup IP limit |
| `LOGIN_THROTTLE_TTL_MS` / `LOGIN_THROTTLE_LIMIT` | No | `60000` / `10` | Login IP limit |
| `JWT_SECRET` | Yes | — | CSPRNG secret, ≥ 32 bytes |
| `JWT_EXPIRES_IN` | No | `1d` | Format: `<n>(s\|m\|h\|d)` |
| `BCRYPT_ROUNDS` | No | `12` | Minimum `10` enforced in `production` |
| `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Seed only | — | Used solely by `pnpm db:seed:admin` |
| `SIMULATOR_ENABLED` | No | `true` (non-test) | `true` for live `demo` match |
| `DEMO_INIT_ENABLED` | No | `true` (non-test) | Idempotently initializes teams, squads, and `demo` |
| `SIMULATOR_INTERVAL_MS` | No | `2500` | Delivery cadence (ms); margin under `3000ms` |
| `WS_HEARTBEAT_INTERVAL_MS` | No | `30000` | Ping/pong sweep interval (ms) |
| `WS_MAX_CONNECTIONS` | No | `200` | Hard connection cap per process |
| `WS_MAX_PAYLOAD_BYTES` | No | `4096` | Max inbound WS frame size |
| `WS_MAX_BUFFERED_BYTES` | No | `1048576` | Slow-consumer close threshold (`1 MiB`) |
| `WS_REPLAY_BATCH_SIZE` | No | `200` | DB rows per replay batch |
| `PERF_LOG_ENABLED` | No | `true` (`false` in `test`) | Sampled/threshold structured perf logs |
| `PERF_SLOW_THRESHOLD_MS` | No | `250` | Slow delivery/upgrade warning threshold |
| `PERF_SAMPLE_EVERY` | No | `25` | Periodic sample cadence |
| `GEMINI_API_KEY` | Optional | — | Server-side secret; chat returns `503` if absent |
| `GEMINI_MODEL` | Optional | `gemini-3.5-flash-lite` | Must be enabled on the API key's project |
| `GEMINI_REQUEST_TIMEOUT_MS` | No | `8000` | Abort timeout per provider call |
| `GEMINI_MAX_CONCURRENT_REQUESTS` | No | `10` | Max simultaneous Gemini calls |
| `AI_DAILY_TOTAL_BUDGET` | No | `450` | Daily cap (`America/Los_Angeles` reset) |
| `AI_MINUTE_TOTAL_BUDGET` | No | `12` | Rolling 60s cap (2 reserved for interactive) |
| `AI_DAILY_COMMENTARY_BUDGET` | No | `180` | Daily commentary request cap (updated in P13.2; live Render still uses prior deploy until pushed) |
| `AI_DAILY_CHAT_MODERATION_BUDGET` | No | `110` | Daily chat moderation cap *(exact name; not `AI_DAILY_CHAT_BUDGET`)* |
| `AI_DAILY_MATCH_QA_BUDGET` | No | `90` | Daily Q&A request cap *(exact name; not `AI_DAILY_QA_BUDGET`)* |
| `AI_DAILY_INNINGS_SUMMARY_BUDGET` | No | `30` | Daily innings summary cap (P13.2, background minute tier) |
| `AI_DAILY_PLAYER_ANALYSIS_BUDGET` | No | `15` | Daily player analysis cap (P13.3, background minute tier; local, pending deploy) |
| `AI_DAILY_RETRY_RESERVE` | No | `25` | Daily cap for transient retries |
| `AI_QUOTA_COOLDOWN_MS` | No | `60000` | Cooldown after provider `429` |
| `AI_COMMENTARY_ENABLED` | No | `true` (non-test) | Enables async commentary worker |
| `AI_COMMENTARY_BATCH_SIZE` | No | `12` | Deliveries batched per commentary call |
| `AI_COMMENTARY_MAX_WAIT_MS` | No | `30000` | Max wait before flushing partial batch |
| `AI_COMMENTARY_MAX_PENDING_AGE_MS` | No | `120000` | Expire older pending balls to `FALLBACK` |
| `AI_COMMENTARY_POLL_INTERVAL_MS` | No | `5000` | Worker poll frequency (ms) |
| `AI_INNINGS_SUMMARY_ENABLED` | No | `true` (non-test) | Enables post-commit innings summary worker & recovery sweep (P13.2) |
| `AI_INNINGS_SUMMARY_POLL_INTERVAL_MS` | No | `10000` | Bounded recovery sweep cadence (ms) |
| `AI_INNINGS_SUMMARY_MAX_AGE_MS` | No | `300000` | Max innings age eligible for automatic AI generation (5 min) |
| `AI_INNINGS_SUMMARY_LEASE_MS` | No | `30000` | Processing lease duration for crash recovery |
| `AI_INNINGS_SUMMARY_RECOVERY_BATCH_SIZE` | No | `5` | Max expired/stale/missing rows handled per sweep |

### Frontend (`frontend/` — embedded at build time)

| Variable | Required | Default / Production Example |
| --- | --- | --- |
| `VITE_API_BASE_URL` | Yes | `https://krikbuzz-live-backend-95ib.onrender.com/api` |
| `VITE_WS_URL` | Yes | `wss://krikbuzz-live-backend-95ib.onrender.com/ws` |
| `VITE_WS_STALE_TIMEOUT_MS` | No | `10000` (min `3000`; silence threshold before `Stale` badge) |

All new P12.3.1 / P12.5.3 / P13.2–P13.5 environment variables are optional and use safe defaults without requiring manual production updates. Note: P13.2 adds migration `1766710000000-CreateInningsSummariesTable.ts`, which has **not** yet been applied to production Neon. When deploying in P13.7, apply migration #6 **before** deploying the new backend, update any existing Render override for `AI_DAILY_COMMENTARY_BUDGET` from `225` to `180` so total daily budgets remain balanced (`180 + 110 + 90 + 30 + 15 + 25 = 450`), and keep `AI_DAILY_INNINGS_SUMMARY_BUDGET=30` and `AI_DAILY_PLAYER_ANALYSIS_BUDGET=15`. Deploy the **backend first**, verify `/api/health` and the new endpoints, and only then deploy the updated frontend.

---

## 3. Database Setup (Neon PostgreSQL)

- TypeORM enforces strict TLS certificate verification (`ssl: { rejectUnauthorized: true }`) automatically for Neon / `sslmode=require` URLs.
- Run migrations from a local shell using the compiled JS scripts (no `ts-node` required):
  ```bash
  DATABASE_URL="postgresql://<user>:<pw>@<direct-host>/<db>?sslmode=require" DATABASE_SSL=true pnpm --filter backend migration:run:prod
  DATABASE_URL="postgresql://<user>:<pw>@<direct-host>/<db>?sslmode=require" DATABASE_SSL=true pnpm --filter backend migration:show:prod
  ```
- Seed an `ADMIN` account manually if needed via `pnpm db:seed:admin` with temporary `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`.
- On first backend boot with `DEMO_INIT_ENABLED=true`, `DemoMatchInitializerService` idempotently initializes `India`, `Australia`, both squads, and match `demo`.

---

## 4. Backend Deployment (Render Web Service)

- **Root Directory:** repository root
- **Runtime:** Node 24 (`engines >= 24`)
- **Build Command:** `pnpm install --frozen-lockfile && pnpm build:backend`
- **Start Command:** `pnpm --filter backend start:prod` (`node dist/main`, binding `0.0.0.0:$PORT`)
- **Health Check Path:** `/api/health` (`200 {"status":"ok"}`)
- **WebSockets:** Render terminates TLS automatically and forwards upgrades to `/ws` over `wss://`.
- **Recommended settings:** `TRUST_PROXY=1`, `CORS_ORIGINS=https://krikbuzz-live-lemon-beta.vercel.app`.

---

## 5. Frontend Deployment (Vercel Free Tier)

- **Root Directory:** `frontend` (or repo root targeting `frontend/dist`)
- **Build Command:** `pnpm build:frontend` (from repo root) or `vite build` (inside `frontend`)
- **Output Directory:** `dist`
- **SPA Routing:** Configured via [frontend/vercel.json](../frontend/vercel.json) rewriting `/(.*)` → `/index.html` so direct refreshes on `/match/demo`, `/login`, `/signup`, and `/admin` work cleanly.
- **Render Static Site compatibility:** `frontend/public/_redirects` is preserved alongside `vercel.json`. If hosting on Render Static Sites instead, also add a Dashboard rewrite rule (`/*` → `/index.html`, `Rewrite`).

---

## 6. Post-Deployment Verification Status

- [x] `GET https://krikbuzz-live-backend-95ib.onrender.com/api/health` → `200 {"status":"ok"}`
- [x] `GET /api/matches/demo` returns active `LIVE` match
- [x] Live Vercel frontend connects over `wss://.../ws`, updates scoreboard continuously (`a7c63c0` 60s Playwright check: `25/25` balls, `0` console errors, UI matched REST)
- [x] Physical Windows internet interruption verified `Live → Offline → Reconnecting → Live` (`seq 3029 → 3056`, Cycle `13 → 14`)
- [x] 50-client production load test on `5ba2e2e`: `50/50` connected, `750/750` live, `80/80` replay, `0` missing/dup/OOO, intervals `2499–2501ms` (`0` > `3000ms`), latency `INCONCLUSIVE`
- [ ] Confirm latest remote GitHub Actions CI run in GitHub UI
- [ ] Confirm Google AI Studio billing/quota console settings

---

## 7. Operational Notes & Troubleshooting

- **Free-tier sleep & cold starts:** Inactive Render web services spin down (30–60s cold starts, dropped WebSockets). Continuous 24/7 ticking requires always-on hosting.
- **Deployment-time sequence-gap warnings:** Sequence-gap warnings were observed in production logs during deployment windows; temporary overlap between old and new instances during rolling deploys is a **hypothesis**, not a confirmed root cause. Clients recover missing deliveries cleanly via `1013` close and PostgreSQL replay.
- **External TCP timeouts:** Earlier benchmarks observed transient TCP/TLS connection timeouts (`1/50` handshake failure pre-`5ba2e2e`; transient `github.com:443` push timeout).
- **Neon compute suspend:** Idle databases wake on next query; `DB_CONNECTION_TIMEOUT_MS=8000` provides brief wake margin.

| Issue | Likely Cause / Fix |
| --- | --- |
| Build fails on Render | Ensure root directory is repo root and `--frozen-lockfile` uses `pnpm@10.30.1`. |
| DB connection error / TLS failure | Append `?sslmode=require` to `DATABASE_URL` and set `DATABASE_SSL=true`. |
| `relation "..." does not exist` | Run `migration:run:prod` against production `DATABASE_URL`. |
| CORS blocked / WS `403` | Set `CORS_ORIGINS` to exact `https://` frontend origin (no trailing slash). |
| Refresh on `/match/demo` returns `404` | Ensure `frontend/vercel.json` SPA rewrite is deployed (or Render Dashboard rewrite). |
| Gemini `429` / chat `503` | Quota cooldown or missing/invalid `GEMINI_API_KEY` (chat fails closed by design). |
| Backend exits immediately on boot | Check `JWT_SECRET` (≥ 32 bytes) and `DATABASE_URL` in env validation log. |
