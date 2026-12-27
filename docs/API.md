# Krikbuzz Live — API Reference

- **Production Base URL:** `https://krikbuzz-live-backend-95ib.onrender.com/api`
- **Production WebSocket URL:** `wss://krikbuzz-live-backend-95ib.onrender.com/ws?matchId=demo&since=0`
- **Production Swagger UI:** `https://krikbuzz-live-backend-95ib.onrender.com/api/docs`
- **Local Base URL:** `http://localhost:3000/api`
- **Local WebSocket URL:** `ws://localhost:3000/ws?matchId=demo&since=0`
- **Local Swagger UI:** `http://localhost:3000/api/docs`
- **Content-Type:** `application/json`

No breaking REST or WebSocket contract changes were introduced in P12.2–P12.5.3. Phase P13.2 adds opt-in innings summary endpoints and the `innings_summary` WebSocket event locally, Phase P13.3 adds match player list, snapshot-consistent player stats, and AI player analysis endpoints locally, and Phase P13.4 adds the read-only Worm Chart endpoint locally (**none yet deployed to production**).

## Global Conventions

### Authentication
Protected routes require Bearer JWT tokens signed with `HS256` (payload: `{ sub: "<user-uuid>", role: "FAN" | "ADMIN" }`):
```http
Authorization: Bearer <token>
```
The server queries PostgreSQL on every authenticated request to confirm the user still exists and enforce their **current database role**. Missing/invalid/expired/forged tokens return `401`; insufficient role returns `403`.

### Validation & Error Format
Global `ValidationPipe` enforces `whitelist: true`, `forbidNonWhitelisted: true`, and `transform: true` (unexpected fields return `400`).

All HTTP errors use a consistent shape from `AllExceptionsFilter`:
```json
{
  "statusCode": 400,
  "error": "Bad Request",
  "message": "Question cannot be empty",
  "path": "/api/matches/demo/ask",
  "timestamp": "2026-12-26T05:30:00.000Z"
}
```
In `production`, `500`/unhandled errors return `"Internal server error"` with no stack trace, SQL, or credentials. Safe `503 Service Unavailable` operational messages (e.g., chat moderation unavailable) are preserved.

### Rate Limits
| Scope | Limit | Status |
| --- | --- | --- |
| Global default (IP) | `100` req / `60s` (`THROTTLE_LIMIT`) | `429` |
| `POST /api/auth/signup` (IP) | `5` req / `60s` (`SIGNUP_THROTTLE_LIMIT`) | `429` |
| `POST /api/auth/login` (IP) | `10` req / `60s` (`LOGIN_THROTTLE_LIMIT`) | `429` |
| `POST /api/matches/:id/predictions` (IP) | `30` req / `60s` (`PREDICTION_THROTTLE_LIMIT`) | `429` |
| `POST /api/matches/:id/chat` (per `userId`) | `5` attempts / rolling `10s` (all matches) | `429` + `Retry-After` |
| `POST /api/matches/:id/ask` (per `userId`) | `3` requests / rolling `60s` | `429` + `Retry-After` |
| `POST /api/matches/:id/innings-summaries/:inningsNumber/generate` *(P13.2, per `userId`)* | `3` requests / rolling `60s` | `429` + `Retry-After` |
| `POST /api/matches/:id/players/:playerId/analysis` *(P13.3, per `userId`)* | `3` requests / rolling `60s` (shared across players & matches) | `429` + `Retry-After` |
| `GET /api/health` | Exempt (`@SkipThrottle()`) | — |

---

## Endpoint Summary

