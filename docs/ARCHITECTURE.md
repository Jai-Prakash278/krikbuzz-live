# Krikbuzz Live — Architecture Overview

> **Status:** Phases P1–P8 (Foundation, Auth/RBAC, Match Engine & Simulator, Native WebSocket Broadcasting & Ordered Replay, Over Predictions / Settlement / Live Leaderboard, Persistent Fan Chat + Gemini AI Moderation, Shared AI Quota Manager / Batched AI Commentary / Grounded Ask the Match Q&A, and **Complete Responsive Frontend Match Centre**) are implemented. Final testing/security audit, deployment, and optional innings summaries remain.

## 1. Architectural Style: Modular Monolith

Krikbuzz Live follows a **modular monolith** architecture inside a single pnpm workspace containing two independently buildable applications:

- **`backend/`** — NestJS REST API (and future native `ws` WebSocket gateway) backed by PostgreSQL via TypeORM.
- **`frontend/`** — React + Vite single-page application styled with Tailwind CSS and Ant Design.

This architecture satisfies a strict one-day build deadline and zero-cost budget while keeping clear domain module boundaries under `backend/src/modules/` and `frontend/src/features/`. Redis, BullMQ, and microservices are intentionally excluded.

```mermaid
flowchart LR
  User["Browser / Mobile Client"] -->|HTTP REST| FE["React + Vite Frontend (Render Static)"]
  FE -->|GET/POST /api/*| BE["NestJS Backend (Render Web Service)"]
  FE -.->|Planned: WS /ws?matchId=&since=| WS["Native ws Gateway (in Backend)"]
  BE -->|TypeORM| DB["PostgreSQL 17 (Docker local / Neon prod)"]
  BE -.->|Planned: Async SDK calls| AI["Google Gemini Free Tier (@google/genai)"]
```

## 2. Responsibilities

### Frontend (`frontend/`) — *Complete Match Centre Implemented (Phase P8)*
- Dark-first modern sports broadcast theme (`#0B1120` bg, `#151E2E` cards, `#1E293B` elevated, `#22C55E` live accent, `#A78BFA` AI accent, `#EF4444` wickets, `#F59E0B` extras) synced between CSS variables and Ant Design dark algorithm tokens.
- Route-level lazy loading (`/` HomePage, `/match/:id` MatchCentrePage, `/login`, `/signup`, `/admin` protected via `RequireAdmin`, `*` NotFoundPage) plus `public/_redirects` for static SPA hosting.
- **AuthContext:** Verifies stored JWT via `GET /api/auth/me`, clears invalid sessions on `401`, validates redirect destinations against open redirects, never sends `confirmPassword` or role on signup. Documented XSS caveat for `localStorage`: all user/AI strings render strictly as plain text (never `dangerouslySetInnerHTML`).
- **Centralized Live Match State (`matchStateReducer.ts`):** Race-safe REST-to-WebSocket initialization (recovers tail balls if snapshot advances mid-fetch), duplicate suppression, stale REST snapshot guard, innings transition summary, clean cycle rollover isolation, in-place `commentary` updates (no duplicates, never downgrades `AI` → `TEMPLATE`, never advances `lastSeq`), and bounded DOM rendering.
- **Reconnect Recovery:** Replays missed balls via `/ws?matchId=<id>&since=<lastSeq>`, refreshes prediction window, leaderboard, latest chat messages (merged by `id`), and bounded commentary updates starting before the oldest displayed delivery via `GET /api/matches/:id/commentary`.
- **Accessibility & Responsive UX:** Skip link, semantic landmarks/tables, `aria-live="polite"` for wickets & connection status only, keyboard-navigable tabs (horizontal scrollable tab bar on mobile `< lg`, 2-column dashboard on desktop `lg+`), non-color indicators, and `prefers-reduced-motion` support.

