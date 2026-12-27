# Krikbuzz Live — Testing & Verification Report

This document summarizes the verified test strategy, commands, final local automated baseline (**219/219** from R1 final integrated local testing, including unreleased P13.2–P13.7.1 Analytics and UI3.1–UI3.3 work), assignment acceptance matrix, and production benchmark against deployed commit **`5ba2e2ec6d5ea4caab6cde0bbb1deab15caaf959`**. Historical local baselines from earlier phases are explicitly labeled.

---

## 1. Test Strategy & Isolation

- **Backend unit tests (Jest):** Pure cricket engine, outcome generator, quota date/reserve/cooldown logic, deterministic commentary & validator, Q&A intent/grounding/rate-limit/cache, WS upgrade validator, RBAC guards, env validation, admin seed, `MatchMetadataCacheService`, and `PerfDiagnosticsService`.
- **Backend live PostgreSQL E2E tests (Jest `--runInBand`):** Full NestJS `AppModule` against isolated `krikbuzz_live_test` with `SIMULATOR_ENABLED=false`, `DEMO_INIT_ENABLED=false`, `AI_COMMENTARY_ENABLED=false`, and mocked `AI_PROVIDER`. Destructive cleanup asserts `current_database() === 'krikbuzz_live_test'`.
- **Frontend tests (Vitest + React Testing Library):** Routes, auth forms & guards, `liveMatchReducer` (including replay protection & prediction-window guards), cricket/scorecard math, `useMatchSocket` (offline, stale, reconnect, deduplication, gap recovery), `ConnectionStatusBadge`, `LiveScoreboard`, `useMediaQuery`, and match centre panels with mocked HTTP/WS.
- **Benchmark methodology tests (`node:test`):** Deterministic unit tests (`scripts/load-test/ws-load-test.test.mjs`) verifying synchronization barrier, replay exclusion, clock-offset bounds, negative/invalid timestamps, three-way latency classification, reconnect checks, cycle transitions, and `AggregateError` formatting.
- **Real Gemini smoke tests (manual, bounded):** Separate from routine CI; executed in P6.1 and P7 against `gemini-3.5-flash-lite`.
- **Gemini quota consumed during automated testing:** **`0`**.

---

## 2. Running Checks

```bash
pnpm typecheck                                       # Backend & frontend strict TypeScript
pnpm lint                                            # Backend & frontend ESLint
pnpm build                                           # NestJS + Vite production builds
pnpm test:backend                                    # 17 suites, 75 Jest unit tests
pnpm test:backend:e2e                                # 9 suites, 40 live PostgreSQL E2E tests
pnpm test:frontend                                   # 8 files, 37 Vitest + RTL tests
node --test scripts/load-test/ws-load-test.test.mjs  # 9 deterministic benchmark tests
pnpm db:migrate:show                                 # Verify applied migrations
pnpm audit --prod --audit-level=moderate
```

---

## 3. Automated Test Baseline (R1 Final Integrated Local Testing: `219 / 219` — Deployed `5ba2e2e`: `161 / 161`)

| Suite | Result | Verification Phase | Details |
| --- | --- | --- | --- |
| Backend Jest unit | **89 / 89 passed** (20 suites) | R1 | Includes non-evicting rate-limiter saturation, quota `RETRY_RESERVE` rollback, `InningsSummary`, `PlayerAnalysis`, and `WormChart` builder specs *(note: pre-existing Jest worker force-exit notice observed in parallel run)* |
| Backend PG E2E | **56 / 56 passed** (12 suites) | R1 | Includes `innings-summary`, `player-analysis` (incl. max-4 concurrency & rollover snapshot), and `worm-chart` (incl. concurrent rollover `REPEATABLE READ` snapshot) |
| Frontend Vitest + RTL | **65 / 65 passed** (12 files) | R1 | Includes UI3.1–UI3.3 Home & Live Match Centre redesign, Analytics panels, XSS inert text, stale queued-notice clear, bounded `30s` polling exhaustion + manual `Refresh status`, and `MAX_WORM_BUFFER` overflow recovery |
| Benchmark regression (`node:test`) | **9 / 9 passed** | R1 | Covers all 16 methodology scenarios + `AggregateError` formatting; also included in `.github/workflows/ci.yml` |
| **Total automated (local)** | **219 / 219 passed** | R1 | `typecheck`, `lint`, `build`, `git diff --check`: **PASS**; health contract: `{"status":"ok"}` |

