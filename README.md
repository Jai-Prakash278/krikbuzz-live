# Krikbuzz Live

A real-time cricket match centre with persistent match simulation, native WebSocket broadcasting, over-based predictions, AI-moderated fan chat, and grounded AI features.

> **Status:** All mandatory backend and frontend features (Phases P1–P10) are implemented and verified locally. Public deployment is pending Phase P12.

## Project Overview

Krikbuzz Live is a full-stack modular monolith built as a zero-cost, open-source engineering assessment project. It provides an always-live **simulated** T20 cricket match (public ID `demo`) so evaluators and users can experience continuous ball-by-ball updates without relying on paid or rate-limited third-party cricket data APIs.

It does **not** stream real-world professional cricket fixtures; teams (`India` and `Australia`) use fictional 11-player squads and server-side probabilistic delivery generation persisted in PostgreSQL.

Users can:
- Browse live matches, scoreboards, scorecards, and ball-by-ball commentary without logging in.
- Register and authenticate (`FAN` role by default) using Bearer JWTs.
- Predict runs per upcoming over (`0-5`, `6-10`, `11+`), automatically settled on over completion, and compete on a live cycle leaderboard.
- Post in match-scoped fan chat moderated by Google Gemini (with a strict 5 attempts / 10s / user rate limit).
- Ask grounded questions about live match statistics via `POST /api/matches/:id/ask` (backed by PostgreSQL aggregates and optional Gemini phrasing).
- Trigger additional simulated deliveries from `/admin` when authenticated as an `ADMIN`.

## Live Demo

Public deployment is pending **Phase P12**:
- **Frontend URL:** *(Pending Phase P12 deployment)*
- **Backend API URL:** *(Pending Phase P12 deployment)*
- **Swagger Documentation:** *(Pending Phase P12 deployment — locally `http://localhost:3000/api/docs`)*

## Application Screenshots

Captured from the compiled production build running locally (`c68fd67`, Phase P9 browser verification; Phase P10 subsequently improved secondary metadata contrast and mobile `Recent Balls` auto-scroll):

![Krikbuzz Live home page on desktop](docs/assets/home-desktop.png)

![Krikbuzz Live desktop match centre with scoreboard, recent balls, commentary, predictions, and leaderboard](docs/assets/match-desktop.png)

![Krikbuzz Live desktop scorecard showing batting and bowling statistics derived from complete cycle deliveries](docs/assets/scorecard-desktop.png)

| Mobile Match Centre (`390×844`) | Mobile Login (`390×844`) |
| --- | --- |
| ![Krikbuzz Live mobile match centre](docs/assets/match-mobile.png) | ![Krikbuzz Live mobile login page](docs/assets/login-mobile.png) |

## Core Features

- **Authentication & RBAC:** Public signup creates `FAN` users only; bcrypt password hashing (cost 12, 72-byte UTF-8 max); HS256 JWT verified against live database user and role on every request.
- **Persistent Cricket Simulator:** Automatic T20 simulator (`2500ms` default interval) using PostgreSQL `FOR UPDATE` row locking, continuous integer sequence numbers that never reset across match cycles, and legal-ball over arithmetic.
- **Native WebSocket Realtime & Replay:** RFC 6455 native `ws` server mounted at `/ws?matchId=<id>&since=<seq>` with race-safe `REPLAYING` → `LIVE` handoff, ordered missed-ball recovery, heartbeats, and slow-consumer backpressure handling.
- **Predictions & Live Leaderboard:** Immutable one-pick-per-user-per-over predictions locked on the first delivery (including wides/no-balls), automatic transactional settlement (`10` exact / `3` adjacent / `0` miss), and SQL-aggregated cycle leaderboards.
- **AI-Moderated Fan Chat:** Gemini classifies untrusted user messages before persistence; abusive messages return HTTP `422` and are never persisted or broadcast. Fail-closed (`503`) if moderation is unavailable.
- **Batched AI Commentary & Fallback:** Asynchronous PostgreSQL-backed worker batches up to 12 recent deliveries per Gemini call (pausing when zero WebSocket viewers are connected). Every delivery immediately receives deterministic `TEMPLATE` commentary labeled separately from `AI Commentary`. *`TEMPLATE` fallback is deterministic, not LLM-generated.*
- **Grounded Ask the Match:** Computes authoritative statistics in PostgreSQL, blocks unsupported/prompt-injection inputs before calling Gemini, validates AI numbers and score pairs, falls back to verified `DATABASE` answers on errors, and caches per immutable snapshot (`matchId`, `cycleNumber`, `asOfSeq`).
- **Responsive Accessible UI:** Dark-first React interface verified across 6 viewports (`320px`–`1440px`) with zero horizontal overflow and zero `axe-core` violations on tested home, desktop match, and mobile match views.
- **Admin Controls:** Protected `/admin` console wired to `POST /api/matches/:id/simulate`.

