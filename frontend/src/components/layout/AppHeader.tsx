import { Button, Dropdown, type MenuProps } from 'antd';
import {
  Activity,
  ChevronDown,
  LogOut,
  Shield,
  User as UserIcon,
} from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import type { ConnectionStatus } from '../../types/realtime';
import { getInitials } from '../../utils/cricket';
import { ConnectionStatusBadge } from '../common/ConnectionStatusBadge';

interface AppHeaderProps {
  connectionStatus?: ConnectionStatus;
  hasGap?: boolean;
  onRetryConnection?: () => void;
}

export function AppHeader({
  connectionStatus,
  hasGap = false,
  onRetryConnection,
}: AppHeaderProps) {
  const { user, isAuthenticated, isAdmin, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const isMatchesActive = location.pathname === '/';
  const isDemoActive = location.pathname === '/match/demo';
  const isAdminActive = location.pathname === '/admin';

  const accountMenuItems: MenuProps['items'] = [
    {
      key: 'identity',
      disabled: true,
      label: (
        <div className="flex flex-col py-0.5">
          <span className="text-xs font-semibold text-slate-200">{user?.name}</span>
          <span className="text-[11px] uppercase tracking-wider text-slate-400">
            {user?.role}
          </span>
        </div>
      ),
    },
    { type: 'divider' },
    ...(isAdmin
      ? [
          {
            key: 'admin',
            icon: <Shield className="h-3.5 w-3.5" aria-hidden="true" />,
            label: 'Admin Simulator',
            onClick: () => navigate('/admin'),
          },
        ]
      : []),
    {
      key: 'logout',
      icon: <LogOut className="h-3.5 w-3.5" aria-hidden="true" />,
      danger: true,
      label: 'Log out',
      onClick: () => {
        logout();
        if (location.pathname === '/admin') {
          navigate('/');
        }
      },
    },
  ];

  const loginTarget = `/login?redirect=${encodeURIComponent(location.pathname + location.search)}`;
  const signupTarget = `/signup?redirect=${encodeURIComponent(location.pathname + location.search)}`;

  return (
    <header className="sticky top-0 z-40 border-b border-[var(--kb-border)] bg-[var(--kb-bg)]/95 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-2 px-3 sm:h-16 sm:px-6">
        <div className="flex min-w-0 items-center gap-3 sm:gap-5">
          <Link
            to="/"
            className="flex shrink-0 items-center gap-2 text-[var(--kb-text)] no-underline"
            aria-label="Krikbuzz Live home"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/20 text-emerald-400 ring-1 ring-emerald-500/40">
              <Activity className="h-4.5 w-4.5" aria-hidden="true" />
            </span>
            <span className="truncate text-sm font-extrabold tracking-tight sm:text-base">
              Krikbuzz <span className="text-[var(--kb-accent)]">Live</span>
            </span>
          </Link>

          <nav aria-label="Primary navigation" className="hidden items-center gap-1 md:flex">
            <Link
              to="/"
              className={`rounded-lg px-3 py-1.5 text-sm font-medium no-underline transition-colors ${
                isMatchesActive
                  ? 'bg-[var(--kb-elevated)] text-[var(--kb-text)]'
                  : 'text-[var(--kb-text-muted)] hover:bg-[var(--kb-surface)] hover:text-[var(--kb-text)]'
              }`}
            >
              Matches
            </Link>
            <Link
              to="/match/demo"
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium no-underline transition-colors ${
                isDemoActive
                  ? 'bg-emerald-500/15 text-emerald-300'
                  : 'text-[var(--kb-text-muted)] hover:bg-[var(--kb-surface)] hover:text-[var(--kb-text)]'
              }`}
            >
              <span
                className="kb-live-pulse h-1.5 w-1.5 rounded-full bg-[var(--kb-accent)]"
                aria-hidden="true"
              />
              Live Match
            </Link>
            {isAdmin ? (
              <Link
                to="/admin"
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium no-underline transition-colors ${
                  isAdminActive
                    ? 'bg-violet-500/20 text-violet-200'
                    : 'text-[var(--kb-text-muted)] hover:bg-[var(--kb-surface)] hover:text-[var(--kb-text)]'
                }`}
              >
                <Shield className="h-3.5 w-3.5" aria-hidden="true" />
                Admin
              </Link>
            ) : null}
          </nav>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {connectionStatus ? (
            <div className="hidden sm:block">
              <ConnectionStatusBadge
                status={connectionStatus}
                hasGap={hasGap}
                onRetry={onRetryConnection}
                compact
              />
            </div>
          ) : null}

          <Link
            to="/match/demo"
            className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 px-2.5 py-1.5 text-xs font-semibold text-emerald-300 no-underline ring-1 ring-emerald-500/30 md:hidden"
          >
            {!connectionStatus || (connectionStatus === 'connected' && !hasGap) ? (
              <span
                className="kb-live-pulse h-1.5 w-1.5 rounded-full bg-emerald-400"
                aria-hidden="true"
              />
            ) : null}
            {isDemoActive && connectionStatus && (connectionStatus !== 'connected' || hasGap)
              ? 'Match'
              : 'Live'}
          </Link>

          {isAuthenticated && user ? (
            <Dropdown menu={{ items: accountMenuItems }} trigger={['click']} placement="bottomRight">
              <button
                type="button"
                aria-label="Account menu"
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--kb-border)] bg-[var(--kb-surface)] px-2.5 py-1.5 text-xs font-semibold text-[var(--kb-text)] hover:border-[var(--kb-accent)] sm:text-sm"
              >
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-emerald-500/20 text-[11px] font-bold text-emerald-300">
                  {getInitials(user.name)}
                </span>
                <span className="hidden max-w-[120px] truncate sm:inline">{user.name}</span>
                <ChevronDown className="h-3.5 w-3.5 text-[var(--kb-text-muted)]" aria-hidden="true" />
              </button>
            </Dropdown>
          ) : (
            <div className="flex items-center gap-1.5">
              <Link to={loginTarget}>
                <Button size="small" icon={<UserIcon className="h-3.5 w-3.5" aria-hidden="true" />}>
                  Log in
                </Button>
              </Link>
              <Link to={signupTarget} className="hidden sm:inline-block">
                <Button size="small" type="primary">
                  Sign up
                </Button>
              </Link>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
