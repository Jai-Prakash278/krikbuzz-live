import axios from 'axios';
import type { ChatHistoryResponse, ChatMessage } from '../types/chat';
import { apiClient } from './apiClient';

export interface PostChatMessageInput {
  matchId: string;
  text: string;
  token: string;
}

export interface ChatApiErrorInfo {
  statusCode: number | null;
  message: string;
  retryAfterSeconds: number | null;
}

export async function postChatMessage({
  matchId,
  text,
  token,
}: PostChatMessageInput): Promise<ChatMessage> {
  const response = await apiClient.post<ChatMessage>(
    `/matches/${encodeURIComponent(matchId)}/chat`,
    { text },
    {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  );
  return response.data;
}

export async function fetchChatHistory(
  matchId: string,
  options: { limit?: number; cursor?: string | null } = {},
): Promise<ChatHistoryResponse> {
  const params: Record<string, string | number> = {};
  if (options.limit !== undefined) params.limit = options.limit;
  if (options.cursor) params.cursor = options.cursor;

  const response = await apiClient.get<ChatHistoryResponse>(
    `/matches/${encodeURIComponent(matchId)}/chat`,
    { params },
  );
  return response.data;
}

export function extractChatApiError(error: unknown): ChatApiErrorInfo {
  if (axios.isAxiosError(error)) {
    const statusCode = error.response?.status ?? null;
    const retryAfterHeader = error.response?.headers?.['retry-after'];
    const retryAfterSeconds =
      typeof retryAfterHeader === 'string' && /^\d+$/.test(retryAfterHeader.trim())
        ? Number(retryAfterHeader.trim())
        : null;

    if (statusCode === 422) {
      return {
        statusCode,
        message: 'Your message violates community guidelines and was not posted.',
        retryAfterSeconds: null,
      };
    }
    if (statusCode === 429) {
      return {
        statusCode,
        message: retryAfterSeconds
          ? `Too many messages. Please wait ${retryAfterSeconds}s before sending again.`
          : 'Too many messages. Maximum 5 messages per 10 seconds.',
        retryAfterSeconds,
      };
    }
    if (statusCode === 503) {
      return {
        statusCode,
        message: 'Chat moderation is temporarily unavailable. Please try again later.',
        retryAfterSeconds: null,
      };
    }
  }

  return {
    statusCode: null,
    message: 'Unable to send message right now. Please try again.',
    retryAfterSeconds: null,
  };
}
