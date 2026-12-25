import { Alert, Button } from 'antd';
import { Eye, EyeOff, LogIn } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { z } from 'zod';
import { AppLayout } from '../components/layout/AppLayout';
import { useAuth } from '../contexts/AuthContext';
import { normalizeApiError } from '../lib/apiError';
import { createZodResolver } from '../lib/zodResolver';
import { sanitizeRedirectPath } from '../utils/navigation';

const loginSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, 'Email is required.')
    .email('Enter a valid email address.')
    .max(254, 'Email cannot exceed 254 characters.'),
  password: z.string().min(1, 'Password is required.'),
});

type LoginFormValues = z.infer<typeof loginSchema>;

export function LoginPage() {
  const { login, sessionNotice, clearSessionNotice } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [showPassword, setShowPassword] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const redirectTo = sanitizeRedirectPath(searchParams.get('redirect'), '/match/demo');

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: createZodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });

  const onSubmit = async (values: LoginFormValues) => {
    setFormError(null);
    clearSessionNotice();
    try {
      await login({
        email: values.email.trim().toLowerCase(),
        password: values.password,
      });
      navigate(redirectTo, { replace: true });
    } catch (error: unknown) {
      const normalized = normalizeApiError(error, 'Unable to log in right now.');
      setFormError(normalized.message);
    }
  };

  return (
    <AppLayout>
      <div className="mx-auto max-w-md py-4 sm:py-8">
        <div className="kb-card space-y-5 p-5 sm:p-7">
          <div className="space-y-1.5">
            <h1 className="text-2xl font-extrabold tracking-tight text-[var(--kb-text)]">
              Welcome back
            </h1>
            <p className="text-sm text-[var(--kb-text-muted)]">
              Log in to submit over predictions, chat live, and ask the AI match assistant.
            </p>
          </div>

          {sessionNotice ? (
            <Alert type="warning" showIcon title={sessionNotice} />
          ) : null}

          {formError ? (
            <Alert type="error" showIcon title={formError} role="alert" />
          ) : null}

          <form onSubmit={(e) => void handleSubmit(onSubmit)(e)} noValidate className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="login-email" className="block text-sm font-medium text-slate-200">
                Email
              </label>
              <input
                id="login-email"
                type="email"
                autoComplete="email"
                aria-invalid={Boolean(errors.email)}
                aria-describedby={errors.email ? 'login-email-error' : undefined}
                placeholder="fan@example.com"
                className="w-full rounded-lg border border-[var(--kb-border)] bg-[var(--kb-bg)] px-3 py-2.5 text-sm text-[var(--kb-text)] placeholder-slate-500 focus:border-[var(--kb-accent)]"
                {...register('email')}
              />
              {errors.email ? (
                <p id="login-email-error" role="alert" className="text-xs text-red-400">
                  {errors.email.message}
                </p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <label htmlFor="login-password" className="block text-sm font-medium text-slate-200">
                Password
              </label>
              <div className="relative">
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  aria-invalid={Boolean(errors.password)}
                  aria-describedby={errors.password ? 'login-password-error' : undefined}
                  placeholder="Enter your password"
                  className="w-full rounded-lg border border-[var(--kb-border)] bg-[var(--kb-bg)] px-3 py-2.5 pr-10 text-sm text-[var(--kb-text)] placeholder-slate-500 focus:border-[var(--kb-accent)]"
                  {...register('password')}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-[var(--kb-text-muted)] hover:text-[var(--kb-text)]"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
              {errors.password ? (
                <p id="login-password-error" role="alert" className="text-xs text-red-400">
                  {errors.password.message}
                </p>
              ) : null}
            </div>

            <Button
              type="primary"
              htmlType="submit"
              size="large"
              block
              loading={isSubmitting}
              disabled={isSubmitting}
              icon={<LogIn className="h-4 w-4" aria-hidden="true" />}
            >
              Log in
            </Button>
          </form>

          <p className="text-center text-sm text-[var(--kb-text-muted)]">
            New to Krikbuzz Live?{' '}
            <Link
              to={`/signup?redirect=${encodeURIComponent(redirectTo)}`}
              className="font-semibold text-[var(--kb-accent)] hover:underline"
            >
              Create a fan account
            </Link>
          </p>
        </div>
      </div>
    </AppLayout>
  );
}
