# Krikbuzz Live

A real-time cricket match centre with persistent T20 simulation, native WebSocket broadcasting and ordered replay, over-based predictions, AI-moderated fan chat, batched AI commentary, and grounded match Q&A.

> **Status:** Core app deployed and live on zero-cost free-tier infrastructure (latest deployed backend commit: `5ba2e2ec6d5ea4caab6cde0bbb1deab15caaf959`). **Local unreleased branch work** adds `G2` AI Innings Summary (specified stretch feature) plus AI Player Performance Analysis and Worm Chart (additional enhancements) — **not yet deployed to production**. See [Known Limitations](#known-limitations) and [Assignment Acceptance Matrix](docs/TESTING.md#4-assignment-acceptance-matrix) for exact verification scope.

## Live Demo

- **Frontend:** https://krikbuzz-live-lemon-beta.vercel.app
- **Live Match Centre:** https://krikbuzz-live-lemon-beta.vercel.app/match/demo
- **Backend API Base:** https://krikbuzz-live-backend-95ib.onrender.com/api
- **Health Endpoint:** https://krikbuzz-live-backend-95ib.onrender.com/api/health
- **Swagger Documentation:** https://krikbuzz-live-backend-95ib.onrender.com/api/docs
- **WebSocket Endpoint:** `wss://krikbuzz-live-backend-95ib.onrender.com/ws`
- **GitHub Repository:** https://github.com/Jai-Prakash278/krikbuzz-live

> Free-tier hosting (`Render`) may sleep when idle and take 30–60 seconds to wake on the first request.

## Problem Statement

Sports match centres must deliver low-latency, strictly ordered state updates to concurrent viewers, recover cleanly from client disconnects without missing or duplicating events, enforce fair prediction locking under concurrency, moderate untrusted fan chat, and ground AI responses strictly in live match data — all without expensive infrastructure or paid sports data feeds.

Krikbuzz Live solves this as a **zero-cost, open-source modular monolith** powered by an always-live **simulated** T20 match (`demo`) using fictional 11-player `India` and `Australia` squads persisted in PostgreSQL. It does **not** stream real-world professional fixtures.

## Application Screenshots

Captured from the compiled production build running locally (`c68fd67`, Phase P9 browser verification; subsequent releases improved contrast, mobile auto-scroll, and offline/stale reliability badges):

![Krikbuzz Live home page on desktop](docs/assets/home-desktop.png)

![Krikbuzz Live desktop match centre with scoreboard, recent balls, commentary, predictions, and leaderboard](docs/assets/match-desktop.png)

![Krikbuzz Live desktop scorecard showing batting and bowling statistics derived from complete cycle deliveries](docs/assets/scorecard-desktop.png)

| Mobile Match Centre (`390×844`) | Mobile Login (`390×844`) |
| --- | --- |
| ![Krikbuzz Live mobile match centre](docs/assets/match-mobile.png) | ![Krikbuzz Live mobile login page](docs/assets/login-mobile.png) |

## Implemented Features

- **Authentication & RBAC:** Public signup creates `FAN` users only; bcrypt hashing (cost 12, 72-byte UTF-8 max); HS256 Bearer JWT verified against live PostgreSQL user and role on every request.
- **Persistent Cricket Simulator:** Automatic T20 simulator (`2500ms` default interval) using PostgreSQL `FOR UPDATE` row locking, continuous integer sequence numbers that never reset across match cycles, legal-ball over arithmetic, and cached immutable squad metadata.
- **Native WebSocket Realtime & Ordered Replay:** RFC 6455 native `ws` server mounted at `/ws?matchId=<id>&since=<seq>` with race-safe `REPLAYING` → `LIVE` handoff, bounded gap-flush recovery (`1500ms` / `50` buffered events), ping/pong heartbeats, and slow-consumer backpressure handling.
- **Offline & Stale Connection Reliability:** Browser `navigator.onLine` + `online`/`offline` listeners, `10s` stale ball-stream detection, deferred `Live` indicator until replay synchronization completes, `REFRESH_SUMMARY` replay protection, distinct `Live` / `Reconnecting` / `Stale` / `Offline` / `Disconnected` badges, and disabled offline submissions.
- **Predictions & Live Leaderboard:** Immutable one-pick-per-user-per-over predictions (`0-5`, `6-10`, `11+`) locked on the first delivery (including wides/no-balls), transactional settlement (`10` exact / `3` adjacent / `0` miss), and SQL-aggregated cycle leaderboards.
- **AI-Moderated Fan Chat:** Google Gemini classifies untrusted user messages before persistence; abusive messages return HTTP `422` and are never persisted or broadcast; rate-limited to `5` attempts / `10s` / user; fail-closed (`503`) if moderation is unavailable.
- **Batched AI Commentary & Fallback:** Asynchronous PostgreSQL-backed worker batches up to `12` recent deliveries per Gemini call (pausing when zero WebSocket viewers are connected). Every delivery immediately persists deterministic `TEMPLATE` commentary labeled separately from `AI Commentary`. *`TEMPLATE` fallback is deterministic, not LLM-generated.*
- **Grounded Ask the Match:** Computes authoritative statistics in PostgreSQL, blocks unsupported/prompt-injection inputs before calling Gemini, validates AI numbers and `X/Y` score pairs, falls back to verified `DATABASE` text, and caches per immutable snapshot (`matchId`, `cycleNumber`, `asOfSeq`).
- **Performance Optimizations & Telemetry:** Bounded immutable `MatchMetadataCacheService` (FIFO, capacity `32`, concurrent coalescing), composite-index ball queries (`IDX_balls_over_lookup`), conservative PostgreSQL pool tuning (`keepAlive: true`), WS upgrade race guards, and sampled/threshold-based `PerfDiagnosticsService` with event-loop delay monitoring.
- **Responsive Accessible UI & Admin Console:** Dark-first React interface verified across 6 viewports (`320px`–`1440px`) with zero horizontal overflow and zero `axe-core` violations on tested P10 home, desktop match, and mobile match views; protected `/admin` simulator trigger (`POST /api/matches/:id/simulate`).
- **Analytics Suite *(implemented locally — not yet deployed to production)*:**
  - **AI Innings Summary (`G2` — specified stretch feature):** Persistent `innings_summaries` table (migration #6, `6/6` local / `5/6` prod), deterministic `DATA SUMMARY` fallback with 3 highlights, fenced asynchronous Gemini worker (`30/day`), bounded `30s` recovery polling with manual `Refresh status`, non-evicting `3/60s/user` limiter (`429` / `503` saturation), and live `innings_summary` WS upgrades.
  - **AI Player Performance Analysis *(additional enhancement — not a guaranteed formal bonus mark)*:** Public squad list (`GET /players`) and single-statement MVCC stats (`GET /players/:playerId/stats`), plus on-demand grounded analysis (`POST /players/:playerId/analysis`, `15/day`, `200`-entry / `5 min` TTL cache, max `4` concurrent new in-flight calls, `3/60s/user` non-evicting limiter).
  - **Worm Chart *(additional enhancement — not a guaranteed formal bonus mark)*:** Read-only `REPEATABLE READ` progression chart (`GET /worm`), custom accessible SVG (no extra chart library), illegal-delivery coordinate handling, live buffered WS reconciliation (`MAX_WORM_BUFFER = 60`), `LOAD_ERROR` recovery, and historical cycle browsing (`0` AI calls).

## Technology Stack

| Layer | Technology | Version | Responsibility |
| --- | --- | --- | --- |
| Frontend | React | `19.3.1` | Component UI and state |
| Bundler | Vite | `6.4.6` | Dev server, build, and route code splitting |
| Language | TypeScript | `5.9.3` | Strict typing across frontend and backend |
| Styling | Tailwind CSS | `4.3.5` | Responsive utility layout and design tokens |
| UI Kit | Ant Design | `6.7.5` | Dark-theme buttons, alerts, forms, dropdowns |
| Server State | TanStack React Query | `5.108.9` | REST fetching, caching, and mutations |
| Routing | React Router | `7.18.8` | Client-side routing and SPA navigation |
| Forms | React Hook Form / Zod | `7.94.0` / `3.25.76` | Form state and schema validation |
| Icons / HTTP | Lucide React / Axios | `0.511.0` / `1.23.0` | Iconography and typed HTTP client |
| Backend | NestJS | `11.2.15` | Modular monolith API and DI container |
| Runtime | Node.js | `24.13.1` (LTS) | Server runtime (`engines >= 24`) |
| Database | PostgreSQL | `17` | Docker Alpine locally; Neon Free Tier in prod |
| ORM | TypeORM | `0.3.31` | Entities, query builder, and migrations |
| Realtime | Native `ws` | `8.23.4` | RFC 6455 WebSocket server (`/ws`) |
| Security | bcrypt / `@nestjs/jwt` | `6.0.0` / `^11.0.0` | Password hashing and HS256 JWTs |
| AI SDK / Model | `@google/genai` | `3.12.0` (`gemini-3.5-flash-lite`) | Moderation, batched commentary, Q&A phrasing |
| Workspace | pnpm | `10.30.1` | Monorepo package manager |
| Testing | Jest / Vitest / RTL / `node:test` | `29.7.0` / `3.2.7` / `16.3.3` | Unit, E2E, component, and benchmark tests |
| Hosting / CI | Vercel / Render / Neon / GitHub Actions | Free tiers | Zero-cost deployment and CI |

## Architecture Overview

```mermaid
flowchart LR
  Browser["React + Vite SPA\n(Vercel Free Tier)"] -->|"HTTPS REST (/api/*)"| API["NestJS Backend\n(Render Free Tier)"]
  Browser -->|"WSS (/ws?matchId=&since=)"| WS["RealtimeGatewayService\n(Native ws)"]
  API --- WS
  API -->|"TypeORM + FOR UPDATE\n(TLS verified)"| PG[("PostgreSQL 17\n(Neon Free Tier)")]
  API -.->|"Quota-guarded SDK"| Gemini["Google Gemini API\n(Free Tier)"]
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for module boundaries, transaction flows, replay handoff, telemetry, and offline recovery diagrams.

## Repository Structure

```text
krikbuzz-live/
├── .github/workflows/     # Free GitHub Actions CI pipeline (ci.yml)
├── backend/
│   ├── src/
│   │   ├── common/        # Exception filter, logger, telemetry (PerfDiagnosticsService)
│   │   ├── config/        # Typed configs (app, auth, db, sim, ws, ai) & validation
│   │   ├── database/      # DataSource, 6 migrations, idempotent admin seed
│   │   └── modules/       # ai, auth, chat, commentary, health, match-qa, matches, predictions, realtime, simulator, users
│   ├── test/              # 9 live PostgreSQL E2E suites
│   └── .env.example
├── frontend/
│   ├── public/            # _redirects SPA fallback (Render Static Site compatibility)
│   ├── vercel.json        # Vercel SPA rewrite configuration
│   ├── src/
│   │   ├── components/    # Header, layout, ErrorBoundary, RequireAdmin, ConnectionStatusBadge
│   │   ├── contexts/      # AuthContext (JWT verification via /api/auth/me)
│   │   ├── features/      # matches, commentary, scorecard, predictions, leaderboard, chat, match-qa
│   │   ├── hooks/         # useMatchSocket (offline/stale/replay), useMediaQuery
│   │   ├── lib/           # Dark theme tokens, API error normalizer, Zod resolver
│   │   ├── pages/         # HomePage, MatchCentrePage, LoginPage, SignupPage, AdminPage, NotFoundPage
│   │   ├── services/      # Axios client, typed REST services, WS URL/backoff helpers
│   │   ├── types/         # Strict TypeScript domain and WS event contracts
│   │   └── utils/         # Legal-ball cricket math, scorecard derivation, redirect guard
│   └── .env.example
├── docs/                  # Architecture, API, Database, Testing, Engineering, Deployment, assets
├── scripts/
│   ├── load-test/         # 50-client WS benchmark (ws-load-test.mjs + tests + README)
│   └── postgres/          # Local test database initialization script
├── docker-compose.yml
├── pnpm-workspace.yaml
└── package.json
```

## Local Setup

### Prerequisites

- **Node.js** `>= 24.0.0` (verified on `24.13.1`)
- **pnpm** `>= 10.0.0` (verified on `10.30.1`)
- **Docker** & **Docker Compose** (local PostgreSQL 17 on `127.0.0.1:5433`)
- **Git**
- **Google Gemini API Key** *(optional)* — from Google AI Studio free tier.

Without `GEMINI_API_KEY`, scoreboard, simulator, WebSocket replay, predictions, leaderboard, and deterministic `TEMPLATE` commentary / `DATABASE` Q&A all operate normally. **Chat moderation remains fail-closed** and returns HTTP `503`.

### Installation & Startup

1. **Clone and install:**
   ```bash
   git clone https://github.com/Jai-Prakash278/krikbuzz-live.git
   cd krikbuzz-live
   pnpm install
   ```

2. **Create environment files from examples:**
   - **PowerShell:** `Copy-Item backend/.env.example backend/.env; Copy-Item frontend/.env.example frontend/.env`
   - **macOS / Linux:** `cp backend/.env.example backend/.env && cp frontend/.env.example frontend/.env`

3. **Generate `JWT_SECRET` (≥ 32 bytes) and set it in `backend/.env`:**
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```
   *(Optional)* Add your server-side `GEMINI_API_KEY` to `backend/.env`.

4. **Start PostgreSQL 17 and apply migrations:**
   ```bash
   pnpm db:up
   pnpm db:migrate
   ```
   Apply migrations to the isolated test database (`krikbuzz_live_test`):
   - **PowerShell:** `$env:NODE_ENV="test"; pnpm db:migrate; Remove-Item Env:NODE_ENV`
   - **Bash:** `NODE_ENV=test pnpm db:migrate`

5. **Run backend and frontend:**
   ```bash
   pnpm dev
   ```

6. **Verify locally:**
   - Frontend: `http://localhost:5173` (Match Centre: `http://localhost:5173/match/demo`)
   - API / Swagger: `http://localhost:3000/api` / `http://localhost:3000/api/docs`
   - WebSocket: `ws://localhost:3000/ws?matchId=demo&since=0`
   - Health: `curl http://localhost:3000/api/health` → `{"status":"ok"}`

## Administrator Account Setup

Public signup (`POST /api/auth/signup`) **always** assigns `FAN` and rejects client-supplied `role`. Create admins exclusively via the explicit, idempotent CLI command (never on server startup):

Set `ADMIN_NAME`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD` (min 8 chars, max 72 UTF-8 bytes) temporarily in your shell or `backend/.env`, then run:

```bash
pnpm db:seed:admin
```

Re-running will not duplicate admins, overwrite passwords, or promote existing `FAN` accounts. Visit `/admin` after logging in to trigger manual deliveries (`POST /api/matches/:id/simulate`).

## Environment Variables (Summary)

| File | Variable | Default / Example | Purpose |
| --- | --- | --- | --- |
| `backend/.env` | `DATABASE_URL` | `postgresql://krikbuzz_user:krikbuzz_dev_password@localhost:5433/krikbuzz_live` | Primary PostgreSQL URL |
| `backend/.env` | `DATABASE_URL_TEST` | `postgresql://krikbuzz_user:krikbuzz_dev_password@localhost:5433/krikbuzz_live_test` | Isolated test DB URL |
| `backend/.env` | `DB_POOL_MAX` | `15` | Conservative pool cap (`1..50`) |
| `backend/.env` | `DB_CONNECTION_TIMEOUT_MS` | `8000` | Pool acquire timeout (ms) |
| `backend/.env` | `DB_IDLE_TIMEOUT_MS` | `30000` | Idle client timeout (ms) |
| `backend/.env` | `JWT_SECRET` | *(generated locally)* | HS256 secret (≥ 32 bytes) |
| `backend/.env` | `CORS_ORIGINS` | `http://localhost:5173` | Exact allowed browser origins |
| `backend/.env` | `SIMULATOR_INTERVAL_MS` | `2500` | Auto-simulator cadence (ms) |
| `backend/.env` | `PERF_LOG_ENABLED` | `true` (`false` in `test`) | Sampled/slow structured perf logs |
| `backend/.env` | `PERF_SLOW_THRESHOLD_MS` | `250` | Slow-tick/upgrade warn threshold |
| `backend/.env` | `PERF_SAMPLE_EVERY` | `25` | Periodic sample cadence |
| `backend/.env` | `GEMINI_API_KEY` | *(optional)* | Server-side Gemini key |
| `backend/.env` | `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Configurable Gemini model ID |
| `frontend/.env` | `VITE_API_BASE_URL` | `http://localhost:3000/api` | Public REST API base URL |
| `frontend/.env` | `VITE_WS_URL` | `ws://localhost:3000/ws` | Public native WebSocket URL |
| `frontend/.env` | `VITE_WS_STALE_TIMEOUT_MS` | `10000` | Ball-stream stale threshold (min `3000`) |

Complete reference in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Commands & Testing

```bash
pnpm dev                  # Backend + frontend dev servers
pnpm dev:backend          # Backend only
pnpm dev:frontend         # Frontend only
pnpm db:up                # Start local PostgreSQL 17
pnpm db:migrate           # Run TypeORM migrations
pnpm db:migrate:show      # Show migration status
pnpm db:seed:admin        # Explicitly seed an ADMIN user
pnpm typecheck            # Strict TypeScript checks
pnpm lint                 # ESLint checks
pnpm build                # Production builds
pnpm test:backend         # Backend Jest unit tests (20 suites, 89/89)
pnpm test:backend:e2e     # Live PG E2E tests (12 suites, 56/56, uses krikbuzz_live_test)
pnpm test:frontend        # Frontend Vitest + RTL tests (10 files, 48/48)
node --test scripts/load-test/ws-load-test.test.mjs  # Benchmark methodology tests (9/9)
```

### WebSocket Benchmark

```powershell
node scripts/load-test/ws-load-test.mjs `
  --api-url http://127.0.0.1:3000/api `
  --ws-url ws://127.0.0.1:3000/ws `
  --clients 50 `
  --min-balls 15 `
  --reconnect-count 10 `
  --reconnect-gap-balls 6 `
  --post-replay-balls 2
```

**Latest Verified Automated Baseline (local R1 final integrated testing, incl. unreleased Analytics & UI3.1–UI3.3):** **219/219 passing** (`89` backend unit, `56` backend PG E2E, `65` frontend, `9` benchmark methodology; `0` Gemini quota consumed). *(Deployed `5ba2e2e` baseline was `161/161`.)*

**Production Benchmark Snapshot (commit `5ba2e2e`, `50` clients × `15` live balls + `10` reconnects):**
- Connections: `50/50` (`0` failed, `0` unexpected closes) — **PASS**
- Live integrity (`seq 5179–5193`): `750/750` (`0` missing, `0` duplicate, `0` out-of-order) — **PASS**
- Reconnect replay (`5194–5199` + 2 live to `5201`): `80/80` (`0` missing/dup/OOO, avg `1710ms`, max `1767ms`) — **PASS**
- Simulator persisted intervals: `min 2499ms / avg 2500ms / max 2501ms` (`0` > `3000ms`) — **PASS**
- Raw `createdAt`→client latency: `avg 1579ms / p95 1916ms / max 2343ms` (clock offset est. `1227–1519ms`, uncertainty `292ms`, baseline unverified; conditional max latency estimate **`824–1116ms`**; maximum inter-client fan-out spread **`438ms`** — **not** end-to-end latency) — **INCONCLUSIVE**

*Note:* Earlier manual production checks (pre-`5ba2e2e`) verified predictions/leaderboard settlement (`6–10` pick → `9` runs → `10` pts, rank `1`), cross-session fan chat & HTTP `422` moderation, Ask the Match grounding (`142/4`, `17.2` ov, `8.19` RR; unsupported bowling speed; prompt injection), and physical offline/reconnect recovery (`3029 → 3056`, Cycle `13→14`). Full breakdown and exact `M1`–`M7` / `G1`–`G2` / Bonus statuses in [docs/TESTING.md](docs/TESTING.md).

## Deployment Overview

- **Frontend:** Vercel Free Tier (`frontend/vercel.json` SPA rewrite; `frontend/public/_redirects` preserved for Render Static Site compatibility).
- **Backend + WebSocket:** Render Free Tier (`pnpm install --frozen-lockfile && pnpm build:backend`, start `pnpm --filter backend start:prod`, health check `/api/health`).
- **Database:** Neon Free Tier PostgreSQL 17 with strict TLS (`rejectUnauthorized: true`).
- **AI:** Google Gemini Free Tier (`gemini-3.5-flash-lite`).
- **CI:** GitHub Actions (`.github/workflows/ci.yml`) running install, `typecheck`, `lint`, `build`, sequential unit/frontend tests, migrations, and isolated PG E2E tests.

## Known Limitations

- Render Free Tier sleeps when idle (30–60s cold starts, dropped WebSockets; continuous 24/7 ticking is **not** guaranteed).
- Remote HTTP `Date` headers and PostgreSQL `now()` may originate from different clocks, so absolute `≤ 1000ms` production end-to-end latency is honestly reported as **`INCONCLUSIVE`**.
- Earlier benchmarks observed transient external TCP connection timeouts (e.g., `1/50` handshake failure prior to `5ba2e2e`, and transient `github.com:443` push timeout).
- Deployment-time sequence-gap warnings were observed in production logs; temporary instance overlap during rolling deploys is a **hypothesis**, not a confirmed root cause.
- Free-tier Gemini quota prevents one independent LLM request per ball; commentary is batched and falls back to deterministic `TEMPLATE` lines (not LLM-generated).
- Single-instance in-memory WebSocket registry, metadata cache, chat/Q&A rate limiters, and Q&A cache (see [docs/ENGINEERING.md](docs/ENGINEERING.md) for proposed 100k-fan architecture).
- Four unresolved advisories under `pnpm audit --prod` (`1 high` `frontend>zod <4.6.6`, `3 moderate` `typeorm>glob/minimatch`) and Vite `vendor-antd` chunk advisory (`573.12 kB` raw / `185.03 kB` gzip).
- Remote status of the latest GitHub Actions run is not independently verified from this workspace.

## Documentation Index

- [Architecture Overview](docs/ARCHITECTURE.md) — module boundaries, diagrams, replay handoff, offline reliability, telemetry.
- [API Reference](docs/API.md) — complete REST and WebSocket contracts with examples.
- [Database Reference](docs/DATABASE.md) — ER diagram, tables, constraints, `EXPLAIN ANALYZE` plans, pool tuning, migrations.
- [Testing & Verification](docs/TESTING.md) — 161-test baseline, assignment acceptance matrix, `5ba2e2e` production benchmark, Gemini tests.
- [Engineering Decisions](docs/ENGINEERING.md) — ADRs, P12.5.3 optimizations, telemetry samples, 100k-fan scalability analysis.
- [Deployment Guide](docs/DEPLOYMENT.md) — Vercel/Render/Neon setup, full env reference, troubleshooting.

## License

No `LICENSE` file is currently present in this repository. All rights remain reserved by the project author unless a license is explicitly added. All simulated squads use fictional player rosters with no copyrighted broadcast assets.