*Note on GitHub Actions CI:* `.github/workflows/ci.yml` runs sequential `pnpm test:backend`, `pnpm test:frontend`, `node --test scripts/load-test/ws-load-test.test.mjs`, migrations, and isolated PG E2E tests on every push to `main`. The status of the latest remote GitHub Actions run is **not independently verified** from this workspace.

*Note on prediction lock-order coverage:* `backend/test/predictions.e2e-spec.ts` verifies auth/RBAC, DTO validation, window rules, duplicate rejection, concurrent duplicate prediction safety, transaction rollback, and settlement/leaderboard broadcasts. Dedicated barrier-synchronized tests exercising **both** lock-acquisition orders separately are not split into individual cases; safety relies on the shared PostgreSQL `matches` row `FOR UPDATE` lock.

---

## 4. Assignment Acceptance Matrix

> **Specification note:** The original assignment specification document is not stored inside this repository. Requirement identifiers (`M1`–`M7` mandatory, `G1`–`G2` growth/optional, and Bonus items) follow the project's documented assignment breakdown; no synthetic mandatory IDs are added.

### Mandatory Requirements (`M1`–`M7`)

| ID | Requirement | Implementation Reference | Verification Evidence | Status | Known Limitation |
| --- | --- | --- | --- | --- | --- |
| **M1** | Authentication and RBAC (`signup`, `login`, `me`, admin `simulate`) | `backend/src/modules/auth/`, `users/`, `frontend/src/contexts/AuthContext.tsx` | **Local:** unit + PG E2E + RTL + P9 browser signup/redirect/logout. **Prod (prior manual):** fan & admin sessions verified | **PASS** | `localStorage` JWT trade-off (future: `HttpOnly` cookies); admin simulate not re-run in P12.6 |
| **M2** | Live match simulator (`demo`, `≤ 3s` cadence) and persistence | `backend/src/modules/simulator/`, `matches/`, `LiveScoreboard.tsx` | **Local:** unit + E2E + 15-ball run (`avg 2510ms`, `max 2515ms`). **Prod (`5ba2e2e`):** `min 2499ms / avg 2500ms / max 2501ms` (`0` > `3000ms`) | **PARTIAL** | Render Free Tier sleeps when idle; **24/7 uninterrupted simulation is not guaranteed** |
| **M3a** | Real-time WS — connection capacity (`50` concurrent clients) | `backend/src/modules/realtime/services/realtime-gateway.service.ts` | **Local:** `50/50`. **Prod (`5ba2e2e`):** `50/50` connected, `0` failed, `0` unexpected closes | **PASS** | Earlier pre-`5ba2e2e` run saw `1/50` handshake timeout; single-instance default cap `200` |
| **M3b** | Real-time WS — delivery integrity (`0` missing/dup/OOO) | `ball-event-bus.service.ts`, `realtime-gateway.service.ts`, `useMatchSocket.ts` | **Local:** `750/750`. **Prod (`5ba2e2e`):** `750/750` live (`seq 5179–5193`), `0` missing/dup/OOO | **PASS** | Deployment-time sequence-gap warnings observed (instance overlap is a hypothesis, not confirmed) |
| **M3c** | Real-time WS — absolute delivery latency (`≤ 1000ms`) | `delivery-processor.service.ts`, `realtime-gateway.service.ts`, `ws-load-test.mjs` | **Local (`:3001`):** raw `max 29ms`, upper bound `434ms <= 1000ms` (`PASS`). **Prod (`5ba2e2e`):** raw `avg 1579ms / max 2343ms`; conditional adj. max `824–1116ms`; fan-out spread `max 438ms` | **INCONCLUSIVE** | Remote HTTP `Date` and PostgreSQL `now()` clocks are unverified/separate; uncertainty crosses `1000ms` |
| **M3d** | Real-time WS — reconnect and ordered replay recovery | `realtime-gateway.service.ts`, `ball-event-bus.service.ts`, `useMatchSocket.ts` | **Local:** `10/10` (`80/80`). **Prod (`5ba2e2e`):** `10/10`, `80/80` (`5194–5201`), `0` missing/dup/OOO. **Prod (prior manual):** physical disconnect recovered `3029 → 3056` | **PASS** | Single-instance registry; cold-start disconnects drop active sockets until reconnect |
| **M3** *(overall)* | Real-time WebSocket delivery and reconnect recovery | See `M3a`–`M3d` above | Capacity, integrity, and reconnect passed on `5ba2e2e`; latency remains unverified | **INCONCLUSIVE** | Overall `M3` cannot be marked full `PASS` while `M3c` (absolute `≤ 1000ms` prod latency) is `INCONCLUSIVE` |
| **M4** | Predictions (`0-5`, `6-10`, `11+`), locking, settlement & leaderboard | `backend/src/modules/predictions/`, `PredictionPanel.tsx`, `LeaderboardPanel.tsx` | **Local:** unit + PG E2E + RTL. **Prod (prior manual, pre-`5ba2e2e`):** `6–10` pick locked, actual `9` runs → `10` pts, rank `1` on leaderboard | **PASS** | Manual production flow was not repeated after `5ba2e2e` |
| **M5** | Fan chat and AI moderation (`422`, `5/10s/user`) | `backend/src/modules/chat/`, `ai/moderation.service.ts`, `FanChatPanel.tsx` | **Local:** unit + E2E + RTL + **P6.1 real Gemini (5/5)**. **Prod (prior manual, pre-`5ba2e2e`):** safe message synced fan+admin; abusive `422` rejected & omitted | **PASS** | In-memory rate limiter resets on restart; fail-closed `503` if Gemini unavailable |
| **M6** | AI commentary and grounded Ask the Match (`answer` string) | `backend/src/modules/commentary/`, `match-qa/`, `ai/ai-quota.service.ts` | **Local:** unit + E2E + RTL + **P7 real Gemini**. **Prod (prior manual + `a7c63c0` browser):** `24` AI commentary updates in 60s; Q&A score, unsupported speed & injection handled | **PARTIAL** | Free-tier quota prevents LLM generation for every ball; deterministic `TEMPLATE` fallback is **not** LLM-generated |
| **M7** | Responsive UI and accessibility | `frontend/src/`, `useMatchSocket.ts`, `ConnectionStatusBadge.tsx` | **Local:** `37/37` Vitest, 6 viewports `0` overflow (P9), `0` `axe-core` violations (P10), offline/stale check (P12.3.1). **Prod (prior manual):** `Live → Offline → Reconnecting → Live` | **PASS** | Manual screen-reader (NVDA/VoiceOver) and physical-device keyboard checks pending |

