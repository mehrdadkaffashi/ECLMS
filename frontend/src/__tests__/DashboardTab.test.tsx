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
        riskOverview={{
          overall_score: 40,
          risk_level: 'HIGH',
          contract_count: 2,
          high_risk_contracts: 1,
          critical_risk_contracts: 0,
          high_or_critical_risk_contracts: 1,
          average_portfolio_risk_score: 40,
          contracts: [],
        }}
        alerts={[
          {
            alert_type: 'EXPIRATION',
            severity: 'CRITICAL',
            entity_type: 'contract',
            entity_id: 'c-1',
            message: 'MSA expires soon',
            details: {},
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
