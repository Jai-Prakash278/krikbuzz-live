import { useCallback, useEffect, useRef, useState } from 'react';
import { env } from '../services/env';
import {
  buildMatchWebSocketUrl,
  calculateReconnectDelayMs,
  defaultWebSocketFactory,
  type WebSocketFactory,
} from '../services/websocketClient';
import {
  type BallWsEvent,
  type ChatWsEvent,
  type CommentaryWsEvent,
  type ConnectionStatus,
  type InningsSummaryWsEvent,
  isBallWsEvent,
  isChatWsEvent,
  isCommentaryWsEvent,
  isInningsSummaryWsEvent,
  isLeaderboardWsEvent,
  isPredictionWindowWsEvent,
  type LeaderboardWsEvent,
  type PredictionWindowWsEvent,
} from '../types/realtime';

export const DEFAULT_STALE_STREAM_TIMEOUT_MS = 10_000;

function getBrowserOnline(): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.onLine !== 'boolean') {
    return true;
  }
  return navigator.onLine;
}

export interface UseMatchSocketOptions {
  matchId: string | null;
  /** Initial sequence cursor from an authoritative REST snapshot (defaults to 0). */
  initialSince?: number;
  baseUrl?: string;
  enabled?: boolean;
  /** When false (e.g. COMPLETED match), silent ball streams do not transition to stale. */
  isMatchLive?: boolean;
  /** Threshold of silence (ms) without a valid ball event before marking an open stream stale. */
  staleTimeoutMs?: number;
  /**
   * When true, a reconnect stays in `reconnecting` until synchronization is confirmed
   * via `syncWithServerSeq` or a valid contiguous ball catches up.
   */
  deferLiveUntilSynced?: boolean;
  /**
   * Called for each valid, strictly increasing ball event.
   * Return `false` to reject advancing the replay cursor (e.g. if state update failed).
   */
  onBall?: (event: BallWsEvent) => boolean | void;
  onLeaderboard?: (event: LeaderboardWsEvent) => void;
  onPredictionWindow?: (event: PredictionWindowWsEvent) => void;
  onChat?: (event: ChatWsEvent) => void;
  onCommentary?: (event: CommentaryWsEvent) => void;
  onInningsSummary?: (event: InningsSummaryWsEvent) => void;
  /**
   * Fired after a reconnect succeeds so callers can refetch authoritative
   * non-ball REST state (summary, leaderboard, prediction window).
   */
  onReconnect?: () => void;
  /**
   * Fired when a reconnect or gap recovery finishes catching up to the
   * latest known server sequence.
   */
  onSynced?: () => void;
  onGap?: (expectedSeq: number, receivedSeq: number) => void;
  createSocket?: WebSocketFactory;
  randomFn?: () => number;
}

export interface UseMatchSocketResult {
  status: ConnectionStatus;
  lastSeq: number;
  hasGap: boolean;
  reconnectAttempt: number;
  reconnectNow: () => void;
  /** Notify the hook of the authoritative REST `latestSeq` after reconnect. */
  syncWithServerSeq: (serverLatestSeq: number) => void;
}

