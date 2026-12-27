import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AxiosError, AxiosHeaders } from 'axios';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../../contexts/AuthContext';
import * as authService from '../../services/authService';
import * as chatService from '../../services/chatService';
import * as predictionsService from '../../services/predictionsService';
import * as qaService from '../../services/qaService';
import type { BallRecord } from '../../types/match';
import { CommentaryFeed } from '../commentary/CommentaryFeed';
import { FanChatPanel } from '../chat/FanChatPanel';
import { LeaderboardPanel } from '../leaderboard/LeaderboardPanel';
import { AskMatchPanel } from '../match-qa/AskMatchPanel';
import { PredictionPanel } from '../predictions/PredictionPanel';

function wrap(ui: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <AuthProvider>
        <MemoryRouter>{ui}</MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>,
  );
}

function makeAxiosError(status: number, data: unknown, headers: Record<string, string> = {}) {
  return new AxiosError(
    `Request failed with status ${status}`,
    'ERR_BAD_REQUEST',
    undefined,
    undefined,
    {
      status,
      statusText: String(status),
      data,
      headers: new AxiosHeaders(headers),
      config: { headers: new AxiosHeaders() },
    },
  );
}

describe('Match Centre Panels', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it('distinguishes AI commentary from TEMPLATE commentary clearly', () => {
    const balls: BallRecord[] = [
      {
        matchId: 'demo',
        cycleNumber: 1,
        inningsNumber: 1,
        seq: 1,
        overNumber: 0,
        deliveryInOver: 1,
        overs: '0.1',
        batterName: 'Aarav',
        bowlerName: 'Mitchell',
        outcome: 'FOUR',
        batterRuns: 4,
        extraRuns: 0,
        totalRuns: 4,
        isLegal: true,
        isWicket: false,
        scoreAfter: 4,
        wicketsAfter: 0,
        legalBallsAfter: 1,
        commentary: 'Template line.',
        commentarySource: 'TEMPLATE',
        commentaryStatus: 'FALLBACK',
        createdAt: '2026-12-25T10:00:00.000Z',
      },
      {
        matchId: 'demo',
        cycleNumber: 1,
        inningsNumber: 1,
        seq: 2,
        overNumber: 0,
        deliveryInOver: 2,
        overs: '0.2',
        batterName: 'Aarav',
        bowlerName: 'Mitchell',
        outcome: 'SIX',
        batterRuns: 6,
        extraRuns: 0,
        totalRuns: 6,
        isLegal: true,
        isWicket: false,
        scoreAfter: 10,
        wicketsAfter: 0,
        legalBallsAfter: 2,
        commentary: 'Huge six off Mitchell.',
        commentarySource: 'AI',
        commentaryStatus: 'GENERATED',
        createdAt: '2026-12-25T10:00:03.000Z',
      },
    ];

    wrap(<CommentaryFeed balls={balls} />);
    expect(screen.getByText('AI GENERATED')).toBeInTheDocument();
    expect(screen.getByText('TEMPLATE')).toBeInTheDocument();
    expect(screen.getByText('Huge six off Mitchell.')).toBeInTheDocument();
  });

  it('shows leaderboard empty state and highlights current authenticated user', async () => {
    const { unmount } = wrap(<LeaderboardPanel entries={[]} cycleNumber={1} />);
    expect(screen.getByText('No predictions have been settled yet.')).toBeInTheDocument();
    unmount();

    window.localStorage.setItem('krikbuzz_live_token', 'tok');
    vi.spyOn(authService, 'fetchCurrentUser').mockResolvedValueOnce({
      id: 'u1',
      name: 'Alice',
      email: 'alice@example.com',
      role: 'FAN',
    });

    wrap(
      <LeaderboardPanel
        cycleNumber={1}
        entries={[
          {
            rank: 1,
            userId: 'u1',
            name: 'Alice',
            points: 20,
            totalPredictions: 2,
            correctPredictions: 2,
            adjacentPredictions: 0,
            incorrectPredictions: 0,
          },
        ]}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText(/Your rank: #1/i)).toBeInTheDocument();
    });
    expect(screen.getByText('(You)')).toBeInTheDocument();
  });

  it('handles PredictionPanel guest prompt and FAN submission', async () => {
    const user = userEvent.setup();
    const { unmount } = wrap(
      <PredictionPanel
        matchId="demo"
        currentCycle={1}
        predictionWindow={{
          matchId: 'demo',
          cycleNumber: 1,
          innings: 1,
          over: 2,
          isOpen: true,
          allowedBuckets: ['0-5', '6-10', '11+'],
        }}
        onRefreshWindow={() => {}}
      />,
    );
    expect(screen.getByRole('button', { name: /log in to predict/i })).toBeInTheDocument();
    unmount();

    window.localStorage.setItem('krikbuzz_live_token', 'fan-tok');
    vi.spyOn(authService, 'fetchCurrentUser').mockResolvedValueOnce({
      id: 'u1',
      name: 'Alice',
      email: 'alice@example.com',
      role: 'FAN',
    });
    vi.spyOn(predictionsService, 'fetchMyPredictions').mockResolvedValue({
      matchId: 'demo',
      cycleNumber: 1,
      predictions: [],
    });
    const submitSpy = vi
      .spyOn(predictionsService, 'submitPredictionRequest')
      .mockResolvedValueOnce({
        id: 'p1',
        matchId: 'demo',
        cycleNumber: 1,
        innings: 1,
        over: 2,
        bucket: '11+',
        status: 'PENDING',
        actualRuns: null,
        actualBucket: null,
        points: null,
        settledAt: null,
        createdAt: '2026-12-25T10:00:00.000Z',
      });

    wrap(
      <PredictionPanel
        matchId="demo"
        currentCycle={1}
        predictionWindow={{
          matchId: 'demo',
          cycleNumber: 1,
          innings: 1,
          over: 2,
          isOpen: true,
          allowedBuckets: ['0-5', '6-10', '11+'],
        }}
        onRefreshWindow={() => {}}
      />,
    );

    const bigBucketBtn = await screen.findByRole('button', { name: /11\+ runs/i });
    await user.click(bigBucketBtn);
    await user.click(screen.getByRole('button', { name: /submit prediction/i }));

    await waitFor(() => {
      expect(submitSpy).toHaveBeenCalledWith(
        'demo',
        { innings: 1, over: 2, bucket: '11+', cycleNumber: 1 },
        'fan-tok',
      );
    });
  });

  it('renders FanChat messages as plain text and handles 422 moderation rejection safely', async () => {
    const user = userEvent.setup();
    window.localStorage.setItem('krikbuzz_live_token', 'tok');
    vi.spyOn(authService, 'fetchCurrentUser').mockResolvedValueOnce({
      id: 'u1',
      name: 'Alice',
      email: 'alice@example.com',
      role: 'FAN',
    });
    vi.spyOn(chatService, 'postChatMessage').mockRejectedValueOnce(
      makeAxiosError(422, { message: 'Blocked' }),
    );

    wrap(
      <FanChatPanel
        matchId="demo"
        messages={[
          {
            id: 'm1',
            matchId: 'demo',
            cycleNumber: 1,
            user: { id: 'u2', name: 'Bob' },
            text: '<img src=x onerror=alert(1)>',
            createdAt: '2026-12-25T10:00:00.000Z',
          },
        ]}
        nextCursor={null}
        isLoading={false}
        onMergeMessages={() => {}}
      />,
    );

    // Must render strictly as plain text string, never as an img element
    expect(screen.getByText('<img src=x onerror=alert(1)>')).toBeInTheDocument();

    const input = await screen.findByLabelText(/write a fan chat message/i);
    await user.type(input, 'bad message');
    await user.click(screen.getByRole('button', { name: /send chat message/i }));

    expect(
      await screen.findByText(/violates community guidelines/i),
    ).toBeInTheDocument();
  });

  it('handles AskMatchPanel grounded AI answers, DATABASE fallback labels, and 429 limits', async () => {
    const user = userEvent.setup();
    window.localStorage.setItem('krikbuzz_live_token', 'tok');
    vi.spyOn(authService, 'fetchCurrentUser').mockResolvedValueOnce({
      id: 'u1',
      name: 'Alice',
      email: 'alice@example.com',
      role: 'FAN',
    });
    vi.spyOn(qaService, 'askMatch')
      .mockResolvedValueOnce({
        answer: 'IND are 40/1 after 4.0 overs.',
        matchId: 'demo',
        cycleNumber: 1,
        asOfSeq: 24,
        source: 'AI',
        supported: true,
      })
      .mockResolvedValueOnce({
        answer: 'That information is not tracked.',
        matchId: 'demo',
        cycleNumber: 1,
        asOfSeq: 24,
        source: 'DATABASE',
        supported: false,
      })
      .mockRejectedValueOnce(makeAxiosError(429, { message: 'Limit exceeded' }, { 'retry-after': '42' }));

    wrap(<AskMatchPanel matchId="demo" />);

    const input = await screen.findByLabelText(/ask a question about the match/i);
    await user.type(input, 'What is the score?');
    await user.click(screen.getByRole('button', { name: /submit question/i }));
    expect(await screen.findByText('IND are 40/1 after 4.0 overs.')).toBeInTheDocument();
    expect(screen.getByText('AI GROUNDED')).toBeInTheDocument();

    await user.type(input, 'What is the weather?');
    await user.click(screen.getByRole('button', { name: /submit question/i }));
    expect(await screen.findByText('That information is not tracked.')).toBeInTheDocument();
    expect(screen.getByText('DATA ANSWER')).toBeInTheDocument();
    expect(screen.getByText('Not tracked')).toBeInTheDocument();

    await user.type(input, 'Rate?');
    await user.click(screen.getByRole('button', { name: /submit question/i }));
    expect(await screen.findByText(/wait 42s/i)).toBeInTheDocument();
  });

  it('disables prediction, chat, and ask submissions when offline', async () => {
    window.localStorage.setItem('krikbuzz_live_token', 'tok');
    vi.spyOn(authService, 'fetchCurrentUser').mockResolvedValue({
      id: 'u1',
      name: 'Alice',
      email: 'alice@example.com',
      role: 'FAN',
    });
    vi.spyOn(predictionsService, 'fetchMyPredictions').mockResolvedValue({
      matchId: 'demo',
      cycleNumber: 1,
      predictions: [],
    });

    wrap(
      <>
        <PredictionPanel
          matchId="demo"
          currentCycle={1}
          isOffline
          predictionWindow={{
            matchId: 'demo',
            cycleNumber: 1,
            innings: 1,
            over: 2,
            isOpen: true,
            allowedBuckets: ['0-5', '6-10', '11+'],
          }}
          onRefreshWindow={() => {}}
        />
        <FanChatPanel
          matchId="demo"
          isOffline
          messages={[]}
          nextCursor={null}
          isLoading={false}
          onMergeMessages={() => {}}
        />
        <AskMatchPanel matchId="demo" isOffline />
      </>,
    );

    expect(
      await screen.findByRole('button', { name: /offline — reconnect to predict/i }),
    ).toBeDisabled();
    expect(screen.getByRole('button', { name: /send chat message/i })).toBeDisabled();
    expect(screen.getByLabelText(/write a fan chat message/i)).toBeDisabled();
    expect(screen.getByRole('button', { name: /submit question/i })).toBeDisabled();
    expect(screen.getByLabelText(/ask a question about the match/i)).toBeDisabled();
  });
});
