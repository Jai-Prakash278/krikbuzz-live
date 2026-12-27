import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import { StrictMode } from 'react';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../contexts/AuthContext';
import * as analyticsService from '../services/analyticsService';
import * as matchesService from '../services/matchesService';
import * as predictionsService from '../services/predictionsService';
import type { MatchSummary } from '../types/match';
import { HomePage } from './HomePage';

class MockWebSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;

  readonly url: string;
  readyState = MockWebSocket.CONNECTING;
  onopen: ((ev: Event) => void) | null = null;
  onmessage: ((ev: MessageEvent) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  onclose: ((ev: CloseEvent) => void) | null = null;
  closeCalled = false;

  constructor(url: string) {
    this.url = url;
  }

  emitOpen() {
    this.readyState = MockWebSocket.OPEN;
    this.onopen?.({} as Event);
  }

  emitJson(payload: unknown) {
    this.onmessage?.({ data: JSON.stringify(payload) } as MessageEvent);
  }

  close() {
    this.closeCalled = true;
    this.readyState = MockWebSocket.CLOSED;
  }
}

function makeMatch(overrides: Partial<MatchSummary> = {}): MatchSummary {
  return {
    id: 'demo',
    teamA: { id: 'ta', name: 'India', shortName: 'IND' },
    teamB: { id: 'tb', name: 'Australia', shortName: 'AUS' },
    format: 'T20',
    status: 'LIVE',
    currentCycle: 2,
    currentInningsNumber: 1,
    maxOvers: 20,
    battingTeamShortName: 'IND',
    bowlingTeamShortName: 'AUS',
    score: 54,
    wickets: 1,
    extras: 3,
    legalBalls: 30,
    overs: '5.0',
    currentRunRate: 10.8,
    targetRuns: null,
    requiredRunRate: null,
    latestSeq: 32,
    resultSummary: null,
    winnerTeamId: null,
    ...overrides,
  };
}

function wrap(ui: React.ReactNode, qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  return render(
    <QueryClientProvider client={qc}>
      <AuthProvider>
        <MemoryRouter>{ui}</MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>,
  );
}

