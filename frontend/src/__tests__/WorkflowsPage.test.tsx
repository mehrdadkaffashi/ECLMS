import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { vi, describe, it, expect, beforeEach } from 'vitest';
import WorkflowsPage from '../pages/WorkflowsPage';
import { api } from '../api';
import { toast } from '../toast';

vi.mock('../api', () => ({ api: vi.fn() }));
vi.mock('../toast', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock('../context/AppContext', () => ({
  useApp: () => ({
    headers: { Authorization: 'Bearer tok' },
    contracts: [{ id: 'c-1', title: 'Master Cloud Agreement', reference_number: 'CNT-2026-0001' }],
    workflowContractId: '',
    setWorkflowContractId: vi.fn(),
    refreshContracts: vi.fn(),
  }),
}));

describe('WorkflowsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('loads and displays workflows list and triggers overdue escalation', async () => {
    vi.mocked(api).mockImplementation((url: string) => {
      if (url.startsWith('/api/v1/workflows?limit=')) {
        return Promise.resolve({
          items: [
            {
              id: 'wf-1',
              contract_id: 'c-1',
              definition_id: 'contract-approval',
              status: 'RUNNING',
              current_step: 'Legal review',
              current_step_role: 'LEGAL',
              steps: [{ name: 'Legal review', assigned_role: 'LEGAL', status: 'PENDING' }],
            },
          ],
          total: 1,
        });
      }
      if (url === '/api/v1/workflows/escalate-overdue') {
        return Promise.resolve({ escalated: 3 });
      }
      return Promise.resolve({ items: [] });
    });

    render(
      <MemoryRouter>
        <WorkflowsPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('Master Cloud Agreement')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Escalate Overdue/i }));

    await waitFor(() => {
      expect(api).toHaveBeenCalledWith(
        '/api/v1/workflows/escalate-overdue',
        { method: 'POST', headers: { Authorization: 'Bearer tok' } },
        { Authorization: 'Bearer tok' },
      );
    });
    expect(toast.success).toHaveBeenCalled();
  });
});
