import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  analyzeClientSequence,
  classifyLatencySample,
  classifyOneSecondLatency,
  computeClockAdjustedBounds,
  computeStats,
  estimateClockOffsetBounds,
  evaluateLiveWindow,
  evaluateReconnectWindow,
  formatWsFailure,
} from './ws-load-test.mjs';

function makeEvent(seq, receivedAtMs, createdAtMs, overrides = {}) {
  const createdAt =
    overrides.createdAt !== undefined
      ? overrides.createdAt
      : createdAtMs !== null
        ? new Date(createdAtMs).toISOString()
        : 'not-a-date';
  const ts = classifyLatencySample(receivedAtMs, createdAt);
  return {
    seq,
    cycleNumber: overrides.cycleNumber ?? 1,
    inningsNumber: overrides.inningsNumber ?? 1,
    receivedAtMs,
    createdAtMs: ts.createdAtMs,
    rawDeltaMs: ts.rawDeltaMs,
    timestampValid: ts.valid,
  };
}

function makeClient(label, since, received, closeEvents = []) {
  return {
    label,
    since,
    received,
    closeEvents,
    getLastSeq: () =>
      received.reduce((max, e) => (e.seq > max ? e.seq : max), since),
  };
}

describe('ws-load-test benchmark methodology', () => {
  it('1. synchronizes clients normally and excludes initial handshake replay from live latency (scenarios 1, 2, 3, 4)', () => {
    const base = Date.parse('2026-12-26T10:00:00.000Z');
    // seq 11 happened during slow initial handshake (2500ms late!) and must be excluded after barrier liveStartSeq=11
    const c1 = makeClient('c-1', 10, [
      makeEvent(11, base + 2600, base + 100), // replay during handshake
      makeEvent(12, base + 2620, base + 2500),
      makeEvent(13, base + 5130, base + 5000),
    ]);
    const c2 = makeClient('c-2', 10, [
      makeEvent(11, base + 4000, base + 100), // slower client replay
      makeEvent(12, base + 2640, base + 2500),
      makeEvent(13, base + 5150, base + 5000),
    ]);

    const clockOffset = estimateClockOffsetBounds([
      { t0Ms: base + 100, t1Ms: base + 120, dateHeader: 'Sat, 26 Dec 2026 10:00:00 GMT' },
    ]);

    const report = evaluateLiveWindow({
      clients: [c1, c2],
      requestedClients: 2,
      handshakeDurationsMs: [50, 1800],
      liveStartSeq: 11,
      liveEndSeq: 13,
      clockOffset,
      baselineVerified: true,
      initialReplayFloorSeq: 10,
    });

    assert.equal(report.liveDeliveryStatistics.initialReplayExcludedEvents, 2);
    assert.equal(report.liveDeliveryStatistics.expectedEvents, 4);
    assert.equal(report.liveDeliveryStatistics.observedEvents, 4);
    assert.equal(report.liveDeliveryStatistics.missingEvents, 0);
    assert.equal(report.liveDeliveryStatistics.rawLatencyMs.max, 150);
    assert.equal(report.acceptance.eventIntegrity, 'PASS');
    assert.equal(report.acceptance.connections, 'PASS');
    assert.equal(report.fanOutStatistics.perBallSpreadMs.max, 20);
  });

  it('2. detects missing, duplicate, and out-of-order live deliveries (scenarios 5, 6, 7)', () => {
    const base = Date.parse('2026-12-26T10:00:00.000Z');
    const c1 = makeClient('c-1', 0, [
      makeEvent(1, base + 50, base),
      makeEvent(3, base + 5050, base + 5000), // missing seq 2
      makeEvent(3, base + 5060, base + 5000), // duplicate seq 3
      makeEvent(2, base + 5070, base + 2500), // out-of-order seq 2
    ]);

    const analysis = analyzeClientSequence(c1.received, 0, 4);
    assert.deepEqual(analysis.missingSeqs, [4]);
    assert.deepEqual(analysis.duplicateSeqs, [3]);
    assert.deepEqual(analysis.outOfOrderSeqs, [3, 2]);
  });

  it('3. handles positive clock skew without false FAIL (scenario 8)', () => {
    const serverBase = Date.parse('2026-12-26T10:00:00.000Z');
    // Local clock is +1500ms ahead of server
    const offset = estimateClockOffsetBounds([
      { t0Ms: serverBase + 1500, t1Ms: serverBase + 1540, dateHeader: new Date(serverBase).toUTCString() },
      { t0Ms: serverBase + 2500, t1Ms: serverBase + 2530, dateHeader: new Date(serverBase + 1000).toUTCString() },
    ]);
    assert.equal(offset.valid, true);
    assert.ok(offset.lowerMs >= 500 && offset.upperMs <= 1540);

    const adjusted = computeClockAdjustedBounds(
      { count: 1, min: 1650, avg: 1650, p50: 1650, p95: 1650, p99: 1650, max: 1650 },
      { valid: true, lowerMs: 1400, upperMs: 1600, uncertaintyMs: 200 },
    );
    assert.deepEqual(adjusted.max, { lowerMs: 50, upperMs: 250 });

    const verdict = classifyOneSecondLatency({
      rawStats: { count: 1, min: 1650, avg: 1650, p50: 1650, p95: 1650, p99: 1650, max: 1650 },
      clockOffset: { valid: true, lowerMs: 1400, upperMs: 1600, uncertaintyMs: 200 },
      baselineVerified: true,
    });
    assert.equal(verdict.status, 'PASS');
  });

  it('4. preserves negative clock skew without silently clamping to zero (scenario 9)', () => {
    const base = Date.parse('2026-12-26T10:00:00.000Z');
    const sample = classifyLatencySample(base - 450, new Date(base).toISOString());
    assert.equal(sample.valid, true);
    assert.equal(sample.rawDeltaMs, -450);

    const stats = computeStats([-450, -300]);
    assert.equal(stats.min, -450);
    assert.equal(stats.max, -300);
  });

  it('5. reports INCONCLUSIVE for uncertain/inconsistent clock offsets and invalid timestamps (scenarios 10, 11)', () => {
    const badOffset = estimateClockOffsetBounds([
      { t0Ms: 1000, t1Ms: 1050, dateHeader: 'Sat, 26 Dec 2026 10:00:05 GMT' },
      { t0Ms: 1200, t1Ms: 1250, dateHeader: 'Sat, 26 Dec 2026 10:00:00 GMT' },
    ]);
    assert.equal(badOffset.valid, false);

    const v1 = classifyOneSecondLatency({
      rawStats: { count: 1, max: 500 },
      clockOffset: badOffset,
      baselineVerified: true,
    });
    assert.equal(v1.status, 'INCONCLUSIVE');

    const badTs = classifyLatencySample(Date.now(), 'invalid-timestamp');
    assert.equal(badTs.valid, false);
    assert.equal(badTs.rawDeltaMs, null);

    const v2 = classifyOneSecondLatency({
      rawStats: { count: 1, max: 200 },
      invalidTimestampCount: 1,
      clockOffset: { valid: true, lowerMs: 0, upperMs: 50, uncertaintyMs: 50 },
      baselineVerified: true,
    });
    assert.equal(v2.status, 'INCONCLUSIVE');
  });

  it('6. classifies true latency > 1000ms as FAIL and threshold-crossing uncertainty as INCONCLUSIVE (scenarios 12, 13)', () => {
    const failVerdict = classifyOneSecondLatency({
      rawStats: { count: 1, max: 1800 },
      clockOffset: { valid: true, lowerMs: 100, upperMs: 300, uncertaintyMs: 200 },
      baselineVerified: true,
    });
    assert.equal(failVerdict.status, 'FAIL');
    assert.equal(failVerdict.maxLowerBoundMs, 1500);

    const crossingVerdict = classifyOneSecondLatency({
      rawStats: { count: 1, max: 1400 },
      clockOffset: { valid: true, lowerMs: 100, upperMs: 700, uncertaintyMs: 600 },
      baselineVerified: true,
    });
    assert.equal(crossingVerdict.status, 'INCONCLUSIVE');
    assert.equal(crossingVerdict.maxLowerBoundMs, 700);
    assert.equal(crossingVerdict.maxUpperBoundMs, 1300);

    // Unverified remote timestamp baseline must remain INCONCLUSIVE
    const unverifiedRemote = classifyOneSecondLatency({
      rawStats: { count: 1, max: 1650 },
      clockOffset: { valid: true, lowerMs: 1400, upperMs: 1600, uncertaintyMs: 200 },
      baselineVerified: false,
    });
    assert.equal(unverifiedRemote.status, 'INCONCLUSIVE');
    assert.equal(unverifiedRemote.assumingSharedClockVerdict, 'PASS');
  });

  it('7. evaluates ordered reconnect recovery and detects unexpected disconnections (scenarios 14, 15)', () => {
    const base = Date.parse('2026-12-26T10:00:00.000Z');
    const reconn = makeClient('c-1-reconn', 10, [
      makeEvent(11, base + 100, base - 5000),
      makeEvent(12, base + 105, base - 2500),
      makeEvent(13, base + 110, base),
      makeEvent(14, base + 2600, base + 2500),
    ]);

    const okReport = evaluateReconnectWindow({
      requestedClients: 1,
      reconnectedClients: [reconn],
      serverSeqAtReconnect: 13,
      postReplayTargetSeq: 14,
      recoveryDurationsMs: [110],
    });
    assert.equal(okReport.acceptance, 'PASS');
    assert.equal(okReport.missingEvents, 0);
    assert.equal(okReport.duplicateEvents, 0);
    assert.equal(okReport.outOfOrderEvents, 0);

    const droppedLive = makeClient(
      'c-2',
      0,
      [makeEvent(1, base + 50, base)],
      [{ code: 1013, reason: 'Sequence gap detected', intentional: false, lastSeq: 1 }],
    );
    const liveDropReport = evaluateLiveWindow({
      clients: [droppedLive],
      requestedClients: 1,
      handshakeDurationsMs: [20],
      liveStartSeq: 0,
      liveEndSeq: 1,
      clockOffset: { valid: true, lowerMs: 0, upperMs: 50, uncertaintyMs: 50 },
    });
    assert.equal(liveDropReport.connectionStatistics.unexpectedDisconnections, 1);
    assert.equal(liveDropReport.connectionStatistics.closeCodes['1013'], 1);
    assert.equal(liveDropReport.acceptance.connections, 'FAIL');
  });

  it('8. tracks match cycle transitions during live measurement without false errors (scenario 16)', () => {
    const base = Date.parse('2026-12-26T10:00:00.000Z');
    const c1 = makeClient('c-1', 100, [
      makeEvent(101, base + 60, base, { cycleNumber: 5, inningsNumber: 2 }),
      makeEvent(102, base + 2560, base + 2500, { cycleNumber: 6, inningsNumber: 1 }),
    ]);

    const report = evaluateLiveWindow({
      clients: [c1],
      requestedClients: 1,
      handshakeDurationsMs: [15],
      liveStartSeq: 100,
      liveEndSeq: 102,
      clockOffset: { valid: true, lowerMs: 0, upperMs: 50, uncertaintyMs: 50 },
    });

    assert.equal(report.acceptance.eventIntegrity, 'PASS');
    assert.deepEqual(report.liveDeliveryStatistics.cycleTransitions, [
      { seq: 102, fromCycle: 5, toCycle: 6 },
    ]);
  });

  it('9. formats empty AggregateError and HTTP/close failures with useful diagnostics', () => {
    const aggErr = new AggregateError(
      [Object.assign(new Error('connect ETIMEDOUT'), { code: 'ETIMEDOUT' })],
      '',
    );
    const formatted = formatWsFailure('client-12', 'handshake_error', aggErr);
    assert.match(formatted, /stage=handshake_error/);
    assert.match(formatted, /name=AggregateError/);
    assert.match(formatted, /ETIMEDOUT/);

    const httpFail = formatWsFailure('client-4', 'handshake_http', null, { httpStatus: 503 });
    assert.match(httpFail, /stage=handshake_http/);
    assert.match(httpFail, /httpStatus=503/);

    const closeFail = formatWsFailure('client-7', 'handshake_close', null, {
      closeCode: 1013,
      closeReason: 'Sequence gap detected',
    });
    assert.match(closeFail, /closeCode=1013/);
    assert.match(closeFail, /Sequence gap detected/);
  });
});
