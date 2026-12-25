import { Alert, Button } from 'antd';
import { Eye, EyeOff, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { z } from 'zod';
import { AppLayout } from '../components/layout/AppLayout';
import { useAuth } from '../contexts/AuthContext';
import { normalizeApiError } from '../lib/apiError';
import { createZodResolver } from '../lib/zodResolver';
import { sanitizeRedirectPath, utf8ByteLength } from '../utils/navigation';

const signupSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'Name is required.')
      .max(100, 'Name cannot exceed 100 characters.'),
    email: z
      .string()
      .trim()
      .min(1, 'Email is required.')
      .email('Enter a valid email address.')
      .max(254, 'Email cannot exceed 254 characters.'),
    password: z
      .string()
      .min(8, 'Password must be at least 8 characters.')
      .refine(
        (val) => utf8ByteLength(val) <= 72,
        'Password cannot exceed 72 UTF-8 bytes.',
      ),
    confirmPassword: z.string().min(1, 'Please confirm your password.'),
  })
  .refine((data) => data.password === data.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Passwords do not match.',
  });

type SignupFormValues = z.infer<typeof signupSchema>;

export function SignupPage() {
  const { signup } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [showPassword, setShowPassword] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const redirectTo = sanitizeRedirectPath(searchParams.get('redirect'), '/match/demo');

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<SignupFormValues>({
    resolver: createZodResolver(signupSchema),
    defaultValues: { name: '', email: '', password: '', confirmPassword: '' },
  });

  const onSubmit = async (values: SignupFormValues) => {
    setFormError(null);
    try {
      // Never send confirmPassword or any role field to the backend
      await signup({
        name: values.name.trim(),
        email: values.email.trim().toLowerCase(),
        password: values.password,
      });
      navigate(redirectTo, { replace: true });
    } catch (error: unknown) {
      const normalized = normalizeApiError(error, 'Unable to create your account right now.');
      setFormError(normalized.message);
    }
  };

  return (
    <AppLayout>
      <div className="mx-auto max-w-md py-4 sm:py-8">
        <div className="kb-card space-y-5 p-5 sm:p-7">
          <div className="space-y-1.5">
            <h1 className="text-2xl font-extrabold tracking-tight text-[var(--kb-text)]">
              Create your fan account
            </h1>
            <p className="text-sm text-[var(--kb-text-muted)]">
              Predict every over, climb the live leaderboard, and join the fan chat.
            </p>
          </div>

          {formError ? (
            <Alert type="error" showIcon title={formError} role="alert" />
          ) : null}

          <form onSubmit={(e) => void handleSubmit(onSubmit)(e)} noValidate className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="signup-name" className="block text-sm font-medium text-slate-200">
                Name
              </label>
              <input
                id="signup-name"
                type="text"
                autoComplete="name"
                aria-invalid={Boolean(errors.name)}
                aria-describedby={errors.name ? 'signup-name-error' : undefined}
                placeholder="Cricket Fan"
                className="w-full rounded-lg border border-[var(--kb-border)] bg-[var(--kb-bg)] px-3 py-2.5 text-sm text-[var(--kb-text)] placeholder-slate-500 focus:border-[var(--kb-accent)]"
                {...register('name')}
              />
              {errors.name ? (
                <p id="signup-name-error" role="alert" className="text-xs text-red-400">
                  {errors.name.message}
                </p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <label htmlFor="signup-email" className="block text-sm font-medium text-slate-200">
                Email
              </label>
              <input
                id="signup-email"
                type="email"
                autoComplete="email"
                aria-invalid={Boolean(errors.email)}
                aria-describedby={errors.email ? 'signup-email-error' : undefined}
                placeholder="fan@example.com"
                className="w-full rounded-lg border border-[var(--kb-border)] bg-[var(--kb-bg)] px-3 py-2.5 text-sm text-[var(--kb-text)] placeholder-slate-500 focus:border-[var(--kb-accent)]"
                {...register('email')}
              />
              {errors.email ? (
                <p id="signup-email-error" role="alert" className="text-xs text-red-400">
                  {errors.email.message}
                </p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <label htmlFor="signup-password" className="block text-sm font-medium text-slate-200">
                Password
              </label>
              <div className="relative">
                <input
                  id="signup-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  aria-invalid={Boolean(errors.password)}
                  aria-describedby={errors.password ? 'signup-password-error' : undefined}
                  placeholder="Minimum 8 characters"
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
                <p id="signup-password-error" role="alert" className="text-xs text-red-400">
                  {errors.password.message}
                </p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="signup-confirm-password"
                className="block text-sm font-medium text-slate-200"
              >
                Confirm password
              </label>
              <input
                id="signup-confirm-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                aria-invalid={Boolean(errors.confirmPassword)}
                aria-describedby={
                  errors.confirmPassword ? 'signup-confirm-password-error' : undefined
                }
                placeholder="Re-enter your password"
                className="w-full rounded-lg border border-[var(--kb-border)] bg-[var(--kb-bg)] px-3 py-2.5 text-sm text-[var(--kb-text)] placeholder-slate-500 focus:border-[var(--kb-accent)]"
                {...register('confirmPassword')}
              />
              {errors.confirmPassword ? (
                <p
                  id="signup-confirm-password-error"
                  role="alert"
                  className="text-xs text-red-400"
                >
                  {errors.confirmPassword.message}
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
              icon={<UserPlus className="h-4 w-4" aria-hidden="true" />}
            >
              Sign up
            </Button>
          </form>

          <p className="text-center text-sm text-[var(--kb-text-muted)]">
            Already have an account?{' '}
            <Link
              to={`/login?redirect=${encodeURIComponent(redirectTo)}`}
              className="font-semibold text-[var(--kb-accent)] hover:underline"
            >
              Log in
            </Link>
          </p>
        </div>
      </div>
    </AppLayout>
  );
}
