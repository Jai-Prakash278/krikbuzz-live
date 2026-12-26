import { createRequire } from 'module';
import { performance } from 'perf_hooks';
import { fileURLToPath } from 'url';

// Resolve `ws` from backend workspace dependencies (zero extra paid/root deps)
const requireFromBackend = createRequire(new URL('../../backend/package.json', import.meta.url));
const { WebSocket } = requireFromBackend('ws');

const DEFAULT_ONE_SECOND_TARGET_MS = 1000;
const DEFAULT_SIMULATOR_MAX_INTERVAL_MS = 3000;
const DEFAULT_SYNC_SETTLE_MS = 400;

export function parseArgs(argv) {
  const opts = {
    apiUrl: process.env.LOAD_TEST_API_URL || 'http://localhost:3000/api',
    wsUrl: process.env.LOAD_TEST_WS_URL || 'ws://localhost:3000/ws',
    matchId: process.env.LOAD_TEST_MATCH_ID || 'demo',
    clients: Number(process.env.LOAD_TEST_CLIENTS || 50),
    minBalls: Number(process.env.LOAD_TEST_MIN_BALLS || 10),
    reconnectCount: Number(process.env.LOAD_TEST_RECONNECT_COUNT || 10),
    reconnectGapBalls: Number(process.env.LOAD_TEST_RECONNECT_GAP_BALLS || 5),
    postReplayLiveBalls: Number(process.env.LOAD_TEST_POST_REPLAY_BALLS || 2),
    clockSamples: Number(process.env.LOAD_TEST_CLOCK_SAMPLES || 6),
    syncTimeoutMs: Number(process.env.LOAD_TEST_SYNC_TIMEOUT_MS || 20000),
    syncSettleMs: Number(process.env.LOAD_TEST_SYNC_SETTLE_MS || DEFAULT_SYNC_SETTLE_MS),
    timeoutMs: Number(process.env.LOAD_TEST_TIMEOUT_MS || 90000),
    trustHttpDateClock: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    const next = argv[i + 1];
    if (flag === '--api-url' && next) { opts.apiUrl = next; i += 1; }
    else if (flag === '--ws-url' && next) { opts.wsUrl = next; i += 1; }
    else if (flag === '--match-id' && next) { opts.matchId = next; i += 1; }
    else if (flag === '--clients' && next) { opts.clients = Number(next); i += 1; }
    else if (flag === '--min-balls' && next) { opts.minBalls = Number(next); i += 1; }
    else if (flag === '--reconnect-count' && next) { opts.reconnectCount = Number(next); i += 1; }
    else if (flag === '--reconnect-gap-balls' && next) { opts.reconnectGapBalls = Number(next); i += 1; }
    else if (flag === '--post-replay-balls' && next) { opts.postReplayLiveBalls = Number(next); i += 1; }
    else if (flag === '--clock-samples' && next) { opts.clockSamples = Number(next); i += 1; }
    else if (flag === '--sync-timeout-ms' && next) { opts.syncTimeoutMs = Number(next); i += 1; }
    else if (flag === '--timeout-ms' && next) { opts.timeoutMs = Number(next); i += 1; }
    else if (flag === '--trust-http-date-clock') { opts.trustHttpDateClock = true; }
  }
  return opts;
}

export function isLocalEndpoint(apiUrl) {
  try {
    const { hostname } = new URL(apiUrl);
    return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1';
  } catch {
    return false;
  }
}

export function computeStats(values) {
  const valid = values.filter((v) => typeof v === 'number' && Number.isFinite(v));
  if (valid.length === 0) {
    return { count: 0, min: null, avg: null, p50: null, p95: null, p99: null, max: null };
  }
  const sorted = [...valid].sort((a, b) => a - b);
  const pct = (p) => sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
  const sum = sorted.reduce((a, b) => a + b, 0);
  return {
    count: sorted.length,
    min: Math.round(sorted[0]),
    avg: Math.round(sum / sorted.length),
    p50: Math.round(pct(50)),
    p95: Math.round(pct(95)),
    p99: Math.round(pct(99)),
    max: Math.round(sorted[sorted.length - 1]),
  };
}

/**
 * Classifies one delivery's raw wall-clock delta (`clientReceivedAt - createdAt`).
 * Never clamps negative or invalid values to zero so skew and malformed timestamps remain visible.
 */
export function classifyLatencySample(receivedAtMs, createdAtStr) {
  if (typeof receivedAtMs !== 'number' || !Number.isFinite(receivedAtMs)) {
    return { valid: false, createdAtMs: null, rawDeltaMs: null };
  }
  const createdAtMs = typeof createdAtStr === 'string' ? Date.parse(createdAtStr) : NaN;
  if (!Number.isFinite(createdAtMs)) {
    return { valid: false, createdAtMs: null, rawDeltaMs: null };
  }
  return {
    valid: true,
    createdAtMs,
    rawDeltaMs: receivedAtMs - createdAtMs,
  };
}

