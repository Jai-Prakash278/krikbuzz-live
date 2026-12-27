import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { ConnectionStatus } from '../../types/realtime';
import { AppHeader } from './AppHeader';

interface AppLayoutProps {
  children: ReactNode;
  connectionStatus?: ConnectionStatus;
  hasGap?: boolean;
  onRetryConnection?: () => void;
}

export function AppLayout({
  children,
  connectionStatus,
  hasGap = false,
  onRetryConnection,
}: AppLayoutProps) {
  return (
    <div className="flex min-h-screen flex-col bg-[var(--kb-bg)] text-[var(--kb-text)]">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>
      <AppHeader
        connectionStatus={connectionStatus}
        hasGap={hasGap}
        onRetryConnection={onRetryConnection}
      />
      <main
        id="main-content"
        className="mx-auto w-full max-w-7xl flex-1 px-4 py-5 sm:px-6 sm:py-8"
      >
        {children}
      </main>
      <footer className="border-t border-[var(--kb-border)] bg-[var(--kb-bg)] py-5">
        <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-2 px-4 text-xs text-[var(--kb-text-muted)] sm:flex-row sm:items-center sm:px-6">
          <span className="font-semibold text-white">
            Krikbuzz Live
            <span className="hidden sm:inline"> • Every ball. Every moment.</span>
          </span>
          <div className="flex flex-wrap items-center gap-4">
            <Link
              to="/"
              className="hidden font-medium text-slate-300 no-underline hover:text-white sm:inline"
            >
              Matches
            </Link>
            <Link
              to="/match/demo"
              className="hidden font-medium text-slate-300 no-underline hover:text-white sm:inline"
            >
              Live Match
            </Link>
            <span>Simulated cricket match data. Predictions award points only.</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