### Backend (`backend/`) — *Foundation Implemented*
- Global API prefix `/api` and interactive Swagger docs at `/api/docs`.
- Fail-fast environment validation (`src/config/env.validation.ts`).
- Security middleware: Helmet headers, environment-based CORS allowlist, configurable request rate limiting (`@nestjs/throttler`).
- Global `ValidationPipe` (`whitelist`, `forbidNonWhitelisted`, `transform`).
- Global `AllExceptionsFilter` returning consistent JSON error bodies without leaking stack traces or internal details in production.
- Structured HTTP request logging interceptor and graceful shutdown hooks.
- TypeORM PostgreSQL integration with `synchronize: false` and migration-based schema management (`src/database/data-source.ts`).
- Implemented endpoints: `GET /api/health`, `POST /api/auth/signup`, `POST /api/auth/login`, supporting `GET /api/auth/me`, `GET /api/matches`, supporting `GET /api/matches/:id`, `GET /api/matches/:id/balls?since=<seq>`, and ADMIN-only `POST /api/matches/:id/simulate`.
- Cricket Match Engine & Simulator (Phase P3 — *Implemented*):
  - Relational PostgreSQL schema (`teams`, `players`, `matches`, `innings`, `balls`) managed via TypeORM migrations with check constraints, unique `(match_id, seq)` and `(match_id, cycle_number, innings_number)`, and over-level lookup index (`IDX_balls_over_lookup`).
  - Overs are stored exclusively as integer `legal_balls` and formatted on output (e.g., `"9.4"`); `seq` values are strictly increasing JSON integers and **never reset** across match cycles.
  - Pure, stateless cricket engine (`backend/src/modules/simulator/engine/`) supporting `DOT`, `SINGLE`, `DOUBLE`, `TRIPLE`, `FOUR`, `SIX`, `WICKET`, `WIDE`, `NO_BALL`, strike rotation, bowler rotation (no consecutive overs, max 4 overs/bowler), free-hit preservation on wides, and safe CRR/RRR calculations.
  - **Simplified simulator rules:** no leg-byes/byes, no run-outs/stumpings on free hits or wides, no super overs on ties, no DRS/powerplay restrictions, fixed fictional 11-player India & Australia squads, and weighted random delivery generation.
  - Canonical transactional processor (`DeliveryProcessorService.processNextDelivery`) acquires a `FOR UPDATE` pessimistic lock on `matches`, persists the ball, updates innings/match totals, handles innings/cycle transitions, commits, and **only after commit** publishes a typed `BallCommittedEvent` through `BallEventBusService`.
  - **Post-commit ordering contract:** `BallEventBusService` tracks `lastPublishedSeq` per `matchId` and buffers ahead-of-order commits until gaps close, guaranteeing ascending `seq` delivery to future P4 WebSocket and P7 Gemini subscribers.
  - **Automatic single-instance scheduler:** `SimulatorSchedulerService` waits for idempotent advisory-locked demo initialization (`DemoMatchInitializerService`), ticks every `SIMULATOR_INTERVAL_MS` (default `2500ms` to provide margin under the 3s delivery cadence), prevents overlapping executions, handles transient DB failures safely, and stops cleanly on shutdown.
- Native WebSocket Realtime Layer (Phase P4 — *Implemented*):
  - Native `ws` server attached to the existing NestJS HTTP server at exact path `/ws` (no `/api` prefix, same port, WSS via platform TLS termination).
  - **Race-safe replay-to-live handoff:** (1) register connection in `REPLAYING` state and begin buffering incoming committed events; (2) capture PostgreSQL high-water mark `H`; (3) stream `(since, H]` in bounded batches (`WS_REPLAY_BATCH_SIZE`, default `200`); (4) drain buffered events in ascending `seq` order, recovering any gaps from PostgreSQL and ignoring duplicates `<= lastSentSeq`; (5) transition atomically to `LIVE`.
  - **Live broadcast efficiency:** serializes each committed ball once and sends to all `LIVE` connections in that match's room without per-client DB queries.
  - **Heartbeat & backpressure:** periodic ping/pong (`WS_HEARTBEAT_INTERVAL_MS`, default `30000ms`), terminates stale sockets, enforces `WS_MAX_CONNECTIONS`, `WS_MAX_PAYLOAD_BYTES`, and `WS_MAX_BUFFERED_BYTES` (closes slow consumers cleanly with `1013`).
  - **Future event extensibility:** `broadcastMatchEvent()` supports `prediction_settled`, `leaderboard`, `chat`, `commentary`, and `innings_summary` without advancing ball `lastSentSeq`.
  - **Frontend infrastructure:** `websocketClient.ts` + `useMatchSocket.ts` manage native WebSocket lifecycle, strict JSON validation, duplicate suppression, gap detection, bounded exponential backoff with jitter, StrictMode/unmount cleanup, and stale-callback rejection via generation tokens.
  - **Multi-instance scaling (Future):** Current implementation runs single-instance in-memory rooms and event bus. Horizontal scaling across replicas will require Redis Pub/Sub plus distributed scheduler leader election.
