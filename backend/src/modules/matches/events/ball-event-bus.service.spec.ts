import { BallCommittedEvent } from './ball-committed.event';
import { BallEventBusService } from './ball-event-bus.service';

function makeEvent(matchId: string, seq: number): BallCommittedEvent {
  return {
    type: 'ball',
    matchId,
    cycleNumber: 1,
    inningsNumber: 1,
    overNumber: 0,
    deliveryInOver: seq,
    seq,
    ball: {} as BallCommittedEvent['ball'],
    match: {} as BallCommittedEvent['match'],
    overCompleted: false,
    inningsCompleted: false,
    matchCompleted: false,
    committedAt: new Date().toISOString(),
  };
}

describe('BallEventBusService', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('buffers out-of-order commits and publishes strictly in ascending seq order', () => {
    const bus = new BallEventBusService();
    const received: number[] = [];
    bus.subscribe((event) => received.push(event.seq));

    bus.seedLastSeq('demo', 0);
    bus.publish(makeEvent('demo', 2));
    bus.publish(makeEvent('demo', 3));
    expect(received).toStrictEqual([]);

    bus.publish(makeEvent('demo', 1));
    expect(received).toStrictEqual([1, 2, 3]);

    // Duplicate seq is ignored
    bus.publish(makeEvent('demo', 2));
    expect(received).toStrictEqual([1, 2, 3]);
    bus.onModuleDestroy();
  });

  it('recovers from a permanently missing commit ack after gap timeout without deadlocking', () => {
    jest.useFakeTimers();
    const bus = new BallEventBusService();
    bus.configureGapRecovery(1500, 50);

    const received: number[] = [];
    bus.subscribe((event) => received.push(event.seq));

    // Seed at 798; simulate seq 799 committing in DB with lost ACK before publish()
    bus.seedLastSeq('demo', 798);
    bus.publish(makeEvent('demo', 800));
    bus.publish(makeEvent('demo', 801));
    expect(received).toStrictEqual([]);
    expect(bus.getPendingCount('demo')).toBe(2);

    jest.advanceTimersByTime(1500);
    expect(received).toStrictEqual([800, 801]);
    expect(bus.getPendingCount('demo')).toBe(0);

    // Subsequent live balls publish immediately again
    bus.publish(makeEvent('demo', 802));
    expect(received).toStrictEqual([800, 801, 802]);
    bus.onModuleDestroy();
  });

  it('bounds pending buffer and force-flushes when maxPendingPerMatch is reached', () => {
    const bus = new BallEventBusService();
    bus.configureGapRecovery(60_000, 3);

    const received: number[] = [];
    bus.subscribe((event) => received.push(event.seq));

    bus.seedLastSeq('demo', 10);
    bus.publish(makeEvent('demo', 12));
    bus.publish(makeEvent('demo', 13));
    expect(received).toStrictEqual([]);

    // 3rd buffered event hits cap -> immediately flushes in ascending order
    bus.publish(makeEvent('demo', 14));
    expect(received).toStrictEqual([12, 13, 14]);
    expect(bus.getPendingCount('demo')).toBe(0);
    bus.onModuleDestroy();
  });

  it('advances cursor safely even when a listener throws', () => {
    const bus = new BallEventBusService();
    const received: number[] = [];
    bus.subscribe(() => {
      throw new Error('boom');
    });
    bus.subscribe((event) => received.push(event.seq));

    bus.seedLastSeq('demo', 0);
    bus.publish(makeEvent('demo', 1));
    bus.publish(makeEvent('demo', 2));
    expect(received).toStrictEqual([1, 2]);
    bus.onModuleDestroy();
  });

  it('flushes immediately without skipping when delayed publication arrives before timeout', () => {
    jest.useFakeTimers();
    const bus = new BallEventBusService();
    bus.configureGapRecovery(1500, 50);

    const received: number[] = [];
    bus.subscribe((event) => received.push(event.seq));

    bus.seedLastSeq('demo', 5);
    bus.publish(makeEvent('demo', 7));
    expect(received).toStrictEqual([]);

    // Delayed seq 6 arrives before 1500ms timeout
    jest.advanceTimersByTime(500);
    bus.publish(makeEvent('demo', 6));
    expect(received).toStrictEqual([6, 7]);
    expect(bus.getPendingCount('demo')).toBe(0);

    // Timer was cleared; advancing past timeout does not re-emit anything
    jest.advanceTimersByTime(2000);
    expect(received).toStrictEqual([6, 7]);
    bus.onModuleDestroy();
  });

  it('ignores delayed publication arriving after gap timeout and handles multiple missing seqs', () => {
    jest.useFakeTimers();
    const bus = new BallEventBusService();
    bus.configureGapRecovery(1500, 50);

    const received: number[] = [];
    bus.subscribe((event) => received.push(event.seq));

    bus.seedLastSeq('demo', 1);
    // Both seq 2 and seq 3 are missing; 4 and 5 arrive
    bus.publish(makeEvent('demo', 4));
    bus.publish(makeEvent('demo', 5));

    jest.advanceTimersByTime(1500);
    expect(received).toStrictEqual([4, 5]);
    expect(bus.getPendingCount('demo')).toBe(0);

    // Late seq 2 and seq 3 arrive after timeout -> ignored defensively
    bus.publish(makeEvent('demo', 2));
    bus.publish(makeEvent('demo', 3));
    expect(received).toStrictEqual([4, 5]);
    bus.onModuleDestroy();
  });

  it('clears pending gap timers cleanly on module destroy', () => {
    jest.useFakeTimers();
    const bus = new BallEventBusService();
    bus.configureGapRecovery(1500, 50);

    const received: number[] = [];
    bus.subscribe((event) => received.push(event.seq));

    bus.seedLastSeq('demo', 0);
    bus.publish(makeEvent('demo', 2));
    expect(received).toStrictEqual([]);

    bus.onModuleDestroy();
    jest.advanceTimersByTime(5000);
    expect(received).toStrictEqual([]);
  });
});
