import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ConfirmDialog, EmptyState, PageHeader, StatusBadge } from '../components/ui';

describe('UI primitives', () => {
  it('renders PageHeader, StatusBadge, and EmptyState', () => {
    render(
      <div>
        <PageHeader title="Contracts" subtitle="All agreements" />
        <StatusBadge tone="success">ACTIVE</StatusBadge>
        <EmptyState title="No contracts" description="Create your first contract." />
      </div>,
    );
    expect(screen.getByRole('heading', { name: 'Contracts' })).toBeInTheDocument();
    expect(screen.getByText('ACTIVE')).toHaveClass('ui-badge--success');
    expect(screen.getByText('No contracts')).toBeInTheDocument();
  });

  it('supports Escape and confirm callbacks in ConfirmDialog', () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(
      <ConfirmDialog
        open
        title="Delete draft?"
        description="This cannot be undone."
        confirmLabel="Delete"
        cancelLabel="Cancel"
        destructive
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
