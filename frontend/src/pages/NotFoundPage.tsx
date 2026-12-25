import { Button, Result } from 'antd';
import { Link } from 'react-router-dom';
import { AppLayout } from '../components/layout/AppLayout';

export function NotFoundPage() {
  return (
    <AppLayout>
      <div className="kb-card mx-auto max-w-lg p-6">
        <Result
          status="404"
          title="Page not found"
          subTitle="The page or match route you requested does not exist."
          extra={
            <Link to="/">
              <Button type="primary">Back to matches</Button>
            </Link>
          }
        />
      </div>
    </AppLayout>
  );
}
