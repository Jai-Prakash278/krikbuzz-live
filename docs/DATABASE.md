# Krikbuzz Live — Database Reference

## 1. Overview

- **Engine:** PostgreSQL 17 (`postgres:17-alpine` locally via Docker Compose on `127.0.0.1:5433`; Neon Free Tier PostgreSQL in production with strict TLS `ssl: { rejectUnauthorized: true }`).
- **Connection Pool (P12.5.3):** Conservative configurable defaults via `database.config.ts` / `app.module.ts`: `DB_POOL_MAX=15`, `DB_CONNECTION_TIMEOUT_MS=8000`, `DB_IDLE_TIMEOUT_MS=30000`, `keepAlive: true`, `keepAliveInitialDelayMillis: 10000`.
- **ORM:** TypeORM `0.3.31` with parameterized queries everywhere.
- **Schema Management:** Strictly migration-driven (`synchronize: false` in `app.module.ts`, `data-source.ts`, and `seed-admin.ts`).
- **Database Isolation:** Local dev database `krikbuzz_live`; automated tests target `krikbuzz_live_test` and assert `SELECT current_database()` before destructive cleanup.

---

## 2. Entity Relationship Diagram

```mermaid
erDiagram
  users ||--o{ predictions : "submits"
  users ||--o{ chat_messages : "posts"
  teams ||--o{ players : "has squad"
  teams ||--o{ matches : "team_a / team_b / winner"
  matches ||--o{ innings : "contains"
  matches ||--o{ balls : "records"
  matches ||--o{ predictions : "targets"
  matches ||--o{ chat_messages : "scopes"
  matches ||--o{ innings_summaries : "summarizes"
  innings ||--o| innings_summaries : "has summary"
  innings ||--o{ balls : "contains"
  players ||--o{ balls : "batter / bowler"
  teams ||--o{ innings : "batting / bowling"

  users {
    uuid id PK
    varchar name
    varchar email UK
    varchar password_hash
    enum role
  }
  teams {
    uuid id PK
    varchar name UK
    varchar short_name UK
  }
  players {
    uuid id PK
    uuid team_id FK
    varchar name
    enum role
    int batting_order
  }
  matches {
    varchar id PK
    uuid team_a_id FK
    uuid team_b_id FK
    enum format
    enum status
    int current_cycle
    int current_innings_number
    int last_seq
    int max_overs
    uuid winner_team_id FK
    varchar result_summary
  }
  innings {
    uuid id PK
    varchar match_id FK
    int cycle_number
    int innings_number
    uuid batting_team_id FK
    uuid bowling_team_id FK
    int total_runs
    int wickets
    int legal_balls
    int extras
    int target_runs
    boolean free_hit_pending
    enum status
  }
  balls {
    uuid id PK
    varchar match_id FK
    int cycle_number
    uuid innings_id FK
    int innings_number
    int seq
    int over_number
    int delivery_in_over
    uuid batter_id FK
    uuid bowler_id FK
    enum outcome
    int total_runs
    boolean is_legal
    boolean is_wicket
    int score_after
    int wickets_after
    int legal_balls_after
    text commentary
    enum commentary_source
    enum commentary_status
    int commentary_attempts
  }
  predictions {
    uuid id PK
    uuid user_id FK
    varchar match_id FK
    int cycle_number
    int innings_number
    int over_number
    enum bucket
    enum status
    int actual_runs
    enum actual_bucket
    int points
  }
  chat_messages {
    uuid id PK
    varchar match_id FK
    uuid user_id FK
    int cycle_number
    varchar text
    enum moderation_status
    varchar moderation_provider
  }
  ai_quota_usage {
    date usage_date PK
    varchar purpose PK
    int used_count
  }
  innings_summaries {
    uuid id PK
    varchar match_id FK
    uuid innings_id FK
    int cycle_number
    int innings_number
    int as_of_seq
    enum status
    enum source
    text summary
    jsonb highlights
    jsonb stats_snapshot
    uuid processing_token
    timestamptz lease_expires_at
    int attempts
  }
```

