# Krikbuzz Live — API Contract

Base URL (local development): `http://localhost:3000/api`
Interactive OpenAPI / Swagger UI: `http://localhost:3000/api/docs`

> **Phase P7 Status:** Health, authentication, matches, ball history replay, admin simulation, native WebSocket broadcasting (`/ws`), over predictions/settlement/leaderboard, persistent fan chat with Gemini AI moderation, **quota-aware batched AI ball-by-ball commentary, and grounded Ask the Match Q&A** are **implemented**. Full frontend match centre UI and optional innings summaries are **planned** for Phase P8.

## Endpoint Summary

| Method | Path | Auth / Role | Status |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | **Implemented (P1)** |
| `POST` | `/api/auth/signup` | Public (5 req/min/IP) | **Implemented (P2)** |
| `POST` | `/api/auth/login` | Public (10 req/min/IP) | **Implemented (P2)** |
| `GET` | `/api/auth/me` | Bearer (authenticated) | **Implemented (P2 — supporting)** |
| `GET` | `/api/matches` | Public | **Implemented (P3)** |
| `GET` | `/api/matches/:id` | Public | **Implemented (P3 — supporting)** |
| `GET` | `/api/matches/:id/balls?since=<seq>` | Public | **Implemented (P3)** |
| `POST` | `/api/matches/:id/simulate` | Bearer (`ADMIN` only) | **Implemented (P3)** |
| `WS` | `/ws?matchId=<id>&since=<seq>` | Public (native RFC 6455) | **Implemented (P4)** |
| `POST` | `/api/matches/:id/predictions` | Bearer (`FAN` only) | **Implemented (P5)** |
| `GET` | `/api/matches/:id/predictions/window` | Public | **Implemented (P5 — supporting)** |
| `GET` | `/api/matches/:id/predictions/me` | Bearer (authenticated) | **Implemented (P5 — supporting)** |
| `GET` | `/api/matches/:id/leaderboard` | Public | **Implemented (P5)** |
| `POST` | `/api/matches/:id/chat` | Bearer (`FAN` / `ADMIN`, 5/10s/user) | **Implemented (P6)** |
| `GET` | `/api/matches/:id/chat` | Public | **Implemented (P6 — supporting)** |
| `GET` | `/api/matches/:id/commentary?since=&limit=` | Public | **Implemented (P7 — supporting)** |
| `POST` | `/api/matches/:id/ask` | Bearer (`FAN` / `ADMIN`, 3/60s/user) | **Implemented (P7)** |

---

## Global Conventions

### Authentication
Protected endpoints require Bearer JWT tokens (HS256):
```http
Authorization: Bearer <token>
```
- Payload: `{ sub: "<user-uuid>", role: "FAN" | "ADMIN" }`.
- Server always checks that the user still exists in PostgreSQL and resolves authorization from the **current database role**.
- Missing/invalid/expired/forged tokens → `401 Unauthorized`. Wrong role → `403 Forbidden`.

---

## Implemented Endpoints

### `GET /api/health`
Public liveness probe. Exempt from rate limiting. Returns exact `{"status":"ok"}`.

### `POST /api/auth/signup`
Register a new `FAN` account (5 req/min/IP). Returns HTTP `201` with `{ token, user }`. Rejects duplicate email (`409`), role/passwordHash injection (`400`), passwords < 8 chars or > 72 UTF-8 bytes (`400`).

### `POST /api/auth/login`
Authenticate (10 req/min/IP). Returns HTTP `200` with `{ token, user }`. Unknown email and wrong password return identical HTTP `401` `"Invalid email or password"`.

### `GET /api/auth/me` *(Supporting)*
Returns `{ id, name, email, role }` for a valid Bearer token (`401` otherwise).

### `GET /api/matches`
Public endpoint returning all available matches (including always-live `demo`) with current score, overs (string, e.g. `"4.2"`), run rates, target, and latest integer sequence number.

**Response `200 OK`:**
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
Returns a single `MatchSummaryDto` object or HTTP `404` if not found.

