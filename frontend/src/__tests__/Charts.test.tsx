import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { DonutChart, HorizontalBarChart, TrendBarChart } from '../components/Charts';

describe('Charts', () => {
  it('renders DonutChart with total and legend items', () => {
    render(
      <DonutChart
        title="Contracts by State"
        data={[
          { label: 'DRAFT', value: 3 },
          { label: 'ACTIVE', value: 7 },
        ]}
      />,
    );
    expect(screen.getByText('10')).toBeInTheDocument();
    expect(screen.getByText('DRAFT')).toBeInTheDocument();
    expect(screen.getByText('ACTIVE')).toBeInTheDocument();
    expect(screen.getByText('7 (70%)')).toBeInTheDocument();
  });

  it('renders DonutChart empty state when all values are zero', () => {
    render(<DonutChart title="Empty" data={[{ label: 'DRAFT', value: 0 }]} emptyLabel="Nothing yet" />);
    expect(screen.getByText('Nothing yet')).toBeInTheDocument();
  });

  it('renders HorizontalBarChart with formatted values', () => {
    render(
      <HorizontalBarChart
        title="Financial Exposure"
        data={[
          { label: 'Paid', value: 1200 },
          { label: 'Overdue', value: 300 },
        ]}
      />,
    );
    expect(screen.getByText('Paid')).toBeInTheDocument();
    expect(screen.getByText('Overdue')).toBeInTheDocument();
  });

  it('renders TrendBarChart months and empty state', () => {
    const { rerender } = render(
      <TrendBarChart
        title="Monthly Trends"
        trends={[
          { month: '2026-08', contracts_created: 4, obligations_due: 2 },
          { month: '2026-09', contracts_created: 6, obligations_due: 3 },
        ]}
      />,
    );
    expect(screen.getByText('2026-08')).toBeInTheDocument();
    expect(screen.getByText('2026-09')).toBeInTheDocument();

    rerender(<TrendBarChart title="Monthly Trends" trends={[]} emptyLabel="No trends" />);
    expect(screen.getByText('No trends')).toBeInTheDocument();
  });
});