---

## 3. Table Reference

| Table | Primary Key | Key Constraints & Foreign Keys | Indexes |
| --- | --- | --- | --- |
| `users` | `id` (`uuid`) | `UQ_users_email` (`email` ≤ 254, normalized); `role` (`FAN`, `ADMIN`, default `FAN`); `password_hash` excluded from normal queries (`select: false`) | PK + `UQ_users_email` |
| `teams` | `id` (`uuid`) | `UQ_teams_name`, `UQ_teams_short_name` | PK + unique constraints |
| `players` | `id` (`uuid`) | `FK_players_team_id` (`RESTRICT`); `UQ_players_team_batting_order`, `UQ_players_team_name`; `CHK_players_batting_order` (`1..11`) | PK + unique constraints |
| `matches` | `id` (`varchar(50)`, e.g. `demo`) | `FK_matches_team_a_id`, `team_b_id` (`RESTRICT`), `winner_team_id` (`SET NULL`); `CHK` non-negative `last_seq`, `current_cycle >= 1`, `current_innings_number IN (1, 2)`, `max_overs >= 1` | PK |
| `innings` | `id` (`uuid`) | `UQ_innings_match_cycle_number` (`match_id`, `cycle_number`, `innings_number`); FKs to `matches`, `teams`, `players`; `CHK` non-negative runs/extras/legal balls, `wickets 0..10`, `target_runs >= 1` | `IDX_innings_match_cycle` (`match_id`, `cycle_number`) |
| `balls` | `id` (`uuid`) | `UQ_balls_match_seq` (`match_id`, `seq`); FKs to `matches`, `innings`, `players` (`RESTRICT`); `CHK` non-negative runs/score/`legal_balls_after`/`commentary_attempts`, `seq >= 1`, `over_number >= 0`, `wickets_after 0..10`; `commentary_source` (`TEMPLATE`, `AI`), `commentary_status` (`PENDING`, `GENERATED`, `FALLBACK`, `FAILED`) | `IDX_balls_match_cycle_innings`, `IDX_balls_over_lookup`, `IDX_balls_commentary_worker` (`match_id`, `commentary_status`, `created_at DESC`) |
| `predictions` | `id` (`uuid`) | `UQ_predictions_user_match_cycle_innings_over`; FKs to `users`, `matches` (`RESTRICT`); `CHK` `over_number 0..19`, `points IN (0, 3, 10)`, `CHK_predictions_status_consistency` (enforces exact nullability for `PENDING` / `SETTLED` / `CANCELLED`) | `IDX_predictions_settlement`, `IDX_predictions_user_history`, `IDX_predictions_leaderboard` |
| `chat_messages` | `id` (`uuid`) | FKs to `matches`, `users` (`RESTRICT`); `moderation_status` enum `'APPROVED'` only; `CHK_chat_messages_text_nonempty` (`1..500` trimmed) | `IDX_chat_messages_match_history` (`match_id`, `created_at DESC`, `id` DESC), `IDX_chat_messages_user_recent` |
| `ai_quota_usage` | (`usage_date`, `purpose`) | Composite PK; `CHK_ai_quota_used_count` (`used_count >= 0`); `usage_date` uses `America/Los_Angeles` date | Composite PK |
| `innings_summaries` *(P13.2 — local, not yet deployed)* | `id` (`uuid`) | `UQ_innings_summaries_match_cycle_innings` (`match_id`, `cycle_number`, `innings_number`); FKs to `matches`, `innings` (`RESTRICT`); `status` (`PENDING`, `PROCESSING`, `GENERATED`, `FALLBACK`, `FAILED`); `source` (`TEMPLATE`, `AI`); `CHK` exactly 3 highlights, non-empty summary, valid status/source combinations (allows `TEMPLATE` during `PROCESSING`) | `IDX_innings_summaries_worker_poll` (partial index for `PENDING`/`PROCESSING` recovery) |

