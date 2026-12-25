# Krikbuzz Live

**Your Match. Your Predictions. Your Game.**

A real-time, mobile-first cricket match centre with AI-powered commentary, grounded Q&A, over-based predictions, and live fan chat — built as a zero-cost, open-source modular monolith.

> **Current Phase:** **P8 — Complete Responsive Frontend Match Centre**  
> Implemented: pnpm workspace, PostgreSQL 17 Docker Compose, NestJS backend (health, auth/RBAC/admin seed, match engine, persistent ball history, 2.5s simulator for `demo`, native `ws` WebSocket server at `/ws` with race-safe replay, over predictions/settlement/leaderboard, reusable `@google/genai` AI module + shared PostgreSQL quota manager, moderation service, persistent fan chat with 5/10s/user limit, batched AI ball commentary worker + deterministic `TEMPLATE` fallback + `GET /commentary` recovery, grounded `POST /ask` Q&A with 3/60s/user limit & snapshot cache), complete dark-first responsive React match centre frontend (`/`, `/match/:id`, `/login`, `/signup`, `/admin`, `*`), 50-client load-test script, and **127 automated tests**.  
> Planned: Final testing & security audit (P9), deployment to Render + Neon, and optional AI innings summaries.

## Repository Structure

```text
krikbuzz-live/
├── backend/
│   ├── src/
│   │   ├── common/          # Global exception filter & logging interceptor
│   │   ├── config/          # App/Auth/DB config & fail-fast env validation
│   │   ├── database/
│   │   │   ├── migrations/  # TypeORM migrations (CreateUsersTable)
│   │   │   ├── seeds/       # Idempotent admin seed CLI
│   │   │   └── data-source.ts
│   │   ├── modules/
│   │   │   ├── ai/          # Reusable @google/genai provider, quota manager & moderation
│   │   │   ├── auth/        # Signup, login, /me, JWT strategy, guards, decorators
│   │   │   ├── chat/        # Fan chat, rolling rate limiter, cursor history
│   │   │   ├── commentary/  # Deterministic templates, batched AI worker, GET /commentary
│   │   │   ├── health/      # GET /api/health module
│   │   │   ├── match-qa/    # Grounded match stats, intents, cache & POST /ask
│   │   │   ├── matches/     # Entities, demo init, event bus, GET /matches & /balls
│   │   │   ├── predictions/ # Over predictions, eligibility, settlement, leaderboard
│   │   │   ├── realtime/    # Native ws /ws server, replay handoff, heartbeat
│   │   │   ├── simulator/   # Pure cricket engine, tx processor, 2.5s scheduler, POST /simulate
│   │   │   └── users/       # User entity, UserRole enum, UsersService, SafeUserDto
│   │   ├── app.module.ts
│   │   ├── app.setup.ts
│   │   └── main.ts
│   ├── test/                # Live PostgreSQL E2E & contract tests
│   └── .env.example
├── frontend/
│   ├── public/
│   │   └── _redirects       # SPA fallback rewrite for static hosting (Render)
│   ├── src/
│   │   ├── components/      # AppHeader, AppLayout, ErrorBoundary, RequireAdmin, OutcomePill
│   │   ├── contexts/        # AuthContext (JWT session verification via /api/auth/me)
│   │   ├── features/        # matches (reducer/scoreboard), commentary, scorecard, predictions, leaderboard, chat, match-qa
│   │   ├── hooks/           # useMatchSocket (native WS, reconnect, cursor safety)
│   │   ├── lib/             # Dark broadcast theme, normalized API errors, Zod resolver
│   │   ├── pages/           # HomePage, MatchCentrePage, LoginPage, SignupPage, AdminPage, NotFoundPage
│   │   ├── services/        # apiClient, auth, matches, predictions, chat, qa, websocketClient
│   │   ├── types/           # Strict TS domain & WS event contracts
│   │   └── utils/           # Legal-ball cricket math, scorecard derivation, open-redirect guard
│   └── .env.example
├── docs/
│   ├── ARCHITECTURE.md
│   └── API.md
├── scripts/
│   ├── load-test/
│   └── postgres/            # Local test database init script
├── docker-compose.yml
├── pnpm-workspace.yaml
└── package.json
```

## Prerequisites

- **Node.js** 24 LTS
- **pnpm** 10+
- **Docker Desktop** (for local PostgreSQL 17 on port `5433`)
- **Git**

## Setup

1. Install workspace dependencies:
   ```bash
   pnpm install
   ```

2. Create local environment files from examples (real `.env` files are Git-ignored):
   ```bash
   Copy-Item backend/.env.example backend/.env
   Copy-Item frontend/.env.example frontend/.env
   ```

3. Generate a strong `JWT_SECRET` (≥ 32 bytes) and set it in `backend/.env`:
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```

4. Start local PostgreSQL 17 and apply migrations:
   ```bash
   pnpm db:up
   pnpm db:migrate
   ```
   To apply migrations to the isolated test database (`krikbuzz_live_test`):
   ```powershell
   $env:NODE_ENV="test"; pnpm db:migrate; Remove-Item Env:NODE_ENV
   ```

5. *(Optional)* Seed an admin account explicitly (never runs automatically on startup):
   Set `ADMIN_NAME`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD` in your environment or `backend/.env`, then run:
   ```bash
   pnpm db:seed:admin
   ```
   Running repeatedly is safe/idempotent: existing `ADMIN` passwords are never overwritten, and existing `FAN` accounts are never silently promoted.

## Commands

| Command | Description |
| --- | --- |
| `pnpm dev` | Start backend (`:3000`) and frontend (`:5173`) together |
| `pnpm dev:backend` | Start NestJS backend in watch mode |
| `pnpm dev:frontend` | Start Vite frontend dev server |
| `pnpm build` | Build both backend and frontend |
| `pnpm build:backend` | Build backend only |
| `pnpm build:frontend` | Build frontend only |
| `pnpm lint` | Run ESLint in both workspaces |
| `pnpm typecheck` | Run TypeScript type checks in both workspaces |
| `pnpm test` | Run unit tests in both workspaces |
| `pnpm test:backend` | Run backend Jest unit tests |
| `pnpm test:backend:e2e` | Run backend live PostgreSQL E2E tests (`--runInBand`, `krikbuzz_live_test`) |
| `pnpm test:frontend` | Run frontend Vitest tests |
| `pnpm db:up` | Start local PostgreSQL container |
| `pnpm db:down` | Stop local PostgreSQL container |
| `pnpm db:status` | Check local PostgreSQL container status |
| `pnpm db:logs` | Follow local PostgreSQL container logs |
| `pnpm db:migrate` | Run pending TypeORM migrations |
| `pnpm db:migrate:revert` | Revert the latest TypeORM migration |
| `pnpm db:migrate:show` | Show migration status |
| `pnpm db:seed:admin` | Explicitly seed an `ADMIN` account (idempotent) |
| `node scripts/load-test/ws-load-test.mjs` | Run 50-client native WebSocket load & reconnect recovery test |

## Local URLs

- Frontend: http://localhost:5173
- Backend API: http://localhost:3000/api
- Health Check: http://localhost:3000/api/health → `{"status":"ok"}`
- WebSocket Endpoint: `ws://localhost:3000/ws?matchId=demo&since=0`
- Swagger Docs: http://localhost:3000/api/docs (includes Bearer auth scheme)

## Documentation

- [Architecture Overview](docs/ARCHITECTURE.md)
- [API Contract](docs/API.md)
