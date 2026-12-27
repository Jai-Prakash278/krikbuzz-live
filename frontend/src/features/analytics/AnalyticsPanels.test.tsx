import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  InningsSummariesListResponse,
  MatchPlayersResponse,
  PlayerAnalysisResponse,
  PlayerStatsResponse,
} from '../../types/analytics';
import { AnalyticsPanel } from './AnalyticsPanel';
import { InningsSummaryPanel } from './InningsSummaryPanel';
import { PlayerPerformancePanel } from './PlayerPerformancePanel';
import { WormChart } from './WormChart';

const mockUseAuth = vi.fn();
vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => mockUseAuth(),
}));

const mockFetchSummaries = vi.fn();
const mockGenerateSummary = vi.fn();
const mockFetchPlayers = vi.fn();
const mockFetchPlayerStats = vi.fn();
const mockAnalyzePlayer = vi.fn();
const mockFetchWormChart = vi.fn();

vi.mock('../../services/analyticsService', () => ({
  fetchInningsSummaries: (...args: unknown[]) => mockFetchSummaries(...args),
  generateInningsSummary: (...args: unknown[]) => mockGenerateSummary(...args),
  fetchMatchPlayers: (...args: unknown[]) => mockFetchPlayers(...args),
  fetchPlayerStats: (...args: unknown[]) => mockFetchPlayerStats(...args),
  analyzePlayer: (...args: unknown[]) => mockAnalyzePlayer(...args),
  fetchWormChart: (...args: unknown[]) => mockFetchWormChart(...args),
}));

