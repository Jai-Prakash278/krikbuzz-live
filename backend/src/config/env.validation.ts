import { plainToInstance, Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
  validateSync,
} from 'class-validator';

export enum NodeEnvironment {
  Development = 'development',
  Production = 'production',
  Test = 'test',
}

export const MIN_JWT_SECRET_BYTES = 32;

export class EnvironmentVariables {
  @IsEnum(NodeEnvironment)
  NODE_ENV: NodeEnvironment = NodeEnvironment.Development;

  @Transform(({ value }: { value: unknown }) =>
    value === undefined || value === '' ? 3000 : Number(value),
  )
  @IsInt()
  @Min(1)
  @Max(65535)
  PORT: number = 3000;

  @IsOptional()
  @IsString()
  @Matches(/^postgres(ql)?:\/\/.+/, {
    message: 'DATABASE_URL must be a valid PostgreSQL connection string',
  })
  DATABASE_URL?: string;

  @IsOptional()
  @IsString()
  @Matches(/^postgres(ql)?:\/\/.+/, {
    message: 'DATABASE_URL_TEST must be a valid PostgreSQL connection string',
  })
  DATABASE_URL_TEST?: string;

  @Transform(({ value }: { value: unknown }) => {
    if (typeof value === 'boolean') return value;
    if (typeof value === 'string') {
      return value.toLowerCase() === 'true' || value === '1';
    }
    return false;
  })
  @IsBoolean()
  DATABASE_SSL: boolean = false;

  @IsString()
  @IsNotEmpty()
  CORS_ORIGINS: string = 'http://localhost:5173';

  @Transform(({ value }: { value: unknown }) =>
    value === undefined || value === '' ? 60000 : Number(value),
  )
  @IsInt()
  @Min(1000)
  THROTTLE_TTL_MS: number = 60000;

  @Transform(({ value }: { value: unknown }) =>
    value === undefined || value === '' ? 100 : Number(value),
  )
  @IsInt()
  @Min(1)
  THROTTLE_LIMIT: number = 100;

  // Number of trusted reverse-proxy hops (e.g., 1 on Render). Leave false/0 locally.
  @IsOptional()
  @IsString()
  TRUST_PROXY?: string;

