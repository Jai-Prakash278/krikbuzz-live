# Krikbuzz Live

**Your Match. Your Predictions. Your Game.**

A real-time, mobile-first cricket match centre with AI-powered commentary, grounded Q&A, over-based predictions, and live fan chat — built as a zero-cost, open-source modular monolith.

> **Current Phase:** **P1 — Project Foundation and Architecture Setup**  
> Implemented: pnpm workspace, NestJS backend foundation (`GET /api/health`, Swagger, Helmet, CORS, Throttler, global validation/exception filter, TypeORM + migrations setup), PostgreSQL 17 Docker Compose, React + Vite + Tailwind + Ant Design landing page, and tests.  
> Planned: Authentication (P2), Match Simulator & WebSockets (P3), Predictions/Leaderboard/Chat (P4), Gemini AI Integration (P5).

## Repository Structure

```text
krikbuzz-live/
├── backend/
│   ├── src/
│   │   ├── common/          # Global exception filter & logging interceptor
│   │   ├── config/          # App/DB config & fail-fast env validation
│   │   ├── database/        # TypeORM DataSource & migrations/
│   │   ├── modules/
│   │   │   └── health/      # GET /api/health module
│   │   ├── app.module.ts
│   │   ├── app.setup.ts
│   │   └── main.ts
│   ├── test/                # Integration/contract tests
│   └── .env.example
├── frontend/
│   ├── src/
│   │   ├── components/      # ErrorBoundary, LoadingState, ErrorState
│   │   ├── contexts/
│   │   ├── features/        # health query hook
│   │   ├── hooks/
│   │   ├── pages/           # LandingPage
│   │   ├── services/        # env, Axios client, healthService
│   │   └── types/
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
   cp backend/.env.example backend/.env
   cp frontend/.env.example frontend/.env
   ```
   *(On Windows PowerShell, use `Copy-Item` instead of `cp`.)*

3. Start local PostgreSQL 17 (requires Docker Desktop running):
   ```bash
   pnpm db:up
   ```
   This starts `krikbuzz-live-postgres` on `127.0.0.1:5433` with:
   - Development DB: `krikbuzz_live`
   - Isolated test DB: `krikbuzz_live_test`
   - User: `krikbuzz_user`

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
| `pnpm test:backend:e2e` | Run backend integration/contract tests |
| `pnpm test:frontend` | Run frontend Vitest tests |
| `pnpm db:up` | Start local PostgreSQL container |
| `pnpm db:down` | Stop local PostgreSQL container |
| `pnpm db:status` | Check local PostgreSQL container status |
| `pnpm db:logs` | Follow local PostgreSQL container logs |
| `pnpm db:migrate` | Run pending TypeORM migrations |
| `pnpm db:migrate:revert` | Revert the latest TypeORM migration |
| `pnpm db:migrate:show` | Show migration status |

## Local URLs

- Frontend: http://localhost:5173
- Backend API: http://localhost:3000/api
- Health Check: http://localhost:3000/api/health → `{"status":"ok"}`
- Swagger Docs: http://localhost:3000/api/docs

## Documentation

- [Architecture Overview](docs/ARCHITECTURE.md)
- [API Contract](docs/API.md)
