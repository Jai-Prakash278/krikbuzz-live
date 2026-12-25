export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_BYTES = 72;
export const MAX_NAME_LENGTH = 100;
export const MAX_EMAIL_LENGTH = 254;

export const INVALID_CREDENTIALS_MESSAGE = 'Invalid email or password';
export const JWT_ALGORITHM = 'HS256' as const;

export const IS_PUBLIC_KEY = 'isPublic';
export const ROLES_KEY = 'roles';

export const SIGNUP_THROTTLER_NAME = 'signup';
export const LOGIN_THROTTLER_NAME = 'login';
