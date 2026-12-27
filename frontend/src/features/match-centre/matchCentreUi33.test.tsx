import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { BallRecord, MatchSummary } from '../../types/match';
import { CommentaryFeed } from '../commentary/CommentaryFeed';
import { buildCommentaryEntries } from '../commentary/commentaryUtils';
import { LiveScoreboard } from '../matches/LiveScoreboard';
import { initialLiveMatchState, liveMatchReducer } from '../matches/matchStateReducer';
import { RecentDeliveries } from '../matches/RecentDeliveries';

function makeMatch(overrides: Partial<MatchSummary> = {}): MatchSummary {
  return {
    id: 'demo',
    teamA: { id: 'ta', name: 'India', shortName: 'IND' },
    teamB: { id: 'tb', name: 'Australia', shortName: 'AUS' },
    format: 'T20',
    status: 'LIVE',
    currentCycle: 4,
    currentInningsNumber: 1,
    maxOvers: 20,
    battingTeamShortName: 'IND',
    bowlingTeamShortName: 'AUS',
    score: 62,
    wickets: 2,
    extras: 3,
    legalBalls: 42,
    overs: '7.0',
    currentRunRate: 8.86,
    targetRuns: null,
    requiredRunRate: null,
    latestSeq: 42,
    resultSummary: null,
    winnerTeamId: null,
    ...overrides,
  };
}

function makeBall(overrides: Partial<BallRecord> = {}): BallRecord {
  return {
    matchId: 'demo',
    cycleNumber: 4,
    inningsNumber: 1,
    seq: 1,
    overNumber: 0,
    deliveryInOver: 1,
    overs: '0.1',
    batterId: 'p1',
    batterName: 'Aarav Sharma',
    bowlerId: 'b1',
    bowlerName: 'Mitchell Hale',
    outcome: 'SINGLE',
    batterRuns: 1,
    extraRuns: 0,
    totalRuns: 1,
    isLegal: true,
    isWicket: false,
    scoreAfter: 1,
    wicketsAfter: 0,
    legalBallsAfter: 1,
    commentary: 'Single pushed to mid-on.',
    commentarySource: 'TEMPLATE',
    commentaryStatus: 'FALLBACK',
    commentaryUpdatedAt: '2026-12-27T10:00:00.000Z',
    createdAt: '2026-12-27T10:00:00.000Z',
    ...overrides,
  };
}

function wrap(ui: React.ReactNode) {
  return render(<MemoryRouter>{ui}</MemoryRouter>);
}

