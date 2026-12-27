# Krikbuzz Live — Architecture Overview

This document describes the **implemented** architecture of Krikbuzz Live as of **commit `5ba2e2ec6d5ea4caab6cde0bbb1deab15caaf959`** (deployed on Vercel, Render, Neon PostgreSQL, and Google Gemini free tiers). Proposed future enhancements are explicitly labeled as **proposed**.

## 1. System Overview

Krikbuzz Live is a **single-instance modular monolith** inside a `pnpm` workspace with two independently buildable applications:
- **Frontend (`frontend/`)**: React 19 + Vite SPA hosted on Vercel Free Tier, communicating over HTTPS REST (`/api/*`) and native RFC 6455 WebSockets (`wss://.../ws`).
- **Backend (`backend/`)**: NestJS 11 HTTP server hosted on Render Free Tier, binding `0.0.0.0:$PORT` to serve both REST controllers and the attached `ws` WebSocket server on a single port.
- **Database**: PostgreSQL 17 (Docker Alpine locally; Neon Free Tier in production with `ssl: { rejectUnauthorized: true }`, conservative pool `DB_POOL_MAX=15`, TCP `keepAlive: true`, `synchronize: false`).
- **External AI**: Google Gemini API (`gemini-3.5-flash-lite`) via `@google/genai`, isolated behind `AiModule` and guarded by persistent PostgreSQL quota accounting.

```mermaid
flowchart LR
  Client["React + Vite SPA\n(Vercel Free Tier)"] -->|"REST /api/* (Bearer JWT)"| Nest["NestJS HTTP Server\n(Render Free Tier, 0.0.0.0:PORT)"]
  Client -->|"WSS /ws?matchId=&since="| WS["RealtimeGatewayService\n(Native ws)"]
  Nest --- WS
  Nest -->|"TypeORM + FOR UPDATE\n(Metadata Cache + Composite Indexes)"| DB[("PostgreSQL 17\n(Neon Free Tier)")]
  Nest -.->|"Sampled/Slow Logs"| Perf["PerfDiagnosticsService\n(Monotonic + Event Loop)"]
  Nest -.->|"Quota-guarded HTTPS"| Gemini["Google Gemini API\n(Free Tier)"]
  Worker["CommentaryWorkerService"] -.->|"Polls PENDING balls (if viewers > 0)"| DB
  Worker -.->|"Batched generation"| Gemini
  Worker -->|"Post-commit broadcast"| WS
  Sim["SimulatorSchedulerService (2500ms)"] -->|"Canonical tx"| Nest
```

---

## 2. Backend Module Boundaries

