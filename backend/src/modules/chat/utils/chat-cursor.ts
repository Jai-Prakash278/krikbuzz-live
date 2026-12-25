import { BadRequestException } from '@nestjs/common';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface ChatCursor {
  createdAt: Date;
  id: string;
}

export function encodeChatCursor(createdAt: Date, id: string): string {
  return Buffer.from(
    JSON.stringify({ createdAt: createdAt.toISOString(), id }),
    'utf8',
  ).toString('base64url');
}

export function decodeChatCursor(raw: string): ChatCursor {
  try {
    const decoded = Buffer.from(raw, 'base64url').toString('utf8');
    const parsed = JSON.parse(decoded) as Record<string, unknown>;
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      typeof parsed.createdAt !== 'string' ||
      typeof parsed.id !== 'string' ||
      !UUID_REGEX.test(parsed.id)
    ) {
      throw new Error('Invalid cursor structure');
    }

    const date = new Date(parsed.createdAt);
    if (Number.isNaN(date.getTime())) {
      throw new Error('Invalid cursor timestamp');
    }

    return { createdAt: date, id: parsed.id };
  } catch {
    throw new BadRequestException('Invalid chat pagination cursor');
  }
}

export function parseChatLimit(rawLimit: string | undefined): number {
  if (rawLimit === undefined) {
    return 50;
  }
  const trimmed = rawLimit.trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new BadRequestException('limit must be an integer between 1 and 100');
  }
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > 100) {
    throw new BadRequestException('limit must be an integer between 1 and 100');
  }
  return parsed;
}
