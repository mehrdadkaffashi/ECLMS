import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import RequestsPage from '../pages/RequestsPage';

const apiMock = vi.fn();
const rawMock = vi.fn();
const navigateMock = vi.fn();
const refreshContractsMock = vi.fn().mockResolvedValue(undefined);

vi.mock('../api', () => ({
  api: (...args: unknown[]) => apiMock(...args),
  raw: (...args: unknown[]) => rawMock(...args),
}));

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return { ...actual, useNavigate: () => navigateMock };
});

vi.mock('../context/AppContext', () => ({
  useApp: () => ({
    headers: { Authorization: 'Bearer token' },
    can: (perm: string) => ['contract_request.read', 'contract_request.create', 'contract_request.triage', 'contract.create', 'contract.read'].includes(perm),
    refreshContracts: refreshContractsMock,
  }),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, string>) => {
      if (key === 'requests.convertedSuccess' && opts) return `Converted ${opts.reference}`;
      return key;
    },
    i18n: { language: 'en' },
  }),
}));

describe('RequestsPage', () => {
  beforeEach(() => {
    apiMock.mockReset();
    rawMock.mockReset();
    navigateMock.mockReset();
    refreshContractsMock.mockClear();
  });

  it('lists requests and converts a submitted request into a contract', async () => {
    apiMock.mockImplementation((path: string, opts?: { method?: string }) => {
      if (path.startsWith('/api/v1/contracts/requests') && (!opts || !opts.method)) {
        return Promise.resolve({
          items: [
            {
              id: 'req-1',
              organization_id: 'org-default',
              request_number: 'REQ-2026-0001',
              title: 'Cloud Firewall Upgrade',
              counterparty: 'ShieldNet',
              department: 'Security',
              contract_type: 'SERVICE',
              estimated_value: 150000,
              currency: 'USD',
              desired_effective_date: '2026-05-01',
              desired_expiry_date: '2027-04-30',
              urgency: 'HIGH',
              justification: 'Renew security perimeter',
              status: 'SUBMITTED',
              requester_id: 'u-1',
              assigned_manager_id: null,
              linked_contract_id: null,
              triage_notes: null,
              attachment_name: 'rfp.docx',
              has_attachment: true,
              created_at: '2026-04-01T10:00:00Z',
              updated_at: '2026-04-01T10:00:00Z',
            },
          ],
          total: 1,
          can_triage: true,
        });
      }
      if (path === '/api/v1/contracts/requests/req-1/convert' && opts?.method === 'POST') {
        return Promise.resolve({
          request: { id: 'req-1', request_number: 'REQ-2026-0001', status: 'CONVERTED', linked_contract_id: 'c-99' },
          contract: { id: 'c-99', reference_number: 'CNT-2026-0001', state: 'DRAFT' },
        });
      }
      return Promise.resolve({});
    });

    render(
      <MemoryRouter>
        <RequestsPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText('REQ-2026-0001')).toBeInTheDocument();
    expect(screen.getByText('Cloud Firewall Upgrade')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'requests.triage' }));
    fireEvent.click(screen.getByRole('button', { name: 'requests.startContract' }));

    await waitFor(() => {
      expect(navigateMock).toHaveBeenCalledWith('/contracts/c-99');
    });
    expect(refreshContractsMock).toHaveBeenCalled();
  });
});