| Module (`backend/src/modules/`) | Responsibility | Key Dependencies |
| --- | --- | --- |
| `health` | Public `GET /api/health` liveness check (throttler skipped) | None |
| `users` | `User` entity, `UserRole` (`FAN`, `ADMIN`), normalized email lookup, `toSafeUser()` | TypeORM |
| `auth` | Signup, login, `/me`, bcrypt, HS256 JWT strategy, `JwtAuthGuard`, `RolesGuard`, decorators | `users`, `@nestjs/jwt`, `passport-jwt` |
| `matches` | `Team`, `Player`, `Match`, `Innings`, `Ball` entities; idempotent `DemoMatchInitializerService`; `BallEventBusService`; `GET /matches`, `/:id`, `/:id/balls` | TypeORM |
| `simulator` | Pure cricket scoring engine (`engine/`), outcome generator, bounded immutable `MatchMetadataCacheService`, transactional `DeliveryProcessorService`, `SimulatorSchedulerService`, admin `POST /simulate` | `matches`, `predictions`, `realtime` |
| `realtime` | Native `ws` server lifecycle, upgrade validation, abort/cap race guards, room registry, `REPLAYING` → `LIVE` state machine, ping/pong heartbeats, backpressure | `matches`, `config` |
| `telemetry` (`@Global()`) | `PerfDiagnosticsService` (`common/telemetry/`): monotonic `performance.now()` stage timings and `monitorEventLoopDelay`, sampled/threshold-based structured JSON logs | `config` |
| `predictions` | `Prediction` entity, authoritative over-window calculation, `FOR UPDATE` submission, transactional settlement, SQL leaderboard aggregation | `matches`, `users`, `realtime` |
| `ai` | `AiProvider` interface, `GeminiProvider` (timeout + retry + normalization), `AiQuotaService` (`ai_quota_usage`), `ModerationService` | TypeORM, `@google/genai` |
| `chat` | `ChatMessage` entity, `ChatRateLimitService` (`5 / 10s / user`), moderation integration, cursor-paginated history, post-commit WS broadcast | `matches`, `ai`, `realtime` |
| `commentary` | Deterministic `TEMPLATE` generator, prompt/validator, async `CommentaryWorkerService`, `GET /commentary` recovery | `matches`, `ai`, `realtime` |
| `match-qa` | `MatchStatsService` (SQL aggregates), intent classifier, `MatchQaRateLimitService` (`3 / 60s / user`), bounded snapshot cache, `POST /ask` | `matches`, `ai` |
| `match-analytics` *(P13.2–P13.4 local, not yet deployed)* | Shared innings stats aggregation, persistent `innings_summaries` with fenced async worker (G2), immutable player stats snapshots (`GET /players`, `GET /players/:playerId/stats`), cached & coalesced grounded player analysis (`POST /players/:playerId/analysis`), and read-only `REPEATABLE READ` Worm Chart progression (`GET /worm`) | `matches`, `simulator` (`MatchMetadataCacheService`), `ai`, `realtime` |

Global infrastructure (`backend/src/common/`, `backend/src/config/`, `app.setup.ts`) applies:
- Global prefix `/api`, Helmet headers, strict CORS allowlist (returns `false` cleanly without throwing 500), configurable `TRUST_PROXY`.
- Global `ValidationPipe` (`whitelist: true`, `forbidNonWhitelisted: true`, `transform: true`).
- Global `AllExceptionsFilter` (masks `500`/unhandled errors in production while preserving explicit safe `503` messages).
- Fail-fast `validateEnv()` at startup (JWT/DB required; Gemini optional so non-AI paths remain available).

---

## 3. Frontend Architecture

- **Routing (`App.tsx`)**: Lazy-loaded routes (`/`, `/match/:id`, `/login`, `/signup`, `/admin`, `*`) with `public/_redirects` for static SPA hosting.
- **Auth (`contexts/AuthContext.tsx`)**: Persists JWT in `localStorage`, verifies session via `GET /api/auth/me` on boot, clears invalid sessions on `401`, validates redirect destinations via `sanitizeRedirectPath`.
- **Single-Instance Responsive Layout (`pages/MatchCentrePage.tsx`)**: Uses `useMediaQuery('(min-width: 1024px)')` so **only one** instance of each panel (`CommentaryFeed`, `ScorecardPanel`, `PredictionPanel`, `LeaderboardPanel`, `FanChatPanel`, `AskMatchPanel`) mounts at any viewport width — avoiding duplicate DOM IDs, effects, and queries.
- **API & Query Layer (`services/`, `lib/apiError.ts`)**: Centralized Axios client (`10s` timeout), explicit per-request Bearer header attachment, normalized error shapes (`400`/`401`/`403`/`404`/`409`/`422`/`429`/`503`/network), TanStack Query for list/user-prediction mutations.
- **Live Match State (`features/matches/matchStateReducer.ts`)**: Single authoritative reducer holding `match`, `cycleBalls` (active cycle only), `firstInningsSummary`, `targetRuns`, `lastSeq`, `predictionWindow`, and `leaderboard`. Guards against stale REST snapshots, duplicates, old-cycle mixing, and commentary downgrades.
- **Cycle-Scoped Initialization**: Fetches `GET /api/matches/:id` first, then `GET /api/matches/:id/balls?since=0&cycleNumber=<currentCycle>`, avoiding downloading unbounded historical cycles on page load.
- **Lazy-Loaded Analytics Tab (`features/analytics/`, P13.5 local, not yet deployed)**: Mounted only when the `Analytics` tab is selected (single instance across desktop and mobile). Composes `WormChart` (custom accessible SVG, no extra chart library, buffered live WS ball reconciliation), `InningsSummaryPanel` (TanStack Query + live `innings_summary` WS merges that never downgrade `AI` to `TEMPLATE`), and `PlayerPerformancePanel` (searchable squad selector, backend-authoritative batting/bowling stats, explicit on-demand AI analysis with request-generation race guards and snapshot-staleness banner).