/**
 * Estimates conservative `localClock - httpServerClock` bounds from bounded HTTP Date samples.
 * RFC 7231 HTTP Date headers have 1-second precision (truncated toward zero), so true server
 * time when generating the header falls in `[dateMs, dateMs + 999]`.
 *
 * Limitation: HTTP Date headers may come from an edge proxy or app server clock, which may
 * differ from PostgreSQL's `now()` used for `ball.createdAt`.
 */
export function estimateClockOffsetBounds(samples) {
  const sampleCount = Array.isArray(samples) ? samples.length : 0;
  const rtts = [];
  const bounds = [];

  for (const s of samples ?? []) {
    if (
      typeof s?.t0Ms !== 'number' ||
      typeof s?.t1Ms !== 'number' ||
      !Number.isFinite(s.t0Ms) ||
      !Number.isFinite(s.t1Ms) ||
      s.t1Ms < s.t0Ms
    ) {
      continue;
    }
    const rttMs =
      typeof s.monoRttMs === 'number' && Number.isFinite(s.monoRttMs) && s.monoRttMs >= 0
        ? s.monoRttMs
        : s.t1Ms - s.t0Ms;
    rtts.push(rttMs);

    const dateMs = typeof s.dateHeader === 'string' ? Date.parse(s.dateHeader) : NaN;
    if (!Number.isFinite(dateMs)) {
      continue;
    }
    bounds.push({
      minLocalMinusServerMs: s.t0Ms - (dateMs + 999),
      maxLocalMinusServerMs: s.t1Ms - dateMs,
    });
  }

  const rttStats = computeStats(rtts);
  if (bounds.length === 0) {
    return {
      valid: false,
      reason: 'No valid HTTP Date headers available to estimate clock offset',
      sampleCount,
      validSampleCount: 0,
      lowerMs: null,
      upperMs: null,
      uncertaintyMs: null,
      rttMs: rttStats,
      clockSourceWarning:
        'HTTP Date headers may originate from an edge proxy or application server rather than PostgreSQL.',
    };
  }

  const lowerMs = Math.round(Math.max(...bounds.map((b) => b.minLocalMinusServerMs)));
  const upperMs = Math.round(Math.min(...bounds.map((b) => b.maxLocalMinusServerMs)));

  if (lowerMs > upperMs) {
    return {
      valid: false,
      reason: 'Inconsistent HTTP Date samples (non-overlapping clock-offset bounds)',
      sampleCount,
      validSampleCount: bounds.length,
      lowerMs: null,
      upperMs: null,
      uncertaintyMs: null,
      rttMs: rttStats,
      clockSourceWarning:
        'Clock jumped mid-probe, responses were cached, or different servers answered requests.',
    };
  }

  return {
    valid: true,
    reason: null,
    sampleCount,
    validSampleCount: bounds.length,
    lowerMs,
    upperMs,
    uncertaintyMs: upperMs - lowerMs,
    rttMs: rttStats,
    clockSourceWarning:
      'HTTP Date headers may originate from an edge proxy or application server and are NOT guaranteed to share PostgreSQL createdAt clock.',
  };
}

/**
 * Given `offset = local - server ∈ [lowerMs, upperMs]` and `raw = localReceived - serverCreated`,
 * true elapsed time `raw - offset` lies conservatively in `[raw - upperMs, raw - lowerMs]`.
 */
export function computeClockAdjustedBounds(rawStats, clockOffset) {
  if (!clockOffset?.valid || rawStats?.count === 0) {
    return {
      available: false,
      min: null,
      avg: null,
      p50: null,
      p95: null,
      p99: null,
      max: null,
      uncertaintyMs: clockOffset?.uncertaintyMs ?? null,
    };
  }
  const bound = (val) =>
    val === null
      ? null
      : {
          lowerMs: Math.round(val - clockOffset.upperMs),
          upperMs: Math.round(val - clockOffset.lowerMs),
        };
  return {
    available: true,
    min: bound(rawStats.min),
    avg: bound(rawStats.avg),
    p50: bound(rawStats.p50),
    p95: bound(rawStats.p95),
    p99: bound(rawStats.p99),
    max: bound(rawStats.max),
    uncertaintyMs: clockOffset.uncertaintyMs,
  };
}

/**
 * Three-way acceptance classification:
 * - PASS: reliable upper bound on max latency <= targetMs
 * - FAIL: reliable lower bound on max latency > targetMs
 * - INCONCLUSIVE: uncertainty crosses targetMs, invalid timestamps exist, or clock baseline is unverified
 */
