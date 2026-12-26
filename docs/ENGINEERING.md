# Krikbuzz Live — Engineering Decisions & Scalability Analysis

This document records the architectural rationale, trade-offs, and scalability limits of Krikbuzz Live as of **Phase P10 (`526aa95`)**.

---

## 1. Key Engineering Decisions (ADRs)

### Monorepo (`pnpm` workspace)
- **Context:** Strict one-day deadline, single developer, tightly coupled REST + WebSocket contracts.
- **Decision:** Keep `backend/`, `frontend/`, `docs/`, and `scripts/` in one `pnpm` workspace with independent builds.
- **Trade-off:** Simpler contract verification and CI, though hosting platforms require per-package build/publish settings.

### NestJS Modular Monolith
- **Decision:** Organize 11 cohesive domain modules inside one NestJS 11 process using dependency injection.
- **Alternative rejected:** Microservices, Redis, and BullMQ add operational cost and failure modes unnecessary for a zero-cost single-node MVP.

### PostgreSQL 17 with TypeORM Migrations
- **Decision:** Enforce domain invariants in the database (`UNIQUE`, `CHECK`, `FOREIGN KEY`, `FOR UPDATE` row locks) with `synchronize: false`.
- **Trade-off:** Slightly more setup (5 migrations) in exchange for strict scoring, sequence, prediction, and quota integrity.

### Native WebSocket (`ws`) over Socket.IO
- **Context:** Assignment mandates exact path `/ws?matchId=<id>&since=<seq>` and standard WebSocket client compatibility.
- **Decision:** Attach native RFC 6455 `ws` directly to NestJS's HTTP server on the same port.
- **Trade-off:** We explicitly implemented rooms, heartbeats, backpressure, and `REPLAYING` → `LIVE` handoff instead of relying on Socket.IO abstractions.

### Persistent Monotonic Sequence Numbers
- **Decision:** `matches.last_seq` increases monotonically forever and never resets on match cycle rollover.
- **Benefit:** Reconnecting clients never suffer sequence collisions across cycles when sending `?since=<lastSeq>`.

### Transactional Delivery Processing & Prediction Settlement
- **Decision:** `DeliveryProcessorService.processNextDelivery()` and `PredictionsService.submitPrediction()` acquire the exact same `SELECT matches FOR UPDATE` lock. Over settlement runs inside the delivery transaction using set-based SQL `UPDATE`s.
- **Benefit:** Eliminates duplicate `seq`, lost score updates, and prediction-vs-first-ball race conditions.

### Post-Commit Event Publication
- **Decision:** `BallEventBusService` publishes `BallCommittedEvent` only after PostgreSQL commits.
- **Known crash window:** If the Node process crashes between `COMMIT` and in-memory `ws` broadcast, connected clients recover the missed delivery from PostgreSQL on reconnect via `since=<lastSeq>`. A transactional outbox would be required for guaranteed multi-consumer delivery without client reconnects.

### Asynchronous & Quota-Aware AI (`gemini-3.5-flash-lite`)
- **Context:** Simulator cadence (`2500ms`) generates `24` balls/min (`1,440`/hr, `34,560`/day). During P6.1, published free-tier limits for `gemini-3.5-flash-lite` were reported as **`15 RPM` / `250,000 TPM` / `500 RPD`** (point-in-time published reference, not a permanent provider guarantee). One independent AI request per ball is unsustainable on this budget.
- **Decision:** External Gemini calls never run inside `DeliveryProcessorService` or DB locks. All outbound attempts (including retries via `RETRY_RESERVE`) pass through `AiQuotaService` (`ai_quota_usage` table, `America/Los_Angeles` daily reset):
  - Application budgets: `450`/day total, `12`/min total (`2` reserved for interactive chat/Q&A), `225` commentary, `110` chat moderation, `90` Q&A, `25` retry reserve, `60s` cooldown on `429`.
  - Commentary batches up to `12` recent balls per call, pauses when zero WS viewers are connected, and expires stale backlog beyond `120s`.
  - Every delivery immediately persists deterministic `TEMPLATE` commentary. **`TEMPLATE` commentary is not LLM-generated and does not satisfy a strict per-ball LLM commentary requirement under free-tier limits.**
- **Limitation:** Local quota tracking cannot observe other apps sharing the same Google AI Studio project.

### Grounded Ask the Match Q&A
- **Decision:** Compute facts strictly in PostgreSQL (`MatchStatsService`), classify intent deterministically, refuse unsupported/prompt-injection prompts before calling Gemini (`supported: false`), optionally phrase via Gemini, validate allowed numbers and `X/Y` score pairs, fall back to verified `DATABASE` text on any error/mismatch, and cache per `(matchId, cycleNumber, asOfSeq, normalizedQuestion)` (max `200` entries).
- **Limitation:** Numeric/pair checks cannot mathematically eliminate every subtle hallucination (e.g., attributing an allowed integer to the wrong player in free-form prose). Constrained factual templates remain the authoritative fallback.

