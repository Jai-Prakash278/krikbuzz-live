import { createRequire } from 'module';

// Resolve `ws` from backend workspace dependencies (zero extra paid/root deps)
const requireFromBackend = createRequire(new URL('../../backend/package.json', import.meta.url));
const { WebSocket } = requireFromBackend('ws');

function parseArgs(argv) {
  const opts = {
    apiUrl: process.env.LOAD_TEST_API_URL || 'http://localhost:3000/api',
    wsUrl: process.env.LOAD_TEST_WS_URL || 'ws://localhost:3000/ws',
    matchId: process.env.LOAD_TEST_MATCH_ID || 'demo',
    clients: Number(process.env.LOAD_TEST_CLIENTS || 50),
    minBalls: Number(process.env.LOAD_TEST_MIN_BALLS || 10),
    reconnectCount: Number(process.env.LOAD_TEST_RECONNECT_COUNT || 10),
    reconnectGapBalls: Number(process.env.LOAD_TEST_RECONNECT_GAP_BALLS || 3),
    timeoutMs: Number(process.env.LOAD_TEST_TIMEOUT_MS || 90000),
  };

  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    const next = argv[i + 1];
    if (flag === '--api-url' && next) opts.apiUrl = next;
    else if (flag === '--ws-url' && next) opts.wsUrl = next;
    else if (flag === '--match-id' && next) opts.matchId = next;
    else if (flag === '--clients' && next) opts.clients = Number(next);
    else if (flag === '--min-balls' && next) opts.minBalls = Number(next);
    else if (flag === '--reconnect-count' && next) opts.reconnectCount = Number(next);
  }
  return opts;
}

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return Math.round(sorted[idx]);
}

function buildWsUrl(baseUrl, matchId, since) {
  const u = new URL(baseUrl);
  u.searchParams.set('matchId', matchId);
  u.searchParams.set('since', String(since));
  return u.toString();
}

