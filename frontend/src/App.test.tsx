import { QueryClient } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import * as healthService from './services/healthService';

function createTestQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  });
}

describe('App', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders branding, tagline, and connected backend status', async () => {
    vi.spyOn(healthService, 'fetchHealthStatus').mockResolvedValueOnce({
      status: 'ok',
    });

    render(<App queryClient={createTestQueryClient()} />);

    expect(
      screen.getByRole('heading', { level: 1, name: /krikbuzz live/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Your Match. Your Predictions. Your Game.'),
    ).toBeInTheDocument();

    await waitFor(() => {
      expect(
        screen.getByText(/connected to krikbuzz live api/i),
      ).toBeInTheDocument();
    });
    expect(screen.getByText(/status: ok/i)).toBeInTheDocument();
  });

  it('shows accessible error state when backend health check fails', async () => {
    vi.spyOn(healthService, 'fetchHealthStatus').mockRejectedValue(
      new Error('Network Error'),
    );

    render(<App queryClient={createTestQueryClient()} />);

    await waitFor(
      () => {
        expect(screen.getByRole('alert')).toBeInTheDocument();
      },
      { timeout: 3000 },
    );
    expect(screen.getByText(/backend unreachable/i)).toBeInTheDocument();
  });
});
