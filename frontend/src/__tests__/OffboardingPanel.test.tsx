import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import OffboardingPanel from '../pages/admin/OffboardingPanel';
import { toast } from '../toast';

// Mock the API helper
vi.mock('../api', () => ({
  api: vi.fn(),
}));

// Mock the toast notifications
vi.mock('../toast', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  },
}));

import { api } from '../api';

describe('OffboardingPanel', () => {
  const headers = { Authorization: 'Bearer test' };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders initial state for a tenant and loads status', async () => {
    vi.mocked(api).mockResolvedValueOnce({
      organization_id: 'org-test-123',
      offboarding_status: null,
      legal_hold: false,
    });

    render(<OffboardingPanel headers={headers} organizationId="org-test-123" />);

    const loadButton = screen.getByRole('button', { name: /load status/i });
    expect(loadButton).toBeInTheDocument();

    fireEvent.click(loadButton);

    await waitFor(() => {
      expect(api).toHaveBeenCalledWith(
        '/api/v1/identity/organizations/org-test-123/offboarding-status',
        {},
        headers,
      );
    });

    expect(screen.getByText('org-test-123')).toBeInTheDocument();
    expect(screen.getByText('ACTIVE')).toBeInTheDocument();
  });

  it('shows offboarding form and handles initiation', async () => {
    vi.mocked(api).mockResolvedValueOnce({
      organization_id: 'org-test-123',
      offboarding_status: null,
      legal_hold: false,
    });

    render(<OffboardingPanel headers={headers} organizationId="org-test-123" />);
    fireEvent.click(screen.getByRole('button', { name: /load status/i }));

    await waitFor(() => {
      expect(screen.getByText('1 · Initiate offboarding')).toBeInTheDocument();
    });

    vi.mocked(api).mockResolvedValueOnce({ success: true }); // post to offboard
    vi.mocked(api).mockResolvedValueOnce({ organization_id: 'org-123', offboarding_status: 'pending_archive', legal_hold: false }); // refresh

    fireEvent.change(screen.getByPlaceholderText(/e.g. Contract ended/i), { target: { value: 'Company closed' } });
    fireEvent.click(screen.getByRole('button', { name: /Begin offboarding/i }));

    await waitFor(() => {
      expect(api).toHaveBeenCalledWith(
        '/api/v1/identity/organizations/org-test-123/offboard',
        expect.objectContaining({ method: 'POST', body: JSON.stringify({ reason: 'Company closed' }) }),
        headers,
      );
    });

    expect(toast.success).toHaveBeenCalledWith('Offboarding initiated succeeded');
  });

  it('shows purge and enforces legal hold', async () => {
    vi.mocked(api).mockResolvedValueOnce({
      organization_id: 'org-456',
      offboarding_status: 'archived',
      legal_hold: true,
      offboarded_at: '2026-08-01T12:00:00Z',
    });

    render(<OffboardingPanel headers={headers} organizationId="org-456" />);
    fireEvent.click(screen.getByRole('button', { name: /load status/i }));

    await waitFor(() => {
      expect(screen.getByText('3 · Retention controls')).toBeInTheDocument();
    });

    const purgeButton = screen.getByRole('button', { name: /Trigger purge now/i });
    expect(purgeButton).toBeDisabled();

    expect(screen.getByText(/A legal hold blocks the purge until it is lifted/i)).toBeInTheDocument();
  });
});
