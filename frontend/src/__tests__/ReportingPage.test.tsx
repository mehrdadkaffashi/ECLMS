import { render, screen } from '@testing-library/react';
import { vi, describe, it, expect } from 'vitest';
import ReportingPage from '../pages/ReportingPage';

vi.mock('../download', () => ({ downloadAuthenticated: vi.fn() }));
vi.mock('../context/AppContext', () => ({
  useApp: () => ({
    headers: { Authorization: 'Bearer tok' },
    refreshReporting: vi.fn(),
    reporting: {
      contracts: { total_contracts: 5, active: 3, avg_lifecycle_days: 12, by_state: { DRAFT: 2, ACTIVE: 3 } },
      workflows: { total: 4, total_workflows: 4, active: 1, avg_step_days: 2, avg_completion_days: 5, by_status: { APPROVED: 3, RUNNING: 1 } },
      obligations: { total: 6, total_obligations: 6, open: 2, overdue: 1, by_status: { OPEN: 2, OVERDUE: 1, COMPLETED: 3 } },
      finances: { total_commitments: 2, total_payments: 4, total_value: 50000, paid: 20000, paid_amount: 20000, active_exposure: 25000, overdue_amount: 5000 },
      trends: [{ month: '2026-09', contracts_created: 5, payments_scheduled: 4, payments_paid: 2, obligations_due: 3 }],
    },
  }),
}));

describe('ReportingPage', () => {
  it('renders analytics charts and KPI cards', () => {
    render(<ReportingPage />);
    expect(screen.getByText('5 Total')).toBeInTheDocument();
    expect(screen.getByText('Financial Exposure Breakdown')).toBeInTheDocument();
    expect(screen.getByText('Monthly Portfolio Trends')).toBeInTheDocument();
    expect(screen.getByText('2026-09')).toBeInTheDocument();
  });
});
