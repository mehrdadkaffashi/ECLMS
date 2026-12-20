import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { FileText } from 'lucide-react';
import CommandPalette from '../components/CommandPalette';

const mockOpenContract = vi.fn();
const mockOpenSettings = vi.fn();

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock('../context/AppContext', () => ({
  useApp: () => ({
    contracts: [
      { id: 'c-1', title: 'Cloud Master Agreement', reference_number: 'CNT-2026-0001', counterparty: 'Acme', state: 'ACTIVE' },
    ],
    openContract: mockOpenContract,
    openSettings: mockOpenSettings,
    can: () => true,
    headers: {},
  }),
}));

describe('CommandPalette', () => {
  it('filters contracts and opens the selected contract', () => {
    const onClose = vi.fn();
    render(
      <MemoryRouter>
        <CommandPalette
          open
          onClose={onClose}
          navItems={[{ id: 'contracts', label: 'Contracts', group: 'Contracts', icon: FileText }]}
          theme="light"
          onToggleTheme={vi.fn()}
        />
      </MemoryRouter>,
    );

    const input = screen.getByRole('textbox', { name: 'command.placeholder' });
    fireEvent.change(input, { target: { value: 'CNT-2026-0001' } });
    fireEvent.click(screen.getByText('Cloud Master Agreement'));

    expect(mockOpenContract).toHaveBeenCalledWith('c-1');
    expect(onClose).toHaveBeenCalled();
  });

  it('closes on Escape', () => {
    const onClose = vi.fn();
    render(
      <MemoryRouter>
        <CommandPalette open onClose={onClose} navItems={[]} theme="light" onToggleTheme={vi.fn()} />
      </MemoryRouter>,
    );
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });
});
