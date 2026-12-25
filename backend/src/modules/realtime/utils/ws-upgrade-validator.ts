export const WS_PATH = '/ws';
const MATCH_ID_REGEX = /^[a-zA-Z0-9_-]{1,50}$/;
const NON_NEGATIVE_INT_REGEX = /^\d+$/;

export type UpgradeValidationResult =
  | { ok: true; matchId: string; since: number }
  | { ok: false; statusCode: 400 | 403 | 404; message: string };

export function validateWsUpgradeRequest(
  rawUrl: string | undefined,
  originHeader: string | string[] | undefined,
  allowedOrigins: readonly string[],
): UpgradeValidationResult {
  if (!rawUrl) {
    return { ok: false, statusCode: 400, message: 'Invalid WebSocket URL' };
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl, 'http://localhost');
  } catch {
    return { ok: false, statusCode: 400, message: 'Malformed WebSocket URL' };
  }

  // Exact path match (do not allow /api/ws, /ws/, or arbitrary paths)
  if (parsed.pathname !== WS_PATH) {
    return { ok: false, statusCode: 404, message: 'WebSocket endpoint not found' };
  }

  // Allow native non-browser clients with no Origin header; validate browser Origins
  if (originHeader !== undefined) {
    if (Array.isArray(originHeader)) {
      return { ok: false, statusCode: 403, message: 'Ambiguous Origin header' };
    }
    const normalizedOrigin = originHeader.trim();
    if (normalizedOrigin.length > 0 && !allowedOrigins.includes(normalizedOrigin)) {
      return { ok: false, statusCode: 403, message: 'Origin is not allowed' };
    }
  }

  // Reject duplicate/ambiguous query parameters
  const matchIdParams = parsed.searchParams.getAll('matchId');
  if (matchIdParams.length === 0) {
    return { ok: false, statusCode: 400, message: 'matchId query parameter is required' };
  }
  if (matchIdParams.length > 1) {
    return { ok: false, statusCode: 400, message: 'Duplicate matchId query parameter' };
  }

  const matchId = matchIdParams[0].trim();
  if (!MATCH_ID_REGEX.test(matchId)) {
    return { ok: false, statusCode: 400, message: 'Invalid matchId format' };
  }

  const sinceParams = parsed.searchParams.getAll('since');
  if (sinceParams.length > 1) {
    return { ok: false, statusCode: 400, message: 'Duplicate since query parameter' };
  }

  let since = 0;
  if (sinceParams.length === 1) {
    const rawSince = sinceParams[0].trim();
    if (!NON_NEGATIVE_INT_REGEX.test(rawSince)) {
      return { ok: false, statusCode: 400, message: 'since must be a non-negative safe integer' };
    }
    const num = Number(rawSince);
    if (!Number.isSafeInteger(num) || num < 0) {
      return { ok: false, statusCode: 400, message: 'since must be a non-negative safe integer' };
    }
    since = num;
  }

  return { ok: true, matchId, since };
}
