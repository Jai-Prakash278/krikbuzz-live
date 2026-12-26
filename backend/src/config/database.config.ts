import { registerAs } from '@nestjs/config';

export interface DatabaseConfig {
  url: string;
  ssl: boolean;
  poolMax: number;
  connectionTimeoutMs: number;
  idleTimeoutMs: number;
}

export function resolveDatabaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  const isTest = env.NODE_ENV === 'test';
  const url = isTest
    ? (env.DATABASE_URL_TEST ?? env.DATABASE_URL)
    : env.DATABASE_URL;

  if (!url) {
    const key = isTest ? 'DATABASE_URL_TEST' : 'DATABASE_URL';
    throw new Error(`Missing required database connection string: ${key}`);
  }
  return url;
}

export function resolveDatabaseSsl(
  url: string,
  sslFlag: string | undefined = process.env.DATABASE_SSL,
): boolean {
  if (sslFlag !== undefined && sslFlag !== '') {
    return sslFlag.toLowerCase() === 'true' || sslFlag === '1';
  }
  // Automatically enable SSL for Neon or connection strings requesting SSL
  return url.includes('sslmode=require') || url.includes('.neon.tech');
}

export default registerAs('database', (): DatabaseConfig => {
  const url = resolveDatabaseUrl();
  const ssl = resolveDatabaseSsl(url);
  return {
    url,
    ssl,
    poolMax: Number(process.env.DB_POOL_MAX ?? 15),
    connectionTimeoutMs: Number(process.env.DB_CONNECTION_TIMEOUT_MS ?? 8000),
    idleTimeoutMs: Number(process.env.DB_IDLE_TIMEOUT_MS ?? 30000),
  };
});
