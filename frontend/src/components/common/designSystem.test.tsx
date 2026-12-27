import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { DeliveryOutcome } from '../../types/realtime';
import { BrandLogo } from './BrandLogo';
import { ContentSourceBadge } from './ContentSourceBadge';
import { EmptyState } from './EmptyState';
import { OutcomePill } from './OutcomePill';
import { SectionHeader } from './SectionHeader';
import { SurfaceCard } from './SurfaceCard';
import { TeamBadge } from './TeamBadge';

describe('UI3.1 Design System Primitives', () => {
  it('renders BrandLogo in full, compact, and icon-only variants', () => {
    const { rerender } = render(<BrandLogo variant="full" />);
    expect(screen.getByText(/Krikbuzz/i)).toBeInTheDocument();
    expect(screen.getByText(/Live/i)).toBeInTheDocument();

    rerender(<BrandLogo variant="compact" />);
    expect(screen.getByText(/Krikbuzz/i)).toBeInTheDocument();

    const { container } = render(<BrandLogo variant="icon" />);
    expect(container.querySelector('svg')).toBeInTheDocument();
  });

  it('renders TeamBadge for IND, AUS, and neutral fallback without overriding API names', () => {
    const { rerender } = render(<TeamBadge shortName="IND" name="India" showName />);
    expect(screen.getByLabelText('India (IND)')).toHaveTextContent('IND');
    expect(screen.getByText('India')).toBeInTheDocument();

    rerender(<TeamBadge shortName="AUS" name="Australia" showName />);
    expect(screen.getByLabelText('Australia (AUS)')).toHaveTextContent('AUS');

    rerender(<TeamBadge shortName="NZL" name="New Zealand" showName />);
    const fallback = screen.getByLabelText('New Zealand (NZL)');
    expect(fallback).toHaveTextContent('NZL');
    expect(fallback.className).toContain('slate');
  });

  it('renders ContentSourceBadge distinctly for AI and deterministic sources', () => {
    const { rerender } = render(<ContentSourceBadge kind="AI_GENERATED" />);
    expect(screen.getByText('AI GENERATED')).toBeInTheDocument();

    rerender(<ContentSourceBadge kind="AI_GROUNDED" />);
    expect(screen.getByText('AI GROUNDED')).toBeInTheDocument();

    rerender(<ContentSourceBadge kind="DATA_SUMMARY" />);
    expect(screen.getByText('DATA SUMMARY')).toBeInTheDocument();

    rerender(<ContentSourceBadge kind="DATA_ANALYSIS" />);
    expect(screen.getByText('DATA ANALYSIS')).toBeInTheDocument();

    rerender(<ContentSourceBadge kind="DATA_ANSWER" />);
    expect(screen.getByText('DATA ANSWER')).toBeInTheDocument();

    rerender(<ContentSourceBadge kind="TEMPLATE" />);
    expect(screen.getByText('TEMPLATE')).toBeInTheDocument();
  });

  it('renders all 9 cricket delivery outcomes with readable labels and text symbols', () => {
    const cases: Array<[DeliveryOutcome, string]> = [
      ['DOT', '0'],
      ['SINGLE', '1'],
      ['DOUBLE', '2'],
      ['TRIPLE', '3'],
      ['FOUR', '4'],
      ['SIX', '6'],
      ['WICKET', 'W'],
      ['WIDE', 'Wd'],
      ['NO_BALL', 'Nb'],
    ];

    const { rerender } = render(<OutcomePill outcome="DOT" />);
    for (const [outcome, symbol] of cases) {
      rerender(<OutcomePill outcome={outcome} />);
      const el = document.querySelector(`[data-outcome="${outcome}"]`);
      expect(el).not.toBeNull();
      expect(el).toHaveTextContent(symbol);
      expect(el?.getAttribute('aria-label')).toBeTruthy();
    }
  });

  it('renders SurfaceCard variants, SectionHeader, and EmptyState cleanly', () => {
    render(
      <SurfaceCard variant="ai">
        <SectionHeader title="Insights" subtitle="Verified stats" />
        <EmptyState title="Nothing yet" description="Check back soon." />
      </SurfaceCard>,
    );
    expect(screen.getByRole('heading', { level: 2, name: 'Insights' })).toBeInTheDocument();
    expect(screen.getByText('Verified stats')).toBeInTheDocument();
    expect(screen.getByText('Nothing yet')).toBeInTheDocument();
    expect(screen.getByText('Check back soon.')).toBeInTheDocument();
  });
});
