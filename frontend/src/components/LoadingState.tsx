import { Spin } from 'antd';

interface LoadingStateProps {
  label?: string;
}

export function LoadingState({ label = 'Loading...' }: LoadingStateProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className="flex items-center justify-center gap-3 py-6 text-[var(--kb-text-muted)]"
    >
      <Spin size="small" />
      <span className="text-sm font-medium">{label}</span>
    </div>
  );
}
