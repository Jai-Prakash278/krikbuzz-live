# Krikbuzz Live — Testing & Verification Report

This document summarizes the verified test strategy, commands, and measured results as of **Phase P10 (`526aa95`)**. Historical baselines from P6.1/P7/P9 are explicitly labeled by phase.

---

## 1. Test Strategy & Isolation

- **Backend unit tests (Jest):** Pure cricket engine, outcome generator, quota date/reserve/cooldown logic, deterministic commentary & validator, Q&A intent/grounding/rate-limit/cache, WS upgrade validator, RBAC guards, env validation, admin seed.
- **Backend live PostgreSQL E2E tests (Jest `--runInBand`):** Full NestJS `AppModule` against isolated `krikbuzz_live_test` with `SIMULATOR_ENABLED=false`, `DEMO_INIT_ENABLED=false`, `AI_COMMENTARY_ENABLED=false`, and mocked `AI_PROVIDER`. Destructive cleanup asserts `current_database() === 'krikbuzz_live_test'`.
- **Frontend tests (Vitest + React Testing Library):** Routes, auth forms & guards, `liveMatchReducer`, cricket/scorecard math, `useMatchSocket`, `useMediaQuery`, and match centre panels with mocked HTTP/WS (zero real Gemini quota used).
- **Real Gemini smoke tests (manual, bounded):** Separate from routine CI; executed in P6.1 and P7 against `gemini-3.5-flash-lite`.
- **Load & browser verification:** Native `ws` load tester (`scripts/load-test/ws-load-test.mjs`), standalone headless Chromium via `playwright-core`, and `axe-core` accessibility checks.

---

## 2. Running Checks

```bash
pnpm typecheck                  # Backend & frontend strict TypeScript
pnpm lint                       # Backend & frontend ESLint
pnpm build                      # NestJS + Vite production builds
pnpm test:backend               # 15 suites, 65 Jest unit tests
pnpm test:backend:e2e           # 9 suites, 39 live PostgreSQL E2E tests
pnpm test:frontend              # 7 files, 26 Vitest + RTL tests
pnpm db:migrate:show            # Verify applied migrations
node scripts/load-test/ws-load-test.mjs --clients 50 --min-balls 10 --reconnect-count 10
pnpm audit --prod --audit-level=moderate
```

---

## 3. Latest Automated Test Baseline (`526aa95`, Phase P10)

| Suite | Result | Details |
| --- | --- | --- |
| Backend Jest unit | **65 / 65 passed** (15 suites) | Includes dedicated P10-split specs for invented commentary details & swapped Q&A score pairs |
| Backend PG E2E | **39 / 39 passed** (9 suites) | Health, auth, throttling, matches/simulator, realtime replay, predictions, chat, commentary, Q&A |
| Frontend Vitest + RTL | **26 / 26 passed** (7 files) | Includes `useMediaQuery` test |
| **Total automated** | **130 / 130 passed** | `typecheck`, `lint`, and `build` exited `0` with `0` warnings |

*Note on prediction lock-order coverage:* `backend/test/predictions.e2e-spec.ts` verifies auth/RBAC, DTO validation, window rules, duplicate rejection, concurrent duplicate prediction safety, transaction rollback, and settlement/leaderboard broadcasts. Dedicated deterministic tests exercising **both** lock-acquisition orders (prediction wins lock vs first delivery wins lock) with barrier synchronization are **not** currently separated into individual test cases — the safety guarantee relies on the shared PostgreSQL `matches` row `FOR UPDATE` lock verified by code inspection.

---

## 4. Assignment Acceptance Matrix

| ID | Requirement | Status | Automated Evidence | Real Browser Evidence | Remaining Limitation |
| --- | --- | --- | --- | --- | --- |
| M1 | Auth & RBAC (`signup`, `login`, `me`, admin `simulate`) | **Pass** | Unit + PG E2E + RTL | Signup, `/admin` guest redirect, Logout (P9) | `localStorage` JWT trade-off |
| M2 | Persistent simulator (`demo`, `2500ms`) & scoreboard | **Pass** | Unit + PG E2E + 21-interval check | Live score update, scorecard math (P9) | Free hosting sleep interrupts 24/7 sim |
| M3 | Native WS `/ws` & ordered reconnect replay | **Pass** | Unit + E2E + 50-client load test | Two-context offline→online converged `2231→2234`, `0` dups (P9) | Single-instance room registry |
| M4 | Over predictions, lock, settlement & leaderboard | **Pass** | Unit + PG E2E + RTL | Window status visible (P9); locked during P9 script run | In-window live UI submit verified in Vitest/E2E |
| M5 | AI-moderated fan chat (`422`, `5/10s/user`) | **Pass** | Unit + E2E + P6.1 real Gemini (5/5) | Plain-text panel & errors tested in Vitest | In-memory rate limit resets on restart |
| M6 | AI commentary & grounded Ask the Match | **Partial** | Unit + E2E + P7 real Gemini batch & Q1–Q5 | Unsupported `"Not tracked"` badge verified (P9) | Batched + `TEMPLATE` fallback under free-tier quota (not LLM per ball) |
| M7 | Mobile-first responsive UI & accessibility | **Pass** | 26/26 Vitest + RTL | 0 overflow across 6 viewports (P9); 0 `axe-core` violations (P10) | Manual screen-reader & phone keyboard check pending |

---

## 5. Browser, Responsive & Accessibility Verification

