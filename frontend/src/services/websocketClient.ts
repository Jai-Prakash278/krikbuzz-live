import { env } from './env';

export interface ReconnectBackoffOptions {
  baseDelayMs?: number;
  maxDelayMs?: number;
  jitterRatio?: number;
  randomFn?: () => number;
}

export function buildMatchWebSocketUrl(
  baseUrl: string = env.wsUrl,
  matchId: string,
  since: number = 0,
): string {
  const safeSince = Number.isSafeInteger(since) && since >= 0 ? since : 0;
  const url = new URL(baseUrl);
  const params = new URLSearchParams();
  params.set('matchId', matchId);
  params.set('since', String(safeSince));
  url.search = params.toString();
  return url.toString();
}

export function calculateReconnectDelayMs(
  attempt: number,
  options: ReconnectBackoffOptions = {},
): number {
  const baseDelayMs = options.baseDelayMs ?? 1000;
  const maxDelayMs = options.maxDelayMs ?? 30_000;
  const jitterRatio = options.jitterRatio ?? 0.2;
  const randomFn = options.randomFn ?? Math.random;

  const safeAttempt = Math.max(0, Math.floor(attempt));
  const exponential = Math.min(baseDelayMs * Math.pow(2, safeAttempt), maxDelayMs);
  const jitterWindow = exponential * jitterRatio;
  const jitter = (randomFn() * 2 - 1) * jitterWindow;

  return Math.max(100, Math.round(Math.min(exponential + jitter, maxDelayMs)));
}

export type WebSocketFactory = (url: string) => WebSocket;

export const defaultWebSocketFactory: WebSocketFactory = (url: string) => new WebSocket(url);
