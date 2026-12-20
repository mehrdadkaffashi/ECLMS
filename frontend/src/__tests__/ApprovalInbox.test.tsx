import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ApprovalInbox from '../components/ApprovalInbox';

const apiMock = vi.fn();

vi.mock('../api', () => ({
  api: (...args: unknown[]) => apiMock(...args),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'en' },
  }),
}));

describe('ApprovalInbox', () => {
  beforeEach(() => {
    apiMock.mockReset();
  });

  it('opens executive summary drawer and returns a workflow for revision', async () => {
    apiMock.mockImplementation((path: string, opts?: { method?: string; body?: string }) => {
      if (path.startsWith('/api/v1/workflows?status=RUNNING')) {
        return Promise.resolve({
          items: [
            {
              id: 'wf-1',
              contract_id: 'c-1',
              status: 'RUNNING',
              definition_id: 'contract-approval',
              current_step: 'Legal Review',
              current_step_role: 'CONTRACT_MANAGER',
              steps: [{ name: 'Legal Review', assigned_role: 'CONTRACT_MANAGER', status: 'PENDING' }],
            },
          ],
        });
      }
      if (path === '/api/v1/identity/directory') {
        return Promise.resolve({ items: [{ id: 'u-2', username: 'colleague', full_name: 'Sara Legal', roles: ['LEGAL'] }] });
      }
      if (path === '/api/v1/contracts/c-1') {
        return Promise.resolve({ id: 'c-1', title: 'Vendor MSA', reference_number: 'CNT-1', counterparty: 'Acme', state: 'UNDER_REVIEW' });
      }
      if (path === '/api/v1/workflows/wf-1/history') {
        return Promise.resolve({ items: [{ from_state: 'CREATED', to_state: 'RUNNING', reason: 'Workflow started' }] });
      }
      if (path === '/api/v1/intelligence/risk/contracts/c-1') {
        return Promise.resolve({ score: 62, risk_level: 'MEDIUM', findings: [{ title: 'Unlimited liability', severity: 'HIGH' }] });
      }
      if (path === '/api/v1/workflows/wf-1/transition' && opts?.method === 'POST') {
        return Promise.resolve({ id: 'wf-1', status: 'REVISION_REQUIRED' });
      }
      return Promise.resolve({});
    });

    render(
      <ApprovalInbox
        headers={{ Authorization: 'Bearer tok' }}
        user={{ id: 'u-1', roles: ['CONTRACT_MANAGER'] }}
        contracts={[{ id: 'c-1', title: 'Vendor MSA', reference_number: 'CNT-1', counterparty: 'Acme', state: 'UNDER_REVIEW' }]}
        onOpenContract={vi.fn()}
      />,
    );

    expect(await screen.findByText('Vendor MSA')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'approvals.summary' }));
    expect(await screen.findByText(/Unlimited liability/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'common.close' }));

    fireEvent.click(screen.getByRole('button', { name: 'approvals.returnForRevision' }));
    await waitFor(() => {
      expect(apiMock).toHaveBeenCalledWith(
        '/api/v1/workflows/wf-1/transition',
        expect.objectContaining({
          method: 'POST',
          body: expect.stringContaining('"decision":"RETURN"'),
        }),
        expect.any(Object),
      );
    });
  });
});
