import { registerAs } from '@nestjs/config';

export interface AppConfig {
  nodeEnv: string;
  port: number;
  corsOrigins: string[];
  throttleTtlMs: number;
  throttleLimit: number;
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

export default registerAs(
  'app',
  (): AppConfig => ({
    nodeEnv: process.env.NODE_ENV ?? 'development',
    port: Number(process.env.PORT ?? 3000),
    corsOrigins: parseCorsOrigins(process.env.CORS_ORIGINS),
    throttleTtlMs: Number(process.env.THROTTLE_TTL_MS ?? 60000),
    throttleLimit: Number(process.env.THROTTLE_LIMIT ?? 100),
  }),
);