  // Required in Phase P2: JWT Authentication
  @IsString({ message: 'JWT_SECRET is required and must be a string' })
  @IsNotEmpty({ message: 'JWT_SECRET is required' })
  JWT_SECRET!: string;

  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' && value !== '' ? value : '1d',
  )
  @IsString()
  @Matches(/^\d+(s|m|h|d)?$/, {
    message: 'JWT_EXPIRES_IN must be a positive duration like 15m, 1h, or 1d',
  })
  JWT_EXPIRES_IN: string = '1d';

  @Transform(({ value }: { value: unknown }) =>
    value === undefined || value === '' ? 12 : Number(value),
  )
  @IsInt()
  @Min(4)
  @Max(15)
  BCRYPT_ROUNDS: number = 12;

  @Transform(({ value }: { value: unknown }) =>
    value === undefined || value === '' ? 60000 : Number(value),
  )
  @IsInt()
  @Min(1000)
  SIGNUP_THROTTLE_TTL_MS: number = 60000;

  @Transform(({ value }: { value: unknown }) =>
    value === undefined || value === '' ? 5 : Number(value),
  )
  @IsInt()
  @Min(1)
  SIGNUP_THROTTLE_LIMIT: number = 5;

  @Transform(({ value }: { value: unknown }) =>
    value === undefined || value === '' ? 60000 : Number(value),
  )
  @IsInt()
  @Min(1000)
  LOGIN_THROTTLE_TTL_MS: number = 60000;

  @Transform(({ value }: { value: unknown }) =>
    value === undefined || value === '' ? 10 : Number(value),
  )
  @IsInt()
  @Min(1)
  LOGIN_THROTTLE_LIMIT: number = 10;

  // Optional at runtime; validated explicitly only when executing pnpm db:seed:admin
  @IsOptional()
  @IsString()
  ADMIN_NAME?: string;

  @IsOptional()
  @IsString()
  ADMIN_EMAIL?: string;

  @IsOptional()
  @IsString()
  ADMIN_PASSWORD?: string;

  // Phase P3: Automatic Cricket Simulator
  @Transform(({ value }: { value: unknown }) => {
    if (value === undefined || value === '') return undefined;
    if (typeof value === 'boolean') return value;
    if (typeof value === 'string') return value.toLowerCase() === 'true' || value === '1';
    return false;
  })
  @IsOptional()
  @IsBoolean()
  SIMULATOR_ENABLED?: boolean;

  @Transform(({ value }: { value: unknown }) => {
    if (value === undefined || value === '') return undefined;
    if (typeof value === 'boolean') return value;
    if (typeof value === 'string') return value.toLowerCase() === 'true' || value === '1';
    return false;
  })
  @IsOptional()
  @IsBoolean()
  DEMO_INIT_ENABLED?: boolean;

  @Transform(({ value }: { value: unknown }) =>
    value === undefined || value === '' ? 2500 : Number(value),
  )
  @IsInt()
  @Min(100)
  @Max(60000)
  SIMULATOR_INTERVAL_MS: number = 2500;

  // Phase P4: Native WebSocket Realtime Server
  @Transform(({ value }: { value: unknown }) =>
    value === undefined || value === '' ? 30000 : Number(value),
  )
  @IsInt()
  @Min(100)
  @Max(300000)
  WS_HEARTBEAT_INTERVAL_MS: number = 30000;

  @Transform(({ value }: { value: unknown }) =>
    value === undefined || value === '' ? 200 : Number(value),
  )
  @IsInt()
  @Min(1)
  @Max(10000)
  WS_MAX_CONNECTIONS: number = 200;

  @Transform(({ value }: { value: unknown }) =>
    value === undefined || value === '' ? 4096 : Number(value),
  )
  @IsInt()
  @Min(128)
  @Max(1048576)
  WS_MAX_PAYLOAD_BYTES: number = 4096;

  @Transform(({ value }: { value: unknown }) =>
    value === undefined || value === '' ? 1048576 : Number(value),
  )
  @IsInt()
  @Min(4096)
  @Max(16777216)
  WS_MAX_BUFFERED_BYTES: number = 1048576;

  @Transform(({ value }: { value: unknown }) =>
    value === undefined || value === '' ? 200 : Number(value),
  )
  @IsInt()
  @Min(1)
  @Max(1000)
  WS_REPLAY_BATCH_SIZE: number = 200;

  // Phase P6: Gemini AI Integration (optional so non-AI features start without a key)
  @IsOptional()
  @IsString()
  GEMINI_API_KEY?: string;

  @IsOptional()
  @IsString()
  GEMINI_MODEL?: string;

  @Transform(({ value }: { value: unknown }) =>
    value === undefined || value === '' ? 8000 : Number(value),
  )
  @IsInt()
  @Min(500)
  @Max(30000)
  GEMINI_REQUEST_TIMEOUT_MS: number = 8000;

  @Transform(({ value }: { value: unknown }) =>
    value === undefined || value === '' ? 10 : Number(value),
  )
  @IsInt()
  @Min(1)
  @Max(100)
  GEMINI_MAX_CONCURRENT_REQUESTS: number = 10;

  // Phase P7: Shared AI Quota Manager & Asynchronous Commentary Worker
  @Transform(({ value }: { value: unknown }) =>
    value === undefined || value === '' ? 450 : Number(value),
  )
  @IsInt()
  @Min(1)
  @Max(100000)
  AI_DAILY_TOTAL_BUDGET: number = 450;

  @Transform(({ value }: { value: unknown }) =>
    value === undefined || value === '' ? 12 : Number(value),
  )
  @IsInt()
  @Min(1)
  @Max(1000)
  AI_MINUTE_TOTAL_BUDGET: number = 12;

  @Transform(({ value }: { value: unknown }) =>
    value === undefined || value === '' ? 180 : Number(value),
  )
  @IsInt()
  @Min(0)
  @Max(100000)
  AI_DAILY_COMMENTARY_BUDGET: number = 180;

  @Transform(({ value }: { value: unknown }) =>
    value === undefined || value === '' ? 110 : Number(value),
  )
  @IsInt()
  @Min(0)
  @Max(100000)
  AI_DAILY_CHAT_MODERATION_BUDGET: number = 110;

  @Transform(({ value }: { value: unknown }) =>
    value === undefined || value === '' ? 90 : Number(value),
  )
  @IsInt()
  @Min(0)
  @Max(100000)
  AI_DAILY_MATCH_QA_BUDGET: number = 90;

  @Transform(({ value }: { value: unknown }) =>
    value === undefined || value === '' ? 30 : Number(value),
  )
  @IsInt()
  @Min(0)
  @Max(100000)
  AI_DAILY_INNINGS_SUMMARY_BUDGET: number = 30;

  @Transform(({ value }: { value: unknown }) =>
    value === undefined || value === '' ? 15 : Number(value),
  )
  @IsInt()
  @Min(0)
  @Max(100000)
  AI_DAILY_PLAYER_ANALYSIS_BUDGET: number = 15;

  @Transform(({ value }: { value: unknown }) =>
    value === undefined || value === '' ? 25 : Number(value),
  )
  @IsInt()
  @Min(0)
  @Max(10000)
  AI_DAILY_RETRY_RESERVE: number = 25;

  @Transform(({ value }: { value: unknown }) =>
    value === undefined || value === '' ? 60000 : Number(value),
  )
  @IsInt()
  @Min(1000)
  @Max(3600000)
  AI_QUOTA_COOLDOWN_MS: number = 60000;

  @Transform(({ value }: { value: unknown }) => {
    if (value === undefined || value === '') return undefined;
    if (typeof value === 'boolean') return value;
    if (typeof value === 'string') return value.toLowerCase() === 'true' || value === '1';
    return false;
  })
  @IsOptional()
  @IsBoolean()
  AI_COMMENTARY_ENABLED?: boolean;

  @Transform(({ value }: { value: unknown }) =>
    value === undefined || value === '' ? 12 : Number(value),
  )
  @IsInt()
  @Min(1)
  @Max(50)
  AI_COMMENTARY_BATCH_SIZE: number = 12;

  @Transform(({ value }: { value: unknown }) =>
    value === undefined || value === '' ? 30000 : Number(value),
  )
  @IsInt()
  @Min(1000)
  @Max(300000)
  AI_COMMENTARY_MAX_WAIT_MS: number = 30000;

  @Transform(({ value }: { value: unknown }) =>
    value === undefined || value === '' ? 120000 : Number(value),
  )
  @IsInt()
  @Min(5000)
  @Max(3600000)
  AI_COMMENTARY_MAX_PENDING_AGE_MS: number = 120000;

  @Transform(({ value }: { value: unknown }) =>
    value === undefined || value === '' ? 5000 : Number(value),
  )
  @IsInt()
  @Min(500)
  @Max(60000)
  AI_COMMENTARY_POLL_INTERVAL_MS: number = 5000;

  // Phase P13.2: Asynchronous AI Innings Summary Worker
  @Transform(({ value }: { value: unknown }) => {
    if (value === undefined || value === '') return undefined;
    if (typeof value === 'boolean') return value;
    if (typeof value === 'string') return value.toLowerCase() === 'true' || value === '1';
    return false;
  })
  @IsOptional()
  @IsBoolean()
  AI_INNINGS_SUMMARY_ENABLED?: boolean;

  @Transform(({ value }: { value: unknown }) =>
    value === undefined || value === '' ? 10000 : Number(value),
  )
  @IsInt()
  @Min(1000)
  @Max(300000)
  AI_INNINGS_SUMMARY_POLL_INTERVAL_MS: number = 10000;

  @Transform(({ value }: { value: unknown }) =>
    value === undefined || value === '' ? 300000 : Number(value),
  )
  @IsInt()
  @Min(10000)
  @Max(3600000)
  AI_INNINGS_SUMMARY_MAX_AGE_MS: number = 300000;

  @Transform(({ value }: { value: unknown }) =>
    value === undefined || value === '' ? 30000 : Number(value),
  )
  @IsInt()
  @Min(5000)
  @Max(300000)
  AI_INNINGS_SUMMARY_LEASE_MS: number = 30000;

  @Transform(({ value }: { value: unknown }) =>
    value === undefined || value === '' ? 5 : Number(value),
  )
  @IsInt()
  @Min(1)
  @Max(50)
  AI_INNINGS_SUMMARY_RECOVERY_BATCH_SIZE: number = 5;

  // Phase P12.5.3: Database Pool & Lightweight Performance Diagnostics
  @Transform(({ value }: { value: unknown }) =>
    value === undefined || value === '' ? 15 : Number(value),
  )
  @IsInt()
  @Min(1)
  @Max(50)
  DB_POOL_MAX: number = 15;

  @Transform(({ value }: { value: unknown }) =>
    value === undefined || value === '' ? 8000 : Number(value),
  )
  @IsInt()
  @Min(1000)
  @Max(30000)
  DB_CONNECTION_TIMEOUT_MS: number = 8000;

  @Transform(({ value }: { value: unknown }) =>
    value === undefined || value === '' ? 30000 : Number(value),
  )
  @IsInt()
  @Min(1000)
  @Max(300000)
  DB_IDLE_TIMEOUT_MS: number = 30000;

  @Transform(({ value }: { value: unknown }) => {
    if (value === undefined || value === '') return undefined;
    if (typeof value === 'boolean') return value;
    if (typeof value === 'string') return value.toLowerCase() === 'true' || value === '1';
    return false;
  })
  @IsOptional()
  @IsBoolean()
  PERF_LOG_ENABLED?: boolean;

  @Transform(({ value }: { value: unknown }) =>
    value === undefined || value === '' ? 250 : Number(value),
  )
  @IsInt()
  @Min(10)
  @Max(60000)
  PERF_SLOW_THRESHOLD_MS: number = 250;

  @Transform(({ value }: { value: unknown }) =>
    value === undefined || value === '' ? 25 : Number(value),
  )
  @IsInt()
  @Min(1)
  @Max(10000)
  PERF_SAMPLE_EVERY: number = 25;
}

