import { registerAs } from '@nestjs/config';

export interface AppConfig {
  nodeEnv: string;
  port: number;
  corsOrigins: string[];
  throttleTtlMs: number;
  throttleLimit: number;
  trustProxy: boolean | number;
  perfLogEnabled: boolean;
  perfSlowThresholdMs: number;
  perfSampleEvery: number;
}

export function parseCorsOrigins(raw: string | undefined): string[] {
  if (!raw) {
    return ['http://localhost:5173'];
  }
  return raw
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);
}

export function parseTrustProxy(raw: string | undefined): boolean | number {
  if (!raw || raw.trim() === '' || raw.toLowerCase() === 'false' || raw === '0') {
    return false;
  }
  if (raw.toLowerCase() === 'true') {
    return 1;
  }
  const parsed = Number(raw);
  if (Number.isInteger(parsed) && parsed > 0) {
    return parsed;
  }
  return false;
}

function parseOptionalBool(raw: string | undefined, defaultValue: boolean): boolean {
  if (raw === undefined || raw.trim() === '') return defaultValue;
  return raw.toLowerCase() === 'true' || raw === '1';
}

export default registerAs(
  'app',
  (): AppConfig => {
    const nodeEnv = process.env.NODE_ENV ?? 'development';
    return {
      nodeEnv,
      port: Number(process.env.PORT ?? 3000),
      corsOrigins: parseCorsOrigins(process.env.CORS_ORIGINS),
      throttleTtlMs: Number(process.env.THROTTLE_TTL_MS ?? 60000),
      throttleLimit: Number(process.env.THROTTLE_LIMIT ?? 100),
      trustProxy: parseTrustProxy(process.env.TRUST_PROXY),
      perfLogEnabled: parseOptionalBool(process.env.PERF_LOG_ENABLED, nodeEnv !== 'test'),
      perfSlowThresholdMs: Number(process.env.PERF_SLOW_THRESHOLD_MS ?? 250),
      perfSampleEvery: Number(process.env.PERF_SAMPLE_EVERY ?? 25),
    };
  },
);
