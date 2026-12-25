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

  // Optional in Phase P1 (will be validated when P2 Auth is implemented)
  @IsOptional()
  @IsString()
  JWT_SECRET?: string;

  @IsOptional()
  @IsString()
  JWT_EXPIRES_IN?: string;

  // Optional in Phase P1 (will be validated when P5 AI is implemented)
  @IsOptional()
  @IsString()
  GEMINI_API_KEY?: string;

  @IsOptional()
  @IsString()
  GEMINI_MODEL?: string;
}

export function validateEnv(config: Record<string, unknown>): EnvironmentVariables {
  const normalizedConfig: Record<string, unknown> = { ...config };
  // Treat empty strings for optional future variables as undefined
  for (const key of [
    'DATABASE_URL',
    'DATABASE_URL_TEST',
    'JWT_SECRET',
    'JWT_EXPIRES_IN',
    'GEMINI_API_KEY',
    'GEMINI_MODEL',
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
