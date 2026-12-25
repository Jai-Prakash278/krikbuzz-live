import { Button, Card, Tag } from 'antd';
import { Activity, CheckCircle2, Radio, RefreshCw, ShieldCheck, Sparkles, Trophy } from 'lucide-react';
import { ErrorState } from '../components/ErrorState';
import { LoadingState } from '../components/LoadingState';
import { useHealthCheck } from '../features/health/useHealthCheck';
import { env } from '../services/env';

const plannedHighlights = [
  {
    icon: Radio,
    title: 'Live Scoreboard & Replay',
    description: 'Native WebSocket updates with ordered missed-ball recovery.',
  },
  {
    icon: Trophy,
    title: 'Over Predictions',
    description: 'Predict runs per over and compete on the live match leaderboard.',
  },
  {
    icon: Sparkles,
    title: 'Gemini AI Insights',
    description: 'Grounded commentary, Q&A, and real-time chat moderation.',
  },
  {
    icon: ShieldCheck,
    title: 'Fan & Admin Roles',
    description: 'JWT-authenticated experience with admin simulation controls.',
  },
];

export function LandingPage() {
  const { data, isLoading, isError, isFetching, refetch } = useHealthCheck();

  const isHealthy = data?.status === 'ok';

  return (
    <div className="flex min-h-screen flex-col bg-gradient-to-b from-slate-50 via-white to-emerald-50/40 text-slate-900">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      <header className="sticky top-0 z-10 border-b border-slate-200/80 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-700 text-white shadow-sm">
              <Activity className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <p className="m-0 text-base font-bold tracking-tight text-slate-900">
                Krikbuzz Live
              </p>
              <p className="m-0 hidden text-xs text-slate-500 sm:block">
                Real-Time Cricket Match Centre
              </p>
            </div>
          </div>

          <Tag color="green" className="m-0 font-medium">
            Phase P1 · Foundation
          </Tag>
        </div>
      </header>

      <main id="main-content" className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-8 px-4 py-10 sm:px-6 sm:py-14">
        <section className="text-center" aria-labelledby="hero-heading">
          <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3.5 py-1 text-xs font-semibold text-emerald-800">
            <Radio className="h-3.5 w-3.5" aria-hidden="true" />
            <span>AI-Powered Match Centre</span>
          </div>

          <h1
            id="hero-heading"
            className="mx-auto mb-3 max-w-2xl text-3xl font-extrabold tracking-tight text-slate-900 sm:text-5xl"
          >
            Krikbuzz Live
          </h1>

          <p className="mx-auto mb-0 max-w-xl text-base font-medium text-emerald-800 sm:text-xl">
            Your Match. Your Predictions. Your Game.
          </p>
        </section>

        <section className="mx-auto w-full max-w-xl" aria-labelledby="status-heading">
          <Card
            className="border-slate-200 shadow-sm"
            title={
              <div className="flex items-center justify-between gap-2">
                <h2 id="status-heading" className="m-0 text-base font-semibold text-slate-900">
                  Backend Connection Status
                </h2>
                <Button
                  type="text"
                  size="small"
                  icon={<RefreshCw className={`h-4 w-4 ${isFetching ? 'animate-spin' : ''}`} aria-hidden="true" />}
                  onClick={() => {
                    void refetch();
                  }}
                  aria-label="Refresh backend connection status"
                >
                  Refresh
                </Button>
              </div>
            }
          >
            <div aria-live="polite">
              {isLoading ? (
                <LoadingState label="Checking backend health endpoint..." />
              ) : isError ? (
                <ErrorState
                  title="Backend unreachable"
                  message={`Could not reach ${env.apiBaseUrl}/health. Make sure the backend server is running.`}
                  onRetry={() => {
                    void refetch();
                  }}
                />
              ) : isHealthy ? (
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center gap-2.5 text-emerald-700">
                    <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
                    <div>
                      <p className="m-0 text-sm font-semibold text-slate-900">
                        Connected to Krikbuzz Live API
                      </p>
                      <p className="m-0 text-xs text-slate-500">
                        GET {env.apiBaseUrl}/health
                      </p>
                    </div>
                  </div>
                  <Tag color="success" className="m-0 w-fit font-mono text-xs">
                    status: ok
                  </Tag>
                </div>
              ) : (
                <ErrorState
                  title="Unexpected response"
                  message="The health endpoint returned an unexpected payload."
                  onRetry={() => {
                    void refetch();
                  }}
                />
              )}
            </div>
          </Card>
        </section>

        <section aria-labelledby="roadmap-heading">
          <h2
            id="roadmap-heading"
            className="mb-4 text-center text-sm font-semibold tracking-wider text-slate-500 uppercase"
          >
            Planned Modules (Coming in Next Phases)
          </h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {plannedHighlights.map(({ icon: Icon, title, description }) => (
              <Card key={title} size="small" className="border-slate-200/80 bg-white/80">
                <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
                  <Icon className="h-4.5 w-4.5" aria-hidden="true" />
                </div>
                <h3 className="mb-1 text-sm font-semibold text-slate-900">{title}</h3>
                <p className="m-0 text-xs leading-relaxed text-slate-600">{description}</p>
              </Card>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-white py-4">
        <div className="mx-auto flex max-w-5xl flex-col items-center justify-between gap-2 px-4 text-xs text-slate-500 sm:flex-row sm:px-6">
          <span>Krikbuzz Live · Phase P1 Foundation</span>
          <span>API Endpoint: {env.apiBaseUrl}</span>
        </div>
      </footer>
    </div>
  );
}