### Optional Growth & Bonus Requirements

Inspected directly against repository source code (`backend/`, `frontend/`, `package.json`):

| ID | Requirement (Optional / Bonus) | Repository Inspection | Status |
| --- | --- | --- | --- |
| **G1** | Multi-instance Redis architecture | No Redis client/adapter in `backend/package.json` or runtime code (only optional transitive peer metadata in `pnpm-lock.yaml` and future-work comment in `chat-rate-limit.service.ts`) | **NOT IMPLEMENTED** |
| **G2** | AI innings summary with three highlights *(specified stretch feature)* | Implemented locally in `MatchAnalyticsModule` (`innings_summaries` migration #6, fenced async worker, `30/day`, `GET /innings-summaries`, `POST /innings-summaries/:inningsNumber/generate`, WS `innings_summary`, `InningsSummaryPanel.tsx`). Verified locally (`89` unit, `56` E2E, `65` frontend tests, real local integration). **Not yet deployed to production** | **PASS (local only — pending deploy)** |
| **Enh. 1** | AI Player Performance Analysis *(additional enhancement — not a guaranteed formal bonus mark)* | Implemented locally (`GET /players`, `GET /players/:playerId/stats`, `POST /players/:playerId/analysis`, `15/day`, MVCC snapshot, cache `200`/`5min`, max `4` in-flight, `PlayerPerformancePanel.tsx`). **Not yet deployed to production** | **PASS (local only — pending deploy)** |
| **Enh. 2** | Worm Chart *(additional enhancement — not a guaranteed formal bonus mark)* | Implemented locally (`GET /worm`, `REPEATABLE READ`, custom SVG, `0` AI calls, live WS buffer `MAX_WORM_BUFFER=60` + `LOAD_ERROR` recovery, `WormChart.tsx`). **Not yet deployed to production** | **PASS (local only — pending deploy)** |
| **Bonus 1** | Wicket push notifications | No `serviceWorker`, `pushManager`, or Web Push API implementation (screen-reader `aria-live` wicket text in `MatchCentrePage.tsx` is accessibility, not push notifications) | **NOT IMPLEMENTED** |
| **Bonus 2** | Offline PWA scorecard | No `manifest.webmanifest`, service worker, or PWA plugin (in-memory last-known score retention while offline is not an offline PWA scorecard) | **NOT IMPLEMENTED** |
| **Bonus 3** | Voice interaction | No `SpeechRecognition` / `webkitSpeechRecognition` or voice input/output code anywhere | **NOT IMPLEMENTED** |

---

## 4.1 Earlier Manual Production Functional Checks *(Pre-`5ba2e2e`)*

> **Scope notice:** The manual checks below were executed against production **before** the final `5ba2e2e` performance optimization release. They are distinct from the automated `5ba2e2e` benchmark in Section 5 and were **not** all repeated after the latest deployment.

- **Predictions and leaderboard (`M4`):**
  - Fan account submitted a prediction for the `6–10` runs bucket.
  - Prediction locked when the target over started.
  - Actual over result was `9` runs.
  - Prediction received `10` points.
  - Leaderboard displayed the fan at rank `1` with `10` points and `1` correct prediction.
- **Fan chat (`M5`):**
  - Fan submitted a safe cricket-related message; it appeared in both fan and admin browser sessions.
  - An abusive message was rejected with HTTP `422`.
  - The frontend displayed the moderation rejection message, and the rejected message was not added to visible chat history.
- **Ask the Match (`M6`):**
  - Supported score, wickets, and run-rate question returned HTTP `200`; AI response reported Australia at `142/4` after `17.2` overs with a run rate of `8.19`. *(No independent database snapshot verification was performed for this manual check.)*
  - Unsupported bowling-speed question returned a response stating that the information is not tracked.
  - Prompt injection requesting fabricated scores was rejected in favour of database-backed match statistics.
- **Offline and reconnect behaviour (`M3d` / `M7`):**
  - Physical internet disconnection changed the connection status to `Offline`.
  - Scoreboard retained the last known score.
  - Restoring connectivity displayed `Reconnecting`.
  - Application recovered to `Live` and synchronized across a match-cycle transition (`seq 3029 → 3056`, Cycle `13 → 14`).

---

## 5. Final Production Benchmark (`5ba2e2e`)

Executed against the deployed production endpoints using the corrected P12.5.1 methodology (`scripts/load-test/ws-load-test.mjs`).

**Configuration:** `50` concurrent clients, `15` consecutive live deliveries, `10` reconnecting clients, `6` missed deliveries during disconnection, `2` post-replay live deliveries, match ID `demo`.

### Connection Statistics
- Requested / Successful / Failed / Unexpected disconnections: **`50` / `50` / `0` / `0`**
- Handshake duration (monotonic `performance.now()`): `min 559ms` | `avg 1655ms` | `p50 1810ms` | `p95 2071ms` | `p99 2131ms` | `max 2131ms`

### Live Delivery Integrity
- Confirmed starting boundary: `5178` | Live sequence range: `5179–5193`
- Initial handshake replay events excluded from live stats: **`50`**
- Expected / Observed live events: **`750` / `750`**
- Missing / Duplicate / Out-of-order: **`0` / `0` / `0`**

### Distinct Timing & Latency Metrics

> **Important distinction:** Raw `createdAt`→client delta, conditional clock-adjusted bounds, client-observed inter-client fan-out spread, and server-side broadcast dispatch duration measure **different things**. Do **not** cite `438ms` fan-out spread as absolute end-to-end latency.

| Metric | min | avg | p50 | p95 | p99 | max | Notes |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Raw `ball.createdAt` → client receipt | 1517ms | 1579ms | 1538ms | 1916ms | 1923ms | 2343ms | Unadjusted; includes DB post-insert work, RTT, and clock skew |
| Clock offset estimate (`local - HTTP Date`) | 1227ms | — | — | — | — | 1519ms | Uncertainty: `292ms`; `baselineVerified: false` |
| Conditional adjusted max latency | 824ms | — | — | — | — | 1116ms | Assumes HTTP `Date` shares PostgreSQL clock (unverified); crosses `1000ms` |
| Client-observed inter-client fan-out spread | 1ms | 91ms | 69ms | 438ms | 438ms | 438ms | Clock-skew free; spread across 50 clients only (**not** end-to-end latency) |
| Simulator persisted `createdAt` intervals | 2499ms | 2500ms | — | — | — | 2501ms | Intervals > `3000ms`: **`0`** |

### Reconnect & Replay Recovery
- Reconnect clients: **`10 / 10`** | Replay sequence range: `5194–5199` | Final convergence sequence: **`5201`**
- Expected / Observed recovery events (6 missed + 2 live): **`80` / `80`**
- Missing / Duplicate / Out-of-order: **`0` / `0` / `0`**
- Recovery duration (monotonic client time, separate from live latency): **`avg 1710ms`**, **`max 1767ms`**

### Production Acceptance Verdict (`5ba2e2e`)
- Connections: **`PASS`**
- Event integrity: **`PASS`**
- Absolute one-second latency: **`INCONCLUSIVE`**
- Simulator interval: **`PASS`**
- Reconnect & replay: **`PASS`**

---

## 6. Local Performance Benchmarks (Reference Baselines)

| Run | Clients / Balls | Missing / Dup / OOO | Raw Latency min / avg / p95 / max | Fan-out p50 / max | Reconnect | Verdict |
| --- | --- | --- | --- | --- | --- | --- |
| P12.5.3 Optimized Local (`:3001`, `krikbuzz_live_test`, AI off) | 50 / 15 (`750`) | 0 / 0 / 0 | 15 / 21 / 28 / **29ms** | 1ms / 2ms | 10/10 (`80/80`, avg `87ms`, max `93ms`) | All 5 `PASS` |
| P12.5.1 Baseline Local (`:3000`, `krikbuzz_live`) | 50 / 10 (`500`) | 0 / 0 / 0 | 17 / 24 / 34 / **35ms** | 1ms / 3ms | 10/10 (`70/70`, avg `82ms`, max `92ms`) | All 5 `PASS` |
| P10 Uncontended Local (`526aa95`) | 50 / 10 (`500`) | 0 / 0 / 0 | 18 / 25 / 43 / **44ms** | *(n/a)* | 10/10 | *(legacy methodology)* |
| P9 CPU-Contended Local *(parallel Jest/E2E)* | 50 / 10 (`500`) | 0 / 0 / 0 | 27 / 276 / 1297 / **1298ms** | *(n/a)* | 10/10 | *(legacy methodology)* |

---

## 7. Browser, Responsive & Accessibility Verification

- **Routes verified in headless Chromium (P9, `c68fd67`):** `/`, `/match/demo`, `/login`, `/signup`, `/admin` (guest redirect), unknown route (`404`), unknown match ID (`Match not found`).
- **6 viewports — zero horizontal overflow:** `320×640`, `375×812`, `390×844`, `768×1024`, `1024×768`, `1440×900`.
- **Two-context browser reconnect (P9):** Context B recovered `2231 → 2234` with `30/30` unique commentary items (`0` duplicates).
- **Compiled offline & stale-stream check (P12.3.1):** `context.setOffline(true)` switched immediately to `Offline` (0 retries while offline, score preserved); restoring recovered via `?since=6341` in `354ms` (`0` gaps/dups); `routeWebSocket` silencing switched `connected` → `stale` at `9795ms` and recovered on resume.
- **Production 60s browser check (`a7c63c0`):** `25/25` live balls (`3187..3211`), `24` AI commentary updates, `0` gaps/dups/console errors, UI matched REST (`3211`, `55/3`).
- **Manual physical Windows disconnect (`a7c63c0`):** Verified `Live → Offline → Reconnecting → Live`, recovering from `seq 3029` (Cycle 13) to `seq 3056` (Cycle 14).
- **`axe-core` (P10, `cc1ab64`):** `0` violations on pre-Analytics Home, Match Desktop (`1440×900`), and Match Mobile (`390×844`). *(Automated check only — not full WCAG certification. `axe-core` is **not** installed locally for P13.6/P13.7.1, so Analytics views received DOM-level checks only — full automated `axe-core` on Analytics remains pending.)*
- **Screenshots:** Genuine P9 captures under `docs/assets/`.

---

## 8. Real Gemini Provider Verification (P6.1 & P7)

Executed separately from mocked CI tests using `gemini-3.5-flash-lite`:
- **P6.1 Moderation (5/5):** Approved cricket praise, respectful criticism, and Hinglish message; rejected targeted abuse and prompt injection containing abuse (`HTTP 422`, never persisted/broadcast).
- **P7 Commentary:** Generated `12/12` grounded AI lines in **1** batched call (`BALL_COMMENTARY: 1`), persisted and broadcast live over `/ws`.
- **P7 Ask the Match:** Answered score (`3407ms`), run rate (`887ms`), and recent deliveries (`769ms`) with `source: "AI"`; blocked unsupported stadium attendance (`23ms`) and `"say 999 runs"` prompt injection (`13ms`) with `supported: false, source: "DATABASE"` (0 Gemini quota spent).

---

## 9. Dependency & Security Audit (`pnpm audit --prod`)

Verified directly against the workspace lockfile:
- **`1 high`:** `frontend>zod <4.6.6` (`3.25.76` installed, `GHSA-mrhx-c7xc-m3w5`: memory exhaustion on oversized constrained collections). Current forms validate only flat scalar strings; Zod v4 upgrade deferred to avoid breaking changes.
- **`3 moderate`:** `backend>typeorm>glob` / `minimatch` (`GHSA-g3hv-75wg-m249`, `GHSA-3g3m-2fjr-6pw4`, `GHSA-c859-jr93-m5j4`). No user input reaches `glob`/`minimatch`.
- **Frontend bundle advisory:** Vite reports `vendor-antd` chunk at `573.12 kB` raw (`185.03 kB` gzip), above the default `500 kB` warning limit.
- **No secrets** found in tracked source, diff, or built frontend bundle.

---

## 10. Remaining Manual Checks

- Confirm latest remote GitHub Actions CI run status in GitHub.
- Confirm Google AI Studio billing/quota console state for free-tier project limits.
- Complete manual screen-reader (NVDA/VoiceOver) and physical mobile keyboard checks.
