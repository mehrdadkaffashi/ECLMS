import { render, screen, fireEvent } from '@testing-library/react';
import { vi, describe, it, expect } from 'vitest';
import DashboardTab from '../components/DashboardTab';

describe('DashboardTab', () => {
  it('renders portfolio summary, handles null reporting safely, and navigates on CTA click', () => {
    const onNavigate = vi.fn();
    const onOpenContract = vi.fn();

    render(
      <DashboardTab
        reporting={null}
        riskOverview={{ total_contracts: 2, average_score: 40, distribution: { HIGH: 1 }, high_or_critical_risk_contracts: 1 }}
        alerts={[
          {
            id: 'a-1',
            type: 'EXPIRATION',
            severity: 'CRITICAL',
            entity_type: 'contract',
            entity_id: 'c-1',
            title: 'MSA expires soon',
            message: 'Expires in 5 days',
          },
        ]}
        notifications={[]}
        contracts={[]}
        onNavigate={onNavigate}
        onOpenContract={onOpenContract}
      />,
    );

    expect(screen.getByText('MSA expires soon')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Open Contracts/i }));
    expect(onNavigate).toHaveBeenCalledWith('contracts');
  });
});
