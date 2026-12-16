import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { vi, describe, it, expect, beforeEach } from 'vitest';
import WorkflowsPage from '../pages/WorkflowsPage';
import { api } from '../api';
import { toast } from '../toast';

vi.mock('../api', () => ({ api: vi.fn() }));
vi.mock('../toast', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock('../context/AppContext', () => ({
  useApp: () => ({
    headers: { Authorization: 'Bearer tok' },
    workflowContractId: '',
    setWorkflowContractId: vi.fn(),
    refreshContracts: vi.fn(),
  }),
}));

describe('WorkflowsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('triggers overdue workflow escalation and reports count via toast', async () => {
    vi.mocked(api).mockResolvedValueOnce({ escalated: 3 });

    render(<WorkflowsPage />);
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