| Method | Path | Auth / Role | Category |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | Mandatory |
| `POST` | `/api/auth/signup` | Public | Mandatory |
| `POST` | `/api/auth/login` | Public | Mandatory |
| `GET` | `/api/auth/me` | Bearer (`FAN`/`ADMIN`) | Supporting |
| `GET` | `/api/matches` | Public | Mandatory |
| `GET` | `/api/matches/:id` | Public | Supporting |
| `GET` | `/api/matches/:id/balls` | Public | Mandatory |
| `POST` | `/api/matches/:id/simulate` | Bearer (`ADMIN` only) | Mandatory |
| `POST` | `/api/matches/:id/predictions` | Bearer (`FAN` only) | Mandatory |
| `GET` | `/api/matches/:id/predictions/window` | Public | Supporting |
| `GET` | `/api/matches/:id/predictions/me` | Bearer (`FAN`/`ADMIN`) | Supporting |
| `GET` | `/api/matches/:id/leaderboard` | Public | Mandatory |
| `POST` | `/api/matches/:id/chat` | Bearer (`FAN`/`ADMIN`) | Mandatory |
| `GET` | `/api/matches/:id/chat` | Public | Supporting |
| `GET` | `/api/matches/:id/commentary` | Public | Supporting |
| `POST` | `/api/matches/:id/ask` | Bearer (`FAN`/`ADMIN`) | Mandatory |
| `GET` | `/api/matches/:id/innings-summaries` | Public | Bonus (G2, P13.2 local) |
| `POST` | `/api/matches/:id/innings-summaries/:inningsNumber/generate` | Bearer (`FAN`/`ADMIN`) | Bonus (G2, P13.2 local) |
| `GET` | `/api/matches/:id/players` | Public | Bonus (P13.3 local) |
| `GET` | `/api/matches/:id/players/:playerId/stats` | Public | Bonus (P13.3 local) |
| `POST` | `/api/matches/:id/players/:playerId/analysis` | Bearer (`FAN`/`ADMIN`) | Bonus (P13.3 local) |
| `GET` | `/api/matches/:id/worm` | Public | Bonus (P13.4 local) |
| `WS` | `/ws?matchId=<id>&since=<seq>` | Public (native RFC 6455) | Mandatory |

---

## REST Endpoints

### `GET /api/health`
Public liveness probe.
- **200 OK:** `{"status":"ok"}`

### `POST /api/auth/signup`
Registers a new `FAN` account (never accepts `role` or `passwordHash`).
- **Request:**
  ```json
  { "name": "Cricket Fan", "email": "fan@example.com", "password": "StrongPassword123!" }
  ```
- **Rules:** `name` trimmed non-empty (`<= 100`), `email` normalized (`trim + lowercase`, `<= 254`), `password` min `8` chars and max `72` UTF-8 bytes.
- **201 Created:**
  ```json
  {
    "token": "<jwt-access-token>",
    "user": { "id": "<uuid>", "name": "Cricket Fan", "email": "fan@example.com", "role": "FAN" }
  }
  ```
- **Errors:** `400` validation failure, `409` duplicate email (case-insensitive & concurrent-safe), `429` rate limit.

### `POST /api/auth/login`
Authenticates an existing user. Unknown email and wrong password return an identical generic `401`.
- **Request:**
  ```json
  { "email": "fan@example.com", "password": "StrongPassword123!" }
  ```
- **200 OK:** Same `{ token, user }` structure as signup.
- **Errors:** `400` validation, `401` `"Invalid email or password"`, `429` rate limit.

### `GET /api/auth/me` *(Supporting)*
Returns current safe user profile for session restoration.
- **200 OK:** `{ "id": "<uuid>", "name": "Cricket Fan", "email": "fan@example.com", "role": "FAN" }`
- **Errors:** `401` missing/invalid/expired token or deleted user.

### `GET /api/matches`
Lists available matches including public match ID `demo`.
- **200 OK:**
  ```json
  {
    "matches": [
      {
        "id": "demo",
        "teamA": { "id": "<uuid>", "name": "India", "shortName": "IND" },
        "teamB": { "id": "<uuid>", "name": "Australia", "shortName": "AUS" },
        "format": "T20",
        "status": "LIVE",
        "currentCycle": 1,
        "currentInningsNumber": 1,
        "maxOvers": 20,
        "battingTeamShortName": "IND",
        "bowlingTeamShortName": "AUS",
        "score": 16,
        "wickets": 1,
        "extras": 2,
        "legalBalls": 11,
        "overs": "1.5",
        "currentRunRate": 8.73,
        "targetRuns": null,
        "requiredRunRate": null,
        "latestSeq": 13,
        "resultSummary": null,
        "winnerTeamId": null
      }
    ]
  }
  ```