export function classifyOneSecondLatency({
  rawStats,
  invalidTimestampCount = 0,
  clockOffset,
  baselineVerified = true,
  targetMs = DEFAULT_ONE_SECOND_TARGET_MS,
}) {
  if (!rawStats || rawStats.count === 0 || rawStats.max === null) {
    return { status: 'INCONCLUSIVE', reason: 'No valid live latency samples recorded' };
  }
  if (invalidTimestampCount > 0) {
    return {
      status: 'INCONCLUSIVE',
      reason: `Encountered ${invalidTimestampCount} invalid or unparseable createdAt timestamp(s)`,
    };
  }
  if (!clockOffset?.valid) {
    return {
      status: 'INCONCLUSIVE',
      reason: clockOffset?.reason || 'Clock offset could not be reliably bounded',
    };
  }

  const maxLowerBoundMs = Math.round(rawStats.max - clockOffset.upperMs);
  const maxUpperBoundMs = Math.round(rawStats.max - clockOffset.lowerMs);

  let boundVerdict;
  let boundReason;
  if (maxUpperBoundMs <= targetMs) {
    boundVerdict = 'PASS';
    boundReason = `Conservative max upper bound (${maxUpperBoundMs}ms) <= ${targetMs}ms`;
  } else if (maxLowerBoundMs > targetMs) {
    boundVerdict = 'FAIL';
    boundReason = `Conservative max lower bound (${maxLowerBoundMs}ms) > ${targetMs}ms`;
  } else {
    boundVerdict = 'INCONCLUSIVE';
    boundReason = `Uncertainty interval [${maxLowerBoundMs}ms, ${maxUpperBoundMs}ms] crosses ${targetMs}ms target`;
  }

  if (!baselineVerified) {
    return {
      status: 'INCONCLUSIVE',
      reason:
        'Timestamp baseline unverified: HTTP Date header clock may differ from PostgreSQL createdAt clock (use --trust-http-date-clock only if verified shared)',
      maxLowerBoundMs,
      maxUpperBoundMs,
      assumingSharedClockVerdict: boundVerdict,
      assumingSharedClockReason: boundReason,
    };
  }

  return {
    status: boundVerdict,
    reason: boundReason,
    maxLowerBoundMs,
    maxUpperBoundMs,
  };
}

export function analyzeClientSequence(events, startSeqExclusive, endSeqInclusive) {
  const seenInWindow = new Set();
  const duplicateSeqs = [];
  const outOfOrderSeqs = [];
  const cycleTransitions = [];
  let prevSeqInWindow = -1;
  let prevCycle = null;
  let invalidTimestampCount = 0;
  const acceptedUnique = [];

  for (const ev of events) {
    if (ev.seq <= startSeqExclusive || ev.seq > endSeqInclusive) {
      continue;
    }
    if (seenInWindow.has(ev.seq)) {
      duplicateSeqs.push(ev.seq);
    } else {
      seenInWindow.add(ev.seq);
      acceptedUnique.push(ev);
    }
    if (prevSeqInWindow !== -1 && ev.seq <= prevSeqInWindow) {
      outOfOrderSeqs.push(ev.seq);
    }
    prevSeqInWindow = Math.max(prevSeqInWindow, ev.seq);

    if (typeof ev.cycleNumber === 'number') {
      if (prevCycle !== null && ev.cycleNumber !== prevCycle) {
        cycleTransitions.push({ seq: ev.seq, fromCycle: prevCycle, toCycle: ev.cycleNumber });
      }
      prevCycle = ev.cycleNumber;
    }

    if (!ev.timestampValid) {
      invalidTimestampCount += 1;
    }
  }

  const missingSeqs = [];
  for (let s = startSeqExclusive + 1; s <= endSeqInclusive; s += 1) {
    if (!seenInWindow.has(s)) {
      missingSeqs.push(s);
    }
  }

  const expectedCount = Math.max(0, endSeqInclusive - startSeqExclusive);
  return {
    expectedCount,
    uniqueReceivedCount: seenInWindow.size,
    missingSeqs,
    duplicateSeqs,
    outOfOrderSeqs,
    cycleTransitions,
    invalidTimestampCount,
    acceptedUnique,
  };
}

