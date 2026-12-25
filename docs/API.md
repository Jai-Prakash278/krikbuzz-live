# Krikbuzz Live — API Contract

Base URL (local development): `http://localhost:3000/api`
Interactive OpenAPI / Swagger UI: `http://localhost:3000/api/docs`

> **Phase P2 Status:** `GET /api/health`, `POST /api/auth/signup`, `POST /api/auth/login`, and supporting `GET /api/auth/me` are **implemented**. All match, simulator, WebSocket, prediction, leaderboard, chat, and Gemini AI endpoints are **planned** and intentionally not implemented yet.

## Endpoint Summary

| Method | Path | Auth / Role | Status |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | **Implemented (P1)** |
| `POST` | `/api/auth/signup` | Public (5 req/min/IP) | **Implemented (P2)** |
| `POST` | `/api/auth/login` | Public (10 req/min/IP) | **Implemented (P2)** |
| `GET` | `/api/auth/me` | Bearer (any authenticated user) | **Implemented (P2 — supporting)** |
| `GET` | `/api/matches` | Public | Planned (P3) |
| `GET` | `/api/matches/:id/balls?since=<seq>` | Public | Planned (P3) |
| `WS` | `/ws?matchId=<id>&since=<seq>` | Optional / Token | Planned (P3) |
| `POST` | `/api/matches/:id/predictions` | Bearer (`FAN` only) | Planned (P4) |
| `GET` | `/api/matches/:id/leaderboard` | Public | Planned (P4) |
| `POST` | `/api/matches/:id/chat` | Bearer (authenticated) | Planned (P4/P5) |
| `POST` | `/api/matches/:id/ask` | Bearer (authenticated) | Planned (P5) |
| `POST` | `/api/matches/:id/simulate` | Bearer (`ADMIN` only) | Planned (P3) |

---

## Global Conventions

### Authentication
Protected endpoints require Bearer JWT tokens (signed with HS256):
```http
Authorization: Bearer <token>
```
- Payload contains `{ sub: "<user-uuid>", role: "FAN" | "ADMIN" }`.
- Server always verifies the user still exists in PostgreSQL and resolves authorization from the **current database role**.
- Missing, invalid, expired, or forged tokens return HTTP `401 Unauthorized`.
- Valid authentication without required role returns HTTP `403 Forbidden`.

### Standard Error Format
All HTTP errors returned by the global exception filter follow this shape (stack traces and internal details are never exposed in production):
```json
{
  "statusCode": 401,
  "error": "Unauthorized",
  "message": "Invalid email or password",
  "path": "/api/auth/login",
  "timestamp": "2026-12-25T10:30:00.000Z"
}
```

---

## Implemented Endpoints

### `GET /api/health`
Public liveness probe. Exempt from rate limiting.

**Response `200 OK`:**
```json
{
  "status": "ok"
}
```

### `POST /api/auth/signup`
Register a new `FAN` account. Rate limit: 5 requests/minute/IP (configurable via `SIGNUP_THROTTLE_LIMIT` and `SIGNUP_THROTTLE_TTL_MS`).

- Email is trimmed, lowercased, and unique at the database level.
- Name is trimmed and required (max 100 chars).
- Password must be at least 8 characters and at most 72 UTF-8 bytes (bcrypt limit).
- Public signup always assigns role `FAN`. Sending `role`, `passwordHash`, or unexpected fields returns HTTP `400`.
- Duplicate email (including case-insensitive and concurrent duplicates) returns HTTP `409 Conflict`.

**Request Body:**
```json
{
  "email": "fan@example.com",
  "password": "StrongPassword123!",
  "name": "Cricket Fan"
}
```

**Response `201 Created`:**
```json
{
  "token": "<jwt-access-token>",
  "user": {
    "id": "<uuid>",
    "name": "Cricket Fan",
    "email": "fan@example.com",
    "role": "FAN"
  }
}
```

### `POST /api/auth/login`
Authenticate an existing account. Rate limit: 10 requests/minute/IP (configurable via `LOGIN_THROTTLE_LIMIT` and `LOGIN_THROTTLE_TTL_MS`).

- Email is trimmed and lowercased before lookup.
- Unknown email and wrong password return HTTP `401` with the identical generic message `"Invalid email or password"`.

**Request Body:**
```json
{
  "email": "fan@example.com",
  "password": "StrongPassword123!"
}
```

**Response `200 OK`:**
```json
{
  "token": "<jwt-access-token>",
  "user": {
    "id": "<uuid>",
    "name": "Cricket Fan",
    "email": "fan@example.com",
    "role": "FAN"
  }
}
```

### `GET /api/auth/me` *(Supporting endpoint — not assignment-mandated)*
Restores the currently authenticated user profile for future frontend auth state initialization.

**Headers:** `Authorization: Bearer <jwt-access-token>`

**Response `200 OK`:**
```json
{
  "id": "<uuid>",
  "name": "Cricket Fan",
  "email": "fan@example.com",
  "role": "FAN"
}
```

---

## Planned Endpoints (Not Implemented Yet)

### `GET /api/matches` *(Planned — Public)*
List available cricket matches and their current status/scores.

### `GET /api/matches/:id/balls?since=<seq>` *(Planned — Public)*
Fetch persisted ball-by-ball history in ascending `seq` order. When `since` is supplied, return only deliveries with `seq > since`.

**Response `200 OK`:**
```json
{
  "balls": [
    {
      "seq": 1,
      "innings": 1,
      "over": 0,
      "ballInOver": 1,
      "runs": 4,
      "isWicket": false
    }
  ]
}
```

### WebSocket `/ws?matchId=<id>&since=<seq>` *(Planned)*
Native `ws` endpoint. Replays missed balls with `seq > since` in ascending order, then streams live updates.

**Ball Event Payload:**
```json
{
  "type": "ball",
  "seq": 2,
  "matchId": "<id>",
  "innings": 1,
  "over": 0,
  "ballInOver": 2,
  "runs": 1,
  "isWicket": false
}
```

### `POST /api/matches/:id/predictions` *(Planned — `FAN` only)*
Submit a runs-per-over prediction for an upcoming over. Allowed buckets: `"0-5"`, `"6-10"`, `"11+"`.

### `GET /api/matches/:id/leaderboard` *(Planned — Public)*
Return ranked prediction leaderboard entries for the match.

### `POST /api/matches/:id/chat` *(Planned — Authenticated)*
Submit a fan chat message `{ text }`. Abusive messages return **HTTP `422 Unprocessable Entity`**.

### `POST /api/matches/:id/ask` *(Planned — Authenticated)*
Ask a natural-language question `{ question }`. Returns `{ answer: "..." }` grounded in backend-computed PostgreSQL statistics.

### `POST /api/matches/:id/simulate` *(Planned — `ADMIN` only)*
Trigger or control the automatic ball-by-ball match simulator. Requires Bearer JWT with role `ADMIN`.
