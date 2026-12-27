import { Alert, Button } from 'antd';
import { MessageSquare, Send, ShieldCheck } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import {
  extractChatApiError,
  fetchChatHistory,
  postChatMessage,
} from '../../services/chatService';
import { type ChatMessage, mergeChatMessages } from '../../types/chat';
import { formatRelativeTime, getInitials } from '../../utils/cricket';

const MAX_CHAT_LENGTH = 500;
const MAX_VISIBLE_CHAT_MESSAGES = 120;

interface FanChatPanelProps {
  matchId: string;
  messages: readonly ChatMessage[];
  nextCursor: string | null;
  isLoading: boolean;
  isOffline?: boolean;
  onMergeMessages: (incoming: ChatMessage[], nextCursor?: string | null) => void;
}

export function FanChatPanel({
  matchId,
  messages,
  nextCursor,
  isLoading,
  isOffline = false,
  onMergeMessages,
}: FanChatPanelProps) {
  const { user, token, isAuthenticated, handleUnauthorized } = useAuth();
  const [text, setText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [isLoadingOlder, setIsLoadingOlder] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const shouldAutoScrollRef = useRef(true);

  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const timer = setTimeout(() => {
      setCooldownSeconds((s) => Math.max(0, s - 1));
    }, 1000);
    return () => clearTimeout(timer);
  }, [cooldownSeconds]);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el || !shouldAutoScrollRef.current) return;
    el.scrollTop = el.scrollHeight;
  }, [messages.length]);

  const handleScroll = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    shouldAutoScrollRef.current = distanceFromBottom < 80;
  };

  const handleLoadOlder = async () => {
    if (!nextCursor || isLoadingOlder) return;
    setIsLoadingOlder(true);
    shouldAutoScrollRef.current = false;
    try {
      const older = await fetchChatHistory(matchId, { limit: 30, cursor: nextCursor });
      onMergeMessages(older.messages, older.nextCursor);
    } catch {
      setErrorMsg('Unable to load older messages right now.');
    } finally {
      setIsLoadingOlder(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isOffline) {
      setErrorMsg('You are offline. Reconnect to send chat messages.');
      return;
    }
    const trimmed = text.trim();
    if (!trimmed) {
      setErrorMsg('Please enter a message before sending.');
      return;
    }
    if (trimmed.length > MAX_CHAT_LENGTH) {
      setErrorMsg(`Message cannot exceed ${MAX_CHAT_LENGTH} characters.`);
      return;
    }
    if (!token || isSending || cooldownSeconds > 0) return;

    setErrorMsg(null);
    setIsSending(true);
    try {
      // Never optimistically add unmoderated messages to public list
      const saved = await postChatMessage({ matchId, text: trimmed, token });
      onMergeMessages([saved]);
      setText('');
      shouldAutoScrollRef.current = true;
    } catch (err: unknown) {
      const info = extractChatApiError(err);
      if (info.statusCode === 401) {
        handleUnauthorized();
      }
      if (info.statusCode === 429 && info.retryAfterSeconds) {
        setCooldownSeconds(info.retryAfterSeconds);
      }
      setErrorMsg(info.message);
    } finally {
      setIsSending(false);
    }
  };

  const visibleMessages = mergeChatMessages([], messages).slice(-MAX_VISIBLE_CHAT_MESSAGES);

  return (
    <section
      aria-label="Live fan chat"
      className="kb-card flex max-h-[420px] min-h-[260px] flex-col p-4"
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-base font-bold text-kb-text">
            <MessageSquare className="h-4 w-4 text-kb-accent" aria-hidden="true" />
            Fan Chat
          </h2>
          <p className="flex items-center gap-1 text-[11px] text-kb-text-muted">
            <ShieldCheck className="h-3 w-3 text-kb-accent" aria-hidden="true" />
            AI-moderated • Max 5 messages / 10s
          </p>
        </div>
        <span className="kb-tabular text-[11px] text-kb-text-muted">
          {visibleMessages.length} msgs
        </span>
      </div>

      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        tabIndex={0}
        aria-label="Chat messages"
        className="kb-card-inset kb-scroll-dark mb-3 flex-1 space-y-2.5 overflow-y-auto p-3"
      >
        {nextCursor ? (
          <div className="flex justify-center pb-1">
            <Button
              size="small"
              loading={isLoadingOlder}
              onClick={() => void handleLoadOlder()}
            >
              Load older messages
            </Button>
          </div>
        ) : null}

        {isLoading ? (
          <p className="py-8 text-center text-xs text-[var(--kb-text-muted)]" role="status">
            Loading chat messages...
          </p>
        ) : visibleMessages.length === 0 ? (
          <div className="py-10 text-center text-xs text-[var(--kb-text-muted)]">
            No approved messages yet. Start the conversation!
          </div>
        ) : (
          visibleMessages.map((msg) => {
            const isMine = user?.id === msg.user.id;
            return (
              <div
                key={msg.id}
                className={`flex items-start gap-2.5 ${isMine ? 'flex-row-reverse' : ''}`}
              >
                <span
                  aria-hidden="true"
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${
                    isMine
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : 'bg-slate-700 text-slate-200'
                  }`}
                >
                  {getInitials(msg.user.name)}
                </span>
                <div
                  className={`min-w-0 max-w-[82%] rounded-xl px-3 py-2 text-xs ${
                    isMine
                      ? 'bg-emerald-500/15 text-emerald-50 ring-1 ring-emerald-500/30'
                      : 'bg-[var(--kb-surface)] text-slate-100 ring-1 ring-[var(--kb-border)]'
                  }`}
                >
                  <div className="mb-0.5 flex items-baseline justify-between gap-2">
                    <span className="truncate font-semibold text-slate-200">
                      {msg.user.name}
                    </span>
                    <span className="shrink-0 text-[10px] text-slate-400 tabular-nums">
                      {formatRelativeTime(msg.createdAt)}
                    </span>
                  </div>
                  {/* Plain-text rendering only (never dangerouslySetInnerHTML) */}
                  <p className="break-words leading-relaxed">{msg.text}</p>
                </div>
              </div>
            );
          })
        )}
      </div>

      {errorMsg ? (
        <div className="mb-2">
          <Alert type="error" showIcon title={errorMsg} role="alert" />
        </div>
      ) : null}

      {isAuthenticated ? (
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-1.5">
          <div className="flex gap-2">
            <label htmlFor="fan-chat-input" className="sr-only">
              Write a fan chat message
            </label>
            <input
              id="fan-chat-input"
              type="text"
              value={text}
              maxLength={MAX_CHAT_LENGTH}
              disabled={isOffline}
              onChange={(e) => setText(e.target.value)}
              placeholder={isOffline ? 'Offline — reconnect to chat...' : 'Say something about the match...'}
              className="min-w-0 flex-1 rounded-lg border border-[var(--kb-border)] bg-[var(--kb-bg)] px-3 py-2 text-sm text-[var(--kb-text)] placeholder-slate-500 focus:border-[var(--kb-accent)] disabled:opacity-60"
            />
            <Button
              type="primary"
              htmlType="submit"
              loading={isSending}
              disabled={isOffline || isSending || cooldownSeconds > 0 || text.trim().length === 0}
              icon={<Send className="h-3.5 w-3.5" aria-hidden="true" />}
              aria-label="Send chat message"
            >
              {cooldownSeconds > 0 ? `${cooldownSeconds}s` : 'Send'}
            </Button>
          </div>
          <div className="flex justify-between text-[10px] text-[var(--kb-text-muted)]">
            <span>
              {isOffline
                ? 'Offline — sending is paused until you reconnect.'
                : isSending
                  ? 'Moderating & sending...'
                  : 'Abusive messages are blocked.'}
            </span>
            <span className="tabular-nums">
              {text.length}/{MAX_CHAT_LENGTH}
            </span>
          </div>
        </form>
      ) : (
        <div className="kb-card-elevated flex items-center justify-between gap-2 p-2.5 text-xs">
          <span className="text-slate-300">Log in to join the live chat.</span>
          <Link to={`/login?redirect=${encodeURIComponent(`/match/${matchId}`)}`}>
            <Button type="primary" size="small">
              Log in
            </Button>
          </Link>
        </div>
      )}
    </section>
  );
}
