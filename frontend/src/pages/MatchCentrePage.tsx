import { useQueryClient } from '@tanstack/react-query';
import { Button, Result, Skeleton } from 'antd';
import {
  BookOpen,
  ClipboardList,
  MessageSquare,
  Sparkles,
  Trophy,
} from 'lucide-react';
import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ErrorState } from '../components/ErrorState';
import { AppLayout } from '../components/layout/AppLayout';
import { CommentaryFeed } from '../features/commentary/CommentaryFeed';
import { FanChatPanel } from '../features/chat/FanChatPanel';
import { LeaderboardPanel } from '../features/leaderboard/LeaderboardPanel';
import { AskMatchPanel } from '../features/match-qa/AskMatchPanel';
import { LiveScoreboard } from '../features/matches/LiveScoreboard';
import {
  initialLiveMatchState,
  liveMatchReducer,
} from '../features/matches/matchStateReducer';
import { RecentDeliveries } from '../features/matches/RecentDeliveries';
import { PredictionPanel } from '../features/predictions/PredictionPanel';
import { ScorecardPanel } from '../features/scorecard/ScorecardPanel';
import { useMatchSocket } from '../hooks/useMatchSocket';
import { normalizeApiError } from '../lib/apiError';
import { fetchChatHistory } from '../services/chatService';
import {
  fetchMatchBallsSince,
  fetchMatchById,
} from '../services/matchesService';
import {
  fetchLeaderboard,
  fetchPredictionWindow,
} from '../services/predictionsService';
import { fetchMatchCommentary } from '../services/qaService';
import { type ChatMessage, mergeChatMessages } from '../types/chat';

type DesktopTab = 'commentary' | 'scorecard' | 'ask';
type MobileTab = 'commentary' | 'scorecard' | 'predict' | 'chat' | 'ask';

const MOBILE_TABS: Array<{ id: MobileTab; label: string; icon: typeof BookOpen }> = [
  { id: 'commentary', label: 'Commentary', icon: BookOpen },
  { id: 'scorecard', label: 'Scorecard', icon: ClipboardList },
  { id: 'predict', label: 'Predict', icon: Trophy },
  { id: 'chat', label: 'Chat', icon: MessageSquare },
  { id: 'ask', label: 'Ask AI', icon: Sparkles },
];

