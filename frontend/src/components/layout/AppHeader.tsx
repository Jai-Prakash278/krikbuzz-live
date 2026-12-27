import { Dropdown, type MenuProps } from 'antd';
import { ChevronDown, LogOut, Shield } from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import type { ConnectionStatus } from '../../types/realtime';
import { getInitials } from '../../utils/cricket';
import { ConnectionStatusBadge } from '../common/ConnectionStatusBadge';
import { BrandLogo } from '../common/BrandLogo';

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
  const isDemoActive = location.pathname.startsWith('/match/');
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
      <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-3 px-4 sm:h-16 sm:px-6">
        <div className="flex min-w-0 items-center gap-4 sm:gap-7">
          <Link
            to="/"
            className="flex shrink-0 items-center no-underline"
            aria-label="Krikbuzz Live home"
          >
            <BrandLogo variant="full" />
          </Link>

          <nav aria-label="Primary navigation" className="hidden items-center gap-5 md:flex">
            <Link
              to="/"
              className={`text-sm font-medium no-underline transition-colors ${
                isMatchesActive
                  ? 'text-slate-200'
                  : 'text-[var(--kb-text-muted)] hover:text-white'
              }`}
            >
              Matches
            </Link>
            <Link
              to="/match/demo"
              className={`text-sm font-semibold no-underline transition-colors ${
                isDemoActive || isMatchesActive
                  ? 'text-[#2fd168] hover:text-[#4be07f]'
                  : 'text-[var(--kb-text-muted)] hover:text-[#2fd168]'
              }`}
            >
              Live Match
            </Link>
            {isAdmin ? (
              <Link
                to="/admin"
                className={`inline-flex items-center gap-1.5 text-sm font-medium no-underline transition-colors ${
                  isAdminActive
                    ? 'text-violet-300'
                    : 'text-[var(--kb-text-muted)] hover:text-violet-200'
                }`}
              >
                <Shield className="h-3.5 w-3.5" aria-hidden="true" />
                Admin
              </Link>
            ) : null}
          </nav>
        </div>

        <div className="flex shrink-0 items-center gap-3 sm:gap-4">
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
            <div className="flex items-center gap-3 sm:gap-4">
              <Link
                to={loginTarget}
                className="text-sm font-semibold text-slate-200 no-underline transition-colors hover:text-white"
              >
                Log in
              </Link>
              <Link
                to={signupTarget}
                className="inline-flex h-9 items-center justify-center rounded-lg bg-[#2fd168] px-4 text-sm font-bold text-[#052310] no-underline transition-colors hover:bg-[#24be5b]"
              >
                Sign up
              </Link>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