export function evaluateLiveWindow({
  clients,
  failedConnectionErrors = [],
  requestedClients,
  handshakeDurationsMs = [],
  liveStartSeq,
  liveEndSeq,
  clockOffset,
  baselineVerified = true,
  initialReplayFloorSeq = 0,
}) {
  const allRawDeltas = [];
  const arrivalsBySeq = new Map();
  const createdBySeq = new Map();
  const closeCodeCounts = {};
  const unexpectedDisconnections = [];
  const cycleTransitionMap = new Map();

  let expectedEvents = 0;
  let observedEvents = 0;
  let missingEvents = 0;
  let duplicateEvents = 0;
  let outOfOrderEvents = 0;
  let invalidTimestampCount = 0;
  let initialReplayExcludedCount = 0;

  for (const client of clients) {
    const replayEvents = client.received.filter(
      (ev) => ev.seq > initialReplayFloorSeq && ev.seq <= liveStartSeq,
    );
    initialReplayExcludedCount += replayEvents.length;

    const analysis = analyzeClientSequence(client.received, liveStartSeq, liveEndSeq);
    expectedEvents += analysis.expectedCount;
    observedEvents += analysis.uniqueReceivedCount;
    missingEvents += analysis.missingSeqs.length;
    duplicateEvents += analysis.duplicateSeqs.length;
    outOfOrderEvents += analysis.outOfOrderSeqs.length;
    invalidTimestampCount += analysis.invalidTimestampCount;

    for (const ct of analysis.cycleTransitions) {
      cycleTransitionMap.set(`${ct.seq}:${ct.fromCycle}->${ct.toCycle}`, ct);
    }

    for (const ev of analysis.acceptedUnique) {
      if (ev.timestampValid && ev.rawDeltaMs !== null) {
        allRawDeltas.push(ev.rawDeltaMs);
      }
      if (!arrivalsBySeq.has(ev.seq)) arrivalsBySeq.set(ev.seq, []);
      arrivalsBySeq.get(ev.seq).push(ev.receivedAtMs);
      if (ev.createdAtMs !== null && !createdBySeq.has(ev.seq)) {
        createdBySeq.set(ev.seq, ev.createdAtMs);
      }
    }

    for (const closeEv of client.closeEvents ?? []) {
      const key = String(closeEv.code ?? 'unknown');
      closeCodeCounts[key] = (closeCodeCounts[key] ?? 0) + 1;
      if (!closeEv.intentional) {
        unexpectedDisconnections.push({
          label: client.label,
          code: closeEv.code,
          reason: closeEv.reason ?? '',
          lastSeq: closeEv.lastSeq ?? null,
        });
      }
    }
  }

  // Client-observed inter-client delivery spread (clock-skew free, NOT server broadcast execution time)
  const fanoutSpreads = [];
  for (let s = liveStartSeq + 1; s <= liveEndSeq; s += 1) {
    const arrivals = arrivalsBySeq.get(s) ?? [];
    if (arrivals.length >= 2) {
      fanoutSpreads.push(Math.max(...arrivals) - Math.min(...arrivals));
    }
  }

  // Simulator delivery intervals (reported separately for persisted createdAt and first client arrival)
  const persistedIntervals = [];
  const arrivalIntervals = [];
  for (let s = liveStartSeq + 2; s <= liveEndSeq; s += 1) {
    const prevCreated = createdBySeq.get(s - 1);
    const currCreated = createdBySeq.get(s);
    if (typeof prevCreated === 'number' && typeof currCreated === 'number') {
      persistedIntervals.push(currCreated - prevCreated);
    }
    const prevArr = arrivalsBySeq.get(s - 1);
    const currArr = arrivalsBySeq.get(s);
    if (prevArr?.length && currArr?.length) {
      arrivalIntervals.push(Math.min(...currArr) - Math.min(...prevArr));
    }
  }

  const rawLatencyMs = computeStats(allRawDeltas);
  const clockAdjustedLatencyMs = computeClockAdjustedBounds(rawLatencyMs, clockOffset);
  const latencyAcceptance = classifyOneSecondLatency({
    rawStats: rawLatencyMs,
    invalidTimestampCount,
    clockOffset,
    baselineVerified,
  });

  const persistedIntervalStats = computeStats(persistedIntervals);
  const arrivalIntervalStats = computeStats(arrivalIntervals);
  const persistedOver3000 = persistedIntervals.filter((x) => x > DEFAULT_SIMULATOR_MAX_INTERVAL_MS).length;
  const arrivalOver3000 = arrivalIntervals.filter((x) => x > DEFAULT_SIMULATOR_MAX_INTERVAL_MS).length;

  const connectionsPassed =
    failedConnectionErrors.length === 0 &&
    clients.length === requestedClients &&
    unexpectedDisconnections.length === 0;
  const eventIntegrityPassed =
    missingEvents === 0 && duplicateEvents === 0 && outOfOrderEvents === 0;
  const simulatorIntervalPassed =
    persistedIntervals.length > 0 && persistedOver3000 === 0;

  return {
    connectionStatistics: {
      requestedClients,
      successfulConnections: clients.length,
      failedConnections: failedConnectionErrors.length,
      failedConnectionErrors,
      handshakeMs: computeStats(handshakeDurationsMs),
      unexpectedDisconnections: unexpectedDisconnections.length,
      unexpectedDisconnectionDetails: unexpectedDisconnections,
      closeCodes: closeCodeCounts,
    },
    liveDeliveryStatistics: {
      confirmedStartSeq: liveStartSeq,
      endingSeq: liveEndSeq,
      liveBallsObserved: Math.max(0, liveEndSeq - liveStartSeq),
      initialReplayExcludedEvents: initialReplayExcludedCount,
      expectedEvents,
      observedEvents,
      missingEvents,
      duplicateEvents,
      outOfOrderEvents,
      invalidTimestampCount,
      cycleTransitions: Array.from(cycleTransitionMap.values()),
      rawLatencyMs: {
        baseline: 'clientReceivedAt - persisted ball.createdAt (unadjusted, may include clock skew and DB commit time)',
        ...rawLatencyMs,
      },
      clockAdjustedLatencyMs,
      clockOffsetBoundsMs: clockOffset,
      oneSecondAcceptance: latencyAcceptance,
    },
    fanOutStatistics: {
      note: 'Client-observed inter-client delivery spread (max - min arrival per seq). Immune to clock skew; NOT server-side broadcast execution time.',
      perBallSpreadMs: computeStats(fanoutSpreads),
    },
    simulatorStatistics: {
      persistedCreatedAtIntervalsMs: {
        source: 'ball.createdAt (PostgreSQL persisted timestamp)',
        ...persistedIntervalStats,
        exceeding3000ms: persistedOver3000,
      },
      firstClientArrivalIntervalsMs: {
        source: 'minimum client receipt timestamp per seq (monotonic/wall delta)',
        ...arrivalIntervalStats,
        exceeding3000ms: arrivalOver3000,
      },
    },
    acceptance: {
      connections: connectionsPassed ? 'PASS' : 'FAIL',
      eventIntegrity: eventIntegrityPassed ? 'PASS' : 'FAIL',
      latency: latencyAcceptance.status,
      simulatorInterval: simulatorIntervalPassed ? 'PASS' : 'FAIL',
    },
  };
}