---

## 4. Authentication Flow

```mermaid
sequenceDiagram
  participant U as Browser
  participant AC as AuthController / Service
  participant DB as PostgreSQL (users)
  participant G as JwtAuthGuard / RolesGuard

  U->>AC: POST /api/auth/signup or /login
  AC->>AC: Normalize email (trim + lowercase)
  alt Signup
    AC->>AC: bcrypt.hash(password, BCRYPT_ROUNDS=12)
    AC->>DB: INSERT user (role='FAN', unique email)
  else Login
    AC->>DB: SELECT user + password_hash by email
    AC->>AC: bcrypt.compare(password, hash)
  end
  AC-->>U: { token (HS256: sub, role), user }

  U->>G: Request with Authorization: Bearer <token>
  G->>G: Verify HS256 signature & expiration
  G->>DB: Fetch current user by sub (exists? current role?)
  G-->>U: 401 if missing/deleted, 403 if wrong role, else allowed
```

---

## 5. Delivery Processing Flow

Both the automatic scheduler (`SimulatorSchedulerService`) and `ADMIN` manual simulation (`POST /api/matches/:id/simulate`) invoke `DeliveryProcessorService.processNextDelivery()`.

```mermaid
sequenceDiagram
  participant T as Scheduler / Admin POST
  participant DP as DeliveryProcessorService
  participant DB as PostgreSQL
  participant PS as PredictionSettlementService
  participant Bus as BallEventBusService
  participant WS as RealtimeGatewayService
  participant CW as CommentaryWorkerService

  T->>DP: processNextDelivery(matchId)
  DP->>DB: BEGIN + SELECT matches FOR UPDATE
  DP->>DP: Read immutable teams/squads from MatchMetadataCacheService (4 queries on cold miss, 0 on hit)
  DP->>DB: Load current innings + over count & bowler balls (IDX_balls_over_lookup)
  DP->>DP: Generate outcome (respecting freeHitPending)
  DP->>DP: Pure applyDelivery() + buildDeterministicCommentary()
  DP->>DP: Allocate seq = last_seq + 1 & INSERT ball (TEMPLATE / PENDING)
  DP->>DB: UPDATE innings state
  opt Over completed
    DP->>PS: settleCompletedOver(manager, ...) (set-based UPDATEs)
  end
  opt Innings completed
    DP->>PS: cancelPendingForCompletedInnings(manager, ...)
    DP->>DB: Create innings 2 OR mark match COMPLETED + winner/tie
  end
  DP->>DB: UPDATE matches (last_seq, status, cycle) + COMMIT
  DP->>Bus: publish(BallCommittedEvent) (ordered per matchId)
  Bus->>WS: Serialize once & broadcast type="ball" to LIVE room
  opt Window changed
    DP->>WS: broadcastMatchEvent(prediction_window)
  end
  opt Settled count > 0
    DP--)WS: Async version-guarded leaderboard broadcast
  end
  CW--)DB: Periodic poll for PENDING balls (outside match tx)
```

---

## 6. Cricket Match Lifecycle

