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
  });
});