export function evaluateReconnectWindow({
  requestedClients,
  reconnectedClients,
  failedReconnectErrors = [],
  serverSeqAtReconnect,
  postReplayTargetSeq,
  recoveryDurationsMs = [],
  unexpectedClosesOnStayed = [],
}) {
  let expectedEvents = 0;
  let receivedEvents = 0;
  let missingEvents = 0;
  let duplicateEvents = 0;
  let outOfOrderEvents = 0;
  let liveResumedClients = 0;
  const closeCodeCounts = {};
  const unexpectedClosesOnReconnected = [];
  const cursors = [];

  for (const c of reconnectedClients) {
    cursors.push(c.since);
    const analysis = analyzeClientSequence(c.received, c.since, postReplayTargetSeq);
    expectedEvents += analysis.expectedCount;
    receivedEvents += analysis.uniqueReceivedCount;
    missingEvents += analysis.missingSeqs.length;
    duplicateEvents += analysis.duplicateSeqs.length;
    outOfOrderEvents += analysis.outOfOrderSeqs.length;

    if (c.getLastSeq() >= postReplayTargetSeq) {
      liveResumedClients += 1;
    }

    for (const closeEv of c.closeEvents ?? []) {
      const key = String(closeEv.code ?? 'unknown');
      closeCodeCounts[key] = (closeCodeCounts[key] ?? 0) + 1;
      if (!closeEv.intentional) {
        unexpectedClosesOnReconnected.push({
          label: c.label,
          code: closeEv.code,
          reason: closeEv.reason ?? '',
        });
      }
    }
  }

  const minCursor = cursors.length ? Math.min(...cursors) : null;
  const finalConvergenceSeq = reconnectedClients.length
    ? Math.max(...reconnectedClients.map((c) => c.getLastSeq()))
    : null;

  const passed =
    failedReconnectErrors.length === 0 &&
    reconnectedClients.length === requestedClients &&
    missingEvents === 0 &&
    duplicateEvents === 0 &&
    outOfOrderEvents === 0 &&
    unexpectedClosesOnReconnected.length === 0 &&
    unexpectedClosesOnStayed.length === 0 &&
    liveResumedClients === requestedClients;

  return {
    requestedClients,
    successfulClients: reconnectedClients.length,
    failedClients: failedReconnectErrors.length,
    failedReconnectErrors,
    replaySeqRange:
      minCursor !== null ? `${minCursor + 1}..${serverSeqAtReconnect}` : null,
    postReplayTargetSeq,
    expectedEvents,
    receivedEvents,
    missingEvents,
    duplicateEvents,
    outOfOrderEvents,
    liveResumedClients,
    replayRecoveryDurationMs: {
      note: 'Client-local monotonic elapsed time from reconnect initiation until reaching serverSeqAtReconnect (separate from live latency)',
      ...computeStats(recoveryDurationsMs),
    },
    finalConvergenceSeq,
    closeCodes: closeCodeCounts,
    unexpectedClosesOnReconnected,
    unexpectedClosesOnStayed,
    acceptance: passed ? 'PASS' : 'FAIL',
  };
}