function openClient(url, label) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const received = [];
    const seen = new Set();
    let duplicates = 0;
    let outOfOrder = 0;
    let lastSeq = -1;

    ws.on('message', (raw) => {
      const receivedAt = Date.now();
      let msg;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }
      if (msg.type !== 'ball' || !Number.isInteger(msg.seq)) return;

      if (seen.has(msg.seq)) {
        duplicates += 1;
      } else {
        seen.add(msg.seq);
      }
      if (lastSeq !== -1 && msg.seq <= lastSeq) {
        outOfOrder += 1;
      }
      lastSeq = msg.seq;

      const createdAtMs = Date.parse(msg.createdAt);
      const latencyMs = Number.isFinite(createdAtMs) ? Math.max(0, receivedAt - createdAtMs) : 0;
      received.push({ seq: msg.seq, latencyMs, receivedAt, createdAt: msg.createdAt });
    });

    ws.once('open', () => {
      resolve({
        label,
        ws,
        received,
        getStats: () => ({ duplicates, outOfOrder, lastSeq, uniqueCount: seen.size }),
        close: () =>
          new Promise((res) => {
            if (ws.readyState === WebSocket.CLOSED) return res();
            ws.once('close', () => res());
            ws.close();
          }),
      });
    });

    ws.once('unexpected-response', (_req, res) => {
      res.resume();
      reject(new Error(`${label}: HTTP ${res.statusCode}`));
    });
    ws.once('error', (err) => reject(err));
  });
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  console.log('=== Krikbuzz Live Native WebSocket Load Test ===');
  console.log(JSON.stringify(opts));

  // 1. Fetch authoritative snapshot
  const snapRes = await fetch(`${opts.apiUrl}/matches/${encodeURIComponent(opts.matchId)}`);
  if (!snapRes.ok) {
    throw new Error(`Failed to fetch match snapshot: HTTP ${snapRes.status}`);
  }
  const snapshot = await snapRes.json();
  const startSeq = Number(snapshot.latestSeq);
  console.log(`Snapshot latestSeq=${startSeq}, score=${snapshot.score}/${snapshot.wickets}, overs=${snapshot.overs}`);

  // 2. Connect N concurrent clients starting from snapshot.latestSeq
  const wsUrl = buildWsUrl(opts.wsUrl, opts.matchId, startSeq);
  const settleResults = await Promise.allSettled(
    Array.from({ length: opts.clients }, (_, idx) => openClient(wsUrl, `client-${idx + 1}`)),
  );
  const clients = settleResults.filter((r) => r.status === 'fulfilled').map((r) => r.value);
  const failedConnections = settleResults.length - clients.length;
  console.log(`Connections: ${clients.length} succeeded, ${failedConnections} failed`);
  if (clients.length === 0) {
    throw new Error('Zero clients connected');
  }

  // 3. Observe at least opts.minBalls consecutive live deliveries on ALL clients
  const deadline = Date.now() + opts.timeoutMs;
  while (Date.now() < deadline) {
    const minUnique = Math.min(...clients.map((c) => c.getStats().uniqueCount));
    if (minUnique >= opts.minBalls) break;
    await new Promise((r) => setTimeout(r, 250));
  }

  const targetSeqAfterLive = Math.max(...clients.map((c) => c.getStats().lastSeq));
  const liveLatencies = [];
  let totalObserved = 0;
  let totalDuplicates = 0;
  let totalOutOfOrder = 0;
  let totalMissingLive = 0;

  for (const client of clients) {
    const st = client.getStats();
    totalObserved += client.received.length;
    totalDuplicates += st.duplicates;
    totalOutOfOrder += st.outOfOrder;
    const seqSet = new Set(client.received.map((r) => r.seq));
    for (let s = startSeq + 1; s <= targetSeqAfterLive; s += 1) {
      if (!seqSet.has(s)) totalMissingLive += 1;
    }
    for (const r of client.received) {
      if (r.seq > startSeq) {
        liveLatencies.push(r.latencyMs);
      }
    }
  }

  liveLatencies.sort((a, b) => a - b);
  const minLat = liveLatencies[0] ?? 0;
  const maxLat = liveLatencies[liveLatencies.length - 1] ?? 0;
  const avgLat =
    liveLatencies.length > 0
      ? Math.round(liveLatencies.reduce((a, b) => a + b, 0) / liveLatencies.length)
      : 0;
  const p95Lat = percentile(liveLatencies, 95);
  const p99Lat = percentile(liveLatencies, 99);

  // 4. Reconnection recovery test on subset of clients
  const subset = clients.slice(0, Math.min(opts.reconnectCount, clients.length));
  const stayConnected = clients[clients.length - 1];
  const disconnectCursors = subset.map((c) => c.getStats().lastSeq);
  await Promise.all(subset.map((c) => c.close()));

  const waitForTarget = Math.max(...disconnectCursors) + opts.reconnectGapBalls;
  const recDeadline = Date.now() + opts.timeoutMs;
  while (Date.now() < recDeadline && stayConnected.getStats().lastSeq < waitForTarget) {
    await new Promise((r) => setTimeout(r, 250));
  }

  const reconnected = await Promise.all(
    subset.map((c, idx) =>
      openClient(buildWsUrl(opts.wsUrl, opts.matchId, disconnectCursors[idx]), `${c.label}-reconn`),
    ),
  );
  // Wait briefly for replay delivery
  await new Promise((r) => setTimeout(r, 1500));

  let reconnectMissing = 0;
  let reconnectDuplicates = 0;
  let reconnectOutOfOrder = 0;
  const replayLatencies = [];
  const convergeSeq = stayConnected.getStats().lastSeq;

  for (let i = 0; i < reconnected.length; i += 1) {
    const c = reconnected[i];
    const fromSeq = disconnectCursors[i];
    const st = c.getStats();
    reconnectDuplicates += st.duplicates;
    reconnectOutOfOrder += st.outOfOrder;
    const seqSet = new Set(c.received.map((r) => r.seq));
    for (let s = fromSeq + 1; s <= convergeSeq; s += 1) {
      if (!seqSet.has(s)) reconnectMissing += 1;
    }
    for (const r of c.received) {
      replayLatencies.push(r.latencyMs);
    }
  }

  // Clean shutdown of all sockets
  await Promise.all([
    ...clients.slice(subset.length).map((c) => c.close()),
    ...reconnected.map((c) => c.close()),
  ]);

  const report = {
    totalConnections: opts.clients,
    successfulConnections: clients.length,
    failedConnections,
    snapshotSeq: startSeq,
    liveSeqRange: `${startSeq + 1}..${targetSeqAfterLive}`,
    totalObservedBallEvents: totalObserved,
    liveMissingEvents: totalMissingLive,
    liveDuplicateEvents: totalDuplicates,
    liveOutOfOrderEvents: totalOutOfOrder,
    liveLatencyMs: { min: minLat, avg: avgLat, p95: p95Lat, p99: p99Lat, max: maxLat },
    meetsOneSecondMaxTarget: maxLat <= 1000,
    reconnectTest: {
      clientsReconnected: reconnected.length,
      convergedToSeq: convergeSeq,
      missingEvents: reconnectMissing,
      duplicateEvents: reconnectDuplicates,
      outOfOrderEvents: reconnectOutOfOrder,
      passed: reconnectMissing === 0 && reconnectDuplicates === 0 && reconnectOutOfOrder === 0,
    },
    replayLatencySampleCount: replayLatencies.length,
  };

  console.log('=== LOAD TEST REPORT ===');
  console.log(JSON.stringify(report, null, 2));

  if (
    failedConnections > 0 ||
    totalMissingLive > 0 ||
    totalDuplicates > 0 ||
    totalOutOfOrder > 0 ||
    !report.reconnectTest.passed
  ) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('Load test failed:', err.message);
  process.exit(1);
});
