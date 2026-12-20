import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import NewContractPage from '../pages/NewContractPage';
import { api } from '../api';

vi.mock('../api', () => ({ api: vi.fn() }));
vi.mock('../toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock('../context/AppContext', () => ({
  useApp: () => ({
    headers: { Authorization: 'Bearer tok' },
    templates: [{ key: 'service', name: 'Service Agreement', contract_type: 'SERVICE', fields: [] }],
    refreshContracts: vi.fn(),
  }),
}));

describe('NewContractPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
  });

  it('creates a contract from the default template and passes dates', async () => {
    vi.mocked(api).mockResolvedValueOnce({ id: 'new-1' });
    render(
      <MemoryRouter>
        <NewContractPage />
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByLabelText(/contracts\.title/i), { target: { value: 'Cloud Ops 2026' } });
    fireEvent.change(screen.getByLabelText(/contracts\.counterparty/i), { target: { value: 'Acme Corp' } });
    fireEvent.change(screen.getByLabelText(/createContract\.effectiveDate/i), { target: { value: '2026-01-01' } });
    fireEvent.change(screen.getByLabelText(/createContract\.expiryDate/i), { target: { value: '2027-01-01' } });
    fireEvent.click(screen.getByRole('button', { name: 'contracts.createContract' }));

    await waitFor(() => {
      expect(api).toHaveBeenCalledWith(
        '/api/v1/contracts/from-template',
        expect.objectContaining({
          method: 'POST',
          body: expect.stringContaining('"effective_date":"2026-01-01T00:00:00Z"'),
        }),
        { Authorization: 'Bearer tok' },
      );
    });
  });
});