function buildWsUrl(baseUrl, matchId, since) {
  const u = new URL(baseUrl);
  u.searchParams.set('matchId', matchId);
  u.searchParams.set('since', String(since));
  return u.toString();
}

async function sampleClockOffset(apiUrl, sampleCount) {
  const samples = [];
  for (let i = 0; i < sampleCount; i += 1) {
    const t0Ms = Date.now();
    const monoStart = performance.now();
    const res = await fetch(`${apiUrl}/health`, { cache: 'no-store' });
    await res.text();
    const monoRttMs = performance.now() - monoStart;
    const t1Ms = Date.now();
    samples.push({
      t0Ms,
      t1Ms,
      monoRttMs,
      dateHeader: res.headers.get('date'),
    });
  }
  return estimateClockOffsetBounds(samples);
}

/**
 * Formats a WebSocket connection failure with rich diagnostics so empty
 * `err.message` strings (e.g. AggregateError) never obscure failure causes.
 */
export function formatWsFailure(
  label,
  stage,
  err,
  extra = {},
) {
  const parts = [`${label} [stage=${stage}]`];
  if (extra.httpStatus !== undefined) parts.push(`httpStatus=${extra.httpStatus}`);
  if (extra.closeCode !== undefined) parts.push(`closeCode=${extra.closeCode}`);
  if (extra.closeReason) parts.push(`closeReason=${extra.closeReason}`);

  if (err && typeof err === 'object') {
    if (err.name) parts.push(`name=${err.name}`);
    if (err.code) parts.push(`code=${err.code}`);
    if (err.message && String(err.message).trim().length > 0) {
      parts.push(`message=${err.message}`);
    } else if (Array.isArray(err.errors) && err.errors.length > 0) {
      const inner = err.errors
        .map((e) => [e?.name, e?.code, e?.message].filter(Boolean).join(':'))
        .filter(Boolean)
        .join(', ');
      if (inner) parts.push(`inner=[${inner}]`);
    }
  } else if (typeof err === 'string' && err.trim().length > 0) {
    parts.push(`message=${err}`);
  }

  return parts.join(' ');
}