export function useMatchSocket({
  matchId,
  initialSince = 0,
  baseUrl = env.wsUrl,
  enabled = true,
  isMatchLive = true,
  staleTimeoutMs = env.wsStaleTimeoutMs,
  deferLiveUntilSynced = false,
  onBall,
  onLeaderboard,
  onPredictionWindow,
  onChat,
  onCommentary,
  onInningsSummary,
  onReconnect,
  onSynced,
  onGap,
  createSocket = defaultWebSocketFactory,
  randomFn,
}: UseMatchSocketOptions): UseMatchSocketResult {
  const [status, setStatus] = useState<ConnectionStatus>(() =>
    getBrowserOnline() ? 'disconnected' : 'offline',
  );
  const [lastSeq, setLastSeq] = useState<number>(initialSince);
  const [hasGap, setHasGap] = useState<boolean>(false);
  const [reconnectAttempt, setReconnectAttempt] = useState<number>(0);
  const [manualReconnectTick, setManualReconnectTick] = useState<number>(0);

  const onBallRef = useRef(onBall);
  const onLeaderboardRef = useRef(onLeaderboard);
  const onPredictionWindowRef = useRef(onPredictionWindow);
  const onChatRef = useRef(onChat);
  const onCommentaryRef = useRef(onCommentary);
  const onInningsSummaryRef = useRef(onInningsSummary);
  const onReconnectRef = useRef(onReconnect);
  const onSyncedRef = useRef(onSynced);
  const onGapRef = useRef(onGap);
  const createSocketRef = useRef(createSocket);
  const randomFnRef = useRef(randomFn);
  const isMatchLiveRef = useRef(isMatchLive);
  const staleTimeoutMsRef = useRef(staleTimeoutMs);
  const deferLiveUntilSyncedRef = useRef(deferLiveUntilSynced);

  onBallRef.current = onBall;
  onLeaderboardRef.current = onLeaderboard;
  onPredictionWindowRef.current = onPredictionWindow;
  onChatRef.current = onChat;
  onCommentaryRef.current = onCommentary;
  onInningsSummaryRef.current = onInningsSummary;
  onReconnectRef.current = onReconnect;
  onSyncedRef.current = onSynced;
  onGapRef.current = onGap;
  createSocketRef.current = createSocket;
  randomFnRef.current = randomFn;
  isMatchLiveRef.current = isMatchLive;
  staleTimeoutMsRef.current =
    Number.isFinite(staleTimeoutMs) && staleTimeoutMs > 0
      ? staleTimeoutMs
      : DEFAULT_STALE_STREAM_TIMEOUT_MS;
  deferLiveUntilSyncedRef.current = deferLiveUntilSynced;

  // Monotonically incrementing generation token prevents stale socket callbacks from mutating state
  const generationRef = useRef(0);
  const lastAppliedSeqRef = useRef<number>(initialSince);
  const prevInitKeyRef = useRef<string>('');
  const lastManualTickRef = useRef<number>(0);
  const syncHandlerRef = useRef<(serverLatestSeq: number) => void>(() => {});
  const matchLiveChangedRef = useRef<(live: boolean) => void>(() => {});

  useEffect(() => {
    matchLiveChangedRef.current(isMatchLive);
  }, [isMatchLive]);

  useEffect(() => {
    const myGeneration = generationRef.current + 1;
    generationRef.current = myGeneration;

    const isForcedManual = manualReconnectTick > lastManualTickRef.current;
    lastManualTickRef.current = manualReconnectTick;

    if (!enabled || !matchId) {
      syncHandlerRef.current = () => {};
      matchLiveChangedRef.current = () => {};
      setStatus(getBrowserOnline() ? 'disconnected' : 'offline');
      return;
    }

    const initKey = `${matchId}:${initialSince}:${baseUrl}`;
    if (prevInitKeyRef.current !== initKey) {
      const startSeq = Number.isSafeInteger(initialSince) && initialSince >= 0 ? initialSince : 0;
      prevInitKeyRef.current = initKey;
      lastAppliedSeqRef.current = startSeq;
      setLastSeq(startSeq);
    }
    setHasGap(false);
    setReconnectAttempt(0);

    let disposed = false;
    let activeSocket: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let staleTimer: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;
    let currentStatus: ConnectionStatus = 'disconnected';
    let isBrowserOffline = !getBrowserOnline();
    let awaitingSync = false;
    let syncTargetSeq: number | null = null;
    let gapTargetSeq: number | null = null;

    const isCurrent = () => !disposed && generationRef.current === myGeneration;

    const setConnectionStatus = (next: ConnectionStatus) => {
      currentStatus = next;
      setStatus(next);
    };

    const clearReconnectTimer = () => {
      if (reconnectTimer !== null) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
    };

    const clearStaleTimer = () => {
      if (staleTimer !== null) {
        clearTimeout(staleTimer);
        staleTimer = null;
      }
    };

    const closeSocket = (sock: WebSocket | null) => {
      if (!sock) return;
      sock.onopen = null;
      sock.onmessage = null;
      sock.onerror = null;
      sock.onclose = null;
      if (sock.readyState === WebSocket.OPEN || sock.readyState === WebSocket.CONNECTING) {
        sock.close();
      }
    };

    const startStaleTimer = () => {
      clearStaleTimer();
      if (
        !isCurrent() ||
        isBrowserOffline ||
        !isMatchLiveRef.current ||
        awaitingSync ||
        gapTargetSeq !== null
      ) {
        return;
      }
      if (currentStatus !== 'connected' && currentStatus !== 'stale') {
        return;
      }
      staleTimer = setTimeout(() => {
        staleTimer = null;
        if (
          !isCurrent() ||
          isBrowserOffline ||
          !isMatchLiveRef.current ||
          awaitingSync ||
          gapTargetSeq !== null
        ) {
          return;
        }
        if (currentStatus === 'connected') {
          setConnectionStatus('stale');
        }
      }, staleTimeoutMsRef.current);
    };

    const markSynchronized = (fireSyncedCallback: boolean) => {
      awaitingSync = false;
      syncTargetSeq = null;
      gapTargetSeq = null;
      setHasGap(false);
      setConnectionStatus('connected');
      startStaleTimer();
      if (fireSyncedCallback) {
        onSyncedRef.current?.();
      }
    };

    const scheduleReconnect = () => {
      if (!isCurrent()) return;
      clearStaleTimer();
      if (isBrowserOffline) {
        clearReconnectTimer();
        setConnectionStatus('offline');
        return;
      }
      clearReconnectTimer();
      setConnectionStatus('reconnecting');
      const delayMs = calculateReconnectDelayMs(attempt, { randomFn: randomFnRef.current });
      attempt += 1;
      setReconnectAttempt(attempt);

      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        if (!isCurrent() || isBrowserOffline) return;
        openConnection(true);
      }, delayMs);
    };

    const openConnection = (isReconnect: boolean) => {
      if (!isCurrent()) return;

      // Prevent duplicate sockets if an existing connection is already active
      if (
        activeSocket &&
        (activeSocket.readyState === WebSocket.OPEN ||
          activeSocket.readyState === WebSocket.CONNECTING)
      ) {
        return;
      }

      clearReconnectTimer();
      clearStaleTimer();
      closeSocket(activeSocket);
      activeSocket = null;
      setConnectionStatus(isReconnect ? 'reconnecting' : 'connecting');

      const wsUrl = buildMatchWebSocketUrl(baseUrl, matchId, lastAppliedSeqRef.current);
      const socket = createSocketRef.current(wsUrl);
      activeSocket = socket;

      socket.onopen = () => {
        if (!isCurrent() || activeSocket !== socket) return;
        if (isBrowserOffline) {
          closeSocket(socket);
          activeSocket = null;
          setConnectionStatus('offline');
          return;
        }

        attempt = 0;
        setReconnectAttempt(0);

        const mustWaitForSync =
          gapTargetSeq !== null ||
          (isReconnect && deferLiveUntilSyncedRef.current);

        if (mustWaitForSync) {
          awaitingSync = true;
          setConnectionStatus('reconnecting');
        } else {
          awaitingSync = false;
          setConnectionStatus('connected');
          startStaleTimer();
        }

        if (isReconnect) {
          onReconnectRef.current?.();
        }
      };

      socket.onmessage = (messageEvent: MessageEvent<unknown>) => {
        if (!isCurrent() || activeSocket !== socket) return;
        if (isBrowserOffline) return;
        if (typeof messageEvent.data !== 'string') return;

        let parsed: unknown;
        try {
          parsed = JSON.parse(messageEvent.data);
        } catch {
          return;
        }

        // Non-ball events must NEVER advance lastAppliedSeqRef or reset stale ball timer
        if (isLeaderboardWsEvent(parsed)) {
          if (parsed.matchId === matchId) {
            onLeaderboardRef.current?.(parsed);
          }
          return;
        }

        if (isPredictionWindowWsEvent(parsed)) {
          if (parsed.matchId === matchId) {
            onPredictionWindowRef.current?.(parsed);
          }
          return;
        }

        if (isChatWsEvent(parsed)) {
          if (parsed.matchId === matchId) {
            onChatRef.current?.(parsed);
          }
          return;
        }

        if (isCommentaryWsEvent(parsed)) {
          if (parsed.matchId === matchId) {
            onCommentaryRef.current?.(parsed);
          }
          return;
        }

        if (isInningsSummaryWsEvent(parsed)) {
          if (parsed.matchId === matchId) {
            onInningsSummaryRef.current?.(parsed);
          }
          return;
        }

        if (!isBallWsEvent(parsed)) {
          return;
        }

        if (parsed.matchId !== matchId) {
          return;
        }

        const currentSeq = lastAppliedSeqRef.current;

        // Ignore duplicate deliveries
        if (parsed.seq <= currentSeq) {
          return;
        }

        // Detect sequence gap (do not advance cursor past the missing delivery)
        if (parsed.seq > currentSeq + 1) {
          gapTargetSeq = Math.max(gapTargetSeq ?? 0, parsed.seq);
          awaitingSync = true;
          setHasGap(true);
          clearStaleTimer();
          onGapRef.current?.(currentSeq + 1, parsed.seq);
          closeSocket(socket);
          activeSocket = null;
          scheduleReconnect();
          return;
        }

        // Only advance cursor after caller successfully accepts the delivery
        const accepted = onBallRef.current?.(parsed);
        if (accepted === false) {
          return;
        }

        lastAppliedSeqRef.current = parsed.seq;
        setLastSeq(parsed.seq);

        const gapCleared = gapTargetSeq === null || parsed.seq >= gapTargetSeq;
        const syncTargetMet = syncTargetSeq === null || parsed.seq >= syncTargetSeq;

        if (gapCleared && syncTargetMet) {
          const wasRecovering =
            awaitingSync || gapTargetSeq !== null || currentStatus === 'reconnecting';
          markSynchronized(wasRecovering);
        } else {
          setConnectionStatus('reconnecting');
        }
      };

      socket.onerror = () => {
        if (!isCurrent() || activeSocket !== socket) return;
      };

      socket.onclose = () => {
        if (!isCurrent() || activeSocket !== socket) return;
        activeSocket = null;
        clearStaleTimer();
        if (isBrowserOffline || !getBrowserOnline()) {
          isBrowserOffline = true;
          setConnectionStatus('offline');
          return;
        }
        scheduleReconnect();
      };
    };

    const handleOffline = () => {
      if (!isCurrent()) return;
      isBrowserOffline = true;
      clearReconnectTimer();
      clearStaleTimer();
      if (activeSocket) {
        closeSocket(activeSocket);
        activeSocket = null;
      }
      awaitingSync = false;
      setConnectionStatus('offline');
    };

    const handleOnline = () => {
      if (!isCurrent()) return;
      const wasOffline = isBrowserOffline;
      isBrowserOffline = false;
      if (
        activeSocket &&
        (activeSocket.readyState === WebSocket.OPEN ||
          activeSocket.readyState === WebSocket.CONNECTING)
      ) {
        return;
      }
      if (wasOffline || currentStatus === 'offline' || currentStatus === 'disconnected' || activeSocket === null) {
        clearReconnectTimer();
        attempt = 0;
        setReconnectAttempt(0);
        openConnection(true);
      }
    };

    syncHandlerRef.current = (serverLatestSeq: number) => {
      if (!isCurrent() || isBrowserOffline) return;
      const safeTarget =
        Number.isSafeInteger(serverLatestSeq) && serverLatestSeq >= 0
          ? serverLatestSeq
          : 0;

      if (lastAppliedSeqRef.current >= safeTarget && gapTargetSeq === null) {
        const wasRecovering = awaitingSync || currentStatus === 'reconnecting';
        markSynchronized(wasRecovering);
        return;
      }

      syncTargetSeq = Math.max(syncTargetSeq ?? 0, safeTarget);
      awaitingSync = true;
      clearStaleTimer();
      if (activeSocket && activeSocket.readyState === WebSocket.OPEN) {
        setConnectionStatus('reconnecting');
      }
    };

    matchLiveChangedRef.current = (live: boolean) => {
      if (!isCurrent()) return;
      if (!live) {
        clearStaleTimer();
        if (currentStatus === 'stale') {
          setConnectionStatus('connected');
        }
        return;
      }
      if (
        !isBrowserOffline &&
        activeSocket?.readyState === WebSocket.OPEN &&
        currentStatus === 'connected' &&
        !awaitingSync &&
        gapTargetSeq === null
      ) {
        startStaleTimer();
      }
    };

    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);

    if (isBrowserOffline && !isForcedManual) {
      setConnectionStatus('offline');
    } else {
      // Allow explicit user Retry even if navigator.onLine reports false (browser hint only)
      if (isForcedManual) {
        isBrowserOffline = false;
      }
      openConnection(isForcedManual);
    }

    return () => {
      disposed = true;
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
      syncHandlerRef.current = () => {};
      matchLiveChangedRef.current = () => {};
      clearReconnectTimer();
      clearStaleTimer();
      closeSocket(activeSocket);
      activeSocket = null;
      setStatus(getBrowserOnline() ? 'disconnected' : 'offline');
    };
  }, [matchId, initialSince, baseUrl, enabled, manualReconnectTick]);

  const reconnectNow = useCallback(() => {
    setManualReconnectTick((t) => t + 1);
  }, []);

  const syncWithServerSeq = useCallback((serverLatestSeq: number) => {
    syncHandlerRef.current(serverLatestSeq);
  }, []);

  return { status, lastSeq, hasGap, reconnectAttempt, reconnectNow, syncWithServerSeq };
}