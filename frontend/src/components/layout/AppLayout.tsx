import type { ReactNode } from 'react';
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
      <main id="main-content" className="mx-auto w-full max-w-7xl flex-1 px-3 py-4 sm:px-6 sm:py-6">
        {children}
      </main>
      <footer className="border-t border-[var(--kb-border)] bg-[var(--kb-bg)] py-4">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-2 px-4 text-xs text-[var(--kb-text-muted)] sm:flex-row sm:px-6">
          <span>Krikbuzz Live — Simulated T20 match centre powered by PostgreSQL, WebSockets &amp; Gemini AI</span>
          <span>Every ball. Every moment.</span>
        </div>
      </footer>
    </div>
  );
}
