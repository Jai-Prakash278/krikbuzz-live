import { useEffect, useRef, useState } from 'react';
import { env } from '../services/env';
import {
  buildMatchWebSocketUrl,
  calculateReconnectDelayMs,
  defaultWebSocketFactory,
  type WebSocketFactory,
} from '../services/websocketClient';
import {
  type BallWsEvent,
  type ConnectionStatus,
  isBallWsEvent,
} from '../types/realtime';

export interface UseMatchSocketOptions {
  matchId: string | null;
  /** Initial sequence cursor from an authoritative REST snapshot (defaults to 0). */
  initialSince?: number;
  baseUrl?: string;
  enabled?: boolean;
  /**
   * Called for each valid, strictly increasing ball event.
   * Return `false` to reject advancing the replay cursor (e.g. if state update failed).
   */
  onBall?: (event: BallWsEvent) => boolean | void;
  onGap?: (expectedSeq: number, receivedSeq: number) => void;
  createSocket?: WebSocketFactory;
  randomFn?: () => number;
}

export interface UseMatchSocketResult {
  status: ConnectionStatus;
  lastSeq: number;
  hasGap: boolean;
  reconnectAttempt: number;
}

export function useMatchSocket({
  matchId,
  initialSince = 0,
  baseUrl = env.wsUrl,
  enabled = true,
  onBall,
  onGap,
  createSocket = defaultWebSocketFactory,
  randomFn,
}: UseMatchSocketOptions): UseMatchSocketResult {
  const [status, setStatus] = useState<ConnectionStatus>('disconnected');
  const [lastSeq, setLastSeq] = useState<number>(initialSince);
  const [hasGap, setHasGap] = useState<boolean>(false);
  const [reconnectAttempt, setReconnectAttempt] = useState<number>(0);

  const onBallRef = useRef(onBall);
  const onGapRef = useRef(onGap);
  const createSocketRef = useRef(createSocket);
  const randomFnRef = useRef(randomFn);

  onBallRef.current = onBall;
  onGapRef.current = onGap;
  createSocketRef.current = createSocket;
  randomFnRef.current = randomFn;

  // Monotonically incrementing generation token prevents stale socket callbacks from mutating state
  const generationRef = useRef(0);
  const lastAppliedSeqRef = useRef<number>(initialSince);

  useEffect(() => {
    const myGeneration = generationRef.current + 1;
    generationRef.current = myGeneration;

    if (!enabled || !matchId) {
      setStatus('disconnected');
      return;
    }

    // Reset cursor when subscribing to a matchId (do not persist independently of app state)
    const startSeq = Number.isSafeInteger(initialSince) && initialSince >= 0 ? initialSince : 0;
    lastAppliedSeqRef.current = startSeq;
    setLastSeq(startSeq);
    setHasGap(false);
    setReconnectAttempt(0);

    let disposed = false;
    let activeSocket: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;

    const isCurrent = () => !disposed && generationRef.current === myGeneration;

    const clearTimer = () => {
      if (reconnectTimer !== null) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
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

    const scheduleReconnect = () => {
      if (!isCurrent()) return;
      clearTimer();
      setStatus('reconnecting');
      const delayMs = calculateReconnectDelayMs(attempt, { randomFn: randomFnRef.current });
      attempt += 1;
      setReconnectAttempt(attempt);

      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        if (!isCurrent()) return;
        openConnection(true);
      }, delayMs);
    };

    const openConnection = (isReconnect: boolean) => {
      if (!isCurrent()) return;

      closeSocket(activeSocket);
      setStatus(isReconnect ? 'reconnecting' : 'connecting');

      const wsUrl = buildMatchWebSocketUrl(baseUrl, matchId, lastAppliedSeqRef.current);
      const socket = createSocketRef.current(wsUrl);
      activeSocket = socket;

      socket.onopen = () => {
        if (!isCurrent() || activeSocket !== socket) return;
        attempt = 0;
        setReconnectAttempt(0);
        setStatus('connected');
      };

      socket.onmessage = (messageEvent: MessageEvent<unknown>) => {
        if (!isCurrent() || activeSocket !== socket) return;
        if (typeof messageEvent.data !== 'string') return;

        let parsed: unknown;
        try {
          parsed = JSON.parse(messageEvent.data);
        } catch {
          return;
        }

        if (!isBallWsEvent(parsed)) {
          // Ignore malformed or future non-ball events without advancing ball seq cursor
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
          setHasGap(true);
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
        setHasGap(false);
      };

      socket.onerror = () => {
        if (!isCurrent() || activeSocket !== socket) return;
        // onclose always follows onerror for native WebSocket
      };

      socket.onclose = () => {
        if (!isCurrent() || activeSocket !== socket) return;
        activeSocket = null;
        scheduleReconnect();
      };
    };

    openConnection(false);

    return () => {
      disposed = true;
      clearTimer();
      closeSocket(activeSocket);
      activeSocket = null;
      setStatus('disconnected');
    };
  }, [matchId, initialSince, baseUrl, enabled]);

  return { status, lastSeq, hasGap, reconnectAttempt };
}