---

## 4. Critical Integrity Rules

- **Unique normalized email:** Trimmed and lowercased before storage and lookup; concurrent duplicate signups fall back to PostgreSQL `23505` mapped to HTTP `409`.
- **Unique match sequence:** `(match_id, seq)` prevents duplicate deliveries even under concurrent admin + scheduler calls. `last_seq` never resets across match cycles.
- **One innings per cycle number:** `(match_id, cycle_number, innings_number)`.
- **One prediction per user per over:** `(user_id, match_id, cycle_number, innings_number, over_number)`.
- **Prediction status consistency:** Database check constraint forbids `PENDING` rows with points, `SETTLED` rows missing `actual_runs`/`actual_bucket`/`points`/`settled_at`, or `CANCELLED` rows with points.
- **Approved-only public chat:** Rejected/abusive content is never inserted into `chat_messages`.
- **Atomic AI quota reservations:** `UPDATE ... WHERE used_count < budget RETURNING used_count` inside a short transaction prevents concurrent bursts from exceeding daily budgets.

---

## 5. Transaction Boundaries & Lock Ordering

| Operation | Transaction / Locking | Rollback & Event Rule |
| --- | --- | --- |
| Demo match initialization | Advisory lock prevents concurrent startup duplicates | Idempotent; existing progress never reset |
| Delivery processing | `SELECT matches FOR UPDATE` → ball insert → innings update → prediction settlement/cancel → match update | `BallCommittedEvent`, `prediction_window`, `leaderboard` emitted **only after commit** |
| Prediction submission | Same `SELECT matches FOR UPDATE` → cycle & eligibility check → insert `PENDING` | Shared row lock eliminates prediction-vs-first-ball race |
| AI quota reservation | Short atomic tx updating `purpose` row and `TOTAL` row (rolls back `purpose` if `TOTAL` hits cap) | Lock released **before** outbound Gemini HTTP call |
| Chat persistence | Insert approved message after moderation completes | `type: "chat"` broadcast **only after commit** |
| Commentary persistence | Update `balls` row `WHERE commentary_status IN ('PENDING', 'FALLBACK')` after Gemini returns | Prevents stale worker overwriting valid `AI` commentary; broadcasts post-commit |
| Innings summary job claiming *(P13.2)* | Atomic `WITH target AS (... FOR UPDATE SKIP LOCKED) UPDATE ... SET processing_token, lease_expires_at` | Lock released **before** Gemini call; completion/fallback writes fenced by `processing_token` and `source <> 'AI'` (prevents duplicate active processing and stale writes, not exactly-once external provider calls across hard crashes) |

---

## 6. Indexing Strategy, Query Optimization & Verified `EXPLAIN` Plans

In Phase P12.5.3, `DeliveryProcessorService` replaced both unindexed `WHERE innings_id = ...` ball queries with composite-index lookups on `(match_id, cycle_number, innings_number[, over_number])`. Semantic equivalence is guaranteed by `UQ_innings_match_cycle_number` (`UNIQUE (match_id, cycle_number, innings_number)`), requiring **zero database schema migrations**.

Measured locally via `EXPLAIN (ANALYZE, BUFFERS)` on `krikbuzz_live` (`7,736` ball rows across `32` cycles):

| Query | Before (`innings_id`) | After (Composite Index) | Buffer Reads | Exec Time |
| --- | --- | --- | ---: | ---: |
| Over delivery count | `Seq Scan on balls` (`7,733` removed, cost `416.97`) | `Index Only Scan using "IDX_balls_over_lookup"` (cost `4.34`) | `303 → 4` (**75× fewer**) | `1.040ms → 0.078ms` (**13.3× faster**) |
| Bowler legal balls | `Seq Scan on balls` + Sort (`7,668` removed, cost `397.99`) | `Index Scan using "IDX_balls_over_lookup"` + `HashAggregate` (cost `58.66`) | `306 → 13` (**23.5× fewer**) | `0.826ms → 0.077ms` (**10.7× faster**) |