## Technology Stack

Verified installed versions from the workspace `node_modules` and configuration:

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
| Icons | Lucide React | `0.511.0` | UI iconography |
| HTTP Client | Axios | `1.23.0` | Configured API client and error normalization |
| Backend | NestJS | `11.2.15` | Modular monolith API and DI container |
| Runtime | Node.js | `24.13.1` (LTS) | Server runtime (`engines >= 24`) |
| Database | PostgreSQL | `17` (Docker Alpine) | Relational persistence and locking |
| ORM | TypeORM | `0.3.31` | Entities, query builder, and migrations |
| Realtime | Native `ws` | `8.23.4` | RFC 6455 WebSocket server (`/ws`) |
| Security | bcrypt / JWT (`@nestjs/jwt`) | `6.0.0` / `^11.0.0` | Password hashing and HS256 tokens |
| AI SDK | `@google/genai` | `3.12.0` | Google Gemini API client |
| AI Model | `gemini-3.5-flash-lite` | configurable | Moderation, batched commentary, Q&A phrasing |
| Containers | Docker Compose | `postgres:17-alpine` | Local PostgreSQL dev and test databases |
| Workspace | pnpm | `10.30.1` | Monorepo package manager |
| Testing | Jest / Vitest / RTL | `29.7.0` / `3.2.7` / `16.3.3` | Unit, E2E, and component tests |
| CI | GitHub Actions | `ubuntu-latest` | Automated verification (`.github/workflows/ci.yml`) |

## High-Level Architecture

