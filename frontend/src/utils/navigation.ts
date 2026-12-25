/**
 * Prevents open redirects by allowing only same-origin relative app paths.
 */
export function sanitizeRedirectPath(
  raw: string | null | undefined,
  fallback: string = '/',
): string {
  if (!raw || typeof raw !== 'string') {
    return fallback;
  }
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('\\')) {
    return fallback;
  }
  try {
    const parsed = new URL(trimmed, 'http://localhost');
    if (parsed.origin !== 'http://localhost') {
      return fallback;
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return fallback;
  }
}

export function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}
