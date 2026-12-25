import axios from 'axios';

export interface NormalizedApiError {
  statusCode: number | null;
  message: string;
  retryAfterSeconds: number | null;
  isNetworkError: boolean;
  isUnauthorized: boolean;
}

function readServerMessage(data: unknown): string | null {
  if (typeof data !== 'object' || data === null) return null;
  const obj = data as Record<string, unknown>;
  if (typeof obj.message === 'string' && obj.message.trim().length > 0) {
    return obj.message.trim();
  }
  if (Array.isArray(obj.message)) {
    const joined = obj.message
      .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      .join(' ');
    if (joined.length > 0) return joined;
  }
  if (typeof obj.error === 'string' && obj.error.trim().length > 0) {
    return obj.error.trim();
  }
  return null;
}

export function normalizeApiError(
  error: unknown,
  fallbackMessage: string = 'Something went wrong. Please try again.',
): NormalizedApiError {
  if (axios.isAxiosError(error)) {
    if (!error.response) {
      const isTimeout = error.code === 'ECONNABORTED';
      return {
        statusCode: null,
        message: isTimeout
          ? 'The request timed out. Please try again.'
          : 'Unable to reach the server. Check your connection and try again.',
        retryAfterSeconds: null,
        isNetworkError: true,
        isUnauthorized: false,
      };
    }

    const statusCode = error.response.status;
    const retryAfterHeader = error.response.headers?.['retry-after'];
    const retryAfterSeconds =
      typeof retryAfterHeader === 'string' && /^\d+$/.test(retryAfterHeader.trim())
        ? Number(retryAfterHeader.trim())
        : null;
    const serverMsg = readServerMessage(error.response.data);

    switch (statusCode) {
      case 400:
        return {
          statusCode,
          message: serverMsg ?? 'Please check your input and try again.',
          retryAfterSeconds: null,
          isNetworkError: false,
          isUnauthorized: false,
        };
      case 401:
        return {
          statusCode,
          message: serverMsg ?? 'Please sign in to continue.',
          retryAfterSeconds: null,
          isNetworkError: false,
          isUnauthorized: true,
        };
      case 403:
        return {
          statusCode,
          message: serverMsg ?? 'You do not have permission to perform this action.',
          retryAfterSeconds: null,
          isNetworkError: false,
          isUnauthorized: false,
        };
      case 404:
        return {
          statusCode,
          message: serverMsg ?? 'The requested resource was not found.',
          retryAfterSeconds: null,
          isNetworkError: false,
          isUnauthorized: false,
        };
      case 409:
        return {
          statusCode,
          message: serverMsg ?? 'This action conflicts with the current match state.',
          retryAfterSeconds: null,
          isNetworkError: false,
          isUnauthorized: false,
        };
      case 422:
        return {
          statusCode,
          message: serverMsg ?? 'This message violates community guidelines.',
          retryAfterSeconds: null,
          isNetworkError: false,
          isUnauthorized: false,
        };
      case 429:
        return {
          statusCode,
          message: retryAfterSeconds
            ? `Too many requests. Please wait ${retryAfterSeconds}s and try again.`
            : (serverMsg ?? 'Too many requests. Please slow down and try again.'),
          retryAfterSeconds,
          isNetworkError: false,
          isUnauthorized: false,
        };
      case 503:
        return {
          statusCode,
          message: serverMsg ?? 'Service is temporarily unavailable. Please try again later.',
          retryAfterSeconds,
          isNetworkError: false,
          isUnauthorized: false,
        };
      default:
        return {
          statusCode,
          message: serverMsg ?? fallbackMessage,
          retryAfterSeconds,
          isNetworkError: false,
          isUnauthorized: false,
        };
    }
  }

  return {
    statusCode: null,
    message: fallbackMessage,
    retryAfterSeconds: null,
    isNetworkError: false,
    isUnauthorized: false,
  };
}