Combined with `MatchMetadataCacheService` (immutable `Team`/`Player` squads), SQL statements inside the delivery transaction dropped from **`11 → 7`** on normal balls and **`15 → 11`** on over-completion balls.

Earlier Phase P10 `EXPLAIN` checks (`2,444` balls across `11` cycles) also verified:
- **Replay (`seq > 2000 ORDER BY seq ASC`):** `Bitmap Index Scan on "UQ_balls_match_seq"` (`cost=15.41..99.98`).
- **Commentary worker (`commentary_status = 'PENDING' ORDER BY seq ASC LIMIT 12`):** `Index Scan using "IDX_balls_commentary_worker"` (`cost=0.28..26.00`).
- Other composite indexes cover settlement (`IDX_predictions_settlement`), leaderboard aggregation (`IDX_predictions_leaderboard`), user picks (`IDX_predictions_user_history`), and cursor chat history (`IDX_chat_messages_match_history`).

---

## 7. Migrations

All 6 migrations in execution order (applied locally on `krikbuzz_live` and `krikbuzz_live_test`; all 6/6 migrations have been applied and verified on production Neon — `CreateInningsSummariesTable1766710000000` executed and committed with zero pending production migrations):

1. `1766660000000-CreateUsersTable.ts` — `pgcrypto`, `user_role_enum`, `users`
2. `1766670000000-CreateMatchTables.ts` — match enums, `teams`, `players`, `matches`, `innings`, `balls` + indexes
3. `1766680000000-CreatePredictionsTable.ts` — prediction enums, `predictions` + consistency check + indexes
4. `1766690000000-CreateChatMessagesTable.ts` — `chat_moderation_status_enum`, `chat_messages` + indexes
5. `1766700000000-AddCommentaryAndAiQuota.ts` — commentary enums/columns on `balls`, deterministic SQL backfill for historical rows (0 AI calls), `IDX_balls_commentary_worker`, `ai_quota_usage`
6. `1766710000000-CreateInningsSummariesTable.ts` *(P13.2 — local)* — `innings_summary_status_enum`, `innings_summary_source_enum`, `innings_summaries` table, constraints, and partial worker index (`ai_quota_usage.purpose` is already unconstrained `varchar(32)`, so no alteration is required)

```bash
pnpm db:migrate          # Apply pending migrations (dev)
pnpm db:migrate:show     # Verify applied status
pnpm db:migrate:revert   # Revert latest migration (dev only)
```
Never edit already-applied migration files; always generate or create a new migration for future schema changes.

---

## 8. Continuous History Growth

At a `2.5s` simulator interval, **theoretical** uninterrupted growth is `24` balls/min (`1,440`/hr, `34,560`/day). Actual production volume will be lower if hosting sleeps.
- **Initial page load:** Frontend passes `?cycleNumber=<currentCycle>` to `GET /api/matches/:id/balls` so clients load only active-cycle deliveries (~1–240 rows).
- **Mandatory replay:** Omitting `cycleNumber` preserves full historical replay (`seq > since`) across all cycles.
- **`innings_summaries` growth (measured locally on 77 real completed innings, P13.2):** Average row payload `2,514 B` (`min 2,088 B`, `max 3,072 B`; `stats_snapshot` averages `1,971 B`). Total relation size including heap and indexes is `335,872 B` (`~4.36 KiB/row`). At `~284–314` innings/day uninterrupted (`121.8` avg ball rows/innings at `2.5s` cadence), projected additional storage is **`~37–41 MB/month`** including heap+indexes. These projections are estimates based on a small local sample; existing `balls` and other application tables also consume storage, historical retention is not unlimited on Neon Free Tier, and future retention or archival policies may be necessary.
- **Future archival:** Long-running production deployments should eventually partition/archive old cycles (e.g., cold storage or retention window) and adjust replay expectations explicitly.
