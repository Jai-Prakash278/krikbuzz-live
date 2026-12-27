import { useQueryClient } from '@tanstack/react-query';
import { Button, Result, Skeleton } from 'antd';
import {
  BarChart3,
  BookOpen,
  ClipboardList,
  MessageSquare,
  Sparkles,
  Trophy,
} from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useReducer, useRef, useState } from 'react';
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
import { useMediaQuery } from '../hooks/useMediaQuery';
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
import type { InningsSummaryWsEvent } from '../types/realtime';

const AnalyticsPanel = lazy(() => import('../features/analytics/AnalyticsPanel'));

type MatchTab = 'commentary' | 'scorecard' | 'predict' | 'chat' | 'ask' | 'analytics';

const MOBILE_TABS: Array<{ id: MatchTab; label: string; icon: typeof BookOpen }> = [
  { id: 'commentary', label: 'Commentary', icon: BookOpen },
  { id: 'scorecard', label: 'Scorecard', icon: ClipboardList },
  { id: 'predict', label: 'Predict', icon: Trophy },
  { id: 'chat', label: 'Chat', icon: MessageSquare },
  { id: 'ask', label: 'Ask AI', icon: Sparkles },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
];

const DESKTOP_TABS: Array<{ id: MatchTab; label: string; icon: typeof BookOpen }> = [
  { id: 'commentary', label: 'Commentary', icon: BookOpen },
  { id: 'scorecard', label: 'Scorecard', icon: ClipboardList },
  { id: 'ask', label: 'Ask the Match', icon: Sparkles },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
];