describe('HomePage live WebSocket updates', () => {
  let sockets: MockWebSocket[] = [];

  const createSocket = (url: string) => {
    const ws = new MockWebSocket(url);
    sockets.push(ws);
    return ws as unknown as WebSocket;
  };

  beforeEach(() => {
    sockets = [];
    vi.spyOn(predictionsService, 'fetchPredictionWindow').mockResolvedValue({
      matchId: 'demo',
      cycleNumber: 2,
      innings: 1,
      over: 6,
      isOpen: true,
      allowedBuckets: ['0-5', '6-10', '11+'],
    });
    vi.spyOn(predictionsService, 'fetchLeaderboard').mockResolvedValue({
      matchId: 'demo',
      cycleNumber: 2,
      leaderboard: [],
    });
    vi.spyOn(analyticsService, 'fetchInningsSummaries').mockResolvedValue({
      matchId: 'demo',
      cycleNumber: 2,
      summaries: [],
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: true });
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
  });

  it('updates score, wickets, overs, CRR, extras, prediction window, and leaderboard automatically without refresh', async () => {
    vi.spyOn(matchesService, 'fetchMatches').mockResolvedValue({ matches: [makeMatch()] });

    wrap(<HomePage createSocket={createSocket} />);

    await waitFor(() => expect(screen.getByText('54/1')).toBeInTheDocument());
    await waitFor(() => expect(sockets).toHaveLength(1));

    act(() => {
      sockets[0].emitOpen();
      sockets[0].emitJson({ type: 'replay_complete', matchId: 'demo', since: 32, latestSeq: 32, replayedCount: 0 });
    });

    // Apply live ball (FOUR + no-ball extra = 5 runs, score 59/1, extras 4, overs 5.0)
    act(() => {
      sockets[0].emitJson({
        type: 'ball',
        matchId: 'demo',
        cycleNumber: 2,
        inningsNumber: 1,
        seq: 33,
        overNumber: 5,
        deliveryInOver: 1,
        overs: '5.0',
        batterName: 'Aarav',
        bowlerName: 'Starc',
        outcome: 'NO_BALL',
        batterRuns: 0,
        extraRuns: 1,
        totalRuns: 1,
        isLegal: false,
        isWicket: false,
        scoreAfter: 55,
        wicketsAfter: 1,
        legalBallsAfter: 30,
        createdAt: '2026-12-27T10:00:00.000Z',
      });
      sockets[0].emitJson({
        type: 'ball',
        matchId: 'demo',
        cycleNumber: 2,
        inningsNumber: 1,
        seq: 34,
        overNumber: 5,
        deliveryInOver: 1,
        overs: '5.1',
        batterName: 'Aarav',
        bowlerName: 'Starc',
        outcome: 'WICKET',
        batterRuns: 0,
        extraRuns: 0,
        totalRuns: 0,
        isLegal: true,
        isWicket: true,
        scoreAfter: 55,
        wicketsAfter: 2,
        legalBallsAfter: 31,
        createdAt: '2026-12-27T10:00:03.000Z',
      });
      sockets[0].emitJson({
        type: 'prediction_window',
        matchId: 'demo',
        cycleNumber: 2,
        innings: 1,
        over: 7,
        isOpen: true,
      });
      sockets[0].emitJson({
        type: 'leaderboard',
        matchId: 'demo',
        cycleNumber: 2,
        leaderboard: [
          { rank: 1, userId: 'u1', name: 'Priya S.', points: 20, totalPredictions: 2, correctPredictions: 2, adjacentPredictions: 0, incorrectPredictions: 0 },
        ],
      });
    });

    expect(screen.getByText('55/2')).toBeInTheDocument();
    expect(screen.getByText('5.1 ov')).toBeInTheDocument();
    expect(screen.getByText('10.65')).toBeInTheDocument(); // 55 * 6 / 31
    expect(screen.getByText('4')).toBeInTheDocument(); // extras 3 + 1
    expect(screen.getByText('Predict Over 8')).toBeInTheDocument();
    expect(screen.getByText(/Priya S\./)).toBeInTheDocument();
  });

  it('handles innings transition, stale REST rejection, cycle rollover, and match completion', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const fetchMatchesSpy = vi
      .spyOn(matchesService, 'fetchMatches')
      .mockResolvedValueOnce({
        matches: [makeMatch({ score: 150, wickets: 7, legalBalls: 120, overs: '20.0', latestSeq: 120 })],
      })
      .mockResolvedValueOnce({
        // Stale REST snapshot (seq 120 < live seq 121) must NOT overwrite live state
        matches: [makeMatch({ score: 150, wickets: 7, legalBalls: 120, overs: '20.0', latestSeq: 120 })],
      });
    vi.spyOn(matchesService, 'fetchMatchById').mockResolvedValue(
      makeMatch({
        currentInningsNumber: 2,
        battingTeamShortName: 'AUS',
        bowlingTeamShortName: 'IND',
        status: 'COMPLETED',
        score: 152,
        wickets: 4,
        legalBalls: 100,
        overs: '16.4',
        targetRuns: 151,
        latestSeq: 122,
        resultSummary: 'Australia won by 6 wickets',
      }),
    );

    wrap(<HomePage createSocket={createSocket} />, qc);
    await waitFor(() => expect(sockets).toHaveLength(1));

    act(() => {
      sockets[0].emitOpen();
      sockets[0].emitJson({ type: 'replay_complete', matchId: 'demo', since: 120, latestSeq: 120, replayedCount: 0 });
      // Transition to Innings 2
      sockets[0].emitJson({
        type: 'ball',
        matchId: 'demo',
        cycleNumber: 2,
        inningsNumber: 2,
        seq: 121,
        overNumber: 0,
        deliveryInOver: 1,
        overs: '0.1',
        batterName: 'Marsh',
        bowlerName: 'Rao',
        outcome: 'FOUR',
        batterRuns: 4,
        extraRuns: 0,
        totalRuns: 4,
        isLegal: true,
        isWicket: false,
        scoreAfter: 4,
        wicketsAfter: 0,
        legalBallsAfter: 1,
        createdAt: '2026-12-27T10:10:00.000Z',
      });
    });

    expect(screen.getByText('150/7')).toBeInTheDocument();
    expect(screen.getByText('4/0')).toBeInTheDocument();
    expect(screen.getByText('Australia need 147 runs from 119 balls')).toBeInTheDocument();
    expect(screen.getByText('Predict the Next Over')).toBeInTheDocument(); // cleared stale inn1 window

    // Force a stale REST refetch — score 4/0 at seq 121 must NOT revert to 150/7 inn1
    await act(async () => {
      await qc.invalidateQueries({ queryKey: ['matches'] });
    });
    expect(fetchMatchesSpy).toHaveBeenCalledTimes(2);
    expect(screen.getByText('4/0')).toBeInTheDocument();

    // Target reached -> match completes -> resultSummary fetched
    act(() => {
      sockets[0].emitJson({
        type: 'ball',
        matchId: 'demo',
        cycleNumber: 2,
        inningsNumber: 2,
        seq: 122,
        overNumber: 16,
        deliveryInOver: 4,
        overs: '16.4',
        batterName: 'Carey',
        bowlerName: 'Rao',
        outcome: 'FOUR',
        batterRuns: 4,
        extraRuns: 0,
        totalRuns: 4,
        isLegal: true,
        isWicket: false,
        scoreAfter: 152,
        wicketsAfter: 4,
        legalBallsAfter: 100,
        createdAt: '2026-12-27T10:15:00.000Z',
      });
    });

    await waitFor(() => {
      expect(screen.getByText('Australia won by 6 wickets')).toBeInTheDocument();
    });
    expect(screen.getByText('COMPLETED')).toBeInTheDocument();
    expect(screen.getByText('Predictions Closed')).toBeInTheDocument();

    // Cycle rollover -> Cycle 3 resets score & old leaderboard
    act(() => {
      sockets[0].emitJson({
        type: 'ball',
        matchId: 'demo',
        cycleNumber: 3,
        inningsNumber: 1,
        seq: 123,
        overNumber: 0,
        deliveryInOver: 1,
        overs: '0.1',
        batterName: 'Rohit',
        bowlerName: 'Starc',
        outcome: 'SINGLE',
        batterRuns: 1,
        extraRuns: 0,
        totalRuns: 1,
        isLegal: true,
        isWicket: false,
        scoreAfter: 1,
        wicketsAfter: 0,
        legalBallsAfter: 1,
        createdAt: '2026-12-27T10:20:00.000Z',
      });
    });

    expect(screen.getByText('1/0')).toBeInTheDocument();
    expect(screen.getByText('India batting • Cycle 3')).toBeInTheDocument();
  });

  it('shows truthful offline status, pauses hidden-tab socket, and cleans up under StrictMode & navigation', async () => {
    vi.spyOn(matchesService, 'fetchMatches').mockResolvedValue({ matches: [makeMatch()] });
    vi.spyOn(matchesService, 'fetchMatchById').mockResolvedValue(
      makeMatch({ score: 66, wickets: 2, legalBalls: 36, overs: '6.0', latestSeq: 38 }),
    );

    function NavHarness() {
      const navigate = useNavigate();
      return (
        <>
          <button type="button" onClick={() => navigate('/other')}>
            Go Other
          </button>
          <button type="button" onClick={() => navigate('/')}>
            Go Home
          </button>
          <Routes>
            <Route path="/" element={<HomePage createSocket={createSocket} />} />
            <Route path="/other" element={<div>Other Page</div>} />
          </Routes>
        </>
      );
    }

    const { unmount } = render(
      <StrictMode>
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <AuthProvider>
            <MemoryRouter initialEntries={['/']}>
              <NavHarness />
            </MemoryRouter>
          </AuthProvider>
        </QueryClientProvider>
      </StrictMode>,
    );

    await waitFor(() => expect(sockets.length).toBeGreaterThanOrEqual(1));
    const latestSock = sockets[sockets.length - 1];
    act(() => {
      latestSock.emitOpen();
      latestSock.emitJson({ type: 'replay_complete', matchId: 'demo', since: 32, latestSeq: 32, replayedCount: 0 });
    });
    expect(screen.getByText('LIVE')).toBeInTheDocument();

    // Tab hidden closes active socket cleanly
    act(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(latestSock.closeCalled).toBe(true);

    // Tab visible reopens socket
    act(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await waitFor(() => expect(sockets.length).toBeGreaterThan(1));
    const resumedSock = sockets[sockets.length - 1];
    act(() => {
      resumedSock.emitOpen();
      resumedSock.emitJson({ type: 'replay_complete', matchId: 'demo', since: 32, latestSeq: 32, replayedCount: 0 });
    });

    // Browser offline updates badge truthfully without showing pulsing LIVE
    act(() => {
      Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: false });
      window.dispatchEvent(new Event('offline'));
    });
    expect(screen.getByText('LIVE • Offline')).toBeInTheDocument();

    // Browser online recovers
    act(() => {
      Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: true });
      window.dispatchEvent(new Event('online'));
    });
    await waitFor(() => expect(sockets.length).toBeGreaterThan(2));

    // Navigating away closes Home socket cleanly
    const activeBeforeNav = sockets[sockets.length - 1];
    act(() => {
      screen.getByRole('button', { name: 'Go Other' }).click();
    });
    expect(activeBeforeNav.closeCalled).toBe(true);
    expect(screen.getByText('Other Page')).toBeInTheDocument();

    unmount();
  });
});