### `GET /api/matches/:id` *(Supporting)*
Returns a single `MatchSummaryDto` object or `404` if not found.

### `GET /api/matches/:id/balls`
Returns persisted deliveries ordered by `seq ASC`.
- **Query Params:**
  - `since` *(optional, default `0`)* — non-negative safe integer; returns deliveries with `seq > since`.
  - `cycleNumber` *(optional supporting param)* — positive safe integer. Used by the frontend for efficient current-cycle initialization. **Omitting `cycleNumber` preserves the complete historical replay contract across all match cycles without truncation.**
- **200 OK:**
  ```json
  {
    "balls": [
      {
        "id": "<uuid>",
        "matchId": "demo",
        "cycleNumber": 1,
        "inningsNumber": 1,
        "seq": 1,
        "overNumber": 0,
        "deliveryInOver": 1,
        "overs": "0.1",
        "batterId": "<uuid>",
        "batterName": "Aarav Sharma",
        "bowlerId": "<uuid>",
        "bowlerName": "Lachlan Price",
        "outcome": "FOUR",
        "batterRuns": 4,
        "extraRuns": 0,
        "totalRuns": 4,
        "isLegal": true,
        "isWicket": false,
        "scoreAfter": 4,
        "wicketsAfter": 0,
        "legalBallsAfter": 1,
        "commentary": "Aarav Sharma scores four runs off Lachlan Price. Score moves to 4/0.",
        "commentarySource": "TEMPLATE",
        "commentaryStatus": "PENDING",
        "commentaryModel": null,
        "commentaryUpdatedAt": "2026-12-25T11:20:00.000Z",
        "createdAt": "2026-12-25T11:20:00.000Z"
      }
    ]
  }
  ```
- **Errors:** `400` invalid `since` or `cycleNumber`, `404` unknown match.

### `POST /api/matches/:id/simulate` *(ADMIN only)*
Advances the match by one delivery using the same transactional processor as the automatic simulator. No request body required.
- **200 OK:** `{ "ball": { ...BallDto }, "match": { ...MatchSummaryDto } }`
- **Errors:** `401` guest, `403` `FAN` user, `404` unknown match.

### `POST /api/matches/:id/predictions` *(FAN only)*
Submits an immutable runs prediction for the next eligible **zero-based** over (`0` = 1st over, `19` = 20th over; UI displays `over + 1`).
- **Request:**
  ```json
  { "innings": 1, "over": 7, "bucket": "6-10" }
  ```
  Optional `cycleNumber` guards against stale submissions across match cycle rollovers.
- **Allowed `bucket` values:** `"0-5"`, `"6-10"`, `"11+"`.
- **Scoring:** exact = `10`, adjacent = `3`, non-adjacent = `0`.
- **201 Created:**
  ```json
  {
    "id": "<uuid>",
    "matchId": "demo",
    "cycleNumber": 1,
    "innings": 1,
    "over": 7,
    "bucket": "6-10",
    "status": "PENDING",
    "actualRuns": null,
    "actualBucket": null,
    "points": null,
    "settledAt": null,
    "createdAt": "2026-12-25T11:25:00.000Z"
  }
  ```
- **Errors:** `400` invalid DTO/bucket, `401` guest, `403` `ADMIN`, `404` unknown match, `409` duplicate / closed window / stale cycle / ineligible over, `429` rate limit.

### `GET /api/matches/:id/predictions/window` *(Supporting)*
Returns `{ matchId, cycleNumber, innings, over, isOpen, allowedBuckets }`. `404` if match unknown.

### `GET /api/matches/:id/predictions/me` *(Supporting — Bearer)*
Optional query param `cycleNumber`. Returns `{ matchId, cycleNumber, predictions: PredictionResponseDto[] }` scoped strictly to the authenticated user.