### Frontend State & Lifecycle
- **Decision:** Single `liveMatchReducer` owns scoreboard, active-cycle balls, prediction window, and leaderboard; cycle-scoped initial fetch (`?cycleNumber=<n>`) avoids unbounded multi-cycle payloads; `useMediaQuery` mounts exactly one instance of each feature panel across desktop and mobile layouts.
- **Trade-off:** Switching across the `1024px` breakpoint unmounts/remounts sidebar panels (`PredictionPanel`, `FanChatPanel`), resetting unsent local draft text if a user resizes across that threshold.

### Security & `localStorage` JWT Trade-Off
- **Decision:** Persist HS256 JWTs in `localStorage` to survive browser reloads without adding cookie/CSRF/refresh-token endpoints.
- **Mitigation:** Zero `dangerouslySetInnerHTML`, strict plain-text rendering for all user/AI strings, DB-backed user/role checks on every request, strict `CORS_ORIGINS`, Helmet headers, and open-redirect sanitization.
- **Future improvement:** Move to `HttpOnly`, `Secure`, `SameSite=Lax` cookies with short-lived access tokens + server-side refresh/revocation.

---

## 2. Unresolved Dependency Findings

Verified via `pnpm audit --prod --audit-level=moderate` (installed versions listed):
- **`zod@3.25.76` (`GHSA-mrhx-c7xc-m3w5`, High):** Memory exhaustion on oversized constrained collections. Our forms validate only flat scalar strings; upgrading to Zod `>= 4.6.6` is a major breaking change deferred past this deadline.
- **`typeorm > glob@10.5.0` / `minimatch` (`GHSA-g3hv-75wg-m249`, `GHSA-3g3m-2fjr-6pw4`, `GHSA-c859-jr93-m5j4`, Moderate):** DoS/traversal issues in globbing; no user-supplied input reaches `glob` or `minimatch`.

---

## 3. What Breaks First at 100,000 Fans?

*(Analytical estimate — the system has been load-tested up to **50** clients, not 100,000.)*

1. **Explicit connection cap (first wall):** `WS_MAX_CONNECTIONS` currently defaults to **`200`**. Connections 201+ are rejected cleanly before hardware exhaustion.
2. **Outbound network bandwidth (illustrative calculation):** Assuming an average flat `ball` JSON payload of **~550 bytes** (uncompressed) every **2.5 seconds**:
   - `100,000 × 550 bytes = 55 MB` per ball ≈ **`22 MB/s` (`~176 Mbps`)** sustained egress — excluding TLS framing, TCP overhead, reconnect replays, chat, commentary, and leaderboard broadcasts.
3. **Single-process memory & event loop:** Holding 100k open sockets + buffers exceeds a single small container (typically `512 MB` RAM on free tiers) and saturates Node's single JS thread on JSON/socket syscalls.
4. **Replay storms after deploy/outage:** If 100k clients reconnect simultaneously requesting `GET /balls` or DB range scans, PostgreSQL connection limits and read IOPS saturate immediately.
5. **Single-instance in-memory state:** `ChatRateLimitService`, `MatchQaRateLimitService`, `MatchQaCache`, `BallEventBusService`, and `SimulatorSchedulerService` cannot coordinate across multiple backend replicas.
6. **Leaderboard query pressure:** Repeated `GROUP BY` over growing `predictions` rows requires cached snapshots under heavy read load.
7. **Gemini quota:** 100k concurrent fans chatting and asking Q&A instantly exhausts free-tier `RPM`/`RPD` limits; moderation must fail closed or degrade via queuing/paid tiers.

### Proposed Scalable Architecture *(Not Implemented)*

```mermaid
flowchart LR
  Fans["100k Fans"] --> LB["Load Balancer / Edge TLS"]
  LB --> WS1["Stateless WS/API Node 1..N"]
  LB --> WS2["Stateless WS/API Node N"]
  SimWorker["Dedicated Simulator Worker (Leader Lock)"] --> DBW[("PostgreSQL Primary (PgBouncer)")]
  SimWorker --> Outbox["Transactional Outbox / Event Bus"]
  Outbox --> Redis[("Redis Pub/Sub + Rate Limits + Q&A Cache")]
  Redis --> WS1
  Redis --> WS2
  WS1 --> DBR[("PostgreSQL Read Replicas")]
  Outbox --> Queue["Durable Job Queue (AI Commentary)"]
  Queue --> Gemini["Paid/Enterprise AI Tier"]
```

Required prerequisites before horizontal scaling is safe:
- Shared Redis Pub/Sub for WebSocket room fan-out and distributed rate limits/cache.
- Distributed leader election (e.g., PostgreSQL advisory lock) for the single simulator scheduler and commentary worker.
- Transactional outbox for crash-safe event delivery.
- Connection pooling (PgBouncer), read replicas for replay/stats, cached leaderboard snapshots, and cycle-based table partitioning/archival.
- Monitoring/alerting (latency, socket count, replay errors, quota burn rate).
