# Krikbuzz Live — Engineering Decisions & Scalability Analysis

This document records architectural decisions, performance optimizations, production telemetry samples, dependency advisories, and future scalability design as of commit **`5ba2e2ec6d5ea4caab6cde0bbb1deab15caaf959`**.

---

## 1. Key Engineering Decisions (ADRs)

### Monorepo (`pnpm` workspace) & NestJS Modular Monolith
- Single `pnpm` workspace with independently buildable `backend/` (NestJS 11, 11 cohesive modules + `@Global() TelemetryModule`) and `frontend/` (React 19 + Vite).
- Rejected microservices, Redis, and BullMQ to stay strictly within zero-cost single-node MVP constraints.

### PostgreSQL 17 with Migrations & Shared Row Locking
- Schema managed exclusively via 5 TypeORM migrations (`synchronize: false`); domain invariants enforced via `UNIQUE`, `CHECK`, and `FOREIGN KEY` constraints.
- `DeliveryProcessorService` and `PredictionsService` share the exact same `SELECT matches FOR UPDATE` lock, preventing duplicate `seq`, lost score updates, and prediction-vs-first-ball races.
- `matches.last_seq` increases monotonically across match cycle rollovers so `?since=<lastSeq>` never collides.

### Native WebSocket (`ws`) & Bounded Gap Recovery
- Attached native RFC 6455 `ws` directly to NestJS's HTTP server at `/ws?matchId=<id>&since=<seq>` (no Socket.IO, single port).
- Race-safe handoff registers `REPLAYING` buffering *before* reading DB high-water mark `H`, then drains ascendingly before transitioning to `LIVE`.
- **P12.2 hardening (`7b212ca`):** `BallEventBusService` previously buffered ahead-of-order events indefinitely (a lost DB `COMMIT` ack permanently deadlocked live ball broadcasts). Added a `1500ms` gap-flush timeout, `50`-event buffer cap, and `OnModuleDestroy` timer cleanup so downstream WS clients close with `1013` and replay the missing delivery directly from PostgreSQL.
- **P12.5.3 upgrade hardening (`5ba2e2e`):** Added `socket.destroyed` check after async DB lookup, post-await `maxConnections` re-check, and safe `errName`/`errCode` logging on upgrade failures.

### Frontend Offline, Stale-Stream & Replay Reliability (`a7c63c0`)
- Added `navigator.onLine` + `window` `offline`/`online` listeners, `10s` ball-stream stale detection (non-ball events do **not** reset the stale timer), duplicate-socket guards, disabled offline submissions, and `hasGap` parity across `AppHeader` and `LiveScoreboard`.
- Fixed `REFRESH_SUMMARY` in `matchStateReducer.ts`: previously it jumped `lastSeq` straight to REST `latestSeq` and wiped `cycleBalls` during reconnect, dropping replayed balls. Now ordered WebSocket replay advances state cleanly, `Live` stays deferred until catch-up completes, and `postSyncTick` runs non-ball refreshes once React commits the replayed cycle.

### Asynchronous & Quota-Aware AI (`gemini-3.5-flash-lite`)
- Simulator cadence (`2500ms`) produces `24` balls/min (`1,440`/hr, `34,560`/day). Free-tier published limits referenced during P6.1 (`15 RPM` / `250,000 TPM` / `500 RPD`) cannot sustain one LLM call per ball.
- All outbound Gemini calls pass through `AiQuotaService` (`ai_quota_usage`, `America/Los_Angeles` daily reset, `450`/day total, `12`/min total with `2` reserved for interactive chat/Q&A, `60s` cooldown on `429`).
- `CommentaryWorkerService` batches up to `12` recent balls per call, pauses when zero WS viewers are connected, expires stale backlog beyond `120s`, and keeps immediate deterministic `TEMPLATE` commentary (**not** LLM-generated).
- Grounded `Ask the Match` computes SQL facts (`MatchStatsService`), blocks unsupported/prompt-injection inputs before calling Gemini, validates numbers and `X/Y` score pairs, falls back to `DATABASE` templates, and caches up to `200` snapshot entries.
- Optional `match-analytics` *(P13.2–P13.7.1 local, not yet deployed)* adds `INNINGS_SUMMARY` (`30/day`) and `PLAYER_ANALYSIS` (`15/day`) inside the shared `450/day` quota (`AI_DAILY_COMMENTARY_BUDGET=180`, `AI_DAILY_CHAT_MODERATION_BUDGET=110`, `AI_DAILY_MATCH_QA_BUDGET=90`, `AI_DAILY_RETRY_RESERVE=25`) and background minute tier (`12 - 2 = 10 RPM`), preserving the 2 mandatory interactive slots for chat moderation and Match Q&A. Both analytics rate limiters (`3/60s/user`, `MAX_TRACKED_USERS=2000`) **never evict active restriction records** under saturation — expired entries are pruned first, and new untracked callers receive HTTP `503 Service Unavailable` with `Retry-After` if all slots are active (single-instance limitation). Player analysis adds no new DB table, reuses `MatchMetadataCacheService`, captures immutable single-statement MVCC snapshots (`asOfSeq = max seq` in the returned cycle/innings rows) without match row locks, coalesces concurrent identical requests (`max 4` new in-flight), caches stable results (`200` entries, `5 min` TTL, transient errors uncached), and falls back to `DATABASE` prose on any failure or heuristic validation rejection. Worm Chart (`GET /api/matches/:id/worm`) adds zero AI calls, zero DB writes, zero new tables/indexes/WS events, and reads innings metadata + ball points inside a single read-only `REPEATABLE READ` transaction (`IDX_balls_over_lookup` + `MatchMetadataCacheService`). On the frontend *(P13.5–P13.7.1 local)*, the lazy-loaded `Analytics` tab adds zero chart dependencies and zero extra WebSocket connections, buffers live deliveries during REST snapshot load (`MAX_WORM_BUFFER = 60`, with `LOAD_ERROR` cleanup), rejects stale responses or AI downgrades, clears transient `"queued"` feedback on WS `AI GENERATED` upgrade, and bounds async summary recovery polling to `6 × 5s = 30s` with a manual `Refresh status` control.