### `GET /api/matches/:id/leaderboard`
Returns SQL-aggregated points for `SETTLED` predictions only (`PENDING` and `CANCELLED` excluded). Optional query param `cycleNumber` (defaults to current cycle).
- **200 OK:**
  ```json
  {
    "matchId": "demo",
    "cycleNumber": 1,
    "leaderboard": [
      {
        "rank": 1,
        "userId": "<uuid>",
        "name": "Alice Fan",
        "points": 20,
        "totalPredictions": 2,
        "correctPredictions": 2,
        "adjacentPredictions": 0,
        "incorrectPredictions": 0
      }
    ]
  }
  ```
- Tie-breaking: `points DESC, correctPredictions DESC, name ASC, userId ASC`. Never exposes emails or password hashes.

### `POST /api/matches/:id/chat` *(Bearer `FAN` / `ADMIN`)*
Submits a message for Gemini moderation before persisting and broadcasting.
- **Request:** `{ "text": "What a brilliant six!" }` (trimmed, `1..500` chars).
- **201 Created:**
  ```json
  {
    "id": "<uuid>",
    "matchId": "demo",
    "cycleNumber": 1,
    "user": { "id": "<uuid>", "name": "Cricket Fan" },
    "text": "What a brilliant six!",
    "createdAt": "2026-12-25T12:00:00.000Z"
  }
  ```
- **Errors:** `400` invalid DTO, `401` guest, `404` unknown match, `422` abusive/rejected by moderation (never persisted/broadcast), `429` >5 attempts/10s/user (`Retry-After`), `503` moderation unavailable (fail-closed).

### `GET /api/matches/:id/chat` *(Supporting)*
Returns recent approved messages newest-first (`created_at DESC, id DESC`).
- **Query Params:** `limit` (`1..100`, default `50`), `cursor` (opaque `nextCursor` string).
- **200 OK:** `{ "matchId": "demo", "messages": [...], "nextCursor": "<opaque|null>" }`

### `GET /api/matches/:id/commentary` *(Supporting)*
Reconnect recovery endpoint returning persisted commentary ordered by `seq ASC`.
- **Query Params:** `since` (default `0`), `limit` (`1..100`, default `50`).
- **200 OK:**
  ```json
  {
    "matchId": "demo",
    "commentary": [
      {
        "seq": 1,
        "cycleNumber": 1,
        "commentary": "Crisp four runs off Lachlan Price. Score is 4/0.",
        "source": "AI",
        "status": "GENERATED",
        "updatedAt": "2026-12-25T11:20:10.000Z"
      }
    ]
  }
  ```
  `source` is `"AI"` or `"TEMPLATE"`; `status` is `"PENDING"`, `"GENERATED"`, `"FALLBACK"`, or `"FAILED"`. Deterministic `TEMPLATE` fallback is **not** LLM-generated.

### `POST /api/matches/:id/ask` *(Bearer `FAN` / `ADMIN`)*
Grounded Q&A against authoritative PostgreSQL match statistics (`3` req / `60s` / `userId`).
- **Request:** `{ "question": "What is the current run rate?" }` (trimmed, `1..500` chars).
- **200 OK:**
  ```json
  {
    "answer": "Australia is currently 34 for 0 after 3.3 overs in the second innings.",
    "matchId": "demo",
    "cycleNumber": 7,
    "asOfSeq": 1612,
    "source": "AI",
    "supported": true
  }
  ```
  - `answer` *(top-level string, mandatory contract)* — grounded plain-text answer.
  - `source` — `"AI"` when generated and validated via Gemini, `"DATABASE"` on deterministic fallback or unsupported/injection refusal.
  - `supported` — `false` (HTTP `200`, zero Gemini quota consumed) for unsupported facts (weather, stadium attendance, toss, injuries, real-world players) or prompt-injection attempts.
- **Errors:** `400` invalid DTO, `401` guest, `404` unknown match, `429` rate limit (`Retry-After`).