- Over Predictions, Settlement & Leaderboard (Phase P5 — *Implemented*):
  - `predictions` table with `UNIQUE (user_id, match_id, cycle_number, innings_number, over_number)`, check constraints enforcing valid T20 bounds (`0..19`) and strict `PENDING`/`SETTLED`/`CANCELLED` column consistency, plus indexes for settlement, user history, and leaderboard aggregation.
  - Zero-based `overNumber` in backend APIs (frontend displays `over + 1`). Predictions are immutable; new match cycles allow new predictions and start with empty leaderboards.
  - **Shared lock ordering:** `PredictionsService.submitPrediction` and `DeliveryProcessorService.processNextDelivery` both lock the `matches` row with `FOR UPDATE`, eliminating prediction-vs-first-ball race conditions.
  - **Transactional settlement:** `PredictionSettlementService` runs inside `DeliveryProcessorService`'s existing `EntityManager` transaction using set-based SQL `UPDATE`s (≤ 3 updates per completed over, zero N+1). Completed overs settle exact=`10`, adjacent=`3`, non-adjacent=`0` including extras; incomplete/unplayed overs cancel cleanly when an innings finishes early.
  - **Real-time updates:** `prediction_window` and non-blocking version-guarded `leaderboard` events emit via `broadcastMatchEvent()` strictly after commit and never advance the ball `seq` cursor. Clients refresh authoritative REST state on reconnect.
- Reusable AI Provider & Moderated Fan Chat (Phase P6 — *Implemented*):
  - `ai` module wraps the official `@google/genai` SDK (`GeminiProvider`) with `AbortController` timeout cancellation, bounded concurrency, minimal single retry for transient 5xx/network failures only (never retries auth/quota/timeout), and strict structured JSON validation (`parseModerationResponse`, fail-closed on malformed/contradictory output).
  - Prompt-injection defense: version-controlled `MODERATION_SYSTEM_INSTRUCTION` is kept strictly separate from untrusted `{ message }` user content. Zero PII/keys sent to Gemini.
  - `chat` module stores only `APPROVED` messages in `chat_messages` (scoped to continuous public match room with `cycle_number` context and composite cursor index `(match_id, created_at DESC, id DESC)`).
  - Rolling per-user rate limit (`ChatRateLimitService`: max 5 attempts per 10s per `userId` across all matches) runs **before** calling Gemini; Gemini moderation runs **outside** DB transactions and match-row locks so AI latency never blocks the cricket simulator or ball broadcasts.
  - **Single-instance limitation:** In-memory chat rate-limit state resets on process restart; horizontal deployments require shared storage (e.g. Redis).
  - **AI quota / outage policy:** Missing `GEMINI_API_KEY`, timeout, quota exhaustion, auth failure, or malformed output returns HTTP `503` for chat moderation (never silently approves messages), while commentary and Ask the Match degrade gracefully to deterministic `TEMPLATE` / `DATABASE` outputs and non-AI features continue serving normally.
