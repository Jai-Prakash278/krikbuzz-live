# WebSocket Load Testing

Reusable Node.js load-testing script using the native `ws` package (resolved from `backend/node_modules`) to verify concurrent WebSocket delivery, latency, and ordered reconnect recovery.

## Run Locally (50 Concurrent Clients)

Make sure the backend is running against PostgreSQL (`pnpm dev:backend` or `pnpm --filter backend start:prod`), then run:

```bash
node scripts/load-test/ws-load-test.mjs
```

## Options

| Flag | Default | Description |
| --- | --- | --- |
| `--api-url` | `http://localhost:3000/api` | REST API base URL for initial snapshot |
| `--ws-url` | `ws://localhost:3000/ws` | Native WebSocket URL |
| `--match-id` | `demo` | Match ID to subscribe to |
| `--clients` | `50` | Number of simultaneous WebSocket clients |
| `--min-balls` | `10` | Minimum consecutive live deliveries to observe |
| `--reconnect-count` | `10` | Subset of clients disconnected and reconnected for replay recovery check |

## Deployed Evaluation (P9/P10)

```bash
node scripts/load-test/ws-load-test.mjs \
  --api-url https://<your-backend>.onrender.com/api \
  --ws-url wss://<your-backend>.onrender.com/ws \
  --clients 50 \
  --min-balls 10
```

> Local test results confirm application behavior under localhost networking only; always rerun against the deployed URL to evaluate production network latency and free-tier hosting constraints.
