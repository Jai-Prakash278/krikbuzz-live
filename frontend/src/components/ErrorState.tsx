import { Alert, Button } from 'antd';
import { RefreshCw } from 'lucide-react';

interface ErrorStateProps {
  title?: string;
  message: string;
  onRetry?: () => void;
}

export function ErrorState({
  title = 'Unable to load data',
  message,
  onRetry,
}: ErrorStateProps) {
  return (
    <div className="w-full">
      <Alert
        type="error"
        showIcon
        title={title}
        description={
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <span>{message}</span>
            {onRetry ? (
              <Button
                size="small"
                icon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
                onClick={onRetry}
              >
                Retry
              </Button>
            ) : null}
          </div>
        }
      />
    </div>
  );
}
