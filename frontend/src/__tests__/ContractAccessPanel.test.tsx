import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import ContractAccessPanel from '../components/ContractAccessPanel';

const mockApi = vi.fn();
const mockCan = vi.fn();

vi.mock('../api', () => ({
  api: (...args: unknown[]) => mockApi(...args),
}));

vi.mock('../context/AppContext', () => ({
  useApp: () => ({
    headers: { Authorization: 'Bearer test' },
    users: [{ id: 'u1', full_name: 'Alice Counsel', username: 'alice' }],
    roleOptions: [{ id: 'r1', name: 'Legal Counsel' }],
    can: (...args: unknown[]) => mockCan(...args),
  }),
}));

vi.mock('../toast', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

describe('ContractAccessPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders nothing when user lacks user.manage permission', () => {
    mockCan.mockReturnValue(false);
    mockApi.mockResolvedValue({ items: [] });
    const { container } = render(<ContractAccessPanel contractId="c-1" />);
    expect(container.firstChild).toBeNull();
    expect(mockApi).not.toHaveBeenCalled();
  });

  it('loads grants, edit scopes, and contract structure for managers', async () => {
    mockCan.mockReturnValue(true);
    mockApi.mockImplementation((url: string) => {
      if (url.endsWith('/access')) {
        return Promise.resolve({
          items: [{ id: 'g1', user_id: 'u1', access_level: 'REVIEW', user: { id: 'u1', full_name: 'Alice Counsel' } }],
        });
      }
      if (url.endsWith('/edit-scopes')) {
        return Promise.resolve({ items: [] });
      }
      return Promise.resolve({
        items: [{ is_active: true, structure: [{ id: 'art-1', title: 'Article 1 - Scope', body: 'Scope text', children: [] }] }],
      });
    });

    render(<ContractAccessPanel contractId="c-1" />);
    await waitFor(() => {
      expect(screen.getAllByText(/Alice Counsel/i).length).toBeGreaterThan(0);
    });
    expect(screen.getByText(/Article 1 - Scope/i)).toBeInTheDocument();
  });
});
