import '@testing-library/jest-dom/vitest';
import type { ReactElement } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import ErrorBoundary from '../components/ErrorBoundary';

function Broken(): ReactElement {
  throw new Error('render failed');
}

describe('ErrorBoundary', () => {
  it('renders a recovery UI without exposing the underlying error detail', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render(
      <ErrorBoundary>
        <Broken />
      </ErrorBoundary>,
    );

    expect(screen.getByRole('heading', { name: 'Something went wrong' })).toBeInTheDocument();
    expect(screen.queryByText('render failed')).not.toBeInTheDocument();
  });

  it('navigates to the HashRouter contracts URL when clicking Back to Contracts', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const assign = vi.fn();
    const originalLocation = window.location;
    Object.defineProperty(window, 'location', { value: { ...originalLocation, assign }, configurable: true });
    try {
      render(
        <ErrorBoundary>
          <Broken />
        </ErrorBoundary>,
      );
      fireEvent.click(screen.getByRole('button', { name: 'Back to Contracts' }));
      expect(assign).toHaveBeenCalledWith('/#/contracts');
    } finally {
      Object.defineProperty(window, 'location', { value: originalLocation, configurable: true });
    }
  });
});