- Shared AI Quota Manager, Batched Commentary & Grounded Match Q&A (Phase P7 — *Implemented*):
  - **Shared PostgreSQL Quota Manager (`AiQuotaService` + `ai_quota_usage`):** All outbound Gemini calls across `CHAT_MODERATION`, `BALL_COMMENTARY`, `MATCH_QA`, and retries (`RETRY_RESERVE`) reserve quota atomically before calling the provider — **outside** match-row locks and never holding DB locks during external I/O. Daily budgets persist across restarts and reset on `America/Los_Angeles` midnight (PST/PDT aware). Rolling 60s minute limits reserve interactive capacity (`2 req/min`) over background commentary. Provider `429` engages a bounded cooldown (`AI_QUOTA_COOLDOWN_MS`, default `60000ms`).
  - **Limitation:** Local PostgreSQL quota accounting cannot observe usage from other applications sharing the same Google Cloud / AI Studio project.
  - **Free-tier commentary trade-off:** At `2.5s` simulator cadence (~24 balls/min, ~34,560 balls/day), 1 independent Gemini call per ball exceeds published `gemini-3.5-flash-lite` free-tier limits (`15 RPM / 500 RPD`). `CommentaryWorkerService` therefore batches up to `AI_COMMENTARY_BATCH_SIZE` (`12`) recent balls per request, skips background AI calls when zero WebSocket viewers are connected, and expires stale backlog beyond `AI_COMMENTARY_MAX_PENDING_AGE_MS` (`120000ms`).
  - **Explicit fallback honesty:** Every committed ball immediately persists deterministic `TEMPLATE` commentary (`commentary_status = PENDING`). Fallback `TEMPLATE` commentary is **not** LLM-generated and does not satisfy a strict per-ball LLM commentary requirement when quota is unavailable.
  - **Grounded Ask the Match (`MatchQaService`):** Computes authoritative integer-arithmetic stats in PostgreSQL (`MatchStatsService`), rejects unsupported/prompt-injection intents before calling Gemini, validates AI answers against allowed fact numbers (rejecting hallucinations/HTML), caches answers per immutable `(matchId, cycleNumber, asOfSeq, normalizedQuestion)` snapshot (max 200 entries), and enforces `3 req / 60s / userId`.
  - **Single-instance scaling limitation:** Scheduler leadership is single-instance only. Multi-replica deployments must add distributed leader election (e.g. PostgreSQL session advisory lock) so only one replica emits scheduled deliveries.
  - **Future prediction boundary (P5):** Future prediction locking must acquire the same `matches` row lock (`FOR UPDATE`) used by `DeliveryProcessorService`. The first delivery of an over (including an illegal delivery) marks the start of that over (`over_number`, `delivery_in_over = 1`) and closes predictions for that over.
- Authentication & Authorization (Phase P2 — *Implemented*):
  - `users` module with UUID primary key, normalized unique email, `password_hash` (`select: false`), `user_role_enum` (`FAN`, `ADMIN`), timestamps, and explicit `toSafeUser()` serialization.
  - `auth` module using bcrypt (configurable rounds, default 12; rejects >72 UTF-8 byte inputs), HS256 JWT Bearer strategy with explicit algorithm verification and ≥32-byte `JWT_SECRET`, `JwtAuthGuard`, `RolesGuard`, `@Roles()`, `@CurrentUser()`, and `@Public()`.
  - Database-backed user lookup on every authenticated request ensures deleted users are rejected (`401`) and role changes take effect immediately.
  - Endpoint-specific rate limits: signup (5/min/IP) and login (10/min/IP); configurable `TRUST_PROXY` hop count (default `false` locally).
  - Explicit, idempotent admin seeding via `pnpm db:seed:admin` (never runs on startup, never promotes existing `FAN` accounts, never overwrites existing admin passwords).

## 3. PostgreSQL Persistence

- **Local development:** Docker Compose runs PostgreSQL 17 (`postgres:17-alpine`) bound to `127.0.0.1:5433` with persistent named volume `krikbuzz_postgres_data`, dedicated user `krikbuzz_user`, development DB `krikbuzz_live`, and isolated test DB `krikbuzz_live_test`.
- **Production (Planned):** Neon free-tier PostgreSQL configured via `DATABASE_URL` with SSL (`sslmode=require` or `DATABASE_SSL=true`).
- **Migrations:** All schema changes must go through TypeORM migrations under `backend/src/database/migrations/`. `synchronize` is disabled in all environments.
- **Test Isolation:** Automated tests use `DATABASE_URL_TEST` and must never modify development or production data.

