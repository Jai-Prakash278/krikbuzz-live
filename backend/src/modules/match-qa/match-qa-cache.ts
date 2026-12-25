import { AskMatchResponseDto } from './dto/ask-match.dto';

export const MAX_QA_CACHE_ENTRIES = 200;

export function normalizeQaQuestion(question: string): string {
  return question.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function buildQaCacheKey(
  matchId: string,
  cycleNumber: number,
  asOfSeq: number,
  question: string,
): string {
  return `${matchId}:${cycleNumber}:${asOfSeq}:${normalizeQaQuestion(question)}`;
}

/**
 * Bounded LRU-like Map cache keyed by immutable match snapshot (matchId, cycleNumber, asOfSeq)
 * plus normalized question text. Never serves stale answers from an older ball sequence or cycle.
 */
export class MatchQaCache {
  private readonly store = new Map<string, AskMatchResponseDto>();

  constructor(private readonly maxEntries: number = MAX_QA_CACHE_ENTRIES) {}

  get(key: string): AskMatchResponseDto | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    // Refresh recency order
    this.store.delete(key);
    this.store.set(key, entry);
    return entry;
  }

  set(key: string, value: AskMatchResponseDto): void {
    if (this.store.has(key)) {
      this.store.delete(key);
    } else if (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) {
        this.store.delete(oldestKey);
      }
    }
    this.store.set(key, value);
  }

  size(): number {
    return this.store.size;
  }

  clear(): void {
    this.store.clear();
  }
}