```mermaid
stateDiagram-v2
  [*] --> CycleStart: Demo init or rollover
  CycleStart --> Innings1: Team A bats, Team B bowls (20 ov max)
  Innings1 --> Innings2: 120 legal balls OR 10 wickets (target = score + 1)
  Innings2 --> Completed: Target reached OR 120 legal balls OR 10 wickets
  Completed --> CycleStart: Next delivery increments current_cycle (last_seq preserved!)
```

- **Supported rules:** `DOT`, `SINGLE`, `DOUBLE`, `TRIPLE`, `FOUR`, `SIX`, `WICKET`, `WIDE` (+1 extra, illegal), `NO_BALL` (+1 extra, illegal, sets `freeHitPending`), strike rotation on odd batter runs and end of over, bowler rotation (no consecutive overs, max 4 overs / bowler), free hit blocks wickets and wides do not consume it, integer legal-ball overs (`"9.4"`), safe CRR/RRR (no `NaN`/`Infinity`).
- **Intentional simplifications:** No byes/leg-byes, no run-outs/stumpings on wides or free hits, no super overs on ties, no DRS/powerplay fielding restrictions, fixed fictional 11-player India & Australia squads, weighted random outcome probabilities (`DOT 30%`, `SINGLE 30%`, `DOUBLE 10%`, `TRIPLE 2%`, `FOUR 12%`, `SIX 6%`, `WICKET 5%`, `WIDE 3%`, `NO_BALL 2%`).
- **Continuous sequence:** `matches.last_seq` never resets across cycles; historical balls remain persisted.

---

## 7. WebSocket Architecture & Race-Safe Replay

Endpoint: `/ws?matchId=<id>&since=<seq>` (same HTTP port, no `/api` prefix, `wss://` behind TLS proxy).

```mermaid
sequenceDiagram
  participant C as Client
  participant WS as RealtimeGatewayService
  participant Bus as BallEventBusService
  participant DB as PostgreSQL

  C->>WS: HTTP Upgrade /ws?matchId=demo&since=S
  WS->>WS: Validate path, Origin, matchId, since format & <= latestSeq
  WS->>WS: Register connection in REPLAYING state (start buffering live events)
  WS->>DB: Read high-water mark H = matches.last_seq
  loop Batches of WS_REPLAY_BATCH_SIZE (200)
    WS->>DB: SELECT balls WHERE match_id='demo' AND seq > cursor AND seq <= H ORDER BY seq ASC
    WS-->>C: Send flat {"type":"ball","seq":...}
  end
  WS->>WS: Drain buffered events in ascending seq (skip <= lastSentSeq; recover gaps from DB)
  WS->>WS: Transition atomically to LIVE
  Bus->>WS: Subsequent committed ball (seq > lastSentSeq)
  WS-->>C: Broadcast serialized JSON once to all LIVE clients in room
```

- **Why no delivery is lost between REST and WS:** Initial REST fetches snapshot + current-cycle balls (plus any tail if `latestSeq > maxBallSeq`), then connects `/ws?since=<effectiveLastSeq>`. Because the server registers `REPLAYING` buffering *before* reading `H`, every ball committed during or after the REST/DB queries is delivered exactly once in ascending `seq` order.
- **Heartbeat & Backpressure:** Ping/pong every `WS_HEARTBEAT_INTERVAL_MS` (`30000ms`), terminates stale sockets, enforces `WS_MAX_CONNECTIONS` (`200`), `WS_MAX_PAYLOAD_BYTES` (`4096`), and `WS_MAX_BUFFERED_BYTES` (`1 MiB`, closes slow consumers with `1013`). Client-to-server commands are rejected (`1008`).
- **Non-ball events:** `prediction_window`, `leaderboard`, `chat`, and `commentary` emit via `broadcastMatchEvent()` and **never** advance `lastSentSeq`.

---

## 8. Prediction Architecture