export function validateEnv(config: Record<string, unknown>): EnvironmentVariables {
  const normalizedConfig: Record<string, unknown> = { ...config };
  // Treat empty strings for optional variables as undefined
  for (const key of [
    'DATABASE_URL',
    'DATABASE_URL_TEST',
    'TRUST_PROXY',
    'SIMULATOR_ENABLED',
    'DEMO_INIT_ENABLED',
    'ADMIN_NAME',
    'ADMIN_EMAIL',
    'ADMIN_PASSWORD',
    'GEMINI_API_KEY',
    'GEMINI_MODEL',
    'AI_COMMENTARY_ENABLED',
    'AI_INNINGS_SUMMARY_ENABLED',
    'PERF_LOG_ENABLED',
  ]) {
    if (normalizedConfig[key] === '') {
      delete normalizedConfig[key];
    }
  }

  const validatedConfig = plainToInstance(EnvironmentVariables, normalizedConfig, {
    enableImplicitConversion: false,
  });

  const errors = validateSync(validatedConfig, {
    skipMissingProperties: false,
  });

  if (errors.length > 0) {
    const details = errors
      .map((err) => Object.values(err.constraints ?? {}).join(', '))
      .join('; ');
    throw new Error(`Environment validation failed: ${details}`);
  }

  if (Buffer.byteLength(validatedConfig.JWT_SECRET, 'utf8') < MIN_JWT_SECRET_BYTES) {
    throw new Error(
      `Environment validation failed: JWT_SECRET must be at least ${MIN_JWT_SECRET_BYTES} bytes`,
    );
  }

  if (
    validatedConfig.NODE_ENV === NodeEnvironment.Production &&
    validatedConfig.BCRYPT_ROUNDS < 10
  ) {
    throw new Error(
      'Environment validation failed: BCRYPT_ROUNDS must be at least 10 in production',
    );
  }

  if (validatedConfig.NODE_ENV === NodeEnvironment.Test) {
    if (!validatedConfig.DATABASE_URL_TEST && !validatedConfig.DATABASE_URL) {
      throw new Error(
        'Environment validation failed: DATABASE_URL_TEST is required when NODE_ENV=test',
      );
    }
  } else if (!validatedConfig.DATABASE_URL) {
    throw new Error(
      'Environment validation failed: DATABASE_URL is required (copy backend/.env.example to backend/.env)',
    );
  }

  return validatedConfig;
}
