import { Button, Result } from 'antd';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { LoadingState } from './LoadingState';
import { AppLayout } from './layout/AppLayout';

export function RequireAdmin({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isAdmin, isInitializing } = useAuth();
  const location = useLocation();

  if (isInitializing) {
    return (
      <AppLayout>
        <LoadingState label="Verifying administrator session..." />
      </AppLayout>
    );
  }

  if (!isAuthenticated) {
    const redirect = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/login?redirect=${redirect}`} replace />;
  }

  if (!isAdmin) {
    return (
      <AppLayout>
        <div className="kb-card mx-auto max-w-lg p-6">
          <Result
            status="403"
            title="Administrator access required"
            subTitle="Your account does not have permission to access the match simulator controls."
            extra={
              <Link to="/match/demo">
                <Button type="primary">Back to live match</Button>
              </Link>
            }
          />
        </div>
      </AppLayout>
    );
  }

  return <>{children}</>;
}
