import { Alert, Button } from 'antd';
import { Database, Send, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { normalizeApiError } from '../../lib/apiError';
import { askMatch } from '../../services/qaService';
import type { AskMatchResponse } from '../../types/qa';

const MAX_QUESTION_LENGTH = 500;

const SUGGESTED_QUESTIONS = [
  'What is the current score?',
  'What is the current run rate?',
  'How many wickets have fallen?',
  'What happened in the recent deliveries?',
  'How many runs are required to win?',
];

interface QaEntry {
  id: string;
  question: string;
  response: AskMatchResponse;
}

interface AskMatchPanelProps {
  matchId: string;
  isOffline?: boolean;
}

export function AskMatchPanel({ matchId, isOffline = false }: AskMatchPanelProps) {
  const { token, isAuthenticated, handleUnauthorized } = useAuth();
  const [question, setQuestion] = useState('');
  const [isAsking, setIsAsking] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [history, setHistory] = useState<QaEntry[]>([]);

  const submitQuestion = async (rawQuestion: string) => {
    if (isOffline) {
      setErrorMsg('You are offline. Reconnect to ask the match assistant.');
      return;
    }
    const trimmed = rawQuestion.trim();
    if (!trimmed) {
      setErrorMsg('Please enter a question about the match.');
      return;
    }
    if (trimmed.length > MAX_QUESTION_LENGTH) {
      setErrorMsg(`Question cannot exceed ${MAX_QUESTION_LENGTH} characters.`);
      return;
    }
    if (!token || isAsking) return;

    setErrorMsg(null);
    setIsAsking(true);
    try {
      const response = await askMatch(matchId, { question: trimmed }, token);
      setHistory((prev) => [
        {
          id: `${Date.now()}-${prev.length}`,
          question: trimmed,
          response,
        },
        ...prev.slice(0, 14),
      ]);
      setQuestion('');
    } catch (err: unknown) {
      const normalized = normalizeApiError(
        err,
        'Unable to answer your question right now.',
      );
      if (normalized.isUnauthorized) {
        handleUnauthorized();
      }
      setErrorMsg(normalized.message);
    } finally {
      setIsAsking(false);
    }
  };

  return (
    <section aria-label="Ask the Match AI assistant" className="kb-card space-y-4 p-4">
      <div className="space-y-1">
        <h2 className="flex items-center gap-2 text-base font-bold text-[var(--kb-text)]">
          <Sparkles className="h-4 w-4 text-[var(--kb-ai)]" aria-hidden="true" />
          Ask the Match
        </h2>
        <p className="text-xs text-[var(--kb-text-muted)]">
          Answers are grounded strictly in live match data (max 3 questions / 60s). Each answer reflects the snapshot sequence shown.
        </p>
      </div>

      {!isAuthenticated ? (
        <div className="kb-card-elevated space-y-2.5 p-4 text-center">
          <p className="text-xs text-slate-300">
            Log in to ask grounded AI questions about scores, run rates, wickets, and recent balls.
          </p>
          <Link to={`/login?redirect=${encodeURIComponent(`/match/${matchId}`)}`}>
            <Button type="primary" size="small">
              Log in to ask
            </Button>
          </Link>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-1.5" aria-label="Suggested questions">
            {SUGGESTED_QUESTIONS.map((q) => (
              <button
                key={q}
                type="button"
                disabled={isOffline || isAsking}
                onClick={() => void submitQuestion(q)}
                className="rounded-full border border-[var(--kb-border)] bg-[var(--kb-bg)] px-2.5 py-1 text-[11px] font-medium text-slate-300 transition-colors hover:border-[var(--kb-ai)] hover:text-violet-200 disabled:opacity-50"
              >
                {q}
              </button>
            ))}
          </div>

          {isOffline ? (
            <Alert
              type="warning"
              showIcon
              title="You are offline. Reconnect to ask questions."
              role="status"
            />
          ) : null}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submitQuestion(question);
            }}
            className="space-y-1.5"
          >
            <div className="flex gap-2">
              <label htmlFor="ask-match-input" className="sr-only">
                Ask a question about the match
              </label>
              <input
                id="ask-match-input"
                type="text"
                value={question}
                maxLength={MAX_QUESTION_LENGTH}
                disabled={isOffline}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder={isOffline ? 'Offline — reconnect to ask...' : 'Ask about score, run rate, overs...'}
                className="min-w-0 flex-1 rounded-lg border border-[var(--kb-border)] bg-[var(--kb-bg)] px-3 py-2 text-sm text-[var(--kb-text)] placeholder-slate-500 focus:border-[var(--kb-ai)] disabled:opacity-60"
              />
              <Button
                type="primary"
                htmlType="submit"
                loading={isAsking}
                disabled={isOffline || isAsking || question.trim().length === 0}
                icon={<Send className="h-3.5 w-3.5" aria-hidden="true" />}
                aria-label="Submit question"
              >
                Ask
              </Button>
            </div>
            <div className="flex justify-end text-[10px] text-[var(--kb-text-muted)] tabular-nums">
              {question.length}/{MAX_QUESTION_LENGTH}
            </div>
          </form>

          {errorMsg ? (
            <Alert type="error" showIcon title={errorMsg} role="alert" />
          ) : null}

          {isAsking ? (
            <div
              role="status"
              aria-live="polite"
              className="kb-card-elevated flex items-center gap-2 p-3 text-xs text-violet-200"
            >
              <Sparkles className="h-3.5 w-3.5 animate-pulse" aria-hidden="true" />
              <span>Checking verified match statistics...</span>
            </div>
          ) : null}

          {history.length > 0 ? (
            <ul className="space-y-2.5">
              {history.map((item) => {
                const isAi = item.response.source === 'AI';
                return (
                  <li key={item.id} className="kb-card-elevated space-y-2 p-3">
                    <p className="text-xs font-semibold text-slate-300">
                      Q: {item.question}
                    </p>
                    {/* Plain-text rendering only */}
                    <p className="text-sm leading-relaxed text-[var(--kb-text)]">
                      {item.response.answer}
                    </p>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-bold uppercase tracking-wider ${
                            isAi
                              ? 'bg-violet-500/20 text-violet-300 ring-1 ring-violet-500/40'
                              : 'bg-slate-700/80 text-slate-300 ring-1 ring-slate-600'
                          }`}
                        >
                          {isAi ? (
                            <Sparkles className="h-2.5 w-2.5" aria-hidden="true" />
                          ) : (
                            <Database className="h-2.5 w-2.5" aria-hidden="true" />
                          )}
                          {isAi ? 'AI Grounded' : 'Database'}
                        </span>
                        {!item.response.supported ? (
                          <span className="rounded-full bg-amber-500/15 px-2 py-0.5 font-semibold text-amber-200">
                            Not tracked
                          </span>
                        ) : null}
                      </div>
                      <span className="text-slate-400 tabular-nums">
                        Snapshot: Cycle {item.response.cycleNumber} • Seq #{item.response.asOfSeq}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </div>
      )}
    </section>
  );
}