describe('UI3.3 Live Match Centre Components', () => {
  it('renders 1st innings scoreboard with Yet to bat and no chase bar', () => {
    wrap(
      <LiveScoreboard
        match={makeMatch()}
        firstInningsSummary={null}
        targetRuns={null}
        latestBall={makeBall({ batterRuns: 4, outcome: 'FOUR', totalRuns: 4, scoreAfter: 4 })}
        cycleBalls={[makeBall({ batterRuns: 4, outcome: 'FOUR', totalRuns: 4, scoreAfter: 4 })]}
        connectionStatus="connected"
        scoreTick={0}
        onRetryConnection={vi.fn()}
      />,
    );

    expect(screen.getByText(/IND • Batting/i)).toBeInTheDocument();
    expect(screen.getByText(/AUS • Yet to bat/i)).toBeInTheDocument();
    expect(screen.queryByText(/need .* run/i)).not.toBeInTheDocument();
    expect(screen.getByText('62/2')).toBeInTheDocument();
    expect(screen.getByText('4(1)')).toBeInTheDocument(); // verified last batter stats
  });

  it('renders 2nd innings chase with integer legalBalls math, undefined RRR fallback, and no fabricated 1st innings score', () => {
    const { rerender } = wrap(
      <LiveScoreboard
        match={makeMatch({
          currentInningsNumber: 2,
          battingTeamShortName: 'AUS',
          bowlingTeamShortName: 'IND',
          score: 142,
          wickets: 4,
          legalBalls: 104,
          overs: '17.2',
          currentRunRate: 8.19,
          targetRuns: 169,
          requiredRunRate: 10.13,
        })}
        firstInningsSummary={null}
        targetRuns={169}
        latestBall={null}
        connectionStatus="connected"
        scoreTick={1}
        onRetryConnection={vi.fn()}
      />,
    );

    expect(screen.getByText('Australia need 27 runs from 16 balls')).toBeInTheDocument();
    expect(screen.queryByText('168/')).not.toBeInTheDocument();
    expect(screen.getByText('Target 169')).toBeInTheDocument();
    expect(screen.getAllByText('10.13').length).toBeGreaterThanOrEqual(1);

    // 0 balls left & undefined RRR -> em dash
    rerender(
      <MemoryRouter>
        <LiveScoreboard
          match={makeMatch({
            currentInningsNumber: 2,
            battingTeamShortName: 'AUS',
            bowlingTeamShortName: 'IND',
            score: 160,
            wickets: 6,
            legalBalls: 120,
            overs: '20.0',
            currentRunRate: 8.0,
            targetRuns: 169,
            requiredRunRate: null,
          })}
          firstInningsSummary={{ battingShortName: 'IND', totalRuns: 168, wickets: 7, overs: '20.0' }}
          targetRuns={169}
          latestBall={null}
          connectionStatus="connected"
          scoreTick={2}
          onRetryConnection={vi.fn()}
        />
      </MemoryRouter>,
    );

    expect(screen.getByText('No balls remaining • Australia need 9')).toBeInTheDocument();
    expect(screen.getByText('168/7')).toBeInTheDocument();
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(1);
  });

  it('respects actual batting team when teamB bats first (no teamA assumption)', () => {
    let state = liveMatchReducer(initialLiveMatchState, {
      type: 'INIT_FROM_REST',
      match: makeMatch({
        currentInningsNumber: 1,
        battingTeamShortName: 'AUS',
        bowlingTeamShortName: 'IND',
        score: 155,
        wickets: 8,
        legalBalls: 120,
        overs: '20.0',
        latestSeq: 1,
      }),
      balls: [makeBall({ seq: 1, scoreAfter: 155, wicketsAfter: 8, legalBallsAfter: 120 })],
    });

    state = liveMatchReducer(state, {
      type: 'APPLY_BALL',
      event: {
        type: 'ball',
        matchId: 'demo',
        cycleNumber: 4,
        inningsNumber: 2,
        seq: 2,
        overNumber: 0,
        deliveryInOver: 1,
        overs: '0.1',
        batterName: 'Rohit',
        bowlerName: 'Starc',
        outcome: 'FOUR',
        batterRuns: 4,
        extraRuns: 0,
        totalRuns: 4,
        isLegal: true,
        isWicket: false,
        scoreAfter: 4,
        wicketsAfter: 0,
        legalBallsAfter: 1,
        commentary: 'Crisp drive.',
        commentarySource: 'TEMPLATE',
        commentaryStatus: 'FALLBACK',
        commentaryUpdatedAt: '2026-12-27T10:05:00.000Z',
        createdAt: '2026-12-27T10:05:00.000Z',
      },
    });

    expect(state.firstInningsSummary?.battingShortName).toBe('AUS');
    expect(state.match?.battingTeamShortName).toBe('IND');

    wrap(
      <LiveScoreboard
        match={state.match!}
        firstInningsSummary={state.firstInningsSummary}
        targetRuns={state.targetRuns}
        latestBall={state.cycleBalls[1]}
        cycleBalls={state.cycleBalls}
        connectionStatus="connected"
        scoreTick={state.scoreTick}
        onRetryConnection={vi.fn()}
      />,
    );

    expect(screen.getByText(/AUS • 1st Inn/i)).toBeInTheDocument();
    expect(screen.getByText(/IND • Batting/i)).toBeInTheDocument();
  });

  it('renders completed match result and degraded offline/stale/reconnecting banners truthfully', () => {
    const { rerender } = wrap(
      <LiveScoreboard
        match={makeMatch({
          status: 'COMPLETED',
          currentInningsNumber: 2,
          battingTeamShortName: 'AUS',
          bowlingTeamShortName: 'IND',
          score: 170,
          wickets: 5,
          legalBalls: 118,
          overs: '19.4',
          targetRuns: 169,
          resultSummary: 'Australia won by 5 wickets',
        })}
        firstInningsSummary={{ battingShortName: 'IND', totalRuns: 168, wickets: 7, overs: '20.0' }}
        targetRuns={169}
        latestBall={null}
        connectionStatus="connected"
        scoreTick={0}
        onRetryConnection={vi.fn()}
      />,
    );

    expect(screen.getByText('COMPLETED')).toBeInTheDocument();
    expect(screen.getByText('Australia won by 5 wickets')).toBeInTheDocument();

    for (const [status, expectedText] of [
      ['offline', /appear to be offline/i],
      ['stale', /feed appears stale/i],
      ['reconnecting', /Reconnecting and syncing/i],
    ] as const) {
      rerender(
        <MemoryRouter>
          <LiveScoreboard
            match={makeMatch()}
            firstInningsSummary={null}
            targetRuns={null}
            latestBall={null}
            connectionStatus={status}
            scoreTick={0}
            onRetryConnection={vi.fn()}
          />
        </MemoryRouter>,
      );
      expect(screen.getByText(expectedText)).toBeInTheDocument();
      expect(screen.getByText('LIVE • Last known')).toBeInTheDocument();
      expect(screen.getByText('62/2')).toBeInTheDocument();
    }
  });

  it('groups recent deliveries by over and keeps illegal deliveries without shifting over identity', () => {
    const balls: BallRecord[] = [
      makeBall({ seq: 1, overNumber: 0, deliveryInOver: 1, outcome: 'DOT', isLegal: true, totalRuns: 0, legalBallsAfter: 1 }),
      makeBall({ seq: 2, overNumber: 0, deliveryInOver: 2, outcome: 'WIDE', isLegal: false, extraRuns: 1, totalRuns: 1, legalBallsAfter: 1 }),
      makeBall({ seq: 3, overNumber: 0, deliveryInOver: 2, outcome: 'FOUR', isLegal: true, batterRuns: 4, totalRuns: 4, legalBallsAfter: 2 }),
      makeBall({ seq: 4, overNumber: 1, deliveryInOver: 1, outcome: 'WICKET', isLegal: true, isWicket: true, totalRuns: 0, legalBallsAfter: 7 }),
    ];

    render(<RecentDeliveries balls={balls} />);
    expect(screen.getByText('Ov 1')).toBeInTheDocument();
    expect(screen.getByText('Ov 2')).toBeInTheDocument();
    expect(screen.getByText('Wd')).toBeInTheDocument();
    expect(screen.getByText('4')).toBeInTheDocument();
    expect(screen.getByText('W')).toBeInTheDocument();
  });

  it('computes complete end-of-over summaries accurately with extras, skips partial overs, and handles mid-over innings end', () => {
    const completeOverWithExtras: BallRecord[] = [
      makeBall({ seq: 1, overNumber: 0, deliveryInOver: 1, outcome: 'SINGLE', totalRuns: 1, batterRuns: 1, legalBallsAfter: 1, scoreAfter: 1 }),
      makeBall({ seq: 2, overNumber: 0, deliveryInOver: 2, outcome: 'WIDE', isLegal: false, extraRuns: 1, totalRuns: 1, batterRuns: 0, legalBallsAfter: 1, scoreAfter: 2 }),
      makeBall({ seq: 3, overNumber: 0, deliveryInOver: 2, outcome: 'FOUR', totalRuns: 4, batterRuns: 4, legalBallsAfter: 2, scoreAfter: 6 }),
      makeBall({ seq: 4, overNumber: 0, deliveryInOver: 3, outcome: 'DOT', totalRuns: 0, batterRuns: 0, legalBallsAfter: 3, scoreAfter: 6 }),
      makeBall({ seq: 5, overNumber: 0, deliveryInOver: 4, outcome: 'NO_BALL', isLegal: false, extraRuns: 1, totalRuns: 1, batterRuns: 0, legalBallsAfter: 3, scoreAfter: 7 }),
      makeBall({ seq: 6, overNumber: 0, deliveryInOver: 4, outcome: 'WICKET', isWicket: true, totalRuns: 0, batterRuns: 0, legalBallsAfter: 4, scoreAfter: 7, wicketsAfter: 1 }),
      makeBall({ seq: 7, overNumber: 0, deliveryInOver: 5, outcome: 'DOUBLE', totalRuns: 2, batterRuns: 2, legalBallsAfter: 5, scoreAfter: 9, wicketsAfter: 1 }),
      makeBall({ seq: 8, overNumber: 0, deliveryInOver: 6, outcome: 'SINGLE', totalRuns: 1, batterRuns: 1, legalBallsAfter: 6, scoreAfter: 10, wicketsAfter: 1 }),
    ];

    const res = buildCommentaryEntries(completeOverWithExtras, 'all', 30);
    expect(res.entries[0].kind).toBe('over_summary');
    if (res.entries[0].kind === 'over_summary') {
      expect(res.entries[0].summary.isCompleteOver).toBe(true);
      expect(res.entries[0].summary.runsInOver).toBe(10);
      expect(res.entries[0].summary.wicketsInOver).toBe(1);
      expect(res.entries[0].summary.extrasInOver).toBe(2);
    }

    // Partial over (missing first balls) must NOT emit a complete-over summary
    const partialOver = completeOverWithExtras.slice(2);
    const partialRes = buildCommentaryEntries(partialOver, 'all', 30);
    expect(partialRes.entries.some((e) => e.kind === 'over_summary')).toBe(false);

    // Mid-over innings transition emits End of Innings banner
    const withInn2 = [
      ...completeOverWithExtras.slice(0, 3),
      makeBall({ seq: 9, inningsNumber: 2, overNumber: 0, deliveryInOver: 1, legalBallsAfter: 1, scoreAfter: 2, totalRuns: 2 }),
    ];
    const innRes = buildCommentaryEntries(withInn2, 'all', 30);
    const banner = innRes.entries.find((e) => e.kind === 'over_summary');
    expect(banner && banner.kind === 'over_summary' && banner.summary.isInningsEndMidOver).toBe(true);
  });

  it('filters commentary locally and replaces TEMPLATE with AI without duplicating rows', async () => {
    const user = userEvent.setup();
    const baseBalls: BallRecord[] = [
      makeBall({ seq: 1, outcome: 'DOT', commentary: 'Quiet dot.' }),
      makeBall({ seq: 2, outcome: 'FOUR', batterRuns: 4, totalRuns: 4, commentary: 'Four through cover.' }),
      makeBall({ seq: 3, outcome: 'WICKET', isWicket: true, totalRuns: 0, commentary: 'Bowled!' }),
    ];

    const { rerender } = render(<CommentaryFeed balls={baseBalls} />);
    const group = screen.getByRole('group', { name: /Filter commentary deliveries/i });
    await user.click(within(group).getByRole('button', { name: 'Boundaries' }));
    expect(screen.getByText('Four through cover.')).toBeInTheDocument();
    expect(screen.queryByText('Quiet dot.')).not.toBeInTheDocument();
    expect(screen.queryByText('Bowled!')).not.toBeInTheDocument();

    await user.click(within(group).getByRole('button', { name: 'Wickets' }));
    expect(screen.getByText('Bowled!')).toBeInTheDocument();
    expect(screen.queryByText('Four through cover.')).not.toBeInTheDocument();

    await user.click(within(group).getByRole('button', { name: 'All' }));

    // AI commentary upgrade replaces existing row in place (zero duplicate seq 2)
    const upgraded = baseBalls.map((b) =>
      b.seq === 2
        ? { ...b, commentary: 'AI cover drive.', commentarySource: 'AI' as const, commentaryStatus: 'GENERATED' as const }
        : b,
    );
    rerender(<CommentaryFeed balls={upgraded} />);
    expect(screen.getByText('AI cover drive.')).toBeInTheDocument();
    expect(screen.queryByText('Four through cover.')).not.toBeInTheDocument();
    expect(screen.getAllByText(/Seq #2/)).toHaveLength(1);
    expect(screen.getByText('AI GENERATED')).toBeInTheDocument();
  });

  it('distinguishes empty filtered results from empty match deliveries', async () => {
    const user = userEvent.setup();
    render(<CommentaryFeed balls={[makeBall({ seq: 1, outcome: 'SINGLE' })]} />);

    await user.click(screen.getByRole('button', { name: 'Wickets' }));
    expect(screen.getByText(/No wicket deliveries in loaded history/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Show all deliveries' }));
    expect(screen.getByText('Single pushed to mid-on.')).toBeInTheDocument();
  });
});