```mermaid
flowchart TD
  Start["POST /api/matches/:id/predictions (FAN)"] --> Lock["BEGIN + SELECT matches FOR UPDATE"]
  Lock --> CycleCheck{"Optional cycleNumber matches current?"}
  CycleCheck -- No --> C409["HTTP 409 Conflict"]
  CycleCheck -- Yes --> Win["Compute eligible next unstarted over"]
  Win --> Valid{"Matches requested innings & over?\n(no delivery yet, incl. wides/no-balls)"}
  Valid -- No --> C409
  Valid -- Yes --> Insert["INSERT prediction (PENDING)\nUQ (user, match, cycle, innings, over)"]
  Insert -- Duplicate --> C409
  Insert -- OK --> Commit["COMMIT -> HTTP 201"]
  OverDone["Over completes in DeliveryProcessor tx"] --> Settle["Set-based UPDATEs:\nexact=10, adjacent=3, miss=0"]
  InnDone["Innings completes early"] --> Cancel["UPDATE remaining PENDING -> CANCELLED"]
```

Zero-based `over` numbering is used in APIs and PostgreSQL (`0..19`); the UI renders `over + 1`. Predictions are immutable (no edit/delete endpoints).

---

## 9. Fan Chat Architecture

1. Authenticated `FAN` or `ADMIN` posts `POST /api/matches/:id/chat` with `{ text }`.
2. DTO trims and enforces non-empty `<= 500` characters; rejects unexpected fields (`400`).
3. Match existence checked (`404`).
4. `ChatRateLimitService` enforces **5 attempts per rolling 10s per `userId`** across all matches **before** calling Gemini (`429` + `Retry-After`).
5. `ModerationService` passes untrusted message separately from `MODERATION_SYSTEM_INSTRUCTION` to Gemini via `AiQuotaService` (`CHAT_MODERATION`). No DB transaction/lock is held during the API call.
6. Abusive or safety-blocked responses → HTTP `422` (never persisted, never broadcast). Provider outage/timeout/quota/malformed output → HTTP `503` (fail-closed).
7. Approved messages persist in `chat_messages` (`moderation_status = 'APPROVED'`) and broadcast `type: "chat"` **after commit**.

---

## 10. AI Architecture & Asynchronous Commentary

```mermaid
flowchart LR
  Ball["Committed Ball\n(TEMPLATE / PENDING)"] --> DB[("PostgreSQL balls")]
  Worker["CommentaryWorkerService\n(poll=5000ms, max 1 in-flight)"] --> Check{"Viewers > 0 &\nbatch full or maxWait?"}
  Check -- No --> Skip["Keep TEMPLATE commentary"]
  Check -- Yes --> Expire["Mark >120s stale balls FALLBACK"]
  Expire --> Quota["AiQuotaService.tryReserve\n(atomic PG tx, no match lock)"]
  Quota -- Denied / Cooldown --> Fallback["Mark FALLBACK (TEMPLATE)"]
  Quota -- Allowed --> Gen["GeminiProvider (gemini-3.5-flash-lite)\nAbortController timeout, max 1 transient retry"]
  Gen --> Val["validateCommentaryBatchResponse\n(seq, length, HTML, score, outcome, invented details)"]
  Val -- Valid --> Save["UPDATE balls -> AI / GENERATED"]
  Save --> Emit["WS broadcast type='commentary'"]
  Val -- Invalid / Error --> Fallback
```

- **Quota protection:** All outbound Gemini attempts (including retries via `RETRY_RESERVE`) pass through `AiQuotaService` (`ai_quota_usage`, `America/Los_Angeles` daily reset). Minute slots reserve 2 req/min for interactive purposes (`CHAT_MODERATION`, `MATCH_QA`) ahead of `BALL_COMMENTARY`.
- **Match Q&A:** Reads authoritative PostgreSQL snapshot (`MatchStatsService`), classifies intent (`question-intent.ts`), returns HTTP `200` `supported: false` without calling Gemini for unsupported or prompt-injection prompts, optionally phrases with Gemini (`MATCH_QA`), validates allowed numbers and `X/Y` score pairs, falls back to verified `DATABASE` text, and caches per `(matchId, cycleNumber, asOfSeq, normalizedQuestion)` (max 200 entries).

