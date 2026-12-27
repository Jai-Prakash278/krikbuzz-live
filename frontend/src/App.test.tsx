import { QueryClient } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import * as analyticsService from './services/analyticsService';
import * as authService from './services/authService';
import * as matchesService from './services/matchesService';
import * as predictionsService from './services/predictionsService';
import * as qaService from './services/qaService';
import type { MatchSummary } from './types/match';

function createTestQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  });
}

const firstInningsMatch: MatchSummary = {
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
};

const secondInningsMatch: MatchSummary = {
  ...firstInningsMatch,
  currentInningsNumber: 2,
  battingTeamShortName: 'AUS',
  bowlingTeamShortName: 'IND',
  score: 142,
  wickets: 4,
  extras: 6,
  legalBalls: 104, // 17.2 overs -> 16 legal balls remaining
  overs: '17.2',
  currentRunRate: 8.19,
  targetRuns: 169,
  requiredRunRate: 10.13,
  latestSeq: 224,
};

const completedMatch: MatchSummary = {
  ...secondInningsMatch,
  status: 'COMPLETED',
  score: 170,
  wickets: 5,
  legalBalls: 118,
  overs: '19.4',
  currentRunRate: 8.64,
  requiredRunRate: null,
  resultSummary: 'Australia won by 5 wickets',
  winnerTeamId: 'tb',
};

