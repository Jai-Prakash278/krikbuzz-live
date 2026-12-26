# WebSocket Load Testing

Reusable Node.js load-testing script using the native `ws` package (resolved from `backend/node_modules`) to verify concurrent WebSocket delivery, latency bounds, simulator intervals, and ordered reconnect recovery.

## Run Locally (50 Concurrent Clients)

Make sure the backend is running against PostgreSQL (`pnpm dev:backend` or `pnpm --filter backend start:prod`), then run:

```bash
node scripts/load-test/ws-load-test.mjs
```

## Run Methodology Regression Tests

```bash
node --test scripts/load-test/ws-load-test.test.mjs
```

## Methodology (P12.5.1)

The script executes seven distinct stages:

1. Sample bounded HTTP `Date` headers to estimate conservative `local - server` clock-offset bounds (accounting for 1-second RFC 7231 truncation and RTT).
2. Fetch initial match snapshot (`snapshotSeq`).
3. Establish all requested WebSocket connections (`?matchId=<id>&since=<snapshotSeq>`), recording handshake time via `performance.now()`.
4. Synchronize all clients past any initial handshake replay until every open client converges on a common sequence boundary (`liveStartSeq`).
5. Observe at least `--min-balls` consecutive live deliveries (`liveStartSeq + 1 .. liveEndSeq`) across all clients. Initial replay deliveries are tracked separately and excluded from live latency.
6. Disconnect `--reconnect-count` clients, wait for `--reconnect-gap-balls` new deliveries, reconnect using each client's exact last applied sequence, and verify complete ordered replay plus resumption of live delivery.
7. Emit the structured JSON report with separate verdicts for `connections`, `eventIntegrity`, `latency`, `simulatorInterval`, and `reconnect`.

## Clock-Offset & Latency Acceptance Rules

- **Raw latency:** `clientReceivedAt - Date.parse(ball.createdAt)`. Preserves negative values and flags invalid timestamps instead of clamping to zero.
- **Clock-adjusted bounds:** `[raw - upperOffset, raw - lowerOffset]`.
- **Three-way acceptance:**
  - `PASS`: reliable upper bound on max latency `<= 1000ms`.
  - `FAIL`: reliable lower bound on max latency `> 1000ms`.
  - `INCONCLUSIVE`: uncertainty crosses `1000ms`, clock offset is invalid/inconsistent, any timestamp is invalid, or remote timestamp baseline cannot be verified.
- **Important limitation:** Remote HTTP `Date` headers may originate from an edge proxy or application server rather than PostgreSQL's `now()` used for `ball.createdAt`. For non-localhost targets, overall latency acceptance defaults to `INCONCLUSIVE` unless `--trust-http-date-clock` is explicitly passed after verifying a shared clock.
- **Distinct metrics:** `rawLatencyMs` (`createdAt` → client), `fanOutStatistics` (client-observed inter-client spread, NOT server broadcast time), `simulatorStatistics` (`createdAt` intervals vs first-client arrival intervals), and `replayRecoveryDurationMs` (monotonic client reconnect recovery time) are reported separately.

## Options

| Flag | Default | Description |
| --- | --- | --- |
| `--api-url` | `http://localhost:3000/api` | REST API base URL |
| `--ws-url` | `ws://localhost:3000/ws` | Native WebSocket URL |
| `--match-id` | `demo` | Match ID to subscribe to |
| `--clients` | `50` | Number of simultaneous WebSocket clients |
| `--min-balls` | `10` | Minimum consecutive live deliveries after synchronization |
| `--reconnect-count` | `10` | Subset of clients disconnected and reconnected |
| `--reconnect-gap-balls` | `5` | New deliveries waited before reconnecting |
| `--post-replay-balls` | `2` | Additional live deliveries required after replay |
| `--clock-samples` | `6` | Bounded HTTP `Date` timing probes |
| `--sync-timeout-ms` | `20000` | Maximum wait for initial client synchronization |
| `--timeout-ms` | `90000` | Maximum wait for live and replay windows |
| `--trust-http-date-clock` | `false` | Explicitly assert remote HTTP `Date` shares PostgreSQL clock |

## Deployed Evaluation Example

```powershell
node scripts/load-test/ws-load-test.mjs `
  --api-url https://krikbuzz-live-backend-95ib.onrender.com/api `
  --ws-url wss://krikbuzz-live-backend-95ib.onrender.com/ws `
  --clients 50 `
  --min-balls 15 `
  --reconnect-count 10 `
  --reconnect-gap-balls 6
```

> Local test results confirm application behavior under localhost networking only; always rerun against the deployed URL to evaluate production network latency and free-tier hosting constraints.