### Security & `localStorage` JWT Trade-Off
- HS256 JWTs stored in `localStorage` to persist reloads without cookie/CSRF/refresh endpoints.
- Mitigated by zero `dangerouslySetInnerHTML`, plain-text rendering of user/AI text, DB-backed user/role lookup on every authenticated request, strict `CORS_ORIGINS`, Helmet headers, and open-redirect sanitization. *Future improvement:* `HttpOnly`, `Secure`, `SameSite=Lax` cookies with short-lived access tokens + refresh/revocation.

---

## 2. Performance Optimizations & Instrumentation (`bb1ee93`, `5ba2e2e`)

1. **Bounded Immutable Metadata Cache (`MatchMetadataCacheService`):**
   - Caches immutable `teamA`, `teamB`, `squadA`, `squadB`, and pre-indexed `playerById` only (never live scores, wickets, innings, prediction windows, or `lastSeq`).
   - Concurrent cold loads coalesce via `inFlight` `Map` with `.finally()` cleanup; failed or incomplete loads (`< 2` players/team) are never cached.
   - Verified against `(teamAId, teamBId)` mismatch; FIFO eviction at capacity **`32`**.
   - **Impact:** Normal delivery SQL statements inside tx reduced **`11 → 7`** (`-36%`); over-completion SQL statements reduced **`15 → 11`** (`-27%`).
2. **Composite-Index Ball Queries (`delivery-processor.service.ts`):**
   - Reused existing `IDX_balls_over_lookup` via `(match_id, cycle_number, innings_number[, over_number])` instead of unindexed `innings_id` (**zero DB migrations**).
   - Local `EXPLAIN (ANALYZE, BUFFERS)` on **`7,736`** persisted balls (`32` cycles):
     - Over delivery count: `1.040ms → 0.078ms` (`303 → 4` buffers)
     - Bowler legal balls: `0.826ms → 0.077ms` (`306 → 13` buffers)
3. **PostgreSQL Pool Tuning (`database.config.ts`, `app.module.ts`):**
   - Conservative Neon-compatible defaults: `DB_POOL_MAX=15`, `DB_CONNECTION_TIMEOUT_MS=8000`, `DB_IDLE_TIMEOUT_MS=30000`, TCP `keepAlive: true` (`10000ms`), preserving `ssl: { rejectUnauthorized: true }`.
4. **Structured Performance Diagnostics (`PerfDiagnosticsService`):**
   - Monotonic `performance.now()` timings (`tickMs`, `lockMs`, `txMs`, `ballInsertMs`, `settlementMs`, `commitToBroadcastMs`, `serializeMs`, `broadcastLoopMs`, `upgradeValidateMs`, `dbCheckMs`, `replayQueryMs`, `handoffMs`) and `monitorEventLoopDelay({ resolution: 20 })`.
   - Sampled/threshold-based (`PERF_SLOW_THRESHOLD_MS=250`, `PERF_SAMPLE_EVERY=25`), zero extra DB queries, zero secret logging.
5. **Corrected Benchmark Methodology (`scripts/load-test/ws-load-test.mjs`):**
   - 7-stage benchmark synchronizing all clients *before* capturing live boundaries, separating initial handshake replay from live latency, estimating HTTP `Date` clock-offset bounds conservatively, reporting three-way `PASS`/`FAIL`/`INCONCLUSIVE` latency verdicts, and formatting `AggregateError`/HTTP/close failures clearly.