```mermaid
flowchart LR
  Browser["React + Vite Client"] -->|"HTTP REST (/api/*)"| API["NestJS Backend (0.0.0.0:3000)"]
  Browser -->|"Native WS (/ws?matchId=&since=)"| WS["RealtimeGatewayService"]
  API --- WS
  API -->|"TypeORM + FOR UPDATE locks"| PG["PostgreSQL 17"]
  API -.->|"Async / quota-guarded SDK"| Gemini["Gemini API (free tier)"]
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for sequence diagrams, module boundaries, replay handoff, and failure handling.

## Repository Structure

```text
krikbuzz-live/
├── .github/workflows/     # Free GitHub Actions CI pipeline
├── backend/
│   ├── src/
│   │   ├── common/        # Global exception filter and request logger
│   │   ├── config/        # Typed configs and fail-fast env validation
│   │   ├── database/      # DataSource, 5 migrations, idempotent admin seed
│   │   └── modules/       # ai, auth, chat, commentary, health, match-qa, matches, predictions, realtime, simulator, users
│   ├── test/              # 9 live PostgreSQL E2E suites
│   └── .env.example
├── frontend/
│   ├── public/            # SPA _redirects rewrite for static hosting
│   ├── src/
│   │   ├── components/    # Header, layout, ErrorBoundary, RequireAdmin, badges
│   │   ├── contexts/      # AuthContext (JWT verification via /api/auth/me)
│   │   ├── features/      # matches, commentary, scorecard, predictions, leaderboard, chat, match-qa
│   │   ├── hooks/         # useMatchSocket, useMediaQuery
│   │   ├── lib/           # Dark theme tokens, API error normalizer, Zod resolver
│   │   ├── pages/         # HomePage, MatchCentrePage, LoginPage, SignupPage, AdminPage, NotFoundPage
│   │   ├── services/      # Axios client, typed REST services, WS URL/backoff helpers
│   │   ├── types/         # Strict TypeScript domain and WS event contracts
│   │   └── utils/         # Legal-ball cricket math, scorecard derivation, redirect guard
│   └── .env.example
├── docs/                  # Architecture, API, Database, Testing, Engineering, Deployment, assets
├── scripts/
│   ├── load-test/         # 50-client native WebSocket load and reconnect tester
│   └── postgres/          # Local test database initialization script
├── docker-compose.yml
├── pnpm-workspace.yaml
└── package.json
```

## Prerequisites

- **Node.js** `>= 24.0.0` (verified on `24.13.1`)
- **pnpm** `>= 10.0.0` (verified on `10.30.1`)
- **Docker** and **Docker Compose** (for local PostgreSQL 17 on `127.0.0.1:5433`)
- **Git**
- **Google Gemini API Key** *(optional)* — obtainable from Google AI Studio free tier.

Without `GEMINI_API_KEY`, the backend starts normally: scoreboard, simulator, WebSocket replay, predictions, leaderboard, and deterministic `TEMPLATE` commentary / `DATABASE` Q&A answers all function. **Chat moderation remains fail-closed** and returns HTTP `503` (messages are never silently approved).

## Quick Start

1. **Clone and install dependencies:**
   ```bash
   git clone <repository-url>
   cd krikbuzz-live
   pnpm install
   ```

2. **Create environment files from examples:**
   - **Windows PowerShell:**
     ```powershell
     Copy-Item backend/.env.example backend/.env
     Copy-Item frontend/.env.example frontend/.env
     ```
   - **macOS / Linux:**
     ```bash
     cp backend/.env.example backend/.env
     cp frontend/.env.example frontend/.env
     ```

3. **Generate and set `JWT_SECRET` (minimum 32 bytes) in `backend/.env`:**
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

5. **Start backend and frontend together:**
   ```bash
   pnpm dev
   ```

6. **Open the application:**
   - Frontend: `http://localhost:5173`
   - Live Demo Match: `http://localhost:5173/match/demo`
   - Backend API: `http://localhost:3000/api`
   - Swagger UI: `http://localhost:3000/api/docs`
   - WebSocket Endpoint: `ws://localhost:3000/ws?matchId=demo&since=0`

7. **Verify the health endpoint:**
   ```bash
   curl http://localhost:3000/api/health
   # Expected: {"status":"ok"}
   ```

## Administrator Setup

Public registration (`POST /api/auth/signup`) **always** assigns the `FAN` role and rejects any client-supplied `role` field. Administrator accounts are created strictly through an explicit, idempotent CLI command (never on server startup).

Set `ADMIN_NAME`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD` temporarily in your shell or `backend/.env` (minimum 8 characters, max 72 UTF-8 bytes), then run:

```bash
pnpm db:seed:admin
```

Re-running is safe: it does not duplicate admins, does not overwrite an existing admin's password, and does not promote an existing `FAN` account. Log in at `/login` and visit `/admin` to trigger additional simulated deliveries via `POST /api/matches/:id/simulate`.

## Essential Environment Variables

| File | Variable | Purpose | Local Example |
| --- | --- | --- | --- |
| `backend/.env` | `DATABASE_URL` | Primary PostgreSQL URL | `postgresql://krikbuzz_user:krikbuzz_dev_password@localhost:5433/krikbuzz_live` |
| `backend/.env` | `DATABASE_URL_TEST` | Isolated test PostgreSQL URL | `postgresql://krikbuzz_user:krikbuzz_dev_password@localhost:5433/krikbuzz_live_test` |
| `backend/.env` | `JWT_SECRET` | HS256 signing secret (≥ 32 bytes) | *(generated locally)* |
| `backend/.env` | `CORS_ORIGINS` | Allowed browser origins | `http://localhost:5173` |
| `backend/.env` | `GEMINI_API_KEY` | Server-side Gemini key *(optional)* | *(empty if disabled)* |
| `backend/.env` | `GEMINI_MODEL` | Gemini model ID | `gemini-3.5-flash-lite` |
| `frontend/.env` | `VITE_API_BASE_URL` | Public backend REST base URL | `http://localhost:3000/api` |
| `frontend/.env` | `VITE_WS_URL` | Public native WebSocket URL | `ws://localhost:3000/ws` |