export function MatchCentrePage() {
  const { id } = useParams<{ id: string }>();
  const matchId = id?.trim() || 'demo';
  const queryClient = useQueryClient();
  const isDesktop = useMediaQuery('(min-width: 1024px)', true);

  const [state, dispatch] = useReducer(liveMatchReducer, initialLiveMatchState);
  const [isLoading, setIsLoading] = useState(true);
  const [isNotFound, setIsNotFound] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [socketInitialSince, setSocketInitialSince] = useState<number | null>(null);

  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatNextCursor, setChatNextCursor] = useState<string | null>(null);
  const [chatLoading, setChatLoading] = useState(true);

  // Single unified activeTab state: on desktop, predict/chat live in the sidebar so fallback to commentary
  const [activeTab, setActiveTab] = useState<MatchTab>('commentary');
  const [announcement, setAnnouncement] = useState<string>('');
  const [postSyncTick, setPostSyncTick] = useState<number>(0);
  const [analyticsReconnectTick, setAnalyticsReconnectTick] = useState<number>(0);
  const [latestSummaryEvent, setLatestSummaryEvent] =
    useState<InningsSummaryWsEvent | null>(null);

  const cycleBallsRef = useRef(state.cycleBalls);
  cycleBallsRef.current = state.cycleBalls;
  const matchRef = useRef(state.match);
  matchRef.current = state.match;
  const lastSeqRef = useRef(state.lastSeq);
  lastSeqRef.current = state.lastSeq;
  const activeMatchIdRef = useRef(matchId);
  activeMatchIdRef.current = matchId;
  const lastDesyncRecoveryMsRef = useRef<number>(0);
  const reconnectNowRef = useRef<() => void>(() => {});
  const syncWithServerSeqRef = useRef<(serverLatestSeq: number) => void>(() => {});
  const needsPostSyncRefreshRef = useRef<boolean>(false);

  const requestDesyncRecovery = useCallback(() => {
    const now = Date.now();
    if (now - lastDesyncRecoveryMsRef.current > 5000) {
      lastDesyncRecoveryMsRef.current = now;
      reconnectNowRef.current();
    }
  }, []);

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
      // Fetch summary first so we load only the active cycle (avoids growing multi-cycle payload)
      const [matchSummary, winRes, lbRes, chatRes] = await Promise.all([
        fetchMatchById(matchId),
        fetchPredictionWindow(matchId).catch(() => null),
        fetchLeaderboard(matchId).catch(() => null),
        fetchChatHistory(matchId, { limit: 50 }).catch(() => null),
      ]);

      if (activeMatchIdRef.current !== matchId) return;

      const ballsRes = await fetchMatchBallsSince(matchId, 0, matchSummary.currentCycle);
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
        if (activeMatchIdRef.current !== matchId) return;
        if (summary.latestSeq > lastSeqRef.current) {
          needsPostSyncRefreshRef.current = true;
        } else {
          dispatch({ type: 'REFRESH_SUMMARY', match: summary });
        }
        syncWithServerSeqRef.current(summary.latestSeq);
      })
      .catch(() => {});
    void queryClient.invalidateQueries({ queryKey: ['myPredictions', matchId] });
    setAnalyticsReconnectTick((t) => t + 1);
  }, [
    matchId,
    mergeChat,
    queryClient,
    recoverCommentary,
    refreshLeaderboard,
    refreshPredictionWindow,
  ]);

  const handleSynced = useCallback(() => {
    if (!needsPostSyncRefreshRef.current) return;
    needsPostSyncRefreshRef.current = false;
    setPostSyncTick((t) => t + 1);
  }, []);

  useEffect(() => {
    if (postSyncTick === 0) return;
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
    void queryClient.invalidateQueries({ queryKey: ['myPredictions', matchId] });
    setAnalyticsReconnectTick((t) => t + 1);
  }, [
    postSyncTick,
    matchId,
    mergeChat,
    queryClient,
    recoverCommentary,
    refreshLeaderboard,
    refreshPredictionWindow,
  ]);

  const {
    status: connectionStatus,
    hasGap,
    reconnectNow,
    syncWithServerSeq,
  } = useMatchSocket({
    matchId: socketInitialSince !== null ? matchId : null,
    initialSince: socketInitialSince ?? 0,
    enabled: socketInitialSince !== null,
    isMatchLive: state.match?.status === 'LIVE',
    deferLiveUntilSynced: true,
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
      if (event.seq > lastSeqRef.current) {
        // AI commentary arrived for a ball not yet applied to the scoreboard — recover via replay
        requestDesyncRecovery();
      }
    },
    onPredictionWindow: (event) => {
      const current = matchRef.current;
      const isAheadOfScoreboard =
        current !== null &&
        (event.cycleNumber > current.currentCycle ||
          (event.cycleNumber === current.currentCycle &&
            event.innings !== null &&
            event.innings > current.currentInningsNumber));

      if (isAheadOfScoreboard) {
        requestDesyncRecovery();
        return;
      }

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
    onInningsSummary: (event) => {
      setLatestSummaryEvent(event);
    },
    onReconnect: handleReconnect,
    onSynced: handleSynced,
  });
  reconnectNowRef.current = reconnectNow;
  syncWithServerSeqRef.current = syncWithServerSeq;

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

  const effectivePrimaryTab: MatchTab =
    isDesktop && (activeTab === 'predict' || activeTab === 'chat')
      ? 'commentary'
      : activeTab;
  const tabList = isDesktop ? DESKTOP_TABS : MOBILE_TABS;

  const isOffline = connectionStatus === 'offline';

  return (
    <AppLayout
      connectionStatus={connectionStatus}
      hasGap={hasGap}
      onRetryConnection={reconnectNow}
    >
      {/* Polite screen-reader region reserved for wickets/milestones only */}
      <div role="status" aria-live="polite" className="sr-only">
        {announcement}
      </div>

      {isLoading ? (
        <div className="space-y-4" role="status" aria-label="Loading live match centre">
          <div className="kb-card p-5">
            <Skeleton active paragraph={{ rows: 3 }} />
          </div>
          <div className="grid gap-4 lg:grid-cols-[1.52fr_1fr]">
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
            cycleBalls={state.cycleBalls}
            connectionStatus={connectionStatus}
            hasGap={hasGap}
            scoreTick={state.scoreTick}
            onRetryConnection={reconnectNow}
          />

          <RecentDeliveries balls={state.cycleBalls} />

          {/* Single mounted instance of every feature panel (no duplicate DOM/queries/effects) */}
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1.52fr)_minmax(340px,1fr)] lg:items-start">
            <div className="min-w-0 space-y-4">
              <div
                role="tablist"
                aria-label="Match centre sections"
                onKeyDown={(e) => {
                  const idx = tabList.findIndex((t) => t.id === effectivePrimaryTab);
                  if (idx === -1) return;
                  let nextIdx: number | null = null;
                  if (e.key === 'ArrowRight') nextIdx = (idx + 1) % tabList.length;
                  else if (e.key === 'ArrowLeft')
                    nextIdx = (idx - 1 + tabList.length) % tabList.length;
                  else if (e.key === 'Home') nextIdx = 0;
                  else if (e.key === 'End') nextIdx = tabList.length - 1;
                  if (nextIdx !== null) {
                    e.preventDefault();
                    const nextTab = tabList[nextIdx];
                    setActiveTab(nextTab.id);
                    const btn = document.getElementById(`match-tab-${nextTab.id}`);
                    btn?.focus();
                    if (typeof btn?.scrollIntoView === 'function') {
                      btn.scrollIntoView({ block: 'nearest', inline: 'nearest' });
                    }
                  }
                }}
                className="kb-scrollbar-none flex gap-1.5 overflow-x-auto rounded-xl border border-kb-border bg-kb-surface p-1.5 lg:inline-flex lg:gap-1 lg:p-1"
              >
                {tabList.map((tab) => {
                  const Icon = tab.icon;
                  const selected = effectivePrimaryTab === tab.id;
                  const isAiTab = tab.id === 'ask';
                  return (
                    <button
                      key={tab.id}
                      id={`match-tab-${tab.id}`}
                      role="tab"
                      type="button"
                      tabIndex={selected ? 0 : -1}
                      aria-selected={selected}
                      aria-controls={`match-panel-${tab.id}`}
                      onClick={(e) => {
                        setActiveTab(tab.id);
                        if (typeof e.currentTarget.scrollIntoView === 'function') {
                          e.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' });
                        }
                      }}
                      className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors lg:px-4 lg:text-sm ${
                        selected
                          ? isAiTab
                            ? 'bg-violet-500/20 text-violet-200 ring-1 ring-violet-400/45'
                            : 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40 lg:bg-kb-elevated lg:text-kb-text lg:ring-kb-border'
                          : 'text-kb-text-muted hover:bg-kb-elevated hover:text-kb-text'
                      }`}
                    >
                      <Icon
                        className={`h-3.5 w-3.5 lg:h-4 lg:w-4 ${isAiTab ? 'text-kb-ai' : ''}`}
                        aria-hidden="true"
                      />
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              {effectivePrimaryTab === 'commentary' ? (
                <div
                  id="match-panel-commentary"
                  role="tabpanel"
                  aria-labelledby="match-tab-commentary"
                >
                  <CommentaryFeed balls={state.cycleBalls} />
                </div>
              ) : null}

              {effectivePrimaryTab === 'scorecard' ? (
                <div
                  id="match-panel-scorecard"
                  role="tabpanel"
                  aria-labelledby="match-tab-scorecard"
                >
                  <ScorecardPanel match={state.match} cycleBalls={state.cycleBalls} />
                </div>
              ) : null}

              {effectivePrimaryTab === 'ask' ? (
                <div id="match-panel-ask" role="tabpanel" aria-labelledby="match-tab-ask">
                  <AskMatchPanel matchId={state.match.id} isOffline={isOffline} />
                </div>
              ) : null}

              {effectivePrimaryTab === 'analytics' ? (
                <div
                  id="match-panel-analytics"
                  role="tabpanel"
                  aria-labelledby="match-tab-analytics"
                >
                  <Suspense
                    fallback={
                      <div className="kb-card p-5" role="status" aria-label="Loading analytics">
                        <Skeleton active paragraph={{ rows: 6 }} />
                      </div>
                    }
                  >
                    <AnalyticsPanel
                      match={state.match}
                      latestBall={latestBall}
                      connectionStatus={connectionStatus}
                      isOffline={isOffline}
                      reconnectTick={analyticsReconnectTick}
                      latestSummaryEvent={latestSummaryEvent}
                    />
                  </Suspense>
                </div>
              ) : null}

              {!isDesktop && effectivePrimaryTab === 'predict' ? (
                <div
                  id="match-panel-predict"
                  role="tabpanel"
                  aria-labelledby="match-tab-predict"
                  className="space-y-4"
                >
                  <PredictionPanel
                    matchId={state.match.id}
                    currentCycle={state.match.currentCycle}
                    predictionWindow={state.predictionWindow}
                    isOffline={isOffline}
                    onRefreshWindow={() => void refreshPredictionWindow()}
                  />
                  <LeaderboardPanel
                    entries={state.leaderboard}
                    cycleNumber={state.leaderboardCycle ?? state.match.currentCycle}
                  />
                </div>
              ) : null}

              {!isDesktop && effectivePrimaryTab === 'chat' ? (
                <div id="match-panel-chat" role="tabpanel" aria-labelledby="match-tab-chat">
                  <FanChatPanel
                    matchId={state.match.id}
                    messages={chatMessages}
                    nextCursor={chatNextCursor}
                    isLoading={chatLoading}
                    isOffline={isOffline}
                    onMergeMessages={mergeChat}
                  />
                </div>
              ) : null}
            </div>

            {isDesktop ? (
              <aside aria-label="Predictions, leaderboard, and fan chat" className="space-y-4">
                <PredictionPanel
                  matchId={state.match.id}
                  currentCycle={state.match.currentCycle}
                  predictionWindow={state.predictionWindow}
                  isOffline={isOffline}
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
                  isOffline={isOffline}
                  onMergeMessages={mergeChat}
                />
              </aside>
            ) : null}
          </div>
        </div>
      )}
    </AppLayout>
  );
}