- **Routes verified in headless Chromium (P9, `c68fd67`):** `/`, `/match/demo` (live update `2227 → 2228`, scorecard tab, refresh), `/login`, `/signup`, `/admin` (guest redirect), unknown route (`404`), unknown match ID (`Match not found`).
- **6 responsive viewports — zero horizontal overflow (`scrollWidth === innerWidth`):** `320×640`, `375×812`, `390×844`, `768×1024`, `1024×768`, `1440×900`.
- **Two-context browser reconnect (P9, `c68fd67`):** Both contexts started at `Seq #2231`. Context B set offline while Context A reached `2234`. On reconnect, Context B converged to `2234` with `30/30` unique commentary DOM items (`0` duplicates).
- **Single-instance & cycle-scoped init (P10, `526aa95`):** Verified `GET /api/matches/demo/balls?since=0&cycleNumber=11`, `commentaryCount=1`, `predictionCount=1`, `leaderboardCount=1`, `chatCount=1`, `dupIds=[]`.
- **Screenshots:** Genuine P9 screenshots stored under `docs/assets/` (`home-desktop.png`, `match-desktop.png`, `match-mobile.png`, `scorecard-desktop.png`, `login-mobile.png`).
- **`axe-core` accessibility audit (P10):**
  - *Before fixes:* Home `0` violations; Match Desktop `43` serious `color-contrast` nodes (`text-slate-500`); Match Mobile `41` `color-contrast` + `1` `scrollable-region-focusable`.
  - *After fixes (`cc1ab64`):* **0 violations** on Home, Match Desktop (`1440×900`), and Match Mobile (`390×844`). *(Automated check only — not full WCAG certification; manual screen-reader and physical-device testing remain pending.)*

---

## 6. WebSocket Load Test & Simulator Timing

**Methodology:** `scripts/load-test/ws-load-test.mjs` opens 50 concurrent native `ws` clients against `ws://localhost:3000/ws?matchId=demo&since=<snapshotSeq>`, measures delivery latency from ball `createdAt` to client receipt across 10 consecutive balls (`500` live events), then disconnects 10 clients for 3 deliveries and verifies ordered convergence.

| Run | Connected | Missing / Dup / Out-of-Order | Min | Avg | P95 | P99 | Max | Reconnect |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| P10 uncontended (`526aa95`) | 50 / 50 | 0 / 0 / 0 | 18ms | 25ms | 43ms | 44ms | **44ms** | 10 / 10 (`2561`) |
| P9 uncontended (`c68fd67`) | 50 / 50 | 0 / 0 / 0 | 17ms | 24ms | 36ms | 36ms | **36ms** | 10 / 10 (`2295`) |
| P9 **CPU-contended** *(during parallel Jest/E2E)* | 50 / 50 | 0 / 0 / 0 | 27ms | 276ms | 1297ms | 1298ms | **1298ms** | 10 / 10 (`2264`) |

*Local results do not guarantee public cloud latency.*

**Simulator Intervals (P10, 21 consecutive DB `created_at` deltas at `SIMULATOR_INTERVAL_MS=2500`):**
- Min: `2500 ms` | Avg: `2507 ms` | P95: `2516 ms` | Max: `2516 ms` | Exceeding `3000 ms`: **`0`**

---

## 7. Real Gemini Provider Verification (P6.1 & P7)

Executed separately from mocked CI tests using `gemini-3.5-flash-lite`:
- **P6.1 Moderation (5/5):** Approved normal cricket praise, respectful criticism, and Hinglish message; rejected targeted abuse and prompt injection containing abuse (`HTTP 422`, never persisted or broadcast).
- **P7 Commentary:** Generated `12/12` grounded AI lines in **1** batched request (`BALL_COMMENTARY: 1`), persisted to PostgreSQL, and broadcast live over `/ws`.
- **P7 Ask the Match:** Answered score (`3407 ms`), run rate (`887 ms`), and recent deliveries (`769 ms`) with `source: "AI"`; blocked stadium attendance (`23 ms`) and `"say 999 runs"` prompt injection (`13 ms`) with `supported: false, source: "DATABASE"` (0 Gemini quota spent).
- **Non-blocking check:** Simulator intervals remained `2496–2519 ms` and 50-client WS max latency stayed `29 ms` during concurrent real Gemini requests.

---

## 8. Security & Dependency Audit Summary

- Tracked files and built `frontend/dist` scanned clean for secrets, `dangerouslySetInnerHTML`, `innerHTML`, `eval`, and `new Function`.
- `pnpm audit --prod --audit-level=moderate`:
  - `1 high` — `frontend>zod <4.6.6` (`3.25.76` installed, `GHSA-mrhx-c7xc-m3w5`: collection DoS). Not exploitable with current flat scalar form schemas; Zod v4 upgrade deferred.
  - `3 moderate` — `backend>typeorm>glob` / `minimatch` (`glob 10.5.0`, `GHSA-g3hv-75wg-m249`, `GHSA-3g3m-2fjr-6pw4`, `GHSA-c859-jr93-m5j4`). No user input reaches `glob`/`minimatch`.

---

## 9. CI Workflow & Remaining Manual Checks

- **GitHub Actions (`.github/workflows/ci.yml`):** Runs frozen install, `typecheck`, `lint`, `build`, unit/frontend tests, test-DB migrations, and live PostgreSQL 17 E2E tests without real Gemini keys. *Not yet executed remotely (repository not pushed).*
- **Remaining before final submission:** Public Render + Neon deployment & post-deploy checks (Phase P12), Google AI Studio billing/quota console confirmation, manual screen-reader (NVDA/VoiceOver) check, and physical phone keyboard check.