export function MatchCentrePage() {
  const { id } = useParams<{ id: string }>();
  const matchId = id?.trim() || 'demo';
  const queryClient = useQueryClient();

  const [state, dispatch] = useReducer(liveMatchReducer, initialLiveMatchState);
  const [isLoading, setIsLoading] = useState(true);
  const [isNotFound, setIsNotFound] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [socketInitialSince, setSocketInitialSince] = useState<number | null>(null);

  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatNextCursor, setChatNextCursor] = useState<string | null>(null);
  const [chatLoading, setChatLoading] = useState(true);

  const [desktopTab, setDesktopTab] = useState<DesktopTab>('commentary');
  const [mobileTab, setMobileTab] = useState<MobileTab>('commentary');
  const [announcement, setAnnouncement] = useState<string>('');

  const cycleBallsRef = useRef(state.cycleBalls);
  cycleBallsRef.current = state.cycleBalls;
  const activeMatchIdRef = useRef(matchId);
  activeMatchIdRef.current = matchId;

  const mergeChat = useCallback((incoming: ChatMessage[], nextCursor?: string | null) => {
    setChatMessages((prev) => mergeChatMessages(prev, incoming));
    if (nextCursor !== undefined) {
      setChatNextCursor(nextCursor);
    }
  }, []);

  const refreshPredictionWindow = useCallback(async () => {
    try {
      const win = await fetchPredictionWindow(matchId);
      if (activeMatchIdRef.current === matchId) {
        dispatch({ type: 'SET_PREDICTION_WINDOW', window: win });
      }
    } catch {
      // Non-fatal: keep existing window state
    }
  }, [matchId]);

  const refreshLeaderboard = useCallback(async () => {
    try {
      const lb = await fetchLeaderboard(matchId);
      if (activeMatchIdRef.current === matchId) {
        dispatch({
          type: 'SET_LEADERBOARD',
          cycleNumber: lb.cycleNumber,
          leaderboard: lb.leaderboard,
        });
      }
    } catch {
      // Non-fatal
    }
  }, [matchId]);

  const recoverCommentary = useCallback(async () => {
    const balls = cycleBallsRef.current;
    if (balls.length === 0) return;

    // Recover bounded commentary updates starting before the oldest displayed delivery
    // (NOT from latestSeq, which would miss older updated AI commentary).
    const recentSlice = balls.slice(-120);
    let cursor = Math.max(0, recentSlice[0].seq - 1);
    const maxPages = 3;

    try {
      for (let page = 0; page < maxPages; page += 1) {
        const res = await fetchMatchCommentary(matchId, cursor, 100);
        if (activeMatchIdRef.current !== matchId) return;
        if (res.commentary.length === 0) break;

        dispatch({
          type: 'MERGE_COMMENTARY_RECOVERY',
          matchId,
          items: res.commentary,
        });

        if (res.commentary.length < 100) break;
        cursor = res.commentary[res.commentary.length - 1].seq;
      }
    } catch {
      // Non-fatal recovery failure
    }
  }, [matchId]);

  const loadInitialMatch = useCallback(async () => {
    setIsLoading(true);
    setIsNotFound(false);
    setLoadError(null);
    setSocketInitialSince(null);
    setChatMessages([]);
    setChatNextCursor(null);
    setChatLoading(true);
    dispatch({ type: 'RESET_MATCH', matchId });

    try {
      const [matchSummary, ballsRes, winRes, lbRes, chatRes] = await Promise.all([
        fetchMatchById(matchId),
        fetchMatchBallsSince(matchId, 0),
        fetchPredictionWindow(matchId).catch(() => null),
        fetchLeaderboard(matchId).catch(() => null),
        fetchChatHistory(matchId, { limit: 50 }).catch(() => null),
      ]);

      if (activeMatchIdRef.current !== matchId) return;

      let allBalls = ballsRes.balls;
      const maxBallSeq = allBalls.reduce((max, b) => (b.seq > max ? b.seq : max), 0);

      // If snapshot advanced while balls query ran, recover the tail before opening WS
      if (matchSummary.latestSeq > maxBallSeq) {
        const tail = await fetchMatchBallsSince(matchId, maxBallSeq).catch(() => ({
          balls: [],
        }));
        if (activeMatchIdRef.current !== matchId) return;
        if (tail.balls.length > 0) {
          allBalls = [...allBalls, ...tail.balls];
        }
      }

      dispatch({ type: 'INIT_FROM_REST', match: matchSummary, balls: allBalls });

      if (winRes) {
        dispatch({ type: 'SET_PREDICTION_WINDOW', window: winRes });
      }
      if (lbRes) {
        dispatch({
          type: 'SET_LEADERBOARD',
          cycleNumber: lbRes.cycleNumber,
          leaderboard: lbRes.leaderboard,
        });
      }
      if (chatRes) {
        setChatMessages(mergeChatMessages([], chatRes.messages));
        setChatNextCursor(chatRes.nextCursor);
      }

      const finalMaxSeq = Math.max(
        matchSummary.latestSeq,
        allBalls.reduce((max, b) => (b.seq > max ? b.seq : max), 0),
      );
      setSocketInitialSince(finalMaxSeq);
    } catch (error: unknown) {
      if (activeMatchIdRef.current !== matchId) return;
      const normalized = normalizeApiError(error, 'Unable to load match data.');
      if (normalized.statusCode === 404) {
        setIsNotFound(true);
      } else {
        setLoadError(normalized.message);
      }
    } finally {
      if (activeMatchIdRef.current === matchId) {
        setIsLoading(false);
        setChatLoading(false);
      }
    }
  }, [matchId]);

  useEffect(() => {
    void loadInitialMatch();
  }, [loadInitialMatch]);

  const handleReconnect = useCallback(() => {
    void refreshPredictionWindow();
    void refreshLeaderboard();
    void recoverCommentary();
    void fetchChatHistory(matchId, { limit: 50 })
      .then((res) => {
        if (activeMatchIdRef.current === matchId) {
          mergeChat(res.messages);
        }
      })
      .catch(() => {});
    void fetchMatchById(matchId)
      .then((summary) => {
        if (activeMatchIdRef.current === matchId) {
          dispatch({ type: 'REFRESH_SUMMARY', match: summary });
        }
      })
      .catch(() => {});
    void queryClient.invalidateQueries({ queryKey: ['myPredictions', matchId] });
  }, [
    matchId,
    mergeChat,
    queryClient,
    recoverCommentary,
    refreshLeaderboard,
    refreshPredictionWindow,
  ]);

  const { status: connectionStatus, reconnectNow } = useMatchSocket({
    matchId: socketInitialSince !== null ? matchId : null,
    initialSince: socketInitialSince ?? 0,
    enabled: socketInitialSince !== null,
    onBall: (event) => {
      dispatch({ type: 'APPLY_BALL', event });
      if (event.isWicket) {
        setAnnouncement(
          `Wicket! ${event.batterName} out. Score is now ${event.scoreAfter} for ${event.wicketsAfter}.`,
        );
      }
    },
    onCommentary: (event) => {
      dispatch({ type: 'APPLY_COMMENTARY', event });
    },
    onPredictionWindow: (event) => {
      dispatch({ type: 'SET_PREDICTION_WINDOW', window: event });
    },
    onLeaderboard: (event) => {
      dispatch({
        type: 'SET_LEADERBOARD',
        cycleNumber: event.cycleNumber,
        leaderboard: event.leaderboard,
      });
      void queryClient.invalidateQueries({ queryKey: ['myPredictions', matchId] });
    },
    onChat: (event) => {
      mergeChat([event.message]);
    },
    onReconnect: handleReconnect,
  });

  const latestBall =
    state.cycleBalls.length > 0
      ? state.cycleBalls[state.cycleBalls.length - 1]
      : null;

  if (isNotFound) {
    return (
      <AppLayout>
        <div className="kb-card mx-auto max-w-lg p-6">
          <Result
            status="404"
            title="Match not found"
            subTitle={`We could not find a match with ID "${matchId}".`}
            extra={
              <Link to="/">
                <Button type="primary">Back to matches</Button>
              </Link>
            }
          />
        </div>
      </AppLayout>
    );
  }

  return (
    <AppLayout connectionStatus={connectionStatus} onRetryConnection={reconnectNow}>
      {/* Polite screen-reader region reserved for wickets/milestones only */}
      <div role="status" aria-live="polite" className="sr-only">
        {announcement}
      </div>

      {isLoading ? (
        <div className="space-y-4" role="status" aria-label="Loading live match centre">
          <div className="kb-card p-5">
            <Skeleton active paragraph={{ rows: 3 }} />
          </div>
          <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
            <div className="kb-card p-5">
              <Skeleton active paragraph={{ rows: 8 }} />
            </div>
            <div className="kb-card p-5">
              <Skeleton active paragraph={{ rows: 6 }} />
            </div>
          </div>
        </div>
      ) : loadError || !state.match ? (
        <ErrorState
          title="Unable to load match centre"
          message={loadError ?? 'Match data is currently unavailable.'}
          onRetry={() => void loadInitialMatch()}
        />
      ) : (
        <div className="space-y-4">
          <LiveScoreboard
            match={state.match}
            firstInningsSummary={state.firstInningsSummary}
            targetRuns={state.targetRuns}
            latestBall={latestBall}
            connectionStatus={connectionStatus}
            scoreTick={state.scoreTick}
            onRetryConnection={reconnectNow}
          />

          <RecentDeliveries balls={state.cycleBalls} />

          {/* Mobile accessible horizontal tab bar */}
          <div
            role="tablist"
            aria-label="Match centre sections"
            className="kb-scrollbar-none flex gap-1.5 overflow-x-auto rounded-xl border border-[var(--kb-border)] bg-[var(--kb-surface)] p-1.5 lg:hidden"
          >
            {MOBILE_TABS.map((tab) => {
              const Icon = tab.icon;
              const selected = mobileTab === tab.id;
              return (
                <button
                  key={tab.id}
                  id={`mobile-tab-${tab.id}`}
                  role="tab"
                  type="button"
                  aria-selected={selected}
                  aria-controls={`mobile-panel-${tab.id}`}
                  onClick={() => setMobileTab(tab.id)}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                    selected
                      ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40'
                      : 'text-[var(--kb-text-muted)] hover:bg-[var(--kb-elevated)] hover:text-[var(--kb-text)]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Mobile single-column active panel */}
          <div className="lg:hidden">
            {mobileTab === 'commentary' ? (
              <div id="mobile-panel-commentary" role="tabpanel" aria-labelledby="mobile-tab-commentary">
                <CommentaryFeed balls={state.cycleBalls} />
              </div>
            ) : null}
            {mobileTab === 'scorecard' ? (
              <div id="mobile-panel-scorecard" role="tabpanel" aria-labelledby="mobile-tab-scorecard">
                <ScorecardPanel match={state.match} cycleBalls={state.cycleBalls} />
              </div>
            ) : null}
            {mobileTab === 'predict' ? (
              <div
                id="mobile-panel-predict"
                role="tabpanel"
                aria-labelledby="mobile-tab-predict"
                className="space-y-4"
              >
                <PredictionPanel
                  matchId={state.match.id}
                  currentCycle={state.match.currentCycle}
                  predictionWindow={state.predictionWindow}
                  onRefreshWindow={() => void refreshPredictionWindow()}
                />
                <LeaderboardPanel
                  entries={state.leaderboard}
                  cycleNumber={state.leaderboardCycle ?? state.match.currentCycle}
                />
              </div>
            ) : null}
            {mobileTab === 'chat' ? (
              <div id="mobile-panel-chat" role="tabpanel" aria-labelledby="mobile-tab-chat">
                <FanChatPanel
                  matchId={state.match.id}
                  messages={chatMessages}
                  nextCursor={chatNextCursor}
                  isLoading={chatLoading}
                  onMergeMessages={mergeChat}
                />
              </div>
            ) : null}
            {mobileTab === 'ask' ? (
              <div id="mobile-panel-ask" role="tabpanel" aria-labelledby="mobile-tab-ask">
                <AskMatchPanel matchId={state.match.id} />
              </div>
            ) : null}
          </div>

          {/* Desktop 2-column rich dashboard layout */}
          <div className="hidden gap-4 lg:grid lg:grid-cols-[minmax(0,1.6fr)_minmax(340px,1fr)] lg:items-start">
            <div className="min-w-0 space-y-4">
              <div
                role="tablist"
                aria-label="Primary match views"
                className="inline-flex gap-1 rounded-xl border border-[var(--kb-border)] bg-[var(--kb-surface)] p-1"
              >
                {(
                  [
                    { id: 'commentary', label: 'Commentary', icon: BookOpen },
                    { id: 'scorecard', label: 'Scorecard', icon: ClipboardList },
                    { id: 'ask', label: 'Ask the Match', icon: Sparkles },
                  ] as const
                ).map((tab) => {
                  const Icon = tab.icon;
                  const selected = desktopTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      id={`desktop-tab-${tab.id}`}
                      role="tab"
                      type="button"
                      aria-selected={selected}
                      aria-controls={`desktop-panel-${tab.id}`}
                      onClick={() => setDesktopTab(tab.id)}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${
                        selected
                          ? 'bg-[var(--kb-elevated)] text-[var(--kb-text)] ring-1 ring-[var(--kb-border)]'
                          : 'text-[var(--kb-text-muted)] hover:text-[var(--kb-text)]'
                      }`}
                    >
                      <Icon className="h-4 w-4" aria-hidden="true" />
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              {desktopTab === 'commentary' ? (
                <div
                  id="desktop-panel-commentary"
                  role="tabpanel"
                  aria-labelledby="desktop-tab-commentary"
                >
                  <CommentaryFeed balls={state.cycleBalls} />
                </div>
              ) : null}
              {desktopTab === 'scorecard' ? (
                <div
                  id="desktop-panel-scorecard"
                  role="tabpanel"
                  aria-labelledby="desktop-tab-scorecard"
                >
                  <ScorecardPanel match={state.match} cycleBalls={state.cycleBalls} />
                </div>
              ) : null}
              {desktopTab === 'ask' ? (
                <div
                  id="desktop-panel-ask"
                  role="tabpanel"
                  aria-labelledby="desktop-tab-ask"
                >
                  <AskMatchPanel matchId={state.match.id} />
                </div>
              ) : null}
            </div>

            <aside aria-label="Predictions, leaderboard, and fan chat" className="space-y-4">
              <PredictionPanel
                matchId={state.match.id}
                currentCycle={state.match.currentCycle}
                predictionWindow={state.predictionWindow}
                onRefreshWindow={() => void refreshPredictionWindow()}
              />
              <LeaderboardPanel
                entries={state.leaderboard}
                cycleNumber={state.leaderboardCycle ?? state.match.currentCycle}
              />
              <FanChatPanel
                matchId={state.match.id}
                messages={chatMessages}
                nextCursor={chatNextCursor}
                isLoading={chatLoading}
                onMergeMessages={mergeChat}
              />
            </aside>
          </div>
        </div>
      )}
    </AppLayout>
  );
}
