import { QueryClient } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import * as matchesService from './services/matchesService';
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

const sampleMatch: MatchSummary = {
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

describe('App / HomePage', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it('renders branding, hero tagline, and live demo match from API', async () => {
    vi.spyOn(matchesService, 'fetchMatches').mockResolvedValueOnce({
      matches: [sampleMatch],
    });

    render(<App queryClient={createTestQueryClient()} />);

    expect(
      screen.getByRole('heading', { level: 1, name: /krikbuzz live/i }),
    ).toBeInTheDocument();
    expect(screen.getAllByText('Every ball. Every moment.').length).toBeGreaterThan(0);

    await waitFor(() => {
      expect(screen.getByText('54/1')).toBeInTheDocument();
    });
    expect(screen.getAllByText(/India/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Australia/i).length).toBeGreaterThan(0);
  });

  it('shows empty state when no matches exist', async () => {
    vi.spyOn(matchesService, 'fetchMatches').mockResolvedValueOnce({
      matches: [],
    });

    render(<App queryClient={createTestQueryClient()} />);

    await waitFor(() => {
      expect(screen.getByText(/no matches are available right now/i)).toBeInTheDocument();
    });
  });

  it('shows accessible error state when matches API fails', async () => {
    vi.spyOn(matchesService, 'fetchMatches').mockRejectedValue(
      new Error('Network Error'),
    );

    render(<App queryClient={createTestQueryClient()} />);

    await waitFor(
      () => {
        expect(screen.getByRole('alert')).toBeInTheDocument();
      },
      { timeout: 3000 },
    );
    expect(screen.getByText(/unable to load matches/i)).toBeInTheDocument();
  });
});