### Observed Production Telemetry Samples (`5ba2e2e`)

*Note: These are individual observed log samples, **not** production averages.*

- **Warm-cache normal delivery sample:** `tickMs: 34.18ms`, `txMs: 33.93ms`, `ballInsertMs: 3.08ms`, `commitToBroadcastMs: 0.25ms`, `dbQueryCount: 7`, `eventLoopP99Ms: 21.17ms`.
- **Warm-cache slow tick sample:** `tickMs: 422.57ms` (illustrates occasional free-tier host/DB tail latency).
- **Cold-cache startup tick sample:** `tickMs: 686.97ms` (initial metadata load + first post-boot work).

---

## 3. Observed Deployment-Time Limitation

Sequence-gap warnings were observed in production logs around deployment windows. Temporary overlap between old and new backend instances during rolling deployments is a **hypothesis**, not a confirmed root cause. Because `BallEventBusService` flushes gaps after `1500ms` and clients replay from PostgreSQL, no persistent data loss occurs; future multi-instance deployments require leader election and shared pub/sub.

---

## 4. Unresolved Dependency & Bundle Advisories

Verified via `pnpm audit --prod`:
- **`frontend>zod@3.25.76` (`GHSA-mrhx-c7xc-m3w5`, High):** Memory exhaustion on oversized constrained collections (`<4.6.6`). Forms validate only flat scalar strings; Zod v4 migration deferred.
- **`backend>typeorm>glob@10.5.0` / `minimatch` (`GHSA-g3hv-75wg-m249`, `GHSA-3g3m-2fjr-6pw4`, `GHSA-c859-jr93-m5j4`, Moderate):** DoS/traversal issues in globbing; no user input reaches `glob`/`minimatch`.
- **Frontend chunk advisory:** Vite `vendor-antd` chunk is `573.12 kB` raw (`185.03 kB` gzip).

---

## 5. What Breaks First at 100,000 Fans? *(Proposed Future Architecture — Not Implemented)*

*(Analytical estimate — the system has been load-tested up to **50** clients, not 100,000.)*

1. **Hard connection cap:** `WS_MAX_CONNECTIONS` defaults to `200` (connections 201+ are rejected cleanly).
2. **Single-instance fan-out, CPU, memory & bandwidth:** At `~550 bytes` JSON per ball every `2.5s`, `100,000` fans require `55 MB` per ball ≈ **`22 MB/s` (`~176 Mbps`)** sustained egress before TLS, TCP, replay, chat, or commentary overhead — far beyond a single free-tier container.
3. **Database connection & replay storms:** Simultaneous reconnects requesting range scans overwhelm direct PostgreSQL connections and read IOPS.
4. **In-memory single-instance state:** `BallEventBusService`, `MatchMetadataCacheService`, `ChatRateLimitService`, `MatchQaRateLimitService`, `MatchQaCache`, and `SimulatorSchedulerService` cannot coordinate across replicas.
5. **AI provider quota & capacity:** 100k fans chatting and asking questions instantaneously exhausts free-tier `RPM`/`RPD` limits.
6. **Observability:** Production scale requires centralized metrics/tracing (Prometheus/OpenTelemetry) beyond sampled console logs.

```mermaid
flowchart LR
  Fans["100k Fans"] --> LB["Load Balancer / Edge TLS"]
  LB --> WS1["Stateless WS/API Node 1"]
  LB --> WS2["Stateless WS/API Node 2..N"]
  SimWorker["Simulator Worker (Leader Election)"] --> DBW[("PostgreSQL Primary (PgBouncer)")]
  SimWorker --> Outbox["Transactional Outbox"]
  Outbox --> Redis[("Redis Pub/Sub + Shared Rate Limits + Cache")]
  Redis --> WS1
  Redis --> WS2
  WS1 --> DBR[("PostgreSQL Read Replicas")]
  Outbox --> Queue["Durable Job Queue (AI Commentary)"]
  Queue --> Gemini["Paid/Enterprise AI Tier"]
```

Key prerequisites for horizontal scaling:
- **Redis Pub/Sub** (or equivalent distributed event broker) for cross-node WebSocket fan-out.
- **Distributed leader election** (e.g., PostgreSQL advisory lock) ensuring a single simulator writer.
- **Transactional outbox / durable event publication** for crash-safe delivery across restarts.
- **Shared rate limiting and caching** in Redis.
- **PgBouncer + read replicas**, cached leaderboard snapshots, and cycle-based partitioning/archival.
- **Tiered AI capacity + queue** with strict fallbacks.
- **Centralized observability** (latency histograms, active sockets, gap rates, DB pool saturation, AI quota burn rate).