---

## 11. Frontend Connection Reliability & Reconnect Recovery

`useMatchSocket` manages six explicit connection states: `connecting`, `connected` (`Live`), `reconnecting`, `stale`, `offline`, and `disconnected`. Both `AppHeader` and `LiveScoreboard` share `hasGap` so badges remain consistent.

1. **Offline detection:** Tracks initial `navigator.onLine` and `window` `offline`/`online` events. On `offline` (even while `WebSocket.readyState === OPEN`), closes the socket immediately, halts retry timers (preventing retry storms), preserves the last known scoreboard, switches the match pill to muted `Match: LIVE (last known)`, and disables prediction/chat/Q&A submissions. Manual `Retry` stays permitted because `navigator.onLine` is only a browser hint.
2. **Stale-stream detection:** On `LIVE` matches, if no valid accepted `ball` arrives within `VITE_WS_STALE_TIMEOUT_MS` (`10000ms` default, min `3000ms`), transitions to `stale` (keeping the socket open). Non-ball events (`commentary`, `prediction_window`, `chat`, `leaderboard`) do **not** reset the stale timer. Completed matches never falsely mark `stale`.
3. **Reconnect & ordered replay:** On `online` or socket close, reconnects with exponential backoff + jitter (`1s` base, `30s` cap, `±20%` jitter) to `/ws?matchId=<id>&since=<lastAppliedSeq>`. With `deferLiveUntilSynced: true`, the UI stays `Reconnecting` until replay catches up to the authoritative `latestSeq` (and any `gapTargetSeq`).
4. **Replay-safe reducer:** `REFRESH_SUMMARY` never advances `lastSeq` or wipes `cycleBalls` ahead of WebSocket replay; ordered `APPLY_BALL` events handle innings transitions and cycle rollovers cleanly.
5. **Post-sync refresh (`postSyncTick`):** After replay catches up (and React commits the new `cycleBalls`), refreshes `predictionWindow`, `leaderboard`, `chat`, bounded `commentary` recovery (up to 3 pages of 100 without downgrading `AI` → `TEMPLATE`), and `myPredictions`.

## 12. Failure Handling

| Failure Scenario | Implemented Behavior |
| --- | --- |
| Database outage | Requests return `500`/`503`; simulator logs error and retries next tick without crashing; no uncommitted events emitted. |
| Lost DB `COMMIT` ack / skipped `seq` | `BallEventBusService` buffers ahead-of-order events up to `1500ms` or `50` events, then advances past the hole (`forceFlushGap`). Affected WS clients close with `1013` and replay the missing delivery from PostgreSQL. |
| WebSocket disconnect / OS offline | Client immediately transitions to `Offline`/`Reconnecting`, stops retries while offline, replays missed balls via `since=<lastSeq>` on restore, and refreshes non-ball state. |
| Silent open TCP connection | Client marks stream `Stale` after `10s` without `ball` events; recovers immediately on next valid ball or manual `Retry`. |
| Invalid/expired JWT | Backend returns `401`; frontend clears session state, keeps public browsing active, prompts login for protected actions. |
| AI timeout / 5xx | `AbortController` aborts request; max 1 transient retry (consuming `RETRY_RESERVE`); chat → `503`, commentary → `TEMPLATE`, Q&A → `DATABASE`. |
| AI `429` / quota exhausted | Engages `AI_QUOTA_COOLDOWN_MS` (`60000ms`), skips outbound retries; simulator and scoring remain completely unaffected. |
| Backend restart | Simulator resumes from PostgreSQL `matches.last_seq` and `innings`; `ai_quota_usage` persists; in-memory metadata cache, chat/Q&A rate limits, and Q&A cache reset. |
| Free hosting cold start | Service wakes in 30–60s; clients drop and recover via WS replay on wake. *(Continuous 24/7 ticking during sleep is **not** guaranteed.)* |