### `GET /api/matches/:id/balls?since=<seq>`
Exact assignment replay endpoint. Returns **every** persisted delivery with `seq > since` ordered by `seq ASC`, including deliveries from previous match cycles. Never truncates or limits the replay response.

- `since` defaults to `0` when omitted.
- Negative, decimal, scientific-notation, non-numeric, empty, or unsafe integer values return HTTP `400`.
- Unknown match returns HTTP `404`.
- No newer deliveries returns `{"balls":[]}`.

**Response `200 OK`:**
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

### `POST /api/matches/:id/simulate` *(ADMIN only)*
Triggers one additional simulated delivery using the same canonical transactional delivery processor as the automatic scheduler.
- Guest → `401 Unauthorized`
- `FAN` → `403 Forbidden`
- Unknown match → `404 Not Found`
- Clients cannot supply arbitrary runs, wickets, or sequence numbers.

**Response `200 OK`:**
```json
{
  "ball": { "...BallDto..." },
  "match": { "...MatchSummaryDto..." }
}
```

### `WS /ws?matchId=<id>&since=<seq>` *(Implemented — Native RFC 6455, no Socket.IO)*
Attached directly to the NestJS HTTP server on the same port (no `/api` prefix). Supports `wss://` automatically behind TLS termination.

**Query Parameters:**
- `matchId` *(required)*: Match public ID (e.g. `demo`). Duplicates/invalid formats → HTTP `400`; unknown match → HTTP `404`.
- `since` *(optional, default `0`)*: Non-negative safe integer replay cursor. Negative, decimal, malformed, duplicate, or future (`since > latestSeq`) values → HTTP `400`.
- Browser `Origin` header is validated against `CORS_ORIGINS` (`403` if disallowed). Non-browser native clients with no `Origin` header are allowed.
- Invalid paths (e.g. `/api/ws`, `/ws/`) → HTTP `404`.

