import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildMatchWebSocketUrl,
  calculateReconnectDelayMs,
} from '../services/websocketClient';
import type { BallWsEvent } from '../types/realtime';
import { useMatchSocket } from './useMatchSocket';

function makeBall(seq: number, matchId = 'demo'): BallWsEvent {
  return {
    type: 'ball',
    matchId,
    cycleNumber: 1,
    inningsNumber: 1,
    seq,
    overNumber: 0,
    deliveryInOver: seq,
    overs: `0.${seq}`,
    batterName: 'Aarav Sharma',
    bowlerName: 'Lachlan Price',
    outcome: 'SINGLE',
    batterRuns: 1,
    extraRuns: 0,
    totalRuns: 1,
    isLegal: true,
    isWicket: false,
    scoreAfter: seq,
    wicketsAfter: 0,
    legalBallsAfter: seq,
    createdAt: '2026-12-25T10:00:00.000Z',
  };
}

class FakeWebSocket {
  static OPEN = 1;
  static CONNECTING = 0;
  static CLOSED = 3;

  readyState = FakeWebSocket.CONNECTING;
  url: string;
  onopen: ((ev: Event) => void) | null = null;
  onmessage: ((ev: MessageEvent<unknown>) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  onclose: ((ev: CloseEvent) => void) | null = null;
  closed = false;

  constructor(url: string) {
    this.url = url;
  }

  simulateOpen() {
    this.readyState = FakeWebSocket.OPEN;
    this.onopen?.(new Event('open'));
  }

  simulateMessage(data: unknown) {
    this.onmessage?.(new MessageEvent('message', { data: JSON.stringify(data) }));
  }

  simulateClose() {
    this.readyState = FakeWebSocket.CLOSED;
    this.onclose?.(new CloseEvent('close'));
  }

  close() {
    this.closed = true;
    this.readyState = FakeWebSocket.CLOSED;
  }
}

describe('websocketClient helpers', () => {
  it('builds URL using URLSearchParams cleanly', () => {
    expect(buildMatchWebSocketUrl('ws://localhost:3000/ws', 'demo', 12)).toBe(
      'ws://localhost:3000/ws?matchId=demo&since=12',
    );
    expect(buildMatchWebSocketUrl('ws://localhost:3000/ws', 'demo', -5)).toBe(
      'ws://localhost:3000/ws?matchId=demo&since=0',
    );
  });

  it('calculates bounded exponential backoff with jitter', () => {
    expect(calculateReconnectDelayMs(0, { randomFn: () => 0.5 })).toBe(1000);
    expect(calculateReconnectDelayMs(1, { randomFn: () => 0.5 })).toBe(2000);
    expect(calculateReconnectDelayMs(2, { randomFn: () => 1.0 })).toBe(4800);
    expect(calculateReconnectDelayMs(20, { randomFn: () => 1.0 })).toBe(30000);
  });
});

describe('useMatchSocket', () => {
  const originalOnLineDescriptor = Object.getOwnPropertyDescriptor(
    navigator,
    'onLine',
  );

  const setNavigatorOnLine = (value: boolean) => {
    Object.defineProperty(navigator, 'onLine', {
      configurable: true,
      get: () => value,
    });
  };

  beforeEach(() => {
    vi.useFakeTimers();
    setNavigatorOnLine(true);
  });

  afterEach(() => {
    vi.useRealTimers();
    if (originalOnLineDescriptor) {
      Object.defineProperty(navigator, 'onLine', originalOnLineDescriptor);
    } else {
      setNavigatorOnLine(true);
    }
    vi.restoreAllMocks();
  });

  it('handles ordered balls, suppresses duplicates, detects gaps, and reconnects from last applied seq', () => {
    const sockets: FakeWebSocket[] = [];
    const received: number[] = [];
    const gaps: Array<[number, number]> = [];

    const { result, unmount } = renderHook(() =>
      useMatchSocket({
        matchId: 'demo',
        initialSince: 0,
        baseUrl: 'ws://localhost:3000/ws',
        onBall: (evt) => {
          received.push(evt.seq);
        },
        onGap: (expected, actual) => {
          gaps.push([expected, actual]);
        },
        createSocket: (url) => {
          const sock = new FakeWebSocket(url);
          sockets.push(sock);
          return sock as unknown as WebSocket;
        },
        randomFn: () => 0.5,
      }),
    );

    expect(sockets).toHaveLength(1);
    expect(sockets[0].url).toBe('ws://localhost:3000/ws?matchId=demo&since=0');
    expect(result.current.status).toBe('connecting');

    act(() => {
      sockets[0].simulateOpen();
    });
    expect(result.current.status).toBe('connected');

    act(() => {
      sockets[0].simulateMessage(makeBall(1));
      sockets[0].simulateMessage(makeBall(1)); // duplicate ignored
      sockets[0].simulateMessage(makeBall(2));
      sockets[0].simulateMessage({ type: 'commentary', text: 'ignored' }); // non-ball ignored
    });
    expect(received).toStrictEqual([1, 2]);
    expect(result.current.lastSeq).toBe(2);

    // Gap (expected 3, got 5) triggers close & reconnect from since=2
    act(() => {
      sockets[0].simulateMessage(makeBall(5));
    });
    expect(gaps).toStrictEqual([[3, 5]]);
    expect(result.current.hasGap).toBe(true);
    expect(result.current.lastSeq).toBe(2);
    expect(result.current.status).toBe('reconnecting');

    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(sockets).toHaveLength(2);
    expect(sockets[1].url).toBe('ws://localhost:3000/ws?matchId=demo&since=2');

    // Stale callback from old socket is ignored
    act(() => {
      sockets[0].simulateMessage(makeBall(3));
    });
    expect(received).toStrictEqual([1, 2]);

    unmount();
    expect(sockets[1].closed).toBe(true);
  });

  it('closes previous socket on matchId change and cancels pending reconnect timer on unmount', () => {
    const sockets: FakeWebSocket[] = [];
    const { rerender, unmount } = renderHook(
      ({ matchId }: { matchId: string }) =>
        useMatchSocket({
          matchId,
          baseUrl: 'ws://localhost:3000/ws',
          createSocket: (url) => {
            const sock = new FakeWebSocket(url);
            sockets.push(sock);
            return sock as unknown as WebSocket;
          },
          randomFn: () => 0.5,
        }),
      { initialProps: { matchId: 'demo' } },
    );

    expect(sockets).toHaveLength(1);
    rerender({ matchId: 'other' });
    expect(sockets[0].closed).toBe(true);
    expect(sockets).toHaveLength(2);
    expect(sockets[1].url).toBe('ws://localhost:3000/ws?matchId=other&since=0');

    // Schedule reconnect then unmount before timer fires
    act(() => {
      sockets[1].simulateClose();
    });
    unmount();
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(sockets).toHaveLength(2);
  });

  it('does not advance cursor when onBall returns false', () => {
    const sockets: FakeWebSocket[] = [];
    const { result } = renderHook(() =>
      useMatchSocket({
        matchId: 'demo',
        baseUrl: 'ws://localhost:3000/ws',
        onBall: () => false,
        createSocket: (url) => {
          const sock = new FakeWebSocket(url);
          sockets.push(sock);
          return sock as unknown as WebSocket;
        },
      }),
    );

    act(() => {
      sockets[0].simulateOpen();
      sockets[0].simulateMessage(makeBall(1));
    });
    expect(result.current.lastSeq).toBe(0);
  });

  it('handles valid leaderboard/prediction_window events without advancing ball cursor and notifies onReconnect', () => {
    const sockets: FakeWebSocket[] = [];
    const leaderboards: number[] = [];
    const windows: Array<number | null> = [];
    let reconnectCalls = 0;

    const { result } = renderHook(() =>
      useMatchSocket({
        matchId: 'demo',
        baseUrl: 'ws://localhost:3000/ws',
        onLeaderboard: (evt) => leaderboards.push(evt.cycleNumber),
        onPredictionWindow: (evt) => windows.push(evt.over),
        onReconnect: () => {
          reconnectCalls += 1;
        },
        createSocket: (url) => {
          const sock = new FakeWebSocket(url);
          sockets.push(sock);
          return sock as unknown as WebSocket;
        },
        randomFn: () => 0.5,
      }),
    );

    act(() => {
      sockets[0].simulateOpen();
      sockets[0].simulateMessage({
        type: 'leaderboard',
        matchId: 'demo',
        cycleNumber: 1,
        leaderboard: [
          {
            rank: 1,
            userId: 'u1',
            name: 'Alice',
            points: 10,
            totalPredictions: 1,
            correctPredictions: 1,
            adjacentPredictions: 0,
            incorrectPredictions: 0,
          },
        ],
      });
      sockets[0].simulateMessage({
        type: 'prediction_window',
        matchId: 'demo',
        cycleNumber: 1,
        innings: 1,
        over: 4,
        isOpen: true,
      });
      // Malformed non-ball event should be ignored safely
      sockets[0].simulateMessage({ type: 'leaderboard', matchId: 'demo' });
      sockets[0].simulateMessage({ type: 'prediction_window', matchId: 'demo', cycleNumber: 0 });
    });

    expect(leaderboards).toStrictEqual([1]);
    expect(windows).toStrictEqual([4]);
    expect(result.current.lastSeq).toBe(0);

    // Reconnect triggers onReconnect callback for REST refresh
    act(() => {
      sockets[0].simulateClose();
    });
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    act(() => {
      sockets[1].simulateOpen();
    });
    expect(reconnectCalls).toBe(1);
  });

  it('handles valid chat events without advancing ball seq cursor and ignores wrong-match or malformed chat events', () => {
    const sockets: FakeWebSocket[] = [];
    const receivedChatIds: string[] = [];

    const { result } = renderHook(() =>
      useMatchSocket({
        matchId: 'demo',
        baseUrl: 'ws://localhost:3000/ws',
        onChat: (evt) => receivedChatIds.push(evt.message.id),
        createSocket: (url) => {
          const sock = new FakeWebSocket(url);
          sockets.push(sock);
          return sock as unknown as WebSocket;
        },
      }),
    );

    act(() => {
      sockets[0].simulateOpen();
      // Valid chat event
      sockets[0].simulateMessage({
        type: 'chat',
        matchId: 'demo',
        message: {
          id: 'm1',
          matchId: 'demo',
          cycleNumber: 1,
          user: { id: 'u1', name: 'Alice' },
          text: 'What a six!',
          createdAt: '2026-12-25T12:00:00.000Z',
        },
      });
      // Wrong match ignored
      sockets[0].simulateMessage({
        type: 'chat',
        matchId: 'other',
        message: {
          id: 'm2',
          matchId: 'other',
          cycleNumber: 1,
          user: { id: 'u1', name: 'Alice' },
          text: 'Wrong room',
          createdAt: '2026-12-25T12:00:01.000Z',
        },
      });
      // Malformed ignored
      sockets[0].simulateMessage({ type: 'chat', matchId: 'demo', message: { text: '' } });
    });

    expect(receivedChatIds).toStrictEqual(['m1']);
    expect(result.current.lastSeq).toBe(0);
  });

  it('handles valid commentary events without advancing ball seq cursor and ignores wrong-match or malformed commentary', () => {
    const sockets: FakeWebSocket[] = [];
    const receivedSeqs: number[] = [];

    const { result } = renderHook(() =>
      useMatchSocket({
        matchId: 'demo',
        baseUrl: 'ws://localhost:3000/ws',
        onCommentary: (evt) => receivedSeqs.push(evt.seq),
        createSocket: (url) => {
          const sock = new FakeWebSocket(url);
          sockets.push(sock);
          return sock as unknown as WebSocket;
        },
      }),
    );

    act(() => {
      sockets[0].simulateOpen();
      sockets[0].simulateMessage({
        type: 'commentary',
        matchId: 'demo',
        cycleNumber: 1,
        seq: 7,
        commentary: 'Great batting off Mitchell Hale. Score is 14/0.',
        source: 'AI',
        updatedAt: '2026-12-25T12:00:00.000Z',
      });
      sockets[0].simulateMessage({
        type: 'commentary',
        matchId: 'other',
        cycleNumber: 1,
        seq: 8,
        commentary: 'Wrong room.',
        source: 'AI',
        updatedAt: '2026-12-25T12:00:01.000Z',
      });
      sockets[0].simulateMessage({
        type: 'commentary',
        matchId: 'demo',
        cycleNumber: 1,
        seq: 9,
        commentary: '',
        source: 'UNKNOWN',
        updatedAt: '2026-12-25T12:00:02.000Z',
      });
    });

    expect(receivedSeqs).toStrictEqual([7]);
    expect(result.current.lastSeq).toBe(0);
  });

  it('transitions to offline immediately when browser offline fires while WS remains OPEN, stops retries, and reconnects on online', () => {
    const sockets: FakeWebSocket[] = [];
    const received: number[] = [];
    let reconnectCalls = 0;
    let syncedCalls = 0;

    const { result, unmount } = renderHook(() =>
      useMatchSocket({
        matchId: 'demo',
        initialSince: 10,
        baseUrl: 'ws://localhost:3000/ws',
        deferLiveUntilSynced: true,
        onBall: (evt) => {
          received.push(evt.seq);
        },
        onReconnect: () => {
          reconnectCalls += 1;
        },
        onSynced: () => {
          syncedCalls += 1;
        },
        createSocket: (url) => {
          const sock = new FakeWebSocket(url);
          sockets.push(sock);
          return sock as unknown as WebSocket;
        },
        randomFn: () => 0.5,
      }),
    );

    act(() => {
      sockets[0].simulateOpen();
      sockets[0].simulateMessage(makeBall(11));
    });
    expect(result.current.status).toBe('connected');
    expect(result.current.lastSeq).toBe(11);

    // Windows loses internet while socket readyState stays OPEN (no close frame received)
    act(() => {
      setNavigatorOnLine(false);
      window.dispatchEvent(new Event('offline'));
    });
    expect(result.current.status).toBe('offline');
    expect(sockets[0].closed).toBe(true);

    // Advance time significantly: must NOT spam reconnect attempts while offline
    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(sockets).toHaveLength(1);
    expect(result.current.status).toBe('offline');

    // Connectivity returns -> automatically opens single reconnect socket from last applied seq=11
    act(() => {
      setNavigatorOnLine(true);
      window.dispatchEvent(new Event('online'));
    });
    expect(sockets).toHaveLength(2);
    expect(sockets[1].url).toBe('ws://localhost:3000/ws?matchId=demo&since=11');
    expect(result.current.status).toBe('reconnecting');

    // Handshake opens, stays reconnecting until replay reaches serverLatestSeq=13
    act(() => {
      sockets[1].simulateOpen();
      result.current.syncWithServerSeq(13);
    });
    expect(reconnectCalls).toBe(1);
    expect(result.current.status).toBe('reconnecting');

    // Ordered replay with duplicate seq=11 ignored
    act(() => {
      sockets[1].simulateMessage(makeBall(11));
      sockets[1].simulateMessage(makeBall(12));
    });
    expect(result.current.status).toBe('reconnecting');
    expect(received).toStrictEqual([11, 12]);

    act(() => {
      sockets[1].simulateMessage(makeBall(13));
    });
    expect(received).toStrictEqual([11, 12, 13]);
    expect(result.current.lastSeq).toBe(13);
    expect(result.current.status).toBe('connected');
    expect(syncedCalls).toBe(1);

    unmount();
  });

  it('starts in offline state when navigator.onLine is false and connects once online fires', () => {
    setNavigatorOnLine(false);
    const sockets: FakeWebSocket[] = [];

    const { result, unmount } = renderHook(() =>
      useMatchSocket({
        matchId: 'demo',
        initialSince: 5,
        baseUrl: 'ws://localhost:3000/ws',
        createSocket: (url) => {
          const sock = new FakeWebSocket(url);
          sockets.push(sock);
          return sock as unknown as WebSocket;
        },
      }),
    );

    expect(result.current.status).toBe('offline');
    expect(sockets).toHaveLength(0);

    act(() => {
      setNavigatorOnLine(true);
      window.dispatchEvent(new Event('online'));
    });
    expect(sockets).toHaveLength(1);
    expect(sockets[0].url).toBe('ws://localhost:3000/ws?matchId=demo&since=5');
    expect(result.current.status).toBe('reconnecting');

    unmount();
    expect(sockets[0].closed).toBe(true);
  });

  it('detects stale silent connections after threshold, ignores non-ball keep-noise, avoids false positives at normal intervals, and skips stale check for completed matches', () => {
    const sockets: FakeWebSocket[] = [];

    const { result, rerender, unmount } = renderHook(
      ({ isMatchLive }: { isMatchLive: boolean }) =>
        useMatchSocket({
          matchId: 'demo',
          initialSince: 0,
          baseUrl: 'ws://localhost:3000/ws',
          isMatchLive,
          staleTimeoutMs: 10_000,
          createSocket: (url) => {
            const sock = new FakeWebSocket(url);
            sockets.push(sock);
            return sock as unknown as WebSocket;
          },
        }),
      { initialProps: { isMatchLive: true } },
    );

    act(() => {
      sockets[0].simulateOpen();
    });
    expect(result.current.status).toBe('connected');

    // Normal 2.5s delivery cadence never triggers stale
    for (let seq = 1; seq <= 6; seq += 1) {
      act(() => {
        vi.advanceTimersByTime(2500);
        sockets[0].simulateMessage(makeBall(seq));
      });
      expect(result.current.status).toBe('connected');
    }

    // Commentary / prediction_window events must NOT reset stale timer when ball stream stops
    act(() => {
      vi.advanceTimersByTime(6000);
      sockets[0].simulateMessage({
        type: 'commentary',
        matchId: 'demo',
        cycleNumber: 1,
        seq: 6,
        commentary: 'Late AI commentary',
        source: 'AI',
        updatedAt: '2026-12-25T10:00:20.000Z',
      });
      sockets[0].simulateMessage({
        type: 'prediction_window',
        matchId: 'demo',
        cycleNumber: 1,
        innings: 1,
        over: 4,
        isOpen: true,
      });
      vi.advanceTimersByTime(4000);
    });
    expect(result.current.status).toBe('stale');

    // Recovering ball returns immediately to connected
    act(() => {
      sockets[0].simulateMessage(makeBall(7));
    });
    expect(result.current.status).toBe('connected');

    // Completed match must never transition to stale during silence
    rerender({ isMatchLive: false });
    act(() => {
      vi.advanceTimersByTime(30_000);
    });
    expect(result.current.status).toBe('connected');

    unmount();
  });

  it('prevents duplicate sockets on repeated online/offline transitions and cleans up listeners/timers on unmount', () => {
    const addSpy = vi.spyOn(window, 'addEventListener');
    const removeSpy = vi.spyOn(window, 'removeEventListener');
    const sockets: FakeWebSocket[] = [];

    const { result, unmount } = renderHook(() =>
      useMatchSocket({
        matchId: 'demo',
        baseUrl: 'ws://localhost:3000/ws',
        staleTimeoutMs: 10_000,
        createSocket: (url) => {
          const sock = new FakeWebSocket(url);
          sockets.push(sock);
          return sock as unknown as WebSocket;
        },
        randomFn: () => 0.5,
      }),
    );

    expect(sockets).toHaveLength(1);
    act(() => {
      sockets[0].simulateOpen();
    });

    // Repeated online events while socket is OPEN must not create duplicate sockets
    act(() => {
      window.dispatchEvent(new Event('online'));
      window.dispatchEvent(new Event('online'));
    });
    expect(sockets).toHaveLength(1);

    // Flapping offline/online/offline/online cleanly closes previous and keeps only one active socket
    act(() => {
      setNavigatorOnLine(false);
      window.dispatchEvent(new Event('offline'));
      window.dispatchEvent(new Event('offline'));
    });
    expect(result.current.status).toBe('offline');
    expect(sockets[0].closed).toBe(true);

    act(() => {
      setNavigatorOnLine(true);
      window.dispatchEvent(new Event('online'));
      window.dispatchEvent(new Event('online'));
    });
    expect(sockets).toHaveLength(2);
    expect(sockets[1].closed).toBe(false);

    unmount();
    expect(sockets[1].closed).toBe(true);

    const addedEvents = addSpy.mock.calls.map(([name]) => name);
    const removedEvents = removeSpy.mock.calls.map(([name]) => name);
    expect(addedEvents).toContain('offline');
    expect(addedEvents).toContain('online');
    expect(removedEvents).toContain('offline');
    expect(removedEvents).toContain('online');

    // Post-unmount events and timers must not create sockets
    act(() => {
      window.dispatchEvent(new Event('online'));
      vi.advanceTimersByTime(60_000);
    });
    expect(sockets).toHaveLength(2);
  });

  it('keeps gap recovery in reconnecting until all missing deliveries through gap target are replayed', () => {
    const sockets: FakeWebSocket[] = [];
    const received: number[] = [];

    const { result, unmount } = renderHook(() =>
      useMatchSocket({
        matchId: 'demo',
        baseUrl: 'ws://localhost:3000/ws',
        onBall: (evt) => {
          received.push(evt.seq);
        },
        createSocket: (url) => {
          const sock = new FakeWebSocket(url);
          sockets.push(sock);
          return sock as unknown as WebSocket;
        },
        randomFn: () => 0.5,
      }),
    );

    act(() => {
      sockets[0].simulateOpen();
      sockets[0].simulateMessage(makeBall(1));
      sockets[0].simulateMessage(makeBall(4)); // gap: expected 2, saw 4
    });
    expect(result.current.hasGap).toBe(true);
    expect(result.current.status).toBe('reconnecting');

    act(() => {
      vi.advanceTimersByTime(1000);
      sockets[1].simulateOpen();
    });
    expect(result.current.status).toBe('reconnecting');
    expect(result.current.hasGap).toBe(true);

    act(() => {
      sockets[1].simulateMessage(makeBall(2));
      sockets[1].simulateMessage(makeBall(3));
    });
    // Still missing seq 4
    expect(result.current.status).toBe('reconnecting');
    expect(result.current.hasGap).toBe(true);

    act(() => {
      sockets[1].simulateMessage(makeBall(4));
    });
    expect(received).toStrictEqual([1, 2, 3, 4]);
    expect(result.current.hasGap).toBe(false);
    expect(result.current.status).toBe('connected');

    unmount();
  });
});
