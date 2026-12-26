import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { LiveScoreboard } from '../../features/matches/LiveScoreboard';
import type { MatchSummary } from '../../types/match';
import { ConnectionStatusBadge } from './ConnectionStatusBadge';

function makeMatch(): MatchSummary {
  return {
    id: 'demo',
    teamA: { id: 'ta', name: 'India', shortName: 'IND' },
    teamB: { id: 'tb', name: 'Australia', shortName: 'AUS' },
    format: 'T20',
    status: 'LIVE',
    currentCycle: 9,
    currentInningsNumber: 2,
    maxOvers: 20,
    battingTeamShortName: 'AUS',
    bowlingTeamShortName: 'IND',
    score: 137,
    wickets: 4,
    extras: 5,
    legalBalls: 92,
    overs: '15.2',
    currentRunRate: 8.93,
    targetRuns: 165,
    requiredRunRate: 6.0,
    latestSeq: 2087,
    resultSummary: null,
    winnerTeamId: null,
  };
}

describe('ConnectionStatusBadge and LiveScoreboard reliability UI', () => {
  it('renders distinct badges and retry controls for all connection states', () => {
    const onRetry = vi.fn();
    const { rerender } = render(
      <ConnectionStatusBadge status="connected" onRetry={onRetry} compact />,
    );
    expect(screen.getByText('Live')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /retry/i })).not.toBeInTheDocument();

    rerender(<ConnectionStatusBadge status="offline" onRetry={onRetry} compact />);
    expect(screen.getByText('Offline')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /retry/i })).toBeInTheDocument();

    rerender(<ConnectionStatusBadge status="stale" onRetry={onRetry} compact />);
    expect(screen.getByText('Stale')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /retry/i })).toBeInTheDocument();

    rerender(
      <ConnectionStatusBadge status="connected" hasGap onRetry={onRetry} compact />,
    );
    expect(screen.getByText('Reconnecting')).toBeInTheDocument();
    expect(screen.queryByText('Live')).not.toBeInTheDocument();
  });

  it('distinguishes match LIVE status from offline/stale client connection and preserves last known score', () => {
    const { rerender } = render(
      <MemoryRouter>
        <LiveScoreboard
          match={makeMatch()}
          firstInningsSummary={null}
          targetRuns={165}
          latestBall={null}
          connectionStatus="offline"
          scoreTick={1}
          onRetryConnection={() => {}}
        />
      </MemoryRouter>,
    );

    expect(screen.getByText('137/4')).toBeInTheDocument();
    expect(screen.getByText('Match: LIVE (last known)')).toBeInTheDocument();
    expect(screen.getByText('Offline')).toBeInTheDocument();
    expect(screen.getByText(/you appear to be offline/i)).toBeInTheDocument();

    rerender(
      <MemoryRouter>
        <LiveScoreboard
          match={makeMatch()}
          firstInningsSummary={null}
          targetRuns={165}
          latestBall={null}
          connectionStatus="stale"
          scoreTick={1}
          onRetryConnection={() => {}}
        />
      </MemoryRouter>,
    );

    expect(screen.getByText('Stale')).toBeInTheDocument();
    expect(screen.getByText(/live feed appears stale/i)).toBeInTheDocument();

    rerender(
      <MemoryRouter>
        <LiveScoreboard
          match={makeMatch()}
          firstInningsSummary={null}
          targetRuns={165}
          latestBall={null}
          connectionStatus="connected"
          scoreTick={1}
          onRetryConnection={() => {}}
        />
      </MemoryRouter>,
    );

    expect(screen.getByText('LIVE')).toBeInTheDocument();
    expect(screen.getByText('Live')).toBeInTheDocument();
    expect(screen.queryByText(/score may be outdated/i)).not.toBeInTheDocument();
  });
});