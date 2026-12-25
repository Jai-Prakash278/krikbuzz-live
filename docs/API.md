# Krikbuzz Live — API Contract

Base URL (local development): `http://localhost:3000/api`
Interactive OpenAPI / Swagger UI: `http://localhost:3000/api/docs`

> **Phase P4 Status:** Health, authentication, matches, ball history replay, admin simulation, and **native WebSocket broadcasting + ordered reconnect replay (`/ws`)** are **implemented**. Predictions, leaderboard, fan chat, and Gemini AI Q&A are **planned** for subsequent phases.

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
| `POST` | `/api/matches/:id/predictions` | Bearer (`FAN` only) | Planned (P5) |
| `GET` | `/api/matches/:id/leaderboard` | Public | Planned (P5) |
| `POST` | `/api/matches/:id/chat` | Bearer (authenticated) | Planned (P6) |
| `POST` | `/api/matches/:id/ask` | Bearer (authenticated) | Planned (P7) |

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

---

## Planned Endpoints (Not Implemented Yet)
- `POST /api/matches/:id/predictions` (`FAN` only) — `{ innings, over, bucket: "0-5" | "6-10" | "11+" }`.
- `GET /api/matches/:id/leaderboard` (Public) — Ranked prediction leaderboard.
- `POST /api/matches/:id/chat` (Authenticated) — `{ text }`; abusive messages return HTTP `422`.
- `POST /api/matches/:id/ask` (Authenticated) — `{ question }`; returns `{ answer: "..." }`.
