const rawStaleTimeout = Number(import.meta.env.VITE_WS_STALE_TIMEOUT_MS);
const wsStaleTimeoutMs =
  Number.isFinite(rawStaleTimeout) && rawStaleTimeout >= 3000
    ? Math.floor(rawStaleTimeout)
    : 10_000;

export const env = {
  apiBaseUrl: import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:3000/api',
  wsUrl: import.meta.env.VITE_WS_URL ?? 'ws://localhost:3000/ws',
  wsStaleTimeoutMs,
} as const;