describe('App / HomePage (UI3.2)', () => {
  beforeEach(() => {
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
    window.localStorage.clear();
    Object.defineProperty(window.navigator, 'onLine', {
      configurable: true,
      value: true,
    });
  });

  it('renders guest branding, hero heading, CTAs, real 3 prediction buckets (+10 pts), and no auto AI calls', async () => {
    const askSpy = vi.spyOn(qaService, 'askMatch');
    const analyzeSpy = vi.spyOn(analyticsService, 'analyzePlayer');
    const genSpy = vi.spyOn(analyticsService, 'generateInningsSummary');
    vi.spyOn(matchesService, 'fetchMatches').mockResolvedValueOnce({
      matches: [firstInningsMatch],
    });

    render(<App queryClient={createTestQueryClient()} />);

    expect(
      screen.getByRole('heading', { level: 1, name: /every ball\. every moment\./i }),
    ).toBeInTheDocument();
    expect(screen.getAllByText(/Krikbuzz Live/i).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('link', { name: /create free account/i }).length).toBeGreaterThan(0);
    expect(screen.getByRole('link', { name: /^log in$/i })).toBeInTheDocument();

    // First innings: real score, NO fabricated second innings score or chase text
    await waitFor(() => {
      expect(screen.getByText('54/1')).toBeInTheDocument();
    });
    expect(screen.queryByText(/need \d+ run/i)).not.toBeInTheDocument();
    expect(screen.getByText('Yet to bat')).toBeInTheDocument();

    // Correct real 3-bucket prediction contract (NO +50 pts, NO 0-5/6-9/10-14/15+)
    expect(screen.getByRole('link', { name: /predict 0–5 runs/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /predict 6–10 runs/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /predict 11\+ runs/i })).toBeInTheDocument();
    expect(screen.queryByText(/\+50 pts/i)).not.toBeInTheDocument();
    expect(screen.getByText(/Exact: \+10 pts/i)).toBeInTheDocument();

    // Empty leaderboard message
    expect(
      await screen.findByText(/Be among the first fans to earn prediction points\./i),
    ).toBeInTheDocument();

    // Zero automatic AI calls
    expect(askSpy).not.toHaveBeenCalled();
    expect(analyzeSpy).not.toHaveBeenCalled();
    expect(genSpy).not.toHaveBeenCalled();
  });

  it('shows authenticated navigation and omits signup prompts when signed in', async () => {
    window.localStorage.setItem('krikbuzz_live_token', 'jwt-fan');
    vi.spyOn(authService, 'fetchCurrentUser').mockResolvedValueOnce({
      id: 'u1',
      name: 'Rohit Fan',
      email: 'rohit@example.com',
      role: 'FAN',
    });
    vi.spyOn(matchesService, 'fetchMatches').mockResolvedValueOnce({
      matches: [firstInningsMatch],
    });

    render(<App queryClient={createTestQueryClient()} />);

    expect(await screen.findByRole('button', { name: /account menu/i })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /create free account/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /^admin$/i })).not.toBeInTheDocument();
  });

  it('shows real 2nd innings chase requirement using legalBalls without fabricating missing 1st innings score', async () => {
    vi.spyOn(matchesService, 'fetchMatches').mockResolvedValueOnce({
      matches: [secondInningsMatch],
    });
    // Summary unavailable -> must NOT fabricate 168 by subtracting 1 from target 169!
    vi.spyOn(analyticsService, 'fetchInningsSummaries').mockResolvedValueOnce({
      matchId: 'demo',
      cycleNumber: 2,
      summaries: [],
    });

    render(<App queryClient={createTestQueryClient()} />);

    await waitFor(() => {
      expect(screen.getByText('142/4')).toBeInTheDocument();
    });
    expect(screen.getByText('Australia need 27 runs from 16 balls')).toBeInTheDocument();
    expect(screen.getByText('8.19')).toBeInTheDocument();
    expect(screen.getByText('10.13')).toBeInTheDocument();
    expect(screen.queryByText('168')).not.toBeInTheDocument();
    expect(screen.queryByText('168/7')).not.toBeInTheDocument();
  });

  it('shows real completed match status, both verified innings scores, and result without LIVE badge', async () => {
    vi.spyOn(matchesService, 'fetchMatches').mockResolvedValueOnce({
      matches: [completedMatch],
    });
    vi.spyOn(analyticsService, 'fetchInningsSummaries').mockResolvedValueOnce({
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
          summary: 's1',
          highlights: ['a', 'b', 'c'],
          statsSnapshot: {
            totalRuns: 168,
            wickets: 7,
            overs: '20.0',
            runRate: 8.4,
            totalExtras: 4,
            wides: 2,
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
        {
          matchId: 'demo',
          cycleNumber: 2,
          inningsNumber: 2,
          asOfSeq: 238,
          status: 'FALLBACK',
          source: 'TEMPLATE',
          summary: 's2',
          highlights: ['a', 'b', 'c'],
          statsSnapshot: {
            totalRuns: 170,
            wickets: 5,
            overs: '19.4',
            runRate: 8.64,
            totalExtras: 6,
            wides: 3,
            noBalls: 3,
            battingTeamName: 'Australia',
            battingTeamShortName: 'AUS',
            bowlingTeamName: 'India',
            bowlingTeamShortName: 'IND',
            completionReason: 'TARGET_REACHED',
            targetRuns: 169,
            chaseResultSummary: 'Australia won by 5 wickets',
          },
          generatedAt: null,
          updatedAt: '2026-12-27T10:05:00.000Z',
        },
      ],
    });

    render(<App queryClient={createTestQueryClient()} />);

    await waitFor(() => {
      expect(screen.getByText('168/7')).toBeInTheDocument();
      expect(screen.getByText('170/5')).toBeInTheDocument();
    });
    expect(screen.getByText('Australia won by 5 wickets')).toBeInTheDocument();
    const badge = document.querySelector('[data-match-status]');
    expect(badge?.getAttribute('data-match-status')).toBe('COMPLETED');
  });

  it('displays up to 3 actual leaderboard entries in server order', async () => {
    vi.spyOn(matchesService, 'fetchMatches').mockResolvedValueOnce({
      matches: [firstInningsMatch],
    });
    vi.spyOn(predictionsService, 'fetchLeaderboard').mockResolvedValueOnce({
      matchId: 'demo',
      cycleNumber: 2,
      leaderboard: [
        { rank: 1, userId: 'u1', name: 'Alice', points: 30, totalPredictions: 3, correctPredictions: 3, adjacentPredictions: 0, incorrectPredictions: 0 },
        { rank: 2, userId: 'u2', name: 'Bob', points: 20, totalPredictions: 3, correctPredictions: 2, adjacentPredictions: 0, incorrectPredictions: 1 },
        { rank: 3, userId: 'u3', name: 'Cara', points: 13, totalPredictions: 2, correctPredictions: 1, adjacentPredictions: 1, incorrectPredictions: 0 },
        { rank: 4, userId: 'u4', name: 'Hidden Fourth', points: 10, totalPredictions: 1, correctPredictions: 1, adjacentPredictions: 0, incorrectPredictions: 0 },
      ],
    });

    render(<App queryClient={createTestQueryClient()} />);

    expect(await screen.findByText('Alice')).toBeInTheDocument();
    expect(screen.getByText('Bob')).toBeInTheDocument();
    expect(screen.getByText('Cara')).toBeInTheDocument();
    expect(screen.queryByText('Hidden Fourth')).not.toBeInTheDocument();
  });

  it('shows generic prediction heading when prediction window is unavailable', async () => {
    vi.spyOn(matchesService, 'fetchMatches').mockResolvedValueOnce({
      matches: [firstInningsMatch],
    });
    vi.spyOn(predictionsService, 'fetchPredictionWindow').mockRejectedValueOnce(
      new Error('Unavailable'),
    );

    render(<App queryClient={createTestQueryClient()} />);

    expect(await screen.findByText('Predict the Next Over')).toBeInTheDocument();
  });

  it('shows loading skeleton, empty state, error with retry, and offline notice cleanly', async () => {
    const user = userEvent.setup();

    // Loading state
    vi.spyOn(matchesService, 'fetchMatches').mockImplementationOnce(
      () => new Promise(() => {}),
    );
    const { unmount } = render(<App queryClient={createTestQueryClient()} />);
    expect(screen.getByRole('status', { name: /loading matches/i })).toBeInTheDocument();
    unmount();

    // Empty state
    vi.spyOn(matchesService, 'fetchMatches').mockResolvedValueOnce({ matches: [] });
    const emptyView = render(<App queryClient={createTestQueryClient()} />);
    expect(
      await screen.findByText(/no matches are available right now/i),
    ).toBeInTheDocument();
    emptyView.unmount();

    // Error + Retry state
    vi.spyOn(matchesService, 'fetchMatches')
      .mockRejectedValueOnce(new Error('Network Error'))
      .mockResolvedValueOnce({ matches: [firstInningsMatch] });
    const errView = render(<App queryClient={createTestQueryClient()} />);
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByText(/unable to load matches/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /retry/i }));
    await waitFor(() => {
      expect(screen.getByText('54/1')).toBeInTheDocument();
    });
    errView.unmount();

    // Offline notice
    Object.defineProperty(window.navigator, 'onLine', {
      configurable: true,
      value: false,
    });
    render(<App queryClient={createTestQueryClient()} />);
    expect(await screen.findByText(/you appear to be offline/i)).toBeInTheDocument();
  });
});
