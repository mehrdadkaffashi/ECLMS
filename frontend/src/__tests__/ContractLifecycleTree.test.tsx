import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import ContractLifecycleTree from '../components/ContractLifecycleTree';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

describe('ContractLifecycleTree', () => {
  it('renders lifecycle stages and jumps to the clicked tab', () => {
    const onSelectTab = vi.fn();
    render(
      <ContractLifecycleTree
        state="UNDER_REVIEW"
        versionCount={2}
        feedbackOpenCount={1}
        feedbackTotalCount={3}
        workflowStatus="RUNNING"
        signatureStatus={null}
        obligationCount={0}
        documentCount={1}
        onSelectTab={onSelectTab}
      />,
    );
    fireEvent.click(screen.getByText('workspace.tree.approval'));
    expect(onSelectTab).toHaveBeenCalledWith('workflow');
  });
});
