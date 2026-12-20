import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import ContractVersionDiffPanel from '../components/ContractVersionDiffPanel';

const mockApi = vi.fn();

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock('../api', () => ({
  api: (...args: unknown[]) => mockApi(...args),
}));

describe('ContractVersionDiffPanel', () => {
  it('compares two selected versions through the intelligence diff endpoint', async () => {
    mockApi.mockResolvedValue({
      contract_id: 'c-1',
      version_a: { id: 'v1', version_number: 1, content: '<p>Payment 30 days</p>' },
      version_b: { id: 'v2', version_number: 2, content: '<p>Payment 45 days</p>' },
    });

    render(
      <ContractVersionDiffPanel
        contractId="c-1"
        headers={{ Authorization: 'Bearer tok' }}
        versions={[
          { id: 'v1', version_number: 1, created_at: '2026-01-01', is_active: false },
          { id: 'v2', version_number: 2, created_at: '2026-01-02', is_active: true },
        ]}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'workspace.diff.compare' }));

    await waitFor(() => {
      expect(mockApi).toHaveBeenCalledWith('/api/v1/intelligence/diff/c-1/v1/v2', {}, { Authorization: 'Bearer tok' });
    });
    expect(screen.getByText('v1 → v2')).toBeInTheDocument();
  });
});
