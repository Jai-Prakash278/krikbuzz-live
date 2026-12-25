import { validateEnv } from './env.validation';

const VALID_SECRET = 'a'.repeat(32);

describe('validateEnv', () => {
  it('accepts valid development environment without optional ADMIN/Gemini keys', () => {
    const result = validateEnv({
      NODE_ENV: 'development',
      PORT: '3000',
      DATABASE_URL: 'postgresql://user:pass@localhost:5433/krikbuzz_live',
      CORS_ORIGINS: 'http://localhost:5173',
      JWT_SECRET: VALID_SECRET,
      ADMIN_NAME: '',
      ADMIN_EMAIL: '',
      ADMIN_PASSWORD: '',
      GEMINI_API_KEY: '',
    });

    expect(result.PORT).toBe(3000);
    expect(result.NODE_ENV).toBe('development');
    expect(result.DATABASE_SSL).toBe(false);
    expect(result.JWT_EXPIRES_IN).toBe('1d');
    expect(result.BCRYPT_ROUNDS).toBe(12);
    expect(result.ADMIN_EMAIL).toBeUndefined();
    expect(result.GEMINI_API_KEY).toBeUndefined();
  });

  it('fails fast when JWT_SECRET is missing', () => {
    expect(() =>
      validateEnv({
        NODE_ENV: 'development',
        DATABASE_URL: 'postgresql://user:pass@localhost:5433/krikbuzz_live',
      }),
    ).toThrow(/JWT_SECRET/);
  });

  it('fails fast when JWT_SECRET is shorter than 32 bytes', () => {
    expect(() =>
      validateEnv({
        NODE_ENV: 'development',
        DATABASE_URL: 'postgresql://user:pass@localhost:5433/krikbuzz_live',
        JWT_SECRET: 'too-short-secret',
      }),
    ).toThrow(/32 bytes/);
  });

  it('rejects low BCRYPT_ROUNDS in production', () => {
    expect(() =>
      validateEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://user:pass@localhost:5433/krikbuzz_live',
        JWT_SECRET: VALID_SECRET,
        BCRYPT_ROUNDS: '6',
      }),
    ).toThrow(/BCRYPT_ROUNDS/);
  });

  it('fails fast when DATABASE_URL is missing outside test mode', () => {
    expect(() =>
      validateEnv({
        NODE_ENV: 'development',
        PORT: '3000',
        CORS_ORIGINS: 'http://localhost:5173',
        JWT_SECRET: VALID_SECRET,
      }),
    ).toThrow(/DATABASE_URL/);
  });

  it('fails fast when DATABASE_URL has an invalid protocol', () => {
    expect(() =>
      validateEnv({
        NODE_ENV: 'development',
        DATABASE_URL: 'mysql://user:pass@localhost:3306/db',
        JWT_SECRET: VALID_SECRET,
      }),
    ).toThrow(/valid PostgreSQL connection string/);
  });

  it('accepts DATABASE_URL_TEST in test mode', () => {
    const result = validateEnv({
      NODE_ENV: 'test',
      DATABASE_URL_TEST: 'postgresql://user:pass@localhost:5433/krikbuzz_live_test',
      JWT_SECRET: VALID_SECRET,
    });

    expect(result.NODE_ENV).toBe('test');
    expect(result.DATABASE_URL_TEST).toBe(
      'postgresql://user:pass@localhost:5433/krikbuzz_live_test',
    );
  });
});