### `GET /api/matches/:id/innings-summaries` *(Bonus G2 — P13.2 local, not yet deployed)*
Returns persisted innings summaries for a match cycle (defaults to current cycle), ordered by `inningsNumber ASC`.
- **Query Params:** `cycleNumber` *(optional positive safe integer)*.
- **200 OK:**
  ```json
  {
    "matchId": "demo",
    "cycleNumber": 14,
    "summaries": [
      {
        "matchId": "demo",
        "cycleNumber": 14,
        "inningsNumber": 1,
        "asOfSeq": 3180,
        "status": "FALLBACK",
        "source": "TEMPLATE",
        "summary": "India finished on 142/6 in 20.0 overs at 7.10 RR against Australia.",
        "highlights": ["...", "...", "..."],
        "statsSnapshot": { "...": "verified persisted innings stats" },
        "generatedAt": null,
        "updatedAt": "2026-12-26T10:00:00.000Z"
      }
    ]
  }
  ```
- **Errors:** `400` invalid `cycleNumber`, `404` unknown match.

### `POST /api/matches/:id/innings-summaries/:inningsNumber/generate` *(Bonus G2 — P13.2 local, not yet deployed)*
Requests an asynchronous AI upgrade for an already-completed innings (`inningsNumber` must be `1` or `2`; rate limit `3` / `60s` / `userId`). Never blocks HTTP on Gemini.
- **Request:** `{ "cycleNumber": 14 }`
- **202 Accepted (`outcome: "QUEUED"`):** Claimed for async generation; deterministic content remains readable until Gemini succeeds or falls back.
- **200 OK (`outcome: "ALREADY_GENERATED"` | `"ALREADY_PROCESSING"`):** Idempotent reuse when already AI-generated or actively claimed.
- **Errors:** `400` invalid `inningsNumber`/`cycleNumber`, `401` guest, `404` unknown match/innings, `409` innings not yet completed, `429` per-user rate limit (`3` / `60s` / `userId`, `Retry-After`), `503` rate-limiter saturation capacity reached (`Retry-After`; active restrictions are never evicted).
- **Note:** Automated grounding validation reduces hallucination risk heuristically; it cannot mathematically guarantee zero hallucinations.

### `GET /api/matches/:id/players` *(Bonus P13.3 local, not yet deployed)*
Returns both match squads ordered deterministically (`teamA`, `teamB`, players by `battingOrder ASC`), including players who have not yet batted or bowled. Reuses `MatchMetadataCacheService`; zero AI calls.
- **200 OK:** `{ "matchId": "demo", "teams": [{ "id": "...", "name": "India", "shortName": "IND", "players": [{ "id": "...", "name": "...", "role": "BATTER", "battingOrder": 1 }] }] }`
- **Errors:** `404` unknown match.

### `GET /api/matches/:id/players/:playerId/stats` *(Bonus P13.3 local, not yet deployed)*
Returns immutable snapshot-consistent batting and bowling statistics read via a single-statement PostgreSQL MVCC query scoped to the requested match, cycle, and innings scope, with `asOfSeq` set to the highest `seq` included in the snapshot (no match row locks; zero AI calls).
- **Query Params:** `cycleNumber` *(optional positive int; defaults to current cycle)*, `innings` *(`"1" | "2" | "match"`, default `"match"`)*.
- **Simulator semantics:** `ballsFaced` counts legal deliveries + `NO_BALL` (`WIDE` excluded); `batting.dotBalls` counts balls faced with `batterRuns === 0` (incl. wickets & 0-run no-balls); `bowling.dotBalls` counts `outcome === DOT`; `bowling.economy` uses `legalBalls` (not decimal overs). All recorded extras are wides/no-balls and all wickets are bowler-credited (no byes, leg-byes, or run-outs yet). Zero denominators always return `0`.
- **Errors:** `400` invalid UUID / `cycleNumber` / `innings`, `404` unknown match / player outside match squads / unknown cycle.