See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for the complete reference including simulator, WebSocket, throttling, and AI quota budgets.

## Testing

```bash
pnpm typecheck          # Strict TypeScript checks (backend & frontend)
pnpm lint               # ESLint checks (backend & frontend)
pnpm build              # Production builds (backend & frontend)
pnpm test:backend       # Backend Jest unit tests
pnpm test:backend:e2e   # Backend live PostgreSQL E2E tests (uses krikbuzz_live_test)
pnpm test:frontend      # Frontend Vitest + React Testing Library tests
node scripts/load-test/ws-load-test.mjs --clients 50 --min-balls 10 --reconnect-count 10
```

Latest verified baseline (Phase P10, commit `526aa95`): **130/130 automated tests passing** (`65` backend unit across 15 suites, `39` backend PostgreSQL E2E across 9 suites, `26` frontend across 7 files).

## Engineering Highlights

- Single canonical `DeliveryProcessorService` using PostgreSQL `FOR UPDATE` row locking across automatic simulation, admin simulation, and prediction locking.
- Strictly increasing integer `seq` values that never reset across match cycles, enabling race-safe reconnect replay (`REPLAYING` buffer → high-water mark `H` → `LIVE`).
- Post-commit event publication through `BallEventBusService` — failed transactions never broadcast.
- External Gemini calls run outside database locks and pass through a persistent PostgreSQL quota manager (`ai_quota_usage`, `America/Los_Angeles` daily reset, interactive minute reserve).
- Cycle-scoped frontend initialization (`?cycleNumber=<n>`) prevents downloading unbounded historical match cycles on page load while keeping full `?since=<seq>` replay intact.
- Single mounted React panel instances across responsive layouts with zero `axe-core` violations on tested home, desktop match, and mobile match views.

## Known Limitations

- Free-tier Gemini limits prevent one independent LLM request per ball; commentary is batched and falls back to deterministic `TEMPLATE` lines (not LLM-generated).
- WebSocket room registry, chat/Q&A rate limiters, and Q&A cache are single-instance in-memory structures.
- JWT is stored in `localStorage` to persist reloads without cookie/refresh endpoints (mitigated by strict plain-text rendering and zero `dangerouslySetInnerHTML`).
- Free hosting sleep may suspend continuous simulation and drop WebSocket connections (mitigated by reconnect replay).
- Four transitive/scalar dependency advisories remain under `pnpm audit --prod`.
- GitHub Actions CI is configured but has not yet executed remotely.

See [docs/ENGINEERING.md](docs/ENGINEERING.md) for trade-offs and a 100,000-fan scalability analysis.

## Documentation Index

- [Architecture Overview](docs/ARCHITECTURE.md) — module boundaries, sequence diagrams, replay handoff, and failure handling.
- [API Reference](docs/API.md) — complete REST and WebSocket contracts with examples.
- [Database Reference](docs/DATABASE.md) — ER diagram, tables, constraints, indexes, transactions, and migrations.
- [Testing & Verification](docs/TESTING.md) — acceptance matrix, browser tests, `axe-core`, load tests, and AI verification.
- [Engineering Decisions](docs/ENGINEERING.md) — architectural rationale, trade-offs, and 100,000-fan scalability analysis.
- [Deployment Guide](docs/DEPLOYMENT.md) — complete env reference, Render + Neon deployment steps, and troubleshooting.

## License and Attribution

No `LICENSE` file is currently present in this repository. All rights remain reserved by the project author unless a license is explicitly added. All simulated team names are generic public cricket nations paired with fictional squad rosters; no third-party trademarks or copyrighted sports broadcast assets are used.
