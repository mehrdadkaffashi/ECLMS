import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import FinancesTab from '../components/FinancesTab';

const mockApi = vi.fn();

vi.mock('../api', () => ({
  api: (...args: unknown[]) => mockApi(...args),
}));

vi.mock('../download', () => ({
  downloadAuthenticated: vi.fn(),
}));

describe('FinancesTab', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('loads and displays commitments and filters by search text', async () => {
    mockApi.mockResolvedValue({
      items: [
        { id: 'cm-1', contract_id: 'c-1', description: 'Annual Cloud License', amount: 12000, currency: 'USD', status: 'OPEN' },
        { id: 'cm-2', contract_id: 'c-2', description: 'Hardware Maintenance', amount: 4500, currency: 'USD', status: 'OPEN' },
      ],
    });

    render(
      <FinancesTab
        headers={{ Authorization: 'Bearer test' }}
        contracts={[
          { id: 'c-1', title: 'Master Cloud Agreement' },
          { id: 'c-2', title: 'Hardware Support Agreement' },
        ]}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('Annual Cloud License')).toBeInTheDocument();
    });
    expect(screen.getByText('Hardware Maintenance')).toBeInTheDocument();

    const searchInput = screen.getByPlaceholderText(/search|filter/i);
    fireEvent.change(searchInput, { target: { value: 'Cloud' } });

    expect(screen.getByText('Annual Cloud License')).toBeInTheDocument();
    expect(screen.queryByText('Hardware Maintenance')).not.toBeInTheDocument();
  });
});
