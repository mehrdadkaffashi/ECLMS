import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { vi, describe, it, expect, beforeEach } from 'vitest';
import AuditPage from '../pages/AuditPage';
import { api } from '../api';
import { toast } from '../toast';

vi.mock('../api', () => ({ api: vi.fn() }));
vi.mock('../toast', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock('../download', () => ({ downloadAuthenticated: vi.fn() }));
vi.mock('../context/AppContext', () => ({
  useApp: () => ({
    token: 'tok',
    headers: { Authorization: 'Bearer tok' },
    auditLogs: [
      {
        id: 'evt-1',
        event_type: 'contract.created',
        source_module: 'contracts',
        entity_type: 'contract',
        entity_id: 'c-1',
        actor_id: 'admin',
        created_at: '2026-09-18T10:00:00Z',
      },
    ],
    refreshAudit: vi.fn(),
  }),
}));

describe('AuditPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders audit rows and verifies valid hash chain', async () => {
    vi.mocked(api).mockResolvedValueOnce({
      checked: 42,
      legacy_unhashed: 0,
      hash_mismatches: 0,
      valid: true,
    });

    render(<AuditPage />);
    expect(screen.getByText('contract.created')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Verify Hash Chain/i }));

    await waitFor(() => {
      expect(api).toHaveBeenCalledWith('/api/v1/audit/integrity', {}, { Authorization: 'Bearer tok' });
    });
    expect(screen.getByText(/Audit hash chain verified/i)).toBeInTheDocument();
    expect(toast.success).toHaveBeenCalled();
  });

  it('surfaces mismatch alert when hash chain verification fails', async () => {
    vi.mocked(api).mockResolvedValueOnce({
      checked: 10,
      legacy_unhashed: 0,
      hash_mismatches: 2,
      valid: false,
    });

    render(<AuditPage />);
    fireEvent.click(screen.getByRole('button', { name: /Verify Hash Chain/i }));

    await waitFor(() => {
      expect(screen.getByText(/Audit integrity mismatch detected/i)).toBeInTheDocument();
    });
    expect(toast.error).toHaveBeenCalled();
  });
});
