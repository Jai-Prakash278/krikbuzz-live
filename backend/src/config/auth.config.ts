import { registerAs } from '@nestjs/config';

export interface AuthConfig {
  jwtSecret: string;
  jwtExpiresIn: string;
  bcryptRounds: number;
  signupThrottleTtlMs: number;
  signupThrottleLimit: number;
  loginThrottleTtlMs: number;
  loginThrottleLimit: number;
}

export default registerAs('auth', (): AuthConfig => {
  const jwtSecret = process.env.JWT_SECRET;
  if (!jwtSecret) {
    throw new Error('Missing required environment variable: JWT_SECRET');
  }

  return {
    jwtSecret,
    jwtExpiresIn: process.env.JWT_EXPIRES_IN || '1d',
    bcryptRounds: Number(process.env.BCRYPT_ROUNDS ?? 12),
    signupThrottleTtlMs: Number(process.env.SIGNUP_THROTTLE_TTL_MS ?? 60000),
    signupThrottleLimit: Number(process.env.SIGNUP_THROTTLE_LIMIT ?? 5),
    loginThrottleTtlMs: Number(process.env.LOGIN_THROTTLE_TTL_MS ?? 60000),
    loginThrottleLimit: Number(process.env.LOGIN_THROTTLE_LIMIT ?? 10),
  };
});