**Ball Event Payload (exact flat JSON, top-level integer `seq`):**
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
  "createdAt": "2026-12-25T10:00:00.000Z"
}
```
- Replays every persisted delivery with `seq > since` in ascending order before transitioning atomically to live broadcasts.
- Does not accept client-to-server commands or ball events (closed with `1008`).

### `POST /api/matches/:id/predictions` *(Implemented — `FAN` only)*
Submit a runs-per-over prediction for the next eligible **zero-based** over (`0` = 1st over, `19` = 20th over). Frontend displays `over + 1`.
- Request: `{ "innings": 1, "over": 7, "bucket": "6-10" }` (optional `cycleNumber` guards against stale submissions across match restarts; defaults to current cycle when omitted).
- Predictions are **immutable** (no edit/delete endpoints). One prediction per user per `(match, cycle, innings, over)`.
- Locks immediately when the first delivery of the target over commits (including wides/no-balls), serialized by the same `matches` row `FOR UPDATE` lock as delivery processing.
- Response `201 Created`: `{ id, matchId, cycleNumber, innings, over, bucket, status, actualRuns, actualBucket, points, settledAt, createdAt }`.
- Errors: `400` invalid DTO/bucket, `401` guest, `403` ADMIN, `404` unknown match, `409` duplicate / closed window / stale cycle / ineligible over.

### `GET /api/matches/:id/predictions/window` *(Supporting — Public)*
Returns authoritative eligibility: `{ matchId, cycleNumber, innings, over, isOpen, allowedBuckets }`.

### `GET /api/matches/:id/predictions/me?cycleNumber=<n>` *(Supporting — Bearer)*
Returns only the authenticated user's predictions for the current (or specified) cycle.

### `GET /api/matches/:id/leaderboard?cycleNumber=<n>` *(Implemented — Public)*
SQL-aggregated cycle leaderboard (`SUM` + conditional counts over `SETTLED` predictions only; `CANCELLED` and `PENDING` excluded from points). Never exposes email or `passwordHash`.
- Tie-breaking: `points DESC, correctPredictions DESC, name ASC, userId ASC`.
- Real-time WS events (`leaderboard`, `prediction_window`) do **not** advance the ball `seq` cursor and are not replayed on reconnect — clients refetch REST state on reconnect.

### `POST /api/matches/:id/chat` *(Implemented — Bearer `FAN` / `ADMIN`)*
Submits a fan chat message for AI moderation (Google Gemini free tier, `@google/genai`). Maximum **5 submission attempts per authenticated user per rolling 10-second window** (across all matches).
- Request: `{ "text": "What a brilliant six!" }` (trimmed, non-empty, max 500 chars).
- Response `201 Created`: `{ id, matchId, cycleNumber, user: { id, name }, text, createdAt }` (broadcast via WS `type: "chat"` only after commit).
- Errors: `400` invalid DTO, `401` guest, `404` unknown match, `422` rejected by AI moderation (never persisted/broadcast), `429` rate limit exceeded (includes `Retry-After`), `503` moderation temporarily unavailable (missing key, timeout, quota, malformed output — fail-closed, never silently approved).

### `GET /api/matches/:id/chat?limit=<1..100>&cursor=<opaque>` *(Supporting — Public)*
Returns recent approved messages ordered newest-first (`created_at DESC, id DESC`) with composite cursor pagination (`nextCursor`). Default `limit` is `50`, max `100`. Never exposes emails or `passwordHash`. Messages persist across match cycles.
- WS `chat` events are ephemeral notifications and never advance the ball replay cursor; clients refresh recent history on reconnect and deduplicate by message `id`.

### `GET /api/matches/:id/commentary?since=<seq>&limit=<1..100>` *(Supporting — Public)*
Returns persisted commentary lines ordered by `seq ASC` for reconnect recovery. Each ball immediately receives deterministic `TEMPLATE` commentary on commit (`commentaryStatus: "PENDING"`), and the asynchronous batched Gemini worker updates eligible recent balls to `commentarySource: "AI"` (`commentaryStatus: "GENERATED"`). When quota or Gemini is unavailable, `TEMPLATE` fallback commentary is preserved (`commentaryStatus: "FALLBACK"`).
- **Note:** Deterministic `TEMPLATE` fallback commentary is **not** LLM-generated and does not satisfy a strict per-ball LLM commentary requirement under free-tier quotas.
- Real-time WS `type: "commentary"` events (`{ type: "commentary", matchId, cycleNumber, seq, commentary, source, updatedAt }`) never advance the ball `seq` replay cursor.

### `POST /api/matches/:id/ask` *(Implemented — Bearer `FAN` / `ADMIN`)*
Grounded Q&A over authoritative PostgreSQL match statistics with optional Gemini phrasing (`gemini-3.5-flash-lite`). Maximum **3 questions per authenticated user per rolling 60-second window**.
- Request: `{ "question": "What is the current score?" }` (trimmed, non-empty, max 500 chars).
- Response `200 OK`:
  ```json
  {
    "answer": "AUS are 34/0 after 3.3 overs in the second innings.",
    "matchId": "demo",
    "cycleNumber": 7,
    "asOfSeq": 1612,
    "source": "AI",
    "supported": true
  }
  ```
- Errors: `400` invalid DTO, `401` guest, `404` unknown match, `429` rate limit exceeded (includes `Retry-After`).
- Unsupported questions (stadium attendance, weather, umpires, toss, injuries, real-world players) and prompt-injection attempts return HTTP `200` with `supported: false` and `source: "DATABASE"` without consuming Gemini quota.
- If Gemini is unavailable, over quota, times out, or fails strict numeric grounding validation, the endpoint falls back cleanly to a verified deterministic `DATABASE` answer.
- Responses are cached in a bounded in-memory snapshot cache (max 200 entries) keyed by `(matchId, cycleNumber, asOfSeq, normalizedQuestion)`.

---

## Planned Endpoints / Features (Not Implemented Yet)
- Full frontend match centre UI (Phase P8).
- Optional AI innings summaries (stretch feature after mandatory deployment).