function openClient(url, label, since) {
  return new Promise((resolve, reject) => {
    const monoStart = performance.now();
    const ws = new WebSocket(url);
    const received = [];
    const closeEvents = [];
    let intentionalClose = false;
    let opened = false;
    let settled = false;
    let lastSeq = since;
    let lastBallReceivedMono = null;

    const failOnce = (formatted) => {
      if (settled || opened) return;
      settled = true;
      reject(new Error(formatted));
    };

    ws.on('message', (raw) => {
      const receivedAtMs = Date.now();
      lastBallReceivedMono = performance.now();
      let msg;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }
      if (msg.type !== 'ball' || !Number.isInteger(msg.seq)) return;

      const ts = classifyLatencySample(receivedAtMs, msg.createdAt);
      if (msg.seq > lastSeq) lastSeq = msg.seq;

      received.push({
        seq: msg.seq,
        cycleNumber: typeof msg.cycleNumber === 'number' ? msg.cycleNumber : null,
        inningsNumber: typeof msg.inningsNumber === 'number' ? msg.inningsNumber : null,
        receivedAtMs,
        createdAtMs: ts.createdAtMs,
        rawDeltaMs: ts.rawDeltaMs,
        timestampValid: ts.valid,
      });
    });

    ws.on('close', (code, reasonBuf) => {
      const reason = reasonBuf?.toString?.() ?? '';
      closeEvents.push({
        code,
        reason,
        intentional: intentionalClose,
        lastSeq,
      });
      if (!opened && !settled) {
        failOnce(
          formatWsFailure(label, 'handshake_close', null, {
            closeCode: code,
            closeReason: reason,
          }),
        );
      }
    });

    ws.once('open', () => {
      opened = true;
      settled = true;
      const handshakeMs = performance.now() - monoStart;
      resolve({
        label,
        since,
        handshakeMs,
        ws,
        received,
        closeEvents,
        getLastSeq: () => lastSeq,
        getLastBallMono: () => lastBallReceivedMono,
        close: () =>
          new Promise((res) => {
            intentionalClose = true;
            if (ws.readyState === WebSocket.CLOSED) return res();
            const timer = setTimeout(() => res(), 3000);
            ws.once('close', () => {
              clearTimeout(timer);
              res();
            });
            ws.close();
          }),
      });
    });

    ws.once('unexpected-response', (_req, res) => {
      res.resume();
      failOnce(
        formatWsFailure(label, 'handshake_http', null, {
          httpStatus: res.statusCode,
        }),
      );
    });
    ws.once('error', (err) => {
      if (!opened) {
        failOnce(formatWsFailure(label, 'handshake_error', err));
      }
    });
  });
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function runLoadTest(opts) {
  console.log('=== Krikbuzz Live Native WebSocket Benchmark (P12.5.1 Methodology) ===');
  console.log(JSON.stringify(opts));

  // Stage 0: Clock-offset estimation (bounded HTTP Date timing samples)
  const clockOffset = await sampleClockOffset(opts.apiUrl, Math.max(1, opts.clockSamples));
  const baselineVerified = isLocalEndpoint(opts.apiUrl) || opts.trustHttpDateClock;

  // Stage 1: Fetch initial match snapshot
  const snapRes = await fetch(`${opts.apiUrl}/matches/${encodeURIComponent(opts.matchId)}`, {
    cache: 'no-store',
  });
  if (!snapRes.ok) {
    throw new Error(`Failed to fetch match snapshot: HTTP ${snapRes.status}`);
  }
  const snapshot = await snapRes.json();
  const snapshotSeq = Number(snapshot.latestSeq);
  console.log(
    `Stage 1 snapshot: latestSeq=${snapshotSeq}, cycle=${snapshot.currentCycle}, inn=${snapshot.currentInningsNumber}, score=${snapshot.score}/${snapshot.wickets}, overs=${snapshot.overs}`,
  );

  // Stage 2: Establish all requested WebSocket connections
  const wsUrl = buildWsUrl(opts.wsUrl, opts.matchId, snapshotSeq);
  const settleResults = await Promise.allSettled(
    Array.from({ length: opts.clients }, (_, idx) =>
      openClient(wsUrl, `client-${idx + 1}`, snapshotSeq),
    ),
  );
  const clients = settleResults.filter((r) => r.status === 'fulfilled').map((r) => r.value);
  const failedConnectionErrors = settleResults
    .filter((r) => r.status === 'rejected')
    .map((r) => r.reason?.message ?? String(r.reason));
  const handshakeDurationsMs = clients.map((c) => c.handshakeMs);

  console.log(
    `Stage 2 connected: ${clients.length}/${opts.clients} (${failedConnectionErrors.length} failed)`,
  );
  if (clients.length === 0) {
    throw new Error('Zero clients connected');
  }

  // Stage 3 & 4: Complete initial replay/synchronization and establish common live boundary
  const syncDeadline = performance.now() + opts.syncTimeoutMs;
  let lastSeenHighWater = Math.max(snapshotSeq, ...clients.map((c) => c.getLastSeq()));
  let stableSinceMono = performance.now();

  while (performance.now() < syncDeadline) {
    const openClients = clients.filter((c) => c.ws.readyState === WebSocket.OPEN);
    if (openClients.length === 0) break;

    const currentMax = Math.max(snapshotSeq, ...openClients.map((c) => c.getLastSeq()));
    const currentMin = Math.min(...openClients.map((c) => c.getLastSeq()));
    if (currentMax !== lastSeenHighWater) {
      lastSeenHighWater = currentMax;
      stableSinceMono = performance.now();
    }

    if (
      currentMin >= lastSeenHighWater &&
      performance.now() - stableSinceMono >= opts.syncSettleMs
    ) {
      break;
    }
    await sleep(50);
  }

  const liveStartSeq = Math.max(snapshotSeq, ...clients.map((c) => c.getLastSeq()));
  const liveEndSeq = liveStartSeq + opts.minBalls;
  console.log(
    `Stage 4 common live boundary locked: liveStartSeq=${liveStartSeq}, observing ${opts.minBalls} deliveries (${liveStartSeq + 1}..${liveEndSeq})`,
  );

  // Stage 5: Observe at least opts.minBalls consecutive live deliveries across ALL clients
  const liveDeadline = performance.now() + opts.timeoutMs;
  while (performance.now() < liveDeadline) {
    const openClients = clients.filter((c) => c.ws.readyState === WebSocket.OPEN);
    if (openClients.length === 0) break;
    const minSeq = Math.min(...openClients.map((c) => c.getLastSeq()));
    if (minSeq >= liveEndSeq) break;
    await sleep(100);
  }
  await sleep(300);

  const liveReport = evaluateLiveWindow({
    clients,
    failedConnectionErrors,
    requestedClients: opts.clients,
    handshakeDurationsMs,
    liveStartSeq,
    liveEndSeq,
    clockOffset,
    baselineVerified,
    initialReplayFloorSeq: snapshotSeq,
  });

  // Stage 6: Reconnect and ordered replay recovery test
  const reconnectCount = Math.min(opts.reconnectCount, clients.length);
  const subset = clients.slice(0, reconnectCount);
  const stayedSubset = clients.slice(reconnectCount);
  const stayAnchor = stayedSubset[stayedSubset.length - 1] ?? null;

  const disconnectCursors = subset.map((c) => c.getLastSeq());
  await Promise.all(subset.map((c) => c.close()));

  const maxDisconnectCursor = disconnectCursors.length ? Math.max(...disconnectCursors) : liveEndSeq;
  const gapTargetSeq = maxDisconnectCursor + opts.reconnectGapBalls;
  const gapDeadline = performance.now() + opts.timeoutMs;
  while (
    stayAnchor &&
    performance.now() < gapDeadline &&
    stayAnchor.getLastSeq() < gapTargetSeq
  ) {
    await sleep(150);
  }
  const serverSeqAtReconnect = stayAnchor ? stayAnchor.getLastSeq() : gapTargetSeq;
  const postReplayTargetSeq = serverSeqAtReconnect + opts.postReplayLiveBalls;

  const reconnectStartMono = performance.now();
  const reconnSettled = await Promise.allSettled(
    subset.map((c, idx) =>
      openClient(
        buildWsUrl(opts.wsUrl, opts.matchId, disconnectCursors[idx]),
        `${c.label}-reconn`,
        disconnectCursors[idx],
      ),
    ),
  );
  const reconnectedClients = reconnSettled.filter((r) => r.status === 'fulfilled').map((r) => r.value);
  const failedReconnectErrors = reconnSettled
    .filter((r) => r.status === 'rejected')
    .map((r) => r.reason?.message ?? String(r.reason));

  const recoveredAtByLabel = new Map();
  const reconnDeadline = performance.now() + opts.timeoutMs;
  while (performance.now() < reconnDeadline) {
    const elapsed = performance.now() - reconnectStartMono;
    for (const c of reconnectedClients) {
      if (!recoveredAtByLabel.has(c.label) && c.getLastSeq() >= serverSeqAtReconnect) {
        recoveredAtByLabel.set(c.label, elapsed);
      }
    }
    if (
      reconnectedClients.length > 0 &&
      reconnectedClients.every((c) => c.getLastSeq() >= postReplayTargetSeq)
    ) {
      break;
    }
    await sleep(50);
  }

  const unexpectedClosesOnStayed = [];
  for (const c of stayedSubset) {
    for (const closeEv of c.closeEvents) {
      if (!closeEv.intentional) {
        unexpectedClosesOnStayed.push({
          label: c.label,
          code: closeEv.code,
          reason: closeEv.reason ?? '',
        });
      }
    }
  }

  const reconnectReport = evaluateReconnectWindow({
    requestedClients: reconnectCount,
    reconnectedClients,
    failedReconnectErrors,
    serverSeqAtReconnect,
    postReplayTargetSeq,
    recoveryDurationsMs: Array.from(recoveredAtByLabel.values()),
    unexpectedClosesOnStayed,
  });

  // Clean shutdown of all sockets
  await Promise.all([
    ...stayedSubset.map((c) => c.close()),
    ...reconnectedClients.map((c) => c.close()),
  ]);

  // Stage 7: Final structured report
  const report = {
    methodology: {
      version: 'P12.5.1',
      apiUrl: opts.apiUrl,
      wsUrl: opts.wsUrl,
      matchId: opts.matchId,
      snapshotSeq,
      baselineVerified,
      clockOffsetNote:
        'HTTP Date headers have 1-second resolution and may originate from an edge proxy or app server rather than PostgreSQL createdAt.',
    },
    ...liveReport,
    reconnectStatistics: reconnectReport,
    overallAcceptance: {
      ...liveReport.acceptance,
      reconnect: reconnectReport.acceptance,
    },
  };

  console.log('=== LOAD TEST REPORT ===');
  console.log(JSON.stringify(report, null, 2));

  if (
    report.overallAcceptance.connections === 'FAIL' ||
    report.overallAcceptance.eventIntegrity === 'FAIL' ||
    report.overallAcceptance.latency === 'FAIL' ||
    report.overallAcceptance.simulatorInterval === 'FAIL' ||
    report.overallAcceptance.reconnect === 'FAIL'
  ) {
    process.exitCode = 1;
  }
}

const isDirectExecution =
  process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];

if (isDirectExecution) {
  runLoadTest(parseArgs(process.argv.slice(2))).catch((err) => {
    console.error('Load test failed:', err?.message ?? String(err));
    process.exit(1);
  });
}