### `POST /api/matches/:id/players/:playerId/analysis` *(Bonus P13.3 local, not yet deployed)*
Generates grounded structured AI player analysis (`player-analysis-v1`) using the exact immutable snapshot fed to Gemini (`3` req / `60s` / `userId` shared across players and matches; `FAN` and `ADMIN` authorized).
- **Request:** `{ "cycleNumber": 14, "inningsScope": "match" }` *(both optional; no free-text prompt accepted; unexpected fields rejected with `400`)*.
- **200 OK:** `{ "matchId": "demo", "cycleNumber": 14, "inningsScope": "match", "asOfSeq": 3180, "source": "AI" | "DATABASE", "stats": { ... }, "analysis": { "overview": "...", "strengths": "...", "impact": "...", "areasForImprovement": "..." } }`
- **Caching & coalescing:** Bounded FIFO cache (`200` entries, `5 min` TTL for `AI` and immutable insufficient-data responses; transient failures/invalid outputs are **not** cached). Concurrent identical snapshot requests coalesce onto one provider execution (max `4` simultaneous new in-flight analyses).
- **Quota & fallback:** Uses `PLAYER_ANALYSIS` daily budget (`15/day`) inside the background minute tier (`12 - 2 = 10 RPM`, preserving the 2 mandatory interactive slots). Cache hits and insufficient-data responses consume `0` Gemini calls. Any failure or validation rejection returns `source: "DATABASE"` deterministic analysis.
- **Errors:** `400` invalid UUID/body/unexpected field, `401` guest, `404` unknown match/player/cycle, `429` per-user rate limit (`3` / `60s` / `userId`, `Retry-After`), `503` rate-limiter saturation capacity reached (`Retry-After`; active restrictions are never evicted).

### `GET /api/matches/:id/worm` *(Bonus P13.4 local, not yet deployed)*
Returns snapshot-consistent, read-only Worm Chart progression series for a match cycle (`0` Gemini calls, `0` DB writes, no new WS event).
- **Query Params:** `cycleNumber` *(optional positive safe integer; defaults to current cycle; duplicate/invalid values return `400`)*.
- **Snapshot & progression rules:**
  - Read via a single read-only `REPEATABLE READ` transaction (no `FOR UPDATE` locks) reusing `IDX_balls_over_lookup` and `MatchMetadataCacheService`.
  - Every innings starts with a synthetic origin point (`seq: null`, `legalBalls: 0`, `overs: "0.0"`, `runs: 0`, `wickets: 0`).
  - Horizontal axis uses `legalBallsAfter` (integer, never decimal overs); vertical axis uses `scoreAfter`. Illegal deliveries (`WIDE`/`NO_BALL`) share the current `legalBalls` coordinate while increasing `runs`.
  - Unique delivery identity is `seq`; unstarted innings 2 is omitted (matching simulator creation lifecycle); completed innings are never padded to 20 overs.
  - Wicket points carry `isWicket`, `wickets`, `batterName`, and `bowlerName` (no dismissal types invented).
- **Errors:** `400` invalid or duplicate `cycleNumber`, `404` unknown match or unknown cycle.
- **Note on abbreviated examples:** Any illustrative Worm Chart JSON payload showing only a subset of `points` omits intervening deliveries; real API responses include **every** persisted delivery in ascending `seq` order with no truncation or padding.
- **P13.5 live reconciliation contract (implemented locally in `AnalyticsPanel`):** Fetch `GET /worm` once, capture `asOfSeq`, buffer live balls arriving during load, then append incoming WS `ball` events matching `(matchId, cycleNumber)` with `seq > asOfSeq` (ignore duplicates, start innings 2 when first ball arrives, reset on cycle rollover, ignore stale REST responses arriving with lower `asOfSeq`).

---

## WebSocket API Reference

**Endpoint:** `/ws?matchId=<id>&since=<seq>` (native RFC 6455, no Socket.IO, no `/api` prefix).

- `matchId` *(required)* — duplicate or invalid format returns HTTP `400`; unknown match returns HTTP `404`.
- `since` *(optional, default `0`)* — non-negative safe integer. Negative, decimal, malformed, duplicate, or future (`since > latestSeq`) values return HTTP `400`.
- Browser `Origin` header must match `CORS_ORIGINS` (`403` otherwise). Native non-browser clients without `Origin` are permitted.
- Invalid paths (e.g., `/api/ws`, `/ws/`) return HTTP `404`.
- Client-to-server messages are disallowed (closed with `1008`).
- Heartbeat pings run every `WS_HEARTBEAT_INTERVAL_MS` (`30000ms`). Slow consumers exceeding `WS_MAX_BUFFERED_BYTES` (`1 MiB`) close with `1013`.

### Event Schemas

