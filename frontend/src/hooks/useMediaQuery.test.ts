import { renderHook, act } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useMediaQuery } from './useMediaQuery';

describe('useMediaQuery', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('tracks matchMedia state and responds to viewport change events', () => {
    let listener: (() => void) | null = null;
    let currentMatches = true;

    const mockMql = {
      get matches() {
        return currentMatches;
      },
      media: '(min-width: 1024px)',
      addEventListener: vi.fn((_ev: string, cb: () => void) => {
        listener = cb;
      }),
      removeEventListener: vi.fn(() => {
        listener = null;
      }),
    };

    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: vi.fn().mockReturnValue(mockMql),
    });

    const { result, unmount } = renderHook(() => useMediaQuery('(min-width: 1024px)'));
    expect(result.current).toBe(true);

    act(() => {
      currentMatches = false;
      listener?.();
    });
    expect(result.current).toBe(false);

    unmount();
    expect(mockMql.removeEventListener).toHaveBeenCalled();
  });
});
