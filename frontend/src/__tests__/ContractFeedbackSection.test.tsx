import { render, screen, fireEvent } from '@testing-library/react';
import { vi, describe, it, expect } from 'vitest';
import ContractFeedbackSection from '../components/ContractFeedbackSection';

describe('ContractFeedbackSection', () => {
  it('renders feedback actions and triggers accept/reject/merge callbacks', () => {
    const onDecide = vi.fn();
    const setMergeTarget = vi.fn();
    const setMergeContent = vi.fn();
    const item = {
      id: 'fb-1',
      version_id: 'v-1',
      reviewer_id: 'u-1',
      reviewer_role: 'LEGAL',
      kind: 'SUGGESTION',
      body: 'Add indemnity cap.',
      proposed_text: 'Liability capped at 12 months fees.',
      status: 'OPEN',
      created_at: '2026-09-18T10:00:00Z',
    };

    render(
      <ContractFeedbackSection
        feedback={[item]}
        mergeTarget={null}
        mergeContent=""
        setMergeTarget={setMergeTarget}
        setMergeContent={setMergeContent}
        onDecide={onDecide}
        onMerge={vi.fn()}
      />,
    );

    expect(screen.getByText('Add indemnity cap.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Accept/i }));
    expect(onDecide).toHaveBeenCalledWith(item, 'ACCEPTED');

    fireEvent.click(screen.getByRole('button', { name: /Merge as new version/i }));
    expect(setMergeTarget).toHaveBeenCalledWith(item);
    expect(setMergeContent).toHaveBeenCalledWith('Liability capped at 12 months fees.');
  });
});