1. **`ball`** *(advances delivery replay cursor `seq`)*
   ```json
   {
     "type": "ball",
     "id": "<uuid>",
     "matchId": "demo",
     "cycleNumber": 1,
     "inningsNumber": 1,
     "seq": 25,
     "overNumber": 3,
     "deliveryInOver": 6,
     "overs": "4.0",
     "batterId": "<uuid>",
     "batterName": "Aarav Sharma",
     "bowlerId": "<uuid>",
     "bowlerName": "Lachlan Price",
     "outcome": "FOUR",
     "batterRuns": 4,
     "extraRuns": 0,
     "totalRuns": 4,
     "isLegal": true,
     "isWicket": false,
     "scoreAfter": 40,
     "wicketsAfter": 1,
     "legalBallsAfter": 24,
     "commentary": "Aarav Sharma scores four runs off Lachlan Price. Score moves to 40/1.",
     "commentarySource": "TEMPLATE",
     "commentaryStatus": "PENDING",
     "commentaryModel": null,
     "commentaryUpdatedAt": "2026-12-25T10:00:00.000Z",
     "createdAt": "2026-12-25T10:00:00.000Z"
   }
   ```

2. **`prediction_window`** *(non-ball; recover via `GET /predictions/window`)*
   ```json
   { "type": "prediction_window", "matchId": "demo", "cycleNumber": 1, "innings": 1, "over": 4, "isOpen": true }
   ```

3. **`leaderboard`** *(non-ball; recover via `GET /leaderboard`)*
   ```json
   { "type": "leaderboard", "matchId": "demo", "cycleNumber": 1, "leaderboard": [ ... ] }
   ```

4. **`chat`** *(non-ball; recover via `GET /chat`)*
   ```json
   { "type": "chat", "matchId": "demo", "message": { "id": "<uuid>", "matchId": "demo", "cycleNumber": 1, "user": { "id": "<uuid>", "name": "Cricket Fan" }, "text": "What a six!", "createdAt": "..." } }
   ```

5. **`commentary`** *(non-ball; recover via `GET /commentary`)*
   ```json
   { "type": "commentary", "matchId": "demo", "cycleNumber": 1, "seq": 25, "commentary": "Crisp four runs off Lachlan Price. Score is 40/1.", "source": "AI", "updatedAt": "2026-12-25T10:00:12.000Z" }
   ```

6. **`innings_summary`** *(P13.2 local, non-ball; does not advance delivery replay cursor `seq`; recover via `GET /innings-summaries`)*
   ```json
   {
     "type": "innings_summary",
     "matchId": "demo",
     "cycleNumber": 14,
     "inningsNumber": 1,
     "asOfSeq": 3180,
     "status": "GENERATED",
     "source": "AI",
     "summary": "India finished on 142/6 in 20.0 overs at 7.10 RR against Australia.",
     "highlights": ["...", "...", "..."],
     "updatedAt": "2026-12-26T10:00:12.000Z"
   }
   ```

Only `ball` events advance a client's `since` cursor.

---

## Example Integration (JavaScript)

```js
const API = 'http://localhost:3000/api';
const WS_BASE = 'ws://localhost:3000/ws';

// 1. Login and use Bearer token
const { token } = await fetch(`${API}/auth/login`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: 'fan@example.com', password: 'StrongPassword123!' }),
}).then((r) => r.json());

const answer = await fetch(`${API}/matches/demo/ask`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
  body: JSON.stringify({ question: 'What is the current score?' }),
}).then((r) => r.json());
console.log(answer.answer);

// 2. Connect native WebSocket and recover missed deliveries on reconnect
let lastSeq = 0;
function connect() {
  const ws = new WebSocket(`${WS_BASE}?matchId=demo&since=${lastSeq}`);
  ws.onmessage = (event) => {
    const data = JSON.parse(event.data);
    if (data.type === 'ball' && data.seq > lastSeq) {
      lastSeq = data.seq;
      console.log(`Seq #${data.seq}: ${data.scoreAfter}/${data.wicketsAfter} (${data.overs})`);
    }
  };
  ws.onclose = () => setTimeout(connect, 1000);
}
connect();
```
