import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RequireAdmin } from '../../components/RequireAdmin';
import { AuthProvider } from '../../contexts/AuthContext';
import { LoginPage } from '../../pages/LoginPage';
import { SignupPage } from '../../pages/SignupPage';
import * as authService from '../../services/authService';

function renderWithProviders(initialEntry: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <AuthProvider>
        <MemoryRouter initialEntries={[initialEntry]}>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/signup" element={<SignupPage />} />
            <Route path="/match/demo" element={<div>Match Demo View</div>} />
            <Route
              path="/admin"
              element={
                <RequireAdmin>
                  <div>Secret Admin Controls</div>
                </RequireAdmin>
              }
            />
          </Routes>
        </MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>,
  );
}

describe('Auth pages & route guards', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it('validates login fields inline and logs in cleanly', async () => {
    const user = userEvent.setup();
    const loginSpy = vi.spyOn(authService, 'loginRequest').mockResolvedValueOnce({
      token: 'jwt-123',
      user: { id: 'u1', name: 'Alice', email: 'alice@example.com', role: 'FAN' },
    });

    renderWithProviders('/login?redirect=/match/demo');
    const main = within(screen.getByRole('main'));

    await user.click(main.getByRole('button', { name: /log in/i }));
    expect(await main.findByText(/email is required/i)).toBeInTheDocument();

    await user.type(main.getByLabelText(/email/i), 'Alice@Example.com');
    await user.type(main.getByLabelText(/^password$/i), 'StrongPass123!');
    await user.click(main.getByRole('button', { name: /log in/i }));

    await waitFor(() => {
      expect(loginSpy).toHaveBeenCalledWith({
        email: 'alice@example.com',
        password: 'StrongPass123!',
      });
    });
    expect(await screen.findByText('Match Demo View')).toBeInTheDocument();
  });

  it('validates signup passwords and omits confirmPassword from backend payload', async () => {
    const user = userEvent.setup();
    const signupSpy = vi.spyOn(authService, 'signupRequest').mockResolvedValueOnce({
      token: 'jwt-456',
      user: { id: 'u2', name: 'Bob', email: 'bob@example.com', role: 'FAN' },
    });

    renderWithProviders('/signup?redirect=/match/demo');
    const main = within(screen.getByRole('main'));

    await user.type(main.getByLabelText(/name/i), 'Bob');
    await user.type(main.getByLabelText(/email/i), 'bob@example.com');
    await user.type(main.getByLabelText(/^password$/i), 'StrongPass123!');
    await user.type(main.getByLabelText(/confirm password/i), 'Mismatch123!');
    await user.click(main.getByRole('button', { name: /sign up/i }));

    expect(await main.findByText(/passwords do not match/i)).toBeInTheDocument();

    await user.clear(main.getByLabelText(/confirm password/i));
    await user.type(main.getByLabelText(/confirm password/i), 'StrongPass123!');
    await user.click(main.getByRole('button', { name: /sign up/i }));

    await waitFor(() => {
      expect(signupSpy).toHaveBeenCalledWith({
        name: 'Bob',
        email: 'bob@example.com',
        password: 'StrongPass123!',
      });
    });
    expect(signupSpy.mock.calls[0][0]).not.toHaveProperty('confirmPassword');
  });

  it('redirects guests away from /admin and denies non-admin FAN users', async () => {
    renderWithProviders('/admin');
    expect(await screen.findByRole('heading', { name: /welcome back/i })).toBeInTheDocument();

    window.localStorage.setItem('krikbuzz_live_token', 'fan-token');
    vi.spyOn(authService, 'fetchCurrentUser').mockResolvedValueOnce({
      id: 'u1',
      name: 'Fan User',
      email: 'fan@example.com',
      role: 'FAN',
    });

    renderWithProviders('/admin');
    expect(
      await screen.findByText(/administrator access required/i),
    ).toBeInTheDocument();
  });
});