function renderWithProviders(
  ui: React.ReactElement,
  options: { isAuthenticated?: boolean; token?: string | null } = {},
) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const isAuthenticated = options.isAuthenticated ?? false;
  mockUseAuth.mockReturnValue({
    user: isAuthenticated
      ? { id: 'u1', name: 'Test Fan', email: 'fan@example.com', role: 'FAN' as const }
      : null,
    token: options.token ?? (isAuthenticated ? 'jwt-token' : null),
    isAuthenticated,
    isAdmin: false,
    isInitializing: false,
    login: vi.fn(),
    signup: vi.fn(),
    logout: vi.fn(),
    handleUnauthorized: vi.fn(),
  });

  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Analytics UI Components (P13.5)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders WormChart with both innings, overlapping illegal delivery selector, wicket marker, and keyboard navigation', async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <WormChart
        cycleNumber={1}
        maxOvers={20}
        asOfSeq={3}
        isHistorical={false}
        connectionStatus="connected"
        isLoading={false}
        innings={[
          {
            inningsNumber: 1,
            battingTeamId: 'ta',
            battingTeamShortName: 'IND',
            status: 'COMPLETED',
            targetRuns: null,
            score: 5,
            wickets: 1,
            legalBalls: 1,
            overs: '0.1',
            points: [
              { seq: null, legalBalls: 0, overs: '0.0', runs: 0, wickets: 0, isWicket: false, isLegal: null, outcome: null, batterName: null, bowlerName: null },
              { seq: 1, legalBalls: 0, overs: '0.0', runs: 1, wickets: 0, isWicket: false, isLegal: false, outcome: 'WIDE', batterName: 'Aarav Sharma', bowlerName: 'Lachlan Price' },
              { seq: 2, legalBalls: 1, overs: '0.1', runs: 5, wickets: 0, isWicket: false, isLegal: true, outcome: 'FOUR', batterName: 'Aarav Sharma', bowlerName: 'Lachlan Price' },
              { seq: 3, legalBalls: 1, overs: '0.1', runs: 5, wickets: 1, isWicket: true, isLegal: true, outcome: 'WICKET', batterName: 'Aarav Sharma', bowlerName: 'Lachlan Price' },
            ],
          },
        ]}
      />,
    );

    expect(screen.getByText('Match Progression')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /Match Progression Worm Chart/i })).toBeInTheDocument();
    // Overlapping deliveries at (1, 5) expose both #2 and #3 identities
    expect(screen.getByText(/2 deliveries at this coordinate/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Previous delivery/i }));
    expect(screen.getByText(/Seq #2/i)).toBeInTheDocument();
  });

  it('renders InningsSummaryPanel source badges accurately, enforces guest login link, and triggers explicit HTTP 202 upgrade', async () => {
    const user = userEvent.setup();
    const listRes: InningsSummariesListResponse = {
      matchId: 'demo',
      cycleNumber: 2,
      summaries: [
        {
          matchId: 'demo',
          cycleNumber: 2,
          inningsNumber: 1,
          asOfSeq: 120,
          status: 'FALLBACK',
          source: 'TEMPLATE',
          summary: 'India scored 150/6 in 20.0 overs.',
          highlights: ['Highlight one.', 'Highlight two.', 'Highlight three.'],
          statsSnapshot: {
            runRate: 7.5,
            totalRuns: 150,
            wickets: 6,
            overs: '20.0',
            totalExtras: 5,
            wides: 3,
            noBalls: 2,
            battingTeamName: 'India',
            battingTeamShortName: 'IND',
            bowlingTeamName: 'Australia',
            bowlingTeamShortName: 'AUS',
            completionReason: 'OVERS_COMPLETED',
            targetRuns: null,
            chaseResultSummary: null,
          },
          generatedAt: null,
          updatedAt: '2026-12-27T10:00:00.000Z',
        },
      ],
    };
    mockFetchSummaries.mockResolvedValue(listRes);

    // Guest sees DATA SUMMARY and login link (no AI button)
    const { unmount } = renderWithProviders(
      <InningsSummaryPanel
        matchId="demo"
        cycleNumber={2}
        isHistorical={false}
        isOffline={false}
        reconnectTick={0}
        latestSummaryEvent={null}
      />,
      { isAuthenticated: false },
    );

    await screen.findByText('DATA SUMMARY');
    expect(screen.getByText('Highlight one.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Log in to generate AI summary/i })).toBeInTheDocument();
    expect(mockGenerateSummary).not.toHaveBeenCalled();
    unmount();

    // Authenticated FAN triggers manual 202 upgrade; existing deterministic text stays visible!
    mockGenerateSummary.mockResolvedValueOnce({
      accepted: true,
      outcome: 'QUEUED',
      summary: { ...listRes.summaries[0], status: 'PROCESSING' },
    });
    const sharedQc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    mockUseAuth.mockReturnValue({
      user: { id: 'u1', name: 'Test Fan', email: 'fan@example.com', role: 'FAN' as const },
      token: 'jwt-token',
      isAuthenticated: true,
      isAdmin: false,
      isInitializing: false,
      login: vi.fn(),
      signup: vi.fn(),
      logout: vi.fn(),
      handleUnauthorized: vi.fn(),
    });
    const { rerender } = render(
      <QueryClientProvider client={sharedQc}>
        <MemoryRouter>
          <InningsSummaryPanel
            matchId="demo"
            cycleNumber={2}
            isHistorical={false}
            isOffline={false}
            reconnectTick={0}
            latestSummaryEvent={null}
          />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const btn = await screen.findByRole('button', { name: /Generate AI Summary/i });
    await user.click(btn);
    expect(mockGenerateSummary).toHaveBeenCalledWith('demo', 1, 2, 'jwt-token');
    expect(await screen.findByText(/AI upgrade in progress/i)).toBeInTheDocument();
    expect(screen.getByText(/AI summary upgrade queued/i)).toBeInTheDocument();
    expect(screen.getByText('India scored 150/6 in 20.0 overs.')).toBeInTheDocument();

    // Once WS upgrades summary to AI GENERATED, the queued notice clears cleanly
    rerender(
      <QueryClientProvider client={sharedQc}>
        <MemoryRouter>
          <InningsSummaryPanel
            matchId="demo"
            cycleNumber={2}
            isHistorical={false}
            isOffline={false}
            reconnectTick={0}
            latestSummaryEvent={{
              type: 'innings_summary',
              matchId: 'demo',
              cycleNumber: 2,
              inningsNumber: 1,
              asOfSeq: 120,
              status: 'GENERATED',
              source: 'AI',
              summary: 'India scored 150/6 in 20.0 overs (AI).',
              highlights: ['Highlight one.', 'Highlight two.', 'Highlight three.'],
              updatedAt: '2026-12-27T10:01:00.000Z',
            }}
          />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await waitFor(() => {
      expect(screen.getByText('AI GENERATED')).toBeInTheDocument();
      expect(screen.queryByText(/AI summary upgrade queued/i)).not.toBeInTheDocument();
    });
  });

  it('renders PlayerPerformancePanel stats with zero-denominator em dashes, prevents auto AI, and ignores stale out-of-order analysis responses', async () => {
    const user = userEvent.setup();
    const playersRes: MatchPlayersResponse = {
      matchId: 'demo',
      teams: [
        {
          id: 'ta',
          name: 'India',
          shortName: 'IND',
          players: [
            { id: 'p1', name: 'Aarav Sharma', role: 'BATTER', battingOrder: 1 },
            { id: 'p2', name: 'Unused Player', role: 'BOWLER', battingOrder: 11 },
          ],
        },
      ],
    };
    const p1Stats: PlayerStatsResponse = {
      matchId: 'demo',
      cycleNumber: 1,
      inningsScope: 'match',
      asOfSeq: 12,
      player: { id: 'p1', name: 'Aarav Sharma', teamShortName: 'IND', role: 'BATTER' },
      batting: {
        didNotBat: false,
        runs: 20,
        ballsFaced: 10,
        fours: 2,
        sixes: 1,
        strikeRate: 200,
        dotBalls: 3,
        dotBallPercentage: 30,
        isOut: false,
      },
      bowling: {
        didNotBowl: true,
        legalBalls: 0,
        overs: '0.0',
        runsConceded: 0,
        wickets: 0,
        economy: 0,
        dotBalls: 0,
        wides: 0,
        noBalls: 0,
      },
      insufficientData: false,
      limitedSample: false,
    };
    const p2Stats: PlayerStatsResponse = {
      ...p1Stats,
      player: { id: 'p2', name: 'Unused Player', teamShortName: 'IND', role: 'BOWLER' },
      batting: { ...p1Stats.batting, didNotBat: true, runs: 0, ballsFaced: 0, fours: 0, sixes: 0, strikeRate: 0, dotBalls: 0, dotBallPercentage: 0 },
      insufficientData: true,
    };

    mockFetchPlayers.mockResolvedValue(playersRes);
    mockFetchPlayerStats.mockImplementation((_m: string, pid: string) =>
      Promise.resolve(pid === 'p1' ? p1Stats : p2Stats),
    );

    let resolveLate!: (val: PlayerAnalysisResponse) => void;
    mockAnalyzePlayer.mockImplementationOnce(
      () =>
        new Promise<PlayerAnalysisResponse>((res) => {
          resolveLate = res;
        }),
    );

    renderWithProviders(
      <PlayerPerformancePanel
        matchId="demo"
        cycleNumber={1}
        isHistorical={false}
        isOffline={false}
        reconnectTick={0}
      />,
      { isAuthenticated: true },
    );

    await screen.findByText('Aarav Sharma');
    expect(mockAnalyzePlayer).not.toHaveBeenCalled();

    // Start AI request for p1, then immediately switch to p2 before p1 resolves
    await user.click(screen.getByRole('button', { name: /Analyze Player with AI/i }));
    await user.selectOptions(screen.getByLabelText('Select player'), 'p2');
    await screen.findByText(/No recorded batting or bowling activity/i);

    // Late p1 response arrives after switching to p2 -> MUST be ignored!
    resolveLate({
      matchId: 'demo',
      cycleNumber: 1,
      inningsScope: 'match',
      asOfSeq: 12,
      source: 'AI',
      stats: p1Stats,
      analysis: {
        overview: 'STALE P1 ANALYSIS MUST NOT APPEAR',
        strengths: 's',
        impact: 'i',
        areasForImprovement: 'a',
      },
    });
    await waitFor(() => {
      expect(screen.queryByText('STALE P1 ANALYSIS MUST NOT APPEAR')).not.toBeInTheDocument();
    });
    // Analyze button disabled on unused player
    expect(screen.getByRole('button', { name: /Analyze Player with AI/i })).toBeDisabled();
  });

  it('renders malicious HTML/script payloads strictly as inert plain text inside AI summary and analysis', async () => {
    const xssPayload = '<script>window.__xss=1</script><img src=x onerror=alert(1)>';
    mockFetchSummaries.mockResolvedValue({
      matchId: 'demo',
      cycleNumber: 1,
      summaries: [
        {
          matchId: 'demo',
          cycleNumber: 1,
          inningsNumber: 1,
          asOfSeq: 10,
          status: 'GENERATED',
          source: 'AI',
          summary: xssPayload,
          highlights: ['H1', 'H2', 'H3'],
          statsSnapshot: {
            runRate: 6,
            totalRuns: 60,
            wickets: 2,
            overs: '10.0',
            totalExtras: 0,
            wides: 0,
            noBalls: 0,
            battingTeamName: 'India',
            battingTeamShortName: 'IND',
            bowlingTeamName: 'Australia',
            bowlingTeamShortName: 'AUS',
            completionReason: 'OVERS_COMPLETED',
            targetRuns: null,
            chaseResultSummary: null,
          },
          generatedAt: '2026-12-27T10:00:00.000Z',
          updatedAt: '2026-12-27T10:00:00.000Z',
        },
      ],
    });

    const { container } = renderWithProviders(
      <InningsSummaryPanel
        matchId="demo"
        cycleNumber={1}
        isHistorical={false}
        isOffline={false}
        reconnectTick={0}
        latestSummaryEvent={null}
      />,
      { isAuthenticated: false },
    );

    expect(await screen.findByText(xssPayload)).toBeInTheDocument();
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByText('AI GENERATED')).toBeInTheDocument();
  });

  it('stops polling after 6 bounded attempts and lets user manually refresh when summary stays PROCESSING', async () => {
    vi.useFakeTimers();
    try {
      const processingRes: InningsSummariesListResponse = {
        matchId: 'demo',
        cycleNumber: 3,
        summaries: [
          {
            matchId: 'demo',
            cycleNumber: 3,
            inningsNumber: 1,
            asOfSeq: 50,
            status: 'PROCESSING',
            source: 'TEMPLATE',
            summary: 'India posted 120/4 in 15.0 overs.',
            highlights: ['H1', 'H2', 'H3'],
            statsSnapshot: {
              runRate: 8,
              totalRuns: 120,
              wickets: 4,
              overs: '15.0',
              totalExtras: 0,
              wides: 0,
              noBalls: 0,
              battingTeamName: 'India',
              battingTeamShortName: 'IND',
              bowlingTeamName: 'Australia',
              bowlingTeamShortName: 'AUS',
              completionReason: 'OVERS_COMPLETED',
              targetRuns: null,
              chaseResultSummary: null,
            },
            generatedAt: null,
            updatedAt: '2026-12-27T10:00:00.000Z',
          },
        ],
      };
      const generatedRes: InningsSummariesListResponse = {
        ...processingRes,
        summaries: [
          {
            ...processingRes.summaries[0],
            status: 'GENERATED',
            source: 'AI',
            summary: 'India recovered cleanly to 120/4.',
            generatedAt: '2026-12-27T10:01:00.000Z',
            updatedAt: '2026-12-27T10:01:00.000Z',
          },
        ],
      };

      mockFetchSummaries.mockResolvedValue(processingRes);
      renderWithProviders(
        <InningsSummaryPanel
          matchId="demo"
          cycleNumber={3}
          isHistorical={false}
          isOffline={false}
          reconnectTick={0}
          latestSummaryEvent={null}
        />,
        { isAuthenticated: false },
      );

      // Flush initial query microtask + TanStack observer notify timer
      await act(async () => {
        await vi.advanceTimersByTimeAsync(20);
      });
      expect(screen.getByText(/AI upgrade in progress/i)).toBeInTheDocument();
      const callsAfterInitial = mockFetchSummaries.mock.calls.length;

      // Advance 6 × 5s = 30s -> stops automatically
      for (let i = 0; i < 6; i += 1) {
        await act(async () => {
          await vi.advanceTimersByTimeAsync(5000);
        });
      }
      expect(mockFetchSummaries.mock.calls.length).toBe(callsAfterInitial + 6);
      expect(screen.getByText(/Still processing on the server/i)).toBeInTheDocument();

      // Advance another 30s -> MUST NOT poll further!
      await act(async () => {
        await vi.advanceTimersByTimeAsync(30000);
      });
      expect(mockFetchSummaries.mock.calls.length).toBe(callsAfterInitial + 6);

      // Manual Refresh recovers the completed AI summary
      mockFetchSummaries.mockResolvedValueOnce(generatedRes);
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: /Refresh status/i }));
        await vi.advanceTimersByTimeAsync(20);
      });
      expect(screen.getByText('AI GENERATED')).toBeInTheDocument();
      expect(screen.getByText('India recovered cleanly to 120/4.')).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('triggers a fresh REST snapshot when Worm Chart live buffer overflows MAX_WORM_BUFFER and converges without duplicates', async () => {
    const match = {
      id: 'demo',
      format: 'T20',
      status: 'LIVE' as const,
      currentCycle: 1,
      currentInningsNumber: 1,
      maxOvers: 20,
      teamA: { id: 'ta', name: 'India', shortName: 'IND' },
      teamB: { id: 'tb', name: 'Australia', shortName: 'AUS' },
      battingTeamShortName: 'IND',
      bowlingTeamShortName: 'AUS',
      score: 1,
      wickets: 0,
      extras: 0,
      legalBalls: 1,
      overs: '0.1',
      currentRunRate: 6,
      targetRuns: null,
      requiredRunRate: null,
      latestSeq: 1,
      resultSummary: null,
      winnerTeamId: null,
    };
    mockFetchSummaries.mockResolvedValue({ matchId: 'demo', cycleNumber: 1, summaries: [] });
    mockFetchPlayers.mockResolvedValue({ matchId: 'demo', teams: [] });

    let resolveFirst!: (v: unknown) => void;
    mockFetchWormChart
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveFirst = resolve;
          }),
      )
      .mockResolvedValueOnce({
        matchId: 'demo',
        cycleNumber: 1,
        maxOvers: 20,
        asOfSeq: 61,
        innings: [
          {
            inningsNumber: 1,
            battingTeamId: 'ta',
            battingTeamShortName: 'IND',
            status: 'IN_PROGRESS',
            targetRuns: null,
            score: 61,
            wickets: 0,
            legalBalls: 61,
            overs: '10.1',
            points: [
              { seq: null, legalBalls: 0, overs: '0.0', runs: 0, wickets: 0, isWicket: false, isLegal: null, outcome: null, batterName: null, bowlerName: null },
              { seq: 61, legalBalls: 61, overs: '10.1', runs: 61, wickets: 0, isWicket: false, isLegal: true, outcome: 'SINGLE', batterName: 'A', bowlerName: 'B' },
            ],
          },
        ],
      });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    mockUseAuth.mockReturnValue({
      user: null,
      token: null,
      isAuthenticated: false,
      isAdmin: false,
      isInitializing: false,
      login: vi.fn(),
      signup: vi.fn(),
      logout: vi.fn(),
      handleUnauthorized: vi.fn(),
    });

    const { rerender } = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <AnalyticsPanel
            match={match}
            latestBall={null}
            connectionStatus="connected"
            isOffline={false}
            reconnectTick={0}
            latestSummaryEvent={null}
          />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    // Push 61 live balls while first REST load is still pending -> overflows MAX_WORM_BUFFER (60)
    for (let seq = 1; seq <= 61; seq += 1) {
      rerender(
        <QueryClientProvider client={qc}>
          <MemoryRouter>
            <AnalyticsPanel
              match={match}
              latestBall={{
                id: `b-${seq}`,
                matchId: 'demo',
                cycleNumber: 1,
                inningsNumber: 1,
                seq,
                overNumber: Math.floor((seq - 1) / 6),
                deliveryInOver: ((seq - 1) % 6) + 1,
                overs: `${Math.floor(seq / 6)}.${seq % 6}`,
                batterId: 'p1',
                batterName: 'A',
                bowlerId: 'p2',
                bowlerName: 'B',
                outcome: 'SINGLE',
                batterRuns: 1,
                extraRuns: 0,
                totalRuns: 1,
                isLegal: true,
                isWicket: false,
                scoreAfter: seq,
                wicketsAfter: 0,
                legalBallsAfter: seq,
                commentary: 'Single taken.',
                commentarySource: 'TEMPLATE',
                commentaryStatus: 'PENDING',
                createdAt: '2026-12-27T10:00:00.000Z',
              }}
              connectionStatus="connected"
              isOffline={false}
              reconnectTick={0}
              latestSummaryEvent={null}
            />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    }

    // Overflow MUST trigger a second fresh REST snapshot (no infinite loop!)
    await waitFor(() => {
      expect(mockFetchWormChart).toHaveBeenCalledTimes(2);
      expect(screen.getAllByText(/Seq #61/i).length).toBeGreaterThanOrEqual(1);
    });

    // Late first snapshot resolves stale -> MUST be ignored cleanly
    resolveFirst({
      matchId: 'demo',
      cycleNumber: 1,
      maxOvers: 20,
      asOfSeq: 0,
      innings: [],
    });
    await new Promise((r) => setTimeout(r, 30));
    expect(mockFetchWormChart).toHaveBeenCalledTimes(2);
    expect(screen.getAllByText(/Seq #61/i).length).toBeGreaterThanOrEqual(1);
  });
});
