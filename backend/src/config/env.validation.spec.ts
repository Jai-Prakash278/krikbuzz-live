import { validateEnv } from './env.validation';

describe('validateEnv', () => {
  it('accepts valid development environment without optional JWT/Gemini keys', () => {
    const result = validateEnv({
      NODE_ENV: 'development',
      PORT: '3000',
      DATABASE_URL: 'postgresql://user:pass@localhost:5433/krikbuzz_live',
      CORS_ORIGINS: 'http://localhost:5173',
      JWT_SECRET: '',
      GEMINI_API_KEY: '',
    });

    expect(result.PORT).toBe(3000);
    expect(result.NODE_ENV).toBe('development');
    expect(result.DATABASE_SSL).toBe(false);
    expect(result.JWT_SECRET).toBeUndefined();
    expect(result.GEMINI_API_KEY).toBeUndefined();
  });

  it('fails fast when DATABASE_URL is missing outside test mode', () => {
    expect(() =>
      validateEnv({
        NODE_ENV: 'development',
        PORT: '3000',
        CORS_ORIGINS: 'http://localhost:5173',
      }),
    ).toThrow(/DATABASE_URL/);
  });

  it('fails fast when DATABASE_URL has an invalid protocol', () => {
    expect(() =>
      validateEnv({
        NODE_ENV: 'development',
        DATABASE_URL: 'mysql://user:pass@localhost:3306/db',
      }),
    ).toThrow(/valid PostgreSQL connection string/);
  });

  it('accepts DATABASE_URL_TEST in test mode', () => {
    const result = validateEnv({
      NODE_ENV: 'test',
      DATABASE_URL_TEST: 'postgresql://user:pass@localhost:5433/krikbuzz_live_test',
    });

    expect(result.NODE_ENV).toBe('test');
    expect(result.DATABASE_URL_TEST).toBe(
      'postgresql://user:pass@localhost:5433/krikbuzz_live_test',
    );
  });
});
