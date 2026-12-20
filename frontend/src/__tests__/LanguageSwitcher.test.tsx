import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import LanguageSwitcher from '../components/LanguageSwitcher';

describe('LanguageSwitcher', () => {
  it('renders a transparent backdrop button when open', () => {
    render(<LanguageSwitcher />);
    fireEvent.click(screen.getByRole('button', { name: 'Switch language' }));
    const backdrop = screen.getByRole('button', { name: 'Close language menu' });
    expect(backdrop.style.background).toBe('transparent');
  });
});