## 4. Planned Real-Time & Domain Architecture

> Everything in this section is **planned** and NOT implemented in Phase P1.

### 4.1 Native WebSocket Communication (`ws`)
- A native `ws` server will attach to the same HTTP server started by NestJS at path `/ws`.
- Clients connect to `/ws?matchId=<id>&since=<seq>`.
- Keeps deployment simple on a single Render free-tier web service port.

### 4.2 Automatic Ball-by-Ball Match Simulator
- Triggered only by authenticated admins via `POST /api/matches/:id/simulate`.
- Generates realistic cricket deliveries sequentially inside PostgreSQL transactions.
- Assigns a strictly monotonically increasing integer `seq` per match and persists each ball before broadcasting `{ type: "ball", seq, ... }` to subscribed WebSocket clients.

### 4.3 Ordered Sequence-Based Replay Strategy
- Clients track the highest `seq` received.
- On reconnect, the client connects with `?matchId=<id>&since=<lastSeq>` (or calls `GET /api/matches/:id/balls?since=<lastSeq>`).
- The backend queries persisted balls where `seq > since ORDER BY seq ASC` and replays missed events in exact order before switching to live broadcasts, deduplicating by `seq` on the client.

### 4.4 Over-Based Predictions & Scoring
- Authenticated fans submit predictions via `POST /api/matches/:id/predictions` with `{ innings, over, bucket }`, where `bucket` is `"0-5"`, `"6-10"`, or `"11+"`.
- Backend enforces locking before the target over begins (rejected once the over starts/finishes) and enforces one prediction per user/match/innings/over via database unique constraint.
- When an over completes, the backend computes total runs in that over, scores matching predictions inside the transaction, and updates the live leaderboard served by `GET /api/matches/:id/leaderboard`.

### 4.5 Real-Time Fan Chat & Moderation
- Fans post messages via `POST /api/matches/:id/chat` with `{ text }`.
- Moderation combines fast deterministic checks with Gemini AI classification (when configured).
- Abusive messages are rejected with **HTTP 422 Unprocessable Entity** and never broadcast or persisted as approved chat messages.

### 4.6 Asynchronous Gemini AI Commentary & Grounded Q&A
- Uses the official `@google/genai` SDK on the Google Gemini free tier.
- `GEMINI_API_KEY` lives exclusively on the backend — never exposed to the frontend.
- Commentary generation runs asynchronously after ball persistence so live scoreboard updates and WebSocket broadcasts are never blocked by AI latency.
- Q&A (`POST /api/matches/:id/ask`) computes factual match statistics directly from PostgreSQL and passes them as grounded context to Gemini so answers stay accurate.

## 5. Planned Free-Tier Deployment & Constraints

| Component | Service | Notes |
| --- | --- | --- |
| Frontend | Render Static Site (free tier) | Built via `pnpm --filter frontend build`, serves `frontend/dist` with SPA rewrite. |
| Backend + WebSocket | Render Web Service (free tier) | Single Node 24 service serving `/api/*` and `/ws`. |
| Database | Neon PostgreSQL (free tier) | Connected via `DATABASE_URL` with SSL enabled. |
| AI | Google Gemini API (free tier) | Used asynchronously with graceful fallback. |

### Known Free-Tier Limitations
- **Cold starts / sleep:** Render free-tier web services spin down after inactivity; the first request after sleep may take 30–60 seconds and drop idle WebSocket connections. Sequence-based replay (`?since=<seq>`) mitigates missed balls on reconnect.
- **Neon compute suspend:** Idle Neon databases auto-suspend and briefly wake on the next connection; connection timeouts and retries are configured to absorb wake latency.
- **Gemini API quotas:** Free-tier requests per minute/day are limited. Commentary is processed asynchronously with error handling/fallback, and core scoring/simulation/predictions remain fully functional even if Gemini rate-limits or is unavailable.
