import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import WordTemplatesPanel from '../pages/admin/WordTemplatesPanel';

const mockApi = vi.fn();

vi.mock('../api', () => ({
  api: (...args: unknown[]) => mockApi(...args),
}));

vi.mock('../toast', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

describe('WordTemplatesPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('reads word_templates from the top-level /templates response', async () => {
    mockApi.mockResolvedValue({
      items: [{ key: 'service', name: 'Service Contract', contract_type: 'SERVICE' }],
      word_templates: [
        { id: 'wt-1', name: 'HQ Letterhead', contract_type: 'SERVICE', file_name: 'hq.docx', description: 'Main office template' },
      ],
    });

    render(<WordTemplatesPanel headers={{ Authorization: 'Bearer test', 'Content-Type': 'application/json' }} />);

    await waitFor(() => {
      expect(screen.getByText('HQ Letterhead')).toBeInTheDocument();
    });
    expect(screen.getByText(/hq\.docx/i)).toBeInTheDocument();
    expect(screen.getByText('Service Contract')).toBeInTheDocument();
  });
});
