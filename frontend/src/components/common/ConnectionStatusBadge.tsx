import { AlertTriangle, Loader2, RefreshCw, Wifi, WifiOff } from 'lucide-react';
import type { ConnectionStatus } from '../../types/realtime';

interface ConnectionStatusBadgeProps {
  status: ConnectionStatus;
  hasGap?: boolean;
  onRetry?: () => void;
  compact?: boolean;
}

export function ConnectionStatusBadge({
  status,
  hasGap = false,
  onRetry,
  compact = false,
}: ConnectionStatusBadgeProps) {
  const effectiveStatus: ConnectionStatus =
    hasGap && status === 'connected' ? 'reconnecting' : status;

  const config: Record<
    ConnectionStatus,
    { label: string; classes: string; icon: React.ReactNode; liveDot?: boolean }
  > = {
    connected: {
      label: 'Live',
      classes: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
      icon: <Wifi className="h-3.5 w-3.5" aria-hidden="true" />,
      liveDot: true,
    },
    connecting: {
      label: 'Connecting',
      classes: 'border-amber-500/40 bg-amber-500/15 text-amber-200',
      icon: <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />,
    },
    reconnecting: {
      label: 'Reconnecting',
      classes: 'border-amber-500/40 bg-amber-500/15 text-amber-200',
      icon: <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />,
    },
    stale: {
      label: 'Stale',
      classes: 'border-orange-500/45 bg-orange-500/15 text-orange-200',
      icon: <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />,
    },
    offline: {
      label: 'Offline',
      classes: 'border-red-500/45 bg-red-500/15 text-red-300',
      icon: <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />,
    },
    disconnected: {
      label: 'Disconnected',
      classes: 'border-red-500/40 bg-red-500/15 text-red-300',
      icon: <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />,
    },
  };

  const current = config[effectiveStatus];
  const showRetry =
    Boolean(onRetry) &&
    (effectiveStatus === 'disconnected' ||
      effectiveStatus === 'offline' ||
      effectiveStatus === 'stale');

  return (
    <div
      role="status"
      aria-live="polite"
      className="inline-flex items-center gap-1.5"
    >
      <span
        data-connection-status={effectiveStatus}
        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold tracking-wide ${current.classes}`}
      >
        {current.liveDot ? (
          <span
            className="kb-live-pulse h-1.5 w-1.5 rounded-full bg-emerald-400"
            aria-hidden="true"
          />
        ) : (
          current.icon
        )}
        <span>{compact ? current.label : `Feed: ${current.label}`}</span>
      </span>
      {showRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="rounded-md border border-[var(--kb-border)] bg-[var(--kb-elevated)] px-2 py-1 text-xs font-medium text-[var(--kb-text)] hover:border-[var(--kb-accent)]"
          aria-label="Retry live connection"
        >
          Retry
        </button>
      ) : null}
    </div>
  );
}