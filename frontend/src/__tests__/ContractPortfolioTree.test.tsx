import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import ContractPortfolioTree from '../components/ContractPortfolioTree';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}));

describe('ContractPortfolioTree', () => {
  it('groups contracts by organization and state and opens selected contract', () => {
    const onOpenContract = vi.fn();
    render(
      <ContractPortfolioTree
        contracts={[
          { id: 'c-1', title: 'Alpha SLA', reference_number: 'CNT-2026-0001', counterparty: 'Acme', state: 'ACTIVE', organization_id: 'org-a' },
          { id: 'c-2', title: 'Beta Supply', reference_number: 'CNT-2026-0002', counterparty: 'Beta', state: 'DRAFT', organization_id: 'org-a' },
        ]}
        onOpenContract={onOpenContract}
      />,
    );
    expect(screen.getByText('org-a')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Alpha SLA'));
    expect(onOpenContract).toHaveBeenCalledWith('c-1');
  });
});
