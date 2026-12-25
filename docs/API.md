# Krikbuzz Live — API Contract

Base URL (local development): `http://localhost:3000/api`
Interactive OpenAPI / Swagger UI: `http://localhost:3000/api/docs`

> **Phase P1 Notice:** Only `GET /api/health` is currently implemented. All other endpoints below are **planned contracts** for subsequent phases and intentionally return `404 Not Found` until implemented.

## Endpoint Summary

| Method | Path | Auth | Status |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | **Implemented (P1)** |
| `POST` | `/api/auth/signup` | Public | Planned (P2) |
| `POST` | `/api/auth/login` | Public | Planned (P2) |
| `GET` | `/api/matches` | Public / Bearer | Planned (P3) |
| `GET` | `/api/matches/:id/balls?since=<seq>` | Public / Bearer | Planned (P3) |
| `WS` | `/ws?matchId=<id>&since=<seq>` | Optional / Token | Planned (P3) |
| `POST` | `/api/matches/:id/predictions` | Bearer (`fan` / `admin`) | Planned (P4) |
| `GET` | `/api/matches/:id/leaderboard` | Public / Bearer | Planned (P4) |
| `POST` | `/api/matches/:id/chat` | Bearer (`fan` / `admin`) | Planned (P4/P5) |
| `POST` | `/api/matches/:id/ask` | Bearer / Public (TBD in P5) | Planned (P5) |
| `POST` | `/api/matches/:id/simulate` | Bearer (`admin` only) | Planned (P3) |

---

## Global Conventions

### Authentication
Protected endpoints use Bearer JWT tokens:
```http
Authorization: Bearer <token>
```

### Standard Error Format
All HTTP errors returned by the global exception filter follow this shape (stack traces and internal details are never exposed in production):
```json
{
  "statusCode": 404,
  "error": "Not Found",
  "message": "Cannot GET /api/example",
  "path": "/api/example",
  "timestamp": "2026-12-25T10:30:00.000Z"
}
```

---

## Implemented Endpoints (Phase P1)

### `GET /api/health`
Public liveness probe. Exempt from rate limiting.

**Response `200 OK`:**
```json
{
  "status": "ok"
}
```

---

## Planned Endpoints (Not Implemented Yet)

### `POST /api/auth/signup` *(Planned)*
Register a new fan account.

**Request Body:**
```json
{
  "email": "fan@example.com",
  "password": "StrongPassword123!",
  "name": "Virat Fan"
}
```

**Response `201 Created`:**
```json
{
  "token": "<jwt>",
  "user": {
    "id": "<uuid>",
    "email": "fan@example.com",
    "name": "Virat Fan",
    "role": "fan"
  }
}
```

### `POST /api/auth/login` *(Planned)*
Authenticate an existing user.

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
  "token": "<jwt>",
  "user": {
    "id": "<uuid>",
    "email": "fan@example.com",
    "name": "Virat Fan",
    "role": "fan"
  }
}
```

### `GET /api/matches` *(Planned)*
List available cricket matches and their current status/scores.

### `GET /api/matches/:id/balls?since=<seq>` *(Planned)*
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

### `POST /api/matches/:id/predictions` *(Planned)*
Submit a runs-per-over prediction for an upcoming over. Allowed buckets: `"0-5"`, `"6-10"`, `"11+"`.

**Request Body:**
```json
{
  "innings": 1,
  "over": 5,
  "bucket": "6-10"
}
```

### `GET /api/matches/:id/leaderboard` *(Planned)*
Return ranked prediction leaderboard entries for the match.

### `POST /api/matches/:id/chat` *(Planned)*
Submit a fan chat message for the match.

**Request Body:**
```json
{
  "text": "What a cover drive!"
}
```

**Moderation Rule:**
- Abusive or unsafe messages are rejected with **HTTP `422 Unprocessable Entity`**.

### `POST /api/matches/:id/ask` *(Planned)*
Ask a natural-language question about the match. Answers are grounded in backend-computed PostgreSQL statistics.

**Request Body:**
```json
{
  "question": "What is the current run rate?"
}
```

**Response `200 OK`:**
```json
{
  "answer": "..."
}
```

### `POST /api/matches/:id/simulate` *(Planned — Admin Only)*
Trigger or control the automatic ball-by-ball match simulator. Requires a valid Bearer JWT with role `admin`.
