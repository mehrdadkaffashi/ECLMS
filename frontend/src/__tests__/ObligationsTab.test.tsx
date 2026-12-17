import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import ObligationsTab from '../components/ObligationsTab';

const mockApi = vi.fn();

vi.mock('../api', () => ({
  api: (...args: unknown[]) => mockApi(...args),
}));

vi.mock('../download', () => ({
  downloadAuthenticated: vi.fn(),
}));

describe('ObligationsTab', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('loads obligations and filters by text', async () => {
    mockApi.mockResolvedValue({
      items: [
        { id: 'ob-1', contract_id: 'c-1', description: 'Deliver SOC 2 Type II report', due_date: '2026-12-31', status: 'OPEN' },
        { id: 'ob-2', contract_id: 'c-1', description: 'Quarterly SLA review', due_date: '2026-09-30', status: 'COMPLETED' },
      ],
    });

    render(
      <ObligationsTab
        headers={{ Authorization: 'Bearer test' }}
        contracts={[{ id: 'c-1', title: 'Enterprise SaaS MSA' }]}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('Deliver SOC 2 Type II report')).toBeInTheDocument();
    });
    expect(screen.getByText('Quarterly SLA review')).toBeInTheDocument();

    const searchInput = screen.getByPlaceholderText(/search|filter/i);
    fireEvent.change(searchInput, { target: { value: 'SOC 2' } });

    expect(screen.getByText('Deliver SOC 2 Type II report')).toBeInTheDocument();
    expect(screen.queryByText('Quarterly SLA review')).not.toBeInTheDocument();
  });
});
